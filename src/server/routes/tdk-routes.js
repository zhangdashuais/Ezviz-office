function registerTdkRoutes(app, deps) {
  const { upload, tdkManagement, logLine, runWithShopLock } = deps;
  const withLock = runWithShopLock || ((_label, fn) => fn());
  const fields = [{ name: "tdkExcel", maxCount: 1 }];

  app.post("/api/tdk/plan", upload.fields(fields), (req, res) => {
    try {
      const plan = tdkManagement.buildPlan(req.body || {}, req.files || {});
      res.json({ ok: true, plan });
    } catch (error) {
      res.status(400).json({ ok: false, error: error && error.message ? error.message : String(error) });
    }
  });

  app.post("/api/tdk/submit", upload.fields(fields), async (req, res) => {
    const logs = [];
    try {
      const result = await withLock("TDK 后台配置", () => tdkManagement.submit(req.body || {}, req.files || {}, logs));
      res.json({ ok: true, logs, result });
    } catch (error) {
      if (error?.code === "TASK_CANCELLED") {
        return res.status(499).json({ ok: false, cancelled: true, error: "任务已由用户停止。", logs });
      }
      if (error?.code === "SHOP_BROWSER_BUSY") {
        return res.status(409).json({ ok: false, busy: true, error: error.message, logs });
      }
      const message = error && error.message ? error.message : String(error);
      logLine(logs, "TDK 后台提交失败：" + message);
      res.status(500).json({ ok: false, error: message, logs });
    }
  });
}

module.exports = { registerTdkRoutes };
