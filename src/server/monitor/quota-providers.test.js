const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const {
  parseCodexRateLimits,
  queryCodexQuota,
  parseAntigravityUsageOutput,
} = require("./quota-providers");
const { createQuotaMonitor } = require("./quota");

test("parseCodexRateLimits converts usedPercent to remaining percent and maps windows", () => {
  const result = parseCodexRateLimits(
    {
      rateLimits: {
        primary: { usedPercent: 92, windowDurationMins: 300, resetsAt: 1797923248 },
        secondary: { usedPercent: 42.5, windowDurationMins: 10080, resetsAt: 1798339898 },
        credits: { hasCredits: true, unlimited: false, balance: "12.50" },
      },
    },
    "2026-12-22T05:00:00.000Z",
  );
  assert.equal(result.name, "Codex");
  assert.equal(result.error, null);
  assert.equal(result.metrics.length, 3);
  assert.deepEqual(result.metrics[0], {
    name: "Codex · 5 小时",
    percent: 8,
    value: "8%",
    reset: new Date(1797923248 * 1000).toISOString(),
  });
  assert.deepEqual(result.metrics[1], {
    name: "Codex · 每周",
    percent: 57.5,
    value: "57.5%",
    reset: new Date(1798339898 * 1000).toISOString(),
  });
  assert.deepEqual(result.metrics[2], {
    name: "Codex · 额外额度",
    percent: null,
    value: "12.50",
    reset: null,
  });
  assert.throws(() => parseCodexRateLimits({}), /有效的额度数据/);
});

test("queryCodexQuota performs initialize -> initialized -> account/rateLimits/read handshake", async () => {
  const sent = [];
  const spawnImpl = (bin, args) => {
    assert.equal(bin, "mock-codex.exe");
    assert.deepEqual(args, ["app-server", "--stdio"]);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
    };
    let buf = "";
    child.stdin.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        sent.push(msg.method);
        if (msg.id === 1) {
          child.stdout.write(JSON.stringify({ id: 1, result: {} }) + "\n");
        } else if (msg.id === 2) {
          child.stdout.write(
            JSON.stringify({
              id: 2,
              result: {
                rateLimits: {
                  primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1800000000 },
                },
              },
            }) + "\n",
          );
        }
      }
    });
    return child;
  };
  const data = await queryCodexQuota({ binary: "mock-codex.exe", spawnImpl });
  assert.deepEqual(sent, ["initialize", "initialized", "account/rateLimits/read"]);
  assert.equal(data.metrics[0].percent, 75);
  assert.equal(data.metrics[0].name, "Codex · 5 小时");
});

test("parseAntigravityUsageOutput supports JSON shapes and plain-text fallback", () => {
  const fromJson = parseAntigravityUsageOutput(
    JSON.stringify({
      quotas: [
        { group: "Gemini Flash / Pro", window: "5h", remainingPercent: 84.2, resetAt: "2026-12-22T10:00:00Z" },
        { group: "Claude Sonnet", window: "weekly", usedPercent: 30, resetAt: "2026-12-29T00:00:00Z" },
        { group: "Gemini", window: "5h", remainingFraction: 0.5 },
      ],
    }),
    "2026-12-22T05:00:00.000Z",
  );
  assert.equal(fromJson.metrics.length, 3);
  assert.deepEqual(fromJson.metrics[0], {
    name: "Gemini · 5 小时",
    percent: 84.2,
    value: "84.2%",
    reset: "2026-12-22T10:00:00.000Z",
  });
  assert.deepEqual(fromJson.metrics[1], {
    name: "Claude / GPT · 每周",
    percent: 70,
    value: "70%",
    reset: "2026-12-29T00:00:00.000Z",
  });
  assert.equal(fromJson.metrics[2].percent, 50);

  const fromText = parseAntigravityUsageOutput("Gemini weekly remaining: 62.5%\nClaude 5h: 90%");
  assert.equal(fromText.metrics.length, 2);
  assert.equal(fromText.metrics[0].name, "Gemini · 每周");
  assert.equal(fromText.metrics[0].percent, 62.5);
  assert.equal(fromText.metrics[1].name, "Claude / GPT · 5 小时");
  assert.equal(fromText.metrics[1].percent, 90);
});

