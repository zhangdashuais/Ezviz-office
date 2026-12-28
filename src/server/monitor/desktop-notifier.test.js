const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  effectiveSeverity,
  filterBySeverity,
  buildToastPayload,
  sendWindowsToast,
  createDesktopNotifier,
} = require("./desktop-notifier");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-toast-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("effectiveSeverity and filterBySeverity respect explicit severity and defaults", () => {
  assert.equal(effectiveSeverity({ page: "ops", severity: "high" }), "high");
  assert.equal(effectiveSeverity({ page: "ops", severity: "medium" }), "medium");
  assert.equal(effectiveSeverity({ page: "ops", severity: "low" }), "low");
  assert.equal(effectiveSeverity({ page: "quota" }), "medium");
  assert.equal(effectiveSeverity({ page: "plan" }), "high");

  const list = [
    { id: "1", page: "ops", severity: "high" },
    { id: "2", page: "quota" },
    { id: "3", page: "plan" },
  ];
  assert.deepEqual(
    filterBySeverity(list, "high").map((item) => item.id),
    ["1", "3"],
  );
  assert.deepEqual(
    filterBySeverity(list, "all").map((item) => item.id),
    ["1", "2", "3"],
  );
});

test("buildToastPayload formats single and grouped alerts with sorted priority and URLs", () => {
  const single = buildToastPayload(
    [
      {
        id: "a1",
        page: "ops",
        severity: "high",
        title: "US · 逾期未上线",
        tag: "LP 专题页",
        detail: "已超过期望日期",
      },
    ],
    { baseUrl: "http://127.0.0.1:3218/" },
  );
  assert.equal(single.title, "运维提需 · US · 逾期未上线");
  assert.equal(single.body, "[LP 专题页] 已超过期望日期");
  assert.equal(single.url, "http://127.0.0.1:3218/#ops");

  const samePageMulti = buildToastPayload(
    [
      { id: "m1", page: "ops", severity: "medium", title: "即将到期", tag: "运维提需" },
      { id: "h1", page: "ops", severity: "high", title: "逾期未上线", tag: "LP 专题页" },
    ],
    { baseUrl: "http://127.0.0.1:3218" },
  );
  assert.equal(samePageMulti.title, "新增 2 条监测告警（1 条高优）");
  assert.match(samePageMulti.body.split("\n")[0], /逾期未上线/);
  assert.equal(samePageMulti.url, "http://127.0.0.1:3218/#ops");

  const crossPageMany = buildToastPayload(
    [
      { id: "1", page: "quota", title: "额度偏低", tag: "5%" },
      { id: "2", page: "plan", title: "页面未上线", tag: "US" },
      { id: "3", page: "health", severity: "medium", title: "Title 重复", tag: "SEO" },
      { id: "4", page: "wtb", severity: "high", title: "购买链接失效", tag: "Amazon" },
    ],
    { baseUrl: "http://127.0.0.1:3218" },
  );
  assert.equal(crossPageMany.title, "新增 4 条监测告警（2 条高优）");
  assert.equal(crossPageMany.url, "http://127.0.0.1:3218/#alerts");
  const lines = crossPageMany.body.split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[3], /及其他 1 条/);
});

test("sendWindowsToast encodes payload as UTF-8 Base64 env var and rejects non-win32", async () => {
  await assert.rejects(
    sendWindowsToast({ title: "x" }, { platform: "linux" }),
    /仅支持 Windows/,
  );

  let captured = null;
  const result = await sendWindowsToast(
    { title: "测试标题", body: "中文内容", url: "http://127.0.0.1:3218/#alerts" },
    {
      platform: "win32",
      execFileImpl: async (_file, args, opts) => {
        captured = { args, opts };
        return { stdout: JSON.stringify({ ok: true, appId: "Ezviz.PrivateMonitor", setting: "Enabled" }) };
      },
    },
  );
  assert.equal(result.ok, true);
  assert.ok(captured.opts.env.EZVIZ_TOAST_B64);
  const decoded = JSON.parse(Buffer.from(captured.opts.env.EZVIZ_TOAST_B64, "base64").toString("utf8"));
  assert.equal(decoded.title, "测试标题");
  assert.equal(decoded.body, "中文内容");
});

