const { TEXT_ONLY_FLAGS, parseAgyStructuredOutput, runAgyPrint } = require("./agy-cli");
const { overviewChanges } = require("./product-content-sync");

const SPEC_AI_SCHEMA = {
  type: "object",
  properties: {
    noChange: { type: "boolean" },
    note: { type: "string" },
    operations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["replace", "delete"] },
          targetText: { type: "string" },
          replacementText: { type: "string" },
          summary: { type: "string" }
        },
        required: ["type", "targetText", "replacementText", "summary"]
      }
    }
  },
  required: ["noChange", "operations", "note"]
};

const SITE_LANGUAGE_HINTS = {
  hq: "English (Global)",
  us: "English (US)",
  uk: "English (UK)",
  eu: "English (Europe)",
  ca: "English (Canada)",
  au: "English (Australia)",
  in: "English (India)",
  my: "English (Malaysia)",
  id: "English (Indonesia)",
  af: "English (Africa)",
  sas: "English (South Asia)",
  de: "German (Deutsch)",
  fr: "French (Français)",
  be: "French (Belgique)",
  it: "Italian (Italiano)",
  es: "Spanish (España)",
  la: "Spanish (Latin America)",
  arg: "Spanish (Argentina)",
  mx: "Spanish (Mexico)",
  br: "Brazilian Portuguese (Português - Brasil)",
  th: "Thai (ภาษาไทย)",
  vn: "Vietnamese (Tiếng Việt)",
  ar: "Arabic (العربية)",
  sa: "Arabic (Saudi Arabia)",
  pl: "Polish (Polski)",
  cz: "Czech (Čeština)",
  nl: "Dutch (Nederlands)",
  tr: "Turkish (Türkçe)",
  ro: "Romanian (Română)",
  hu: "Hungarian (Magyar)",
  gr: "Greek (Ελληνικά)",
  cis: "Russian (Русский)",
  jp: "Japanese (日本語)",
  kr: "Korean (한국어)"
};

function isTruthyFlag(value) {
  return value === true || ["1", "true", "on", "yes"].includes(String(value ?? "").trim().toLowerCase());
}

function applySpecOperations(currentHtml, operations = []) {
  let working = String(currentHtml ?? "");
  const list = Array.isArray(operations) ? operations : [];
  const applied = [];

  for (let idx = 0; idx < list.length; idx += 1) {
    const raw = list[idx] || {};
    const type = String(raw.type || "").trim().toLowerCase();
    const targetText = String(raw.targetText ?? "");
    const replacementText = type === "delete" ? "" : String(raw.replacementText ?? "");
    const summary = String(raw.summary || "").trim();

    if (type !== "replace" && type !== "delete") {
      throw new Error(`第 ${idx + 1} 条操作类型无效：${raw.type}`);
    }
    if (!targetText) {
      throw new Error(`第 ${idx + 1} 条操作缺少目标文本 targetText。`);
    }
    const parts = working.split(targetText);
    const matchCount = parts.length - 1;
    if (matchCount !== 1) {
      throw new Error(
        `第 ${idx + 1} 条操作目标文本在当前 Specification 中匹配了 ${matchCount} 次（要求精确唯一匹配 1 次）：${targetText.slice(0, 80)}`
      );
    }
    working = parts.join(replacementText);
    applied.push({
      index: idx + 1,
      type,
      targetText,
      replacementText,
      summary: summary || (type === "delete" ? `删除片段：${targetText.slice(0, 40)}` : `替换片段：${targetText.slice(0, 40)}`)
    });
  }

  return {
    nextHtml: working,
    changed: working !== String(currentHtml ?? ""),
    appliedOperations: applied,
    specificationChanges: overviewChanges(String(currentHtml ?? ""), working)
  };
}

