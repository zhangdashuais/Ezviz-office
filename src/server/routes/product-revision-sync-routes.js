const fs = require("fs");
const XLSX = require("xlsx");
const { hasCombinedPublishingSheets } = require("../../../办公软件/111/src/product-publishing-input-rules");
const { createSelectedRevision } = require("../features/product-selected-revision");

function isCombinedWorkbookFile(file) {
  if (!file?.path || !fs.existsSync(file.path)) return false;
  try {
    const workbook = XLSX.read(fs.readFileSync(file.path), { type: "buffer", bookSheets: true });
    return hasCombinedPublishingSheets(workbook.SheetNames);
  } catch {
    return false;
  }
}

function registerProductRevisionSyncRoutes(app, deps) {
  const {
    upload,
    feature,
    batchFeature,
    delistingFeature,
    umpDownloadCenter,
    logLine,
    runWithShopLock
  } = deps;
  const withLock = runWithShopLock || ((_label, fn) => fn());
  const selectedRevision = createSelectedRevision(feature, logLine, { umpDownloadCenter });

  const excelArgs = (req) => {
    const updateScope = String(req.body?.updateScope || "").trim().toLowerCase();
    const specificationOnly = updateScope === "specification-only";
    const languageOnly = updateScope === "language-only";
    const combinedExcel = req.files?.combinedExcel?.[0] || null;
    let specificationExcel = req.files?.specExcel?.[0] || combinedExcel || null;
    let languageDatasheet = req.files?.languageDatasheet?.[0] || combinedExcel || null;
    if (!specificationOnly && !languageOnly) {
      if (specificationExcel && !languageDatasheet && isCombinedWorkbookFile(specificationExcel)) {
        languageDatasheet = specificationExcel;
      } else if (languageDatasheet && !specificationExcel && isCombinedWorkbookFile(languageDatasheet)) {
        specificationExcel = languageDatasheet;
      }
    }
    if (!languageOnly && !specificationExcel) throw new Error("请上传 Specification Excel。");
    if (!specificationOnly && !languageDatasheet) throw new Error("请上传语言包 Datasheet。");
    return [req.body || {}, specificationExcel, languageDatasheet];
  };
  const batchArgs = (req) => [req.body || {}, req.files || []];
  const delistingArgs = (req) => [req.body || {}];
  const contentSyncArgs = (req) => [req.body || {}, req.file || null];
  const selectedRevisionArgs = (req) => [req.body || {}, req.files || {}];

  async function handle(req, res, operation, label, buildArgs, allowServerError) {
    const logs = [];
    try {
      const args = buildArgs(req);
      const result = await withLock(label, () => operation(...args, logs));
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
      const status = allowServerError
        && !/请|不能|不存在|不正确|重复|不一致|最多|没有找到|没有识别/.test(message)
        ? 500 : 400;
      res.status(status).json({ ok: false, error: message, logs });
    }
  }

  const excelUpload = upload.fields([
    { name: "specExcel", maxCount: 1 },
    { name: "languageDatasheet", maxCount: 1 },
    { name: "combinedExcel", maxCount: 1 }
  ]);
  const selectedRevisionUpload = upload.fields([
    { name: "specExcel", maxCount: 1 },
    { name: "languageDatasheet", maxCount: 1 },
    { name: "productAlbumImage", maxCount: 1 },
    { name: "umpDatasheetFile", maxCount: 1 },
    { name: "umpCoverFile", maxCount: 1 }
  ]);
  [
    ["/api/product-revision/selected-preview", selectedRevisionUpload, selectedRevision.preview, "修订已上架产品预览", selectedRevisionArgs, true],
    ["/api/product-revision/selected-submit", selectedRevisionUpload, selectedRevision.submit, "修订已上架产品提交", selectedRevisionArgs, true],
    ["/api/product-revision-sync/preview", excelUpload, feature.preview, "product revision preview", excelArgs, true],
    ["/api/product-revision-sync/submit", excelUpload, feature.submit, "product revision submit", excelArgs, true],
    ["/api/product-revision/preview", upload.none(), feature.previewDirectRevision, "direct revision preview", delistingArgs, true],
    ["/api/product-revision/submit", upload.none(), feature.submitDirectRevision, "direct revision submit", delistingArgs, true],
    ["/api/product-catalog/search", upload.none(), feature.searchBackendProducts, "product catalog search", delistingArgs, true],
    ["/api/product-revision/common-preview", upload.none(), feature.previewCommonRevision, "common revision preview", delistingArgs, true],
    ["/api/product-revision/common-submit", upload.none(), feature.submitCommonRevision, "common revision submit", delistingArgs, true],
    ["/api/product-content-sync/preview", upload.single("productAlbumImage"), feature.previewContentSync, "product content sync preview", contentSyncArgs, true],
    ["/api/product-content-sync/execute", upload.none(), feature.executeContentSync, "Overview 直接同步", delistingArgs, true],
    ["/api/product-content-sync/submit", upload.single("productAlbumImage"), feature.submitContentSync, "product content sync submit", contentSyncArgs, true],
    ["/api/product-availability/search", upload.none(), feature.searchProductAvailability, "product availability search", delistingArgs, true],
    ["/api/product-publishing/preview", excelUpload, feature.previewPublishing, "product publishing preview", excelArgs, true],
    ["/api/product-publishing/submit", excelUpload, feature.submitPublishing, "product publishing submit", excelArgs, true],
    ["/api/product-publishing/batch-preview", upload.array("productFiles", 40), batchFeature.preview, "batch publishing preview", batchArgs],
    ["/api/product-publishing/batch-submit", upload.array("productFiles", 40), batchFeature.submit, "batch publishing submit", batchArgs],
    ["/api/product-delisting/preview", upload.none(), delistingFeature.preview, "product delisting preview", delistingArgs],
    ["/api/product-delisting/submit", upload.none(), delistingFeature.submit, "product delisting submit", delistingArgs]
  ].forEach(([route, middleware, operation, label, buildArgs, allowServerError]) => {
    app.post(route, middleware, (req, res) =>
      handle(req, res, operation, label, buildArgs, allowServerError));
  });
}

module.exports = { registerProductRevisionSyncRoutes };