test("createDesktopNotifier seeds baseline, deduplicates, re-notifies on recurrence, and filters severity", async (t) => {
  const statePath = path.join(tempDir(t), "desktop-notifications.json");
  let alerts = [
    { id: "base-1", page: "ops", severity: "high", title: "历史高优", tag: "OPS", detail: "d1" },
  ];
  const sent = [];

  const notifier = createDesktopNotifier({
    statePath,
    baseUrl: "http://127.0.0.1:3218",
    platform: "win32",
    getSnapshot: async () => ({ alerts }),
    collectAlertsFn: (snap) => snap.alerts,
    sendToastFn: async (payload) => {
      sent.push(payload);
      return { ok: true };
    },
  });

  // 1. First run seeds baseline without popping toasts
  const seed = await notifier.checkOnce();
  assert.equal(seed.seeded, true);
  assert.equal(seed.notified, 0);
  assert.equal(sent.length, 0);
  assert.equal(notifier.getState().trackedCount, 1);

  // 2. Persistent alert does not re-notify
  const repeat = await notifier.checkOnce();
  assert.equal(repeat.notified, 0);
  assert.equal(sent.length, 0);

  // 3. New alert notifies once
  alerts = [
    ...alerts,
    { id: "new-med", page: "health", severity: "medium", title: "SEO 提醒", tag: "SEO", detail: "d2" },
  ];
  const firstNew = await notifier.checkOnce();
  assert.equal(firstNew.notified, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /SEO 提醒/);

  // 4. Filter high-only suppresses medium
  notifier.updateSettings({ minSeverity: "high" });
  alerts = [
    ...alerts,
    { id: "med-2", page: "quota", title: "额度偏低", tag: "10%", detail: "d3" },
  ];
  const filtered = await notifier.checkOnce();
  assert.equal(filtered.freshCount, 1);
  assert.equal(filtered.eligibleCount, 0);
  assert.equal(filtered.notified, 0);
  assert.equal(sent.length, 1);

  // 5. Resolved alert is pruned; recurring alert notifies again
  alerts = [{ id: "new-med", page: "health", severity: "medium", title: "SEO 提醒", tag: "SEO", detail: "d2" }];
  await notifier.checkOnce();
  alerts = [
    ...alerts,
    { id: "base-1", page: "ops", severity: "high", title: "历史高优", tag: "OPS", detail: "again" },
  ];
  const recurred = await notifier.checkOnce();
  assert.equal(recurred.notified, 1);
  assert.equal(sent.length, 2);

  // 6. Disabled notifier suppresses toasts
  notifier.updateSettings({ enabled: false });
  alerts = [
    ...alerts,
    { id: "high-off", page: "ops", severity: "high", title: "静默期告警", tag: "OPS", detail: "d4" },
  ];
  const suppressed = await notifier.checkOnce();
  assert.equal(suppressed.notified, 0);
  assert.equal(sent.length, 2);

  // 7. Settings persist across reloads
  const reloaded = createDesktopNotifier({ statePath, platform: "win32" });
  assert.equal(reloaded.getState().enabled, false);
  assert.equal(reloaded.getState().minSeverity, "high");
  assert.equal(reloaded.getState().history.length, 2);
});

test("createDesktopNotifier handles toast failures safely and supports sendTest", async (t) => {
  const statePath = path.join(tempDir(t), "desktop-notifications.json");
  let fail = true;
  const notifier = createDesktopNotifier({
    statePath,
    baseUrl: "http://127.0.0.1:3218",
    platform: "win32",
    getSnapshot: async () => ({}),
    collectAlertsFn: () => [],
    sendToastFn: async () => {
      if (fail) throw new Error("toast blocked");
      return { ok: true };
    },
  });

  await assert.rejects(notifier.sendTest(), /toast blocked/);
  assert.equal(notifier.getState().lastError, "toast blocked");
  assert.equal(notifier.getState().history[0].kind, "test");
  assert.equal(notifier.getState().history[0].ok, false);

  fail = false;
  const ok = await notifier.sendTest();
  assert.equal(ok.ok, true);
  assert.equal(notifier.getState().lastError, null);
  assert.equal(notifier.getState().history[0].ok, true);
});
