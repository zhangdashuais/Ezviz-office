const { createContentSync, overviewChanges } = require("./product-content-sync");
const { createSpecAiPatch } = require("./product-spec-ai-patch");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");
const cheerio = require("cheerio");
const { isStatusRow } = require("../../../办公软件/111/src/language-column-filter-rules");
const { publishingSheetName } = require("../../../办公软件/111/src/product-publishing-input-rules");
const {
  translationChangeCounts,
  parseLanguageDatasheet,
  resolveDatasheetLanguage,
  readLanguagePackage,
  planLanguagePackageUpdates,
  planPublishingLanguagePackageUpdates,
  languagePackageKeySnapshot,
  assertSafePlan,
  assertPlanPreservesSheet,
  writeUpdatedLanguagePackage
} = require("./language-package-workbook");
const { parseProductNames } = require("./product-replacement");
const { goodsIdFromEditorUrl, readProductBackendRecord, pcViewFromBackendRecord } = require("./product-backend-record");
const {
  hasUnmergedMobileBreakpointsInStyleTags,
  mergeMobileBreakpointsInStyleTags
} = require("../../../办公软件/111/src/css-scope");
const { productSupportBindingEnabled } = require("./product-support-binding");
const { isLaunchingPlanSyncEnabled } = require("./launching-plan-publish-sync");
const {
  extractRedMarksFromWorkbook,
  filterDatasheetRedRows,
  applyRedSpecRowsToCurrentHtml
} = require("./excel-red-marks");

const SPEC_FORMULA_ERROR_PATTERN = /^#(?:VALUE!|REF!|NAME\?|DIV\/0!|N\/A|NUM!|NULL!)$/i;

const SITE_LANGUAGE_NEEDLES = {
  hq: ["english"],
  us: ["english"],
  uk: ["english"],
  eu: ["english"],
  ca: ["english"],
  au: ["english"],
  in: ["english"],
  my: ["english"],
  af: ["english"],
  sas: ["english"],
  cis: ["russian", "русский"],
  de: ["german", "deutsch"],
  fr: ["france", "french", "français"],
  be: ["france", "french", "français"],
  it: ["italian", "italiano"],
  es: ["spanish-西班牙语"],
  pl: ["polish", "polski"],
  cz: ["czech", "český"],
  nl: ["dutch", "nederlands"],
  tr: ["turkish", "türkçe"],
  ro: ["romanian", "român"],
  hu: ["hungarian", "magyar"],
  gr: ["greek", "ελληνικά"],
  th: ["thai", "ภาษาไทย"],
  vn: ["vietnamese", "tiếng việt"],
  jp: ["japanese", "日本語"],
  kr: ["korean", "한국어"],
  id: ["english"],
  br: ["brazilian portuguese", "português - brazil"],
  la: ["spanish(latin)", "latinoamérica"],
  arg: ["spanish(latin)", "latinoamérica"],
  ar: ["arabic", "العربية"],
  sa: ["arabic", "العربية"],
  cn: ["繁体中文", "chinese"]
};

const SITE_SPECIFICATION_TITLES = {
  hq: "Specifications", us: "Specifications", ca: "Specifications", in: "Specifications",
  au: "Specifications", my: "Specifications", uk: "Specifications", eu: "Specifications",
  af: "Specifications", sas: "Specifications",
  la: "Especificaciones", arg: "Especificaciones", es: "Especificaciones",
  br: "Especificações",
  th: "ข้อมูลจำเพาะ",
  id: "Specifications",
  vn: "Thông số kỹ thuật",
  jp: "仕様",
  kr: "사양",
  cn: "规格参数",
  cis: "Технические характеристики",
  de: "Spezifikationen",
  fr: "Spécifications", be: "Specificaties",
  it: "Specifiche",
  pl: "Specyfikacja",
  cz: "Specifikace",
  nl: "Specificaties",
  tr: "Teknik Özellikler",
  ro: "Specificații",
  hu: "Műszaki adatok",
  gr: "Προδιαγραφές",
  ar: "المواصفات", sa: "المواصفات"
};

const SITE_SPECIFICATION_FIELD_TITLES = {
  ...SITE_SPECIFICATION_TITLES,
  hq: "Specification", us: "Specification", ca: "Specification", in: "Specification",
  au: "Specification", my: "Specification", id: "Specification", uk: "Specification",
  eu: "Specification", af: "Specification", sas: "Specification",
  de: "Technische Daten",
  th: "รายละเอียด",
  cz: "Technické údaje"
};

const WIFI6_HALOW_PATTERN = /Wi-Fi\s*6\s*:\s*IEEE(?:\s|&nbsp;)+802\s*\.\s*11b\s*\/\s*g\s*\/\s*a\s*\/\s*n\s*\/\s*ac\s*\/\s*ax(?:\s|&nbsp;)+Wi-Fi(?:\s|&nbsp;)+HaLow\s*:\s*IEEE(?:\s|&nbsp;)+802\s*\.\s*11ah/gi;
const WIFI6_HALOW_REPLACEMENT = "Wi-Fi : IEEE 802.11b/g/a/n/ac Wi-Fi HaLow: IEEE 802.11ah";
const WIFI6_AX_PATTERN = /802\s*\.\s*11ax\b/gi;
const LEGACY_INT_GOODS_URL = "https://shop.ezvizlife.com/goods/int-goods-list";

function specificationTitleForSite(siteCode, fallback = "Specifications") {
  return SITE_SPECIFICATION_TITLES[normalize(siteCode).toLowerCase()]
    || normalize(fallback)
    || "Specifications";
}

function specificationFieldTitleForSite(siteCode, fallback = "Specification") {
  return SITE_SPECIFICATION_FIELD_TITLES[normalize(siteCode).toLowerCase()]
    || normalize(fallback)
    || "Specification";
}

const SPECIFICATION_DETAIL_FIELD_NAMES = [
  "specifications",
  "specification",
  "specificaton",
  "specs",
  "spec",
  "especificaciones",
  "especificación",
  "especificaiones",
  "especificacao",
  "especificação",
  "especifica",
  "spezifikation",
  "spécification",
  "caractéristiques",
  "caracteristiques",
  "özellikler",
  "ozellikler",
  "specyfikacje",
  "specificații",
  "specificatii",
  "spesifikasi",
  "presupuesto",
  "รายละเอียด",
  "สเปค",
  "\u4ed5\u69d8"
];

const MAX_FRAME_RATE_SOURCE = String.raw`(?:\bM[aá]x(?:imum|imo)?\.?|\bMaks(?:imum|ymalnie)?\.?|\bTối\s*đa|Макс(?:имум)?\.?|最大|สูงสุด|최대)\s*[.:：]?\s*\d+(?:\.\d+)?\s*fps\b`;
const MAX_FRAME_RATE_PATTERN = new RegExp(MAX_FRAME_RATE_SOURCE, "i");
const MAX_FRAME_RATE_DELETE_PATTERN = new RegExp(`${MAX_FRAME_RATE_SOURCE}\\s*[;；]?\\s*`, "gi");

function normalize(value) {
  return String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeJapanPublishingProductName(value) {
  return normalize(value)
    .replace(/(^|[^A-Za-z0-9])2\s*K\s*\+(?=$|[^A-Za-z0-9])/gi, (_, lead) => `${lead}4MP`)
    .replace(/(^|[^A-Za-z0-9])1080\s*P(?=$|[^A-Za-z0-9])/gi, (_, lead) => `${lead}2MP`)
    .replace(/(^|[^A-Za-z0-9])2\s*K(?=$|[^A-Za-z0-9])/gi, (_, lead) => `${lead}3MP`)
    .replace(/(^|[^A-Za-z0-9])3\s*K(?=$|[^A-Za-z0-9])/gi, (_, lead) => `${lead}5MP`);
}

function publishingProductNameForSite(productName, siteCode) {
  return normalize(siteCode).toLowerCase() === "jp"
    ? normalizeJapanPublishingProductName(productName)
    : normalize(productName);
}

function fillAdsAdditionalProductTitle(model, productName, overwrite = false) {
  const clean = (item) => String(item == null ? "" : item)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const value = clean(productName);
  if (!value || !model || typeof model !== "object") return false;
  const seen = new Set();
  let changed = false;
  function visit(target) {
    if (!target || typeof target !== "object" || seen.has(target)) return;
    seen.add(target);
    Object.keys(target).forEach((key) => {
      if (key.toLowerCase().replace(/[\s_-]+/g, "") === "producttitle"
        && (overwrite || !clean(target[key]))) {
        target[key] = value;
        changed = true;
      } else {
        visit(target[key]);
      }
    });
  }
  visit(model);
  return changed;
}

function normalizeDetailFieldName(value) {
  return normalize(value).toLowerCase().replace(/[\s_-]+/g, "");
}

function specificationDetailFieldNames() {
  return [
    ...SPECIFICATION_DETAIL_FIELD_NAMES.map(normalizeDetailFieldName),
    ...Object.values(SITE_SPECIFICATION_TITLES).map(normalizeDetailFieldName),
    ...Object.values(SITE_SPECIFICATION_FIELD_TITLES).map(normalizeDetailFieldName)
  ];
}

function findSpecificationDetailField(customFields) {
  const fields = Array.isArray(customFields) ? customFields : [];
  const knownNames = specificationDetailFieldNames();
  for (const fieldName of knownNames) {
    const field = fields.find(
      (item) => normalizeDetailFieldName(item?.name) === fieldName
    );
    if (field) return field;
  }
  const frameRateFields = fields.filter((item) => MAX_FRAME_RATE_PATTERN.test(String(item?.value || "")));
  if (frameRateFields.length === 1) return frameRateFields[0];
  return null;
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeHtmlAttribute(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function readTagAttribute(tag, name) {
  const pattern = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i"
  );
  const match = String(tag || "").match(pattern);
  return decodeHtmlAttribute(match ? (match[1] ?? match[2] ?? match[3] ?? "") : "");
}

function extractSpecificationImage(html) {
  const tags = String(html || "").match(/<img\b[^>]*>/gi) || [];
  if (!tags.length) {
    return { src: "", alt: "", emptyPlaceholder: true };
  }
  const imageAddress = (tag) => {
    const srcset = readTagAttribute(tag, "srcset").trim();
    return ["src", "data-src", "data-original", "data-lazy-src"]
      .map((attribute) => readTagAttribute(tag, attribute).trim())
      .find(Boolean)
      || normalize(srcset.split(",")[0]?.trim().split(/\s+/)[0]);
  };
  const preferred = tags.find((tag) =>
    /(?:^|\s)pro-img__src(?:\s|$)/i.test(readTagAttribute(tag, "class"))
    && imageAddress(tag)
  ) || tags.find((tag) => imageAddress(tag)) || tags.find((tag) =>
    /(?:^|\s)pro-img__src(?:\s|$)/i.test(readTagAttribute(tag, "class"))
  ) || tags[0];
  const src = imageAddress(preferred);
  const alt = readTagAttribute(preferred, "alt");
  if (!src) {
    return { src: "", alt, emptyPlaceholder: true };
  }
  return { src, alt };
}

function hashValue(value) {
  return crypto.createHash("sha256").update(
    Buffer.isBuffer(value) ? value : Buffer.from(String(value), "utf8")
  ).digest("hex");
}

function getCellValue(sheet, row, column) {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
  if (!cell) return "";
  return cell.w != null ? cell.w : cell.v;
}

function parseSpecificationWorkbook(input) {
  const buffer = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  const workbook = XLSX.read(buffer, { type: "buffer", cellText: true });
  const sheetName = publishingSheetName(workbook.SheetNames, "specification");
  if (!sheetName) throw new Error("Specification Excel 中没有工作表。");
  const sheet = workbook.Sheets[sheetName];
  if (!sheet?.["!ref"]) throw new Error(`Specification Excel 的 ${sheetName} 工作表为空。`);
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const mergeMap = new Map();
  const mergedCells = new Set();
  (sheet["!merges"] || []).forEach((merge) => {
    mergeMap.set(`${merge.s.r}:${merge.s.c}`, {
      cols: merge.e.c - merge.s.c + 1,
      rows: merge.e.r - merge.s.r + 1
    });
    for (let row = merge.s.r; row <= merge.e.r; row += 1) {
      for (let column = merge.s.c; column <= merge.e.c; column += 1) {
        if (row !== merge.s.r || column !== merge.s.c) mergedCells.add(`${row}:${column}`);
      }
    }
  });

  const languages = [];
  for (let startColumn = range.s.c; startColumn <= range.e.c; startColumn += 2) {
    const header = normalize(
      getCellValue(sheet, range.s.r, startColumn)
      || getCellValue(sheet, range.s.r, startColumn + 1)
    );
    if (!header) continue;
    const rows = [];
    const formulaErrors = [];
    for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
      const items = [];
      for (let column = startColumn; column <= Math.min(startColumn + 1, range.e.c); column += 1) {
        const address = XLSX.utils.encode_cell({ r: row, c: column });
        const cell = sheet[address];
        if (!cell || mergedCells.has(`${row}:${column}`)) continue;
        const cellText = cell.w != null ? cell.w : cell.v;
        if (SPEC_FORMULA_ERROR_PATTERN.test(normalize(cellText))) {
          formulaErrors.push({ rowNumber: row + 1, column, address, value: normalize(cellText) });
        }
        items.push({
          name: `${column === startColumn ? "A" : "B"}${row + 1}`,
          rowNumber: row + 1,
          column,
          value: cellText,
          unitMerge: mergeMap.get(`${row}:${column}`) || { cols: 1, rows: 1 }
        });
      }
      if (isStatusRow(items.map((item) => item.value))) continue;
      if (items.length) rows[row - range.s.r - 1] = items;
    }
    const firstValue = rows.flat().find((item) => normalize(item?.value));
    languages.push({
      header,
      index: languages.length,
      startColumn,
      title: normalize(firstValue?.value) || "Specifications",
      formulaErrors,
      rows
    });
  }
  if (!languages.length) {
    throw new Error("Specification Excel 中没有识别到语言列；每种语言应占相邻两列。");
  }
  return {
    sheetName,
    headerRow: range.s.r,
    fingerprint: hashValue(buffer),
    languages
  };
}

function resolveWorkbookLanguage(parsedWorkbook, target) {
  const requestedHeader = normalize(target?.localeHeader).toLowerCase();
  if (requestedHeader) {
    const exact = parsedWorkbook.languages.find(
      (language) => language.header.toLowerCase() === requestedHeader
    );
    if (!exact) {
      throw new Error(
        `${target.siteCode} 指定的 Excel 语言列不存在：${target.localeHeader}`
      );
    }
    return exact;
  }
  const needles = SITE_LANGUAGE_NEEDLES[target.siteCode] || [target.siteCode];
  const matches = parsedWorkbook.languages.filter((language) => {
    const header = language.header.toLowerCase();
    return needles.some((needle) => header.includes(String(needle).toLowerCase()));
  });
  if (matches.length !== 1) {
    throw new Error(
      matches.length
        ? `${target.siteCode} 自动匹配到多个 Excel 语言列，请在页面中手工选择。`
        : `${target.siteCode} 没有自动匹配到 Excel 语言列，请在页面中手工选择。`
    );
  }
  return matches[0];
}

function buildPcSpecificationHtml(language, image, titleOverride) {
  const visibleRows = language.rows.filter(Boolean);
  const rows = visibleRows
    .map((items, index) => {
      const rowClass = items.length > 1 ? ' class="lines"'
        : index === 0 && items[0]?.unitMerge?.cols > 1 ? ' class="firstRow"' : "";
      const cells = items.map((item, key) => {
        const value = escapeHtml(item.value);
        const colspan = Number(item.unitMerge?.cols || 1);
        const rowspan = Number(item.unitMerge?.rows || 1);
        if (String(item.name).startsWith("A")) {
          if (colspan > 1) {
            return `<th class="title" colspan="${colspan}" rowspan="${rowspan}">${value}</th>`;
          }
          return `<th colspan="${colspan}" rowspan="${rowspan}" width="200">${value}</th>`;
        }
        if (index === 0 && key === 1 && items.length > 2) {
          return `<td class="tdline3" colspan="${colspan}" rowspan="${rowspan}" width="160">${value}</td>`;
        }
        if (visibleRows[0]?.length > 3 && index === 0) {
          const width = parseInt(660 / (visibleRows[0].length - 2) * colspan, 10);
          return `<td class="tdline3" colspan="${colspan}" rowspan="${rowspan}" width="${width}">${value}</td>`;
        }
        return `<td class="tdline3" colspan="${colspan}" rowspan="${rowspan}">${value}</td>`;
      }).join("");
      return `<tr${rowClass}>${cells}</tr>`;
    })
    .join("\n");

  const imageMarkup = image?.src ? [
    '    <div class="pro-img">',
    `      <img class="pro-img__src" src="${escapeHtml(image.src)}" alt="${escapeHtml(image.alt)}">`,
    "    </div>"
  ] : [];
  return [
    '<div class="p960">',
    ...imageMarkup,
    `  <div class="pro-title">${escapeHtml(titleOverride || language.title || "Specifications")}</div>`,
    '  <table class="pro_infobox">',
    "    <tbody>",
    rows,
    "    </tbody>",
    "  </table>",
    "</div>"
  ].join("\n");
}

function specificationVisibleContent(html) {
  const $ = cheerio.load(String(html || ""));
  const clean = (value) => String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  return JSON.stringify({
    title: clean($(".pro-title").first().text()),
    rows: $("table.pro_infobox tr").map((_, row) =>
      [$(row).find("th, td").map((__, cell) => clean($(cell).text())).get()]
    ).get()
  });
}

function normalizeSpecificationLayout(source) {
  const original = String(source || "");
  const $ = cheerio.load(original);
  const container = $(".p960").first();
  const table = container.find("table.pro_infobox").first();
  if (!container.length || !table.length) {
    throw new Error("Specification 不是可识别的 p960 表格结构，未修改。 ");
  }
  const originalContent = specificationVisibleContent(original);
  const originalImage = extractSpecificationImage(original);
  const rows = table.find("tr");
  let changedRows = 0;
  rows.each((index, row) => {
    const element = $(row);
    if (element.children().length !== 1 || element.children("th.title").length !== 1) return;
    const desiredClass = index === 0 ? "firstRow" : "";
    if ((element.attr("class") || "") === desiredClass) return;
    if (desiredClass) element.attr("class", desiredClass);
    else element.removeAttr("class");
    changedRows += 1;
  });
  const html = $.html(container);
  if (specificationVisibleContent(html) !== originalContent
    || JSON.stringify(extractSpecificationImage(html)) !== JSON.stringify(originalImage)) {
    throw new Error("Specification 样式修复会改变文字或图片，已停止。 ");
  }
  return { value: html, changedRows };
}

function parseTargets(value) {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = parsed.split(",").map((siteCode) => ({ siteCode: siteCode.trim() }));
    }
  }
  if (!Array.isArray(parsed)) throw new Error("目标站点格式不正确。");
  const seen = new Set();
  return parsed.map((item) => {
    const siteCode = normalize(typeof item === "string" ? item : item?.siteCode).toLowerCase();
    const localeHeader = normalize(typeof item === "string" ? "" : item?.localeHeader);
    const languagePackageHeader = normalize(
      typeof item === "string" ? "" : item?.languagePackageHeader
    );
    if (!siteCode) throw new Error("目标站点中存在空站点代码。");
    if (seen.has(siteCode)) throw new Error(`目标站点重复：${siteCode}。`);
    seen.add(siteCode);
    return { siteCode, localeHeader, languagePackageHeader };
  });
}

