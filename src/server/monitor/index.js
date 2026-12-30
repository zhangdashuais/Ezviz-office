const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const { registerAssets } = require("./assets");
const { createQuotaMonitor, registerQuota } = require("./quota");
const { registerAlertSheets } = require("./alert-sheets");
const { createDesktopNotifier } = require("./desktop-notifier");
const { createGa4Connection } = require("../features/ga4-connection");
const { createSiteHealthSeoMonitor } = require("../features/site-health-seo-monitor");
const { createGa4GscAnomalyMonitor } = require("../features/ga4-gsc-anomaly-monitor");
const { createSystemHealthMonitor } = require("../features/system-health-monitor");
const { createWindyCloudSync } = require("../features/windy-cloud-sync");
const { createAlertAiDiagnosis } = require("../features/alert-ai-diagnosis");
const { createTdkGenerator } = require("../features/tdk-generator");
const { registerSiteHealthSeoRoutes } = require("../routes/site-health-seo-monitor-routes");
const { registerGa4GscAnomalyRoutes } = require("../routes/ga4-gsc-anomaly-routes");
const { registerSystemHealthRoutes } = require("../routes/system-health-routes");
const { registerWindyCloudSyncRoutes } = require("../routes/windy-cloud-sync-routes");
const { registerAlertAiDiagnosisRoutes } = require("../routes/alert-ai-diagnosis-routes");
const { registerTdkGeneratorRoutes } = require("../routes/tdk-generator-routes");
const { registerDesktopNotificationRoutes } = require("../routes/desktop-notification-routes");
const shared = require("../features/shared-launching-sheet");

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

function registerMonitorCenter(app, {
  root, credentialsDir, port, ga4Feature, plan, live, readCampaignConfig, getCampaignSites, upload
}) {
  const router = express.Router();
  registerAssets(router);
  router.use(express.static(path.join(root, "monitor")));
  app.use("/monitor", router);

  const runtime = path.join(root, "runtime");
  const output = (name) => path.join(root, "outputs", name);
  const health = createSiteHealthSeoMonitor({
    readCampaignConfig, getCampaignSites,
    outputDir: output("site-health-seo"),
    statePath: path.join(runtime, "site-health-seo-state.json"),
    intervalMs: Number(process.env.EZVIZ_SITE_HEALTH_SEO_INTERVAL_MS) || TWO_DAYS_MS
  });
  const analytics = createGa4GscAnomalyMonitor({
    ga4Feature,
    outputDir: output("ga4-gsc-anomaly"),
    statePath: path.join(runtime, "ga4-gsc-anomaly-state.json"),
    intervalMs: Number(process.env.EZVIZ_GA4_GSC_ANOMALY_INTERVAL_MS) || TWO_DAYS_MS
  });
  const quota = createQuotaMonitor(root);
  const windyCloud = createWindyCloudSync({
    ga4Feature,
    statePath: path.join(runtime, "windy-cloud-sync-state.json"),
    configPath: path.join(runtime, "windy-cloud-sync-config.json")
  });
  const aiDiagnosis = createAlertAiDiagnosis({ ga4Feature });
  const system = createSystemHealthMonitor({
    rootDir: root, ga4Feature, quotaMonitor: quota, monitors: { plan, live, health, analytics, windyCloud }
  });
  const generator = createTdkGenerator({
    statePath: path.join(runtime, "tdk-generator-state.json"),
    outputDir: output("tdk-generator"),
    readCampaignConfig,
    getCampaignSites
  });
  const notifier = createDesktopNotifier({
    statePath: path.join(runtime, "desktop-notifications.json"),
    baseUrl: "http://localhost:" + port + "/monitor",
    pollIntervalMs: Number(process.env.EZVIZ_DESKTOP_NOTIFY_INTERVAL_MS) || TWO_DAYS_MS,
    getSnapshot: async () => ({
      plan: plan.getState(),
      cloud: windyCloud.getState(),
      quota: await quota.status(),
      health: health.getState(),
      analytics: analytics.getState(),
      system: await system.check()
    })
  });

  registerQuota(app, root, quota);
  registerSiteHealthSeoRoutes(app, { monitor: health, outputDir: output("site-health-seo") });
  registerGa4GscAnomalyRoutes(app, { monitor: analytics, outputDir: output("ga4-gsc-anomaly") });
  registerSystemHealthRoutes(app, { monitor: system });
  registerWindyCloudSyncRoutes(app, { windyCloud });
  registerAlertAiDiagnosisRoutes(app, { diagnosis: aiDiagnosis });
  registerTdkGeneratorRoutes(app, { generator, outputDir: output("tdk-generator"), upload });
  registerDesktopNotificationRoutes(app, { notifier });
  const alertAccount = path.join(credentialsDir, "alert-sheets-service-account.json");
  const alertGoogle = fs.existsSync(alertAccount)
    ? createGa4Connection({ tokenPath: "", serviceAccountPath: alertAccount })
    : ga4Feature;
  registerAlertSheets(app, { plan, google: alertGoogle, shared });

  return {
    start() {
      if (process.env.EZVIZ_SITE_HEALTH_SEO_ENABLED === "1" ||
        (process.env.EZVIZ_SITE_HEALTH_SEO_ENABLED !== "0" && health.isPersistedEnabled())) health.start();
      // 方案 1：GA4/GSC 定时预警默认交由云端 Windy Lite 执行，本机仅按需手动或显式开启时自动定时。
      if (process.env.EZVIZ_GA4_GSC_ANOMALY_ENABLED === "1") analytics.start();
      if (process.env.EZVIZ_QUOTA_AUTO_REFRESH !== "0") quota.start();
      if (process.env.EZVIZ_WINDY_CLOUD_SYNC_ENABLED !== "0") windyCloud.start();
      if (process.env.EZVIZ_DESKTOP_NOTIFY_WATCHER !== "0") notifier.start();
    }
  };
}

module.exports = { registerMonitorCenter };
