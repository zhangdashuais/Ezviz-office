const fs = require("node:fs");
const path = require("node:path");

function registerSiteHealthSeoRoutes(app, { monitor, outputDir }) {
  const base = "/api/monitor/site-health-seo";

  app.get(`${base}/status`, (_req, res) => {
    res.json({ ok: true, monitor: monitor.getState() });
  });

  app.post(`${base}/run`, async (_req, res) => {
    try {
      const { result, reportPath, state } = await monitor.runCheck({ source: "manual" });
      res.json({ ok: true, result, reportPath, monitor: state });
    } catch (error) {
      res.status(error?.statusCode || 500).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post(`${base}/products`, (req, res) => {
    try {
      res.json({ ok: true, monitor: monitor.setProductWatchlist(req.body?.urls) });
    } catch (error) {
      res.status(error.statusCode || 400).json({ ok: false, error: error.message });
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
      return res.status(404).json({ ok: false, error: "暂无站点可用性与 SEO 报告" });
    }
    res.download(file);
  });
}

module.exports = { registerSiteHealthSeoRoutes };