function validateRevisionRequest(body, allSites, options = {}) {
  const productName = normalize(body?.productName);
  const ignoreSourceSite = options.ignoreSourceSite === true;
  const sourceSiteCode = ignoreSourceSite
    ? ""
    : normalize(body?.sourceSiteCode || "hq").toLowerCase();
  const targets = parseTargets(body?.targetsJson ?? body?.targets ?? body?.targetSites);
  if (!productName) throw new Error("请填写产品名称。");
  if (!targets.length) throw new Error("请至少选择一个目标站点。");
  if (targets.length > 50) throw new Error("一次最多同步 50 个目标站点。");
  const byCode = new Map(allSites.map((site) => [site.siteCode, site]));
  const sourceSite = ignoreSourceSite ? null : byCode.get(sourceSiteCode);
  if (!ignoreSourceSite && !sourceSite) throw new Error(`没有找到源站点：${sourceSiteCode}。`);
  const resolvedTargets = targets.map((target) => {
    if (!ignoreSourceSite && target.siteCode === sourceSiteCode) {
      throw new Error("目标站点不能与源站点相同。");
    }
    const site = byCode.get(target.siteCode);
    if (!site) throw new Error(`没有找到目标站点：${target.siteCode}。`);
    return { ...target, site };
  });
  return { productName, sourceSite, targets: resolvedTargets };
}

function readDetailFromPcView(pcView) {
  const customFields = pcView?.customs || [];
  const specificationsField = findSpecificationDetailField(customFields);
  return {
    overview: String(pcView?.summary || ""),
    specifications: String(specificationsField?.value || ""),
    specificationsFound: Boolean(specificationsField),
    specificationsFieldName: String(specificationsField?.name || "")
  };
}

function productSnapshotStabilitySignature(snapshot) {
  return hashValue(JSON.stringify({
    goodsId: String(snapshot?.goodsId || ""),
    overview: String(snapshot?.pcView?.summary || ""),
    customs: (snapshot?.pcView?.customs || []).map((field) => ({
      name: String(field?.name || ""),
      value: String(field?.value || "")
    })),
    productDescription: String(snapshot?.basic?.summary || ""),
    isSearchable: Boolean(snapshot?.basic?.isSearchable),
    whenType: Number(snapshot?.basic?.whenType ?? 0)
  }));
}

function contentSyncFingerprint(snapshot) {
  return hashValue(JSON.stringify({
    goodsId: String(snapshot?.goodsId || ""),
    overview: String(snapshot?.detail?.overview || "")
  }));
}

function specificationRevisionFingerprint(snapshot) {
  return hashValue(JSON.stringify([
    snapshot.goodsId,
    snapshot.detail.specificationsFieldName,
    snapshot.detail.specifications
  ]));
}

function contentSyncDifference(beforeValue, afterValue) {
  const before = String(beforeValue ?? "");
  const after = String(afterValue ?? "");
  let offset = 0;
  while (offset < Math.min(before.length, after.length) && before[offset] === after[offset]) offset += 1;
  const excerpt = (value) => value.slice(Math.max(0, offset - 30), offset + 70)
    .replace(/\s+/g, " ");
  return {
    offset,
    beforeLength: before.length,
    afterLength: after.length,
    beforeExcerpt: excerpt(before),
    afterExcerpt: excerpt(after)
  };
}

function contentSyncCustomFieldChanges(beforeFields, afterFields) {
  const before = Array.isArray(beforeFields) ? beforeFields : [];
  const after = Array.isArray(afterFields) ? afterFields : [];
  const changes = [];
  for (let index = 0; index < Math.max(before.length, after.length); index += 1) {
    const oldField = before[index];
    const newField = after[index];
    const oldName = String(oldField?.name ?? "");
    const newName = String(newField?.name ?? "");
    const oldValue = String(oldField?.value ?? "");
    const newValue = String(newField?.value ?? "");
    if (oldField && newField && oldName === newName && oldValue === newValue) continue;
    changes.push({
      index: index + 1,
      beforeName: oldField ? oldName : "（无）",
      afterName: newField ? newName : "（无）",
      nameChanged: oldName !== newName || !oldField || !newField,
      valueChanged: oldValue !== newValue || !oldField || !newField,
      difference: contentSyncDifference(oldValue, newValue)
    });
  }
  return changes;
}

function normalizeProductAvailabilityName(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function buildProductAvailabilityQueries(value) {
  const productName = normalize(value);
  return [...new Set([
    productName,
    productName.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim()
  ].filter(Boolean))];
}

const JAPAN_AVAILABILITY_RESOLUTION_PAIRS = [
  { k: /(^|[^A-Za-z0-9])1080\s*P(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])2\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "1080P", mpValue: "2MP" },
  { k: /(^|[^A-Za-z0-9])2\s*K\s*\+(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])4\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "2K+", mpValue: "4MP" },
  { k: /(^|[^A-Za-z0-9])2\s*K(?!\s*\+)(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])3\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "2K", mpValue: "3MP" },
  { k: /(^|[^A-Za-z0-9])3\s*K(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])5\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "3K", mpValue: "5MP" },
  { k: /(^|[^A-Za-z0-9])4\s*K(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])8\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "4K", mpValue: "8MP" }
];

function japanProductAvailabilityNameVariants(value) {
  const productName = normalize(value);
  const variants = [productName];
  for (const pair of JAPAN_AVAILABILITY_RESOLUTION_PAIRS) {
    pair.k.lastIndex = 0;
    if (pair.k.test(productName)) {
      pair.k.lastIndex = 0;
      variants.push(productName.replace(pair.k, (_match, lead) => `${lead}${pair.mpValue}`));
    }
    pair.mp.lastIndex = 0;
    if (pair.mp.test(productName)) {
      pair.mp.lastIndex = 0;
      variants.push(productName.replace(pair.mp, (_match, lead) => `${lead}${pair.kValue}`));
    }
  }
  return [...new Set(variants.filter(Boolean))];
}

function buildProductAvailabilityQueriesForSite(value, siteCode) {
  const queries = buildProductAvailabilityQueries(value);
  if (normalize(siteCode).toLowerCase() !== "jp") return queries;
  return [...new Set(queries.flatMap(japanProductAvailabilityNameVariants))];
}

function productAvailabilityMatchNamesForSite(value, siteCode) {
  const names = normalize(siteCode).toLowerCase() === "jp"
    ? japanProductAvailabilityNameVariants(value)
    : [normalize(value)];
  return new Set(names.map(normalizeProductAvailabilityName));
}

function parseProductSearchResults(html) {
  const $ = cheerio.load(String(html || ""));
  const seen = new Set();
  const results = [];
  const add = (nameValue, urlValue) => {
    const name = String(nameValue || "").replace(/\s+/g, " ").trim();
    const url = String(urlValue || "").trim();
    const key = `${normalizeProductAvailabilityName(name)}\n${url}`;
    if (!name || !url || seen.has(key)) return;
    seen.add(key);
    results.push({ name, url });
  };
  $("li.J_SiteProduct[data-jsond]").each((_index, element) => {
    try {
      const variants = JSON.parse($(element).attr("data-jsond") || "[]");
      for (const variant of Array.isArray(variants) ? variants : []) {
        add(variant?.goods_name, variant?.learn_more);
      }
    } catch {}
  });
  $("a.result-item__con-name, a.J_SiteProductTitle").each((_index, element) => {
    add($(element).text(), $(element).attr("href"));
  });
  return results;
}

async function retryProductReadback(read, verify, options = {}) {
  const attempts = options.attempts || 6;
  const wait = options.wait || (() => Promise.resolve());
  let snapshot;
  let verification;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    snapshot = await read();
    verification = verify(snapshot);
    if (verification.passed) return { snapshot, verification, attempt };
    if (attempt < attempts) {
      options.onRetry?.(attempt, verification);
      await wait(options.delayMs || 3000);
    }
  }
  return { snapshot, verification, attempt: attempts };
}

function revisionPreviewStatus({
  publishing,
  copyRequired = publishing,
  detailChanged,
  specificationChanged,
  descriptionChanged,
  languagePackageChanged,
  productNameChanged = false,
  productSupportChanged = false
}) {
  return copyRequired || detailChanged || specificationChanged
    || descriptionChanged || languagePackageChanged || productNameChanged || productSupportChanged
    ? "ready"
    : "no-change";
}

function isSpecificationLanguageOnly(body) {
  return normalize(body?.updateScope).toLowerCase() === "specification-language";
}

function isSpecificationOnly(body) {
  return normalize(body?.updateScope).toLowerCase() === "specification-only";
}

function isLanguagePackageOnly(body) {
  return normalize(body?.updateScope).toLowerCase() === "language-only";
}

function isForceTranslationOverwrite(body) {
  return ["1", "true", "on"].includes(normalize(body?.forceTranslationOverwrite).toLowerCase());
}

function isRedOnlyLanguage(body) {
  return ["1", "true", "on"].includes(normalize(body?.redOnlyLanguage).toLowerCase());
}

function isRedOnlySpec(body) {
  return ["1", "true", "on"].includes(normalize(body?.redOnlySpec).toLowerCase());
}

function isSkipReadbackVerification(body) {
  return ["1", "true", "on"].includes(normalize(body?.skipReadbackVerification).toLowerCase());
}

function usesPublishingLanguageRules(body, publishing = false) {
  return publishing || isSpecificationLanguageOnly(body);
}

function effectiveProductDescriptionForScope(specificationLanguageOnly, currentDescription, desiredProductDescription) {
  return specificationLanguageOnly && desiredProductDescription?.inherited
    ? currentDescription
    : desiredProductDescription.description;
}

function normalizeInternationalImageUrl(value) {
  const imageUrl = normalize(value);
  return imageUrl.startsWith("//") ? `https:${imageUrl}` : imageUrl;
}

function internationalListSource(productName, copySource) {
  const image = {
    src: normalizeInternationalImageUrl(copySource?.imageUrl),
    alt: normalize(productName)
  };
  const snapshot = {
    goodsId: normalize(copySource?.goodsId),
    editUrl: "",
    detail: {
      overview: "",
      specifications: "",
      specificationsFound: false,
      specificationsFieldName: ""
    },
    productDescription: normalize(copySource?.brief)
  };
  const fingerprint = hashValue(JSON.stringify({
    productName: normalize(productName),
    goodsId: snapshot.goodsId
  }));
  return { snapshot, image, fingerprint };
}

