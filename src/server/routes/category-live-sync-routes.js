const fs = require("fs");
const path = require("path");

function registerCategoryLiveSyncRoutes(app, { feature, monitor, outputDir, appsScriptPath }) {
  function status() {
    const { intervalMs, intervalDays, nextRunAt, liveSyncEnabled } = monitor.getState();
    return { ...feature.getState(), intervalMs, intervalDays, nextRunAt, enabled: liveSyncEnabled };
  }

  app.get("/api/monitor/category-live-sync/status", (_req, res) => {
    res.json({ ok: true, sync: status() });
  });

  app.get("/api/monitor/category-live-sync/script", (_req, res) => {
    if (!appsScriptPath || !fs.existsSync(appsScriptPath)) {
      res.status(404).json({ ok: false, error: "未找到 Google Apps Script 模板文件。" });
      return;
    }
    res.type("text/plain; charset=utf-8").send(fs.readFileSync(appsScriptPath, "utf8"));
  });

  app.post("/api/monitor/category-live-sync/webhook", async (req, res) => {
    try {
      const result = await feature.configureWebhook({
        webhookUrl: req.body?.webhookUrl,
        webhookSecret: req.body?.webhookSecret
      });
      res.json({ ok: true, configured: result.configured, ping: result.ping || null, sync: status() });
    } catch (error) {
      res.status(400).json({ ok: false, error: error?.message || String(error), sync: status() });
    }
  });

  app.post("/api/monitor/category-live-sync/preview", async (_req, res) => {
    try {
      if (monitor.getState().running) {
        return res.status(409).json({ ok: false, error: "上线计划监测正在执行中。", sync: status() });
      }
      const data = await feature.runSync({ source: "preview", dryRun: true });
      res.json({ ok: true, result: data.result, reportPath: data.reportPath, sync: status() });
    } catch (error) {
      const code = Number(error?.statusCode) || 400;
      res.status(code).json({
        ok: false,
        error: error?.message || String(error),
        sync: status()
      });
    }
  });

  app.post("/api/monitor/category-live-sync/run", async (_req, res) => {
    try {
      if (!monitor.getState().liveSyncEnabled) {
        return res.status(409).json({ ok: false, error: "已关闭 Live 联动。", sync: status() });
      }
      const data = await monitor.runCheck({ source: "manual" });
      const sync = status();
      const ok = sync.lastStatus === "completed";
      res.status(ok ? 200 : 502).json({
        ok, error: sync.lastError, result: sync.lastResult, reportPath: sync.lastReportPath, sync, monitor: data.state
      });
    } catch (error) {
      const code = Number(error?.statusCode) || 400;
      res.status(code).json({
        ok: false,
        error: error?.message || String(error),
        sync: status()
      });
    }
  });

  app.get("/api/monitor/category-live-sync/report", (_req, res) => {
    const reportPath = feature.getLastReportPath();
    if (!reportPath || !fs.existsSync(reportPath)) {
      res.status(404).json({ ok: false, error: "尚未生成分类页 Live 巡查报告，请先执行一次巡查。" });
      return;
    }
    const resolvedReport = path.resolve(reportPath);
    if (outputDir) {
      const resolvedDir = path.resolve(outputDir);
      if (!resolvedReport.startsWith(resolvedDir + path.sep)) {
        res.status(403).json({ ok: false, error: "报告路径不合法。" });
        return;
      }
    }
    res.download(resolvedReport, path.basename(resolvedReport));
  });
}

module.exports = { registerCategoryLiveSyncRoutes };
