function registerOperationSummaryRoutes(app, { operationSummary }) {
  app.post("/api/operation-summary", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const { summary, cached } = await operationSummary.summarize(req.body);
      res.json({ ok: true, summary, cached });
    } catch (error) {
      if (error.isSummaryError) return res.status(error.status).json({ ok: false, error: error.message });
      res.status(500).json({ ok: false, error: "暂时无法生成摘要，请稍后重试。" });
    }
  });
}

module.exports = { registerOperationSummaryRoutes };
