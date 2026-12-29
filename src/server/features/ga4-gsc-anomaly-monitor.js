const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("xlsx");

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FAILED_RETRY_MS = 2 * 60 * 60 * 1000;
const DEFAULT_DROP_THRESHOLD_PCT = 30;
const DEFAULT_GSC_DROP_THRESHOLD_PCT = 40;

function isoDaysAgo(days, nowMs = Date.now()) {
  return new Date(nowMs - days * ONE_DAY_MS).toISOString().slice(0, 10);
}

function extractSiteCodeFromPath(pagePath) {
  const clean = String(pagePath || "").split(/[?#]/, 1)[0];
  const first = clean.split("/").filter(Boolean)[0]?.toLowerCase() || "";
  if (!first) return "root";
  if (/^[a-z]{2,5}$/.test(first)) return first;
  return "other";
}

function computeDropPct(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev <= 0) return 0;
  return Number((((prev - cur) / prev) * 100).toFixed(1));
}

function severityForDrop(dropPct) {
  return dropPct >= 50 ? "high" : "medium";
}

function analyzeGa4Anomalies({
  overallCurrent = {},
  overallPrevious = {},
  byRegionCurrent = {},
  byRegionPrevious = {},
  outboundCurrent = 0,
  outboundPrevious = 0,
  dropThresholdPct = DEFAULT_DROP_THRESHOLD_PCT
}) {
  const issues = [];
  const threshold = Math.max(10, Math.min(90, Number(dropThresholdPct) || DEFAULT_DROP_THRESHOLD_PCT));

  const overallMetrics = [
    ["sessions", "全站 Sessions"],
    ["activeUsers", "全站 Active Users"],
    ["screenPageViews", "全站浏览量 (PV)"]
  ];
  const overallComparison = overallMetrics.map(([key, label]) => {
    const current = Number(overallCurrent[key] || 0);
    const previous = Number(overallPrevious[key] || 0);
    const dropPct = computeDropPct(current, previous);
    if (previous >= 50 && dropPct >= threshold) {
      issues.push({
        id: `ga4::overall::${key}`,
        source: "ga4",
        type: "ga4-traffic-drop",
        severity: severityForDrop(dropPct),
        scope: "全局",
        metric: label,
        current,
        previous,
        dropPct,
        label: `${label} 断崖下跌 ${dropPct}%`,
        reason: `近 7 天 ${current.toLocaleString()}，前 7 天 ${previous.toLocaleString()}（阈值 ${threshold}%）`
      });
    }
    return { key, label, current, previous, dropPct };
  });

  const outboundDropPct = computeDropPct(outboundCurrent, outboundPrevious);
  if (outboundPrevious >= 20 && outboundDropPct >= threshold) {
    issues.push({
      id: "ga4::outbound::clicks",
      source: "ga4",
      type: "ga4-outbound-drop",
      severity: severityForDrop(outboundDropPct),
      scope: "出站点击",
      metric: "WTB / Banner 出站点击",
      current: Number(outboundCurrent),
      previous: Number(outboundPrevious),
      dropPct: outboundDropPct,
      label: `WTB / Banner 出站点击下跌 ${outboundDropPct}%`,
      reason: `近 7 天 ${outboundCurrent}，前 7 天 ${outboundPrevious}（阈值 ${threshold}%）`
    });
  }

  const regionCodes = new Set([...Object.keys(byRegionCurrent || {}), ...Object.keys(byRegionPrevious || {})]);
  const regionRows = [];
  for (const code of regionCodes) {
    if (code === "other" || code === "root") continue;
    const cur = byRegionCurrent[code] || { sessions: 0, productViews: 0 };
    const prev = byRegionPrevious[code] || { sessions: 0, productViews: 0 };
    const sessionDrop = computeDropPct(cur.sessions, prev.sessions);
    const productDrop = computeDropPct(cur.productViews, prev.productViews);
    regionRows.push({
      siteCode: code,
      sessionsCurrent: Number(cur.sessions || 0),
      sessionsPrevious: Number(prev.sessions || 0),
      sessionsDropPct: sessionDrop,
      productViewsCurrent: Number(cur.productViews || 0),
      productViewsPrevious: Number(prev.productViews || 0),
      productViewsDropPct: productDrop
    });

    if (prev.sessions >= 50 && sessionDrop >= threshold) {
      issues.push({
        id: `ga4::region::${code}::sessions`,
        source: "ga4",
        type: "ga4-traffic-drop",
        severity: severityForDrop(sessionDrop),
        scope: code.toUpperCase(),
        metric: "Sessions",
        current: cur.sessions,
        previous: prev.sessions,
        dropPct: sessionDrop,
        label: `/${code} 站点 Sessions 下跌 ${sessionDrop}%`,
        reason: `近 7 天 ${cur.sessions}，前 7 天 ${prev.sessions}（阈值 ${threshold}%）`
      });
    }
    if (prev.productViews >= 50 && productDrop >= threshold) {
      issues.push({
        id: `ga4::region::${code}::productViews`,
        source: "ga4",
        type: "ga4-product-views-drop",
        severity: severityForDrop(productDrop),
        scope: code.toUpperCase(),
        metric: "产品页 PV",
        current: cur.productViews,
        previous: prev.productViews,
        dropPct: productDrop,
        label: `/${code} 产品页浏览量下跌 ${productDrop}%`,
        reason: `近 7 天 ${cur.productViews}，前 7 天 ${prev.productViews}（阈值 ${threshold}%）`
      });
    }
  }
  regionRows.sort((a, b) => b.sessionsPrevious - a.sessionsPrevious);

  return {
    overallComparison,
    outbound: {
      current: Number(outboundCurrent || 0),
      previous: Number(outboundPrevious || 0),
      dropPct: outboundDropPct
    },
    regionRows: regionRows.slice(0, 40),
    issues
  };
}

function analyzeGscAnomalies({
  currentPages = [],
  previousPages = [],
  liveProbes = [],
  indexInspections = [],
  dropThresholdPct = DEFAULT_GSC_DROP_THRESHOLD_PCT
}) {
  const issues = [];
  const threshold = Math.max(15, Math.min(95, Number(dropThresholdPct) || DEFAULT_GSC_DROP_THRESHOLD_PCT));
  const curMap = new Map(currentPages.map((row) => [row.url, row]));
  const droppedPages = [];

  for (const prev of previousPages) {
    const cur = curMap.get(prev.url) || { url: prev.url, clicks: 0, impressions: 0 };
    const impDrop = computeDropPct(cur.impressions, prev.impressions);
    const clickDrop = computeDropPct(cur.clicks, prev.clicks);
    const significantDrop =
      (prev.impressions >= 100 && impDrop >= threshold) ||
      (prev.clicks >= 20 && clickDrop >= threshold);
    if (!significantDrop) continue;

    droppedPages.push({
      url: prev.url,
      clicksCurrent: cur.clicks,
      clicksPrevious: prev.clicks,
      clickDropPct: clickDrop,
      impressionsCurrent: cur.impressions,
      impressionsPrevious: prev.impressions,
      impressionDropPct: impDrop
    });

    const mainDrop = Math.max(clickDrop, impDrop);
    issues.push({
      id: `gsc::drop::${prev.url}`,
      source: "gsc",
      type: "gsc-page-visibility-drop",
      severity: cur.impressions === 0 && prev.impressions >= 100 ? "high" : severityForDrop(mainDrop),
      scope: "GSC",
      url: prev.url,
      metric: "搜索曝光 / 点击",
      current: cur.clicks,
      previous: prev.clicks,
      dropPct: mainDrop,
      label: cur.impressions === 0 ? "重要页面曝光归零" : `搜索曝光/点击下跌 ${mainDrop}%`,
      reason: `点击 ${prev.clicks}→${cur.clicks}，曝光 ${prev.impressions}→${cur.impressions}`
    });
  }

  for (const probe of liveProbes) {
    if (probe.status === 404 || probe.status === 410) {
      issues.push({
        id: `gsc::404::${probe.url}`,
        source: "gsc",
        type: "gsc-page-404",
        severity: "high",
        scope: "GSC",
        url: probe.url,
        label: `HTTP ${probe.status} 死链`,
        reason: `流量下跌页面返回 HTTP ${probe.status}`
      });
    } else if (probe.soft404) {
      issues.push({
        id: `gsc::soft404::${probe.url}`,
        source: "gsc",
        type: "gsc-page-soft-404",
        severity: "high",
        scope: "GSC",
        url: probe.url,
        label: "疑似 Soft 404 页面",
        reason: "页面返回 200 但正文包含未找到/404 提示"
      });
    }
  }

  for (const inspection of indexInspections) {
    if (!inspection || inspection.error) continue;
    const verdict = String(inspection.verdict || "").toUpperCase();
    const coverage = String(inspection.coverageState || "");
    if (verdict && verdict !== "PASS") {
      issues.push({
        id: `gsc::index::${inspection.url}`,
        source: "gsc",
        type: "gsc-not-indexed",
        severity: "high",
        scope: "GSC",
        url: inspection.url,
        label: "GSC 未收录 / 索引异常",
        reason: `verdict=${verdict}${coverage ? ` · ${coverage}` : ""}`
      });
    }
  }

  droppedPages.sort((a, b) => b.impressionsPrevious - a.impressionsPrevious);
  return {
    droppedPages: droppedPages.slice(0, 30),
    inspectedCount: indexInspections.filter((x) => !x?.error).length,
    issues
  };
}

function safeCell(value) {
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = String(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function writeGa4GscExcelReport(result, options = {}) {
  const outputDir = options.outputDir || path.resolve("outputs", "ga4-gsc-anomaly");
  fs.mkdirSync(outputDir, { recursive: true });
  const stamp = new Date(result.checkedAt || Date.now()).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const outputPath = path.join(outputDir, `ga4-gsc-anomaly-${stamp}.xlsx`);

  const summary = [
    ["指标", "数值"],
    ["分析时间", result.checkedAt || ""],
    ["授权状态", result.authStatus || ""],
    ["下跌阈值(%)", result.dropThresholdPct || DEFAULT_DROP_THRESHOLD_PCT],
    ["异常总数", result.stats?.issueCount || 0],
    ["GA4 异常", result.stats?.ga4IssueCount || 0],
    ["GSC 异常", result.stats?.gscIssueCount || 0]
  ].map((row) => row.map(safeCell));

  const issues = [["级别", "来源", "范围", "问题", "详情", "URL"]];
  for (const item of result.issues || []) {
    issues.push([item.severity, item.source, item.scope, item.label, item.reason, item.url || ""].map(safeCell));
  }
  if (issues.length === 1) issues.push(["", "", "", "无异常", "未检测到显著流量或索引异常", ""]);

  const regions = [["站点代码", "Sessions 近7天", "Sessions 前7天", "Sessions 跌幅%", "产品页PV 近7天", "产品页PV 前7天", "产品页PV 跌幅%"]];
  for (const r of result.ga4?.regionRows || []) {
    regions.push([r.siteCode, r.sessionsCurrent, r.sessionsPrevious, r.sessionsDropPct, r.productViewsCurrent, r.productViewsPrevious, r.productViewsDropPct].map(safeCell));
  }

  const gscRows = [["URL", "点击 近7天", "点击 前7天", "点击 跌幅%", "曝光 近7天", "曝光 前7天", "曝光 跌幅%"]];
  for (const p of result.gsc?.droppedPages || []) {
    gscRows.push([p.url, p.clicksCurrent, p.clicksPrevious, p.clickDropPct, p.impressionsCurrent, p.impressionsPrevious, p.impressionDropPct].map(safeCell));
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "分析摘要");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(issues), "异常清单");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(regions), "分站点对比");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gscRows), "GSC下跌页");
  XLSX.writeFile(wb, outputPath, { compression: true });
  return outputPath;
}

