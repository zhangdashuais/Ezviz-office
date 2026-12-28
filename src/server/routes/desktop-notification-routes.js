function registerDesktopNotificationRoutes(app, { notifier }) {
  app.get("/api/monitor/notifications/status", (_req, res) => {
    res.json({ ok: true, notifications: notifier.getState() });
  });

  app.post("/api/monitor/notifications/settings", (req, res) => {
    try {
      const notifications = notifier.updateSettings(req.body || {});
      res.json({ ok: true, notifications });
    } catch (error) {
      const code = Number(error?.statusCode) || 400;
      res.status(code).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post("/api/monitor/notifications/test", async (_req, res) => {
    try {
      const result = await notifier.sendTest();
      res.json({ ok: true, notifications: result.state });
    } catch (error) {
      const code = Number(error?.statusCode) || 500;
      res.status(code).json({ ok: false, error: error?.message || String(error) });
    }
  });
}

module.exports = { registerDesktopNotificationRoutes };
