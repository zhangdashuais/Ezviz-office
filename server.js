const fs = require("fs");
const path = require("path");
if (typeof process.loadEnvFile === "function") {
  const localEnvPath = path.join(__dirname, ".env");
  if (fs.existsSync(localEnvPath)) {
    try { process.loadEnvFile(localEnvPath); } catch {}
  }
}
const { startCleanup } = require("./src/server/features/local-maintenance");
const express = require("express");
const multer = require("multer");

const { AsyncLocalStorage } = require("async_hooks");
const { chromium } = require("playwright");
const { createWtbFeature } = require("./src/server/features/wtb");
const { createTdkManagement } = require("./src/server/features/tdk-management");
const { registerTdkRoutes } = require("./src/server/routes/tdk-routes");
const { registerWtbRoutes } = require("./src/server/routes/wtb-routes");
const { createLanguagePackageFeature } = require("./src/server/features/language-package");
const { registerLanguagePackageRoutes } = require("./src/server/routes/language-package-routes");
const { createEcadminVideoFeature } = require("./src/server/features/ecadmin-video");
const { registerEcadminVideoRoutes } = require("./src/server/routes/ecadmin-video-routes");
const { createEcadminDownloadCenter } = require("./src/server/features/ecadmin-download-center");
const { createShopCredentials } = require("./src/server/features/shop-credentials");
const { createProductManagement } = require("./src/server/features/product-management");
const { createBrowserAuth, isShopBackendUrl } = require("./src/server/features/browser-auth");
const { registerCampaignRoutes } = require("./src/server/routes/campaign-routes");
const { registerAssetUploadRoutes, uploadToFs, uploadUrlToFs } = require("./src/server/routes/asset-upload-routes");
const { createDetailAddressReplacementFeature } = require("./src/server/features/detail-address-replacement");
const { createProductRevisionSyncFeature } = require("./src/server/features/product-revision-sync");
const { createProductPublishingBatchFeature } = require("./src/server/features/product-publishing-batch");
const { createProductSupportBindingFeature } = require("./src/server/features/product-support-binding");
const { createLaunchingPlanPublishSync } = require("./src/server/features/launching-plan-publish-sync");
const { createProductDelistingFeature } = require("./src/server/features/product-delisting");
const { createProductEmptyLinkFeature } = require("./src/server/features/product-empty-link");
const { registerProductRevisionSyncRoutes } = require("./src/server/routes/product-revision-sync-routes");
const { registerProductRevisionDatasheetRoutes } = require("./src/server/routes/product-revision-datasheet-routes");
const { registerUmpUploadRoutes } = require("./src/server/routes/ump-upload-routes");
const { createRegionalRevisionSheet } = require("./src/server/features/regional-revision-sheet");
const { createRegionalRevisionAppsScript } = require("./src/server/features/regional-revision-apps-script");
const { registerRegionalRevisionSheetRoutes } = require("./src/server/routes/regional-revision-sheet-routes");
const { createProjectAssistant } = require("./src/server/features/project-assistant");
const { registerProjectAssistantRoutes } = require("./src/server/routes/project-assistant-routes");
const { createOperationSummary } = require("./src/server/features/operation-summary");
const { registerOperationSummaryRoutes } = require("./src/server/routes/operation-summary-routes");
const { registerTemplateOrganizerRoutes } = require("./src/server/routes/template-organizer-routes");
const { createTemplateOrganizer } = require("./src/server/features/template-organizer");
const { createWeatherReminder } = require("./src/server/features/weather-reminder");
const { registerWeatherReminderRoutes } = require("./src/server/routes/weather-reminder-routes");
const { registerProductEmptyLinkRoutes } = require("./src/server/routes/product-empty-link-routes");
const { createGa4Connection, SERVICE_ACCOUNT_FULL_SCOPES } = require("./src/server/features/ga4-connection");
const { registerMonitorCenter } = require("./src/server/monitor");
const { registerGa4Routes } = require("./src/server/routes/ga4-routes");
const {
  createLaunchingPlanMonitor,
  DEFAULT_SPREADSHEET_ID: LAUNCHING_PLAN_SPREADSHEET_ID,
  DEFAULT_SHEET_GID: LAUNCHING_PLAN_SHEET_GID
} = require("./src/server/features/launching-plan-monitor");
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
const { registerLaunchingPlanMonitorRoutes } = require("./src/server/routes/launching-plan-monitor-routes");
const {
  createCategoryLiveSync,
  DEFAULT_STATUS_SHEET_GID: CATEGORY_LIVE_SYNC_GID
} = require("./src/server/features/category-live-sync");
const { registerCategoryLiveSyncRoutes } = require("./src/server/routes/category-live-sync-routes");
const { registerHtmlAiBadgeRoutes } = require("./src/server/routes/html-ai-badge-routes");
const { registerBlogAiBadgeRoutes } = require("./src/server/routes/blog-ai-badge-routes");

