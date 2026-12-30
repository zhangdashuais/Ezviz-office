const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createAlertAiDiagnosis,
  classifyAlert,
  extractSiteCode,
  detectSpikeDay,
  summarizeSplit
} = require("./alert-ai-diagnosis");

test("classifyAlert and extractSiteCode recognize outbound, site-traffic, and gsc alerts", () => {
  assert.deepEqual(
    classifyAlert({ title: "WTB / Banner 出站点击下跌 79%", detail: "近 7 天 12402，前 7 天 59021" }),
    { category: "outbound", siteCode: "" }
  );
  assert.deepEqual(
    classifyAlert({ title: "/ro 站点 Sessions 下跌 58%", detail: "近 7 天 341，前 7 天 812" }),
    { category: "site-traffic", siteCode: "ro" }
  );
  assert.equal(extractSiteCode({ url: "https://www.ezviz.com/br/product/h8c/123" }), "br");
  assert.equal(classifyAlert({ title: "HTTP 404 死链", detail: "GSC 页面返回 404" }).category, "gsc");
});

test("detectSpikeDay identifies single-day crawler spikes and summarizeSplit computes trimmed baseline", () => {
  const rows = [
    { date: "2026-12-16", outboundClick: 1989 },
    { date: "2026-12-17", outboundClick: 47838 },
    { date: "2026-12-18", outboundClick: 1778 },
    { date: "2026-12-19", outboundClick: 1840 },
    { date: "2026-12-20", outboundClick: 1912 },
    { date: "2026-12-21", outboundClick: 1809 },
    { date: "2026-12-22", outboundClick: 1855 },
    { date: "2026-12-23", outboundClick: 1919 },
    { date: "2026-12-24", outboundClick: 1694 }
  ];
  const spike = detectSpikeDay(rows, "outboundClick");
  assert.equal(spike.date, "2026-12-17");
  assert.equal(spike.value, 47838);
  assert.ok(spike.ratio > 20);

  const trimmed = summarizeSplit(rows, "outboundClick", "2026-12-23", spike.date);
  assert.ok(Math.abs(trimmed.changePct) < 10);
});

test("createAlertAiDiagnosis drills into spike day, invokes single-shot Gemini CLI, and caches result", async () => {
  const ga4Calls = [];
  const ga4Feature = {
    status: () => ({ connected: true, propertyId: "311294431" }),
    async runCustomReport(pid, body) {
      ga4Calls.push({ pid, body });
      const dims = (body.dimensions || []).map((d) => d.name).join(",");
      if (dims === "date,eventName") {
        return {
          rows: [
            { dimensionValues: [{ value: "20261216" }, { value: "outbound_click" }], metricValues: [{ value: "1900" }] },
            { dimensionValues: [{ value: "20261217" }, { value: "outbound_click" }], metricValues: [{ value: "47838" }] },
            { dimensionValues: [{ value: "20261218" }, { value: "outbound_click" }], metricValues: [{ value: "1800" }] },
            { dimensionValues: [{ value: "20261219" }, { value: "outbound_click" }], metricValues: [{ value: "1850" }] },
            { dimensionValues: [{ value: "20261220" }, { value: "outbound_click" }], metricValues: [{ value: "1820" }] },
            { dimensionValues: [{ value: "20261223" }, { value: "outbound_click" }], metricValues: [{ value: "1910" }] },
            { dimensionValues: [{ value: "20261223" }, { value: "Manual Outbound Click" }], metricValues: [{ value: "6700" }] }
          ]
        };
      }
      if (dims === "date") {
        return {
          rows: [
            { dimensionValues: [{ value: "20261216" }], metricValues: [{ value: "100000" }] },
            { dimensionValues: [{ value: "20261217" }], metricValues: [{ value: "110000" }] }
          ]
        };
      }
      if (dims === "country,pagePath") {
        return {
          rows: [
            { dimensionValues: [{ value: "Egypt" }, { value: "/europe-coupon" }], metricValues: [{ value: "13304" }] }
          ]
        };
      }
      return { rows: [] };
    }
  };

  let agyCalls = 0;
  const service = createAlertAiDiagnosis({
    ga4Feature,
    nowFn: () => Date.parse("2026-12-30T10:00:00Z"),
    async runAgy({ prompt }) {
      agyCalls += 1;
      assert.match(prompt, /Egypt/);
      assert.match(prompt, /47838/);
      return JSON.stringify({
        status: "SUCCESS",
        structured_output: {
          verdict: "false_positive",
          verdictLabel: "疑似基线尖峰误报（无需改后台）",
          headline: "2026-12-17 埃及爬虫单日刷出 47,838 次点击拉高前一周基线，本周实际正常。",
          dateWindow: "2026-12-23 ~ 2026-12-29 对比 2026-12-16 ~ 2026-12-22",
          rootCauses: ["12-17 埃及扫描器集中访问 /europe-coupon"],
          evidenceHighlights: ["12-17 单日 outbound_click=47,838，其余日期约 1,800~1,910"],
          recommendedActions: ["无需修改后台 WTB，可等待该日期滑出 14 天窗口"],
          needsBackendFix: false
        }
      });
    }
  });

  const alert = {
    id: "cloud::analytics::outbound",
    page: "cloud",
    cloudKind: "analytics",
    title: "WTB / Banner 出站点击下跌 79%",
    detail: "近 7 天 12402，前 7 天 59021"
  };

  const first = await service.diagnose(alert);
  assert.equal(first.cached, false);
  assert.equal(first.diagnosis.verdict, "false_positive");
  assert.equal(first.diagnosis.needsBackendFix, false);
  assert.equal(first.evidence.spikeDay.date, "2026-12-17");
  assert.equal(first.evidence.spikeBreakdown[0].country, "Egypt");
  assert.equal(agyCalls, 1);
  assert.equal(ga4Calls.length, 3);

  const second = await service.diagnose(alert);
  assert.equal(second.cached, true);
  assert.equal(agyCalls, 1);

  const forced = await service.diagnose(alert, { force: true });
  assert.equal(forced.cached, false);
  assert.equal(agyCalls, 2);
});

test("createAlertAiDiagnosis validates empty input and maps CLI_NOT_INSTALLED cleanly", async () => {
  const service = createAlertAiDiagnosis({
    ga4Feature: { status: () => ({ connected: false }) },
    async runAgy() {
      throw Object.assign(new Error("missing"), { code: "CLI_NOT_INSTALLED" });
    }
  });
  await assert.rejects(service.diagnose({}), { status: 400 });
  await assert.rejects(service.diagnose({ title: "/ro 站点 Sessions 下跌 58%" }), { status: 503 });
});
