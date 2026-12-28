const test = require("node:test");
const assert = require("node:assert/strict");
const {
  analyzeGa4Anomalies,
  analyzeGscAnomalies,
  createGa4GscAnomalyMonitor
} = require("./ga4-gsc-anomaly-monitor");

test("analyzeGa4Anomalies detects >30% drops and suppresses low-baseline noise", () => {
  const res = analyzeGa4Anomalies({
    overallCurrent: { sessions: 600, activeUsers: 500, screenPageViews: 1200 },
    overallPrevious: { sessions: 1000, activeUsers: 520, screenPageViews: 1300 },
    byRegionCurrent: { de: { sessions: 40, productViews: 20 }, tiny: { sessions: 0, productViews: 0 } },
    byRegionPrevious: { de: { sessions: 100, productViews: 80 }, tiny: { sessions: 10, productViews: 5 } },
    outboundCurrent: 15,
    outboundPrevious: 50,
    dropThresholdPct: 30
  });
  const ids = res.issues.map((i) => i.id);
  assert.ok(ids.includes("ga4::overall::sessions"));
  assert.ok(ids.includes("ga4::outbound::clicks"));
  assert.ok(ids.includes("ga4::region::de::sessions"));
  assert.ok(ids.includes("ga4::region::de::productViews"));
  assert.equal(ids.some((id) => id.includes("tiny")), false);
});

test("analyzeGscAnomalies flags visibility drops, 404, soft-404, and non-indexed URLs", () => {
  const res = analyzeGscAnomalies({
    previousPages: [
      { url: "https://www.ezviz.com/us/product/h8c/1", clicks: 50, impressions: 1000 },
      { url: "https://www.ezviz.com/us/product/old/2", clicks: 30, impressions: 500 }
    ],
    currentPages: [
      { url: "https://www.ezviz.com/us/product/h8c/1", clicks: 10, impressions: 200 }
    ],
    liveProbes: [
      { url: "https://www.ezviz.com/us/product/old/2", status: 404, soft404: false },
      { url: "https://www.ezviz.com/us/product/h8c/1", status: 200, soft404: true }
    ],
    indexInspections: [
      { url: "https://www.ezviz.com/us/product/old/2", verdict: "FAIL", coverageState: "Not found (404)" }
    ]
  });
  const types = res.issues.map((i) => i.type);
  assert.ok(types.includes("gsc-page-visibility-drop"));
  assert.ok(types.includes("gsc-page-404"));
  assert.ok(types.includes("gsc-page-soft-404"));
  assert.ok(types.includes("gsc-not-indexed"));
});

test("createGa4GscAnomalyMonitor handles disconnected auth gracefully", async (t) => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ga4-gsc-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const monitor = createGa4GscAnomalyMonitor({
    statePath: path.join(root, "state.json"),
    writeReport: false,
    ga4Feature: { status: () => ({ connected: false, propertyId: "" }) }
  });
  const run = await monitor.runCheck();
  assert.equal(run.result.authStatus, "disconnected");
  assert.equal(run.result.stats.issueCount, 0);
});
