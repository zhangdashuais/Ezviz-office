const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { registerCategoryLiveSyncRoutes } = require("./category-live-sync-routes");

function mockApp() {
  const routes = new Map();
  return {
    routes,
    get(p, h) { routes.set(`GET ${p}`, h); },
    post(p, h) { routes.set(`POST ${p}`, h); }
  };
}

function mockRes() {
  return {
    statusCode: 200,
    payload: null,
    downloaded: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.payload = data; return this; },
    download(filePath, name) { this.downloaded = { filePath, name }; return this; }
  };
}

test("category live sync routes expose status, preview, run, and safe report download", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cat-live-routes-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const outputDir = path.join(root, "reports");
  fs.mkdirSync(outputDir, { recursive: true });
  const validReport = path.join(outputDir, "sync.xlsx");
  fs.writeFileSync(validReport, "ok");
  const scriptPath = path.join(root, "script.gs");
  fs.writeFileSync(scriptPath, "function doPost() {}");
  let reportPath = validReport;

  const calls = [];
  const app = mockApp();
  registerCategoryLiveSyncRoutes(app, {
    outputDir,
    appsScriptPath: scriptPath,
    monitor: {
      getState: () => ({ liveSyncEnabled: true, nextRunAt: "2026-12-25T12:00:00Z" }),
      runCheck: async (opts) => {
        calls.push({ combined: opts });
        return { state: { lastStatus: "completed" } };
      }
    },
    feature: {
      getState: () => ({ lastStatus: "completed", enabled: true, sheetsConnected: false, webhookConfigured: true }),
      getLastReportPath: () => reportPath,
      configureWebhook: async (opts) => {
        calls.push({ webhook: opts });
        return { configured: true, ping: { title: "Plan" }, state: { webhookConfigured: true } };
      },
      runSync: async (opts) => {
        calls.push(opts);
        return { result: { writeMode: "preview-only" }, reportPath: validReport, state: { lastStatus: "completed" } };
      }
    }
  });

  const scriptRes = {
    body: "",
    contentType: "",
    type(t) { this.contentType = t; return this; },
    send(v) { this.body = v; return this; }
  };
  app.routes.get("GET /api/monitor/category-live-sync/script")({}, scriptRes);
  assert.match(scriptRes.body, /doPost/);

  const whRes = mockRes();
  await app.routes.get("POST /api/monitor/category-live-sync/webhook")({ body: { webhookUrl: "https://script.google.com/macros/s/id/exec", webhookSecret: "abc" } }, whRes);
  assert.equal(whRes.payload.ok, true);
  assert.equal(whRes.payload.configured, true);

  const statusRes = mockRes();
  app.routes.get("GET /api/monitor/category-live-sync/status")({}, statusRes);
  assert.equal(statusRes.payload.ok, true);

  const previewRes = mockRes();
  await app.routes.get("POST /api/monitor/category-live-sync/preview")({}, previewRes);
  assert.deepEqual(calls[1], { source: "preview", dryRun: true });
  assert.equal(previewRes.payload.ok, true);

  const runRes = mockRes();
  await app.routes.get("POST /api/monitor/category-live-sync/run")({}, runRes);
  assert.deepEqual(calls[2], { combined: { source: "manual" } });
  assert.equal(runRes.payload.sync.nextRunAt, "2026-12-25T12:00:00Z");
  assert.equal(runRes.payload.ok, true);

  const dlRes = mockRes();
  app.routes.get("GET /api/monitor/category-live-sync/report")({}, dlRes);
  assert.equal(dlRes.downloaded.name, "sync.xlsx");

  reportPath = path.join(root, "outside.xlsx");
  fs.writeFileSync(reportPath, "bad");
  const blockedRes = mockRes();
  app.routes.get("GET /api/monitor/category-live-sync/report")({}, blockedRes);
  assert.equal(blockedRes.statusCode, 403);
});
