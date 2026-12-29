const path = require("node:path");
const fs = require("node:fs/promises");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const {
  AGY_INSTALL_HINT,
  detectQuotaCapabilities,
  queryCodexQuota,
  queryAntigravityQuota,
} = require("./quota-providers");

const run = promisify(execFile);
const names = ["Codex", "Antigravity"];
const cooldown = 30_000;
const DEFAULT_AUTO_REFRESH_MS = 60 * 60 * 1000;

function timestamp(value) {
  const match = /^\/Date\((-?\d+)\)\/$/.exec(value);
  const date = new Date(match ? Number(match[1]) : value || NaN);
  return date.getTime() > 0 ? date.toISOString() : null;
}

// The desktop app writes .NET JavaScriptSerializer dates and keeps previous rows on failure.
function normalize(snapshot) {
  if (!Array.isArray(snapshot?.Rows)) return [];
  return snapshot.Rows.filter((source) => names.includes(source?.Name)).map((source) => ({
    name: source.Name,
    error: source.Error ? String(source.Error) : null,
    updated: timestamp(source.Updated),
    metrics: (Array.isArray(source.Rows) ? source.Rows : [])
      .filter((row) => row?.Name)
      .map((row) => ({
        name: String(row.Name).trim(),
        percent: Number.isFinite(row.Percent) && row.Percent >= 0 && row.Percent <= 100 ? row.Percent : null,
        value: String(row.Value ?? "—"),
        reset: timestamp(row.Reset),
      })),
  }));
}

