// Select report facts explicitly. Never forward full worksheets, translations, HTML, or raw logs.
(() => {
  const short = (value, size = 110) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, size);
  const statuses = {
    ready: "可执行", completed: "完成", partial: "部分失败", failed: "失败", skipped: "跳过",
    "no-change": "无变化", "saved-unverified": "已保存待核验", "completed-with-warning": "完成待核查",
    passed: "回读通过", "passed-unverified": "待回读核验", warning: "需核查",
    pending: "未确认", "batch-passed": "已按站点合并处理"
  };
  const status = value => statuses[value] || short(value, 40) || "状态未知";
  const site = item => short(item.site?.name || item.site?.siteCode || item.siteCode, 48);
  const warnings = row => (row.warnings || []).map(item => short(item.message || item)).join("；");

  function productReport(result, submitted, name) {
    const rows = [];
    const packs = [];
    const add = (text, priority = 0) => rows.push({ text: short(text, 480), priority });
    const label = short(name, 60) + (submitted ? " · 执行结果" : " · 预览，尚未提交");
    const batch = Array.isArray(result.languagePackageResults);
    const previewBatch = result.mode === "product-publishing-batch-preview";
    const header = [label, short(result.productName)];
    if (result.mode?.startsWith("product-publishing-")) {
      header.push(result.forceTranslationOverwrite ? "策略：允许覆盖已有译文" : "策略：只填空，保留已有译文");
    }
    if (result.skipReadbackVerification) header.push("跳过回读核验");
    const metrics = [];
    for (const [key, title, warn] of [
      ["productCount", "产品"], ["targetCount", "目标站点"], [submitted ? "completedCount" : "readyCount", submitted ? "完成" : "可执行"],
      ["partialCount", "部分失败", true], ["failedCount", "失败", true], ["skippedCount", "跳过"], ["unverifiedCount", "待核验", true]
    ]) {
      if (result[key] != null && (result[key] || key === "failedCount")) metrics.push([title, result[key], warn]);
    }
    function pack(item, data, context, merged = false) {
      const state = merged ? item.status : item.components?.languagePackage;
      const count = Number(data.changedCellCount || 0) + Number(data.appendedFieldCount || 0);
      const failed = state === "failed" || (!state && item.status === "failed") || data.safe === false;
      const verified = submitted && (merged ? state === "completed" : state === "passed");
      const kept = data.preservedExistingCount ?? data.preservedExisting?.length ?? 0;
      const pending = (data.preservedExisting || []).filter(row => !row.same || row.sourceMismatch);
      const distribution = data.changeCounts;
      const issues = [!data.safe && data.missing?.length && "缺字段 " + data.missing.length,
        data.sourceMismatches?.length && "原文不一致 " + data.sourceMismatches.length,
        data.skippedBlankCount && "跳过空译文 " + data.skippedBlankCount,
        data.safe === false && "预检未通过", pending.length && "待校对 " + pending.length + "（如 " +
          pending.slice(0, 3).map(row => short(row.key, 35)).join("、") + "）"
      ].filter(Boolean);
      const changeLabel = !submitted ? "预计变更" : verified ? "已核验变更" : "计划变更，未确认";
      const line = [context, short(data.translationHeader), state ? status(state) : status(item.status),
        data.changedCellCount != null && changeLabel + " " + count,
        distribution && ("补空 " + distribution.filled + "、替换 " + distribution.replaced +
          "、新增 " + distribution.added + "、格式整理 " + distribution.normalized),
        !failed && "保留 " + kept, ...issues, merged && warnings(item)
      ].filter(Boolean).join(" · ");
      const priority = failed ? 4 : issues.length || (submitted && count && !verified) ? 3 : 1;
      packs.push({ line, count, verified, failed, kept, distribution, pending: pending.length, priority });
      add("语言包 " + line, priority);
    }

    // Submitted batches carry one combined language pack per site. Never count nested plans again.
    for (const row of result.languagePackageResults || []) pack(row, row, site(row), true);
    function visit(data, parent = "") {
      for (const stage of data.stages || []) {
        const context = short(stage.label);
        if (stage.error || stage.skipped) add([context, stage.error || stage.reason || "跳过"].join(" · "), 4);
        if (stage.result) visit(stage.result, context);
      }
      for (const item of data.results || []) {
        const context = [parent, short(item.productName, 60), site(item) || short(item.title)].filter(Boolean).join(" / ");
        const skipped = item.skippedSiteCodes?.length ? "未执行站点 " + item.skippedSiteCodes.join("、") : "";
        const issue = [item.error, item.reason, skipped, warnings(item)].filter(Boolean).join("；");
        const components = Object.entries(item.components || {}).filter(([, value]) =>
          ["failed", "warning", "passed-unverified"].includes(value)).map(([key, value]) => key + " " + status(value));
        add([context, status(item.status), issue, ...components].filter(Boolean).join(" · "),
          issue || components.length || /fail|partial|warning|unverified/.test(item.status) ? 4 : 0);
        if (item.languagePackage && !batch) pack(item, item.languagePackage, context);
        if (item.result) visit(item.result, context);
      }
      for (const warning of data.warnings || []) add("警告 " + short(warning.message || warning, 250), 4);
      const sync = data.launchingPlanSync;
      if (sync) add("上线计划 " + status(sync.status) + " · 未找到 " + (sync.missing?.length || 0) +
        " · 重名 " + (sync.ambiguous?.length || 0), 3);
    }
    visit(result);
    const facts = [];
    let breakdown = [];
    if (packs.length) {
      const sum = (key, filter = () => true) => packs.filter(filter).reduce((n, item) => n + item[key], 0);
      if (previewBatch) header.push("预览按产品和站点分别统计，共用字段可能重复，实际写入按站点合并。");
      facts.push([submitted ? "已核验变更" : "预计变更", sum("count", item => !submitted || item.verified)]);
      if (submitted && packs.some(row => !row.verified && row.count)) facts.push(["未确认变更", sum("count", item => !item.verified), true]);
      const counted = packs.filter(row => row.count && (!submitted || row.verified));
      if (counted.length && counted.every(row => row.distribution)) {
        breakdown = Object.entries({ filled: "补空", replaced: "替换", added: "新增", normalized: "格式整理" })
          .map(([key, name]) => [name, counted.reduce((n, pack) => n + pack.distribution[key], 0)]);
      }
      facts.push(["保留译文", sum("kept")], ["待校对", sum("pending"), true]);
      if (packs.some(row => row.failed)) facts.push(["异常项", packs.filter(row => row.failed).length, true]);
      header.push("语言包只统计有明细的变更项，补空、替换、新增、格式整理是变更的分项。待校对属于保留译文。");
    }
    const describe = items => items.map(([key, value]) => key + " " + value).join(" · ");
    header.push("任务：" + describe(metrics));
    if (facts.length) {
      const detail = breakdown.length ? "（" + describe(breakdown).replaceAll(" · ", "、") + "）" : "";
      header.push("语言包：" + [describe([facts[0]]) + detail, describe(facts.slice(1))].join(" · "));
    }
    const byPriority = (a, b) => b.priority - a.priority;
    const { text, omitted } = window.operationBrief.compact(header.filter(Boolean).join("\n"), rows.sort(byPriority).map(row => row.text));
    return {
      label, omitted, metrics, facts, breakdown,
      hint: previewBatch ? "预览按产品和站点逐项统计，共用字段可能重复。执行时按站点合并。" : "",
      details: packs.sort(byPriority).map(row => row.line),
      body: { kind: "product", phase: submitted ? "submitted" : "preview", title: label, text }
    };
  }

  window.productReport = productReport;
})();