function buildSpecAiPrompt({ site, productName, instruction, currentSpecHtml }) {
  const siteCode = String(site?.siteCode || "").toLowerCase();
  const langHint = SITE_LANGUAGE_HINTS[siteCode] || site?.name || siteCode || "the existing language in the HTML";
  return [
    "你是 EZVIZ 官网多站点 Specification 局部修订专家。请严格依据用户的修改指令，对下方站点当前的 Specification HTML 生成最小化、精确的局部修改操作列表。",
    "严格规则：",
    "1. 只修改用户明确要求改动的部分，绝不改动其他无关规格行、表格样式、class、尺寸图或 HTML 结构。",
    `2. 目标站点为 ${site?.name || siteCode} (${siteCode})，语言参考：${langHint}。如果当前 HTML 使用的是小语种（如西语、葡语、法语、意语、泰语、越南语、阿语、德语、日语等），请以当前 HTML 实际使用的语言和术语风格自然翻译并适配需要修改的文案；如果某处是英文站，按英文规范大小写和标点适配。`,
    "3. 每条操作必须为 type='replace' 或 type='delete'。targetText 必须是从下方当前 Specification HTML 中逐字原样截取的连续片段，并且在该 HTML 中严格只出现 1 次（唯一匹配）。",
    "4. 删除整行规格时，将整段 <tr ...>...</tr>（含必要相邻换行）作为 targetText 且 type='delete'、replacementText=''。",
    "5. 如果该站点当前 Specification 已经完全满足用户指令、无需任何改动，请返回 noChange: true, operations: []。",
    "6. 仅输出符合 JSON Schema 的结果，不要调用任何工具，不要编造用户未要求的规格参数。",
    "",
    JSON.stringify({
      siteCode,
      siteName: site?.name || siteCode,
      productName,
      instruction,
      currentSpecificationHtml: currentSpecHtml
    })
  ].join("\n");
}

