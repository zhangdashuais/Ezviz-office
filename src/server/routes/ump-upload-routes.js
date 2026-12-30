const fs = require("node:fs");
const {
  DEFAULT_DOWNLOAD_TYPES,
  DEFAULT_DATASHEET_LEVEL2,
  MAX_COVER_BYTES,
  MAX_DATASHEET_BYTES,
  maskAccount
} = require("../features/ecadmin-download-center");

function registerUmpUploadRoutes(app, deps) {
  const { upload, umpDownloadCenter, logLine } = deps;

  function parseJson(raw, message) {
    if (raw == null || raw === "") return null;
    if (typeof raw === "object") return raw;
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error(message);
    }
  }

  function decodeFileName(file) {
    if (!file) return file;
    const raw = String(file.originalname || "");
    try {
      const bytes = Buffer.from(raw, "latin1");
      if (/^[\u0000-\u00ff]*$/.test(raw)) {
        return { ...file, originalname: bytes.toString("utf8") };
      }
    } catch {}
    return file;
  }

  function buildUploadedFileMap(files) {
    const map = new Map();
    for (const file of files || []) {
      map.set(file.fieldname, decodeFileName(file));
    }
    return map;
  }

  function resolveItemsFromRequest(req) {
    const fileMap = buildUploadedFileMap(req.files);
    const defaultCover = fileMap.get("defaultCover") || null;
    const rawItems = parseJson(req.body?.itemsJson, "上传清单格式不正确，请刷新页面后重试。");
    if (!Array.isArray(rawItems) || !rawItems.length) {
      throw new Error("请至少填写一条要上传的产品资料。");
    }
    return rawItems.map((raw, idx) => {
      const itemKey = String(raw?.itemKey || `row-${idx + 1}`);
      const dsField = raw?.datasheetField || `datasheet_${idx}`;
      const coverField = raw?.coverField || `cover_${idx}`;
      return {
        itemKey,
        mode: raw?.mode || req.body?.mode || "auto",
        productName: String(raw?.productName || raw?.title || "").trim(),
        downloadId: String(raw?.downloadId || "").trim(),
        pathname: String(raw?.pathname || "").trim(),
        downloadTypeTitle: String(raw?.downloadTypeTitle || req.body?.defaultDownloadType || "Product Datasheet").trim(),
        level2Title: String(raw?.level2Title ?? req.body?.defaultLevel2 ?? "").trim(),
        productQuery: String(raw?.productQuery || "").trim(),
        autoLinkProduct: raw?.autoLinkProduct ?? (req.body?.autoLinkProduct !== "0"),
        weight: raw?.weight ?? 0,
        datasheetFile: fileMap.get(dsField) || null,
        coverFile: fileMap.get(coverField) || null
      };
    });
  }

  function defaultCoverFromRequest(req) {
    return buildUploadedFileMap(req.files).get("defaultCover") || null;
  }

  async function cleanupFiles(files) {
    await Promise.all((files || []).map((file) =>
      file?.path ? fs.promises.unlink(file.path).catch(() => {}) : Promise.resolve()
    ));
  }

  function sendError(res, error, logs) {
    const status = error?.code === "TASK_CANCELLED" ? 499
      : (error?.code === "UMP_BROWSER_BUSY" || error?.status === 409) ? 409 : 400;
    res.status(status).json({
      ok: false,
      error: error?.message || String(error),
      logs
    });
  }

  app.get("/api/ump-upload/status", (_req, res) => {
    const user = String(process.env.ECADMIN_USER || "").trim();
    const pass = String(process.env.ECADMIN_PASSWORD || "").trim();
    res.json({
      ok: true,
      result: {
        configured: Boolean(user && pass),
        accountHint: user ? maskAccount(user) : "",
        downloadTypes: DEFAULT_DOWNLOAD_TYPES,
        level2ByType: { "Product Datasheet": DEFAULT_DATASHEET_LEVEL2 },
        maxCoverKb: Math.round(MAX_COVER_BYTES / 1024),
        maxFileMb: Math.round(MAX_DATASHEET_BYTES / (1024 * 1024))
      }
    });
  });

  app.get("/api/ump-upload/catalog", async (req, res) => {
    const logs = [];
    try {
      const result = await umpDownloadCenter.getCatalog({ refresh: req.query?.refresh === "1" }, logs);
      res.json({ ok: true, result, logs });
    } catch (error) {
      sendError(res, error, logs);
    }
  });

  app.post("/api/ump-upload/search", async (req, res) => {
    const logs = [];
    try {
      const query = String(req.body?.query || "").trim();
      logLine?.(logs, `查询 UMP 下载中心记录：${query || "最近记录"}`);
      const result = await umpDownloadCenter.searchRecords({ query }, logs);
      res.json({ ok: true, result, logs });
    } catch (error) {
      sendError(res, error, logs);
    }
  });

  app.post("/api/ump-upload/preview", upload.any(), async (req, res) => {
    const logs = [];
    try {
      const items = resolveItemsFromRequest(req);
      const result = await umpDownloadCenter.previewBatchItems(items, {
        mode: req.body?.mode || "auto",
        defaultDownloadType: req.body?.defaultDownloadType || "Product Datasheet",
        defaultLevel2: req.body?.defaultLevel2 || "",
        autoLinkProduct: req.body?.autoLinkProduct !== "0",
        defaultCoverFile: defaultCoverFromRequest(req)
      }, logs);
      res.json({ ok: true, result, logs });
    } catch (error) {
      sendError(res, error, logs);
    } finally {
      await cleanupFiles(req.files);
    }
  });

  app.post("/api/ump-upload/submit", upload.any(), async (req, res) => {
    const logs = [];
    try {
      const items = resolveItemsFromRequest(req);
      const expectedPlans = parseJson(req.body?.expectedPlansJson, "缺少预览确认数据，请重新预览。");
      if (!expectedPlans || typeof expectedPlans !== "object") {
        throw new Error("请先执行预览后再提交上传。");
      }
      const result = await umpDownloadCenter.submitBatchItems(items, {
        mode: req.body?.mode || "auto",
        defaultDownloadType: req.body?.defaultDownloadType || "Product Datasheet",
        defaultLevel2: req.body?.defaultLevel2 || "",
        skipReadbackVerification: req.body?.skipReadbackVerification,
        defaultCoverFile: defaultCoverFromRequest(req),
        expectedPlans
      }, logs);
      res.json({ ok: true, result, logs });
    } catch (error) {
      sendError(res, error, logs);
    } finally {
      await cleanupFiles(req.files);
    }
  });
}

module.exports = { registerUmpUploadRoutes };
