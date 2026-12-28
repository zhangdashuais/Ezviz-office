const fs = require("node:fs");
const path = require("node:path");

function registerGa4GscAnomalyRoutes(app, { monitor, outputDir }) {
  const base = "/api/monitor/ga4-gsc-anomaly";

  app.get(`${base}/status`, (_req, res) => {
    res.json({ ok: true, monitor: monitor.getState() });
  });

  app.post(`${base}/run`, async (req, res) => {
    try {
      const { result, reportPath, state } = await monitor.runCheck({
        dropThresholdPct: req.body?.dropThresholdPct,
        source: "manual"
      });
      res.json({ ok: true, result, reportPath, monitor: state });
    } catch (error) {
      res.status(error?.statusCode || 500).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post(`${base}/schedule`, (req, res) => {
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ ok: false, error: "缺少开关状态" });
    }
    res.json({ ok: true, monitor: monitor.setScheduleEnabled(enabled) });
  });

  app.get(`${base}/report`, (_req, res) => {
    const file = monitor.getLastReportPath();
    if (
      !file ||
      path.dirname(path.resolve(file)) !== path.resolve(outputDir) ||
      !file.endsWith(".xlsx") ||
      !fs.existsSync(file)
    ) {
      return res.status(404).json({ ok: false, error: "暂无 GA4 / GSC 异常分析报告" });
    }
    res.download(file);
  });
}

module.exports = { registerGa4GscAnomalyRoutes };
