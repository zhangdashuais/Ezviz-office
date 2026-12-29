function registerWeatherReminderRoutes(app, { weatherReminder }) {
  app.post("/api/weather-reminder/note", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json({ ok: true, note: await weatherReminder.nextNote() });
    } catch {
      res.status(502).json({ ok: false, error: "Gemini 暂时没写好新便签，请稍后再试。" });
    }
  });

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
