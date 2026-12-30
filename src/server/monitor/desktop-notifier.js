const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { collectAlerts: defaultCollectAlerts, alertRoute } = require("../../../monitor/data.js");

const execFileAsync = promisify(execFile);

const DEFAULT_POLL_INTERVAL_MS = 30_000;
const DEFAULT_APP_ID = "Ezviz.PrivateMonitor";
const DEFAULT_APP_NAME = "EZVIZ 监测中心";
const MAX_HISTORY_ITEMS = 20;

const PAGE_LABELS = {
  cloud: "Windy 云端待办",
  plan: "上线计划",
  ops: "运维提需",
  quota: "AI 额度",
  health: "站点与 SEO",
  products: "产品详情页 TDK",
  site: "官网巡查",
  campaign: "活动链接",
  wtb: "WTB 链接",
  analytics: "GA4 / GSC",
  system: "服务心跳",
  alerts: "告警中心",
};

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 };
const VALID_MIN_SEVERITIES = new Set(["all", "high"]);

function stripControlChars(value) {
  return String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "").trim();
}

function trimText(value, max) {
  const clean = stripControlChars(value);
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(0, max - 1)) + "…";
}

function effectiveSeverity(alert) {
  const sev = alert?.severity;
  if (sev === "high" || sev === "medium" || sev === "low") return sev;
  if (alert?.page === "quota") return "medium";
  return "high";
}

function filterBySeverity(alerts, minSeverity = "all") {
  const list = Array.isArray(alerts) ? alerts : [];
  if (minSeverity === "high") {
    return list.filter((item) => effectiveSeverity(item) === "high");
  }
  return list;
}

function buildToastPayload(alerts, { baseUrl = "http://127.0.0.1:3218" } = {}) {
  const list = Array.isArray(alerts) ? alerts.filter(Boolean) : [];
  const normalizedBase = String(baseUrl || "http://127.0.0.1:3218").replace(/\/+$/, "");

  if (list.length === 0) {
    return {
      title: DEFAULT_APP_NAME,
      body: "暂无新增告警",
      url: `${normalizedBase}/#alerts`,
    };
  }

  if (list.length === 1) {
    const item = list[0];
    const pageLabel = item.section === "links" ? "活动链接" : PAGE_LABELS[item.page] || "监测告警";
    const title = trimText(`${pageLabel} · ${item.title || "异常提醒"}`, 80);
    const body = trimText(`${item.tag ? `[${item.tag}] ` : ""}${item.detail || ""}`, 220);
    const url = `${normalizedBase}/#${alertRoute(item)}`;
    return { title, body, url };
  }

  const sorted = [...list].sort(
    (a, b) => (SEVERITY_RANK[effectiveSeverity(a)] ?? 9) - (SEVERITY_RANK[effectiveSeverity(b)] ?? 9),
  );
  const highCount = sorted.filter((item) => effectiveSeverity(item) === "high").length;
  const title =
    highCount > 0
      ? `新增 ${sorted.length} 条监测告警（${highCount} 条高优）`
      : `新增 ${sorted.length} 条监测告警`;

  const lines = sorted.slice(0, 3).map((item) => {
    const tag = item.tag || PAGE_LABELS[item.page] || "告警";
    return trimText(`• [${tag}] ${item.title || "异常提醒"}`, 70);
  });
  if (sorted.length > 3) {
    lines.push(`…及其他 ${sorted.length - 3} 条，点击查看全部`);
  }

  const uniquePages = new Set(sorted.map(alertRoute));
  const targetPage = uniquePages.size === 1 ? [...uniquePages][0] : "alerts";
  return {
    title,
    body: lines.join("\n"),
    url: `${normalizedBase}/#${targetPage}`,
  };
}

