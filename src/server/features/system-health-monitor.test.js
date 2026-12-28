const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { evaluateSystemHealth, createSystemHealthMonitor } = require("./system-health-monitor");

test("evaluateSystemHealth reports missing QuotaMonitor, disconnected Google, and stale heartbeats", () => {
  const nowMs = Date.parse("2026-12-21T12:00:00Z");
  const res = evaluateSystemHealth({
    nowMs,
    quota: { available: false, sources: [] },
    google: { connected: false },
    webhookConfigured: false,
    heartbeats: [
      { key: "campaign", label: "Campaign", enabled: true, lastFinishedAt: "2026-12-10T00:00:00Z", lastStatus: "completed", staleHours: 72 },
      { key: "ops", label: "Ops", enabled: true, lastFinishedAt: "2026-12-21T11:00:00Z", lastStatus: "failed", lastError: "timeout", staleHours: 36 },
      { key: "plan", label: "Plan", enabled: true, lastFinishedAt: "2026-12-21T10:00:00Z", lastStatus: "completed", staleHours: 192 }
    ]
  });
  assert.equal(res.overallStatus, "error");
  assert.ok(res.counts.error >= 2);
  assert.ok(res.counts.warn >= 2);
  assert.ok(res.checks.some((c) => c.id === "sys::quota-exe" && c.status === "error"));
  assert.ok(res.checks.some((c) => c.id === "sys::hb::campaign" && c.status === "warn"));
  assert.ok(res.checks.some((c) => c.id === "sys::hb::ops" && c.status === "error"));
  assert.ok(res.checks.some((c) => c.id === "sys::hb::plan" && c.status === "ok"));
});

test("createSystemHealthMonitor recognizes webhookUrl/webhookSecret saved in category-live-sync-webhook.json", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sys-health-"));
  const webhookPath = path.join(dir, "category-live-sync-webhook.json");
  fs.writeFileSync(webhookPath, JSON.stringify({
    webhookUrl: "https://script.google.com/macros/s/test/exec",
    webhookSecret: "secret-123"
  }));
  try {
    const monitor = createSystemHealthMonitor({
      rootDir: dir,
      webhookConfigPath: webhookPath
    });
    const res = await monitor.check();
    const webhookCheck = res.checks.find((c) => c.id === "sys::webhook");
    assert.equal(webhookCheck?.status, "ok");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("evaluateSystemHealth reports ok for native-cli mode when Codex succeeds and Antigravity is uninstalled", () => {
  const nowMs = Date.parse("2026-12-22T06:00:00Z");
  const res = evaluateSystemHealth({
    nowMs,
    quota: {
      available: true,
      mode: "native-cli",
      at: "2026-12-22T05:30:00Z",
      sources: [
        { name: "Codex", error: null, metrics: [{ name: "Codex · 5 小时", percent: 60 }] },
        { name: "Antigravity", error: "未安装 agy", uninstalled: true, metrics: [] },
      ],
    },
    google: { connected: true, authMode: "oauth", sheetsConnected: true },
    webhookConfigured: true,
    heartbeats: [],
  });
  assert.equal(res.overallStatus, "ok");
  const check = res.checks.find((c) => c.id === "sys::quota-ok");
  assert.equal(check?.status, "ok");
  assert.match(check?.label || "", /内置 CLI/);
  assert.match(check?.detail || "", /Antigravity/);
});

test("createSystemHealthMonitor derives heartbeat staleHours from each monitor intervalMs", async () => {
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  const nowMs = Date.parse("2026-12-25T08:00:00Z");
  const withinThreshold = new Date(nowMs - 70 * 60 * 60 * 1000).toISOString();
  const pastThreshold = new Date(nowMs - 98 * 60 * 60 * 1000).toISOString();
  const monitor = createSystemHealthMonitor({
    now: () => nowMs,
    monitors: {
      ops: { getState: () => ({ enabled: true, intervalMs: threeDaysMs, lastFinishedAt: withinThreshold, lastStatus: "completed" }) },
      health: { getState: () => ({ enabled: true, intervalMs: threeDaysMs, lastFinishedAt: pastThreshold, lastStatus: "completed" }) }
    }
  });
  const res = await monitor.check();
  assert.equal(res.checks.find((c) => c.id === "sys::hb::ops-request")?.status, "ok");
  const healthCheck = res.checks.find((c) => c.id === "sys::hb::site-health-seo");
  assert.equal(healthCheck?.status, "warn");
  assert.match(healthCheck?.detail || "", /超过 96 小时阈值/);
});
