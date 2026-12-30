const multer = require("multer");

function registerTemplateOrganizerRoutes(app, { organize }) {
  const receiveFile = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, fieldSize: 64, fields: 1, files: 1 }
  }).single("file");

  app.post("/api/template-organizer/organize", (req, res, next) => {
    receiveFile(req, res, (error) => {
      if (!error) return next();
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ ok: false, error: "上传文件不得超过 8 MiB。" });
      }
      return res.status(400).json({ ok: false, error: "请在 file 字段上传一份文件，并可通过 template 指定模板。" });
    });
  }, async (req, res) => {
    try {
      const result = await organize({ buffer: req.file?.buffer, filename: req.file?.originalname, template: req.body?.template });
      res.json({ ok: true, result });
    } catch (error) {
      res.status(error.status || 500).json({ ok: false, error: error.status ? error.message : "模板整理暂不可用。" });
    }
  });
}

module.exports = { registerTemplateOrganizerRoutes };
