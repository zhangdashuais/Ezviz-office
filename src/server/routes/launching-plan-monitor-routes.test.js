const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { registerLaunchingPlanMonitorRoutes } = require("./launching-plan-monitor-routes");

function createMockApp() {
  const handlers = new Map();
  return {
    get(route, handler) { handlers.set(`GET ${route}`, handler); },
    post(route, handler) { handlers.set(`POST ${route}`, handler); },
    handlers
  };
}

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    downloaded: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    download(filePath, filename) { this.downloaded = { filePath, filename }; return this; }
  };
}

test("launching-plan monitor routes expose status, manual run, and report download", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "launching-plan-routes-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const reportFile = path.join(root, "report.xlsx");
  fs.writeFileSync(reportFile, "xlsx");

  const app = createMockApp();
  const state = { enabled: true, intervalDays: 7, lastStatus: "completed", lastResult: { issueCount: 1 } };
  registerLaunchingPlanMonitorRoutes(app, {
    outputDir: root,
    monitor: {
      getState: () => state,
      getLastReportPath: () => reportFile,
      runCheck: async () => ({ result: { issueCount: 1 }, reportPath: reportFile, state })
    }
  });

  const statusRes = createMockRes();
  app.handlers.get("GET /api/monitor/launching-plan/status")({}, statusRes);
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.body.ok, true);
  assert.equal(statusRes.body.monitor.intervalDays, 7);

  const runRes = createMockRes();
  await app.handlers.get("POST /api/monitor/launching-plan/run")({}, runRes);
  assert.equal(runRes.statusCode, 200);
  assert.equal(runRes.body.ok, true);
  assert.equal(runRes.body.result.issueCount, 1);

  const reportRes = createMockRes();
  app.handlers.get("GET /api/monitor/launching-plan/report")({}, reportRes);
  assert.equal(reportRes.statusCode, 200);
  assert.equal(reportRes.downloaded.filename, "report.xlsx");
});