function readState(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); } catch { return {}; }
}

function writeState(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function createGa4GscAnomalyMonitor(options = {}) {
  const ga4Feature = options.ga4Feature;
  const fetchImpl = options.fetchImpl || fetch;
  const statePath = options.statePath || path.resolve("runtime", "ga4-gsc-anomaly-state.json");
  const outputDir = options.outputDir || path.resolve("outputs", "ga4-gsc-anomaly");
  const intervalMs = Math.max(60000, Number(options.intervalMs) || ONE_DAY_MS);
  const checkEveryMs = Math.max(15000, Number(options.checkEveryMs) || 5 * 60 * 1000);
  const defaultDropThreshold = Number(options.dropThresholdPct) || DEFAULT_DROP_THRESHOLD_PCT;
  const nowFn = options.now || (() => Date.now());
  const writeReport = options.writeReport !== false;

  let state = readState(statePath);
  let timer = null;
  let startupTimer = null;
  let runningPromise = null;

  function persist(patch) {
    state = { ...state, ...patch };
    writeState(statePath, state);
  }

  function nextRunTimestamp() {
    if (state.nextRunAt) {
      const t = Date.parse(state.nextRunAt);
      if (Number.isFinite(t)) return t;
    }
    return nowFn();
  }

  function getState() {
    const auth = ga4Feature?.status?.() || { configured: false, connected: false, propertyId: "" };
    return {
      enabled: Boolean(timer),
      intervalMs,
      intervalDays: Number((intervalMs / ONE_DAY_MS).toFixed(2)),
      dropThresholdPct: state.dropThresholdPct || defaultDropThreshold,
      auth,
      running: Boolean(runningPromise),
      lastSource: state.lastSource || null,
      lastStartedAt: state.lastStartedAt || null,
      lastFinishedAt: state.lastFinishedAt || null,
      lastStatus: state.lastStatus || null,
      lastError: state.lastError || null,
      lastReportPath: state.lastReportPath || null,
      nextRunAt: state.nextRunAt || new Date(nextRunTimestamp()).toISOString(),
      lastResult: state.lastResult || null
    };
  }

  async function probeUrlSoft404(url) {
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "follow",
        headers: { "user-agent": "Mozilla/5.0 (compatible; EZVIZ-GSC-Monitor/1.0)" },
        signal: AbortSignal.timeout(10000)
      });
      const text = res.status === 200 ? (await res.text()).slice(0, 12000) : "";
      const soft404 = res.status === 200 && /we can't seem to find|page not found|\b404 not found\b/i.test(text);
      return { url, status: res.status, soft404 };
    } catch {
      return { url, status: null, soft404: false };
    }
  }

  async function runCheck({ dropThresholdPct, source = "manual" } = {}) {
    if (runningPromise) {
      const err = new Error("GA4 / GSC 异常分析正在执行中，请稍候。");
      err.statusCode = 409;
      throw err;
    }
    const threshold = Math.max(10, Math.min(90, Number(dropThresholdPct) || state.dropThresholdPct || defaultDropThreshold));
    const startedAt = new Date(nowFn()).toISOString();
    persist({ lastSource: source, lastStartedAt: startedAt, lastStatus: "running", lastError: null, dropThresholdPct: threshold });

    const task = (async () => {
      try {
        const auth = ga4Feature?.status?.() || { connected: false, propertyId: "" };
        if (!auth.connected || !auth.propertyId) {
          const checkedAt = new Date(nowFn()).toISOString();
          const disconnectedResult = {
            checkedAt,
            authStatus: "disconnected",
            dropThresholdPct: threshold,
            note: "尚未连接 Google OAuth（GA4 / GSC 权限）或未配置 Property ID。",
            ga4: null,
            gsc: null,
            issues: [],
            stats: { issueCount: 0, highIssueCount: 0, ga4IssueCount: 0, gscIssueCount: 0 }
          };
          persist({
            lastFinishedAt: checkedAt,
            lastStatus: "completed",
            lastError: null,
            nextRunAt: new Date(nowFn() + intervalMs).toISOString(),
            lastResult: disconnectedResult
          });
          return { result: disconnectedResult, reportPath: state.lastReportPath || null, state: getState() };
        }

        const now = nowFn();
        const curRange = { startDate: isoDaysAgo(7, now), endDate: isoDaysAgo(1, now) };
        const prevRange = { startDate: isoDaysAgo(14, now), endDate: isoDaysAgo(8, now) };

        let ga4Result = { overallComparison: [], outbound: { current: 0, previous: 0, dropPct: 0 }, regionRows: [], issues: [] };
        let gscResult = { droppedPages: [], inspectedCount: 0, issues: [] };
        const notes = [];
        let expired = false;

        if (typeof ga4Feature.runCustomReport === "function") {
          try {
            const overallRes = await ga4Feature.runCustomReport(auth.propertyId, {
              dateRanges: [curRange, prevRange],
              metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "screenPageViews" }]
            });
            const overallCurrent = {};
            const overallPrevious = {};
            const metricNames = ["sessions", "activeUsers", "screenPageViews"];
            for (const row of overallRes.rows || []) {
              const rangeName = row.dimensionValues?.[0]?.value || "";
              const target = rangeName === "date_range_1" ? overallPrevious : overallCurrent;
              metricNames.forEach((m, i) => { target[m] = Number(row.metricValues?.[i]?.value || 0); });
            }

            const pageRes = await ga4Feature.runCustomReport(auth.propertyId, {
              dateRanges: [curRange, prevRange],
              dimensions: [{ name: "pagePath" }],
              metrics: [{ name: "sessions" }, { name: "screenPageViews" }],
              limit: 500
            });
            const byRegionCurrent = {};
            const byRegionPrevious = {};
            for (const row of pageRes.rows || []) {
              const pagePath = row.dimensionValues?.[0]?.value || "";
              const rangeName = row.dimensionValues?.[1]?.value || "";
              const code = extractSiteCodeFromPath(pagePath);
              const bucket = rangeName === "date_range_1" ? byRegionPrevious : byRegionCurrent;
              if (!bucket[code]) bucket[code] = { sessions: 0, productViews: 0 };
              bucket[code].sessions += Number(row.metricValues?.[0]?.value || 0);
              if (/\/product\//i.test(pagePath)) {
                bucket[code].productViews += Number(row.metricValues?.[1]?.value || 0);
              }
            }

            let outboundCurrent = 0;
            let outboundPrevious = 0;
            try {
              const outRes = await ga4Feature.runCustomReport(auth.propertyId, {
                dateRanges: [curRange, prevRange],
                dimensions: [{ name: "eventName" }],
                dimensionFilter: {
                  filter: {
                    fieldName: "eventName",
                    inListFilter: { values: ["click", "outbound_click", "wtb_click", "buy_now_click", "banner_click", "select_promotion"] }
                  }
                },
                metrics: [{ name: "eventCount" }]
              });
              for (const row of outRes.rows || []) {
                const rangeName = row.dimensionValues?.[1]?.value || "";
                const count = Number(row.metricValues?.[0]?.value || 0);
                if (rangeName === "date_range_1") outboundPrevious += count;
                else outboundCurrent += count;
              }
            } catch (err) {
              notes.push("出站点击事件统计跳过：" + err.message);
            }

            ga4Result = analyzeGa4Anomalies({
              overallCurrent,
              overallPrevious,
              byRegionCurrent,
              byRegionPrevious,
              outboundCurrent,
              outboundPrevious,
              dropThresholdPct: threshold
            });
          } catch (err) {
            expired ||= err.code === "GOOGLE_AUTH_EXPIRED";
            notes.push("GA4 分析失败：" + err.message);
          }
        }

        if (typeof ga4Feature.listSearchConsoleSites === "function" && typeof ga4Feature.querySearchConsole === "function") {
          try {
            const sites = await ga4Feature.listSearchConsoleSites();
            const available = sites.filter(s => s.permissionLevel !== "siteUnverifiedUser");
            const targetSite = available.find(s => s.siteUrl === "sc-domain:ezviz.com")
              || available.find(s => /ezviz\.com/i.test(s.siteUrl)) || available[0];
            if (targetSite) {
              const [curGsc, prevGsc] = await Promise.all([
                ga4Feature.querySearchConsole({ siteUrl: targetSite.siteUrl, startDate: curRange.startDate, endDate: curRange.endDate, dimensions: ["page"], rowLimit: 250 }),
                ga4Feature.querySearchConsole({ siteUrl: targetSite.siteUrl, startDate: prevRange.startDate, endDate: prevRange.endDate, dimensions: ["page"], rowLimit: 250 })
              ]);
              const toPages = (rows) => (rows || []).map((r) => ({ url: r.keys?.[0] || "", clicks: r.clicks || 0, impressions: r.impressions || 0 })).filter((r) => r.url);
              const pre = analyzeGscAnomalies({ currentPages: toPages(curGsc.rows), previousPages: toPages(prevGsc.rows) });
              const topUrls = pre.droppedPages.slice(0, 8).map((p) => p.url);
              const liveProbes = await Promise.all(topUrls.map((u) => probeUrlSoft404(u)));
              const indexInspections = [];
              if (typeof ga4Feature.inspectUrlIndex === "function") {
                for (const u of topUrls.slice(0, 5)) {
                  try {
                    const data = await ga4Feature.inspectUrlIndex(targetSite.siteUrl, u);
                    const ir = data?.inspectionResult?.indexStatusResult || {};
                    indexInspections.push({ url: u, verdict: ir.verdict, coverageState: ir.coverageState });
                  } catch (err) {
                    indexInspections.push({ url: u, error: err.message });
                  }
                }
              }
              gscResult = analyzeGscAnomalies({
                currentPages: toPages(curGsc.rows),
                previousPages: toPages(prevGsc.rows),
                liveProbes,
                indexInspections
              });
              gscResult.siteUrl = targetSite.siteUrl;
            } else {
              notes.push("未发现可访问的 Search Console 站点。");
            }
          } catch (err) {
            expired ||= err.code === "GOOGLE_AUTH_EXPIRED";
            notes.push("GSC 分析失败：" + err.message);
          }
        }

        const issues = [...ga4Result.issues, ...gscResult.issues];
        const checkedAt = new Date(nowFn()).toISOString();
        const result = {
          checkedAt,
          authStatus: expired ? "expired" : "connected",
          propertyId: auth.propertyId,
          dropThresholdPct: threshold,
          dateRange: { current: curRange, previous: prevRange },
          note: notes.join("；") || null,
          ga4: ga4Result,
          gsc: gscResult,
          issues,
          stats: {
            issueCount: issues.length,
            highIssueCount: issues.filter((i) => i.severity === "high").length,
            ga4IssueCount: ga4Result.issues.length,
            gscIssueCount: gscResult.issues.length
          }
        };

        const reportPath = writeReport ? writeGa4GscExcelReport(result, { outputDir }) : (state.lastReportPath || null);
        persist({
          lastFinishedAt: checkedAt,
          lastStatus: "completed",
          lastError: null,
          lastReportPath: reportPath,
          nextRunAt: new Date(nowFn() + intervalMs).toISOString(),
          lastResult: result
        });
        return { result, reportPath, state: getState() };
      } catch (error) {
        const finishedAt = new Date(nowFn()).toISOString();
        persist({
          lastFinishedAt: finishedAt,
          lastStatus: "failed",
          lastError: error?.message || String(error),
          nextRunAt: new Date(nowFn() + Math.min(intervalMs, FAILED_RETRY_MS)).toISOString()
        });
        throw error;
      }
    })();

    runningPromise = task;
    try {
      return await task;
    } finally {
      runningPromise = null;
    }
  }

  function tick() {
    if (runningPromise) return;
    if (nowFn() >= nextRunTimestamp()) {
      runCheck({ source: "schedule" }).catch((err) => {
        console.warn("[ga4-gsc-anomaly-monitor] 定时分析失败:", err?.message || err);
      });
    }
  }

  function start() {
    if (timer) return;
    persist({ enabled: true });
    timer = setInterval(tick, checkEveryMs);
    timer.unref?.();
    startupTimer = setTimeout(tick, 18000);
    startupTimer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    if (startupTimer) clearTimeout(startupTimer);
    timer = null;
    startupTimer = null;
    persist({ enabled: false });
  }

  function setScheduleEnabled(enabled) {
    if (enabled) start();
    else stop();
    return getState();
  }

  return {
    start,
    stop,
    setScheduleEnabled,
    runCheck,
    getState,
    isPersistedEnabled: () => state.enabled === true,
    getLastReportPath: () => state.lastReportPath || null
  };
}

module.exports = {
  ONE_DAY_MS,
  DEFAULT_DROP_THRESHOLD_PCT,
  extractSiteCodeFromPath,
  computeDropPct,
  analyzeGa4Anomalies,
  analyzeGscAnomalies,
  writeGa4GscExcelReport,
  createGa4GscAnomalyMonitor
};
