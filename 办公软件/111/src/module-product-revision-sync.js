/** 为产品上架、下架和全球站点修订初始化各自的表单。 */
document.querySelectorAll("[data-product-operation-form]").forEach(function initProductOperationForm(form) {
  const operationSelect = document.getElementById(form.dataset.productOperationForm);
  const template = document.getElementById("productOperationTemplate");
  if (!operationSelect || !template) return;

  const prefix = form.dataset.fieldPrefix || "";
  const fields = template.content.cloneNode(true);
  for (const element of fields.querySelectorAll("[id], label[for]")) {
    if (element.id) element.id = prefix + element.id;
    if (element.htmlFor) element.htmlFor = prefix + element.htmlFor;
  }
  form.append(fields);

  const byId = (id) => document.getElementById(prefix + id);
  const serviceBase = window.location.origin;
  const operationCard = operationSelect.closest(".card");
  const commonPartPanel = document.getElementById(form.dataset.commonPanel || "");
  const datasheetPanel = document.getElementById(form.dataset.datasheetPanel || "");
  const revisionScopes = operationCard?.querySelector("#globalRevisionScopes");
  const scopeInputs = [...(revisionScopes?.querySelectorAll("input[type=checkbox]") || [])];
  const productNameInput = byId("revisionSyncProductName");
  const excelInput = byId("revisionSyncExcel");
  const languageDatasheetInput = byId("revisionSyncLanguageDatasheet");
  const contentSyncAlbumImageInput = byId("revisionContentSyncAlbumImage");
  const contentSyncAlbumImageLabel = byId("revisionContentSyncAlbumImageLabel");
  const specAiInstructionInput = byId("revisionSpecAiInstruction");
  const specAiInstructionLabel = byId("revisionSpecAiInstructionLabel");
  const specAiHelp = byId("revisionSpecAiHelp");
  const umpDatasheetInput = byId("revisionUmpDatasheetFile");
  const umpDatasheetLabel = byId("revisionUmpDatasheetFileLabel");
  const umpCoverInput = byId("revisionUmpCoverFile");
  const umpCoverLabel = byId("revisionUmpCoverFileLabel");
  const umpHelp = byId("revisionUmpHelp");
  const targetsElement = byId("revisionSyncTargets");
  const autoSelectLiveButton = byId("revisionSyncAutoSelectLive");
  const selectMatchedButton = byId("revisionSyncSelectMatched");
  const clearTargetsButton = byId("revisionSyncClearTargets");
  const selectedCountElement = byId("revisionSyncSelectedCount");
  const previewButton = byId("revisionSyncPreview");
  const executeButton = byId("revisionSyncExecute");
  const submitButton = byId("revisionSyncSubmit");
  const statusElement = byId("revisionSyncStatus");
  const visualReportElement = byId("revisionSyncVisualReport");
  const outputElement = byId("revisionSyncOutput");
  const briefHost = byId("revisionSyncBrief");
  const showBrief = window.operationBrief?.controller();
  function summarizeResult(result, submitted) {
    // Optional reporting must never change the result or block confirmation.
    try {
      const name = operationSelect.selectedOptions?.[0]?.textContent || "产品资料操作";
      showBrief?.(briefHost, window.productReport(result, submitted, name));
    } catch {
      if (briefHost) briefHost.textContent = "暂时无法整理摘要，请查看下方原始结果。";
    }
  }
  const reviewDownloadButton = byId("revisionSyncReviewDownload");
  const folderInput = byId("revisionSyncFolder");
  const europeDriveCheckbox = byId("revisionSyncEuropeDrive");
  const forceTranslationOverwriteInput = byId("revisionForceTranslationOverwrite");
  const forceTranslationOverwriteLabel = byId("revisionForceTranslationOverwriteLabel");
  const bindProductSupportInput = byId("revisionBindProductSupport");
  const bindProductSupportLabel = byId("revisionBindProductSupportLabel");
  const syncLaunchingPlanInput = byId("revisionSyncLaunchingPlan");
  const syncLaunchingPlanLabel = byId("revisionSyncLaunchingPlanLabel");
  const redOnlyLanguageInput = byId("revisionRedOnlyLanguage");
  const redOnlyLanguageLabel = byId("revisionRedOnlyLanguageLabel");
  const redOnlySpecInput = byId("revisionRedOnlySpec");
  const redOnlySpecLabel = byId("revisionRedOnlySpecLabel");
  const skipReadbackInput = byId("revisionSkipReadback");
  const skipReadbackLabel = byId("revisionSkipReadbackLabel");
  const folderLabel = byId("revisionSyncFolderLabel");
  const folderGroup = byId("revisionSyncFolderGroup");
  const productNameLabel = byId("revisionSyncProductNameLabel");
  const excelLabel = byId("revisionSyncExcelLabel");
  const languageDatasheetLabel = byId("revisionSyncLanguageDatasheetLabel");
  const delistLabel = byId("revisionSyncDelistLabel");
  const delistProductsInput = byId("revisionSyncDelistProducts");
  const languageHelp = byId("revisionSyncLanguageHelp");
  const targetsHeading = byId("revisionSyncTargetsHeading");
  const targetsHelp = byId("revisionSyncTargetsHelp");
  const syncDescription = byId("revisionSyncDescription");
  const mainCard = byId("revisionSyncMainCard");
  const targetsCard = byId("revisionSyncTargetsCard");
  if (!operationCard || !productNameInput || !excelInput || !languageDatasheetInput
    || !contentSyncAlbumImageInput || !contentSyncAlbumImageLabel
    || !targetsElement
    || !selectMatchedButton || !clearTargetsButton || !selectedCountElement || !previewButton
    || !submitButton || !statusElement || !outputElement || !folderInput || !europeDriveCheckbox || !folderGroup
    || !forceTranslationOverwriteInput || !forceTranslationOverwriteLabel
    || !bindProductSupportInput || !bindProductSupportLabel
    || !folderLabel || !productNameLabel || !excelLabel || !languageDatasheetLabel
    || !delistLabel || !delistProductsInput || !languageHelp
    || !targetsHeading || !targetsHelp || !syncDescription
    || !mainCard || !targetsCard) return;

  const languageNeedles = {
    hq: ["english"], us: ["english"], uk: ["english"], eu: ["english"],
    ca: ["english"], au: ["english"], in: ["english"], my: ["english"],
    af: ["english"], sas: ["english"], cis: ["russian", "русский"],
    de: ["german", "deutsch"], fr: ["france", "french", "français"],
    be: ["france", "french", "français"], it: ["italian", "italiano"],
    es: ["spanish-", "español"], pl: ["polish", "polski"],
    cz: ["czech", "český"], nl: ["dutch", "nederlands"],
    tr: ["turkish", "türkçe"], ro: ["romanian", "român"],
    hu: ["hungarian", "magyar"], gr: ["greek", "ελληνικά"],
    th: ["thai", "ภาษาไทย"], vn: ["vietnamese", "tiếng việt"],
    jp: ["japanese", "日本語"], kr: ["korean", "한국어"],
    id: ["english"],
    br: ["brazilian portuguese", "português - brazil"],
    la: ["spanish(latin)", "latinoamérica"],
    arg: ["spanish(latin)", "latinoamérica"],
    ar: ["arabic", "العربية"], sa: ["arabic", "العربية"],
    cn: ["繁体中文", "chinese"]
  };

  let sites = [];
  let specificationHeaders = [];
  let languagePackageHeaders = [];
  let validatedPreview = null;
  let validatedSignature = "";
  let batchProducts = [];
  let singleCombinedWorkbook = null;
  let autoFilledProductName = "";
  let reviewRows = [];
  const maxTargets = 50;

  const currentMode = () => operationSelect.value;
  const isBatchPublishing = () => currentMode() === "publish-batch";
  const isSinglePublishing = () => currentMode() === "publish-single";
  const isPublishing = () => isBatchPublishing() || isSinglePublishing();
  const isDelisting = () => currentMode() === "delist";
  const isCommonRevision = () => currentMode() === "common";
  const isRevision = () => currentMode() === "revision";
  const revisionOperations = () => isRevision()
    ? scopeInputs.filter((input) => input.checked).map((input) => input.value)
    : [];
  const includesDetails = () => revisionOperations().includes("content-sync");
  const includesSpecAiPatch = () => revisionOperations().includes("spec-ai-patch");
  const includesUmpDatasheet = () => revisionOperations().includes("ump-datasheet");
  const hasUmpFiles = () => Boolean(umpDatasheetInput?.files?.length || umpCoverInput?.files?.length);
  const mallRevisionOperations = () => revisionOperations().filter((op) => op !== "ump-datasheet");
  const needsMallTargets = () => !isRevision() || mallRevisionOperations().length > 0;
  const needsSpecification = () => isPublishing() || revisionOperations().includes("specification-only");
  const needsLanguagePackage = () => isPublishing() || revisionOperations().includes("language-only");
  const isContentSync = () => includesDetails() && mallRevisionOperations().length === 1 && !hasUmpFiles();

  function setStatus(message, type) {
    statusElement.textContent = message;
    statusElement.classList.remove("ok", "warn");
    if (type) statusElement.classList.add(type);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));
  }

  function updateSyncActions() {
    if (!executeButton) return;
    const direct = isContentSync() && !contentSyncAlbumImageInput.files.length;
    executeButton.hidden = !direct || Boolean(validatedPreview);
    submitButton.hidden = direct && !validatedPreview;
    if (isRevision() && !needsMallTargets()) {
      targetsHelp.textContent = hasUmpFiles()
        ? "仅执行 UMP Datasheet 替换时直接按产品名操作海外支持下载中心，无需勾选国家站点。请先预览确认。"
        : "未上传 UMP Datasheet 或图标文件；按默认规则此步骤将自动跳过，不修改下载中心。";
    } else if (isContentSync()) {
      targetsHelp.textContent = !contentSyncAlbumImageInput.files.length
        ? (includesUmpDatasheet()
            ? "未上传 UMP 文件时将自动跳过 UMP 替换，可直接用国际站 Overview 覆盖所选站点；也可先预览差异再确认。"
            : "直接同步会用国际站同名产品的 Overview 覆盖所选站点，跳过相同或缺失的产品。也可先预览差异再确认。")
        : "已选择高清图。请先预览 Overview 和相册变更，再确认同步。";
    }
  }

  function clearVisualReport() {
    if (!visualReportElement) return;
    visualReportElement.innerHTML = "";
    visualReportElement.hidden = true;
  }

  function invalidatePreview(keepOverwriteChoice = false, keepReview = false) {
    if (validatedPreview) showBrief?.(briefHost, null);
    validatedPreview = null;
    updateSyncActions();
    validatedSignature = "";
    submitButton.disabled = true;
    if (keepReview !== true) {
      reviewRows = [];
      if (reviewDownloadButton) reviewDownloadButton.hidden = true;
    }
    if (keepOverwriteChoice !== true) {
      forceTranslationOverwriteInput.checked = false;
    }
  }

  function collectPublishingReviewRows(result) {
    const rows = [];
    const add = (site, productName, languagePackage) => {
      (languagePackage?.preservedExisting || []).forEach((entry) => rows.push({
        site: `${site?.name || site?.siteCode || ""} (${site?.siteCode || ""})`,
        productName,
        language: languagePackage.translationHeader || "",
        key: entry.key,
        location: entry.location,
        datasheetRow: entry.datasheetRow,
        source: entry.source,
        datasheetSource: entry.datasheetSource,
        current: entry.current,
        translation: entry.translation,
        status: entry.same && !entry.sourceMismatch ? "一致，保留" : "待人工校对，保留后台译文"
      }));
    };
    if (result.mode === "product-publishing-batch-preview") {
      (result.results || []).forEach((product) =>
        (product.result?.results || []).forEach((site) =>
          add(site.site, product.productName, site.languagePackage)));
    } else if (result.mode === "product-publishing-batch-submit") {
      (result.languagePackageResults || []).forEach((site) =>
        (site.preservedExisting || []).forEach((entry) =>
          add(site.site, entry.productName, {
            translationHeader: entry.language || "",
            preservedExisting: [entry]
          })));
    } else if (result.mode?.startsWith("product-publishing-")) {
      (result.results || []).forEach((site) => add(site.site, result.productName, site.languagePackage));
    }
    return rows;
  }

  function appendPublishingReviewList(result) {
    reviewRows = collectPublishingReviewRows(result);
    if (reviewDownloadButton) reviewDownloadButton.hidden = !reviewRows.length;
    if (!reviewRows.length) return;
    const pending = reviewRows.filter((row) => row.status.startsWith("待人工校对"));
    const lines = ["", `已有译文人工校对清单：待校对 ${pending.length} 条，内容一致 ${reviewRows.length - pending.length} 条。`,
      "清单内的已有译文已保留，可下载完整 CSV（包含一致项）。"];
    pending.forEach((row) => lines.push(
      `- ${row.site} | ${row.productName} | ${row.language} | ${row.key} | ${row.location} | Datasheet 第 ${row.datasheetRow} 行`,
      `  后台英文：${JSON.stringify(row.source)}；Datasheet 英文：${JSON.stringify(row.datasheetSource)}`,
      `  后台译文：${JSON.stringify(row.current)}`,
      `  候选译文：${JSON.stringify(row.translation)}`
    ));
    outputElement.value += `\n${lines.join("\n")}`;
  }

  reviewDownloadButton?.addEventListener("click", () => {
    const headers = ["站点", "产品", "语言列", "字段 Key", "后台单元格", "Datasheet 行", "后台英文", "Datasheet 英文", "后台现有译文", "Datasheet 候选译文", "状态"];
    const csvCell = (value) => {
      const raw = String(value == null ? "" : value);
      const safe = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const lines = [headers, ...reviewRows.map((row) => [
      row.site, row.productName, row.language, row.key, row.location, row.datasheetRow,
      row.source, row.datasheetSource, row.current, row.translation, row.status
    ])];
    const blob = new Blob(["\ufeff", lines.map((row) => row.map(csvCell).join(",")).join("\r\n")],
      { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `产品上架_已有译文人工校对_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  function targetRows() {
    return [...targetsElement.querySelectorAll("tbody tr")];
  }

  function updateSelectedCount() {
    const rows = targetRows();
    const selected = rows.filter((row) =>
      row.querySelector(".revision-target-check")?.checked).length;
    selectedCountElement.textContent = `已选择 ${selected} 个站点（最多 ${maxTargets} 个）`;
    const checkAll = targetsElement.querySelector(".revision-target-check-all");
    if (checkAll) {
      checkAll.checked = Boolean(rows.length && selected === rows.length);
      checkAll.indeterminate = selected > 0 && selected < rows.length;
    }
  }

  function selectAllExecutableTargets() {
    let selected = 0;
    let executable = 0;
    targetRows().forEach((row) => {
      const language = row.querySelector(".revision-target-language");
      const packageLanguage = row.querySelector(".revision-target-package-language");
      const checkbox = row.querySelector(".revision-target-check");
      const canRun = (!needsSpecification() || Boolean(language?.value))
        && (!needsLanguagePackage() || Boolean(packageLanguage?.value));
      if (canRun) executable += 1;
      checkbox.checked = canRun && selected < maxTargets;
      if (checkbox.checked) selected += 1;
    });
    invalidatePreview();
    updateSelectedCount();
    setStatus(
      executable > maxTargets
        ? `已选择前 ${maxTargets} 个可执行站点；还有 ${executable - maxTargets} 个请分批执行。`
        : `已一键选择 ${selected} 个可执行站点，将在一次操作中批量处理。`,
      executable ? "ok" : "warn"
    );
  }

  function autoLanguageHeader(siteCode, headers) {
    // Spanish and Latin-American Spanish both contain "español"; prefer their
    // distinct language IDs before falling back to the text-based match.
    const preferred = window.productPublishingInputRules
      .preferredPublishingLanguageHeader(siteCode, headers);
    if (preferred) return preferred;
    const needles = languageNeedles[siteCode] || [siteCode];
    const matches = headers.filter((header) => {
      const value = header.toLowerCase();
      return needles.some((needle) => value.includes(String(needle).toLowerCase()));
    });
    return matches.length === 1 ? matches[0] : "";
  }

  function renderTargets() {
    invalidatePreview();
    if (isCommonRevision()) return;
    const withSpecification = needsSpecification();
    const withLanguagePackage = needsLanguagePackage();
    const previous = new Map(isRevision() ? targetRows().map((row) => [row.dataset.siteCode, {
      checked: row.querySelector(".revision-target-check")?.checked,
      specification: row.querySelector(".revision-target-language")?.value,
      languagePackage: row.querySelector(".revision-target-package-language")?.value
    }]) : []);
    const targetSites = sites.filter((site) =>
      site.enabled !== false
      && (!includesDetails() || site.siteCode !== "hq")
      && (!isBatchPublishing()
        || Boolean(autoLanguageHeader(site.siteCode, specificationHeaders))));
    if (isSinglePublishing() && (!specificationHeaders.length || !languagePackageHeaders.length)) {
      targetsElement.textContent = "上传 Specification + Datasheet，或直接上传 1 份含 Spec 和 Datasheet 的欧洲 Website 合并文档后显示站点与语言列。";
      updateSelectedCount();
      return;
    }
    const specificationOptions = ['<option value="">请选择语言列</option>']
      .concat(specificationHeaders.map((header) =>
        `<option value="${escapeHtml(header)}">${escapeHtml(header)}</option>`))
      .join("");
    const languagePackageOptions = ['<option value="">请选择译文列</option>']
      .concat(languagePackageHeaders.map((header) =>
        `<option value="${escapeHtml(header)}">${escapeHtml(header)}</option>`))
      .join("");
    targetsElement.innerHTML = [
      "<table>",
      '<thead><tr><th><input class="revision-target-check-all" type="checkbox" '
        + `aria-label="全选可执行目标站点"> ${isDelisting() ? "下架" : "同步"}</th><th>目标站点</th>`
        + (withSpecification ? "<th>Specification 语言列</th>" : "")
        + (withLanguagePackage ? "<th>本站使用的 Datasheet 译文列</th>" : "")
        + "</tr></thead>",
      "<tbody>",
      ...targetSites.map((site) => [
        `<tr data-site-code="${escapeHtml(site.siteCode)}">`,
        '<td><input class="revision-target-check" type="checkbox"></td>',
        `<td>${escapeHtml(site.name)} (${escapeHtml(site.siteCode)})</td>`,
        withSpecification ? `<td><select class="revision-target-language">${specificationOptions}</select></td>` : "",
        withLanguagePackage ? `<td><select class="revision-target-package-language">${languagePackageOptions}</select></td>` : "",
        "</tr>"
      ].join("")),
      "</tbody></table>"
    ].join("");
    targetRows().forEach((row) => {
      const siteCode = row.dataset.siteCode;
      const old = previous.get(siteCode);
      row.querySelector(".revision-target-check").checked = Boolean(old?.checked);
      const specification = row.querySelector(".revision-target-language");
      const languagePackage = row.querySelector(".revision-target-package-language");
      if (specification) specification.value = specificationHeaders.includes(old?.specification)
        ? old.specification : autoLanguageHeader(siteCode, specificationHeaders);
      if (languagePackage) languagePackage.value = languagePackageHeaders.includes(old?.languagePackage)
        ? old.languagePackage : autoLanguageHeader(siteCode, languagePackageHeaders);
    });
    bindTargetEvents();
  }

  function bindTargetEvents() {
    targetsElement.querySelectorAll("select").forEach((element) =>
      element.addEventListener("change", () => {
        invalidatePreview();
        updateSelectedCount();
      }));
    targetsElement.querySelectorAll(".revision-target-check").forEach((checkbox) =>
      checkbox.addEventListener("change", () => {
        const selected = targetRows().filter((row) =>
          row.querySelector(".revision-target-check")?.checked).length;
        if (selected > maxTargets) {
          checkbox.checked = false;
          setStatus(`一次最多选择 ${maxTargets} 个目标站点，请分批执行。`, "warn");
        }
        invalidatePreview();
        updateSelectedCount();
      }));
    const checkAll = targetsElement.querySelector(".revision-target-check-all");
    checkAll?.addEventListener("change", () => {
      if (checkAll.checked) {
        selectAllExecutableTargets();
      } else {
        targetRows().forEach((row) => {
          row.querySelector(".revision-target-check").checked = false;
        });
        invalidatePreview();
        updateSelectedCount();
        setStatus("已清空目标站点。");
      }
    });
    updateSelectedCount();
  }

  async function parseExcel(file) {
    specificationHeaders = file ? await workbookHeaders(file, "specification", isSinglePublishing()) : [];
    if (!specificationHeaders.length) {
      if (file) throw new Error("没有识别到语言列；每种语言应占相邻两列。");
    }
    renderTargets();
  }

  async function parseLanguageDatasheet(file) {
    languagePackageHeaders = file ? await workbookHeaders(file, "datasheet") : [];
    if (!languagePackageHeaders.length) {
      if (file) throw new Error("语言包 Datasheet 中没有识别到译文列。");
    }
    renderTargets();
  }

  async function workbookHeaders(file, kind, onlyReady = false) {
    if (!window.XLSX) throw new Error("Excel 解析库尚未加载，请刷新页面后重试。");
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheetName = window.productPublishingInputRules.publishingSheetName(
      workbook.SheetNames,
      kind
    );
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.["!ref"]) throw new Error(`${file.webkitRelativePath || file.name} 的工作表为空。`);
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    if (kind === "datasheet" && range.e.c < range.s.c + (isPublishing() ? 1 : 2)) {
      throw new Error(isPublishing()
        ? "英文站点上架的 Datasheet 至少需要字段名和英文原文两列。"
        : "语言包 Datasheet 至少需要字段名、原文和一种译文三列。");
    }
    const headers = [];
    const statuses = [];
    const specification = kind === "specification";
    for (let column = range.s.c + (specification ? 0 : 2);
      column <= range.e.c; column += specification ? 2 : 1) {
      const cells = [column, ...(specification ? [column + 1] : [])]
        .map((c) => sheet[XLSX.utils.encode_cell({ r: range.s.r, c })]);
      const cell = cells.find((item) => item?.w != null || item?.v != null);
      const header = String(cell?.w ?? cell?.v ?? "").trim();
      if (header) {
        headers.push(header);
        const statusCells = [column, ...(specification ? [column + 1] : [])]
          .map((c) => sheet[XLSX.utils.encode_cell({ r: range.s.r + 1, c })]);
        const status = statusCells.find((item) => item?.w != null || item?.v != null);
        statuses.push(String(status?.w ?? status?.v ?? "").trim());
      }
    }
    const availableHeaders = kind === "datasheet"
      ? window.productPublishingInputRules.publishingDatasheetHeaders(
          headers,
          isPublishing()
        )
      : headers;
    return onlyReady
      ? window.productPublishingInputRules.readyPublishingHeaders(headers, statuses)
      : availableHeaders;
  }

  function batchFileKind(file) {
    return window.productPublishingInputRules.publishingWorkbookInfo(file.name).kind;
  }

  function batchProductName(file) {
    return window.productPublishingInputRules.publishingWorkbookInfo(file.name).productName;
  }

  function productNameMatchKey(value) {
    return window.productPublishingInputRules.publishingProductMatchKey(value);
  }

  async function splitEuropeDriveWorkbook(file, productName) {
    if (!window.ExcelJS) throw new Error("Excel 拆分库尚未加载，请刷新页面后重试。");
    const workbook = new window.ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const sheets = [
      ["datasheet", /datasheet/i, "Datasheet"],
      ["specification", /^(spec|specification)/i, "Specifications"]
    ];
    const split = {};
    for (const [kind, pattern, suffix] of sheets) {
      const sourceSheet = workbook.worksheets.find((sheet) => pattern.test(String(sheet.name || "").trim()));
      if (!sourceSheet) throw new Error(`${file.name} 没有检测到 ${suffix} 工作表。`);
      const output = new window.ExcelJS.Workbook();
      await output.xlsx.load(await file.arrayBuffer());
      output.worksheets
        .filter((sheet) => sheet.name !== sourceSheet.name)
        .forEach((sheet) => output.removeWorksheet(sheet.id));
      split[kind] = new File(
        [await output.xlsx.writeBuffer()],
        `${productName} ${suffix}.xlsx`,
        { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
      );
    }
    return split;
  }

  async function isCombinedPublishingWorkbook(file, allowLegacyXls = false) {
    const pattern = allowLegacyXls ? /\.xlsx?$/i : /\.xlsx$/i;
    if (!file || !pattern.test(file.name)) return false;
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", bookSheets: true });
    return window.productPublishingInputRules.hasCombinedPublishingSheets(workbook.SheetNames);
  }

  function resolvedSingleFiles() {
    const combined = isSinglePublishing() ? singleCombinedWorkbook : null;
    return {
      file: excelInput.files?.[0] || combined,
      languageDatasheet: languageDatasheetInput.files?.[0] || combined
    };
  }

  async function applySingleCombinedWorkbook(file) {
    const nextSpecHeaders = await workbookHeaders(file, "specification", true);
    if (!nextSpecHeaders.length) {
      throw new Error("合并文档的 Specification 工作表中没有识别到语言列；每种语言应占相邻两列。");
    }
    const nextLanguageHeaders = await workbookHeaders(file, "datasheet");
    if (!nextLanguageHeaders.length) {
      throw new Error("合并文档的 Datasheet 工作表中没有识别到译文列。");
    }
    singleCombinedWorkbook = file;
    specificationHeaders = nextSpecHeaders;
    languagePackageHeaders = nextLanguageHeaders;
    const detectedName = await combinedPublishingProductName(file);
    const currentName = productNameInput.value.trim();
    if (detectedName && (!currentName || currentName === autoFilledProductName)) {
      productNameInput.value = detectedName;
      autoFilledProductName = detectedName;
    }
    renderTargets();
    setStatus(
      `已识别欧洲双工作表合并文档「${file.name}」${detectedName ? `（产品：${detectedName}）` : ""}：`
      + `Specification 语言列 ${specificationHeaders.length} 个，Datasheet 译文列 ${languagePackageHeaders.length} 个；无需再上传第二份文件。`,
      "ok"
    );
  }

  async function combinedPublishingProductName(file) {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheetName = window.productPublishingInputRules.publishingSheetName(
      workbook.SheetNames, "datasheet"
    );
    const sheet = workbook.Sheets[sheetName];
    const range = sheet?.["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]) : null;
    let firstKey = "";
    if (range) {
      for (let row = range.s.r + 2; row <= range.e.r; row += 1) {
        const cell = sheet[XLSX.utils.encode_cell({ r: row, c: range.s.c })];
        const candidate = String(cell?.w ?? cell?.v ?? "").trim();
        if (window.productPublishingInputRules.productNameFromDatasheetKey(candidate)) {
          firstKey = candidate;
          break;
        }
      }
    }
    return window.productPublishingInputRules.resolveCombinedPublishingProductName(
      file.name, firstKey
    );
  }

  async function parseBatchFolder() {
    if (!window.XLSX) throw new Error("Excel 解析库尚未加载，请刷新页面后重试。");
    const groups = new Map();
    const files = [...folderInput.files];
    for (const file of files) {
      if (window.productPublishingInputRules.isOfficeTemporaryWorkbook(file.name)) continue;
      if (!/\.xlsx?$/i.test(file.name)) continue;
      if (await isCombinedPublishingWorkbook(file)) {
        const productName = await combinedPublishingProductName(file);
        if (!productName) throw new Error(`无法从文件名识别产品名称：${file.name}`);
        const key = productNameMatchKey(productName);
        if (groups.has(key)) throw new Error(`${productName} 存在多份欧洲云盘翻译表。`);
        groups.set(key, { productName, files: await splitEuropeDriveWorkbook(file, productName) });
        continue;
      }
      const kind = batchFileKind(file);
      if (!kind) continue;
      const productName = batchProductName(file);
      if (!productName) continue;
      const key = productNameMatchKey(productName);
      const group = groups.get(key) || { productName, files: {} };
      if (group.files[kind]) throw new Error(`${productName} 存在多份 ${kind} 文件。`);
      group.files[kind] = file;
      if (kind === "datasheet") group.productName = productName;
      groups.set(key, group);
    }
    batchProducts = [...groups.values()].sort((a, b) => a.productName.localeCompare(b.productName));
    if (!batchProducts.length) throw new Error("文件夹中没有识别到产品 Excel。");
    if (batchProducts.length > 20) throw new Error("一次最多上架 20 个产品，请分批执行。");
    batchProducts.forEach((product) => {
      if (!product.files.specification || !product.files.datasheet) {
        throw new Error(`${product.productName} 必须同时包含 Datasheet 和 Specifications Excel。`);
      }
    });
    const specHeaderSets = [];
    const datasheetHeaderSets = [];
    for (const product of batchProducts) {
      specHeaderSets.push(await workbookHeaders(product.files.specification, "specification", true));
      datasheetHeaderSets.push(await workbookHeaders(product.files.datasheet, "datasheet"));
    }
    specificationHeaders = specHeaderSets[0].filter((header) =>
      specHeaderSets.every((headers) => headers.includes(header)));
    languagePackageHeaders = datasheetHeaderSets[0].filter((header) =>
      datasheetHeaderSets.every((headers) => headers.includes(header)));
    if (!specificationHeaders.length || !languagePackageHeaders.length) {
      throw new Error("多个产品的 Excel 没有共同语言列，请统一语言列后重试。");
    }
    renderTargets();
    selectAllExecutableTargets();
  }

  function selectedTargets() {
    return [...targetsElement.querySelectorAll("tbody tr")]
      .filter((row) => row.querySelector(".revision-target-check")?.checked)
      .map((row) => {
        const siteCode = row.dataset.siteCode;
        const localeHeader = row.querySelector(".revision-target-language")?.value || "";
        const languagePackageHeader = row.querySelector(
          ".revision-target-package-language"
        )?.value || "";
        if (needsSpecification() && !localeHeader) {
          throw new Error(`${siteCode} 尚未选择 Excel 语言列。`);
        }
        if (needsLanguagePackage() && !languagePackageHeader) {
          throw new Error(`${siteCode} 尚未选择语言包 Datasheet 译文列。`);
        }
        return { siteCode, localeHeader, languagePackageHeader };
      });
  }

  function inputSignature(targets) {
    const { file, languageDatasheet } = resolvedSingleFiles();
    const contentSyncAlbumImage = contentSyncAlbumImageInput.files?.[0];
    const umpDatasheet = umpDatasheetInput?.files?.[0];
    const umpCover = umpCoverInput?.files?.[0];
    return JSON.stringify({
      operation: operationSelect.value,
      revisionOperations: revisionOperations(),
      productName: productNameInput.value.trim(),
      delistProducts: delistProductsInput.value.trim(),
      specAiInstruction: includesSpecAiPatch() ? String(specAiInstructionInput?.value || "").trim() : "",
      file: file ? [file.name, file.size, file.lastModified] : null,
      languageDatasheet: languageDatasheet
        ? [languageDatasheet.name, languageDatasheet.size, languageDatasheet.lastModified]
        : null,
      contentSyncAlbumImage: contentSyncAlbumImage
        ? [contentSyncAlbumImage.name, contentSyncAlbumImage.size, contentSyncAlbumImage.lastModified]
        : null,
      umpDatasheet: umpDatasheet ? [umpDatasheet.name, umpDatasheet.size, umpDatasheet.lastModified] : null,
      umpCover: umpCover ? [umpCover.name, umpCover.size, umpCover.lastModified] : null,
      combinedWorkbookDetection: true,
      forceTranslationOverwrite: forceTranslationOverwriteInput.checked,
      bindProductSupport: bindProductSupportInput.checked,
      syncLaunchingPlan: syncLaunchingPlanInput ? syncLaunchingPlanInput.checked : true,
      redOnlyLanguage: Boolean(redOnlyLanguageInput?.checked),
      redOnlySpec: Boolean(redOnlySpecInput?.checked),
      skipReadbackVerification: Boolean(skipReadbackInput?.checked),
      folder: batchProducts.map((product) => [
        product.productName,
        product.files.specification.name,
        product.files.specification.size,
        product.files.specification.lastModified,
        product.files.datasheet.name,
        product.files.datasheet.size,
        product.files.datasheet.lastModified
      ]),
      targets
    });
  }

  function buildForm(extra) {
    const scopes = revisionOperations();
    if (isRevision() && !scopes.length) throw new Error("请至少勾选一个修订项目。");
    const { file, languageDatasheet } = resolvedSingleFiles();
    if (!isBatchPublishing() && needsSpecification() && !file) {
      throw new Error("请上传 Specification 翻译 Excel。");
    }
    if (!isBatchPublishing() && needsLanguagePackage() && !languageDatasheet) {
      throw new Error("请上传语言包 Datasheet。");
    }
    if (isRevision() && includesSpecAiPatch() && !String(specAiInstructionInput?.value || "").trim()) {
      throw new Error("请填写 Specification 局部修订指令。");
    }
    const mallTargetsNeeded = needsMallTargets();
    const targets = mallTargetsNeeded ? selectedTargets() : [];
    if (mallTargetsNeeded && !targets.length) throw new Error("请至少勾选一个目标站点。");
    const form = new FormData();
    form.append("targetsJson", JSON.stringify(targets));
    if (isRevision()) form.append("revisionOperations", JSON.stringify(scopes));
    if (isPublishing() && syncLaunchingPlanInput) form.append("syncLaunchingPlan", syncLaunchingPlanInput.checked ? "1" : "0");
    if (isRevision() && needsLanguagePackage() && redOnlyLanguageInput?.checked) form.append("redOnlyLanguage", "1");
    if (isRevision() && needsSpecification() && redOnlySpecInput?.checked) form.append("redOnlySpec", "1");
    if ((isPublishing() || isRevision()) && skipReadbackInput?.checked) {
      form.append("skipReadbackVerification", "1");
    }
    if (isBatchPublishing()) {
      if (!batchProducts.length) throw new Error("请选择并解析待上架产品文件夹。");
      form.append("forceTranslationOverwrite", forceTranslationOverwriteInput.checked ? "1" : "0");
      form.append("bindProductSupport", bindProductSupportInput.checked ? "1" : "0");
      const manifest = [];
      let index = 0;
      batchProducts.forEach((product) => {
        [product.files.specification, product.files.datasheet].forEach((file) => {
          const uploadName = `${String(index).padStart(4, "0")}__${file.name}`;
          form.append("productFiles", file, uploadName);
          manifest.push({ uploadName, relativePath: file.webkitRelativePath || file.name });
          index += 1;
        });
      });
      form.append("batchManifest", JSON.stringify(manifest));
    } else if (isDelisting()) {
      const productNames = delistProductsInput.value.trim();
      if (!productNames) throw new Error("请填写需要下架的产品名称。");
      form.append("productNames", productNames);
    } else {
      const productName = productNameInput.value.trim();
      if (!productName) throw new Error("请填写产品名称。");
      form.append("productName", productName);
      const albumImage = contentSyncAlbumImageInput.files?.[0];
      if (includesDetails() && albumImage) form.append("productAlbumImage", albumImage);
      if (includesSpecAiPatch()) form.append("specAiInstruction", String(specAiInstructionInput?.value || "").trim());
      if (includesUmpDatasheet()) {
        const umpDatasheet = umpDatasheetInput?.files?.[0];
        const umpCover = umpCoverInput?.files?.[0];
        if (umpDatasheet) form.append("umpDatasheetFile", umpDatasheet);
        if (umpCover) form.append("umpCoverFile", umpCover);
      }
      if (needsSpecification()) form.append("specExcel", file);
      if (needsLanguagePackage()) form.append("languageDatasheet", languageDatasheet);
      if (isSinglePublishing()) {
        form.append("forceTranslationOverwrite", forceTranslationOverwriteInput.checked ? "1" : "0");
        form.append("bindProductSupport", bindProductSupportInput.checked ? "1" : "0");
      }
    }
    Object.entries(extra || {}).forEach(([key, value]) => form.append(key, value));
    return { form, targets, signature: inputSignature(targets) };
  }

  async function postForm(path, form) {
    const response = await fetch(serviceBase + path, { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      const error = new Error(data.error || `请求失败（HTTP ${response.status}）`);
      error.logs = data.logs || [];
      throw error;
    }
    return data;
  }

  function productEndpoint(action) {
    if (isBatchPublishing()) return `/api/product-publishing/batch-${action}`;
    if (isSinglePublishing()) return `/api/product-publishing/${action}`;
    if (isDelisting()) return `/api/product-delisting/${action}`;
    if (action === "execute") return "/api/product-content-sync/execute";
    return `/api/product-revision/selected-${action}`;
  }

  function specAiPatchLines(result, submitting) {
    const lines = [
      submitting ? "AI 局部改 Specification 执行结果" : "AI 局部改 Specification 预览（尚未保存）",
      `产品：${result.productName}`,
      submitting
        ? `目标 ${result.targetCount}：成功 ${result.completedCount}，待核验 ${result.unverifiedCount || 0}，无变化 ${result.noChangeCount}，跳过 ${result.skippedCount}，失败 ${result.failedCount}`
        : `目标 ${result.targetCount}：待执行 ${result.readyCount}，无变化 ${result.noChangeCount}，跳过 ${result.skippedCount}，失败 ${result.failedCount}`,
      ""
    ];
    (result.results || []).forEach((item) => {
      const label = item.status === "ready" ? "待执行"
        : item.status === "completed" ? (item.readbackSkipped || result.skipReadbackVerification ? "成功（已跳过回读核验）" : "成功并回读通过")
          : item.status === "saved-unverified" ? "已保存待核验"
            : item.status === "no-change" ? "无需修改"
              : item.status === "skipped" ? "跳过" : "失败";
      lines.push(`- ${item.site.name} (${item.site.siteCode}) | ${label}${item.error ? ` | ${item.error}` : ""}`);
      if (item.note) lines.push(`  · 说明：${item.note}`);
      (item.operations || []).forEach((op) => {
        lines.push(`  · [${op.type === "delete" ? "删除" : "替换"}] ${op.summary || ""}`);
      });
      window.contentSyncReport.appendChanges(lines, item.specificationChanges, "Specification");
    });
    return lines;
  }

  function umpDatasheetLines(result, submitting) {
    const lines = [
      submitting ? "UMP Datasheet 替换结果" : "UMP Datasheet 替换预览（尚未保存）",
      `产品：${result.productName || ""}`
    ];
    if (result.skipped) {
      lines.push(`- 已跳过：${result.reason || "未上传 UMP 文件"}`);
      return lines;
    }
    (result.results || []).forEach((item) => {
      const label = item.status === "ready" ? "待替换"
        : item.status === "completed" ? (item.readbackSkipped || result.skipReadbackVerification ? "成功（已跳过回读核验）" : "成功并回读通过")
          : item.status === "skipped" ? "已跳过" : "失败";
      lines.push(`- ${item.title || "UMP Datasheet"} | ${label}${item.error ? ` | ${item.error}` : ""}`);
      if (item.downloadId) lines.push(`  · Download ID：${item.downloadId}`);
      if (item.datasheetFileName || item.afterDirect) {
        lines.push(`  · Datasheet (direct)：${item.beforeDirect || item.currentDirect || "（空）"} → ${item.afterDirect || `待上传 ${item.datasheetFileName}`}`);
      }
      if (item.coverFileName || item.afterCover) {
        lines.push(`  · 图标 (cover)：${item.beforeCover || item.currentCover || "（空）"} → ${item.afterCover || `待上传 ${item.coverFileName}`}`);
      }
    });
    return lines;
  }

  function renderProductResult(data, submitting) {
    if (data.result.stages) {
      const revisionLines = submitting ? submitLines : previewLines;
      const lines = data.result.stages.flatMap(({ label, id, result, error, skipped, reason }) => {
        if (error) return [`${label}失败：${error}`, ""];
        if (skipped) return [`${label}：${reason || "没有待执行的站点。"}`, ""];
        if (id === "content-sync") return [...window.contentSyncReport.contentSyncLines(result), ""];
        if (id === "spec-ai-patch") return [...specAiPatchLines(result, submitting), ""];
        if (id === "ump-datasheet") return [...umpDatasheetLines(result, submitting), ""];
        return [...revisionLines(result), ""];
      });
      const results = data.result.stages.flatMap(({ label, result, skipped, reason }) => {
        if (skipped && !result?.results?.length) {
          return [{ status: "skipped", title: label, reason: reason || "已跳过" }];
        }
        return (result?.results || []).map((item) => ({
          ...item,
          title: item.site
            ? `${label} · ${item.site.name} (${item.site.siteCode})`
            : (item.title || label)
        }));
      });
      showLines(lines, data);
      window.contentSyncReport?.renderVisualReport?.(visualReportElement, { results });
      return;
    }
    if (isBatchPublishing()) submitting ? renderBatchSubmit(data) : renderBatchPreview(data);
    else if (isDelisting()) renderDelisting(data);
    else if (data.result.mode?.startsWith("product-content-sync-") || isContentSync()) {
      showLines(window.contentSyncReport.contentSyncLines(data.result), data);
    } else showLines((submitting ? submitLines : previewLines)(data.result), data);
    window.contentSyncReport?.renderVisualReport?.(visualReportElement, data.result);
    appendPublishingReviewList(data.result);
  }

  function showRequestError(prefix, error) {
    const report = window.operationBrief?.compact(prefix + "失败", [String(error.message || error).slice(0, 1200)]);
    showBrief?.(briefHost, { label: prefix + "失败 · 排查原因", body: {
      kind: "product", phase: prefix === "预览" ? "preview" : "submitted", title: prefix + "失败", text: report.text
    } });
    const message = error.message || error;
    clearVisualReport();
    outputElement.value = [`${prefix}失败：${message}`, ...(error.logs || [])].join("\n");
    setStatus(`${prefix}失败：${message}`, "warn");
  }

  function showLines(lines, data) {
    if (data.logs?.length) lines.push("", "执行日志：", ...data.logs.map((line) => "- " + line));
    outputElement.value = lines.join("\n");
  }

  function appendSourceMismatches(lines, mismatches, indent) {
    if (!mismatches?.length) return;
    lines.push(`${indent}英文原文不一致：${mismatches.length} 个字段`);
    mismatches.forEach((entry) => {
      lines.push(`${indent}  Key：${entry.key}`);
      lines.push(`${indent}    Datasheet 英文原文（${entry.datasheetSourceLocation || `第 ${entry.datasheetRow} 行`}）：${entry.expectedSource}`);
      (entry.packageEntries || entry.packageSources?.map((source) => ({ source })) || [])
        .forEach((packageEntry) => lines.push(`${indent}    站点语言包英文原文`
          + `${packageEntry.location ? `（${packageEntry.location}）` : ""}：${packageEntry.source}`));
    });
  }

  function appendProductSupport(lines, productSupport, indent = "  · ") {
    if (!productSupport) return;
    const labels = {
      ready: "将绑定",
      completed: "已绑定并回读通过",
      "no-change": "已是正确绑定",
      "support-product-not-found": "未找到 Support Center 同名产品，跳过",
      "ambiguous-support-product": "Support Center 存在多个同名产品，跳过",
      "ambiguous-local-product": "目标站存在多个同名商城产品，跳过",
      failed: "绑定检查失败，跳过"
    };
    lines.push(`${indent}Product Support：${labels[productSupport.status] || productSupport.status}`
      + (productSupport.supportProductName
        ? ` → ${productSupport.supportProductName} | ${productSupport.supportGoodsId}` : "")
      + (productSupport.message ? `；${productSupport.message}` : ""));
  }

  function previewLines(result) {
    const publishing = result.mode === "product-publishing-preview";
    const languageOnly = !publishing && !result.source;
    const specificationOnly = result.updateScope === "specification-only";
    const packageOnly = result.updateScope === "language-only";
    const lines = [
      publishing
        ? "产品上架预览（尚未复制或保存）"
        : specificationOnly
          ? "只改 Specification 预览（尚未保存）"
          : packageOnly
            ? "只改语言包预览（尚未上传）"
        : languageOnly
          ? "只改语言包 / Specification 文案预览（尚未保存）"
          : "产品修订同步预览（尚未保存）",
      `产品：${result.productName}`,
      ...(publishing ? [
        "复制源：逐目标站从本站国际产品列表读取，不登录国际站账号"
      ] : languageOnly ? [
        "源站点：不使用源站；保留目标站当前 Overview 和规格图"
      ] : [
        `源站点：${result.source.site.name} (${result.source.site.siteCode})`,
        `源站 Goods ID：${result.source.goodsId}`,
        `源 Detail：${result.source.overviewLength} 字符`,
        `源 Specification：${result.source.specificationLength} 字符`,
        `自动继承图片：${result.source.image.src}`,
        `图片 alt：${result.source.image.alt || "（空）"}`
      ]),
      ...(result.workbook ? [`Excel 工作表：${result.workbook.sheetName}`] : []),
      ...(result.languageDatasheet ? [
        `语言包 Datasheet：${result.languageDatasheet.sheetName}，`
          + `${result.languageDatasheet.fieldCount} 个字段`
      ] : []),
      `目标站点：${result.targetCount}，待更新：${result.readyCount}，`
        + `无需更新：${result.noChangeCount}，失败：${result.failedCount}`,
      "",
      "逐站点结果："
    ];
    result.results.forEach((item) => {
      if (item.status === "failed") {
        lines.push(`- 失败 | ${item.site.name} (${item.site.siteCode}) | ${item.error}`);
        if (item.languagePackage?.missing?.length) {
          lines.push(
            "  · 语言包缺少字段：" + item.languagePackage.missing
              .map((entry) => entry.key).join("、")
          );
        }
        appendSourceMismatches(lines, item.languagePackage?.sourceMismatches, "  · ");
        return;
      }
      if (publishing && item.copySource) {
        lines.push(
          `- 待上架 | ${item.site.name} (${item.site.siteCode}) | `
          + `国际站类目 ${item.copySource.category.text} | Goods ID ${item.copySource.goodsId}`
        );
        lines.push(
          `  · 复制源 Detail：${item.copySource.overviewLength} 字符；`
          + `Specification：${item.copySource.specificationLength} 字符；`
          + `图片：${item.copySource.image?.src || "无图"}`
        );
      }
      lines.push(
        `- ${item.status === "ready" ? "待更新" : "无需更新"} | `
        + `${item.site.name} (${item.site.siteCode}) | ${item.localeHeader}`
      );
      if (publishing && item.targetProductName && item.targetProductName !== result.productName) {
        lines.push(`  · 日本站上架名称：${result.productName} → ${item.targetProductName}`);
      }
      if (!specificationOnly && !packageOnly) lines.push(
        `  · Detail：${item.detailChanged ? "将替换" : "相同"} `
        + `(${item.currentOverviewLength} → ${item.desiredOverviewLength} 字符)`
      );
      window.contentSyncReport.appendChanges(lines, item.overviewChanges, "Overview");
      window.contentSyncReport.appendChanges(lines, item.specificationChanges, "Specification");
      if (!packageOnly) lines.push(
        `  · Specification：${item.specificationChanged ? (item.specRedOnly?.enabled ? "将局部修订标红行" : "将替换") : "相同"} `
        + `(${item.currentSpecificationLength} → ${item.desiredSpecificationLength} 字符)`
      );
      if (item.specRedOnly?.enabled) {
        lines.push(`    Spec 标红局部修订：命中 ${item.specRedOnly.matchedRows?.length || 0} 行，修改 ${item.specRedOnly.updatedCount || 0} 行，跳过未标红 ${item.specRedOnly.skippedUnmarkedCount || 0} 行`);
      }
      if (!specificationOnly && !packageOnly) lines.push(
        `  · Product Description：${item.descriptionChanged ? "将更新" : "相同"} `
        + `| ${item.productDescriptionHeader || ""} | ${item.desiredProductDescription || ""}`
      );
      if (item.languagePackage) {
        lines.push(
          `  · 语言包：${item.languagePackage.changedCellCount + item.languagePackage.appendedFieldCount
            ? `预计变更 ${item.languagePackage.changedCellCount + item.languagePackage.appendedFieldCount} 项`
            : "相同"} | ${item.languagePackage.translationHeader} | `
          + `匹配字段 ${item.languagePackage.matchedFieldCount}，`
          + `空译文跳过 ${item.languagePackage.skippedBlankCount}`
        );
        if (item.languagePackage.redOnly?.enabled) {
          lines.push(`    语言包标红修订：命中 ${item.languagePackage.redOnly.matchedRows?.length || 0} 个字段，跳过未标红 ${item.languagePackage.redOnly.skippedUnmarkedCount || 0} 个`);
        }
        if (publishing) lines.push(`    已有译文保留 ${item.languagePackage.preservedExistingCount || 0} 个：`
          + (item.languagePackage.preservedExisting || []).slice(0, 20).map((entry) => entry.key).join("、"));
        if (item.languagePackage.missing?.length) {
          lines.push(
            "    缺少字段：" + item.languagePackage.missing
              .map((entry) => entry.key).join("、")
          );
        }
        appendSourceMismatches(lines, item.languagePackage.sourceMismatches, "    ");
        (item.languagePackage.warnings || []).slice(0, 5).forEach((warning) => {
          lines.push(`    警告：${warning.message}`);
        });
      }
      if (publishing) appendProductSupport(lines, item.productSupport);
      (item.warnings || []).slice(0, 5).forEach((warning) => {
        lines.push(`  · 警告：${warning.message}`);
      });
    });
    return lines;
  }

  function submitLines(result) {
    const publishing = result.mode === "product-publishing-submit";
    const languageOnly = !publishing && !result.sourceSite;
    const specificationOnly = result.updateScope === "specification-only";
    const packageOnly = result.updateScope === "language-only";
    const lines = [
      publishing
        ? "产品上架执行结果"
        : specificationOnly
          ? "只改 Specification 执行结果"
          : packageOnly
            ? "只改语言包执行结果"
        : languageOnly
          ? "只改语言包 / Specification 文案执行结果"
          : "产品修订同步执行结果",
      `产品：${result.productName}`,
      publishing
        ? "复制源：逐目标站从本站国际产品列表读取，不登录国际站账号"
        : (languageOnly || !result.sourceSite)
          ? "源站点：不使用源站"
          : `源站点：${result.sourceSite.name} (${result.sourceSite.siteCode})`,
      `目标：${result.targetCount}，成功：${result.completedCount}，`
        + `无需更新：${result.noChangeCount}，失败：${result.failedCount}`,
      "",
      "逐站点结果："
    ];
    result.results.forEach((item) => {
      if (item.status === "completed") {
        lines.push(
          `- ${result.skipReadbackVerification ? "成功（已跳过回读核验）" : "成功并回读通过"} | ${item.site.name} (${item.site.siteCode}) `
          + `| ${item.localeHeader} | Goods ID ${item.goodsId}`
        );
        if (publishing && item.targetProductName && item.targetProductName !== result.productName) {
          lines.push(`  · 日本站产品名称：${item.targetProductName}`);
        }
        (item.warnings || []).slice(0, 5).forEach((warning) => {
          lines.push(`  · 警告：${warning.message}`);
        });
        lines.push(
          `  · 复制：${item.components?.copy || "未知"}；`
          + `产品名称：${item.components?.productName || "未知"}；`
          + `Detail：${item.components?.detail || "未知"}；`
          + `Specification：${item.components?.specification || "未知"}；`
          + `Product Description：${item.components?.description || "未知"}；`
          + `语言包：${item.components?.languagePackage || "未知"}；`
          + `Product Support：${item.components?.productSupport || "未知"}`
        );
        appendProductSupport(lines, item.productSupport);
      } else if (item.status === "no-change") {
        lines.push(`- 跳过（内容相同）| ${item.site.name} (${item.site.siteCode})`);
      } else {
        lines.push(`- 失败 | ${item.site.name} (${item.site.siteCode}) | ${item.error}`);
      }
      if (publishing && item.languagePackage) lines.push(
        `  · 已有译文保留 ${item.languagePackage.preservedExistingCount || 0} 个：`
        + (item.languagePackage.preservedExisting || []).slice(0, 20).map((entry) => entry.key).join("、")
      );
      if (packageOnly) appendSourceMismatches(lines, item.languagePackage?.sourceMismatches, "  · ");
    });
    appendLaunchingPlanSync(lines, result.launchingPlanSync);
    return lines;
  }

  function renderBatchPreview(data) {
    const result = data.result;
    const lines = [
      "批量产品上架预览（尚未复制或保存）",
      `语言包策略：${result.forceTranslationOverwrite ? "强制覆盖已有译文" : "只填空译文，保留已有译文"}`,
      `Product Support：${result.bindProductSupport ? "上架后自动绑定（精确匹配）" : "不绑定"}`,
      `产品：${result.productCount}，可执行：${result.readyCount}，部分失败：${result.partialCount}，失败：${result.failedCount}`,
      ""
    ];
    (result.dependencies || []).forEach((dependency) => lines.push(
      `语言包依赖：${dependency.productName} → ${dependency.dependsOn}（${dependency.fieldCount} 个字段；`
      + `${dependency.inBatch ? "依赖产品也在本批次，已排在前面" : "依赖产品不在本批次，逐站查询后台"}）`
    ));
    if (result.dependencies?.length) lines.push("");
    result.results.forEach((item) => {
      lines.push(`- ${item.productName} | ${item.status}`);
      if (item.error) lines.push(`  · ${item.error}`);
      if (item.result) {
        lines.push(`  · 目标站点 ${item.result.targetCount}，待执行 ${item.result.readyCount}，失败 ${item.result.failedCount}`);
        item.result.results.forEach((siteResult) => {
          lines.push(
            `    - ${siteResult.site.name} (${siteResult.site.siteCode}) | ${siteResult.status}`
            + (siteResult.error ? ` | ${siteResult.error}` : "")
          );
          if (siteResult.targetProductName && siteResult.targetProductName !== item.productName) {
            lines.push(`      日本站上架名称：${item.productName} → ${siteResult.targetProductName}`);
          }
          if (siteResult.copyRequired === false) {
            lines.push("      已存在目标站产品：跳过国际站复制，只更新产品名称 / Specification / Product Description / 语言包。");
          }
          if (siteResult.desiredProductDescription) {
            lines.push(`      Product Description：${siteResult.desiredProductDescription}`);
          }
          if (siteResult.languagePackage) lines.push(
            `      语言包：预计变更 `
            + `${siteResult.languagePackage.changedCellCount + siteResult.languagePackage.appendedFieldCount} 个；`
            + (result.forceTranslationOverwrite
              ? "已有译文按 Datasheet 候选值覆盖"
              : `已有译文保留 ${siteResult.languagePackage.preservedExistingCount || 0} 个：`
                + (siteResult.languagePackage.preservedExisting || []).slice(0, 20)
                  .map((entry) => entry.key).join("、"))
          );
          appendProductSupport(lines, siteResult.productSupport, "      ");
          (siteResult.languagePackage?.dependencyChecks || []).forEach((dependency) => lines.push(
            `      黄色行依赖：${dependency.productName} 在后台${dependency.exists ? "已存在" : "不存在"}；`
            + `后续 ${dependency.fieldCount} 个字段${result.forceTranslationOverwrite
              ? "按 Datasheet 强制覆盖已有译文"
              : "仅补空译文或缺失字段"}。`
          ));
          (siteResult.warnings || []).slice(0, 3).forEach((warning) => {
            lines.push(`      警告：${warning.message}`);
          });
        });
      }
    });
    showLines(lines, data);
  }

  function renderBatchSubmit(data) {
    const result = data.result;
    const lines = [
      "批量产品上架执行结果",
      `语言包策略：${result.forceTranslationOverwrite ? "强制覆盖已有译文" : "只填空译文，保留已有译文"}`,
      `Product Support：${result.bindProductSupport ? "已执行自动绑定" : "未启用"}`,
      `产品：${result.productCount}，完成：${result.completedCount}，部分失败：${result.partialCount}，失败：${result.failedCount}`,
      ...(result.warnings?.length
        ? [`警告：${result.warnings.slice(0, 5).map((item) => item.message).join("；")}`]
        : []),
      ""
    ];
    (result.languagePackageResults || []).forEach((item) => lines.push(
      `语言包 | ${item.site.name} (${item.site.siteCode}) | ${item.status} | `
      + `变更 ${item.changedCellCount ?? "未知"} 项，已有译文保留 ${item.preservedExistingCount ?? "未知"} 个：`
      + (item.preservedExisting || []).slice(0, 20).map((entry) => entry.key).join("、")
    ));
    result.results.forEach((item) => {
      lines.push(`- ${item.productName} | ${item.status}${item.error ? ` | ${item.error}` : ""}`);
      if (item.skippedSiteCodes?.length) lines.push(
        `  - 未执行站点：${item.skippedSiteCodes.join("、")}（语言包或该产品预览未通过）`
      );
      item.result?.results?.forEach((siteResult) => {
        lines.push(`  - ${siteResult.site.name} (${siteResult.site.siteCode}) | ${siteResult.status}`
          + (siteResult.error ? ` | ${siteResult.error}` : ""));
        if (siteResult.targetProductName && siteResult.targetProductName !== item.productName) {
          lines.push(`    日本站产品名称：${siteResult.targetProductName}`);
        }
        appendProductSupport(lines, siteResult.productSupport, "    ");
      });
    });
    appendLaunchingPlanSync(lines, result.launchingPlanSync);
    showLines(lines, data);
  }

  function appendLaunchingPlanSync(lines, sync) {
    if (!sync) return;
    lines.push("", `上线计划表同步：${sync.status}（更新 ${sync.updatedCount || 0} 格，未找到 ${sync.missing?.length || 0} 条，重名 ${sync.ambiguous?.length || 0} 条）`);
    (sync.missing || []).forEach((item) => lines.push(`  · 未找到：${item.siteCode} | ${item.productName} | ${item.reason}`));
    (sync.ambiguous || []).forEach((item) => lines.push(`  · 重名冲突：${item.siteCode} | ${item.productName} | ${item.reason}`));
    (sync.notes || []).forEach((note) => lines.push(`  · 说明：${note}`));
  }

  function alertLaunchingPlanIssues(result) {
    const sync = result?.launchingPlanSync;
    if (!sync) return;
    const missing = sync.missing || [];
    const ambiguous = sync.ambiguous || [];
    if (!missing.length && !ambiguous.length) return;
    const details = [
      ...missing.map((item) => `- 未找到 [${item.siteCode.toUpperCase()}] ${item.productName}：${item.reason}`),
      ...ambiguous.map((item) => `- 重名冲突 [${item.siteCode.toUpperCase()}] ${item.productName}：${item.reason}`)
    ].slice(0, 20);
    window.alert(`上线计划表 [NEW] Website Product Launching Plan 中有未确认的产品行，请人工核对：\n\n${details.join("\n")}`);
  }

  function renderDelisting(data) {
    const result = data.result;
    const preview = result.mode === "product-delisting-preview";
    const lines = [
      preview ? "产品下架预览（尚未保存）" : "产品下架执行结果",
      `产品 ${result.productCount} 个 × 站点 ${result.siteCount} 个 = ${result.operationCount} 项`,
      preview
        ? `待下架 ${result.readyCount}，无需修改 ${result.noChangeCount}，失败 ${result.failedCount}`
        : `完成 ${result.completedCount}，无需修改 ${result.noChangeCount}，失败 ${result.failedCount}`,
      "",
      "目标状态：Searchable = false；Type of listing = No Set Uptime (whenType = 0)"
    ];
    result.results.forEach((item) => lines.push(
      `- ${item.productName} | ${item.site.name} (${item.site.siteCode}) | ${item.status}`
      + (item.error ? ` | ${item.error}` : "")
    ));
    showLines(lines, data);
  }

  async function loadSites() {
    try {
      const response = await fetch(serviceBase + "/api/campaign/sites");
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "站点加载失败");
      sites = (data.sites || []).filter((site) => site.enabled !== false);
      renderTargets();
      applyWorkbenchPrefill();
    } catch (error) {
      setStatus("站点加载失败：" + (error.message || error), "warn");
    }
  }

  function applyWorkbenchPrefill() {
    const prefill = window.__ezvizWorkbenchPrefill;
    if (!prefill) return;
    if (prefill.tool === "publish" && operationSelect.id === "revisionSyncOperation" && !prefill.appliedPublish) {
      prefill.appliedPublish = true;
      operationSelect.value = "publish-single";
      updateModeUi();
      if (prefill.product) productNameInput.value = prefill.product;
      setStatus(
        `已从监测告警自动预填单产品上架信息${prefill.product ? `（${prefill.product}）` : ""}，请上传 Spec + Datasheet 后先预览。`,
        "ok"
      );
    } else if (prefill.tool === "revision" && operationSelect.id === "globalRevisionOperation" && !prefill.appliedRevision) {
      prefill.appliedRevision = true;
      operationSelect.value = "revision";
      updateModeUi();
      if (prefill.product) productNameInput.value = prefill.product;
      if (prefill.site) {
        const row = targetRows().find((tr) => String(tr.dataset.siteCode || "").toLowerCase() === prefill.site);
        if (row) {
          const cb = row.querySelector(".revision-target-check");
          if (cb) cb.checked = true;
          updateSelectedCount();
        }
      }
      setStatus(
        `已从监测告警自动预填修订产品${prefill.product ? `「${prefill.product}」` : ""}${prefill.site ? `与目标站点 ${prefill.site}` : ""}，请核对修订项目后预览。`,
        "ok"
      );
    }
  }

  function updateModeUi() {
    showBrief?.(briefHost, null);
    invalidatePreview();
    const batch = isBatchPublishing();
    const delist = isDelisting();
    const common = isCommonRevision();
    const revision = isRevision();
    const datasheet = currentMode() === "datasheet";
    const scopes = revisionOperations();
    const specification = needsSpecification();
    const languagePackage = needsLanguagePackage();
    const specAiPatch = includesSpecAiPatch();
    const umpDatasheet = includesUmpDatasheet();
    const mallTargetsNeeded = needsMallTargets();
    if (revisionScopes) revisionScopes.hidden = !revision;
    form.hidden = common || datasheet || (revision && !scopes.length);
    if (commonPartPanel) commonPartPanel.hidden = !common;
    if (datasheetPanel) datasheetPanel.hidden = !datasheet;
    if (form.hidden) return;

    syncDescription.textContent = ({
      "publish-batch": "每批最多 20 个产品。先预览型号和目标站点。确认后按站点合并语言包，有改动时上传并核验，只有通过的站点才继续处理商品。",
      "publish-single": "可分开上传 Spec 和 Datasheet，也可把双工作表 Website 合并表选入任一文件框。核对型号和语言列后预览。确认后逐站复核语言包，先处理商品，再按需上传语言包。",
      revision: "选择修订项目和目标站点，一次预览、一次确认。默认勾选「替换 UMP Datasheet」，未上传 UMP 文件时自动跳过；支持 Details 跳过回读、AI 多语种局部改 Specification 与一键勾选已上线站点。",
      delist: "关闭 Searchable，并将 Type of listing 设为 No Set Uptime。"
    })[currentMode()];
    folderLabel.hidden = !batch;
    folderGroup.hidden = !batch;
    productNameLabel.hidden = batch || delist;
    productNameInput.hidden = batch || delist;
    excelLabel.hidden = excelInput.hidden = batch || !specification;
    languageDatasheetLabel.hidden = languageDatasheetInput.hidden = batch || !languagePackage;
    if (specAiInstructionLabel && specAiInstructionInput) {
      specAiInstructionLabel.hidden = specAiInstructionInput.hidden = !(revision && specAiPatch);
    }
    if (specAiHelp) specAiHelp.hidden = !(revision && specAiPatch);
    if (umpDatasheetLabel && umpDatasheetInput) {
      umpDatasheetLabel.hidden = umpDatasheetInput.hidden = !(revision && umpDatasheet);
    }
    if (umpCoverLabel && umpCoverInput) {
      umpCoverLabel.hidden = umpCoverInput.hidden = !(revision && umpDatasheet);
    }
    if (umpHelp) umpHelp.hidden = !(revision && umpDatasheet);
    excelLabel.textContent = isSinglePublishing()
      ? "Specification / 欧洲 Website 合并表"
      : "Specification 翻译 Excel";
    languageDatasheetLabel.textContent = isSinglePublishing()
      ? "语言包 Datasheet（合并表可留空）"
      : "语言包 Datasheet";
    if (!isSinglePublishing()) {
      singleCombinedWorkbook = null;
    } else if (!singleCombinedWorkbook) {
      const existingFile = excelInput.files?.[0] || languageDatasheetInput.files?.[0] || null;
      if (existingFile && !(excelInput.files?.[0] && languageDatasheetInput.files?.[0])) {
        isCombinedPublishingWorkbook(existingFile, true)
          .then((combined) => (combined && isSinglePublishing() ? applySingleCombinedWorkbook(existingFile) : null))
          .catch(() => {});
      }
    }
    contentSyncAlbumImageLabel.hidden = contentSyncAlbumImageInput.hidden = !includesDetails();
    delistLabel.hidden = delistProductsInput.hidden = !delist;
    languageHelp.hidden = !specification && !languagePackage;
    forceTranslationOverwriteLabel.hidden = !isPublishing();
    bindProductSupportLabel.hidden = !isPublishing();
    if (syncLaunchingPlanLabel) syncLaunchingPlanLabel.hidden = !isPublishing();
    if (redOnlyLanguageLabel) redOnlyLanguageLabel.hidden = !(revision && languagePackage);
    if (redOnlySpecLabel) redOnlySpecLabel.hidden = !(revision && specification);
    if (skipReadbackLabel) skipReadbackLabel.hidden = !(isPublishing() || (revision && scopes.length > 0));
    if (autoSelectLiveButton) autoSelectLiveButton.hidden = !(revision && mallTargetsNeeded);
    selectMatchedButton.hidden = !mallTargetsNeeded;
    clearTargetsButton.hidden = !mallTargetsNeeded;
    selectedCountElement.hidden = !mallTargetsNeeded;
    targetsElement.hidden = !mallTargetsNeeded;
    languageHelp.textContent = revision
      ? [
          specification ? "Specification 项会更新规格内容和 Custom Page Name。" : "",
          languagePackage ? "语言包项会应用 Datasheet 对应站点的译文，并回读确认。" : ""
        ].filter(Boolean).join(" ")
      : "目标站缺少商品时从国际站复制，已有同名商品时保留 Overview 并更新差异。语言包默认只补空译文。缺少 Product Description 且无法匹配唯一译文时，保留商品原描述。";
    targetsHeading.textContent = delist ? "下架目标站点"
      : !mallTargetsNeeded ? "UMP 下载中心替换（无需勾选国家商城站点）"
      : isContentSync() ? "Details 同步目标站点"
        : specification && languagePackage ? "目标站点与两份 Excel 的语言列"
          : specification ? "目标站点与 Specification 语言列"
            : languagePackage ? "目标站点与 Datasheet 译文列" : "目标站点";
    targetsHelp.textContent = delist
      ? "选择需要下架的站点。每个产品、每个站点都会独立预览、保存和回读。"
      : !mallTargetsNeeded
        ? "仅执行 UMP Datasheet 替换时直接按产品名操作海外支持下载中心，无需勾选国家站点。"
        : isPublishing()
          ? (batch ? "批量只列出所有产品都能匹配规格列的站点。" : "") +
            "有状态行时只使用标为 OK 的规格列。英文站优先使用英文译文列，缺少时使用 English (Source)。"
          : "选择目标站点（可点击上方「自动勾选已上线站点」），核对所选修订项目对应的语言列。";
    previewButton.textContent = batch ? "预览批量上架（不复制）"
      : isSinglePublishing() ? "预览单产品上架（不复制）"
        : delist ? "预览下架（不保存）" : "预览修订（不保存）";
    submitButton.textContent = batch ? "确认并批量上架"
      : isSinglePublishing() ? "确认并上架单产品"
        : delist ? "确认并执行下架" : "确认并执行修订";
    renderTargets();
    setStatus(revision ? "填写产品名，核对修订项目、文件和目标站点后预览。" : "填写资料并选择目标站点后预览。");
  }
  operationSelect.addEventListener("change", updateModeUi);
  scopeInputs.forEach((input) => input.addEventListener("change", updateModeUi));
  productNameInput.addEventListener("input", invalidatePreview);
  contentSyncAlbumImageInput.addEventListener("change", invalidatePreview);
  specAiInstructionInput?.addEventListener("input", invalidatePreview);
  umpDatasheetInput?.addEventListener("change", () => invalidatePreview(true));
  umpCoverInput?.addEventListener("change", () => invalidatePreview(true));
  forceTranslationOverwriteInput.addEventListener("change", () => {
    const shouldRefreshPreview = Boolean(validatedPreview) && isPublishing();
    invalidatePreview(true);
    if (shouldRefreshPreview) {
      previewButton.click();
      return;
    }
    setStatus(forceTranslationOverwriteInput.checked
      ? "已选择覆盖当前冲突语言包译文；请执行预览确认具体覆盖清单。"
      : "已关闭冲突译文覆盖；产品上架只填空译文并保留已有译文。");
  });
  bindProductSupportInput.addEventListener("change", () => {
    const shouldRefreshPreview = Boolean(validatedPreview) && isPublishing();
    invalidatePreview(true);
    if (shouldRefreshPreview) {
      previewButton.click();
      return;
    }
    setStatus(bindProductSupportInput.checked
      ? "已启用 Product Support 自动绑定；预览会显示精确匹配结果。"
      : "已关闭 Product Support 自动绑定。请重新预览后再执行上架。");
  });
  [syncLaunchingPlanInput, redOnlyLanguageInput, redOnlySpecInput, skipReadbackInput].filter(Boolean).forEach((input) => {
    input.addEventListener("change", () => invalidatePreview(true));
  });
  delistProductsInput.addEventListener("input", invalidatePreview);
  folderInput.addEventListener("change", async () => {
    invalidatePreview();
    try {
      await parseBatchFolder();
      setStatus(`已识别 ${batchProducts.length} 个产品及共同语言列，请选择目标站点。`, "ok");
    } catch (error) {
      batchProducts = [];
      specificationHeaders = [];
      languagePackageHeaders = [];
      renderTargets();
      setStatus("产品文件夹解析失败：" + (error.message || error), "warn");
    }
  });
  excelInput.addEventListener("change", async () => {
    invalidatePreview();
    const file = excelInput.files?.[0] || null;
    try {
      if (isSinglePublishing() && file && await isCombinedPublishingWorkbook(file, true)) {
        languageDatasheetInput.value = "";
        await applySingleCombinedWorkbook(file);
        return;
      }
      if (singleCombinedWorkbook && !languageDatasheetInput.files?.[0]) {
        singleCombinedWorkbook = null;
        languagePackageHeaders = [];
      }
      await parseExcel(file);
      setStatus(file ? `已识别 ${specificationHeaders.length} 个 Specification 语言列。` : "已清空 Specification Excel。", file ? "ok" : "");
    } catch (error) {
      if (singleCombinedWorkbook === file) singleCombinedWorkbook = null;
      specificationHeaders = [];
      renderTargets();
      setStatus("Excel 解析失败：" + (error.message || error), "warn");
    }
  });
  languageDatasheetInput.addEventListener("change", async () => {
    invalidatePreview();
    const file = languageDatasheetInput.files?.[0] || null;
    try {
      if (isSinglePublishing() && file && await isCombinedPublishingWorkbook(file, true)) {
        excelInput.value = "";
        await applySingleCombinedWorkbook(file);
        return;
      }
      if (singleCombinedWorkbook && !excelInput.files?.[0]) {
        singleCombinedWorkbook = null;
        specificationHeaders = [];
      }
      await parseLanguageDatasheet(file);
      setStatus(file ? `已识别 ${languagePackageHeaders.length} 个语言包译文列。` : "已清空语言包 Datasheet。", file ? "ok" : "");
    } catch (error) {
      if (singleCombinedWorkbook === file) singleCombinedWorkbook = null;
      languagePackageHeaders = [];
      renderTargets();
      setStatus("语言包 Datasheet 解析失败：" + (error.message || error), "warn");
    }
  });

  autoSelectLiveButton?.addEventListener("click", async () => {
    const productName = productNameInput.value.trim();
    if (!productName) {
      setStatus("请先填写产品名称，再搜索已上线站点。", "warn");
      productNameInput.focus();
      return;
    }
    autoSelectLiveButton.disabled = true;
    setStatus(`正在搜索「${productName}」已上线官网站点...`);
    try {
      const form = new FormData();
      form.append("productName", productName);
      const data = await postForm("/api/product-availability/search", form);
      const matched = (data.result?.results || []).filter((item) => item.status === "matched");
      const matchedCodes = new Set(matched.map((item) => String(item.site?.siteCode || "").toLowerCase()));
      let selected = 0;
      targetRows().forEach((row) => {
        const checkbox = row.querySelector(".revision-target-check");
        if (!checkbox) return;
        const code = String(row.dataset.siteCode || "").toLowerCase();
        const shouldCheck = matchedCodes.has(code) && selected < maxTargets;
        checkbox.checked = shouldCheck;
        if (shouldCheck) selected += 1;
      });
      invalidatePreview(true);
      updateSelectedCount();
      const failedCount = Number(data.result?.failedCount || 0);
      setStatus(
        `已自动勾选 ${selected} 个已上线站点（官网共命中 ${matched.length} 个${includesDetails() && matchedCodes.has("hq") ? "，已自动排除国际站 hq" : ""}${failedCount ? `，${failedCount} 个站点查询失败` : ""}）。`,
        selected && !failedCount ? "ok" : "warn"
      );
    } catch (error) {
      setStatus(`搜索已上线站点失败：${error.message || error}`, "warn");
    } finally {
      autoSelectLiveButton.disabled = false;
    }
  });

  selectMatchedButton.addEventListener("click", () => {
    selectAllExecutableTargets();
  });

  clearTargetsButton.addEventListener("click", () => {
    targetsElement.querySelectorAll(".revision-target-check").forEach((checkbox) => {
      checkbox.checked = false;
    });
    invalidatePreview();
    updateSelectedCount();
    setStatus("已清空目标站点。");
  });

  previewButton.addEventListener("click", async () => {
    invalidatePreview(true);
    showBrief?.(briefHost, null);
    executeButton.disabled = previewButton.disabled = true;
    forceTranslationOverwriteInput.disabled = true;
    bindProductSupportInput.disabled = true;
    if (revisionScopes) revisionScopes.disabled = true;
    if (redOnlyLanguageInput) redOnlyLanguageInput.disabled = true;
    if (redOnlySpecInput) redOnlySpecInput.disabled = true;
    if (skipReadbackInput) skipReadbackInput.disabled = true;
    try {
      const request = buildForm();
      setStatus("正在执行只读预览，不会复制或保存产品...");
      const data = await postForm(productEndpoint("preview"), request.form);
      if (request.signature !== inputSignature(needsMallTargets() ? selectedTargets() : [])) {
        setStatus("输入已改变，请重新预览。", "warn");
        return;
      }
      renderProductResult(data, false);
      summarizeResult(data.result, false);
      validatedPreview = data.result;
      validatedSignature = request.signature;
      updateSyncActions();
      submitButton.disabled = !data.result.readyCount;
      setStatus(`预览完成：待执行 ${data.result.readyCount}，跳过 ${data.result.skippedCount || 0}，失败 ${data.result.failedCount}。`,
        data.result.failedCount ? "warn" : "ok");
    } catch (error) {
      showRequestError("预览", error);
    } finally {
      executeButton.disabled = previewButton.disabled = false;
      forceTranslationOverwriteInput.disabled = false;
      bindProductSupportInput.disabled = false;
      if (revisionScopes) revisionScopes.disabled = false;
      if (redOnlyLanguageInput) redOnlyLanguageInput.disabled = false;
      if (redOnlySpecInput) redOnlySpecInput.disabled = false;
      if (skipReadbackInput) skipReadbackInput.disabled = false;
    }
  });

  executeButton?.addEventListener("click", () => {
    if (!isContentSync() || contentSyncAlbumImageInput.files.length || validatedPreview) return;
    try {
      const request = buildForm();
      const targetCount = selectedTargets().length;
      const productName = productNameInput.value.trim();
      const skipNote = skipReadbackInput?.checked ? "（已勾选跳过保存后回读核验）" : "";
      const umpNote = includesUmpDatasheet() ? "；未上传 UMP 文件，将自动跳过 UMP 替换" : "";
      const confirmed = window.confirm(
        `将直接把国际站「${productName}」的 PC Details → Overview 同步覆盖到 ${targetCount} 个所选站点（跳过相同或不存在的站点）${skipNote}${umpNote}，不修改 Specifications 与语言包。确认直接执行？`
      );
      if (!confirmed) return;
      return runSubmission(request, "execute");
    } catch (error) {
      setStatus(error.message, "warn");
    }
  });

  submitButton.addEventListener("click", async () => {
    let request;
    try {
      let extra = {};
      if (isBatchPublishing()) {
        extra.expectedBatchPreviews = JSON.stringify(Object.fromEntries(
          (validatedPreview?.results || [])
            .filter((item) => item.result && ["ready", "partial"].includes(item.status))
            .map((item) => [item.productName, item.result])
        ));
      } else if (isDelisting()) {
        extra.expectedFingerprints = JSON.stringify(Object.fromEntries(
          (validatedPreview?.results || [])
            .filter((item) => item.before?.fingerprint)
            .map((item) => [
              `${item.site.siteCode}\n${item.productName.toLowerCase()}`,
              item.before.fingerprint
            ])
        ));
      } else if (isRevision()) {
        extra.expectedOperations = JSON.stringify(Object.fromEntries(
          (validatedPreview?.stages || []).map(({ id, result, skipped, reason }) => {
            if (id === "ump-datasheet") {
              return [id, skipped || result?.skipped || !result?.readyCount
                ? { skipped: true, reason: reason || result?.reason || "未上传 UMP 文件，已跳过。" }
                : {
                    skipped: false,
                    downloadId: result.record?.downloadId || result.results?.[0]?.downloadId || "",
                    expectedFingerprint: result.fingerprint || ""
                  }];
            }
            const ready = (result?.results || []).filter((item) => item.status === "ready");
            const fingerprints = (read) => Object.fromEntries(ready.map((item) => [item.site.siteCode, read(item)]));
            return [id, {
              readySites: ready.map((item) => item.site.siteCode),
              expectedSourceFingerprint: result?.source?.fingerprint,
              expectedTargetFingerprints: (id === "content-sync" || id === "spec-ai-patch")
                ? fingerprints((item) => item.fingerprint) : undefined,
              expectedSpecificationTargetFingerprints: id === "specification-only"
                ? fingerprints((item) => item.fingerprint) : undefined,
              plannedOperationsBySite: id === "spec-ai-patch"
                ? Object.fromEntries(ready.map((item) => [item.site.siteCode, item.operations || []])) : undefined,
              expectedWorkbookFingerprint: result?.workbook?.fingerprint,
              expectedLanguageDatasheetFingerprint: result?.languageDatasheet?.fingerprint,
              expectedLanguagePackageFingerprints: id === "language-only"
                ? fingerprints((item) => item.languagePackage?.sourceFingerprint) : undefined
            }];
          })
        ));
      } else {
        extra = {
          expectedSourceFingerprint: validatedPreview?.source?.fingerprint || "",
          expectedCopySourceFingerprints: JSON.stringify(Object.fromEntries(
            (validatedPreview?.results || [])
              .filter((item) => item.copySource?.sourceFingerprint)
              .map((item) => [item.site.siteCode, item.copySource.sourceFingerprint])
          )),
          expectedWorkbookFingerprint: validatedPreview?.workbook?.fingerprint || "",
          expectedLanguageDatasheetFingerprint:
            validatedPreview?.languageDatasheet?.fingerprint || "",
          expectedLanguagePackageFingerprints: JSON.stringify(Object.fromEntries(
            (validatedPreview?.results || [])
              .filter((item) => item.languagePackage?.sourceFingerprint)
              .map((item) => [item.site.siteCode, item.languagePackage.sourceFingerprint])
          ))
        };
      }
      request = buildForm(extra);
    } catch (error) {
      setStatus(error.message || error, "warn");
      return;
    }
    if (!validatedPreview || request.signature !== validatedSignature) {
      invalidatePreview();
      setStatus("修订项目、产品、文件或目标站点已变化，请重新预览。", "warn");
      return;
    }
    const confirmed = window.confirm(isPublishing()
      ? [
          isBatchPublishing()
            ? `本批共 ${validatedPreview.productCount} 个产品。先按站点合并并核验语言包，再处理预览通过的商品。`
            : `将处理 ${validatedPreview.productName}，预览中有 ${validatedPreview.readyCount} 个站点待更新。先复核语言包，处理商品后按需上传语言包。`,
          "缺少商品时从国际站复制，已有商品保留 Overview。",
          forceTranslationOverwriteInput.checked ? "覆盖冲突的目标译文。" : "保留已有译文，仅补空译文。",
          bindProductSupportInput.checked ? "按名称精确匹配并绑定 Product Support。" : "不绑定 Product Support。",
          syncLaunchingPlanInput?.checked ? "按执行结果向上线计划表的空白、无公式状态格写入 Live。" : "不回填上线计划表。",
          skipReadbackInput?.checked && (isBatchPublishing()
            ? "跳过商品资料回读，合并语言包上传后仍会核验。" : "跳过商品资料和语言包的保存后回读。"),
          "确认继续？"
        ].filter(Boolean).join("\n")
      : isDelisting()
        ? `将执行 ${validatedPreview.readyCount} 项下架：取消 Searchable，并把 Type of listing 改为 No Set Uptime。确认继续？`
        : `将修订「${validatedPreview.productName}」的预览通过项目：${validatedPreview.stages
          .filter(({ result }) => result?.readyCount)
          .map(({ id, label, result }) => id === "ump-datasheet"
            ? `${label}（ID ${result.record?.downloadId || "1 条记录"}）`
            : `${label}（${result.readyCount} 个站点）`)
          .join("、")}。确认继续？`);
    if (!confirmed) return;
    await runSubmission(request, "submit");
  });

  async function runSubmission(request, action) {
    operationCard.inert = mainCard.inert = targetsCard.inert = true;
    executeButton.disabled = previewButton.disabled = true;
    submitButton.disabled = true;
    showBrief?.(briefHost, null);
    setStatus("正在逐产品、逐站点执行并回读验证，请勿关闭页面...");
    try {
      const data = await postForm(productEndpoint(action), request.form);
      renderProductResult(data, true);
      alertLaunchingPlanIssues(data.result);
      const warningCount = data.result.stages ? data.result.warningCount
        : isContentSync()
        ? (data.result.warningCount || 0) + (data.result.unverifiedCount || 0)
        : isBatchPublishing()
          ? (data.result.warnings || []).length
          : (data.result.results || []).reduce(
            (count, item) => count + (item.warnings || []).length,
            0
          );
      setStatus(
        `执行完成：失败 ${data.result.failedCount}，跳过 ${data.result.skippedCount || 0}，警告 ${warningCount}。`,
        data.result.failedCount || warningCount ? "warn" : "ok"
      );
      invalidatePreview(false, true);
      summarizeResult(data.result, true);
    } catch (error) {
      invalidatePreview();
      showRequestError("执行", error);
    } finally {
      operationCard.inert = mainCard.inert = targetsCard.inert = false;
      executeButton.disabled = previewButton.disabled = false;
    }
  }

  updateModeUi();
  loadSites();
});