async function sendWindowsToast(payload, options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") {
    throw Object.assign(new Error("仅支持 Windows 系统桌面通知"), { statusCode: 400 });
  }
  const execFileImpl = options.execFileImpl || execFileAsync;
  const scriptPath = options.scriptPath || path.join(__dirname, "send-toast.ps1");
  const timeoutMs = Number(options.timeoutMs) || 15_000;
  const shell = path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const encoded = Buffer.from(JSON.stringify(payload || {}), "utf8").toString("base64");
  const { stdout } = await execFileImpl(
    shell,
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
    {
      windowsHide: true,
      timeout: timeoutMs,
      env: { ...process.env, EZVIZ_TOAST_B64: encoded },
    },
  );
  let parsed;
  try {
    parsed = JSON.parse(String(stdout || "").trim());
  } catch {
    throw new Error("发送 Windows 通知失败：脚本返回无效 JSON");
  }
  if (!parsed?.ok) {
    throw new Error(parsed?.error || "发送 Windows 通知失败");
  }
  return parsed;
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return {};
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function createDesktopNotifier(options = {}) {
  const statePath = options.statePath || path.resolve("runtime", "desktop-notifications.json");
  const baseUrl = String(options.baseUrl || "http://127.0.0.1:3218").replace(/\/+$/, "");
  const getSnapshot = options.getSnapshot;
  const collectAlertsFn = options.collectAlertsFn || defaultCollectAlerts;
  const sendToastFn = options.sendToastFn || ((payload) => sendWindowsToast(payload, { platform }));
  const pollIntervalMs = Math.max(1000, Number(options.pollIntervalMs) || DEFAULT_POLL_INTERVAL_MS);
  const nowFn = options.now || (() => Date.now());
  const platform = options.platform ?? process.platform;
  const appId = options.appId || DEFAULT_APP_ID;
  const appName = options.appName || DEFAULT_APP_NAME;

  const saved = readJsonFile(statePath);
  let state = {
    enabled:
      typeof saved.enabled === "boolean"
        ? saved.enabled
        : platform === "win32" && process.env.EZVIZ_DESKTOP_NOTIFY !== "0",
    minSeverity: VALID_MIN_SEVERITIES.has(saved.minSeverity) ? saved.minSeverity : "all",
    silent: Boolean(saved.silent),
    initialized: Boolean(saved.initialized),
    seenIds: Array.isArray(saved.seenIds) ? saved.seenIds.map(String) : [],
    lastCheckedAt: saved.lastCheckedAt || null,
    lastNotifiedAt: saved.lastNotifiedAt || null,
    lastError: saved.lastError || null,
    history: Array.isArray(saved.history) ? saved.history.slice(0, MAX_HISTORY_ITEMS) : [],
  };

  let timer = null;
  let running = false;
  let checkingPromise = null;

  function persist() {
    writeJsonAtomic(statePath, state);
  }

  function pushHistory(entry) {
    state.history = [entry, ...state.history].slice(0, MAX_HISTORY_ITEMS);
  }

  function getState() {
    return {
      supported: platform === "win32",
      enabled: state.enabled,
      minSeverity: state.minSeverity,
      silent: state.silent,
      initialized: state.initialized,
      trackedCount: state.seenIds.length,
      pollIntervalMs,
      lastCheckedAt: state.lastCheckedAt,
      lastNotifiedAt: state.lastNotifiedAt,
      lastError: state.lastError,
      history: state.history,
    };
  }

  function updateSettings({ enabled, minSeverity, silent } = {}) {
    if (enabled !== undefined) {
      if (typeof enabled !== "boolean") {
        throw Object.assign(new Error("enabled 必须是布尔值"), { statusCode: 400 });
      }
      state.enabled = enabled;
    }
    if (silent !== undefined) {
      if (typeof silent !== "boolean") {
        throw Object.assign(new Error("silent 必须是布尔值"), { statusCode: 400 });
      }
      state.silent = silent;
    }
    if (minSeverity !== undefined) {
      if (!VALID_MIN_SEVERITIES.has(minSeverity)) {
        throw Object.assign(new Error("minSeverity 仅支持 all 或 high"), { statusCode: 400 });
      }
      state.minSeverity = minSeverity;
    }
    persist();
    return getState();
  }

  async function checkOnce({ notify = true } = {}) {
    if (checkingPromise) return checkingPromise;
    checkingPromise = (async () => {
      const nowIso = new Date(nowFn()).toISOString();
      if (typeof getSnapshot !== "function") {
        const err = new Error("未配置告警快照读取函数");
        state.lastError = err.message;
        persist();
        return { error: err.message };
      }

      let snapshot;
      try {
        snapshot = await getSnapshot();
      } catch (error) {
        const message = error?.message || String(error);
        state.lastError = message;
        state.lastCheckedAt = nowIso;
        persist();
        return { error: message };
      }

      const alerts = collectAlertsFn({ ...snapshot, archived: new Set() }) || [];
      const currentIds = [...new Set(alerts.map((item) => String(item?.id || "")).filter(Boolean))];

      if (!state.initialized) {
        state.initialized = true;
        state.seenIds = currentIds;
        state.lastCheckedAt = nowIso;
        state.lastError = null;
        persist();
        return { seeded: true, notified: 0, activeCount: alerts.length };
      }

      const prevSeen = new Set(state.seenIds || []);
      const freshAlerts = alerts.filter((item) => item?.id && !prevSeen.has(String(item.id)));
      const eligible = filterBySeverity(freshAlerts, state.minSeverity);

      let sentOk = false;
      let sendError = null;
      if (notify && state.enabled && platform === "win32" && eligible.length > 0) {
        const payload = buildToastPayload(eligible, { baseUrl });
        try {
          await sendToastFn({ ...payload, silent: state.silent, appId, appName });
          sentOk = true;
          state.lastNotifiedAt = nowIso;
          state.lastError = null;
          pushHistory({
            at: nowIso,
            kind: "alert",
            ok: true,
            count: eligible.length,
            title: payload.title,
            url: payload.url,
          });
        } catch (error) {
          sendError = error?.message || String(error);
          state.lastError = sendError;
          pushHistory({
            at: nowIso,
            kind: "alert",
            ok: false,
            count: eligible.length,
            title: payload.title,
            error: sendError,
          });
        }
      }

      state.seenIds = currentIds;
      state.lastCheckedAt = nowIso;
      persist();
      return {
        seeded: false,
        freshCount: freshAlerts.length,
        eligibleCount: eligible.length,
        notified: sentOk ? eligible.length : 0,
        error: sendError,
      };
    })();

    try {
      return await checkingPromise;
    } finally {
      checkingPromise = null;
    }
  }

  async function sendTest() {
    const nowIso = new Date(nowFn()).toISOString();
    const payload = {
      title: "EZVIZ 监测中心 · 测试通知",
      body: "Windows 右下角系统通知已开启，点击可直达告警中心。",
      url: `${baseUrl}/#alerts`,
      silent: state.silent,
      appId,
      appName,
    };
    try {
      const toast = await sendToastFn(payload);
      state.lastNotifiedAt = nowIso;
      state.lastError = null;
      pushHistory({
        at: nowIso,
        kind: "test",
        ok: true,
        count: 1,
        title: payload.title,
        url: payload.url,
      });
      persist();
      return { ok: true, toast, state: getState() };
    } catch (error) {
      const message = error?.message || String(error);
      state.lastError = message;
      pushHistory({
        at: nowIso,
        kind: "test",
        ok: false,
        count: 1,
        title: payload.title,
        error: message,
      });
      persist();
      throw error;
    }
  }

  function start() {
    if (running) return;
    running = true;
    const elapsed = state.lastCheckedAt ? nowFn() - Date.parse(state.lastCheckedAt) : Infinity;
    const shouldCheckNow = !state.initialized || !Number.isFinite(elapsed) || elapsed >= pollIntervalMs;
    const initialDelayMs = shouldCheckNow ? 3000 : Math.max(3000, pollIntervalMs - elapsed);

    const scheduleNext = (delayMs) => {
      if (!running) return;
      timer = setTimeout(async () => {
        timer = null;
        try {
          await checkOnce();
        } catch (err) {
          console.warn("[desktop-notifier] 定时检查失败:", err?.message || err);
        }
        if (running) scheduleNext(pollIntervalMs);
      }, delayMs);
      timer.unref?.();
    };

    scheduleNext(initialDelayMs);
  }

  function stop() {
    running = false;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  return {
    getState,
    updateSettings,
    checkOnce,
    sendTest,
    start,
    stop,
  };
}

module.exports = {
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_APP_ID,
  DEFAULT_APP_NAME,
  PAGE_LABELS,
  effectiveSeverity,
  filterBySeverity,
  buildToastPayload,
  sendWindowsToast,
  createDesktopNotifier,
};
