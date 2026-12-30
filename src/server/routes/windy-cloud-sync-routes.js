function registerWindyCloudSyncRoutes(app, { windyCloud }) {
  app.get("/api/monitor/windy-cloud/status", (_req, res) => {
    res.json({ ok: true, cloud: windyCloud.getState() });
  });

  app.post("/api/monitor/windy-cloud/sync", async (_req, res) => {
    try {
      const cloud = await windyCloud.syncNow();
      res.json({ ok: true, cloud });
    } catch (error) {
      res.status(400).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post("/api/monitor/windy-cloud/config", (req, res) => {
    try {
      const cloud = windyCloud.updateConfig(req.body || {});
      res.json({ ok: true, cloud });
    } catch (error) {
      res.status(400).json({ ok: false, error: error?.message || String(error) });
    }
  });
}

module.exports = { registerWindyCloudSyncRoutes };