const app = express();
const PORT = Number(process.env.PORT || 3217);
const ROOT = __dirname;
const DESKTOP_ROOT = path.join(process.env.USERPROFILE || process.env.HOME || ROOT, "Desktop");
const WEB_ROOT = path.join(ROOT, "办公软件", "111");
const UPLOAD_ROOT = path.join(ROOT, "runtime_uploads");
const PROFILE_DIR = path.join(ROOT, ".pw-ecadmin-auto-profile");
const SHOP_PROFILE_DIR = path.resolve(process.env.EZVIZ_SHOP_PROFILE_DIR || path.join(ROOT, ".pw-ezviz-shop-profile"));
const CREDENTIAL_ROOT = path.join(ROOT, "credentials");
const GA4_CONFIG_PATH = path.join(ROOT, "runtime", "ga4-config.json");
const CAMPAIGN_CONFIG_PATH = path.resolve(process.env.EZVIZ_CAMPAIGN_CONFIG || path.join(ROOT, "config", "banner-check.json"));
const CREDENTIAL_WORKBOOK_NAMES = ["网站账号密码", "账号密码"];
const SHOP_DASHBOARD_URL = "https://shop.ezvizlife.com/templates/index";
const SHOP_LOGIN_URL = "https://usauth.ezvizlife.com/signIn?from=ezviz_mall_global_gateway&r=1726447618240890209&returnUrl=www.ezvizlife.com&host=";
const SHOP_LOGOUT_URL = "https://sgpwww.ezvizlife.com/login/logout.html";
const NEW_SHOP_TDK_INDEX_URL = "https://new-shop.ezvizlife.com/tdk/index";
const NEW_SHOP_API_BASE = "https://sgpshop-api.ezvizlife.com";
const shopCredentials = createShopCredentials({
  desktopRoot: DESKTOP_ROOT,
  additionalRoots: [CREDENTIAL_ROOT],
  workbookNames: CREDENTIAL_WORKBOOK_NAMES
});
const credentialDomainForSite = shopCredentials.domainForSite;

fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination(req, file, cb) {
      const dir = path.join(UPLOAD_ROOT, String(Date.now()));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename(req, file, cb) {
      cb(null, path.basename(Buffer.from(file.originalname, "latin1").toString("utf8")));
    }
  })
});

const localHosts = new Set(["localhost", "127.0.0.1"].map(host => PORT === 80 ? host : host + ":" + PORT));
app.use((req, res, next) => {
  const host = req.get("host")?.toLowerCase();
  const origin = req.get("origin");
  if (!localHosts.has(host) || (origin && origin !== "http://" + host)) {
    return res.status(403).json({ ok: false, error: "请通过本机工作台访问。" });
  }
  next();
});

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

const taskProgressContext = new AsyncLocalStorage();
const taskProgressJobs = new Map();
const TASK_PROGRESS_TTL_MS = 30 * 60 * 1000;

app.use((req, res, next) => {
  const taskId = String(req.get("x-task-progress-id") || "").trim();
  if (!taskId || req.method === "GET") return next();
  const now = Date.now();
  const job = {
    id: taskId,
    status: "running",
    current: "请求已接收，正在准备执行环境...",
    step: 0,
    logs: [],
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
    httpStatus: null,
    cancelRequested: false
  };
  taskProgressJobs.set(taskId, job);
  res.on("finish", () => {
    job.httpStatus = res.statusCode;
    if (job.cancelRequested) {
      job.status = "cancelled";
      job.current = "任务已由用户停止。";
    } else {
      job.status = res.statusCode >= 400 ? "failed" : "completed";
      job.current = res.statusCode >= 400
        ? (job.current || "任务执行失败，请查看错误信息。")
        : "服务器处理完成，正在整理结果...";
    }
    job.updatedAt = Date.now();
    job.finishedAt = job.updatedAt;
  });
  taskProgressContext.run(job, next);
});

