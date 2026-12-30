const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  inferSiteCode,
  inferProductName,
  buildWorkbenchFixAction,
  normalizeCloudTaskRun,
  createWindyCloudSync
} = require("./windy-cloud-sync");

test("windy cloud helpers infer site codes, product names, and workbench repair deep links", () => {
  assert.equal(inferSiteCode("德国 · DE", ""), "de");
  assert.equal(inferSiteCode("", "https://www.ezviz.com/fr/product/cp8-pro/12345"), "fr");
  assert.equal(inferSiteCode("", "https://www.ezviz.com/inter/product/c6n/999"), "hq");
  assert.equal(inferProductName({ title: "HG1 250 Pro Datasheet 分辨率不匹配" }), "HG1 250 Pro");

  const planFix = buildWorkbenchFixAction({ kind: "plan", siteCode: "it", productName: "DL20FVS Plus" });
  assert.equal(planFix.label, "去上架产品");
  assert.match(planFix.href, /tool=publish/);
  assert.match(planFix.href, /site=it/);
  assert.match(planFix.href, /product=DL20FVS\+Plus/);

  const wtbFix = buildWorkbenchFixAction({ kind: "wtb", siteCode: "fr", productName: "CP8 Pro" });
  assert.equal(wtbFix.label, "去修 WTB");
  assert.match(wtbFix.href, /tool=wtb/);

  const umpFix = buildWorkbenchFixAction({ kind: "site", title: "HG1 250 Pro Datasheet PDF 异常", productName: "HG1 250 Pro" });
  assert.equal(umpFix.label, "去传 UMP");
  assert.match(umpFix.href, /tool=ump/);
  assert.match(umpFix.href, /mode=replace/);

  const tdkFix = buildWorkbenchFixAction({ kind: "analytics", siteCode: "de", url: "https://www.ezviz.com/de/product/h8c/1" });
  assert.equal(tdkFix.label, "去改 TDK");
  assert.match(tdkFix.href, /tool=tdk/);
});

test("createWindyCloudSync pulls latest non-skipped runs from GCS bucket and produces actionable alerts", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "windy-cloud-sync-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const objects = {
    "plan/runs/": [
      { name: "plan/runs/2026-12-29.json", timeCreated: "2026-12-29T01:00:00Z" }
    ],
    "wtb/runs/": [
      { name: "wtb/runs/2026-12-30.json", timeCreated: "2026-12-30T01:00:00Z", metadata: { status: "skipped" } },
      { name: "wtb/runs/2026-12-28.json", timeCreated: "2026-12-28T01:00:00Z" }
    ]
  };
  const payloads = {
    "plan/runs/2026-12-29.json": {
      slot: "2026-12-29",
      status: "completed",
      finishedAt: "2026-12-29T01:05:00Z",
      summary: {
        flagged: 1,
        alerts: [{ title: "DL20FVS Plus 页面未上线", site: "Italy", detail: "翻译已返还", url: "https://docs.google.com/spreadsheets/d/1/edit#gid=0" }]
      }
    },
    "wtb/runs/2026-12-28.json": {
      slot: "2026-12-28",
      status: "completed",
      finishedAt: "2026-12-28T01:04:00Z",
      summary: {
        flagged: 1,
        alerts: [{ title: "CP8 Pro 购买链接 404", site: "FR", detail: "Amazon 链接失效", url: "https://www.ezviz.com/fr/product/cp8-pro/100" }]
      }
    }
  };

  const sync = createWindyCloudSync({
    statePath: path.join(dir, "state.json"),
    configPath: path.join(dir, "config.json"),
    ga4Feature: {
      status: () => ({ connected: true, authMode: "service-account", serviceAccountEmail: "sa@test.iam.gserviceaccount.com" }),
      listGcsObjects: async (_bucket, prefix) => objects[prefix] || [],
      readGcsJsonObject: async (_bucket, name) => payloads[name]
    }
  });

  const st = await sync.syncNow();
  assert.equal(st.lastStatus, "ok");
  assert.equal(st.lastResult.activeTaskCount, 2);
  assert.equal(st.lastResult.alertCount, 2);
  assert.equal(st.lastResult.actionableCount, 2);
  assert.equal(st.lastResult.alerts[0].fixAction.tool, "publish");
  assert.equal(st.lastResult.alerts[1].fixAction.tool, "wtb");
  assert.equal(st.lastResult.alerts[1].siteCode, "fr");

  const normalized = normalizeCloudTaskRun({ kind: "analytics", title: "GA4/GSC", category: "流量", schedule: "每2天" }, null, "https://example.run.app");
  assert.equal(normalized.status, "empty");
});