function normalizeDatasheetKey(value) {
  return normalize(value).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

function resolveProductDescription(parsedDatasheet, target, options = {}) {
  const tolerant = options.tolerant === true
    && Object.prototype.hasOwnProperty.call(options, "fallbackDescription");
  const fallback = (message, translationHeader = "") => ({
    description: normalize(options.fallbackDescription),
    translationHeader: translationHeader || "国际产品复制源",
    key: "",
    rowNumber: 0,
    inherited: true,
    warning: message
  });
  let translationHeader;
  try {
    translationHeader = resolveDatasheetLanguage(
      parsedDatasheet,
      target,
      SITE_LANGUAGE_NEEDLES
    );
  } catch (error) {
    if (tolerant) return fallback(error?.message || String(error));
    throw error;
  }
  const acceptedKeys = new Set([
    "productdescription",
    "description",
    "productsummary",
    "summary",
    "产品描述"
  ]);
  const candidates = parsedDatasheet.rows.filter((row) =>
    acceptedKeys.has(normalizeDatasheetKey(row.key))
  );
  if (!candidates.length && normalize(options.currentDescription)) {
    const currentDescription = normalize(options.currentDescription);
    const currentMatches = parsedDatasheet.rows.filter((row) =>
      normalize(row.source) === currentDescription
      || Object.values(row.translations || {}).some((value) =>
        normalize(value) === currentDescription)
    );
    if (currentMatches.length === 1) {
      const description = normalize(currentMatches[0].translations[translationHeader]);
      if (!description) {
        if (tolerant) {
          return fallback(`${translationHeader} 的 Product Description 译文为空，已保留复制源文案。`, translationHeader);
        }
        throw new Error(`${translationHeader} 的 Product Description 译文为空。`);
      }
      return {
        description,
        translationHeader,
        key: currentMatches[0].key,
        rowNumber: currentMatches[0].rowNumber,
        inferredFromCurrentDescription: true
      };
    }
  }
  if (!candidates.length && Object.prototype.hasOwnProperty.call(options, "fallbackDescription")) {
    return {
      description: normalize(options.fallbackDescription),
      translationHeader: "国际产品复制源",
      key: "",
      rowNumber: 0,
      inherited: true
    };
  }
  if (candidates.length !== 1) {
    if (tolerant) {
      return fallback(
        candidates.length
          ? "Datasheet 中存在多个 Product Description 字段，已保留复制源文案。"
          : "Datasheet 中缺少 Product Description 字段，已保留复制源文案。",
        translationHeader
      );
    }
    throw new Error(
      candidates.length
        ? "Datasheet 中存在多个 Product Description 字段，请只保留一个。"
        : "Datasheet 中缺少 Product Description 字段。"
    );
  }
  const description = normalize(candidates[0].translations[translationHeader]);
  if (!description) {
    if (tolerant) {
      return fallback(`${translationHeader} 的 Product Description 译文为空，已保留复制源文案。`, translationHeader);
    }
    throw new Error(`${translationHeader} 的 Product Description 译文为空。`);
  }
  return {
    description,
    translationHeader,
    key: candidates[0].key,
    rowNumber: candidates[0].rowNumber
  };
}

function validateDirectRevision(body) {
  const productName = String(body?.productName || "").trim();
  const goodsId = String(body?.goodsId || "").trim();
  const siteCode = String(body?.siteCode || "").trim();
  const revisionType = body?.revisionType === "specification" ? "specification" : "detail";
  const detailHtml = String(body?.detailHtml ?? "");
  const productDescriptionProvided = Object.prototype.hasOwnProperty.call(body || {}, "productDescription");
  const productDescription = String(body?.productDescription ?? "");
  const specificationFieldNameProvided = Object.prototype.hasOwnProperty.call(body || {}, "specificationFieldName");
  const specificationFieldName = normalize(body?.specificationFieldName);
  if (specificationFieldNameProvided && !specificationFieldName) {
    throw new Error("请填写 Specification 自定义字段名称。");
  }
  let operations = revisionType === "detail"
    ? body?.detailOperations || []
    : body?.specificationOperations || [];
  if (typeof operations === "string") {
    try { operations = JSON.parse(operations); } catch { throw new Error(`${revisionType === "detail" ? "Detail" : "Specification"} 操作必须是有效 JSON。`); }
  }
  if (!siteCode) throw new Error("请选择国家站点。");
  if (!productName) throw new Error("请填写产品名称。");
  if (goodsId && !/^\d+$/.test(goodsId)) throw new Error("goods_id 必须是数字。");
  if (!Array.isArray(operations)) throw new Error("修订操作格式不正确。");
  if (revisionType === "detail" && !detailHtml.trim()
    && !operations.length && !productDescriptionProvided && !specificationFieldNameProvided) {
    throw new Error("请填写替换后的 Detail 代码、Product Description、Specification 字段名称，或至少填写一条 Detail 局部操作。");
  }
  if (revisionType === "specification" && !operations.length
    && !productDescriptionProvided && !specificationFieldNameProvided) {
    throw new Error("请至少填写一条 Specification 操作、Product Description 或 Specification 字段名称。");
  }
  const fieldLabel = revisionType === "detail" ? "Detail" : "Specification";
  operations = operations.map((item, index) => {
    const type = item?.type === "normalize-responsive-breakpoints" ? "normalize-responsive-breakpoints"
      : item?.type === "normalize-spec-layout" ? "normalize-spec-layout"
      : item?.type === "delete-frame-rate"
      ? "delete-frame-rate"
      : item?.type === "sanitize-wifi6" ? "sanitize-wifi6"
      : item?.type === "delete" ? "delete" : item?.type === "replace" ? "replace" : "";
    const targetText = String(item?.targetText ?? "");
    const replacementText = type === "replace" ? String(item?.replacementText ?? "") : "";
    if (!type) throw new Error(`第 ${index + 1} 条 ${fieldLabel} 操作类型无效。`);
    if ((type === "delete-frame-rate" || type === "sanitize-wifi6" || type === "normalize-spec-layout")
      && revisionType !== "specification") {
      throw new Error("该操作只允许用于 Specification。");
    }
    if (type === "normalize-responsive-breakpoints" && revisionType !== "detail") {
      throw new Error("响应式断点合并只允许用于 Detail。");
    }
    if (type !== "delete-frame-rate" && type !== "sanitize-wifi6"
      && type !== "normalize-spec-layout" && type !== "normalize-responsive-breakpoints" && !targetText) {
      throw new Error(`第 ${index + 1} 条 ${fieldLabel} 操作缺少目标内容。`);
    }
    if (type === "replace" && !replacementText) throw new Error(`第 ${index + 1} 条 ${fieldLabel} 替换操作缺少替换内容。`);
    if (type === "replace" && targetText === replacementText) throw new Error(`第 ${index + 1} 条 ${fieldLabel} 新旧内容不能相同。`);
    return { type, targetText, replacementText };
  });
  return {
    siteCode,
    productName,
    goodsId,
    revisionType,
    detailHtml,
    operations,
    productDescription,
    productDescriptionProvided,
    specificationFieldName,
    specificationFieldNameProvided
  };
}

function applyContentOperations(source, operations, fieldLabel = "Specification") {
  let value = source;
  const results = operations.map((operation) => {
    if (operation.type === "normalize-responsive-breakpoints") {
      const merged = mergeMobileBreakpointsInStyleTags(value);
      value = merged.html;
      return {
        ...operation,
        matchCount: merged.changedStyleBlockCount,
        styleBlockCount: merged.styleBlockCount,
        changedStyleBlockCount: merged.changedStyleBlockCount
      };
    }
    if (operation.type === "normalize-spec-layout") {
      const normalized = normalizeSpecificationLayout(value);
      const changed = normalized.value !== value;
      value = normalized.value;
      return { ...operation, matchCount: changed ? 1 : 0, changedRows: normalized.changedRows };
    }
    if (operation.type === "delete-frame-rate") {
      const matchCount = value.match(MAX_FRAME_RATE_DELETE_PATTERN)?.length || 0;
      if (!matchCount) throw new Error(`${fieldLabel} 中未找到目标内容，已停止操作。`);
      value = value.replace(MAX_FRAME_RATE_DELETE_PATTERN, "");
      return { ...operation, matchCount };
    }
    if (operation.type === "sanitize-wifi6") {
      const phraseMatchCount = value.match(WIFI6_HALOW_PATTERN)?.length || 0;
      value = value.replace(WIFI6_HALOW_PATTERN, WIFI6_HALOW_REPLACEMENT);
      const axMatchCount = value.match(WIFI6_AX_PATTERN)?.length || 0;
      value = value.replace(WIFI6_AX_PATTERN, "");
      return { ...operation, matchCount: phraseMatchCount + axMatchCount, phraseMatchCount, axMatchCount };
    }
    const matchCount = value.split(operation.targetText).length - 1;
    if (!matchCount) throw new Error(`${fieldLabel} 中未找到目标内容，已停止操作。`);
    value = value.split(operation.targetText).join(operation.replacementText);
    return { ...operation, matchCount };
  });
  return { value, results };
}

function applySpecificationOperations(source, operations) {
  return applyContentOperations(source, operations, "Specification");
}

function buildCommonRevisionTargets(body, availableSites) {
  const productNames = parseProductNames(body?.productNames ?? body?.productName);
  if (!productNames.length) throw new Error("请填写至少一个产品名称。");
  if (productNames.length > 50) throw new Error("一次最多修订 50 个产品。");
  const selectedSiteCodes = [...new Set((Array.isArray(body?.sites) ? body.sites : [body?.siteCode])
    .map((value) => normalize(value).toLowerCase()).filter(Boolean))];
  if (!selectedSiteCodes.length) throw new Error("请至少选择一个国家站点。");
  const sitesByCode = new Map(availableSites.filter((site) => site.enabled !== false)
    .map((site) => [normalize(site.siteCode).toLowerCase(), site]));
  const sites = selectedSiteCodes.map((siteCode) => sitesByCode.get(siteCode));
  if (sites.some((site) => !site)) throw new Error("所选国家站点不存在或未启用。");
  return {
    sites,
    productNames,
    targets: sites.flatMap((site) => productNames.map((productName) => ({ site, productName })))
  };
}

function isAutoSpecificationFieldName(body) {
  return body?.autoSpecificationFieldName === true || body?.autoSpecificationFieldName === "true";
}

function applyAutoSpecificationFieldName(body, siteCode) {
  if (!isAutoSpecificationFieldName(body)) return body;
  return {
    ...(body || {}),
    revisionType: "specification",
    specificationOperations: [],
    specificationFieldName: specificationFieldTitleForSite(siteCode)
  };
}

function buildNewShopRevisionPayload(record, {
  overview, specifications, productDescription, productTitle, currentProductTitle,
  specificationFieldName = "", nextSpecificationFieldName = "",
  requireSpecificationField = true, fillAdsProductTitle = true
}, whereToBuy = []) {
  if (!/^\d+$/.test(String(record?.goodsId || ""))) throw new Error("新版商品数据缺少 goodsId。");
  if (normalize(record.goodsName) !== normalize(currentProductTitle)) {
    throw new Error(`新版商品名称不一致：期望 ${currentProductTitle}，实际 ${record.goodsName || "空"}。`);
  }
  const data = JSON.parse(JSON.stringify(record));
  const normalizeField = (value) => String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  const knownFieldNames = specificationDetailFieldNames();
  let field = (data.pcDetail?.ext || []).find((item) => item?.nameKey === specificationFieldName);
  if (!field) field = (data.pcDetail?.ext || []).find((item) => knownFieldNames.includes(normalizeField(item?.nameKey)));
  if (!field && requireSpecificationField) throw new Error("Detail 中没有找到 Specification/Specifications 字段。");
  data.pcDetail ||= { summary: "", ext: [] };
  data.pcDetail.summary = overview;
  if (field) {
    if (nextSpecificationFieldName) field.nameKey = nextSpecificationFieldName;
    field.nameValue = specifications;
  }
  data.brief = productDescription;
  data.goodsName = productTitle;
  if (currentProductTitle !== productTitle && data.goodsCode === currentProductTitle) {
    data.goodsCode = productTitle;
  }
  if (fillAdsProductTitle) {
    data.goodsExtraInfo ||= {};
    if (currentProductTitle !== productTitle || !String(data.goodsExtraInfo.goodsTitle || "").trim()) {
      data.goodsExtraInfo.goodsTitle = productTitle;
    }
  }
  return {
    goodsId: Number(data.goodsId), goodsCatId: data.goodsCatId,
    goodsTypeId: data.goodsTypeId, goodsName: data.goodsName,
    goodsCode: data.goodsCode, keyword: data.keyword || "",
    goodsBrandId: data.brandId, brief: data.brief,
    goodsIntroduce: data.goodsIntroduce || "", templateId: 0,
    images: (data.images || []).map((item) => ({
      imageId: item.imageId, imageUrl: normalizeInternationalImageUrl(item.imageUrl),
      isDefault: Boolean(item.isDefault)
    })),
    realShotCode: data.realShotCode || "",
    promotionVideoCode: data.promotionVideoCode || "",
    unit: data.unit || "", setUptime: data.setUptime,
    upTime: Number(data.setUptime) === 2 ? data.upTime || "" : "",
    frozenStoreType: data.frozenStoreType,
    pointRate: data.pointRate == null || data.pointRate === ""
      ? ""
      : (Number.isFinite(Number(data.pointRate)) ? String(Number(data.pointRate)) : String(data.pointRate)),
    isSearch: Number(data.isSearch) === 1 || data.isSearch === true,
    sort: data.sort,
    products: (data.products || []).map((item) => ({
      productId: item.productId,
      isOnSale: item.isOnsale === true || item.isOnsale === 1,
      imageId: item.imageId || data.images?.[0]?.imageId || 0,
      imageUrl: normalizeInternationalImageUrl(item.imageUrl || data.images?.[0]?.imageUrl || ""),
      productBn: item.productBn,
      productSpec: (item.productSpec || []).map((spec) => ({
        goodsSpecValueId: spec.goodsSpecValueId,
        specName: spec.specName, specValue: spec.specValue
      })),
      salePrice: Number(item.salePrice || 0).toFixed(2),
      marketPrice: Number(item.marketPrice || 0).toFixed(2),
      store: item.store,
      weight: String(item.weight ?? ""), volume: String(item.volumn ?? item.volume ?? ""),
      frozenStore: item.frozenStore, desc: item.desc || "",
      productIntroduction: item.productIntroduction || "",
      productName: item.productName || data.goodsName || "",
      sku: (Array.isArray(item.sku) ? item.sku : []).map((s) => ({
        skuNo: s.skuNo,
        num: s.num,
        salePrice: Number(s.salePrice || 0).toFixed(2),
        marketPrice: Number(s.marketPrice || 0).toFixed(2),
        weight: String(s.weight ?? 0),
        volume: String(s.volume ?? s.volumn ?? 0),
        delisted: s.delisted ?? 0
      })),
      isSplitPrice: Number(item.isSplitPrice ?? 0),
      isDefault: Boolean(item.isDefault)
    })),
    pcDetail: {
      summary: data.pcDetail.summary,
      ext: (data.pcDetail.ext || []).map((item) => ({
        nameKey: item.nameKey || "", nameValue: item.nameValue || ""
      }))
    },
    mobileDetail: {
      summary: data.mobileDetail?.summary || "",
      ext: (data.mobileDetail?.ext || []).map((item) => ({
        nameKey: item.nameKey || "", nameValue: item.nameValue || ""
      }))
    },
    pcRelations: data.pcRelations || [], mobileRelations: data.mobileRelations || [],
    recommend: data.recommend || [], recommendedGoodsIds: data.recommendedGoodsIds || [],
    seoInfo: data.seoInfo || { webTitle: "", keyword: "", webDesc: "", setUrl: "" },
    whereToBuy: (whereToBuy || []).map((item) => ({
      title: item.title, hrefUrl: item.hrefUrl || "", sort: Number(item.sort || 0)
    })),
    goodsExtraInfo: {
      goodsTitle: data.goodsExtraInfo?.goodsTitle || "",
      defaultImage: normalizeInternationalImageUrl(data.goodsExtraInfo?.defaultImage || ""),
      images: (data.goodsExtraInfo?.images || []).map((item) =>
        normalizeInternationalImageUrl(typeof item === "string" ? item : item?.url || ""))
        .filter(Boolean)
    }
  };
}

function createProductRevisionSyncFeature(deps) {
  const {
    logLine,
    readCampaignConfig,
    getCampaignSites,
    getShopContext,
    getOpenPage,
    ensureShopLoggedIn,
    credentialDomainForSite,
    openProductEditorByName,
    productExistsInCurrentSite,
    findInternationalProduct,
    copyInternationalProduct,
    languagePackageFeature,
    productSupportBindingFeature,
    launchingPlanPublishSync,
    detailAddressReplacementFeature
  } = deps;
  if (!languagePackageFeature?.downloadCurrentLanguagePackageForPage
    || !languagePackageFeature?.uploadLanguagePackageForPage) {
    throw new Error("产品修订同步缺少语言包下载/上传能力。");
  }

  async function prepareSiteSession(site, body, logs) {
    const context = await getShopContext();
    let page = await getOpenPage(context);
    page.setDefaultTimeout(30000);
    page = await ensureShopLoggedIn(page, {
      ...(body || {}),
      sites: [site.siteCode],
      credentialDomain: credentialDomainForSite(site),
      credentialGroup: "Website"
    }, logs);
    const authenticatedIdentity = await page.evaluate(() =>
      document.querySelector("#username > a")?.textContent
      || document.querySelector('[class*="_username_"]')?.textContent
      || document.querySelector(".clearfix.login-bar")?.innerText
      || document.querySelector(".login-bar")?.innerText
      || ""
    ).catch(() => "");
    if (!authenticatedIdentity.trim()) {
      throw new Error(`${site.name} 后台登录后未能读取当前用户身份。`);
    }
    logLine(
      logs,
      `已登录 ${site.name} (${site.siteCode})：${authenticatedIdentity.replace(/\s+/g, " ").trim()}`
    );
    return { page, authenticatedIdentity: authenticatedIdentity.replace(/\s+/g, " ").trim() };
  }

  async function readCurrentProductSnapshot(page, productName, logs, editInfo, options = {}) {
    if (/^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/edit\//i.test(page.url())) {
      const record = await readProductBackendRecord(page, { productName });
      const snapshot = {
        goodsId: String(record.goods_id),
        pcView: pcViewFromBackendRecord(record),
        basic: {
          name: record.name,
          summary: String(record.brief || ""),
          isSearchable: Number(record.is_search) !== 0,
          whenType: Number(record.set_uptime || 0)
        }
      };
      const detail = readDetailFromPcView(snapshot.pcView);
      if (!detail.specificationsFound && options.requireSpecifications !== false) {
        const available = snapshot.pcView.customs.map((field) => normalize(field.name)).filter(Boolean);
        throw new Error(`${productName} 的 Detail 中没有找到 Specifications 字段。`
          + (available.length ? `当前自定义字段：${available.join("、")}。` : "当前没有自定义字段。"));
      }
      return {
        ...snapshot,
        editUrl: editInfo.editUrl,
        detail,
        productDescription: snapshot.basic.summary,
        isSearchable: snapshot.basic.isSearchable,
        whenType: snapshot.basic.whenType
      };
    }
    await page.waitForFunction(() => {
      const element = document.querySelector("#replenish");
      const scope = window.angular && element ? window.angular.element(element).scope() : null;
      return Boolean(
        scope?.goodsId
        && scope?.vm?.pcView
        && scope?.vm?.tabNav
        && typeof scope?.md?.toModel === "function"
      );
    }, null, { timeout: 30000 });
    await page.evaluate(() => {
      const scope = window.angular.element(document.querySelector("#replenish")).scope();
      scope.vm.tabNav.moveTo(2);
      (scope.$root || scope).$applyAsync?.();
    });
    await page.waitForFunction(() => {
      const element = document.querySelector("#replenish");
      const scope = window.angular && element ? window.angular.element(element).scope() : null;
      return Boolean(scope?.vm?.pcView?.customs?.length);
    }, null, { timeout: 10000 }).catch(() => {});
    let snapshot = null;
    let previousSignature = "";
    let stableReadCount = 0;
    await page.waitForTimeout(800);
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = await page.evaluate(() => {
        const scope = window.angular.element(document.querySelector("#replenish")).scope();
        return {
          goodsId: String(scope.goodsId),
          pcView: JSON.parse(JSON.stringify(scope.vm.pcView || {})),
          basic: JSON.parse(JSON.stringify(scope.vm.basic || {}))
        };
      });
      const signature = productSnapshotStabilitySignature(candidate);
      stableReadCount = signature === previousSignature ? stableReadCount + 1 : 1;
      previousSignature = signature;
      if (stableReadCount >= 3) {
        snapshot = candidate;
        break;
      }
      await page.waitForTimeout(400);
    }
    if (!snapshot) {
      throw new Error(`${productName} 的 Detail 异步加载后仍未稳定，请稍后重试。`);
    }
    const detail = readDetailFromPcView(snapshot.pcView);
    if (!detail.specificationsFound && options.requireSpecifications !== false) {
      const availableFields = (snapshot.pcView?.customs || [])
        .map((field) => normalize(field?.name))
        .filter(Boolean);
      throw new Error(
        `${productName} 的 Detail 中没有找到 Specifications 字段。`
        + (availableFields.length ? `当前自定义字段：${availableFields.join("、")}。` : "当前没有自定义字段。")
      );
    }
    return {
      ...snapshot,
      editUrl: editInfo.editUrl,
      detail,
      productDescription: normalize(snapshot.basic?.summary),
      isSearchable: Boolean(snapshot.basic?.isSearchable),
      whenType: Number(snapshot.basic?.whenType ?? 0)
    };
  }

  async function readProductSnapshot(page, productName, logs, goodsId = "", options = {}) {
    let editInfo;
    if (goodsId) {
      const origin = /^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\//i.test(page.url())
        ? new URL(page.url()).origin
        : "https://new-shop.ezvizlife.com";
      const editUrl = `${origin}/goods/edit/${encodeURIComponent(goodsId)}`;
      await page.goto(editUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(2500);
      editInfo = { editUrl: page.url() };
      logLine(logs, `已按 goods_id 打开产品编辑页：${productName} / ${goodsId}`);
    } else {
      editInfo = await openProductEditorByName(page, productName, logs, { exactOnly: true });
    }
    const snapshot = await readCurrentProductSnapshot(page, productName, logs, editInfo, options);
    if (goodsId && snapshot.goodsId !== goodsId) {
      throw new Error(`产品 goods_id 不一致：期望 ${goodsId}，实际 ${snapshot.goodsId}。`);
    }
    return snapshot;
  }

  async function buildSavePayload(
    page,
    overview,
    specifications,
    productDescription,
    productTitle,
    currentProductTitle,
    specificationFieldName = "",
    nextSpecificationFieldName = "",
    requireSpecificationField = true,
    fillAdsProductTitle = true
  ) {
    if (/^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/edit\//i.test(page.url())) {
      const goodsId = goodsIdFromEditorUrl(page.url());
      const api = "https://sgpshop-api.ezvizlife.com/goods";
      const [detailResponse, channelsResponse] = await Promise.all([
        page.request.post(`${api}/get-detail`, { data: { goodsId: Number(goodsId) }, timeout: 60000 }),
        page.request.post(`${api}/get-where-to-buy`, { data: { goodsId: Number(goodsId) }, timeout: 60000 })
      ]);
      const detail = await detailResponse.json().catch(() => null);
      const channels = await channelsResponse.json().catch(() => null);
      if (!detailResponse.ok() || detail?.code !== 200
        || String(detail.data?.goodsId) !== goodsId) {
        throw new Error(`新版商品编辑数据读取失败（HTTP ${detailResponse.status()}）。`);
      }
      if (!channelsResponse.ok() || channels?.code !== 200 || !Array.isArray(channels.data)) {
        throw new Error(`新版商品购买渠道读取失败（HTTP ${channelsResponse.status()}）。`);
      }
      return buildNewShopRevisionPayload(detail.data, {
        overview, specifications, productDescription, productTitle, currentProductTitle,
        specificationFieldName, nextSpecificationFieldName, requireSpecificationField,
        fillAdsProductTitle
      }, channels.data);
    }
    return page.evaluate(({
      overview,
      specifications,
      productDescription,
      productTitle,
      currentProductTitle,
      specificationFieldNames,
      specificationFieldName,
      nextSpecificationFieldName,
      requireSpecificationField,
      fillAdsProductTitle,
      fillAdsAdditionalProductTitleSource
    }) => {
      const normalizeField = (value) => String(value || "")
        .trim().toLowerCase().replace(/[\s_-]+/g, "");
      const fillAdsAdditionalProductTitle = new Function(`return (${fillAdsAdditionalProductTitleSource})`)();
      const setPath = (root, path, value) => {
        const parts = String(path || "").replace(/^vm\./, "").split(".").filter(Boolean);
        let current = root;
        for (let index = 0; index < parts.length - 1; index += 1) {
          current = current?.[parts[index]];
          if (!current || typeof current !== "object") return false;
        }
        const key = parts.at(-1);
        if (!key || String(current[key] || "").trim()) return false;
        current[key] = value;
        return true;
      };
      const renameProductFields = (model) => {
        if (!currentProductTitle || currentProductTitle === productTitle) return false;
        const clean = (value) => String(value == null ? "" : value).trim();
        const seen = new Set();
        let changed = false;
        const visit = (target) => {
          if (!target || typeof target !== "object" || seen.has(target)) return;
          seen.add(target);
          Object.keys(target).forEach((key) => {
            const normalizedKey = key.toLowerCase().replace(/[\s_-]+/g, "");
            if (["goodsname", "productname", "name"].includes(normalizedKey)
              && clean(target[key]) === currentProductTitle) {
              target[key] = productTitle;
              changed = true;
            } else {
              visit(target[key]);
            }
          });
        };
        visit(model);
        return changed;
      };
      const scope = window.angular.element(document.querySelector("#replenish")).scope();
      const customFields = scope.vm.pcView?.customs || [];
      let field = customFields.find(
        (item) => String(item?.name || "") === specificationFieldName
      ) || null;
      for (const fieldName of specificationFieldNames) {
        if (field) break;
        field = customFields.find(
          (item) => normalizeField(item?.name) === fieldName
        );
        if (field) break;
      }
      if (!field && requireSpecificationField) {
        throw new Error("Detail 中没有找到 Specification/Specifications 字段。");
      }
      scope.vm.pcView.summary = overview;
      if (field) {
        if (nextSpecificationFieldName) field.name = nextSpecificationFieldName;
        field.value = specifications;
      }
      scope.vm.basic.summary = productDescription;
      renameProductFields(scope.vm.basic);
      if (fillAdsProductTitle) fillAdsAdditionalProductTitle(scope.vm, productTitle, currentProductTitle !== productTitle);
      if (fillAdsProductTitle) [...document.querySelectorAll("input[ng-model], textarea[ng-model]")].forEach((input) => {
        const text = (input.closest(".form-group, .control-group, tr, .row, div")?.innerText || "")
          .replace(/\s+/g, " ")
          .trim();
        if (/Ads Additional Information/i.test(text)
          && /Product Title\s*:?/i.test(text)
          && (currentProductTitle !== productTitle || !String(input.value || "").trim())) {
          input.value = productTitle;
          setPath(scope.vm, input.getAttribute("ng-model"), productTitle);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      (scope.$root || scope).$applyAsync?.();
      const data = scope.md.toModel(scope.vm);
      renameProductFields(data);
      if (fillAdsProductTitle) fillAdsAdditionalProductTitle(data, productTitle, currentProductTitle !== productTitle);
      data.goods_id = scope.goodsId;
      return data;
    }, {
      overview,
      specifications,
      productDescription,
      productTitle,
      currentProductTitle,
      specificationFieldNames: specificationDetailFieldNames(),
      specificationFieldName,
      nextSpecificationFieldName,
      requireSpecificationField,
      fillAdsProductTitle,
      fillAdsAdditionalProductTitleSource: fillAdsAdditionalProductTitle.toString()
    });
  }

  async function postProductUpdate(page, payload) {
    if (/^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/edit\//i.test(page.url())) {
      if (String(payload?.goodsId) !== goodsIdFromEditorUrl(page.url())) {
        throw new Error("新版商品保存载荷与当前编辑页 goodsId 不一致。");
      }
      const requestUrl = "https://sgpshop-api.ezvizlife.com/goods/modify";
      const headers = { "operator-from": "shop" };
      if (typeof page.context === "function") {
        const cookies = await page.context().cookies(new URL(page.url()).origin).catch(() => []);
        const displayName = cookies.find((c) => c.name === "ASG_DisplayName")?.value || "";
        if (displayName) headers["operator-name"] = displayName;
      }
      const response = await page.request.post(requestUrl, { data: payload, headers, timeout: 60000 });
      const result = await response.json().catch(() => null);
      if (!response.ok() || result?.code !== 200) {
        throw new Error(result?.msg || result?.message || `新版商品保存失败（HTTP ${response.status()}）。`);
      }
      return { requestUrl, responseStatus: response.status(), backendStatus: result.code };
    }
    const requestUrl = "https://shop.ezvizlife.com/goods/do-edit-goods";
    const response = await page.request.post(requestUrl, {
      data: { data: payload },
      headers: { "x-requested-with": "XMLHttpRequest" },
      timeout: 60000
    });
    const text = await response.text().catch(() => "");
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("产品保存接口返回的不是 JSON：" + text.slice(0, 200));
    }
    if (!response.ok() || Number(data?.status) !== 1) {
      throw new Error(
        data?.msg || data?.message || `产品保存接口返回异常（HTTP ${response.status()}）`
      );
    }
    return {
      requestUrl,
      responseStatus: response.status(),
      backendStatus: Number(data.status)
    };
  }

  async function readSource(request, body, logs, options = {}) {
    logLine(logs, `读取源站产品：${request.sourceSite.name} / ${request.productName}`);
    const session = await prepareSiteSession(request.sourceSite, body, logs);
    const snapshot = await readProductSnapshot(session.page, request.productName, logs, "", options);
    const image = extractSpecificationImage(snapshot.detail.specifications);
    if (!image.src) {
      logLine(logs, "国际站 Specification 没有可用图片，目标规格将保持无图片状态。");
    }
    const fingerprint = hashValue(JSON.stringify({
      productName: request.productName,
      goodsId: snapshot.goodsId,
      overview: snapshot.detail.overview,
      specifications: snapshot.detail.specifications,
      productDescription: snapshot.productDescription
    }));
    return {
      session,
      snapshot,
      image,
      fingerprint
    };
  }

  function buildTargetRevision(parsedWorkbook, parsedDatasheet, target, source, options = {}) {
    const language = resolveWorkbookLanguage(parsedWorkbook, target);
    const specificationTitle = specificationTitleForSite(target.siteCode, language.title);
    const specificationFieldTitle = specificationFieldTitleForSite(target.siteCode, specificationTitle);
    const specFormulaWarnings = (language.formulaErrors || []).map((err) => ({
      type: "spec-formula-error",
      address: err.address,
      rowNumber: err.rowNumber,
      message: `${language.header} 单元格 ${err.address} 包含 Excel 错误值 ${err.value}，请确认是否误带入表格残余。`
    }));
    let specifications;
    let specRedOnly = null;
    if (options.redOnlySpec && options.specRedMarks) {
      const partial = applyRedSpecRowsToCurrentHtml(
        source.snapshot.detail.specifications,
        parsedWorkbook,
        language,
        options.specRedMarks,
        { syncTitleOnFirstRow: false }
      );
      specifications = partial.html;
      specRedOnly = {
        enabled: true,
        changed: partial.changed,
        updatedCount: partial.updatedCount || 0,
        matchedRows: partial.matchedRows || [],
        unmatchedExcelRows: partial.unmatchedExcelRows || [],
        skippedUnmarkedCount: partial.skippedUnmarkedCount || 0,
        message: partial.message || ""
      };
    } else {
      specifications = buildPcSpecificationHtml(language, source.image, specificationTitle);
      if (source.image?.src && !extractSpecificationImage(specifications).src) {
        throw new Error(`${target.siteCode} 生成后的 Specification 丢失了原有尺寸图，已停止提交。`);
      }
    }
    const fallbackOptions = Object.prototype.hasOwnProperty.call(options, "fallbackDescription")
      ? { fallbackDescription: options.fallbackDescription }
      : options.allowSourceDescriptionFallback
        ? { fallbackDescription: source.snapshot.productDescription }
        : {};
    if (Object.prototype.hasOwnProperty.call(options, "currentDescription")) {
      fallbackOptions.currentDescription = options.currentDescription;
    }
    if (options.tolerant === true) fallbackOptions.tolerant = true;
    const productDescription = options.skipProductDescription
      ? {
          description: normalize(options.currentDescription),
          translationHeader: "",
          key: "",
          rowNumber: 0,
          inherited: true
        }
      : resolveProductDescription(parsedDatasheet, target, fallbackOptions);
    const isEnglishTargetSite = (SITE_LANGUAGE_NEEDLES[target.siteCode] || []).includes("english");
    if (productDescription.inherited && !options.skipProductDescription && !isEnglishTargetSite && !productDescription.warning) {
      productDescription.warning = `${target.siteCode} 的 Product Description 沿用了复制源/原值，请确认是否需要替换为目标站点语种标语。`;
    }
    return {
      language: { ...language, title: specificationFieldTitle, htmlTitle: specificationTitle },
      specifications,
      productDescription,
      specRedOnly,
      specFormulaWarnings
    };
  }

  function summarizeLanguagePackagePlan(plan) {
    return {
      translationHeader: plan.translationHeader,
      safe: plan.safe,
      requestedCount: plan.requestedCount,
      matchedFieldCount: plan.matchedFieldCount,
      changeCounts: translationChangeCounts(plan),
      changedCellCount: plan.changedCellCount,
      unchangedCellCount: plan.unchangedCellCount,
      skippedBlankCount: plan.skippedBlankCount,
      preservedExistingCount: plan.preservedExistingCount,
      preservedExisting: plan.preservedExisting.map((item) => ({
        key: item.key,
        location: `${item.sheetName}!${XLSX.utils.encode_cell({ r: item.row, c: item.targetColumn })}`,
        datasheetRow: item.datasheetRow,
        current: item.current,
        translation: item.translation,
        source: item.source,
        datasheetSource: item.datasheetSource,
        same: item.same,
        sourceMismatch: item.sourceMismatch === true
      })),
      missing: plan.missing.slice(0, 50),
      newFields: plan.newFields.slice(0, 50),
      appendedFieldCount: plan.newFields.length,
      sourceMismatches: plan.sourceMismatches,
      redOnly: plan.redOnly || null,
      warnings: (plan.inputWarnings || []).slice(0, 50)
    };
  }

  function languagePackageReadbackWarnings(plan, productName = "") {
    return plan.updates.map((item) => {
      const location = `${item.sheetName}!${XLSX.utils.encode_cell({
        r: item.rowNumber - 1,
        c: item.targetColumn
      })}`;
      return {
        type: "language-package-readback",
        productName,
        language: plan.translationHeader,
        key: item.key,
        location,
        message: `${plan.translationHeader} ${location}（${item.key}）未更新`
      };
    });
  }

  function languagePackageInputWarnings(plan, productName = "", publishing = false) {
    return [
      ...(plan.inputWarnings || []).map((item) => ({ ...item, productName })),
      ...plan.sourceMismatches.map((item) => ({
        type: "language-package-source-mismatch",
        productName,
        language: plan.translationHeader,
        key: item.key,
        location: item.location,
        message: `${plan.translationHeader} ${item.location}（${item.key}）原文不一致，`
          + (publishing ? "上架时保留后台英文原文，仅填空译文，已有译文不覆盖" : "已按字段名更新")
      }))
    ];
  }

  async function verifySavedProduct(page, productName, logs, verify, goodsId = "", options = {}) {
    return retryProductReadback(
      () => readProductSnapshot(page, productName, logs, goodsId, options),
      verify,
      {
        wait: (delayMs) => page.waitForTimeout(delayMs),
        onRetry: (attempt) => logLine(
          logs,
          `保存后第 ${attempt} 次回读仍是旧数据，等待后台同步后重试（不会重复保存）。`
        )
      }
    );
  }

  async function saveProductContentAndVerify({
    page,
    productName,
    targetProductName = productName,
    logs,
    overview,
    specifications,
    productDescription,
    currentSpecificationFieldName,
    nextSpecificationFieldName,
    goodsId = "",
    requireSpecificationField = true,
    fillAdsProductTitle = true,
    skipReadbackVerification = false,
    verifyOverview = (actualOverview) => actualOverview === overview
  }) {
    const payload = await buildSavePayload(
      page,
      overview,
      specifications,
      productDescription,
      targetProductName,
      productName,
      currentSpecificationFieldName,
      nextSpecificationFieldName,
      requireSpecificationField,
      fillAdsProductTitle
    );
    const save = await postProductUpdate(page, payload);
    if (skipReadbackVerification) {
      logLine(logs, `${targetProductName} 保存接口返回成功，已按选项跳过保存后回读核验。`);
      return {
        save,
        readback: {
          skipped: true,
          verification: { passed: true, detail: true, specification: true, specificationName: true, description: true }
        },
        after: {
          goodsId: goodsId || String(payload?.goodsId || ""),
          editUrl: ""
        }
      };
    }
    let readback;
    try {
      readback = await verifySavedProduct(
        page,
        targetProductName,
        logs,
        (snapshot) => {
          const detail = verifyOverview(snapshot.detail.overview);
          const specification = snapshot.detail.specifications === specifications;
          const specificationName = normalize(snapshot.detail.specificationsFieldName)
            === normalize(nextSpecificationFieldName);
          const description = snapshot.productDescription === productDescription;
          return {
            passed: detail && specification && specificationName && description,
            detail,
            specification,
            specificationName,
            description
          };
        },
        goodsId,
        { requireSpecifications: requireSpecificationField }
      );
    } catch (error) {
      error.saveAccepted = true;
      throw error;
    }
    if (!readback.verification.passed) {
      const { detail, specification, specificationName, description } = readback.verification;
      const error = new Error(
        `保存后回读不一致：Detail ${detail ? "通过" : "失败"}，`
        + `Specification 内容 ${specification ? "通过" : "失败"}，`
        + `Specification 字段名 ${specificationName ? "通过" : "失败"}，`
        + `Product Description ${description ? "通过" : "失败"}。`
      );
      error.saveAccepted = true;
      error.readback = readback;
      throw error;
    }
    return { save, readback, after: readback.snapshot };
  }

  async function prepareDirectRevision(body, logs, existingSession) {
    const request = validateDirectRevision(body);
    const site = getCampaignSites(readCampaignConfig()).find((item) => item.siteCode === request.siteCode);
    if (!site || site.enabled === false) throw new Error("所选国家站点不存在或未启用。");
    const session = existingSession || await prepareSiteSession(site, body, logs);
    const requireSpecificationField = request.revisionType === "specification";
    const before = await readProductSnapshot(
      session.page,
      request.productName,
      logs,
      request.goodsId,
      { requireSpecifications: requireSpecificationField }
    );
    const specification = request.revisionType === "specification"
      ? applySpecificationOperations(before.detail.specifications, request.operations)
      : { value: before.detail.specifications, results: [] };
    const detail = request.revisionType === "detail"
      ? (request.operations.length
        ? applyContentOperations(before.detail.overview, request.operations, "Detail")
        : { value: request.detailHtml.trim() ? request.detailHtml : before.detail.overview, results: [] })
      : { value: before.detail.overview, results: [] };
    const productDescription = request.productDescriptionProvided
      ? request.productDescription
      : before.productDescription;
    const specificationFieldName = request.specificationFieldNameProvided
      ? request.specificationFieldName
      : before.detail.specificationsFieldName;
    const fingerprint = hashValue(JSON.stringify({
      goodsId: before.goodsId,
      detail: before.detail.overview,
      specifications: before.detail.specifications,
      specificationFieldName: before.detail.specificationsFieldName,
      productDescription: before.productDescription
    }));
    return {
      request,
      site,
      session,
      before,
      detail,
      specification,
      specificationFieldName,
      productDescription,
      requireSpecificationField,
      fingerprint
    };
  }

  async function previewDirectRevision(body, logs, existingSession) {
    const prepared = await prepareDirectRevision(body, logs, existingSession);
    const result = {
      mode: "product-direct-revision-preview",
      site: prepared.site,
      productName: prepared.request.productName,
      goodsId: prepared.before.goodsId,
      fingerprint: prepared.fingerprint,
      revisionType: prepared.request.revisionType,
      detailChanged: prepared.before.detail.overview !== prepared.detail.value,
      specificationChanged: prepared.before.detail.specifications !== prepared.specification.value,
      specificationFieldNameChanged: normalize(prepared.before.detail.specificationsFieldName)
        !== normalize(prepared.specificationFieldName),
      currentSpecificationFieldName: prepared.before.detail.specificationsFieldName,
      desiredSpecificationFieldName: prepared.specificationFieldName,
      descriptionChanged: prepared.before.productDescription !== prepared.productDescription,
      currentProductDescription: prepared.before.productDescription,
      desiredProductDescription: prepared.productDescription,
      detailOperations: prepared.detail.results,
      specificationOperations: prepared.specification.results
    };
    if (body?.includeHtml === true || body?.includeHtml === "true") {
      result.currentDetailHtml = prepared.before.detail.overview;
      result.desiredDetailHtml = prepared.detail.value;
      result.currentSpecificationHtml = prepared.before.detail.specifications;
      result.desiredSpecificationHtml = prepared.specification.value;
    }
    return result;
  }

  async function submitDirectRevision(body, logs, existingSession) {
    const prepared = await prepareDirectRevision(body, logs, existingSession);
    if (!body?.fingerprint || body.fingerprint !== prepared.fingerprint) {
      throw new Error("产品内容在预览后发生变化，请重新预览后再提交。");
    }
    const responsiveNormalizationOnly = prepared.request.revisionType === "detail"
      && prepared.request.operations.length === 1
      && prepared.request.operations[0].type === "normalize-responsive-breakpoints";
    const { save, after } = await saveProductContentAndVerify({
      page: prepared.session.page,
      productName: prepared.request.productName,
      logs,
      overview: prepared.detail.value,
      specifications: prepared.specification.value,
      productDescription: prepared.productDescription,
      currentSpecificationFieldName: prepared.before.detail.specificationsFieldName,
      nextSpecificationFieldName: prepared.specificationFieldName,
      goodsId: prepared.before.goodsId,
      requireSpecificationField: prepared.requireSpecificationField,
      verifyOverview: responsiveNormalizationOnly
        ? (actualOverview) => !hasUnmergedMobileBreakpointsInStyleTags(actualOverview)
        : (actualOverview) => actualOverview === prepared.detail.value
    });
    return {
      mode: "product-direct-revision-submit",
      site: prepared.site,
      productName: prepared.request.productName,
      goodsId: after.goodsId,
      save,
      backendCheck: {
        status: "passed",
        detail: "passed",
        specification: "passed",
        specificationName: "passed",
        description: "passed"
      }
    };
  }

  async function searchBackendProducts(body, logs) {
    const siteCode = normalize(body?.siteCode).toLowerCase();
    const query = normalize(body?.query);
    const site = getCampaignSites(readCampaignConfig()).find((item) => item.siteCode === siteCode);
    if (!site || site.enabled === false) throw new Error("所选国家站点不存在或未启用。");
    const session = await prepareSiteSession(site, body, logs);
    const page = session.page;
    await page.goto("https://shop.ezvizlife.com/goods/index", {
      waitUntil: "domcontentloaded", timeout: 60000
    });
    await page.waitForTimeout(1800);
    if (query) {
      const input = page.locator(
        'input[placeholder*="Product Name"]:visible:not([readonly]), input[type="search"]:visible:not([readonly]), input[type="text"]:visible:not([readonly])'
      ).first();
      if (!(await input.count())) throw new Error("产品列表没有找到搜索框。");
      await input.fill(query);
      const button = page.getByRole("button", { name: /^(Product Search|Search|查询|搜索)$/i }).first();
      if (await button.count()) await button.click();
      else await input.press("Enter");
      await page.waitForTimeout(3500);
    }
    const products = await page.evaluate(() => {
      const visible = (el) => Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      return [...document.querySelectorAll("tr, .goods-item.ng-scope, .ant-list-items .ant-card")]
        .filter(visible)
        .map((row) => {
          const nameElement = row.querySelector("td.lb > a, .goods-name, .product-name, [ng-bind*='name']");
          const links = [...row.querySelectorAll("a[href]")].map((link) => ({
            text: (link.innerText || link.textContent || "").trim(),
            href: link.href || link.getAttribute("href") || ""
          }));
          return {
            name: (nameElement?.innerText || nameElement?.textContent || "").trim(),
            rowText: (row.innerText || "").replace(/\s+/g, " ").trim().slice(0, 500),
            links
          };
        })
        .filter((item) => item.name || item.rowText)
        .slice(0, 100);
    });
    return { mode: "product-catalog-search", site, query, products };
  }

  function commonRevisionTargets(body) {
    return buildCommonRevisionTargets(body, getCampaignSites(readCampaignConfig()));
  }

  async function previewCommonRevision(body, logs) {
    const { sites, productNames, targets } = commonRevisionTargets(body);
    const results = [];
    const sessions = new Map();
    for (const { site, productName } of targets) {
      try {
        let session = sessions.get(site.siteCode);
        if (!session) {
          session = await prepareSiteSession(site, body, logs);
          sessions.set(site.siteCode, session);
        }
        const result = await previewDirectRevision(
          applyAutoSpecificationFieldName({ ...(body || {}), siteCode: site.siteCode, productName }, site.siteCode),
          logs,
          session
        );
        const changed = result.detailChanged || result.specificationChanged
          || result.specificationFieldNameChanged || result.descriptionChanged;
        results.push({ status: changed ? "ready" : "no-change", site, productName, result });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        if (/page|context|browser.*closed/i.test(error?.message || "")) sessions.delete(site.siteCode);
        results.push({ status: "failed", site, productName, error: error?.message || String(error) });
      }
    }
    return {
      mode: "product-common-revision-preview",
      siteCount: sites.length,
      productCount: productNames.length,
      operationCount: targets.length,
      readyCount: results.filter((item) => item.status === "ready").length,
      noChangeCount: results.filter((item) => item.status === "no-change").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  async function submitCommonRevision(body, logs) {
    const { sites, productNames, targets } = commonRevisionTargets(body);
    let fingerprints;
    try {
      fingerprints = typeof body?.fingerprints === "string"
        ? JSON.parse(body.fingerprints)
        : body?.fingerprints || {};
    } catch {
      throw new Error("预览指纹格式不正确，请重新预览。");
    }
    const allowedTargets = new Set(targets.map(({ site, productName }) => `${site.siteCode}\n${productName.toLowerCase()}`));
    const submitTargets = Object.values(fingerprints);
    if (!submitTargets.length) throw new Error("没有可执行的预览结果，请重新预览。");
    const results = [];
    const sessions = new Map();
    for (const target of submitTargets) {
      const siteCode = normalize(target?.siteCode).toLowerCase();
      const productName = normalize(target?.productName);
      const fingerprint = normalize(target?.fingerprint);
      const site = sites.find((item) => item.siteCode === siteCode);
      if (!site || !productName || !fingerprint || !allowedTargets.has(`${siteCode}\n${productName.toLowerCase()}`)) {
        results.push({ status: "failed", site, productName, error: "预览目标或指纹不正确，请重新预览。" });
        continue;
      }
      try {
        let session = sessions.get(siteCode);
        if (!session) {
          session = await prepareSiteSession(site, body, logs);
          sessions.set(siteCode, session);
        }
        const result = await submitDirectRevision(
          applyAutoSpecificationFieldName({ ...(body || {}), siteCode, productName, fingerprint }, siteCode),
          logs,
          session
        );
        results.push({ status: "completed", site, productName, result });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        if (/page|context|browser.*closed/i.test(error?.message || "")) sessions.delete(siteCode);
        results.push({ status: "failed", site, productName, error: error?.message || String(error) });
      }
    }
    return {
      mode: "product-common-revision-submit",
      siteCount: sites.length,
      productCount: productNames.length,
      operationCount: submitTargets.length,
      completedCount: results.filter((item) => item.status === "completed").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  const contentSync = createContentSync({
    getCampaignSites, readCampaignConfig, validateRevisionRequest, readSource,
    prepareSiteSession, productExistsInCurrentSite, readProductSnapshot,
    saveProductContentAndVerify, detailAddressReplacementFeature, normalize,
    contentSyncFingerprint, contentSyncCustomFieldChanges, contentSyncDifference
  });

  const specAiPatch = createSpecAiPatch({
    getCampaignSites, readCampaignConfig, validateRevisionRequest,
    prepareSiteSession, productExistsInCurrentSite, readProductSnapshot,
    saveProductContentAndVerify, contentSyncFingerprint, normalize, logLine
  });

  async function searchProductAvailability(body, logs) {
    const productName = normalize(body?.productName);
    if (!productName) throw new Error("请填写产品名称。");
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    const results = new Array(sites.length);
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < sites.length) {
        const index = nextIndex;
        nextIndex += 1;
        const site = sites[index];
        const searchTerms = buildProductAvailabilityQueriesForSite(productName, site.siteCode);
        const normalizedTargets = productAvailabilityMatchNamesForSite(productName, site.siteCode);
        const searchUrls = [];
        try {
          const items = [];
          const seen = new Set();
          let matches = [];
          for (const searchTerm of searchTerms) {
            const searchUrl = new URL(`${String(site.url || "").replace(/\/+$/, "")}/search`);
            searchUrl.searchParams.set("keywords", searchTerm);
            searchUrls.push(searchUrl.href);
            const response = await fetch(searchUrl, {
              headers: { "user-agent": "Mozilla/5.0 EZVIZ product availability check" },
              signal: AbortSignal.timeout(20000)
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            for (const item of parseProductSearchResults(await response.text())) {
              const key = `${normalizeProductAvailabilityName(item.name)}\n${item.url}`;
              if (!seen.has(key)) {
                seen.add(key);
                items.push(item);
              }
            }
            matches = items.filter((item) =>
              normalizedTargets.has(normalizeProductAvailabilityName(item.name)));
            if (matches.length) break;
          }
          results[index] = {
            status: matches.length ? "matched" : "not-found",
            site,
            searchUrl: searchUrls.at(-1),
            searchUrls,
            matches,
            candidates: matches.length ? [] : items.slice(0, 10)
          };
        } catch (error) {
          results[index] = {
            status: "failed",
            site,
            searchUrl: searchUrls.at(-1),
            searchUrls,
            matches: [],
            candidates: [],
            error: error?.message || String(error)
          };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, sites.length) }, worker));
    logLine(logs, `官网搜索完成：${productName}，命中 ${results.filter((item) => item.status === "matched").length}/${sites.length} 个站点。`);
    return {
      mode: "product-availability-search",
      productName,
      matchRule: "忽略大小写和所有空格；其他字符必须一致；日本站同时搜索并匹配 K/MP 等价分辨率",
      siteCount: sites.length,
      matchedCount: results.filter((item) => item.status === "matched").length,
      notFoundCount: results.filter((item) => item.status === "not-found").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  function removeTemporaryFile(filePath) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }

  function parseExpectedLanguagePackageFingerprints(value) {
    if (!value) return {};
    if (typeof value === "object") return value;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      throw new Error("语言包预览指纹格式不正确，请重新预览。");
    }
  }

  const parseExpectedCopySourceFingerprints = parseExpectedLanguagePackageFingerprints;

  async function checkPublishingLanguageDependencies(
    session, target, parsedDatasheet, logs, cache, forceOverwriteExisting = false
  ) {
    const checks = [];
    for (const dependency of parsedDatasheet?.dependencies || []) {
      const cacheKey = `${target.site.siteCode}\n${normalize(dependency.productName).toLowerCase()}`;
      let exists = cache?.get(cacheKey);
      if (exists === undefined) {
        const result = await productExistsInCurrentSite(
          session.page, dependency.productName, logs
        );
        exists = result.exists === true;
        cache?.set(cacheKey, exists);
      }
      logLine(logs, `${target.site.name} 语言包依赖 ${dependency.productName}：`
        + `${exists ? "后台产品已存在" : "后台产品不存在"}；`
        + `后续 ${dependency.keys.length} 个字段${forceOverwriteExisting
          ? "按 Datasheet 强制覆盖已有译文"
          : "只填空译文或追加缺失字段，非空译文不覆盖"}。`);
      checks.push({ productName: dependency.productName, exists,
        markerRow: dependency.markerRow, fieldCount: dependency.keys.length });
    }
    return checks;
  }

  async function prepareLanguagePackage(session, target, parsedDatasheet, logs, options = {}) {
    const dependencyChecks = options.publishing
      ? await checkPublishingLanguageDependencies(
          session, target, parsedDatasheet, logs, options.sharedDependencyChecks,
          options.forceOverwriteExisting
      ) : [];
    const translationHeader = resolveDatasheetLanguage(
      parsedDatasheet,
      target,
      SITE_LANGUAGE_NEEDLES
    );
    let activeDatasheet = parsedDatasheet;
    let redOnly = null;
    if (options.redOnlyLanguage && options.datasheetRedMarks) {
      const filtered = filterDatasheetRedRows(
        parsedDatasheet,
        options.datasheetRedMarks,
        translationHeader
      );
      activeDatasheet = filtered.filteredDatasheet;
      redOnly = {
        enabled: true,
        matchedRows: filtered.matchedRows,
        skippedUnmarkedCount: filtered.skippedUnmarkedCount,
        totalRedCellsInSheet: filtered.totalRedCellsInSheet
      };
      if (!activeDatasheet.rows.length) {
        logLine(
          logs,
          `${target.site.name} 仅修订标红模式：Datasheet 中“${translationHeader}”与字段列均未标红，跳过语言包修改。`
        );
        return {
          downloaded: { langCode: "" },
          packageInfo: { contentFingerprint: "red-only-empty" },
          plan: {
            translationHeader,
            safe: true,
            requestedCount: 0,
            matchedFieldCount: 0,
            changedCellCount: 0,
            unchangedCellCount: 0,
            skippedBlankCount: 0,
            preservedExistingCount: 0,
            preservedExisting: [],
            missing: [],
            newFields: [],
            sourceMismatches: [],
            sourceChangedCellCount: 0,
            sourceUpdates: [],
            inputWarnings: [],
            skippedBlank: [],
            updates: [],
            redOnly
          },
          translationHeader,
          dependencyChecks,
          activeDatasheet,
          redOnly
        };
      }
      logLine(
        logs,
        `${target.site.name} 仅修订标红模式：命中 ${filtered.matchedRows.length} 个标红字段，跳过 ${filtered.skippedUnmarkedCount} 个未标红字段。`
      );
    }
    const cacheKey = `${target.site.siteCode}\n${translationHeader}`;
    const cached = options.sharedLanguagePackages?.get(cacheKey);
    if (cached) {
      const plan = options.publishing
        ? planPublishingLanguagePackageUpdates(cached.packageInfo, activeDatasheet, translationHeader, {
            forceOverwriteExisting: options.forceOverwriteExisting
          })
        : planLanguagePackageUpdates(cached.packageInfo, activeDatasheet, translationHeader);
      if (redOnly) plan.redOnly = redOnly;
      if (options.publishing) assertPlanPreservesSheet(cached.packageInfo, plan, "Sheet1");
      logLine(logs, `${target.site.name} 复用本批次已下载的语言包，合并当前产品译文。`);
      return {
        downloaded: { langCode: cached.langCode },
        packageInfo: cached.packageInfo,
        plan,
        translationHeader,
        dependencyChecks,
        activeDatasheet,
        redOnly
      };
    }
    const downloaded = await languagePackageFeature.downloadCurrentLanguagePackageForPage(
      session.page,
      target.site,
      logs,
      translationHeader
    );
    try {
      const packageInfo = readLanguagePackage(downloaded.filePath, downloaded.langCode);
      const plan = options.publishing
        ? planPublishingLanguagePackageUpdates(packageInfo, activeDatasheet, translationHeader, {
            forceOverwriteExisting: options.forceOverwriteExisting
          })
        : planLanguagePackageUpdates(packageInfo, activeDatasheet, translationHeader);
      if (redOnly) plan.redOnly = redOnly;
      if (options.publishing) assertPlanPreservesSheet(packageInfo, plan, "Sheet1");
      options.sharedLanguagePackages?.set(cacheKey, {
        packageInfo,
        langCode: downloaded.langCode
      });
      logLine(
        logs,
        `${target.site.name} 使用 Datasheet 译文列“${translationHeader}”：`
        + `语言包第 3 列字段名匹配 `
        + `${plan.matchedFieldCount} 个，第 5 列待写入 ${plan.changedCellCount + plan.newFields.length} 个，`
        + `已有译文保留 ${plan.preservedExistingCount} 个。`
      );
      return { downloaded, packageInfo, plan, translationHeader, dependencyChecks, activeDatasheet, redOnly };
    } catch (error) {
      removeTemporaryFile(downloaded.filePath);
      throw error;
    }
  }

  async function verifyLanguagePackageUpload(page, site, entries, logs, expectedSnapshot = null) {
    const headers = [...new Set(entries.map((entry) => entry.translationHeader))];
    if (headers.length !== 1) {
      throw new Error(`${site.name} 同一批次匹配到多个语言包译文列，已停止回读。`);
    }
    return retryProductReadback(
      async () => {
        const downloaded = await languagePackageFeature.downloadCurrentLanguagePackageForPage(
          page,
          site,
          logs,
          headers[0]
        );
        try {
          const packageInfo = readLanguagePackage(downloaded.filePath, downloaded.langCode);
          if (expectedSnapshot) {
            return languagePackageKeySnapshot(packageInfo, Object.keys(expectedSnapshot));
          }
          return entries.map((entry) => {
            const plan = planLanguagePackageUpdates(
              packageInfo,
              entry.parsed,
              entry.translationHeader
            );
            assertSafePlan(plan);
            return { ...entry, plan };
          });
        } finally {
          removeTemporaryFile(downloaded.filePath);
        }
      },
      (plans) => expectedSnapshot
        ? {
            passed: Object.keys(expectedSnapshot).every((key) =>
              JSON.stringify(plans[key]) === JSON.stringify(expectedSnapshot[key])),
            mismatchedKeys: Object.keys(expectedSnapshot).filter((key) =>
              JSON.stringify(plans[key]) !== JSON.stringify(expectedSnapshot[key]))
          }
        : {
            passed: plans.every((entry) => entry.plan.changedCellCount === 0),
            plans
          },
      {
        wait: (delayMs) => page.waitForTimeout(delayMs),
        onRetry: (attempt) => logLine(
          logs,
          `上传后第 ${attempt} 次回读仍是旧语言包，等待后台同步后重试（不会重复上传）。`
        )
      }
    );
  }

  async function preview(body, excelFile, languageDatasheetFile, logs, options = {}) {
    const publishing = options.publishing === true;
    const bindProductSupport = publishing && productSupportBindingEnabled(body);
    const forceOverwriteExisting = publishing && isForceTranslationOverwrite(body);
    const redOnlyLanguage = !publishing && isRedOnlyLanguage(body);
    const redOnlySpec = !publishing && isRedOnlySpec(body);
    const skipReadbackVerification = isSkipReadbackVerification(body);
    const publishingLanguageRules = usesPublishingLanguageRules(body, publishing);
    const specificationLanguageOnly = !publishing && isSpecificationLanguageOnly(body);
    const specificationOnly = !publishing && isSpecificationOnly(body);
    const languagePackageOnly = !publishing && isLanguagePackageOnly(body);
    const targetOnly = specificationLanguageOnly || specificationOnly || languagePackageOnly;
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    const request = validateRevisionRequest(body, sites, {
      ignoreSourceSite: publishing || targetOnly
    });
    const parsedWorkbook = excelFile ? parseSpecificationWorkbook(excelFile.path) : null;
    const parsedDatasheet = languageDatasheetFile
      ? parseLanguageDatasheet(languageDatasheetFile.path, { includeSourceAsEnglish: publishing })
      : null;
    const specRedMarks = redOnlySpec && excelFile && !languagePackageOnly
      ? extractRedMarksFromWorkbook(excelFile.path)
      : null;
    const datasheetRedMarks = redOnlyLanguage && languageDatasheetFile && !specificationOnly
      ? extractRedMarksFromWorkbook(languageDatasheetFile.path)
      : null;
    const source = publishing || targetOnly
      ? null
      : await readSource(request, body, logs);
    const results = [];
    logLine(logs, `开始批量预览 ${request.targets.length} 个目标站点。`);

    for (const target of request.targets) {
      let languagePackage = null;
      let productSupport = null;
      const warnings = [];
      const targetProductName = publishingProductNameForSite(
        request.productName,
        target.site.siteCode
      );
      try {
        const session = await prepareSiteSession(target.site, body, logs);
        let targetSource = source;
        let current = null;
        let copySource = null;
        let copyRequired = publishing;
        let activeProductName = request.productName;
        let productNameChanged = publishing && targetProductName !== request.productName;
        let detailChanged = true;
        let specificationChanged = true;
        let descriptionChanged = true;
        if (publishing) {
          let existing = await productExistsInCurrentSite(
            session.page,
            targetProductName,
            logs
          );
          if (!existing.exists && targetProductName !== request.productName) {
            existing = await productExistsInCurrentSite(
              session.page,
              request.productName,
              logs
            );
            if (existing.exists) activeProductName = request.productName;
          } else if (existing.exists) {
            activeProductName = targetProductName;
          }
          if (existing.exists) {
            copyRequired = false;
            productNameChanged = activeProductName !== targetProductName;
            current = await readProductSnapshot(session.page, activeProductName, logs);
            targetSource = {
              snapshot: current,
              image: extractSpecificationImage(current.detail.specifications)
            };
            logLine(logs, `${target.site.name} 已存在 ${activeProductName}，跳过国际站复制，只预览产品名称 / Specification / Product Description / 语言包更新。`);
          } else {
            await session.page.goto(LEGACY_INT_GOODS_URL, {
              waitUntil: "domcontentloaded",
              timeout: 60000
            });
            await session.page.waitForTimeout(1200);
            copySource = await findInternationalProduct(
              session.page,
              request.productName,
              logs
            );
            targetSource = internationalListSource(request.productName, copySource);
            logLine(
              logs,
              `已锁定国际产品复制源：${request.productName} / goods_id=${copySource.goodsId}；`
              + "完整 Detail 将在提交复制后从目标站产品回读。"
            );
            copySource = {
              ...copySource,
              sourceFingerprint: targetSource.fingerprint,
              overviewLength: targetSource.snapshot.detail.overview.length,
              specificationLength: targetSource.snapshot.detail.specifications.length,
              image: targetSource.image
            };
          }
        } else {
          current = await readProductSnapshot(
            session.page, request.productName, logs, "", { requireSpecifications: !languagePackageOnly }
          );
          if (targetOnly) {
            targetSource = {
              snapshot: current,
              image: extractSpecificationImage(current.detail.specifications)
            };
          }
        }
        const desired = languagePackageOnly
          ? {
              language: { header: "", title: current.detail.specificationsFieldName },
              specifications: current.detail.specifications,
              productDescription: { description: current.productDescription, translationHeader: "", inherited: true }
            }
          : buildTargetRevision(
              parsedWorkbook,
              parsedDatasheet,
              target,
              targetSource,
              {
                fallbackDescription: specificationOnly
                  ? current.productDescription
                  : publishing
                    ? targetSource.snapshot.productDescription
                    : current.productDescription,
                currentDescription: current?.productDescription,
                tolerant: publishing || specificationOnly,
                skipProductDescription: specificationOnly,
                redOnlySpec,
                specRedMarks
              }
            );
        if (desired.specFormulaWarnings?.length) {
          warnings.push(...desired.specFormulaWarnings);
        }
        if (desired.productDescription.warning) {
          warnings.push({
            type: "product-description",
            productName: request.productName,
            message: desired.productDescription.warning
          });
        }
        const currentSpecificationFieldName = copyRequired
          ? targetSource.snapshot.detail.specificationsFieldName
          : current.detail.specificationsFieldName;
        const desiredSpecificationFieldName = languagePackageOnly
          ? currentSpecificationFieldName
          : desired.language.title;
        const specificationFieldNameChanged = !languagePackageOnly
          && normalize(currentSpecificationFieldName) !== normalize(desiredSpecificationFieldName);
        if (copyRequired) {
          detailChanged = false;
          specificationChanged = !languagePackageOnly
            && (targetSource.snapshot.detail.specifications !== desired.specifications
              || specificationFieldNameChanged);
          descriptionChanged = !specificationOnly && !languagePackageOnly
            && !desired.productDescription.inherited;
        } else {
          detailChanged = targetOnly
            ? false
            : current.detail.overview !== targetSource.snapshot.detail.overview;
          specificationChanged = !languagePackageOnly
            && (current.detail.specifications !== desired.specifications
              || specificationFieldNameChanged);
          descriptionChanged = !specificationOnly && !languagePackageOnly
            && current.productDescription !== effectiveProductDescriptionForScope(
              specificationLanguageOnly,
              current.productDescription,
              desired.productDescription
            );
        }
        if (publishing && !copyRequired) detailChanged = false;
        if (!specificationOnly) {
          languagePackage = await prepareLanguagePackage(
            session,
            target,
            parsedDatasheet,
            logs,
            { publishing: publishingLanguageRules, sharedLanguagePackages: options.sharedLanguagePackages,
              sharedDependencyChecks: options.sharedDependencyChecks, forceOverwriteExisting,
              redOnlyLanguage, datasheetRedMarks }
          );
        }
        const languagePackageSummary = languagePackage
          ? summarizeLanguagePackagePlan(languagePackage.plan)
          : null;
        const languagePackageChanged = Boolean(languagePackage
          && (languagePackage.plan.changedCellCount
            || (publishingLanguageRules && languagePackage.plan.newFields.length)));
        if (bindProductSupport) {
          try {
            productSupport = await productSupportBindingFeature.plan(session.page, {
              productName: request.productName,
              targetProductName,
              cache: options.sharedSupportCatalogs,
              cacheKey: target.site.siteCode
            });
            if (!["ready", "no-change"].includes(productSupport.status)) {
              warnings.push({ type: "product-support", message: productSupport.message });
            }
          } catch (error) {
            if (error?.code === "TASK_CANCELLED") throw error;
            productSupport = { status: "failed", message: error?.message || String(error) };
            warnings.push({ type: "product-support", message: productSupport.message });
          }
        }
        results.push({
          status: revisionPreviewStatus({
            publishing,
            copyRequired,
            detailChanged,
            specificationChanged,
            descriptionChanged,
            languagePackageChanged,
            productNameChanged,
            productSupportChanged: productSupport?.status === "ready"
          }),
          site: target.site,
          authenticatedIdentity: session.authenticatedIdentity,
          goodsId: current?.goodsId || "",
          ...(specificationOnly ? { fingerprint: specificationRevisionFingerprint(current) } : {}),
          editUrl: current?.editUrl || "",
          copyRequired,
          targetProductName,
          productNameChanged,
          copySource,
          localeHeader: desired.language.header,
          detailChanged,
          specificationChanged,
          specificationTextMatches: current
            ? specificationVisibleContent(current.detail.specifications)
              === specificationVisibleContent(desired.specifications)
            : null,
          specificationFieldNameChanged,
          currentSpecificationFieldName,
          desiredSpecificationFieldName,
          specRedOnly: desired.specRedOnly || null,
          descriptionChanged,
          currentProductDescription: current?.productDescription || "",
          desiredProductDescription: desired.productDescription.description,
          productDescriptionHeader: desired.productDescription.translationHeader,
          overviewChanges: detailChanged ? overviewChanges(current.detail.overview, targetSource.snapshot.detail.overview) : [],
          specificationChanges: specificationChanged
            ? overviewChanges((current || targetSource.snapshot).detail.specifications, desired.specifications) : [],
          currentOverviewLength: current?.detail.overview.length || 0,
          desiredOverviewLength: targetSource.snapshot.detail.overview.length,
          currentSpecificationLength: current?.detail.specifications.length || 0,
          desiredSpecificationLength: desired.specifications.length,
          languagePackage: languagePackage ? {
            ...languagePackageSummary,
            dependencyChecks: languagePackage.dependencyChecks,
            langCode: languagePackage.downloaded.langCode,
            sourceFingerprint: languagePackage.packageInfo.contentFingerprint
          } : null,
          productSupport,
          warnings
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({
          status: "failed",
          site: target.site,
          targetProductName,
          localeHeader: target.localeHeader,
          error: error?.message || String(error)
        });
      } finally {
        removeTemporaryFile(languagePackage?.downloaded?.filePath);
      }
    }

    return {
      mode: publishing ? "product-publishing-preview" : "product-revision-sync-preview",
      forceTranslationOverwrite: forceOverwriteExisting,
      redOnlyLanguage,
      redOnlySpec,
      skipReadbackVerification,
      bindProductSupport,
      productName: request.productName,
      updateScope: normalize(body?.updateScope),
      source: publishing || targetOnly ? null : {
        site: request.sourceSite,
        goodsId: source.snapshot.goodsId,
        editUrl: source.snapshot.editUrl,
        authenticatedIdentity: source.session.authenticatedIdentity,
        overviewLength: source.snapshot.detail.overview.length,
        specificationLength: source.snapshot.detail.specifications.length,
        productDescription: source.snapshot.productDescription,
        image: source.image,
        fingerprint: source.fingerprint
      },
      workbook: parsedWorkbook ? {
        sheetName: parsedWorkbook.sheetName,
        fingerprint: parsedWorkbook.fingerprint,
        languages: parsedWorkbook.languages.map((language) => language.header)
      } : null,
      languageDatasheet: parsedDatasheet ? {
        sheetName: parsedDatasheet.sheetName,
        fingerprint: parsedDatasheet.fingerprint,
        languages: parsedDatasheet.headers,
        fieldCount: parsedDatasheet.rows.length
      } : null,
      targetCount: results.length,
      readyCount: results.filter((result) => result.status === "ready").length,
      noChangeCount: results.filter((result) => result.status === "no-change").length,
      failedCount: results.filter((result) => result.status === "failed").length,
      results
    };
  }

  async function submitPublishingLanguagePackageBatch(body, datasheetFiles, expectedFingerprints, logs) {
    const forceOverwriteExisting = isForceTranslationOverwrite(body);
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    const batchProductName = normalize(datasheetFiles?.[0]?.productName);
    const request = validateRevisionRequest(
      { ...(body || {}), productName: batchProductName },
      sites,
      { ignoreSourceSite: true }
    );
    const parsedDatasheets = datasheetFiles.map((entry) => ({
      productName: entry.productName,
      parsed: parseLanguageDatasheet(entry.file.path, { includeSourceAsEnglish: true })
    }));
    const expectedBatchPreviews = JSON.parse(String(body?.expectedBatchPreviews || "{}"));
    const results = [];
    const dependencyChecksCache = new Map();
    logLine(logs, `开始合并 ${parsedDatasheets.length} 个产品的语言包译文。`);

    for (const target of request.targets) {
      let downloaded = null;
      let generated = null;
      const warnings = [];
      const eligibleEntries = parsedDatasheets.filter((entry) =>
        (expectedBatchPreviews[entry.productName]?.results || []).some((item) =>
          item.site?.siteCode === target.site.siteCode
          && ["ready", "no-change"].includes(item.status)));
      if (!eligibleEntries.length) {
        logLine(logs, `${target.site.name} 没有通过预览的产品，跳过语言包及产品操作。`);
        results.push({ status: "skipped", site: target.site, warnings: [] });
        continue;
      }
      try {
        const targetDatasheets = eligibleEntries.map((entry) => ({
          ...entry,
          translationHeader: resolveDatasheetLanguage(
            entry.parsed,
            target,
            SITE_LANGUAGE_NEEDLES
          )
        }));
        const session = await prepareSiteSession(target.site, body, logs);
        for (const entry of targetDatasheets) {
          await checkPublishingLanguageDependencies(
            session, target, entry.parsed, logs, dependencyChecksCache, forceOverwriteExisting
          );
        }
        const targetHeaders = [...new Set(
          targetDatasheets.map((entry) => entry.translationHeader)
        )];
        if (targetHeaders.length !== 1) {
          throw new Error(`${target.site.name} 同一批次匹配到多个语言包译文列，已停止上传。`);
        }
        downloaded = await languagePackageFeature.downloadCurrentLanguagePackageForPage(
          session.page,
          target.site,
          logs,
          targetHeaders[0]
        );
        let packageInfo = readLanguagePackage(downloaded.filePath, downloaded.langCode);
        const expected = normalize(expectedFingerprints?.[target.site.siteCode]);
        if (!expected || expected !== packageInfo.contentFingerprint) {
          throw new Error(`${target.site.name} 当前语言包在预览后发生变化，请重新预览。`);
        }

        let changedCellCount = 0;
        const changeCounts = { filled: 0, replaced: 0, normalized: 0, added: 0 };
        let preservedExistingCount = 0;
        const preservedExisting = [];
        const verificationInputs = [];
        for (const entry of targetDatasheets) {
          try {
            const plan = planPublishingLanguagePackageUpdates(
              packageInfo, entry.parsed, entry.translationHeader, { forceOverwriteExisting }
            );
            assertSafePlan(plan);
            assertPlanPreservesSheet(packageInfo, plan, "Sheet1");
            warnings.push(...languagePackageInputWarnings(plan, entry.productName, true));
            changedCellCount += plan.changedCellCount + plan.newFields.length;
            preservedExistingCount += plan.preservedExistingCount;
            const summary = summarizeLanguagePackagePlan(plan);
            for (const key of Object.keys(changeCounts)) changeCounts[key] += summary.changeCounts[key];
            preservedExisting.push(...summary.preservedExisting
              .map((item) => ({ ...item, productName: entry.productName,
                language: entry.translationHeader })));
            verificationInputs.push(entry);
            logLine(
              logs,
              `${target.site.name} 合并 ${entry.productName}：待写入 ${plan.changedCellCount + plan.newFields.length} 个，`
              + `已有译文保留 ${plan.preservedExistingCount} 个。`
            );
            if (!plan.changedCellCount && !plan.newFields.length) continue;
            const outputPath = path.resolve(
              "runtime",
              "language-package-revision",
              `${Date.now()}-${target.site.siteCode}-batch-${verificationInputs.length}.xlsx`
            );
            const nextGenerated = writeUpdatedLanguagePackage(packageInfo, plan, outputPath, {
              preserveSheets: ["Sheet1"]
            });
            if (generated) removeTemporaryFile(generated.filePath);
            generated = nextGenerated;
            packageInfo = readLanguagePackage(generated.filePath, downloaded.langCode);
          } catch (error) {
            if (error?.code === "TASK_CANCELLED") throw error;
            throw new Error(`${entry.productName} 语言数据预检失败：${error?.message || String(error)}`);
          }
        }

        if (generated) {
          const keys = [...new Set(verificationInputs.flatMap((entry) => entry.parsed.rows
            .filter((row) => row.key && normalize(row.translations[entry.translationHeader]))
            .map((row) => row.key)))];
          const expectedSnapshot = languagePackageKeySnapshot(packageInfo, keys);
          await languagePackageFeature.uploadLanguagePackageForPage(
            session.page,
            { ...generated, langCode: downloaded.langCode },
            logs
          );
          const readback = await verifyLanguagePackageUpload(
            session.page,
            target.site,
            verificationInputs,
            logs,
            expectedSnapshot
          );
          if (!readback.verification.passed) {
            throw new Error(`${target.site.name} 语言包上传后回读不一致：`
              + readback.verification.mismatchedKeys.slice(0, 10).join("、"));
          }
        }
        logLine(logs, generated
          ? `${target.site.name} 批量语言包已一次上传并回读核验通过；预检警告 ${warnings.length} 个。`
          : `${target.site.name} 语言包没有需要${forceOverwriteExisting ? "覆盖" : "填空"}的译文；预检警告 ${warnings.length} 个。`);
        results.push({ status: "completed", site: target.site, changedCellCount, changeCounts,
          preservedExistingCount, preservedExisting, warnings });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        const message = `${target.site.name} 语言包处理失败，已停止该站点产品上架：${error?.message || String(error)}`;
        logLine(logs, message);
        results.push({
          status: "failed",
          site: target.site,
          warnings: [{ type: "language-package", message }]
        });
      } finally {
        removeTemporaryFile(downloaded?.filePath);
        removeTemporaryFile(generated?.filePath);
      }
    }
    return {
      forceTranslationOverwrite: forceOverwriteExisting,
      results,
      warnings: results.flatMap((item) => item.warnings || [])
    };
  }

  async function submit(body, excelFile, languageDatasheetFile, logs, options = {}) {
    const publishing = options.publishing === true;
    const forceOverwriteExisting = publishing && isForceTranslationOverwrite(body);
    const redOnlyLanguage = !publishing && isRedOnlyLanguage(body);
    const redOnlySpec = !publishing && isRedOnlySpec(body);
    const skipReadbackVerification = isSkipReadbackVerification(body);
    const publishingLanguageRules = usesPublishingLanguageRules(body, publishing);
    const skipLanguagePackage = options.skipLanguagePackage === true;
    const specificationLanguageOnly = !publishing && isSpecificationLanguageOnly(body);
    const specificationOnly = !publishing && isSpecificationOnly(body);
    const languagePackageOnly = !publishing && isLanguagePackageOnly(body);
    const targetOnly = specificationLanguageOnly || specificationOnly || languagePackageOnly;
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    const request = validateRevisionRequest(body, sites, {
      ignoreSourceSite: publishing || targetOnly
    });
    const parsedWorkbook = excelFile ? parseSpecificationWorkbook(excelFile.path) : null;
    const parsedDatasheet = languageDatasheetFile
      ? parseLanguageDatasheet(languageDatasheetFile.path, { includeSourceAsEnglish: publishing })
      : null;
    const specRedMarks = redOnlySpec && excelFile && !languagePackageOnly
      ? extractRedMarksFromWorkbook(excelFile.path)
      : null;
    const datasheetRedMarks = redOnlyLanguage && languageDatasheetFile && !specificationOnly
      ? extractRedMarksFromWorkbook(languageDatasheetFile.path)
      : null;
    const expectedWorkbookFingerprint = normalize(body?.expectedWorkbookFingerprint);
    if (parsedWorkbook && (!expectedWorkbookFingerprint
      || expectedWorkbookFingerprint !== parsedWorkbook.fingerprint)) {
      throw new Error("Specification Excel 与预览时不一致，请重新预览。");
    }
    const expectedLanguageDatasheetFingerprint = normalize(
      body?.expectedLanguageDatasheetFingerprint
    );
    if (parsedDatasheet && (!expectedLanguageDatasheetFingerprint
      || expectedLanguageDatasheetFingerprint !== parsedDatasheet.fingerprint)) {
      throw new Error("语言包 Datasheet 与预览时不一致，请重新预览。");
    }
    const expectedLanguagePackageFingerprints =
      parseExpectedLanguagePackageFingerprints(
        body?.expectedLanguagePackageFingerprints
      );
    const source = publishing || targetOnly
      ? null
      : await readSource(request, body, logs);
    if (!publishing && !targetOnly) {
      const expectedSourceFingerprint = normalize(body?.expectedSourceFingerprint);
      if (!expectedSourceFingerprint || expectedSourceFingerprint !== source.fingerprint) {
        throw new Error("国际站产品 Detail 在预览后发生变化，请重新预览。");
      }
    }
    const expectedCopySourceFingerprints = parseExpectedCopySourceFingerprints(
      body?.expectedCopySourceFingerprints
    );

    const results = [];
    logLine(logs, `开始批量执行 ${request.targets.length} 个目标站点。`);
    for (const target of request.targets) {
      logLine(logs, `同步目标站点：${target.site.name} (${target.site.siteCode})`);
      let languagePackage = null;
      let generatedPackage = null;
      const components = {
        copy: publishing ? "pending" : "not-required",
        productName: publishing ? "pending" : "not-required",
        detail: "pending",
        specification: "pending",
        description: "pending",
        languagePackage: "pending",
        productSupport: publishing
          ? (productSupportBindingEnabled(body) ? "pending" : "not-requested")
          : "not-required"
      };
      const warnings = [];
      const targetProductName = publishingProductNameForSite(
        request.productName,
        target.site.siteCode
      );
      try {
        const session = await prepareSiteSession(target.site, body, logs);
        if (publishing && !skipLanguagePackage) {
          languagePackage = await prepareLanguagePackage(
            session, target, parsedDatasheet, logs, { publishing: true, forceOverwriteExisting }
          );
          const expectedPackageFingerprint = normalize(
            expectedLanguagePackageFingerprints[target.site.siteCode]
          );
          if (!expectedPackageFingerprint
            || expectedPackageFingerprint !== languagePackage.packageInfo.contentFingerprint) {
            throw new Error(`${target.site.name} 当前语言包在预览后发生变化，请重新预览。`);
          }
          assertSafePlan(languagePackage.plan);
          warnings.push(...languagePackageInputWarnings(languagePackage.plan, request.productName, true));
          logLine(logs, `${target.site.name} 上架语言包预检通过，开始产品操作。`);
        }
        let targetSource = source;
        let copy = null;
        let before = null;
        let copyRequired = publishing;
        let activeProductName = request.productName;
        if (publishing) {
          let existing = await productExistsInCurrentSite(
            session.page,
            targetProductName,
            logs
          );
          if (!existing.exists && targetProductName !== request.productName) {
            existing = await productExistsInCurrentSite(
              session.page,
              request.productName,
              logs
            );
            if (existing.exists) activeProductName = request.productName;
          } else if (existing.exists) {
            activeProductName = targetProductName;
          }
          if (existing.exists) {
            copyRequired = false;
            components.copy = "not-required-existing";
            before = await readProductSnapshot(session.page, activeProductName, logs);
            targetSource = {
              snapshot: before,
              image: extractSpecificationImage(before.detail.specifications)
            };
            logLine(logs, `${target.site.name} 已存在 ${activeProductName}，跳过国际站复制，直接更新产品名称 / Specification / Product Description / 语言包。`);
          } else {
            await session.page.goto(LEGACY_INT_GOODS_URL, {
              waitUntil: "domcontentloaded",
              timeout: 60000
            });
            await session.page.waitForTimeout(1200);
            const copySource = await findInternationalProduct(
              session.page,
              request.productName,
              logs
            );
            targetSource = internationalListSource(request.productName, copySource);
            const expectedCopySourceFingerprint = normalize(
              expectedCopySourceFingerprints[target.site.siteCode]
            );
            if (!expectedCopySourceFingerprint
              || expectedCopySourceFingerprint !== targetSource.fingerprint) {
              throw new Error(
                `${target.site.name} 国际产品复制源在预览后发生变化，请重新预览。`
              );
            }
            await session.page.goto(LEGACY_INT_GOODS_URL, {
              waitUntil: "domcontentloaded",
              timeout: 60000
            });
            await session.page.waitForTimeout(1200);
            copy = await copyInternationalProduct(
              session.page,
              request.productName,
              logs,
              copySource
            );
            components.copy = "passed";
            activeProductName = copy.productName || request.productName;
            before = await readProductSnapshot(session.page, activeProductName, logs);
            const copiedImage = extractSpecificationImage(before.detail.specifications);
            if (!copiedImage.src) {
              logLine(logs, "复制后的目标产品 Specification 没有可用图片地址，目标规格将保持无图片状态。");
            }
            targetSource = {
              snapshot: before,
              image: copiedImage,
              fingerprint: targetSource.fingerprint
            };
          }
        }
        if (!before) {
          before = await readProductSnapshot(
            session.page, activeProductName, logs, "", { requireSpecifications: !languagePackageOnly }
          );
        }
        if (specificationOnly && body?.expectedSpecificationTargetFingerprints
          && body.expectedSpecificationTargetFingerprints[target.site.siteCode] !== specificationRevisionFingerprint(before)) {
          throw new Error(`${target.site.name} 的 Specification 在预览后发生变化，请重新预览。`);
        }
        if (targetOnly) {
          targetSource = {
            snapshot: before,
            image: extractSpecificationImage(before.detail.specifications)
          };
        }
        const desired = languagePackageOnly
          ? {
              language: { header: "", title: before.detail.specificationsFieldName },
              specifications: before.detail.specifications,
              productDescription: { description: before.productDescription, translationHeader: "", inherited: true }
            }
          : buildTargetRevision(
              parsedWorkbook,
              parsedDatasheet,
              target,
              targetSource,
              {
                fallbackDescription: before.productDescription,
                currentDescription: before.productDescription,
                tolerant: publishing || specificationOnly,
                skipProductDescription: specificationOnly,
                redOnlySpec,
                specRedMarks
              }
            );
        if (desired.specFormulaWarnings?.length) {
          warnings.push(...desired.specFormulaWarnings);
        }
        if (desired.productDescription.warning) {
          warnings.push({
            type: "product-description",
            productName: request.productName,
            message: desired.productDescription.warning
          });
        }
        const detailChanged = targetOnly || (publishing && !copyRequired)
          ? false
          : before.detail.overview !== targetSource.snapshot.detail.overview;
        const desiredSpecificationFieldName = languagePackageOnly
          ? before.detail.specificationsFieldName
          : desired.language.title;
        const specificationFieldNameChanged = !languagePackageOnly
          && normalize(before.detail.specificationsFieldName) !== normalize(desiredSpecificationFieldName);
        const specificationChanged = !languagePackageOnly
          && (before.detail.specifications !== desired.specifications
            || specificationFieldNameChanged);
        const expectedProductDescription = specificationOnly || languagePackageOnly
          ? before.productDescription
          : effectiveProductDescriptionForScope(
              specificationLanguageOnly,
              before.productDescription,
              desired.productDescription
            );
        const descriptionChanged = before.productDescription !== expectedProductDescription;
        const productNameChanged = publishing && activeProductName !== targetProductName;
        if (!publishing && !skipLanguagePackage && !specificationOnly) {
          languagePackage = await prepareLanguagePackage(
            session, target, parsedDatasheet, logs, { publishing: publishingLanguageRules, redOnlyLanguage, datasheetRedMarks }
          );
          const expectedPackageFingerprint = normalize(
            expectedLanguagePackageFingerprints[target.site.siteCode]
          );
          if (!expectedPackageFingerprint
            || expectedPackageFingerprint !== languagePackage.packageInfo.contentFingerprint) {
            throw new Error(`${target.site.name} 当前语言包在预览后发生变化，请重新预览。`);
          }
          assertSafePlan(languagePackage.plan);
          warnings.push(...languagePackageInputWarnings(
            languagePackage.plan, request.productName, publishingLanguageRules
          ));
        }
        const languagePackageChanged = Boolean(!skipLanguagePackage && !specificationOnly
          && languagePackage
          && (languagePackage.plan.changedCellCount
            || (publishingLanguageRules && languagePackage.plan.newFields.length)));
        if (!copyRequired && !productNameChanged && !detailChanged && !specificationChanged
          && !descriptionChanged && !languagePackageChanged && !productSupportBindingEnabled(body)) {
          components.detail = "no-change";
          components.specification = "no-change";
          components.description = "no-change";
          components.productName = "no-change";
          components.languagePackage = skipLanguagePackage
            ? "batch-passed"
            : warnings.some((item) => item.type === "language-package")
              ? "warning"
              : "no-change";
          results.push({
            status: "no-change",
            site: target.site,
            goodsId: before.goodsId,
            targetProductName,
            productNameChanged,
            localeHeader: desired.language.header,
            languagePackageHeader: languagePackage?.translationHeader || target.languagePackageHeader,
            languagePackage: languagePackage ? summarizeLanguagePackagePlan(languagePackage.plan) : null,
            productSupport: null,
            warnings,
            components
          });
          continue;
        }

        if (languagePackageChanged) {
          const outputDirectory = path.resolve(
            "runtime",
            "language-package-revision"
          );
          const outputPath = path.join(
            outputDirectory,
            `${Date.now()}-${target.site.siteCode}-${languagePackage.downloaded.langCode}.xlsx`
          );
          generatedPackage = writeUpdatedLanguagePackage(
            languagePackage.packageInfo,
            languagePackage.plan,
            outputPath,
            publishingLanguageRules ? { preserveSheets: ["Sheet1"] } : {}
          );
          logLine(
            logs,
            `${target.site.name} 新语言包已生成并回读通过：第 5 列覆盖 `
            + `${generatedPackage.verifiedCellCount} 个单元格。`
          );
        }

        let save = null;
        let after = before;
        if (productNameChanged || detailChanged || specificationChanged || descriptionChanged) {
          const overview = targetOnly
              ? before.detail.overview
              : targetSource.snapshot.detail.overview;
          await readProductSnapshot(session.page, activeProductName, logs);
          const saved = await saveProductContentAndVerify({
            page: session.page,
            productName: activeProductName,
            targetProductName,
            logs,
            overview,
            specifications: desired.specifications,
            productDescription: expectedProductDescription,
            currentSpecificationFieldName: before.detail.specificationsFieldName,
            nextSpecificationFieldName: desiredSpecificationFieldName,
            fillAdsProductTitle: !specificationOnly,
            goodsId: before.goodsId,
            skipReadbackVerification
          });
          save = saved.save;
          after = saved.after;
          const readback = saved.readback;
          const passedLabel = readback.skipped ? "passed-unverified" : "passed";
          const detailVerified = readback.verification.detail;
          const specificationVerified = readback.verification.specification
            && readback.verification.specificationName;
          const descriptionVerified = readback.verification.description;
          components.detail = detailChanged
            ? (detailVerified ? passedLabel : "failed")
            : "no-change";
          components.specification = specificationChanged
            ? (specificationVerified ? passedLabel : "failed")
            : "no-change";
          components.description = descriptionChanged
            ? (descriptionVerified ? passedLabel : "failed")
            : "no-change";
          components.productName = productNameChanged ? "passed" : "no-change";
        } else {
          components.detail = "no-change";
          components.specification = "no-change";
          components.description = "no-change";
          components.productName = "no-change";
        }

        let languagePackageUpload = null;
        if (languagePackageChanged) {
          languagePackageUpload = await languagePackageFeature.uploadLanguagePackageForPage(
            session.page,
            {
              ...generatedPackage,
              langCode: languagePackage.downloaded.langCode
            },
            logs
          );
          if (skipReadbackVerification) {
            components.languagePackage = warnings.length ? "warning" : "passed-unverified";
            logLine(logs, `${target.site.name} 语言包已上传（HTTP ${languagePackageUpload?.status || 200}），已按选项跳过回读核验。`);
          } else {
            const verifyDatasheet = languagePackage.activeDatasheet || parsedDatasheet;
            const expectedSnapshot = publishingLanguageRules
              ? languagePackageKeySnapshot(
                  readLanguagePackage(generatedPackage.filePath, languagePackage.downloaded.langCode),
                  verifyDatasheet.rows.filter((row) => row.key
                    && normalize(row.translations[languagePackage.translationHeader]))
                    .map((row) => row.key)
                )
              : null;
            const readback = await verifyLanguagePackageUpload(
              session.page,
              target.site,
              [{
                productName: request.productName,
                parsed: verifyDatasheet,
                translationHeader: languagePackage.translationHeader
              }],
              logs,
              expectedSnapshot
            );
            if (publishingLanguageRules && !readback.verification.passed) {
              throw new Error(`${target.site.name} 语言包上传后回读不一致：`
                + readback.verification.mismatchedKeys.slice(0, 10).join("、"));
            }
            if (!publishingLanguageRules) {
              const verificationPlan = readback.verification.plans[0].plan;
              if (verificationPlan.changedCellCount) {
                const readbackWarnings = languagePackageReadbackWarnings(
                  verificationPlan,
                  request.productName
                );
                warnings.push(...readbackWarnings);
                logLine(logs, `${target.site.name} 语言包回读警告：${readbackWarnings.map((item) => item.message).join("；")}`);
              }
            }
            components.languagePackage = warnings.length ? "warning" : "passed";
            logLine(
              logs,
              warnings.length
                ? `${target.site.name} 语言包已上传，回读警告不阻断后续执行。`
                : `${target.site.name} 语言包重新上传并再次下载核验通过。`
            );
          }
        } else {
          components.languagePackage = skipLanguagePackage
            ? "batch-passed"
            : warnings.some((item) => item.type === "language-package")
              ? "warning"
              : "no-change";
        }
        let productSupport = null;
        if (publishing && productSupportBindingEnabled(body)) {
          try {
            productSupport = await productSupportBindingFeature.bind(session.page, {
              productName: request.productName,
              targetProductName,
              logs
            });
            components.productSupport = productSupport.status === "completed"
              ? "passed"
              : productSupport.status === "no-change"
                ? "no-change"
                : "warning";
            if (!["completed", "no-change"].includes(productSupport.status)) {
              warnings.push({ type: "product-support", message: productSupport.message });
            }
          } catch (error) {
            if (error?.code === "TASK_CANCELLED") throw error;
            productSupport = { status: "failed", message: error?.message || String(error) };
            components.productSupport = "warning";
            warnings.push({ type: "product-support", message: productSupport.message });
            logLine(logs, `${target.site.name} Product Support 绑定警告：${productSupport.message}`);
          }
        }
        results.push({
          status: "completed",
          site: target.site,
          goodsId: after.goodsId,
          targetProductName,
          productNameChanged,
          editUrl: after.editUrl,
          localeHeader: desired.language.header,
          languagePackageHeader: languagePackage?.translationHeader || target.languagePackageHeader,
          detailChanged,
          specificationChanged,
          specificationFieldNameChanged,
          currentSpecificationFieldName: before.detail.specificationsFieldName,
          desiredSpecificationFieldName,
          descriptionChanged,
          productDescriptionHeader: desired.productDescription.translationHeader,
          languagePackageChanged,
          copy,
          save,
          languagePackageUpload,
          languagePackage: languagePackage ? summarizeLanguagePackagePlan(languagePackage.plan) : null,
          productSupport,
          warnings,
          components
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({
          status: "failed",
          site: target.site,
          targetProductName,
          localeHeader: target.localeHeader,
          languagePackageHeader: target.languagePackageHeader,
          components,
          error: error?.message || String(error)
        });
        logLine(
          logs,
          `${target.site.name} (${target.site.siteCode}) 同步失败：${error?.message || String(error)}`
        );
      } finally {
        removeTemporaryFile(languagePackage?.downloaded?.filePath);
        removeTemporaryFile(generatedPackage?.filePath);
      }
    }

    logLine(
      logs,
      `批量执行结束：成功 ${results.filter((result) => result.status === "completed").length}，`
      + `无需更新 ${results.filter((result) => result.status === "no-change").length}，`
      + `失败 ${results.filter((result) => result.status === "failed").length}。`
    );
    let launchingPlanSync = null;
    if (publishing && !skipLanguagePackage && isLaunchingPlanSyncEnabled(body) && launchingPlanPublishSync?.sync) {
      const syncItems = results
        .filter((item) => ["completed", "no-change"].includes(item.status))
        .map((item) => ({
          siteCode: item.site.siteCode,
          productName: item.targetProductName || request.productName
        }));
      launchingPlanSync = await launchingPlanPublishSync.sync(syncItems, logs);
    }
    return {
      mode: publishing ? "product-publishing-submit" : "product-revision-sync-submit",
      redOnlyLanguage,
      redOnlySpec,
      skipReadbackVerification,
      syncLaunchingPlan: publishing ? isLaunchingPlanSyncEnabled(body) : false,
      bindProductSupport: publishing && productSupportBindingEnabled(body),
      updateScope: normalize(body?.updateScope),
      productName: request.productName,
      sourceSite: request.sourceSite,
      targetCount: results.length,
      completedCount: results.filter((result) => result.status === "completed").length,
      noChangeCount: results.filter((result) => result.status === "no-change").length,
      failedCount: results.filter((result) => result.status === "failed").length,
      launchingPlanSync,
      results
    };
  }

  const previewPublishing = (body, excelFile, languageDatasheetFile, logs,
    sharedLanguagePackages, sharedDependencyChecks, sharedSupportCatalogs) =>
    preview(body, excelFile, languageDatasheetFile, logs, {
      publishing: true,
      sharedLanguagePackages,
      sharedDependencyChecks,
      sharedSupportCatalogs
    });
  const submitPublishing = (body, excelFile, languageDatasheetFile, logs) =>
    submit(body, excelFile, languageDatasheetFile, logs, { publishing: true });
  const submitPublishingWithoutLanguagePackage = (body, excelFile, languageDatasheetFile, logs) =>
    submit(body, excelFile, languageDatasheetFile, logs, {
      publishing: true,
      skipLanguagePackage: true
    });

  return {
    preview,
    submit,
    previewPublishing,
    submitPublishing,
    submitPublishingWithoutLanguagePackage,
    submitPublishingLanguagePackageBatch,
    previewDirectRevision,
    submitDirectRevision,
    searchBackendProducts,
    previewCommonRevision,
    submitCommonRevision,
    ...contentSync,
    ...specAiPatch,
    searchProductAvailability
  };
}

module.exports = {
  SITE_LANGUAGE_NEEDLES,
  SITE_SPECIFICATION_TITLES,
  SITE_SPECIFICATION_FIELD_TITLES,
  LEGACY_INT_GOODS_URL,
  specificationTitleForSite,
  specificationFieldTitleForSite,
  SPECIFICATION_DETAIL_FIELD_NAMES,
  normalizeDetailFieldName,
  findSpecificationDetailField,
  productSnapshotStabilitySignature,
  contentSyncFingerprint,
  contentSyncDifference,
  contentSyncCustomFieldChanges,
  normalizeProductAvailabilityName,
  buildProductAvailabilityQueries,
  japanProductAvailabilityNameVariants,
  buildProductAvailabilityQueriesForSite,
  productAvailabilityMatchNamesForSite,
  parseProductSearchResults,
  retryProductReadback,
  fillAdsAdditionalProductTitle,
  buildNewShopRevisionPayload,
  normalizeJapanPublishingProductName,
  publishingProductNameForSite,
  extractSpecificationImage,
  parseSpecificationWorkbook,
  resolveWorkbookLanguage,
  buildPcSpecificationHtml,
  specificationVisibleContent,
  normalizeSpecificationLayout,
  parseTargets,
  validateRevisionRequest,
  readDetailFromPcView,
  revisionPreviewStatus,
  isSpecificationLanguageOnly,
  isSpecificationOnly,
  isLanguagePackageOnly,
  isForceTranslationOverwrite,
  isRedOnlyLanguage,
  isRedOnlySpec,
  isSkipReadbackVerification,
  usesPublishingLanguageRules,
  effectiveProductDescriptionForScope,
  normalizeInternationalImageUrl,
  internationalListSource,
  resolveProductDescription,
  validateDirectRevision,
  applyContentOperations,
  applySpecificationOperations,
  buildCommonRevisionTargets,
  applyAutoSpecificationFieldName,
  createProductRevisionSyncFeature
};
