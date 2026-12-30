const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_BUCKET = "windy-city-494410-v3-ezviz-monitor-results";
const DEFAULT_PANEL_URL = "https://ezviz-windy-lite-81840830987.asia-east1.run.app";
const DEFAULT_INTERVAL_MS = 10 * 60 * 1000;

const CLOUD_TASK_SPECS = [
  { kind: "live", title: "分类页 Live 同步", category: "Google 表格", schedule: "每周一 09:00" },
  { kind: "plan", title: "语言包已返还但未 Live", category: "Google 表格", schedule: "隔周周二 09:00" },
  { kind: "ops", title: "运维提需与 Banner / Popup", category: "Google 表格", schedule: "每日 14:00 / 23:00 · 每 3 天查链" },
  { kind: "site", title: "官网产品与分类页巡查", category: "官网巡查", schedule: "每 3 天 09:00" },
  { kind: "wtb", title: "WTB 购买链接抽查", category: "购买渠道", schedule: "每周四 09:00" },
  { kind: "analytics", title: "GA4 / GSC 异常预警", category: "流量与索引", schedule: "每 2 天 09:30" }
];

const REGION_TO_SITE_CODE = {
  global: "hq", inter: "hq", international: "hq", 国际站: "hq", 全球: "hq",
  us: "us", usa: "us", 美国: "us",
  uk: "uk", gb: "uk", 英国: "uk",
  eu: "eu", europe: "eu", 欧洲: "eu",
  de: "de", germany: "de", 德国: "de",
  fr: "fr", france: "fr", 法国: "fr",
  it: "it", italy: "it", 意大利: "it",
  es: "es", spain: "es", 西班牙: "es",
  nl: "nl", netherlands: "nl", 荷兰: "nl",
  be: "be", belgium: "be", 比利时: "be",
  pl: "pl", poland: "pl", 波兰: "pl",
  cz: "cz", czech: "cz", 捷克: "cz",
  ro: "ro", romania: "ro", 罗马尼亚: "ro",
  hu: "hu", hungary: "hu", 匈牙利: "hu",
  gr: "gr", greece: "gr", 希腊: "gr",
  tr: "tr", turkey: "tr", 土耳其: "tr",
  cis: "cis", ru: "cis", russia: "cis", 俄区: "cis",
  au: "au", australia: "au", 澳洲: "au", 澳大利亚: "au",
  ca: "ca", canada: "ca", 加拿大: "ca",
  la: "la", latam: "la", 拉美: "la",
  arg: "arg", ar_ar: "arg", argentina: "arg", 阿根廷: "arg",
  mx: "mx", mexico: "mx", 墨西哥: "mx",
  br: "br", brazil: "br", 巴西: "br",
  th: "th", thailand: "th", 泰国: "th",
  vn: "vn", vietnam: "vn", 越南: "vn",
  my: "my", malaysia: "my", 马来西亚: "my",
  id: "id", indonesia: "id", 印尼: "id",
  in: "in", india: "in", 印度: "in",
  jp: "jp", japan: "jp", 日本: "jp",
  kr: "kr", korea: "kr", 韩国: "kr",
  ar: "ar", mea: "ar", 中东: "ar",
  sa: "sa", 沙特: "sa",
  af: "af", africa: "af", 非洲: "af",
  sas: "sas", 南亚: "sas"
};

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function inferSiteCode(siteText = "", url = "") {
  if (url) {
    try {
      const parsed = new URL(url);
      if (/ezviz\.com$/i.test(parsed.hostname)) {
        const seg = parsed.pathname.split("/").filter(Boolean)[0]?.toLowerCase() || "";
        if (!seg || seg === "inter" || seg === "product") return "hq";
        if (REGION_TO_SITE_CODE[seg]) return REGION_TO_SITE_CODE[seg];
        if (/^[a-z]{2,3}$/.test(seg)) return seg;
      }
    } catch {}
  }
  const tokens = String(siteText || "")
    .split(/[\s·,|/()（）-]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const token of tokens) {
    if (REGION_TO_SITE_CODE[token]) return REGION_TO_SITE_CODE[token];
  }
  return "";
}