async function queryLegacyExe(name, exe) {
  const shell = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const { stdout } = await run(
    shell,
    ["-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "query-quota.ps1"), name, exe],
    { windowsHide: true, timeout: 35_000 },
  );
  const rows = JSON.parse(stdout);
  if (rows?.error) throw new Error(rows.error);
  if (!Array.isArray(rows) || !rows.length) throw new Error("客户端没有返回额度");
  return normalize({ Rows: [{ Name: name, Rows: rows, Updated: new Date() }] })[0];
}

async function readJson(file) {
  try {
    return JSON.parse((await fs.readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return null;
  } // The other process may still be writing the file.
}

function createQuotaMonitor(
  root,
  {
    provider,
    local = process.env.LOCALAPPDATA,
    detectCapabilities,
    executablePath = process.env.EZVIZ_QUOTA_EXE_PATH || path.join(root, "QuotaMonitor.exe"),
    autoRefreshIntervalMs = DEFAULT_AUTO_REFRESH_MS,
  } = {},
) {
  const desktopFile = path.join(local || root, "QuotaMonitor", "settings.json");
  const webFile = path.join(root, "runtime", "quota.json");
  const exe = path.resolve(executablePath);
  let busy = false;
  let lastAttempt = 0;
  let timer = null;
  let nextAutoRefreshAt = null;
  let stopped = true;

  function getCapabilities() {
    return detectCapabilities ? detectCapabilities(root) : detectQuotaCapabilities(root, { executablePath: exe });
  }

  async function defaultProvider(name, caps) {
    if (name === "Codex") {
      if (caps.codexCli) return queryCodexQuota();
      if (caps.desktopExe) return queryLegacyExe("Codex", exe);
      throw Object.assign(new Error("未检测到本机 Codex CLI，请先安装并登录 codex"), {
        code: "CLI_NOT_INSTALLED",
      });
    }
    if (name === "Antigravity") {
      if (caps.agyCli) return queryAntigravityQuota();
      if (caps.desktopExe) return queryLegacyExe("Antigravity", exe);
      throw Object.assign(new Error(AGY_INSTALL_HINT), {
        code: "CLI_NOT_INSTALLED",
      });
    }
    throw new Error(`未知数据源：${name}`);
  }

  async function status() {
    const [desktop, web] = await Promise.all([
      readJson(desktopFile),
      readJson(webFile),
    ]);
    const caps = getCapabilities();
    const available = Boolean(caps.desktopExe || caps.codexCli || caps.agyCli);
    const mode = caps.codexCli || caps.agyCli ? "native-cli" : caps.desktopExe ? "desktop-exe" : "none";
    const at = timestamp(desktop?.At);
    const current = at && (!web || at >= web.at) ? { at, sources: normalize(desktop) } : web;
    const next = Math.max(lastAttempt, Date.parse(current?.at) || 0) + cooldown;
    return {
      available,
      desktopAvailable: caps.desktopExe,
      mode,
      capabilities: caps,
      busy,
      retryAt: next,
      at: current?.at || null,
      sources: current?.sources || [],
      autoRefresh: {
        enabled: !stopped,
        intervalMs: autoRefreshIntervalMs,
        nextRunAt: nextAutoRefreshAt,
      },
    };
  }

  async function refresh() {
    const previous = await status();
    if (busy || Date.now() < previous.retryAt || Date.now() - lastAttempt < cooldown) {
      throw Object.assign(new Error("额度查询间隔为 30 秒，请稍后再试"), { status: 429 });
    }
    if (!previous.available) {
      throw Object.assign(new Error("未检测到可用的 Codex / Antigravity CLI 或 QuotaMonitor.exe"), { status: 503 });
    }
    busy = true;
    lastAttempt = Date.now();
    const caps = previous.capabilities || getCapabilities();
    try {
      const sources = await Promise.all(
        names.map(async (name) => {
          try {
            return provider ? await provider(name) : await defaultProvider(name, caps);
          } catch (error) {
            const old = previous.sources.find((row) => row.name === name);
            if (error?.code === "CLI_NOT_INSTALLED") {
              return { name, metrics: [], ...old, error: error.message, uninstalled: true };
            }
            const message =
              error?.code || error instanceof SyntaxError
                ? "请检查 Windows PowerShell、额度工具版本与 CLI 登录状态"
                : error?.message || "查询失败";
            return { name, metrics: [], ...old, error: message, uninstalled: false };
          }
        }),
      );
      await fs.mkdir(path.dirname(webFile), { recursive: true });
      await fs.writeFile(webFile + ".tmp", JSON.stringify({ at: new Date(lastAttempt), sources }));
      await fs.rename(webFile + ".tmp", webFile);
    } finally {
      busy = false;
    }
    return status();
  }

  function scheduleNext(delayMs) {
    if (stopped) return;
    clearTimeout(timer);
    const delay = Math.max(1000, Number(delayMs) || autoRefreshIntervalMs);
    nextAutoRefreshAt = new Date(Date.now() + delay).toISOString();
    timer = setTimeout(async () => {
      timer = null;
      if (stopped) return;
      try {
        await refresh();
      } catch (error) {
        if (error?.status !== 429 && error?.status !== 503) {
          console.warn("[quota-monitor] 定时刷新失败:", error?.message || error);
        }
      } finally {
        if (!stopped) scheduleNext(autoRefreshIntervalMs);
      }
    }, delay);
    timer.unref?.();
  }

  function start() {
    if (!stopped) return;
    stopped = false;
    status()
      .then((current) => {
        if (stopped) return;
        const lastMs = Date.parse(current?.at || "") || 0;
        const elapsed = lastMs ? Date.now() - lastMs : Infinity;
        const delay = !current.available ? autoRefreshIntervalMs
          : elapsed >= autoRefreshIntervalMs ? 5_000 : autoRefreshIntervalMs - elapsed;
        scheduleNext(delay);
      })
      .catch(() => {
        if (!stopped) scheduleNext(autoRefreshIntervalMs);
      });
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
    timer = null;
    nextAutoRefreshAt = null;
  }

  function open() {
    return new Promise((resolve, reject) => {
      const child = spawn(exe, [], { cwd: root, detached: true, stdio: "ignore" });
      child.once("error", () => reject(new Error("无法打开 QuotaMonitor.exe，请检查项目目录")));
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  }
  return { status, refresh, open, start, stop };
}

function registerQuota(app, root, existingMonitor) {
  const quota = existingMonitor || createQuotaMonitor(root);
  const base = "/api/monitor/quota";
  app.get(base, async (_, res) => res.json({ ok: true, quota: await quota.status() }));
  app.post(base + "/refresh", async (_, res) => res.json({ ok: true, quota: await quota.refresh() }));
  app.post(base + "/open", async (_, res) => {
    await quota.open();
    res.json({ ok: true });
  });
}

module.exports = { registerQuota, createQuotaMonitor, normalize };
