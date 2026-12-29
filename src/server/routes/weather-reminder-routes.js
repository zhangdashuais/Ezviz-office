function registerWeatherReminderRoutes(app, { weatherReminder }) {
  app.get("/api/weather-reminder", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json({ ok: true, weather: await weatherReminder.get() });
    } catch {
      res.status(502).json({ ok: false, error: "暂时无法获取杭州天气，请稍后重试。" });
    }
  });
}

module.exports = { registerWeatherReminderRoutes };