app.post("/api/task-progress/:id/cancel", (req, res) => {
  const job = taskProgressJobs.get(String(req.params.id || ""));
  if (!job) return res.status(404).json({ ok: false, error: "任务进度不存在或已过期。" });
  if (["completed", "failed", "cancelled"].includes(job.status)) {
    return res.json({ ok: true, job, alreadyFinished: true });
  }
  job.cancelRequested = true;
  job.status = "cancelling";
  job.current = "已收到停止请求，等待当前安全步骤结束...";
  job.step += 1;
  job.logs.push({ step: job.step, message: job.current, at: new Date().toISOString() });
  job.updatedAt = Date.now();
  res.json({ ok: true, job });
});

app.get("/api/task-progress/:id", (req, res) => {
  const job = taskProgressJobs.get(String(req.params.id || ""));
  if (!job) return res.status(404).json({ ok: false, error: "任务进度不存在或已过期。" });
  res.json({ ok: true, job });
});

const taskProgressCleanup = setInterval(() => {
  const cutoff = Date.now() - TASK_PROGRESS_TTL_MS;
  for (const [id, job] of taskProgressJobs) {
    if ((job.finishedAt || job.updatedAt) < cutoff) taskProgressJobs.delete(id);
  }
}, 5 * 60 * 1000);
taskProgressCleanup.unref?.();

app.get("/", (req, res) => {
  res.redirect("/inline-packager.html");
});
app.use(express.static(WEB_ROOT));

const projectGuidePath = path.join(ROOT, "docs", "project-feature-guide.md");
registerProjectAssistantRoutes(app, {
  assistant: createProjectAssistant({ guidePath: projectGuidePath }),
  guidePath: projectGuidePath
});
registerOperationSummaryRoutes(app, { operationSummary: createOperationSummary() });
registerTemplateOrganizerRoutes(app, {
  organize: createTemplateOrganizer({
    skillPath: path.join(ROOT, ".agents", "skills", "ezviz-template-organizer", "SKILL.md")
  })
});
registerWeatherReminderRoutes(app, { weatherReminder: createWeatherReminder() });

function logLine(logs, message) {
  const job = taskProgressContext.getStore();
  if (job?.cancelRequested) {
    job.status = "cancelling";
    job.current = "停止请求已生效，正在终止任务...";
    job.updatedAt = Date.now();
    const error = new Error("任务已由用户停止。");
    error.code = "TASK_CANCELLED";
    throw error;
  }
  const text = String(message ?? "");
  logs.push(text);
  if (!job) return;
  job.step += 1;
  job.current = text;
  job.logs.push({ step: job.step, message: text, at: new Date().toISOString() });
  if (job.logs.length > 100) job.logs.splice(0, job.logs.length - 100);
  job.updatedAt = Date.now();
}

function normalizeBool(value) {
  return value === true || value === "1" || value === "true" || value === "on";
}

const productManagement = createProductManagement({ logLine, normalizeBool });
const browserAuth = createBrowserAuth({
  chromium, PROFILE_DIR, SHOP_PROFILE_DIR, SHOP_DASHBOARD_URL, SHOP_LOGIN_URL,
  SHOP_LOGOUT_URL, shopCredentials, logLine, normalizeBool
});
function requireSingleCampaignSite(config, body) {
  const sites = selectedCampaignSites(config, parseSelectedSites(body?.sites));
  if (sites.length !== 1) {
    throw new Error("实际提交后台一次只能选择一个站点，请在页面选择当前登录账号对应的单个站点。");
  }
  return sites[0];
}

function readCampaignConfig() {
  if (!fs.existsSync(CAMPAIGN_CONFIG_PATH)) {
    throw new Error("未找到项目内站点配置：" + CAMPAIGN_CONFIG_PATH);
  }
  return JSON.parse(fs.readFileSync(CAMPAIGN_CONFIG_PATH, "utf8").replace(/^\uFEFF/, ""));
}

