function registerEcadminVideoRoutes(app, deps) {
  const { ecadminVideoFeature, upload, fs } = deps;

  app.post("/api/ecadmin/upload-video", upload.single("file"), async (req, res) => {
    try {
      const result = await ecadminVideoFeature.uploadVideo(req.file);
      res.json({ ok: true, result });
    } catch (error) {
      res.status(400).json({ ok: false, error: error?.message || String(error) });
    } finally {
      if (req.file?.path) await fs.promises.unlink(req.file.path).catch(() => {});
    }
  });

}

module.exports = { registerEcadminVideoRoutes };
