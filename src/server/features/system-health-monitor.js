const fs = require("node:fs");
const path = require("node:path");

const HOUR_MS = 60 * 60 * 1000;

function hoursSince(isoOrMs, nowMs = Date.now()) {
  if (!isoOrMs) return null;
  const ts = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ts)) return null;
  return Number(((nowMs - ts) / HOUR_MS).toFixed(1));
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

function evaluateSystemHealth(snapshot = {}) {
  const nowMs = snapshot.nowMs || Date.now();
  const checks = [];

  // 1. QuotaMonitor.exe & AI quota sources
  const quota = snapshot.quota || {};
  const quotaAgeHours = hoursSince(quota.at, nowMs);
  const quotaSources = quota.sources || [];
  const quotaHardErrors = quotaSources.filter((s) => s.error && !s.uninstalled);
  const quotaUninstalled = quotaSources.filter((s) => s.uninstalled);
  const quotaLabel = quota.mode === "native-cli" ? "AI 额度监测（内置 CLI）" : "QuotaMonitor.exe / AI 数据源";
  if (!quota.available) {
    checks.push({
      id: "sys::quota-exe",
      group: "credentials",
      status: "error",
      label: "QuotaMonitor.exe",
      detail: "项目根目录缺少 QuotaMonitor.exe 且未检测到可用 CLI，无法实时查询 AI 额度。"
    });
  } else if (quotaHardErrors.length) {
    checks.push({
      id: "sys::quota-sources",
      group: "credentials",
      status: "warn",
      label: quotaLabel,
      detail: `部分数据源异常：${quotaHardErrors.map((s) => `${s.name}（${s.error}）`).join("；")}`
    });
  } else if (quotaAgeHours === null || quotaAgeHours > 24) {
    checks.push({
      id: "sys::quota-freshness",
      group: "credentials",
      status: "warn",
      label: quotaLabel,
      detail: quotaAgeHours === null ? "尚无查询记录，建议点击“查询额度”刷新。" : `缓存已 ${quotaAgeHours} 小时未更新（超过 24 小时阈值）。`
    });
  } else {
    const activeNames = quotaSources.filter((s) => !s.error && !s.uninstalled).map((s) => s.name);
    const uninstallNote = quotaUninstalled.length
      ? `（${quotaUninstalled.map((s) => s.name).join("、")} CLI 尚未安装，可按需安装后自动接入）`
      : "";
    checks.push({
      id: "sys::quota-ok",
      group: "credentials",
      status: "ok",
      label: quotaLabel,
      detail: `${activeNames.length ? activeNames.join(" / ") + " " : ""}正常，上次更新 ${quotaAgeHours} 小时前${uninstallNote}。`
    });
  }

  // 2. Google OAuth / Service Account / Webhook
  const google = snapshot.google || {};
  if (google.liveTestError) {
    checks.push({
      id: "sys::google-auth",
      group: "credentials",
      status: "error",
      label: "Google OAuth / GSC / GA4 凭证",
      detail: `凭证测试失败：${google.liveTestError}`
    });
  } else if (!google.connected) {
    checks.push({
      id: "sys::google-auth",
      group: "credentials",
      status: "warn",
      label: "Google OAuth / GSC / GA4 凭证",
      detail: "未检测到有效 Google 授权，GA4/GSC 异常预警与 Sheets 自动写入将受限。"
    });
  } else {
    checks.push({
      id: "sys::google-auth",
      group: "credentials",
      status: "ok",
      label: "Google OAuth / GSC / GA4 凭证",
      detail: `已连接（模式：${google.authMode || "oauth"}${google.propertyId ? ` · Property ${google.propertyId}` : ""}）${google.sheetsConnected ? "，含 Sheets 权限" : ""}。`
    });
  }

  checks.push({
    id: "sys::webhook",
    group: "credentials",
    status: snapshot.webhookConfigured ? "ok" : "warn",
    label: "Live 回填 Apps Script Webhook",
    detail: snapshot.webhookConfigured ? "已配置免 OAuth 写入地址。" : "未配置（若已连接 Google OAuth/SA 则可替代写入）。"
  });

  // 3. Monitor heartbeats & freshness
  for (const item of snapshot.heartbeats || []) {
    const ageHours = hoursSince(item.lastFinishedAt, nowMs);
    if (item.lastStatus === "failed" || item.lastError) {
      checks.push({
        id: `sys::hb::${item.key}`,
        group: "heartbeat",
        status: "error",
        label: item.label,
        detail: `上次执行失败：${item.lastError || "未知错误"}${ageHours !== null ? `（${ageHours} 小时前）` : ""}`
      });
    } else if (item.staleHours && ageHours !== null && ageHours > item.staleHours) {
      checks.push({
        id: `sys::hb::${item.key}`,
        group: "heartbeat",
        status: "warn",
        label: item.label,
        detail: `已 ${ageHours} 小时未完成巡查（超过 ${item.staleHours} 小时阈值），请检查是否停摆。`
      });
    } else if (!item.lastFinishedAt) {
      checks.push({
        id: `sys::hb::${item.key}`,
        group: "heartbeat",
        status: item.enabled ? "warn" : "ok",
        label: item.label,
        detail: item.enabled ? "定时已开启，等待首次执行。" : "尚未执行（手动模式）。"
      });
    } else {
      checks.push({
        id: `sys::hb::${item.key}`,
        group: "heartbeat",
        status: "ok",
        label: item.label,
        detail: `运行正常，上次完成于 ${ageHours} 小时前${item.enabled ? "（定时开启）" : "（手动）"}。`
      });
    }
  }

  const counts = {
    ok: checks.filter((c) => c.status === "ok").length,
    warn: checks.filter((c) => c.status === "warn").length,
    error: checks.filter((c) => c.status === "error").length
  };
  const overallStatus = counts.error > 0 ? "error" : (counts.warn > 0 ? "warn" : "ok");

  return {
    checkedAt: new Date(nowMs).toISOString(),
    overallStatus,
    counts,
    runtime: snapshot.runtime || {},
    checks
  };
}