function getCampaignSites(config) {
  return (config.sites || []).map((site) => ({
    name: site.name,
    url: site.url,
    siteCode: site.siteCode,
    campaignCode: site.campaignCode || (site.siteCode === "inter" ? "hq" : site.siteCode),
    enabled: site.enabled !== false
  }));
}

function parseSelectedSites(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return String(value).split(",").map((item) => item.trim()).filter(Boolean);
  }
}

function selectedCampaignSites(config, selectedCodes) {
  const sites = getCampaignSites(config);
  if (!selectedCodes.length) return [];
  const selectedSet = new Set(selectedCodes);
  return sites.filter((site) => selectedSet.has(site.siteCode));
}

const wtbFeature = createWtbFeature({
  fs,
  path,
  logLine,
  readCampaignConfig,
  requireSingleCampaignSite,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite,
  openProductEditorByName: productManagement.openByName,
  openProductAdditionalInformation: productManagement.openAdditionalInformation,
  clickTextInProductEditor: productManagement.clickText
});

const languagePackageFeature = createLanguagePackageFeature({ fs, path, logLine });

const defaultSaPath = fs.existsSync(path.join(CREDENTIAL_ROOT, "google-service-account.json"))
  ? path.join(CREDENTIAL_ROOT, "google-service-account.json")
  : path.join(CREDENTIAL_ROOT, "sheets-service-account.json");
const ga4Feature = createGa4Connection({
  clientPath: path.join(CREDENTIAL_ROOT, "ga4-oauth-client.json"),
  configPath: GA4_CONFIG_PATH,
  tokenPath: path.join(ROOT, "runtime", "ga4-oauth-token.json"),
  serviceAccountPath: process.env.EZVIZ_GOOGLE_SERVICE_ACCOUNT_PATH || defaultSaPath,
  impersonateServiceAccount: process.env.EZVIZ_GOOGLE_IMPERSONATE_SA || "",
  serviceAccountScopes: SERVICE_ACCOUNT_FULL_SCOPES,
  preferServiceAccount: true,
  redirectUri: `http://localhost:${PORT}/api/ga4/oauth/callback`
});

const CATEGORY_LIVE_SYNC_OUTPUT_DIR = path.join(ROOT, "outputs", "category-live-sync");
const CATEGORY_LIVE_SYNC_SCRIPT_PATH = path.join(ROOT, "scripts", "google-apps-script-live-sync.gs");
const categoryLiveSyncFeature = createCategoryLiveSync({
  spreadsheetId: process.env.EZVIZ_LAUNCHING_PLAN_SPREADSHEET_ID || LAUNCHING_PLAN_SPREADSHEET_ID,
  statusSheetGid: Number(process.env.EZVIZ_CATEGORY_LIVE_SYNC_GID ?? CATEGORY_LIVE_SYNC_GID),
  readCampaignConfig,
  getCampaignSites,
  ga4Feature,
  webhookUrl: process.env.EZVIZ_CATEGORY_LIVE_SYNC_WEBHOOK_URL,
  webhookSecret: process.env.EZVIZ_CATEGORY_LIVE_SYNC_WEBHOOK_TOKEN,
  webhookConfigPath: path.join(ROOT, "runtime", "category-live-sync-webhook.json"),
  autoWrite: process.env.EZVIZ_CATEGORY_LIVE_SYNC_WRITE !== "0",
  outputDir: CATEGORY_LIVE_SYNC_OUTPUT_DIR,
  statePath: path.join(ROOT, "runtime", "category-live-sync-state.json")
});

const LAUNCHING_PLAN_MONITOR_OUTPUT_DIR = path.join(ROOT, "outputs", "launching-plan-monitor");
const launchingPlanMonitor = createLaunchingPlanMonitor({
  liveSync: categoryLiveSyncFeature,
  liveSyncEnabled: process.env.EZVIZ_CATEGORY_LIVE_SYNC_ENABLED !== "0",
  ga4Feature,
  sheetsFeature: require("./src/server/features/shared-launching-sheet"),
  spreadsheetId: process.env.EZVIZ_LAUNCHING_PLAN_SPREADSHEET_ID || LAUNCHING_PLAN_SPREADSHEET_ID,
  defaultGid: Number(process.env.EZVIZ_LAUNCHING_PLAN_GID || LAUNCHING_PLAN_SHEET_GID),
  intervalMs: Number(process.env.EZVIZ_LAUNCHING_PLAN_MONITOR_INTERVAL_MS) || TWO_DAYS_MS,
  outputDir: LAUNCHING_PLAN_MONITOR_OUTPUT_DIR,
  statePath: path.join(ROOT, "runtime", "launching-plan-monitor-state.json")
});

