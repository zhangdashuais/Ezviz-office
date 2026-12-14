const fs = require("fs");
const path = require("path");

function registerLaunchingPlanMonitorRoutes(app, { monitor, outputDir }) {
  app.get("/api/monitor/launching-plan/status", (_req, res) => {
    res.json({ ok: true, monitor: monitor.getState() });
  });

  app.post("/api/monitor/launching-plan/run", async (_req, res) => {
    try {
      const data = await monitor.runCheck({ source: "manual" });
      res.json({ ok: true, result: data.result, reportPath: data.reportPath, monitor: data.state });
    } catch (error) {
      const status = Number(error?.statusCode) || 400;
      res.status(status).json({
        ok: false,
        error: error?.message || String(error),
        monitor: monitor.getState()
      });
    }
  });

  app.get("/api/monitor/launching-plan/report", (_req, res) => {
    const reportPath = monitor.getLastReportPath();
    if (!reportPath || !fs.existsSync(reportPath)) {
      res.status(404).json({ ok: false, error: "尚未生成监测 Excel 报告，请先执行一次监测。" });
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

module.exports = { registerLaunchingPlanMonitorRoutes };
