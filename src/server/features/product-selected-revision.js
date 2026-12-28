const { parseTargets } = require("./product-revision-sync");

function createSelectedRevision(feature, logLine) {
  const operations = [
    {
      id: "content-sync", label: "同步 Details",
      preview: (body, files, logs) => feature.previewContentSync(body, files.productAlbumImage?.[0], logs),
      submit: (body, files, logs) => feature.submitContentSync(body, files.productAlbumImage?.[0], logs)
    },
    {
      id: "specification-only", label: "只改 Specification", workbook: "specExcel",
      preview: (body, files, logs) => feature.preview(body, files.specExcel[0], null, logs),
      submit: (body, files, logs) => feature.submit(body, files.specExcel[0], null, logs)
    },
    {
      id: "language-only", label: "只改语言包", workbook: "languageDatasheet",
      preview: (body, files, logs) => feature.preview(body, null, files.languageDatasheet[0], logs),
      submit: (body, files, logs) => feature.submit(body, null, files.languageDatasheet[0], logs)
    }
  ];

  function parseJson(value, message) {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    } catch {
      throw new Error(message);
    }
  }

  async function run(body, files, logs, submitting) {
    const selected = parseJson(body.revisionOperations, "请选择有效的修订项目。");
    if (!Array.isArray(selected)) throw new Error("请选择有效的修订项目。");
    const tasks = operations.filter((operation) => selected.includes(operation.id));
    if (!tasks.length || tasks.length !== selected.length) {
      throw new Error("请选择有效的修订项目，每项只能选择一次。");
    }
    const productName = String(body.productName || "").trim();
    if (!productName) throw new Error("请填写产品名称。");
    const targets = parseTargets(body.targetsJson ?? body.targets ?? []);
    if (!targets.length || targets.length > 50) throw new Error("请选择 1 至 50 个目标站点。");
    if (selected.includes("content-sync") && targets.some((target) => target.siteCode === "hq")) {
      throw new Error("同步 Details 时请从目标站点中移除国际站。");
    }
    const expected = submitting && parseJson(body.expectedOperations, "请重新预览选中的修订项目。");
    const plans = tasks.map((task) => {
      if (task.workbook && !files[task.workbook]?.[0]) throw new Error(`请上传「${task.label}」所需文件。`);
      const input = {
        productName,
        updateScope: task.id,
        sourceSiteCode: "hq",
        targets,
        ...(task.id === "specification-only" ? { redOnlySpec: body.redOnlySpec } : {}),
        ...(task.id === "language-only" ? { redOnlyLanguage: body.redOnlyLanguage } : {}),
        ...(task.workbook ? { skipReadbackVerification: body.skipReadbackVerification } : {})
      };
      if (!submitting) return { task, input };
      const preview = expected?.[task.id];
      if (!preview || !Array.isArray(preview.readySites)) throw new Error("请重新预览选中的修订项目。");
      return {
        task,
        input: {
          ...input,
          targets: targets.filter((target) => preview.readySites.includes(target.siteCode)),
          expectedSourceFingerprint: preview.expectedSourceFingerprint,
          expectedTargetFingerprints: preview.expectedTargetFingerprints,
          expectedWorkbookFingerprint: preview.expectedWorkbookFingerprint,
          expectedLanguageDatasheetFingerprint: preview.expectedLanguageDatasheetFingerprint,
          expectedLanguagePackageFingerprints: preview.expectedLanguagePackageFingerprints,
          expectedSpecificationTargetFingerprints: preview.expectedSpecificationTargetFingerprints || {}
        }
      };
    });
    const stages = [];
    for (const { task, input } of plans) {
      const { id, label } = task;
      logLine(logs, `${submitting ? "执行" : "预览"}修订项目：${label}`);
      if (!input.targets.length) {
        stages.push({ id, label, skipped: true });
        continue;
      }
      try {
        const result = await (submitting ? task.submit : task.preview)(input, files, logs);
        stages.push({ id, label, result });
      } catch (error) {
        if (["TASK_CANCELLED", "SHOP_BROWSER_BUSY"].includes(error?.code)) throw error;
        const message = error?.message || String(error);
        logLine(logs, `${label}失败：${message}`);
        stages.push({ id, label, error: message });
      }
    }
    const total = (field) => stages.reduce((count, stage) => count + (stage.result?.[field] || 0), 0);
    return {
      productName,
      stages,
      readyCount: total("readyCount"),
      skippedCount: total("skippedCount") + stages.filter((stage) => stage.skipped).length,
      failedCount: total("failedCount") + stages.filter((stage) => stage.error).length,
      warningCount: total("warningCount") + total("unverifiedCount") + stages.reduce((count, stage) =>
        count + (stage.result?.results || []).reduce((sum, item) => sum + (item.warnings?.length || 0), 0), 0)
    };
  }

  return {
    preview: (body, files, logs) => run(body, files, logs, false),
    submit: (body, files, logs) => run(body, files, logs, true)
  };
}

module.exports = { createSelectedRevision };
