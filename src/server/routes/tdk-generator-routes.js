const fs = require("node:fs");
const path = require("node:path");

function registerTdkGeneratorRoutes(app, { generator, outputDir }) {
  app.get("/api/tdk-generator/status", async (_req, res) => {
    res.json({ ok: true, tdk: await generator.getState() });
  });

  app.post("/api/tdk-generator/config", async (req, res) => {
    try {
      generator.updateConfig(req.body || {});
      res.json({ ok: true, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  app.post("/api/tdk-generator/run", async (req, res) => {
    try {
      const { job } = generator.startJob(req.body || {});
      res.status(202).json({ ok: true, job, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
        tdk: await generator.getState(),
      });
    }
  });

  app.post("/api/tdk-generator/items/:index", async (req, res) => {
    try {
      const result = generator.updateItem(req.params.index, req.body || {});
      res.json({ ok: true, item: result.item, reportPath: result.reportPath, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  app.post("/api/tdk-generator/export", async (_req, res) => {
    try {
      const reportPath = generator.rebuildReport();
      res.json({ ok: true, reportPath, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  app.get("/api/tdk-generator/report", (_req, res) => {
    const reportPath = generator.getLastReportPath();
    if (!reportPath || !fs.existsSync(reportPath)) {
      res.status(404).json({ ok: false, error: "尚未生成 TDK 审核 Excel，请先执行一次生成。" });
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

module.exports = { registerTdkGeneratorRoutes };