test("parseAntigravityUsageOutput parses live agy v1.6.1 command.data.groups schema", () => {
  const raw = JSON.stringify({
    conversation_id: "",
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        description: "desc",
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.4881604313850403, reset_time: "2026-12-27T07:35:26Z" },
              { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0.4964998662471771, reset_time: "2026-12-22T06:51:20Z" },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.5, reset_time: "2026-12-27T10:41:29Z" },
              { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1 },
            ],
          },
        ],
      },
    },
  });
  const parsed = parseAntigravityUsageOutput(raw, "2026-12-22T06:12:00.000Z");
  assert.equal(parsed.metrics.length, 4);
  assert.deepEqual(parsed.metrics[0], {
    name: "Gemini · 每周",
    percent: 48.8,
    value: "48.8%",
    reset: "2026-12-27T07:35:26.000Z",
  });
  assert.deepEqual(parsed.metrics[1], {
    name: "Gemini · 5 小时",
    percent: 49.6,
    value: "49.6%",
    reset: "2026-12-22T06:51:20.000Z",
  });
  assert.deepEqual(parsed.metrics[2], {
    name: "Claude / GPT · 每周",
    percent: 50,
    value: "50%",
    reset: "2026-12-27T10:41:29.000Z",
  });
  assert.deepEqual(parsed.metrics[3], {
    name: "Claude / GPT · 5 小时",
    percent: 100,
    value: "100%",
    reset: null,
  });
});

test("createQuotaMonitor reports native-cli mode without QuotaMonitor.exe and marks missing agy as uninstalled", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quota-native-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const monitor = createQuotaMonitor(root, {
    local: root,
    detectCapabilities: () => ({ codexCli: true, agyCli: false, desktopExe: false }),
    provider: async (name) => {
      if (name === "Antigravity") {
        throw Object.assign(new Error("未安装 Antigravity CLI"), { code: "CLI_NOT_INSTALLED" });
      }
      return {
        name: "Codex",
        error: null,
        updated: new Date().toISOString(),
        metrics: [{ name: "Codex · 5 小时", percent: 80, value: "80%", reset: null }],
      };
    },
  });
  const initial = await monitor.status();
  assert.equal(initial.available, true);
  assert.equal(initial.mode, "native-cli");
  assert.equal(initial.desktopAvailable, false);

  const refreshed = await monitor.refresh();
  const codex = refreshed.sources.find((s) => s.name === "Codex");
  const agy = refreshed.sources.find((s) => s.name === "Antigravity");
  assert.equal(codex.metrics[0].percent, 80);
  assert.equal(codex.uninstalled, undefined);
  assert.equal(agy.uninstalled, true);
  assert.match(agy.error, /未安装 Antigravity CLI/);
});

test("createQuotaMonitor exposes hourly autoRefresh schedule and supports start/stop", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quota-sched-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const monitor = createQuotaMonitor(root, {
    local: root,
    autoRefreshIntervalMs: 3600_000,
    detectCapabilities: () => ({ codexCli: true, agyCli: true, desktopExe: false }),
    provider: async (name) => ({
      name,
      error: null,
      updated: new Date().toISOString(),
      metrics: [{ name: `${name} · 5 小时`, percent: 50, value: "50%", reset: null }],
    }),
  });
  const before = await monitor.status();
  assert.equal(before.autoRefresh.enabled, false);
  assert.equal(before.autoRefresh.intervalMs, 3600_000);
  monitor.start();
  await new Promise((r) => setTimeout(r, 20));
  const started = await monitor.status();
  assert.equal(started.autoRefresh.enabled, true);
  assert.ok(started.autoRefresh.nextRunAt);
  monitor.stop();
  const stopped = await monitor.status();
  assert.equal(stopped.autoRefresh.enabled, false);
  assert.equal(stopped.autoRefresh.nextRunAt, null);
});
