function registerProductEmptyLinkRoutes(app, { upload, feature, logLine, runWithShopLock }) {
  const withLock = runWithShopLock || ((_label, fn) => fn());

  async function handle(req, res, operation, label) {
    const logs = [];
    try {
      const result = await withLock(label, () => operation(req.body || {}, logs));
      res.json({ ok: true, logs, result });
    } catch (error) {
      if (error?.code === "TASK_CANCELLED") {
        return res.status(499).json({ ok: false, cancelled: true, error: "任务已由用户停止。", logs });
      }
      if (error?.code === "SHOP_BROWSER_BUSY") {
        return res.status(409).json({ ok: false, busy: true, error: error.message, logs });
      }
      const message = error?.message || String(error);
      logLine(logs, `${label}失败：${message}`);
      const status = /请|不能|不一致|最多|没有找到|已变化/.test(message) ? 400 : 500;
      res.status(status).json({ ok: false, error: message, logs });
    }
  }

  app.post("/api/product-empty-link/preview", upload.none(), (req, res) =>
    handle(req, res, feature.preview, "产品空链接预览"));
  app.post("/api/product-empty-link/submit", upload.none(), (req, res) =>
    handle(req, res, feature.submit, "产品空链接创建"));
}

module.exports = { registerProductEmptyLinkRoutes };
