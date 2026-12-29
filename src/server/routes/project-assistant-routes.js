function registerProjectAssistantRoutes(app, { assistant, guidePath }) {
  app.get("/api/project-assistant/guide", (_req, res) => res.download(guidePath));

  app.post("/api/project-assistant/ask", async (req, res) => {
    try {
      res.json({ ok: true, answer: await assistant.ask(req.body?.question, req.body?.history) });
    } catch (error) {
      res.status(error.status || 500).json({ ok: false, error: error.status ? error.message : "项目功能助手暂不可用。" });
    }
  });
}

module.exports = { registerProjectAssistantRoutes };