function inferProductName(issue = {}) {
  const explicit = String(issue.product || issue.productName || "").trim();
  if (explicit) return explicit;
  const title = String(issue.title || "").trim();
  const stripped = title
    .replace(/\s*(?:页面未上线|购买链接.*|WTB.*|Datasheet.*|规格.*|分类错分.*|TDK.*|缺少.*|重复.*)$/i, "")
    .replace(/^[^·]+·\s*/, "")
    .trim();
  return stripped.length <= 60 ? stripped : "";
}

function buildWorkbenchFixAction({ kind, title = "", detail = "", siteCode = "", productName = "", url = "" }) {
  const combined = `${title} ${detail}`;
  const query = new URLSearchParams();
  query.set("from", `windy-${kind}`);

  if (kind === "plan") {
    query.set("tool", "publish");
    if (siteCode) query.set("site", siteCode);
    if (productName) query.set("product", productName);
    return { tool: "publish", label: "去上架产品", href: `/inline-packager.html?${query}` };
  }
  if (kind === "wtb" || /wtb|购买链接|出站点击|零售商/i.test(combined)) {
    query.set("tool", "wtb");
    if (siteCode) query.set("site", siteCode);
    if (productName) query.set("product", productName);
    return { tool: "wtb", label: "去修 WTB", href: `/inline-packager.html?${query}` };
  }
  if (/datasheet|pdf|手册|分辨率|support/i.test(combined) && kind === "site") {
    query.set("tool", "ump");
    query.set("mode", "replace");
    if (productName) query.set("product", productName);
    return { tool: "ump", label: "去传 UMP", href: `/inline-packager.html?${query}` };
  }
  if (kind === "analytics" || /tdk|title|description|seo|noindex|canonical|曝光|点击/i.test(combined)) {
    query.set("tool", "tdk");
    if (siteCode) query.set("site", siteCode);
    if (productName) query.set("product", productName);
    if (url && /^https?:\/\//i.test(url) && !/docs\.google\.com/i.test(url)) query.set("url", url);
    return { tool: "tdk", label: "去改 TDK", href: `/inline-packager.html?${query}` };
  }
  if (kind === "site") {
    query.set("tool", "revision");
    if (siteCode) query.set("site", siteCode);
    if (productName) query.set("product", productName);
    return { tool: "revision", label: "去修订站点", href: `/inline-packager.html?${query}` };
  }
  return null;
}

function stableCloudAlertId(kind, issue) {
  const material = [
    kind,
    String(issue.title || "").trim().toLowerCase(),
    String(issue.site || "").trim().toLowerCase(),
    String(issue.url || "").trim().toLowerCase()
  ].join("|");
  return `windy::${kind}::${crypto.createHash("sha1").update(material).digest("hex").slice(0, 12)}`;
}

function normalizeCloudTaskRun(spec, record, panelUrl) {
  const summary = record?.summary || {};
  const rawAlerts = Array.isArray(summary.alerts)
    ? summary.alerts
    : (Array.isArray(summary.issues) ? summary.issues : []);
  const cleanPanel = String(panelUrl || DEFAULT_PANEL_URL).replace(/\/+$/, "");

  const alerts = rawAlerts.map((issue) => {
    const siteCode = inferSiteCode(issue.site || issue.siteName || issue.sheetTitle, issue.url || issue.targetUrl);
    const productName = inferProductName(issue);
    const fixAction = buildWorkbenchFixAction({
      kind: spec.kind,
      title: issue.title,
      detail: issue.detail || issue.reason,
      siteCode,
      productName,
      url: issue.url || issue.targetUrl
    });
    return {
      id: stableCloudAlertId(spec.kind, issue),
      source: "windy-cloud",
      kind: spec.kind,
      taskTitle: spec.title,
      severity: issue.severity || (spec.kind === "plan" ? "high" : "medium"),
      title: String(issue.title || "待核查").trim(),
      site: String(issue.site || issue.siteName || issue.sheetTitle || "").trim(),
      siteCode,
      productName,
      detail: String(issue.detail || issue.reason || "").trim(),
      url: String(issue.url || "").trim(),
      targetUrl: String(issue.targetUrl || "").trim(),
      taskUrl: `${cleanPanel}/tasks/${encodeURIComponent(spec.kind)}`,
      fixAction
    };
  });

  return {
    kind: spec.kind,
    title: spec.title,
    category: spec.category,
    schedule: spec.schedule,
    status: record?.status || "empty",
    slot: record?.slot || "",
    startedAt: record?.startedAt || null,
    finishedAt: record?.finishedAt || null,
    error: record?.error || null,
    flagged: Number(summary.flagged ?? alerts.length) || 0,
    checked: summary.checked ?? null,
    warning: summary.warning || "",
    note: summary.note || "",
    taskUrl: `${cleanPanel}/tasks/${encodeURIComponent(spec.kind)}`,
    alerts
  };
}

function createWindyCloudSync(options = {}) {
  const ga4Feature = options.ga4Feature;
  const statePath = options.statePath || path.resolve("runtime", "windy-cloud-sync-state.json");
  const configPath = options.configPath || path.resolve("runtime", "windy-cloud-sync-config.json");
  const nowFn = options.now || (() => Date.now());
  const defaultIntervalMs = Math.max(60_000, Number(options.intervalMs) || DEFAULT_INTERVAL_MS);

  const savedCfg = readJsonSafe(configPath) || {};
  let config = {
    bucket: String(savedCfg.bucket ?? options.bucket ?? process.env.EZVIZ_WINDY_RESULTS_BUCKET ?? DEFAULT_BUCKET).trim(),
    panelUrl: String(savedCfg.panelUrl ?? options.panelUrl ?? process.env.EZVIZ_WINDY_PANEL_URL ?? DEFAULT_PANEL_URL).trim(),
    enabled: typeof savedCfg.enabled === "boolean" ? savedCfg.enabled : (process.env.EZVIZ_WINDY_CLOUD_SYNC_ENABLED !== "0"),
    intervalMs: Math.max(60_000, Number(savedCfg.intervalMs) || defaultIntervalMs)
  };

  const savedState = readJsonSafe(statePath) || {};
  let state = {
    running: false,
    lastStartedAt: savedState.lastStartedAt || null,
    lastFinishedAt: savedState.lastFinishedAt || null,
    lastStatus: savedState.lastStatus || "idle",
    lastError: savedState.lastError || null,
    nextRunAt: null,
    lastResult: savedState.lastResult || null
  };

  let timer = null;
  let runningPromise = null;

  function persistConfig() {
    writeJsonAtomic(configPath, config);
  }

  function persistState() {
    writeJsonAtomic(statePath, {
      lastStartedAt: state.lastStartedAt,
      lastFinishedAt: state.lastFinishedAt,
      lastStatus: state.lastStatus,
      lastError: state.lastError,
      lastResult: state.lastResult
    });
  }

  function getState() {
    const auth = ga4Feature?.status?.() || {};
    return {
      ...config,
      ...state,
      authMode: auth.authMode || "none",
      serviceAccountEmail: auth.serviceAccountEmail || "",
      authConnected: Boolean(auth.connected)
    };
  }

  function updateConfig(patch = {}) {
    if (patch.bucket !== undefined) config.bucket = String(patch.bucket || "").trim() || DEFAULT_BUCKET;
    if (patch.panelUrl !== undefined) config.panelUrl = String(patch.panelUrl || "").trim() || DEFAULT_PANEL_URL;
    if (typeof patch.enabled === "boolean") config.enabled = patch.enabled;
    if (patch.intervalMs !== undefined) config.intervalMs = Math.max(60_000, Number(patch.intervalMs) || defaultIntervalMs);
    persistConfig();
    if (config.enabled) start();
    else stop();
    return getState();
  }

  async function fetchLatestRun(bucket, kind) {
    const objects = await ga4Feature.listGcsObjects(bucket, `${kind}/runs/`);
    const sorted = objects
      .filter((item) => item?.name && /\.json$/i.test(item.name))
      .sort((a, b) =>
        String(b.timeCreated || b.updated || "").localeCompare(String(a.timeCreated || a.updated || ""))
        || String(b.name).localeCompare(String(a.name))
      );
    for (const item of sorted.slice(0, 8)) {
      if (item?.metadata?.status === "skipped") continue;
      const record = await ga4Feature.readGcsJsonObject(bucket, item.name);
      if (record?.status === "skipped") continue;
      return record;
    }
    return null;
  }

  async function syncNow() {
    if (runningPromise) return runningPromise;
    runningPromise = (async () => {
      state.running = true;
      state.lastStartedAt = new Date(nowFn()).toISOString();
      state.lastError = null;
      try {
        const auth = ga4Feature?.status?.() || {};
        if (!auth.connected) {
          throw new Error("未配置 Google Service Account 或 OAuth 授权，暂无法直读 Windy Lite 私有结果桶。");
        }
        if (typeof ga4Feature?.listGcsObjects !== "function" || typeof ga4Feature?.readGcsJsonObject !== "function") {
          throw new Error("当前 Google 连接器不支持读取 GCS 结果桶。");
        }
        const tasks = [];
        for (const spec of CLOUD_TASK_SPECS) {
          try {
            const record = await fetchLatestRun(config.bucket, spec.kind);
            tasks.push(normalizeCloudTaskRun(spec, record, config.panelUrl));
          } catch (error) {
            tasks.push({
              kind: spec.kind,
              title: spec.title,
              category: spec.category,
              schedule: spec.schedule,
              status: "error",
              slot: "",
              finishedAt: null,
              error: error?.message || String(error),
              flagged: 0,
              taskUrl: `${config.panelUrl.replace(/\/+$/, "")}/tasks/${encodeURIComponent(spec.kind)}`,
              alerts: []
            });
          }
        }

        const allError = tasks.every((t) => t.status === "error");
        if (allError && tasks[0]?.error) {
          throw new Error(tasks[0].error);
        }

        const alerts = tasks.flatMap((t) => t.alerts);
        const result = {
          syncedAt: new Date(nowFn()).toISOString(),
          bucket: config.bucket,
          panelUrl: config.panelUrl,
          taskCount: tasks.length,
          activeTaskCount: tasks.filter((t) => t.status !== "empty").length,
          alertCount: alerts.length,
          actionableCount: alerts.filter((a) => Boolean(a.fixAction)).length,
          tasks,
          alerts
        };
        state.lastResult = result;
        state.lastStatus = "ok";
        state.lastFinishedAt = result.syncedAt;
        persistState();
        return getState();
      } catch (error) {
        state.lastStatus = "failed";
        state.lastError = error?.message || String(error);
        state.lastFinishedAt = new Date(nowFn()).toISOString();
        persistState();
        return getState();
      } finally {
        state.running = false;
        runningPromise = null;
      }
    })();
    return runningPromise;
  }

  function start() {
    stop();
    if (!config.enabled) return;
    const schedule = (delayMs) => {
      state.nextRunAt = new Date(nowFn() + delayMs).toISOString();
      timer = setTimeout(async () => {
        timer = null;
        if (ga4Feature?.status?.()?.connected) {
          await syncNow().catch(() => {});
        }
        if (config.enabled) schedule(config.intervalMs);
      }, delayMs);
      timer.unref?.();
    };
    schedule(5000);
  }

  function stop() {
    if (timer) clearTimeout(timer);
    timer = null;
    state.nextRunAt = null;
  }

  return { getState, updateConfig, syncNow, start, stop };
}

module.exports = {
  DEFAULT_BUCKET,
  DEFAULT_PANEL_URL,
  CLOUD_TASK_SPECS,
  inferSiteCode,
  inferProductName,
  buildWorkbenchFixAction,
  normalizeCloudTaskRun,
  createWindyCloudSync
};
