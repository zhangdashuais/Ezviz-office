const { parseTargets } = require("./product-revision-sync");

function createSelectedRevision(feature, logLine, { umpDownloadCenter } = {}) {
  const operations = [
    {
      id: "content-sync",
      label: "同步 Details",
      requiresTargets: true,
      preview: (body, files, logs) => feature.previewContentSync(body, files.productAlbumImage?.[0], logs),
      submit: (body, files, logs) => feature.submitContentSync(body, files.productAlbumImage?.[0], logs)
    },
    {
      id: "specification-only",
      label: "只改 Specification",
      workbook: "specExcel",
      requiresTargets: true,
      preview: (body, files, logs) => feature.preview(body, files.specExcel[0], null, logs),
      submit: (body, files, logs) => feature.submit(body, files.specExcel[0], null, logs)
    },
    {
      id: "spec-ai-patch",
      label: "AI 局部改 Specification",
      requiresTargets: true,
      preview: (body, _files, logs) => feature.previewSpecAiPatch(body, logs),
      submit: (body, _files, logs) => feature.submitSpecAiPatch(body, logs)
    },
    {
      id: "language-only",
      label: "只改语言包",
      workbook: "languageDatasheet",
      requiresTargets: true,
      preview: (body, files, logs) => feature.preview(body, null, files.languageDatasheet[0], logs),
      submit: (body, files, logs) => feature.submit(body, null, files.languageDatasheet[0], logs)
    },
    {
      id: "ump-datasheet",
      label: "替换 UMP Datasheet",
      requiresTargets: false,
      optionalFiles: ["umpDatasheetFile", "umpCoverFile"],
      preview: (body, files, logs) => {
        if (!umpDownloadCenter?.previewDatasheetReplacement) {
          throw new Error("当前服务未启用 UMP Datasheet 自动替换模块。");
        }
        return umpDownloadCenter.previewDatasheetReplacement({
          productName: body.productName,
          datasheetFile: files.umpDatasheetFile?.[0] || null,
          coverFile: files.umpCoverFile?.[0] || null,
          downloadId: body.downloadId || ""
        }, logs);
      },
      submit: (body, files, logs) => {
        if (!umpDownloadCenter?.submitDatasheetReplacement) {
          throw new Error("当前服务未启用 UMP Datasheet 自动替换模块。");
        }
        return umpDownloadCenter.submitDatasheetReplacement({
          productName: body.productName,
          datasheetFile: files.umpDatasheetFile?.[0] || null,
          coverFile: files.umpCoverFile?.[0] || null,
          downloadId: body.downloadId || "",
          expectedFingerprint: body.expectedFingerprint || "",
          skipReadbackVerification: body.skipReadbackVerification
        }, logs);
      }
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

  function hasAnyOptionalFile(task, files) {
    return (task.optionalFiles || []).some((field) => Boolean(files[field]?.[0]));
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

    const needsMallTargets = tasks.some((task) => task.requiresTargets);
    const rawTargets = body.targetsJson ?? body.targets ?? [];
    const targets = needsMallTargets || (typeof rawTargets === "string" ? rawTargets.trim() : rawTargets.length)
      ? parseTargets(rawTargets)
      : [];
    if (needsMallTargets && (!targets.length || targets.length > 50)) {
      throw new Error("请选择 1 至 50 个目标站点。");
    }
    if (selected.includes("content-sync") && targets.some((target) => target.siteCode === "hq")) {
      throw new Error("同步 Details 时请从目标站点中移除国际站。");
    }

    const expected = submitting && parseJson(body.expectedOperations, "请重新预览选中的修订项目。");
    const plans = tasks.map((task) => {
      if (task.optionalFiles && !hasAnyOptionalFile(task, files)) {
        return {
          task,
          autoSkipped: true,
          reason: "未上传 UMP Datasheet 或图标文件，已自动跳过。"
        };
      }
      if (task.workbook && !files[task.workbook]?.[0]) {
        throw new Error(`请上传「${task.label}」所需文件。`);
      }
      if (task.id === "spec-ai-patch" && !submitting && !String(body.specAiInstruction || "").trim()) {
        throw new Error("请填写「AI 局部改 Specification」的修改指令。");
      }

      const input = {
        productName,
        updateScope: task.id,
        sourceSiteCode: "hq",
        targets,
        skipReadbackVerification: body.skipReadbackVerification,
        ...(task.id === "specification-only" ? { redOnlySpec: body.redOnlySpec } : {}),
        ...(task.id === "language-only" ? { redOnlyLanguage: body.redOnlyLanguage } : {}),
        ...(task.id === "spec-ai-patch" ? { specAiInstruction: body.specAiInstruction } : {}),
        ...(task.id === "ump-datasheet" ? { downloadId: body.umpDownloadId || "" } : {})
      };
      if (!submitting) return { task, input };

      const preview = expected?.[task.id];
      if (task.id === "ump-datasheet") {
        if (!preview || preview.skipped) {
          return { task, autoSkipped: true, reason: preview?.reason || "未上传 UMP 文件或预览无待执行项，已跳过。" };
        }
        return {
          task,
          input: {
            ...input,
            downloadId: preview.downloadId || input.downloadId || "",
            expectedFingerprint: preview.expectedFingerprint || ""
          }
        };
      }

      if (!preview || !Array.isArray(preview.readySites)) {
        throw new Error("请重新预览选中的修订项目。");
      }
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
          expectedSpecificationTargetFingerprints: preview.expectedSpecificationTargetFingerprints || {},
          plannedOperationsBySite: preview.plannedOperationsBySite || {}
        }
      };
    });

    const stages = [];
    for (const plan of plans) {
      const { task, input, autoSkipped, reason } = plan;
      const { id, label } = task;
      if (autoSkipped) {
        logLine(logs, `${label}：${reason}`);
        stages.push({ id, label, skipped: true, reason });
        continue;
      }
      logLine(logs, `${submitting ? "执行" : "预览"}修订项目：${label}`);
      if (task.requiresTargets && !input.targets.length) {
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