const ecadminVideoFeature = createEcadminVideoFeature(browserAuth);

registerCampaignRoutes(app, {
  logLine, normalizeBool, readCampaignConfig, getCampaignSites,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  runWithShopLock: browserAuth.runWithShopLock,
  credentialDomainForSite: shopCredentials.domainForSite, isShopBackendUrl,
  product: {
    openFirstEdit: productManagement.openFirstEdit,
    openAdditionalInformation: productManagement.openAdditionalInformation,
    keywordSnapshot: productManagement.keywordSnapshot,
    inspectCopyPage: productManagement.inspectCopyPage,
    inspectCurrentSiteProducts: productManagement.inspectCurrentSiteProducts,
    copy: productManagement.copy
  },
  wtbProbe: productManagement.probeWhereToBuySettings
});

const tdkManagement = createTdkManagement({
  fs,
  logLine,
  NEW_SHOP_API_BASE,
  NEW_SHOP_TDK_INDEX_URL,
  readCampaignConfig,
  requireSingleCampaignSite,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite
});

const detailAddressReplacementFeature = createDetailAddressReplacementFeature({
  logLine,
  readCampaignConfig,
  getCampaignSites,
  requireSingleCampaignSite,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite,
  openProductEditorByName: productManagement.openByName,
  resolveAlbumImageSource: (operation) => {
    if (operation.sourceType === "mfs-url") return { url: operation.imageSource };
    if (operation.sourceType === "remote-url") {
      return uploadUrlToFs("https://fs.ezvizlife.com/upload.php", operation.imageSource);
    }
    return uploadToFs(
      "https://fs.ezvizlife.com/upload.php",
      { path: operation.imageSource, originalname: path.basename(operation.imageSource) }
    );
  }
});

const productSupportBindingFeature = createProductSupportBindingFeature({ logLine });
const launchingPlanPublishSync = createLaunchingPlanPublishSync({
  ga4Feature,
  spreadsheetId: process.env.EZVIZ_LAUNCHING_PLAN_SPREADSHEET_ID || LAUNCHING_PLAN_SPREADSHEET_ID,
  statusSheetGid: Number(process.env.EZVIZ_CATEGORY_LIVE_SYNC_GID ?? CATEGORY_LIVE_SYNC_GID),
  logLine
});
const productRevisionSyncFeature = createProductRevisionSyncFeature({
  logLine,
  readCampaignConfig,
  getCampaignSites,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite,
  openProductEditorByName: productManagement.openByName,
  productExistsInCurrentSite: productManagement.existsInCurrentSite,
  findInternationalProduct: productManagement.findIntGoodsProduct,
  copyInternationalProduct: productManagement.copy,
  languagePackageFeature,
  productSupportBindingFeature,
  launchingPlanPublishSync,
  detailAddressReplacementFeature
});

