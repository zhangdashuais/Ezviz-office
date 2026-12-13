const fs = require("fs");
const pathModule = require("path");

function registerLanguagePackageRoutes(app, deps) {
  const { upload, languagePackageFeature, logLine } = deps;

  app.get("/api/language-package/local-i18n-paths", (_req, res) => {
    try {
      res.json({ ok: true, paths: languagePackageFeature.readLocalI18nPathDefaults() });
    } catch (error) {
      res.status(500).json({ ok: false, error: error.message || String(error) });
    }
  });

  app.post("/api/language-package/local-i18n-paths", (req, res) => {
    try {
      res.json({ ok: true, paths: languagePackageFeature.saveLocalI18nPathDefaults(req.body || {}) });
    } catch (error) {
      res.status(400).json({ ok: false, error: error.message || String(error) });
    }
  });

  app.post("/api/language-package/local-i18n-datasheet", (req, res) => {
    const logs = [];
    try {
      const result = languagePackageFeature.generateLocalI18nDatasheet(req.body || {});
      logLine(logs, `已生成 Datasheet：${result.outputFile}`);
      logLine(logs, `已替换 HTML 语言包字段：${result.htmlReplacementCount} 处`);
      if (result.htmlBackupFile) logLine(logs, `原 HTML 备份：${result.htmlBackupFile}`);
      res.json({ ok: true, logs, result });
    } catch (error) {
      logLine(logs, `本地 i18n Datasheet 生成失败：${error.message || String(error)}`);
      res.status(500).json({ ok: false, error: error.message || String(error), logs });
    }
  });

  app.post("/api/language-package/text-translation-workbook", upload.single("productWorkbook"), (req, res) => {
    let result;
    const cleanupUpload = () => {
      if (!req.file?.path) return;
      fs.rmSync(req.file.path, { force: true });
      try { fs.rmdirSync(pathModule.dirname(req.file.path)); } catch {}
    };
    try {
      result = languagePackageFeature.generateTextTranslationWorkbook({
        ...(req.body || {}),
        productWorkbookFile: req.file?.path || ""
      });
      res.download(result.outputFile, result.fileName, (error) => {
        fs.rmSync(result.outputDir, { recursive: true, force: true });
        cleanupUpload();
        if (error && !res.headersSent) res.status(500).json({ ok: false, error: error.message || String(error) });
      });
    } catch (error) {
      if (result?.outputDir) fs.rmSync(result.outputDir, { recursive: true, force: true });
      cleanupUpload();
      res.status(400).json({ ok: false, error: error.message || String(error) });
    }
  });

}

module.exports = { registerLanguagePackageRoutes };
