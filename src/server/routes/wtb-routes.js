function registerWtbRoutes(app, deps) {
  const { upload, wtbFeature, logLine, runWithShopLock } = deps;
  const withLock = runWithShopLock || ((_label, fn) => fn());

  function sendError(res, logs, prefix, error) {
    if (error?.code === "TASK_CANCELLED") {
      return res.status(499).json({ ok: false, cancelled: true, error: "任务已由用户停止。", logs });
    }
    if (error?.code === "SHOP_BROWSER_BUSY") {
      return res.status(409).json({ ok: false, busy: true, error: error.message, logs });
    }
    const message = error && error.message ? error.message : String(error);
    logLine(logs, prefix + message);
    return res.status(500).json({ ok: false, error: message, logs });
  }

  app.post("/api/campaign/wtb-plan", upload.fields([
    { name: "excel", maxCount: 1 }
  ]), (req, res) => {
    try {
      res.json({ ok: true, plan: wtbFeature.buildWtbPlan(req.body || {}, req.files || {}) });
    } catch (error) {
      res.status(500).json({ ok: false, error: error && error.message ? error.message : String(error) });
    }
  });

  app.post("/api/campaign/wtb-submit", upload.fields([
    { name: "excel", maxCount: 1 }
  ]), async (req, res) => {
    const logs = [];
    try {
      const result = await withLock("WTB 后台配置", () => wtbFeature.submitWtbToBackend(req.body || {}, req.files || {}, logs));
      logLine(logs, "WTB 后台提交流程完成。");
      res.json({ ok: true, logs, result });
    } catch (error) {
      sendError(res, logs, "WTB 后台提交失败：", error);
    }
  });

  app.post("/api/campaign/wtb-roundtrip-test", async (req, res) => {
    const logs = [];
    try {
      const result = await withLock("WTB 往返测试", () => wtbFeature.testWtbRoundTrip(req.body || {}, logs));
      logLine(logs, "WTB 往返测试完成，测试配置已恢复。");
      res.json({ ok: true, logs, result });
    } catch (error) {
      sendError(res, logs, "WTB 往返测试失败：", error);
    }
  });

  app.post("/api/campaign/wtb-restore", async (req, res) => {
    const logs = [];
    try {
      const result = await withLock("WTB 链接恢复", () => wtbFeature.restoreWtbLink(req.body || {}, logs));
      res.json({ ok: true, logs, result });
    } catch (error) {
      sendError(res, logs, "WTB 链接恢复失败：", error);
    }
  });

  app.get("/api/campaign/wtb-reports/:filename", (req, res) => {
    const reportPath = wtbFeature.getReportPath(req.params.filename);
    if (!reportPath) return res.status(404).json({ ok: false, error: "WTB 执行报告不存在。" });
    res.download(reportPath);
  });
}

module.exports = { registerWtbRoutes };