const productPublishingBatchFeature = createProductPublishingBatchFeature({
  revisionFeature: productRevisionSyncFeature,
  launchingPlanPublishSync,
  logLine
});
const productDelistingFeature = createProductDelistingFeature({
  logLine,
  readCampaignConfig,
  getCampaignSites,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite,
  openProductEditorByName: productManagement.openByName
});
const productEmptyLinkFeature = createProductEmptyLinkFeature({
  logLine,
  readCampaignConfig,
  getCampaignSites,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite,
  openProductEditorByName: productManagement.openByName,
  productExistsInCurrentSite: productManagement.existsInCurrentSite
});
registerTdkRoutes(app, { upload, tdkManagement, logLine, runWithShopLock: browserAuth.runWithShopLock });
require("./src/server/routes/dtc-routes").registerDtcRoutes(app, {browserAuth, credentialDomainForSite, readCampaignConfig, getCampaignSites});
registerWtbRoutes(app, { upload, wtbFeature, logLine, runWithShopLock: browserAuth.runWithShopLock });
registerLanguagePackageRoutes(app, { upload, languagePackageFeature, logLine });
const ecadminDownloadCenter = createEcadminDownloadCenter({
  getContext: browserAuth.getContext,
  ensureLoggedIn: browserAuth.ensureLoggedIn,
  profileDir: path.join(ROOT, "runtime", "ecadmin-datasheet-profile"),
  logLine
});
registerProductRevisionSyncRoutes(app, {
  upload,
  feature: productRevisionSyncFeature,
  batchFeature: productPublishingBatchFeature,
  delistingFeature: productDelistingFeature,
  umpDownloadCenter: ecadminDownloadCenter,
  logLine,
  runWithShopLock: browserAuth.runWithShopLock
});
registerProductRevisionDatasheetRoutes(app, {
  uploadRoot: UPLOAD_ROOT,
  openDownloadCenter: ecadminDownloadCenter
});
registerUmpUploadRoutes(app, {
  upload,
  umpDownloadCenter: ecadminDownloadCenter,
  logLine
});
const regionalRevisionAppsScript = createRegionalRevisionAppsScript({
  configPath: path.join(ROOT, "runtime", "regional-revision-apps-script.json"),
  sheets: ga4Feature
});
registerRegionalRevisionSheetRoutes(app, {
  feature: createRegionalRevisionSheet({
    sheets: regionalRevisionAppsScript,
    searchProductAvailability: productRevisionSyncFeature.searchProductAvailability
  }),
  appsScript: regionalRevisionAppsScript,
  scriptPath: path.join(ROOT, "scripts", "google-apps-script-regional-revision.gs")
});
registerProductEmptyLinkRoutes(app, {
  upload,
  feature: productEmptyLinkFeature,
  logLine,
  runWithShopLock: browserAuth.runWithShopLock
});
registerAssetUploadRoutes(app, {
  upload,
  getShopContext: browserAuth.getShopContext,
  getOpenPage: browserAuth.getOpenPage,
  ensureShopLoggedIn: browserAuth.ensureShopLoggedIn,
  credentialDomainForSite,
  readCampaignConfig,
  getCampaignSites
});
registerHtmlAiBadgeRoutes(app);
registerBlogAiBadgeRoutes(app);

registerEcadminVideoRoutes(app, { ecadminVideoFeature, upload, fs });
registerGa4Routes(app, { feature: ga4Feature });
registerLaunchingPlanMonitorRoutes(app, {
  monitor: launchingPlanMonitor,
  outputDir: LAUNCHING_PLAN_MONITOR_OUTPUT_DIR
});
registerCategoryLiveSyncRoutes(app, {
  feature: categoryLiveSyncFeature,
  monitor: launchingPlanMonitor,
  outputDir: CATEGORY_LIVE_SYNC_OUTPUT_DIR,
  appsScriptPath: CATEGORY_LIVE_SYNC_SCRIPT_PATH
});

const monitorCenter = registerMonitorCenter(app, {
  root: ROOT, credentialsDir: CREDENTIAL_ROOT, port: PORT, ga4Feature,
  plan: launchingPlanMonitor, live: categoryLiveSyncFeature, readCampaignConfig, getCampaignSites, upload
});

app.use((error, _req, res, next) => {
  if (error?.code !== "TASK_CANCELLED") return next(error);
  if (res.headersSent) return next(error);
  res.status(499).json({ ok: false, cancelled: true, error: "任务已由用户停止。" });
});

app.listen(PORT, "127.0.0.1", () => {
  startCleanup(ROOT);
  monitorCenter.start();
  console.log(`Office software platform is running at http://localhost:${PORT}/inline-packager.html`);
  // 方案 1：Google 表格类定时监测（上线计划 & Live 回填）默认交由云端 Windy Lite 执行，
  // 本机仅在显式设置 EZVIZ_LAUNCHING_PLAN_MONITOR_ENABLED=1 时才开启本地定时，避免重复写表冲突。
  if (process.env.EZVIZ_LAUNCHING_PLAN_MONITOR_ENABLED === "1") launchingPlanMonitor.start();
});
