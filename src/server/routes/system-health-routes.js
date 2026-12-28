function registerSystemHealthRoutes(app, { monitor }) {
  app.get("/api/monitor/system-health", async (_req, res) => {
    try {
      const health = await monitor.check({ testGoogleToken: false });
      res.json({ ok: true, health });
    } catch (error) {
      res.status(500).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post("/api/monitor/system-health/check", async (req, res) => {
    try {
      const health = await monitor.check({ testGoogleToken: Boolean(req.body?.testGoogleToken) });
      res.json({ ok: true, health });
    } catch (error) {
      res.status(500).json({ ok: false, error: error?.message || String(error) });
    }
  });
}

module.exports = { registerSystemHealthRoutes };
