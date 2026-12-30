function registerAlertAiDiagnosisRoutes(app, { diagnosis }) {
  app.post("/api/monitor/ai-diagnosis", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const alert = body.alert && typeof body.alert === "object" ? body.alert : body;
      const force = Boolean(body.force);
      const result = await diagnosis.diagnose(alert, { force });
      res.json({ ok: true, result });
    } catch (error) {
      res.status(error.status || 500).json({ ok: false, error: error.message || "AI 归因分析失败。" });
    }
  });
}

module.exports = { registerAlertAiDiagnosisRoutes };
