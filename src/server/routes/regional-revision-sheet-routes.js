function registerRegionalRevisionSheetRoutes(app, { feature, appsScript, scriptPath }) {
  function send(handler) {
    return async (req, res) => {
      try {
        res.json({ ok: true, result: await handler(req.body || {}) });
      } catch (error) {
        if (error.code === "TASK_CANCELLED") throw error;
        const authorizationExpired = error.code === "GOOGLE_AUTH_EXPIRED";
        res.status(authorizationExpired ? 401 : 400).json({ ok: false, error: error.message });
      }
    };
  }

  app.post("/api/regional-revision-sheet/preview", send((body) => feature.preview(body, [])));
  app.post("/api/regional-revision-sheet/submit", send((body) => feature.submit(body.token)));
  app.get("/api/regional-revision-sheet/apps-script-status", send(() => appsScript.status()));
  app.post("/api/regional-revision-sheet/apps-script", send((body) => appsScript.configure(body)));
  app.get("/api/regional-revision-sheet/apps-script", (_req, res) => res.download(scriptPath));
}

module.exports = { registerRegionalRevisionSheetRoutes };