function createSystemHealthMonitor(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const ga4Feature = options.ga4Feature;
  const quotaMonitor = options.quotaMonitor;
  const monitors = options.monitors || {};
  const webhookConfigPath = options.webhookConfigPath || path.join(rootDir, "runtime", "category-live-sync-webhook.json");
  const startedAt = options.startedAt || Date.now();
  const nowFn = options.now || (() => Date.now());

  let lastResult = null;

  async function check({ testGoogleToken = false } = {}) {
    const quota = quotaMonitor ? await quotaMonitor.status().catch(() => ({ available: false, sources: [] })) : { available: false, sources: [] };
    const googleStatus = ga4Feature?.status?.() || { connected: false, sheetsConnected: false, authMode: "none", propertyId: "" };
    let liveTestError = null;
    if (testGoogleToken && googleStatus.connected && googleStatus.propertyId && typeof ga4Feature.test === "function") {
      try {
        await ga4Feature.test();
      } catch (err) {
        liveTestError = err?.message || String(err);
      }
    }

    const webhookCfg = readJsonSafe(webhookConfigPath);
    const webhookConfigured = Boolean(
      (process.env.EZVIZ_CATEGORY_LIVE_SYNC_WEBHOOK_URL && process.env.EZVIZ_CATEGORY_LIVE_SYNC_WEBHOOK_TOKEN)
      || ((webhookCfg?.webhookUrl || webhookCfg?.url) && (webhookCfg?.webhookSecret || webhookCfg?.secret))
    );

    const planInterval = monitors.plan?.getState().intervalMs;
    const heartbeats = [
      ["plan", "launching-plan", "上线计划表监测"],
      ["ops", "ops-request", "运维提需表监测"],
      ["live", "category-live-sync", "分类页 Live 回填"],
      ["health", "site-health-seo", "站点可用性 / SSL / SEO"],
      ["analytics", "ga4-gsc-anomaly", "GA4 / GSC 流量与索引预警"],
      ["windyCloud", "windy-cloud-sync", "Windy Lite 云端待办同步"],
    ].filter(([name]) => monitors[name]).map(([name, key, label]) => {
      const status = monitors[name].getState();
      const intervalMs = name === "live" ? planInterval : status.intervalMs;
      const enabled = name === "live" ? Boolean(monitors.plan?.getState().enabled && status.enabled) : Boolean(status.enabled);
      return {
        key,
        label,
        enabled,
        lastFinishedAt: status.lastFinishedAt,
        lastStatus: status.lastStatus,
        lastError: status.lastError,
        staleHours: enabled ? Math.ceil((intervalMs || 72 * HOUR_MS) / HOUR_MS) + 24 : 0,
      };
    });

    const mem = process.memoryUsage();
    const result = evaluateSystemHealth({
      nowMs: nowFn(),
      quota,
      google: { ...googleStatus, liveTestError },
      webhookConfigured,
      heartbeats,
      runtime: {
        uptimeSeconds: Math.floor((nowFn() - startedAt) / 1000),
        rssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
        nodeVersion: process.version,
        proxyConfigured: Boolean(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY)
      }
    });
    lastResult = result;
    return result;
  }

  return { check, getLastResult: () => lastResult };
}

module.exports = { evaluateSystemHealth, createSystemHealthMonitor };