function createSpecAiPatch({
  getCampaignSites,
  readCampaignConfig,
  validateRevisionRequest,
  prepareSiteSession,
  productExistsInCurrentSite,
  readProductSnapshot,
  saveProductContentAndVerify,
  contentSyncFingerprint,
  normalize,
  logLine,
  runAgy = runAgyPrint
}) {
  function parseJsonObject(value, message) {
    if (!value) return {};
    if (typeof value === "object") return value;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      throw new Error(message);
    }
  }

  function parseRequest(body) {
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    const instruction = String(body?.specAiInstruction ?? "").trim();
    if (!instruction) {
      throw new Error("请填写 Specification 局部修订指令（描述需要修改或删除的参数项）。");
    }
    const request = validateRevisionRequest({
      ...(body || {}),
      sourceSiteCode: "",
      updateScope: "specification-only"
    }, sites, { ignoreSourceSite: true });
    return { request, instruction };
  }

  async function planSiteWithAi({ site, productName, instruction, currentSpecHtml }) {
    const prompt = buildSpecAiPrompt({ site, productName, instruction, currentSpecHtml });
    const raw = await runAgy({
      prompt,
      schema: SPEC_AI_SCHEMA,
      flags: TEXT_ONLY_FLAGS,
      timeoutMs: 90_000,
      printTimeout: "75s"
    });
    const parsed = parseAgyStructuredOutput(raw);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.operations)) {
      throw new Error("Gemini 未返回合法的 Specification 局部修改计划。");
    }
    return {
      noChange: Boolean(parsed.noChange) || parsed.operations.length === 0,
      operations: parsed.operations,
      note: String(parsed.note || "").trim()
    };
  }

  async function previewSpecAiPatch(body, logs = []) {
    const { request, instruction } = parseRequest(body);
    const results = [];
    for (const target of request.targets) {
      try {
        const session = await prepareSiteSession(target.site, body, logs);
        const existing = await productExistsInCurrentSite(session.page, request.productName, logs);
        if (!existing.exists) {
          results.push({ status: "skipped", site: target.site, productName: request.productName });
          continue;
        }
        const current = await readProductSnapshot(
          session.page,
          request.productName,
          logs,
          "",
          { requireSpecifications: true }
        );
        const currentSpec = String(current.detail?.specifications || "");
        logLine(logs, `${target.site.name} (${target.site.siteCode}) 正在调用 Gemini 生成局部 Specification 修改方案…`);
        const aiPlan = await planSiteWithAi({
          site: target.site,
          productName: request.productName,
          instruction,
          currentSpecHtml: currentSpec
        });

        if (aiPlan.noChange) {
          results.push({
            status: "no-change",
            site: target.site,
            productName: request.productName,
            goodsId: current.goodsId,
            fingerprint: contentSyncFingerprint(current),
            operations: [],
            note: aiPlan.note || "当前站点 Specification 已符合要求，无需改动。"
          });
          continue;
        }

        const applied = applySpecOperations(currentSpec, aiPlan.operations);
        results.push({
          status: applied.changed ? "ready" : "no-change",
          site: target.site,
          productName: request.productName,
          goodsId: current.goodsId,
          fingerprint: contentSyncFingerprint(current),
          operations: applied.appliedOperations,
          specificationChanged: applied.changed,
          specificationChanges: applied.specificationChanges,
          currentSpecificationLength: currentSpec.length,
          desiredSpecificationLength: applied.nextHtml.length,
          note: aiPlan.note
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({
          status: "failed",
          site: target.site,
          productName: request.productName,
          error: error?.message || String(error)
        });
      }
    }

    return {
      mode: "product-spec-ai-patch-preview",
      productName: request.productName,
      instruction,
      targetCount: results.length,
      readyCount: results.filter((item) => item.status === "ready").length,
      noChangeCount: results.filter((item) => item.status === "no-change").length,
      skippedCount: results.filter((item) => item.status === "skipped").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  async function submitSpecAiPatch(body, logs = []) {
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    const request = validateRevisionRequest({
      ...(body || {}),
      sourceSiteCode: "",
      updateScope: "specification-only"
    }, sites, { ignoreSourceSite: true });
    const expectedTargets = parseJsonObject(body?.expectedTargetFingerprints, "目标产品预览指纹格式不正确，请重新预览。");
    const plannedOpsBySite = parseJsonObject(body?.plannedOperationsBySite, "缺少 AI 局部修订预览计划，请重新预览。");
    const skipReadbackVerification = isTruthyFlag(body?.skipReadbackVerification);
    const results = [];

    for (const target of request.targets) {
      const siteCode = target.site.siteCode;
      try {
        const expectedFingerprint = normalize(expectedTargets[siteCode]);
        const siteOperations = plannedOpsBySite[siteCode];
        if (!expectedFingerprint || !Array.isArray(siteOperations) || !siteOperations.length) {
          results.push({
            status: "skipped",
            site: target.site,
            productName: request.productName,
            error: "该站点没有可执行的 AI 修订预览计划，未保存。"
          });
          continue;
        }
        const session = await prepareSiteSession(target.site, body, logs);
        const existing = await productExistsInCurrentSite(session.page, request.productName, logs);
        if (!existing.exists) {
          results.push({ status: "skipped", site: target.site, productName: request.productName });
          continue;
        }
        const before = await readProductSnapshot(
          session.page,
          request.productName,
          logs,
          "",
          { requireSpecifications: true }
        );
        if (expectedFingerprint !== contentSyncFingerprint(before)) {
          throw new Error("目标产品内容在预览后发生变化，请重新预览。");
        }
        const currentSpec = String(before.detail?.specifications || "");
        const applied = applySpecOperations(currentSpec, siteOperations);
        if (!applied.changed) {
          results.push({ status: "no-change", site: target.site, productName: request.productName, goodsId: before.goodsId });
          continue;
        }

        const saved = await saveProductContentAndVerify({
          page: session.page,
          productName: request.productName,
          logs,
          overview: before.detail.overview,
          specifications: applied.nextHtml,
          productDescription: before.productDescription,
          currentSpecificationFieldName: before.detail.specificationsFieldName,
          nextSpecificationFieldName: before.detail.specificationsFieldName,
          goodsId: before.goodsId,
          requireSpecificationField: true,
          fillAdsProductTitle: false,
          skipReadbackVerification
        });
        results.push({
          status: "completed",
          readbackSkipped: Boolean(saved.readback?.skipped),
          site: target.site,
          productName: request.productName,
          goodsId: saved.after?.goodsId || before.goodsId,
          operationsCount: applied.appliedOperations.length,
          specificationChanges: applied.specificationChanges
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({
          status: error?.saveAccepted ? "saved-unverified" : "failed",
          site: target.site,
          productName: request.productName,
          error: error?.message || String(error)
        });
      }
    }

    return {
      mode: "product-spec-ai-patch-submit",
      productName: request.productName,
      skipReadbackVerification,
      targetCount: results.length,
      completedCount: results.filter((item) => item.status === "completed").length,
      unverifiedCount: results.filter((item) => item.status === "saved-unverified").length,
      noChangeCount: results.filter((item) => item.status === "no-change").length,
      skippedCount: results.filter((item) => item.status === "skipped").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  return {
    previewSpecAiPatch,
    submitSpecAiPatch
  };
}

module.exports = {
  SPEC_AI_SCHEMA,
  applySpecOperations,
  buildSpecAiPrompt,
  createSpecAiPatch
};
