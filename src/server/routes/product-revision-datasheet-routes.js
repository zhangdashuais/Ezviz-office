const { isUtf8 } = require("node:buffer");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const multer = require("multer");

const maxFileSize = 25 * 1024 * 1024;
const allowedExtensions = new Set([".pdf", ".xls", ".xlsx"]);
const uploadIdPattern = /^\d{13}\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.(?:pdf|xls|xlsx)$/;

function registerProductRevisionDatasheetRoutes(app, { uploadRoot, openDownloadCenter }) {
  const receiveFile = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxFileSize + 1, fields: 0 }
  }).single("file");

  app.post("/api/product-revision/datasheet-upload", (req, res, next) => {
    receiveFile(req, res, (error) => {
      if (!error) return next();
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ ok: false, error: "Datasheet 不得超过 25 MiB。" });
      }
      res.status(400).json({ ok: false, error: "请使用 multipart/form-data 的 file 字段上传一份 Datasheet。" });
    });
  }, async (req, res) => {
    const file = req.file;
    if (!file?.size) {
      return res.status(400).json({ ok: false, error: "请上传非空的 Datasheet 文件。" });
    }
    const extension = path.extname(file.originalname).toLowerCase();
    if (!allowedExtensions.has(extension)) {
      return res.status(415).json({ ok: false, error: "请上传 PDF、XLS 或 XLSX 文件。" });
    }
    const originalName = file.originalname;
    const latin1Bytes = Buffer.from(originalName, "latin1");
    const fileName = /^[\u0000-\u00ff]*$/.test(originalName) && isUtf8(latin1Bytes)
      ? latin1Bytes.toString("utf8") : originalName;
    const directory = String(Date.now());
    const uploadId = `${directory}/${randomUUID()}${extension}`;
    const destination = path.join(uploadRoot, uploadId);
    try {
      await fs.mkdir(path.join(uploadRoot, directory), { recursive: true });
      await fs.writeFile(destination, file.buffer, { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") await fs.rm(destination, { force: true }).catch(() => {});
      return res.status(500).json({ ok: false, error: "Datasheet 暂存失败。" });
    }
    res.status(201).json({ ok: true, result: { uploadId, fileName, size: file.size } });
  });

  app.post("/api/product-revision/datasheet-login", async (req, res) => {
    const uploadId = req.body?.uploadId;
    if (typeof uploadId !== "string" || !uploadIdPattern.test(uploadId)) {
      return res.status(400).json({ ok: false, error: "请先上传一份 Datasheet。" });
    }
    const file = await fs.stat(path.join(uploadRoot, uploadId)).catch(() => null);
    if (!file?.isFile()) {
      return res.status(404).json({ ok: false, error: "暂存文件已失效，请重新上传。" });
    }
    try {
      const result = await openDownloadCenter();
      res.json({ ok: true, result });
    } catch (error) {
      res.status(502).json({ ok: false, error: error.message });
    }
  });
}

module.exports = { registerProductRevisionDatasheetRoutes };
