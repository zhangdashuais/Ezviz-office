const fs = require("node:fs");
const path = require("node:path");
const { buildProductsTemplateWorkbook, parseProductListWorkbook } = require("../features/tdk-generator");

function registerTdkGeneratorRoutes(app, { generator, outputDir, upload }) {
  app.get("/api/tdk-generator/status", async (_req, res) => {
    res.json({ ok: true, tdk: await generator.getState() });
  });

  app.get("/api/tdk-generator/products-template", (_req, res) => {
    const buffer = buildProductsTemplateWorkbook();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="tdk-products-template.xlsx"; filename*=UTF-8''${encodeURIComponent("TDK产品清单模板.xlsx")}`);
    res.send(buffer);
  });

  app.post("/api/tdk-generator/resolve-products", async (req, res) => {
    try {
      const resolution = await generator.resolveProductUrls(req.body || {});
      res.json({ ok: true, resolution });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  if (upload) {
    app.post("/api/tdk-generator/upload-products", upload.single("file"), async (req, res) => {
      const filePath = req.file?.path;
      try {
        if (!filePath || !fs.existsSync(filePath)) {
          return res.status(400).json({ ok: false, error: "请选择包含产品名称的 Excel 或 CSV 文件。" });
        }
        const parsed = parseProductListWorkbook(filePath);
        if (!parsed.totalRows) {
          return res.status(400).json({ ok: false, error: "Excel 中未读取到有效产品名称或链接。" });
        }
        let resolution = null;
        const siteCode = String(req.body?.siteCode || "").trim();
        const autoResolve = req.body?.autoResolve !== "0" && req.body?.autoResolve !== "false";
        if (siteCode && autoResolve && parsed.productNames.length) {
          resolution = await generator.resolveProductUrls({ siteCode, productNames: parsed.productNames });
        }
        res.json({
          ok: true,
          fileName: req.file.originalname || path.basename(filePath),
          parsed,
          resolution,
        });
      } catch (error) {
        res.status(Number(error?.statusCode) || 400).json({
          ok: false,
          error: error?.message || String(error),
        });
      } finally {
        if (filePath) {
          try { fs.rmSync(filePath, { force: true }); } catch {}
        }
      }
    });
  }

  app.post("/api/tdk-generator/config", async (req, res) => {
    try {
      generator.updateConfig(req.body || {});
      res.json({ ok: true, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  app.post("/api/tdk-generator/run", async (req, res) => {
    try {
      const payload = { ...(req.body || {}) };
      let resolution = null;
      const hasProductNames = Array.isArray(payload.productNames)
        ? payload.productNames.length > 0
        : Boolean(String(payload.productNames || "").trim());
      if (hasProductNames && payload.siteCode) {
        resolution = await generator.resolveProductUrls({
          siteCode: payload.siteCode,
          productNames: payload.productNames,
        });
        const manualUrls = Array.isArray(payload.urls)
          ? payload.urls
          : String(payload.urls || "").split(/[\r\n,;\s]+/).filter(Boolean);
        payload.urls = [...manualUrls, ...resolution.resolvedUrls];
      }
      const { job } = generator.startJob(payload);
      res.status(202).json({ ok: true, job, resolution, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
        tdk: await generator.getState(),
      });
    }
  });

  app.post("/api/tdk-generator/items/:index", async (req, res) => {
    try {
      const result = generator.updateItem(req.params.index, req.body || {});
      res.json({ ok: true, item: result.item, reportPath: result.reportPath, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  app.post("/api/tdk-generator/export", async (_req, res) => {
    try {
      const reportPath = generator.rebuildReport();
      res.json({ ok: true, reportPath, tdk: await generator.getState() });
    } catch (error) {
      res.status(Number(error?.statusCode) || 400).json({
        ok: false,
        error: error?.message || String(error),
      });
    }
  });

  app.get("/api/tdk-generator/report", (_req, res) => {
    const reportPath = generator.getLastReportPath();
    if (!reportPath || !fs.existsSync(reportPath)) {
      res.status(404).json({ ok: false, error: "尚未生成 TDK 审核 Excel，请先执行一次生成。" });
      return;
    }
    const resolvedReport = path.resolve(reportPath);
    if (outputDir) {
      const resolvedDir = path.resolve(outputDir);
      if (!resolvedReport.startsWith(resolvedDir + path.sep)) {
        res.status(403).json({ ok: false, error: "报告路径不合法。" });
        return;
      }
    }
    res.download(resolvedReport, path.basename(resolvedReport));
  });
}

module.exports = { registerTdkGeneratorRoutes };
