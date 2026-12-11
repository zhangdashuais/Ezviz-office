const fs = require("fs");
const os = require("os");
const path = require("path");
const childProcess = require("child_process");
const XLSX = require("xlsx");
const cheerio = require("cheerio");
const i18nRules = require("../../../办公软件/111/src/i18n-conversion-rules");
const { resolvePython } = require("./python-runtime");
const { singleLineCellText } = require("./spreadsheet-text");

const HTML_ROOT = "D:\\代码存放\\产品代码\\ezviz";
const PRODUCT_ROOT = "D:\\产品";
const DOWNLOADS_ROOT = "C:\\Users\\zhangtianle7\\Downloads";
const DEFAULT_TEMPLATE_PATH = "D:\\产品\\HB90 Dual 3K Kit\\upload\\HB90 Dual 3K Kit datasheet.xlsx";
const HEADER_STYLE_REFERENCE_PATH = "D:\\产品\\HB90f Triple Kit\\upload\\HB90f Triple Kit datasheet.xlsx";
const PATH_CONFIG_FILE = path.resolve(__dirname, "../../../runtime/local-i18n-paths.json");
const YELLOW = "FFFF00";
const ENGLISH_HEADER = "1_English (English-英文)";
const PATH_KEYS = ["htmlFile", "productFile", "globalFile", "templateFile", "outputDir", "outputFile"];

function text(value) {
  return String(value == null ? "" : value).replace(/\u00a0/g, " ").trim();
}

function token(value) {
  return text(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function workbookProductName(file, fallback) {
  return text(path.basename(file || "", path.extname(file || "")).replace(/[\s_-]+datasheet(?:[\s._-].*)?$/i, "")) || fallback;
}

function isListPlaceholder(key) {
  return /^(?:goods\.)?list$/i.test(text(key));
}

function copy(value) {
  return value ? JSON.parse(JSON.stringify(value)) : value;
}

function textNodeSourceRange(html, location) {
  if (!location) return null;
  const rawNode = html.slice(location.startOffset, location.endOffset);
  const leadingWhitespace = rawNode.match(/^\s*/u)?.[0].length || 0;
  const trailingWhitespace = rawNode.match(/\s*$/u)?.[0].length || 0;
  const start = location.startOffset + leadingWhitespace;
  const end = location.endOffset - trailingWhitespace;
  return start < end ? { start, end } : null;
}

function isProductNameOnlyText(value, productName) {
  const normalizeName = (input) => text(input).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const source = normalizeName(value);
  const parts = normalizeName(productName).split(" ").filter(Boolean);
  return parts.some((_part, index) => source === parts.slice(0, index + 1).join(" "));
}

function normalizePathDefaults(input = {}) {
  const result = {};
  PATH_KEYS.forEach((key) => {
    const value = text(input[key]);
    if (!value) return;
    if (!path.isAbsolute(value)) throw new Error(`${key} 必须填写绝对路径。`);
    if (key === "outputFile") {
      if (!/\.xlsx$/i.test(value)) throw new Error("outputFile 必须是 .xlsx 文件路径。");
    } else if (key !== "outputDir") {
      const allowed = key === "htmlFile" ? /\.html?$/i : /\.xlsx?$/i;
      if (!allowed.test(value)) throw new Error(`${key} 文件类型不正确。`);
      if (!fs.existsSync(value) || !fs.statSync(value).isFile()) throw new Error(`${key} 文件不存在：${value}`);
    }
    result[key] = path.normalize(value);
  });
  return result;
}

function readLocalI18nPathDefaults() {
  try {
    return normalizePathDefaults(JSON.parse(fs.readFileSync(PATH_CONFIG_FILE, "utf8")));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

function saveLocalI18nPathDefaults(input) {
  const config = normalizePathDefaults(input);
  fs.mkdirSync(path.dirname(PATH_CONFIG_FILE), { recursive: true });
  fs.writeFileSync(PATH_CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return config;
}

function configuredFile(value, fallback, label, extensionPattern) {
  const file = text(value);
  if (!file) return fallback();
  if (!path.isAbsolute(file) || !extensionPattern.test(file)) throw new Error(`${label}路径无效：${file}`);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`${label}不存在：${file}`);
  return path.normalize(file);
}

function cell(sheet, row, column) {
  return sheet[XLSX.utils.encode_cell({ r: row, c: column })];
}

function value(sheet, row, column) {
  return text(cell(sheet, row, column)?.v);
}

function latestGlobalPackage() {
  const files = fs.readdirSync(DOWNLOADS_ROOT, { withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => {
      const match = item.name.match(/^en-US\s*\((\d+)\)\.xlsx?$/i);
      return match ? { path: path.join(DOWNLOADS_ROOT, item.name), version: Number(match[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.version - a.version || fs.statSync(b.path).mtimeMs - fs.statSync(a.path).mtimeMs);
  if (!files.length) throw new Error(`未在 ${DOWNLOADS_ROOT} 找到 en-US (数字).xls/xlsx 总语言包。`);
  return files[0].path;
}

function findHtml(productName) {
  const wanted = token(productName);
  const files = [];
  const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).forEach((item) => {
    const full = path.join(folder, item.name);
    if (item.isDirectory()) return walk(full);
    if (/\.html?$/i.test(item.name)) files.push(full);
  });
  walk(HTML_ROOT);
  const candidates = files
    .map((file) => ({ path: file, name: path.basename(file), key: token(path.basename(file, path.extname(file))) }))
    .filter((item) => item.key === wanted || item.key.includes(wanted) || wanted.includes(item.key))
    .sort((a, b) => (a.key === wanted ? -1 : 0) - (b.key === wanted ? -1 : 0) || a.name.localeCompare(b.name));
  if (!candidates.length) throw new Error(`未在 ${HTML_ROOT} 找到与“${productName}”同名的 HTML 文件。`);
  return candidates[0].path;
}

function findProductWorkbook(productName, productRoot = PRODUCT_ROOT) {
  const root = path.join(productRoot, productName);
  if (!fs.existsSync(root)) return "";
  const files = [];
  const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return walk(full);
    if (/\.xlsx?$/i.test(entry.name) && !/^~\$/.test(entry.name)) files.push(full);
  });
  walk(root);
  const wanted = token(productName);
  const generatedOutputPrefix = `${productName} datasheet`.toLowerCase();
  const ranked = files.filter((file) => !path.basename(file).toLowerCase().startsWith(generatedOutputPrefix)).map((file) => {
    const name = path.basename(file, path.extname(file));
    const key = token(name);
    return {
      file,
      score: (/(^|_)datasheet($|_)/i.test(key) ? 100 : 0)
        + (key.includes(wanted) ? 20 : 0)
        - (file.toLowerCase().includes(`${path.sep}upload${path.sep}`) ? 1000 : 0)
        + fs.statSync(file).mtimeMs / 1e15
    };
  }).sort((a, b) => b.score - a.score);
  return ranked[0]?.file || "";
}

function parseGlobalPackage(file) {
  const workbook = XLSX.readFile(file, { cellText: true });
  const entries = new Map();
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.["!ref"]) return;
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    let keyColumn = -1;
    let englishSourceColumn = -1;
    let englishTranslationColumn = -1;
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      const header = value(sheet, range.s.r, column).toLowerCase();
      if (/single\s*word/.test(header)) keyColumn = column;
      if (/^en-us\b/.test(header) && /cannot be modified/.test(header)) englishSourceColumn = column;
      if (/^en-us\b/.test(header) && /need translation/.test(header)) englishTranslationColumn = column;
    }
    const englishColumn = englishSourceColumn >= 0 ? englishSourceColumn : englishTranslationColumn;
    if (keyColumn < 0 || englishColumn < 0) return;
    for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
      const key = value(sheet, row, keyColumn);
      if (key) entries.set(key.toLowerCase(), { key, source: value(sheet, row, englishColumn) });
    }
  });
  if (!entries.size) throw new Error("总语言包中未识别到 Single word 和 en-US 列。");
  return entries;
}

function parseProductDatasheet(file) {
  const workbook = XLSX.readFile(file, { cellStyles: true, cellText: true });
  const sheetName = workbook.SheetNames.find((name) => /datasheet/i.test(name)) || workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet?.["!ref"]) throw new Error("单产品 Excel 没有可读取的工作表。");
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  let headers = [];
  for (let column = range.s.c + 1; column <= range.e.c; column += 1) {
    const header = value(sheet, range.s.r, column);
    if (header) headers.push({ header, column });
  }
  if (!headers.length) throw new Error("单产品 Excel 未识别到 Datasheet 语种列。");
  const hasEnglishHeader = headers.some(({ header }) => /\benglish\b/i.test(header));
  if (!hasEnglishHeader) {
    const firstLanguageColumn = range.s.c + 1;
    const firstColumnValues = [];
    for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
      const source = value(sheet, row, firstLanguageColumn);
      if (source) firstColumnValues.push(source);
    }
    const englishValueCount = firstColumnValues.filter((source) => i18nRules.containsEnglishText(source)).length;
    const missingEnglishHeader = firstColumnValues.length > 0
      && englishValueCount / firstColumnValues.length >= 0.6;
    if (!missingEnglishHeader) {
      throw new Error("单产品 Excel 缺少 English 语种列，且无法确认首个语种列是否为英文原文。");
    }
    // Repair older generated files whose English values remained in column B while
    // the English header was omitted and all other language headers shifted left.
    headers = [
      { header: ENGLISH_HEADER, column: firstLanguageColumn },
      ...headers.map(({ header, column }) => ({ header, column: column + 1 }))
    ];
  }
  const rows = new Map();
  for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
    const key = value(sheet, row, range.s.c);
    if (!key) continue;
    rows.set(key.toLowerCase(), {
      key,
      values: Object.fromEntries(headers.map(({ header, column }) => [header, value(sheet, row, column)]))
    });
  }
  return { headers: headers.map((item) => item.header), rows };
}

function initializeProductData(productFile, templateFile) {
  const parsed = parseProductDatasheet(productFile || templateFile);
  return productFile ? parsed : { headers: parsed.headers, rows: new Map() };
}

function mergeGeneratedOutputHistory(productData, destination, productName, outputFile) {
  const prefix = `${productName} datasheet`.toLowerCase();
  const files = fs.readdirSync(destination, { withFileTypes: true })
    .filter((entry) => entry.isFile()
      && entry.name.toLowerCase().startsWith(prefix)
      && /\.xlsx?$/i.test(entry.name))
    .map((entry) => path.join(destination, entry.name))
    .filter((file) => path.resolve(file).toLowerCase() !== path.resolve(outputFile).toLowerCase())
    .sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  files.forEach((file) => {
    try {
      parseProductDatasheet(file).rows.forEach((entry, key) => productData.rows.set(key, entry));
    } catch {}
  });
}

function recoverRowsFromHtmlBackup(htmlFile, html, productName, productData, globalEntries = new Map()) {
  const extension = path.extname(htmlFile);
  const prefix = `${path.basename(htmlFile, extension)}.before-i18n-`;
  const backupFile = fs.readdirSync(path.dirname(htmlFile), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith(prefix) && entry.name.endsWith(extension))
    .map((entry) => path.join(path.dirname(htmlFile), entry.name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!backupFile) return;
  const collect = (sourceHtml) => {
    const $ = cheerio.load(sourceHtml);
    const nodes = [];
    $("body").find("*").addBack().contents().each((_index, node) => {
      if (node.type === "text" && !["script", "style", "noscript"].includes(node.parent?.name)) nodes.push(node.data);
    });
    return nodes;
  };
  const currentNodes = collect(html);
  const backupNodes = collect(fs.readFileSync(backupFile, "utf8"));
  if (currentNodes.length !== backupNodes.length) return;
  currentNodes.forEach((current, index) => {
    const match = String(current || "").match(/\{\{t\(\s*(?:['"]|&#39;)goods\.([^'"\s)]+)(?:['"]|&#39;)\s*\)\}\}/i);
    if (!match || productData.rows.has(match[1].toLowerCase())) return;
    const raw = text(backupNodes[index]);
    const oldToken = raw.match(/\{\{t\(\s*(?:['"]|&#39;)goods\.([^'"\s)]+)(?:['"]|&#39;)\s*\)\}\}/i);
    const recoveredSource = oldToken && globalEntries.get(oldToken[1].toLowerCase())?.source;
    const source = recoveredSource || i18nRules.extractTranslatableText(raw, productName);
    if (!source || isProductNameOnlyText(source, productName)) return;
    productData.rows.set(match[1].toLowerCase(), {
      key: match[1],
      values: { [productData.headers[0]]: source }
    });
  });
}

function extractHtmlKeys(html, entries, globalEntries = new Map()) {
  const candidates = new Set();
  const explicitTokens = new Map();
  const quoted = /["'`]([a-z][a-z0-9_]{2,})["'`]/gi;
  let match;
  while ((match = quoted.exec(html))) candidates.add(match[1].toLowerCase());
  const dotted = /\bgoods\.([a-z][a-z0-9_]{2,})\b/gi;
  while ((match = dotted.exec(html))) candidates.add(match[1].toLowerCase());
  const tokens = /\{\{t\(\s*(?:['"]|&#39;)goods\.([^'"\s)]+)(?:['"]|&#39;)\s*\)\}\}/gi;
  while ((match = tokens.exec(html))) {
    candidates.add(match[1].toLowerCase());
    explicitTokens.set(match[1].toLowerCase(), match[1]);
  }
  return [...candidates].map((key) => {
    const knownEntry = entries.get(key);
    if (knownEntry) return knownEntry;
    if (!explicitTokens.has(key)) return null;
    const totalPackageEntry = globalEntries.get(key);
    return {
      key: explicitTokens.get(key),
      source: totalPackageEntry?.source || ""
    };
  }).filter(Boolean);
}

function rekeyUnmatchedHtmlTokens(html, htmlKeys, referenceRows, productData, productKey, globalEntries, generatedRows) {
  const prefix = `${productKey.toUpperCase()}_`;
  const reserved = new Set([...productData.rows.keys(), ...globalEntries.keys(), ...generatedRows.map((entry) => entry.key.toLowerCase())]);
  const sourceKeys = new Map();
  [...generatedRows, ...htmlKeys.filter((entry) => entry.key.toUpperCase().startsWith(prefix))].forEach((entry) => {
    const source = i18nRules.normalize(entry.source);
    if (source && !referenceRows.has(entry.key.toLowerCase())) sourceKeys.set(source, entry.key);
  });
  const keyMap = new Map();
  const rows = [];
  let index = 0;
  htmlKeys.forEach((entry) => {
    const oldKey = entry.key.toLowerCase();
    if (isListPlaceholder(entry.key) || referenceRows.has(oldKey) || entry.key.toUpperCase().startsWith(prefix)) return;
    const source = i18nRules.normalize(entry.source);
    let key = source && sourceKeys.get(source);
    if (!key) {
      do { key = `${prefix}${++index}`; } while (reserved.has(key.toLowerCase()));
      reserved.add(key.toLowerCase());
      if (source) sourceKeys.set(source, key);
      rows.push({ key, source: entry.source });
    }
    keyMap.set(oldKey, key);
  });
  const token = /(\{\{t\(\s*(?:['"]|&#39;)goods\.)([^'"\s)]+?)((?:['"]|&#39;)\s*\)\}\})/gi;
  let replacementCount = 0;
  const updatedHtml = html.replace(token, (full, start, key, end) => {
    const replacement = keyMap.get(key.toLowerCase());
    if (!replacement) return full;
    replacementCount += 1;
    return `${start}${replacement}${end}`;
  });
  return { rows, keyMap, updatedHtml, replacementCount };
}

function extractNewProductRows(html, productName, productKey, productData, globalEntries, referenceRows = productData.rows) {
  const sourceEntries = [...referenceRows.values()].map((entry) => ({
    key: entry.key,
    source: entry.values[productData.headers[0]] || ""
  }));
  const sourceIndex = i18nRules.buildSourceKeyIndex(sourceEntries).bySource;
  const reused = new Map();
  const newSources = new Map();
  const occurrences = new Map();
  const $ = cheerio.load(html, { sourceCodeLocationInfo: true });
  $("body").find("*").addBack().contents().each((_index, node) => {
    if (node.type !== "text") return;
    if (["script", "style", "noscript"].includes(node.parent?.name)) return;
    const raw = text(node.data);
    if (!raw || raw.includes("{{t(") || !i18nRules.containsEnglishText(raw)) return;
    const source = i18nRules.extractTranslatableText(raw, productName);
    if (!source || isProductNameOnlyText(source, productName)) return;
    const normalized = i18nRules.normalize(source);
    const location = node.sourceCodeLocation;
    if (!location) return;
    const sourceRange = textNodeSourceRange(html, location);
    if (!sourceRange) return;
    if (!occurrences.has(normalized)) occurrences.set(normalized, []);
    occurrences.get(normalized).push(sourceRange);
    const existing = sourceIndex.get(normalized);
    if (existing) reused.set(existing.key.toLowerCase(), existing);
    else if (!newSources.has(normalized)) newSources.set(normalized, source);
  });
  const reserved = new Set([
    ...globalEntries.keys(),
    ...productData.rows.keys()
  ]);
  let index = 0;
  const prefix = productKey.toUpperCase();
  const newRows = [...newSources.entries()].map(([normalized, source]) => {
    let key;
    do { key = `${prefix}_${++index}`; } while (reserved.has(key.toLowerCase()));
    reserved.add(key.toLowerCase());
    return { key, source, normalized };
  });
  const keyBySource = new Map(newRows.map((entry) => [entry.normalized, entry.key]));
  reused.forEach((entry) => keyBySource.set(i18nRules.normalize(entry.source), entry.key));
  const replacements = [...occurrences.entries()].flatMap(([normalized, positions]) => {
    const key = keyBySource.get(normalized);
    return key ? positions.map((position) => ({ ...position, key })) : [];
  });
  return {
    newRows: newRows.map(({ normalized: _normalized, ...entry }) => entry),
    reusedRows: [...reused.values()],
    replacements
  };
}

function replaceHtmlText(html, replacements) {
  return [...replacements]
    .sort((a, b) => b.start - a.start)
    .reduce((result, item) => (
      result.slice(0, item.start)
      + `{{t(&#39;goods.${item.key}&#39;)}}`
      + result.slice(item.end)
    ), html);
}

function backupAndWriteHtml(htmlFile, html) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const extension = path.extname(htmlFile);
  const backupFile = path.join(
    path.dirname(htmlFile),
    `${path.basename(htmlFile, extension)}.before-i18n-${stamp}${extension}`
  );
  fs.copyFileSync(htmlFile, backupFile, fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(htmlFile, html, "utf8");
  return backupFile;
}

function buildWorkbook({ productName, referenceProductName, productData, globalEntries, htmlKeys, newProductRows, templateFile, translationRows = productData.rows }) {
  const template = XLSX.readFile(templateFile, { cellStyles: true });
  const templateSheet = template.Sheets[template.SheetNames.find((name) => /datasheet/i.test(name)) || template.SheetNames[0]];
  const headers = productData.headers;
  const productRows = newProductRows;
  const seen = new Set(productRows.map((entry) => entry.key.toLowerCase()));
  const foreignRows = htmlKeys.filter((entry) => !isListPlaceholder(entry.key) && !seen.has(entry.key.toLowerCase()));
  if (!productRows.length && !foreignRows.length) throw new Error("未在总语言包或 HTML 中识别到可生成的 i18n 字段。");

  const sheet = {};
  headers.forEach((header, index) => {
    const sourceCell = cell(templateSheet, 0, index + 1);
    sheet[XLSX.utils.encode_cell({ r: 0, c: index + 1 })] = { t: "s", v: header, s: copy(sourceCell?.s) };
  });
  const addRow = (entry, rowIndex, yellow = false) => {
    const productRow = productData.rows.get(entry.key.toLowerCase());
    const translatedRow = translationRows.get(entry.key.toLowerCase());
    const globalSource = globalEntries.get(entry.key.toLowerCase())?.source;
    const items = [entry.key, ...headers.map((header, index) => index === 0
      ? (globalSource || productRow?.values[header] || entry.source)
      : (translatedRow?.values[header] || ""))];
    items.forEach((item, column) => {
      const sourceCell = cell(templateSheet, 1, Math.min(column, 29));
      const style = copy(sourceCell?.s) || {};
      if (yellow) style.fgColor = { rgb: YELLOW };
      sheet[XLSX.utils.encode_cell({ r: rowIndex, c: column })] = {
        t: "s", v: column === 0 ? item : singleLineCellText(item), s: style
      };
    });
  };
  let row = 1;
  productRows.forEach((entry) => addRow(entry, row++));
  if (foreignRows.length) {
    const note = `If you have proofread ${referenceProductName || productName} then no need to review the following strings.`;
    headers.forEach((_, column) => {
      const sourceCell = cell(templateSheet, 222, Math.min(column, 29)) || cell(templateSheet, 1, Math.min(column, 29));
      const style = copy(sourceCell?.s) || {};
      style.fgColor = { rgb: YELLOW };
      sheet[XLSX.utils.encode_cell({ r: row, c: column })] = { t: "s", v: column === 0 ? note : "", s: style };
    });
    row += 1;
    foreignRows.forEach((entry) => addRow(entry, row++));
  }
  sheet["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(row - 1, 1), c: headers.length } });
  sheet["!cols"] = [{ wch: 36 }, ...headers.map((_, index) => copy(templateSheet["!cols"]?.[index + 1]) || { wch: 36 })];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Datasheet");
  return { workbook, productFieldCount: productRows.length, foreignFieldCount: foreignRows.length };
}

function generateLocalI18nDatasheet(input = {}) {
  const { productName } = input;
  const cleanName = text(productName);
  if (!cleanName || /[<>:"/\\|?*\x00-\x1F]/.test(cleanName)) throw new Error("请输入有效的产品名称。");
  const defaults = readLocalI18nPathDefaults();
  const productFile = configuredFile(input.productFile || defaults.productFile, () => findProductWorkbook(cleanName), "单产品语言包", /\.xlsx?$/i);
  const htmlFile = configuredFile(input.htmlFile || defaults.htmlFile, () => findHtml(cleanName), "HTML 文件", /\.html?$/i);
  const globalFile = configuredFile(input.globalFile || defaults.globalFile, latestGlobalPackage, "总语言包", /\.xlsx?$/i);
  const templateFile = configuredFile(input.templateFile || defaults.templateFile, () => DEFAULT_TEMPLATE_PATH, "样式模板", /\.xlsx?$/i);
  const globalEntries = parseGlobalPackage(globalFile);
  const productKey = token(cleanName);
  const configuredOutputFile = text(input.outputFile || defaults.outputFile);
  if (configuredOutputFile && (!path.isAbsolute(configuredOutputFile) || !/\.xlsx$/i.test(configuredOutputFile))) {
    throw new Error("最终保存路径必须是绝对 .xlsx 文件路径。");
  }
  const configuredOutputDir = text(input.outputDir || defaults.outputDir);
  if (configuredOutputDir && !path.isAbsolute(configuredOutputDir)) throw new Error("输出目录必须填写绝对路径。");
  const destination = configuredOutputFile ? path.dirname(configuredOutputFile) : configuredOutputDir || (fs.existsSync(path.join(PRODUCT_ROOT, cleanName, "upload"))
    ? path.join(PRODUCT_ROOT, cleanName, "upload")
    : path.join(PRODUCT_ROOT, cleanName));
  if (fs.existsSync(destination) && !fs.statSync(destination).isDirectory()) throw new Error(`输出目录不是文件夹：${destination}`);
  fs.mkdirSync(destination, { recursive: true });
  let outputFile = configuredOutputFile ? path.normalize(configuredOutputFile) : path.join(destination, `${cleanName} datasheet.xlsx`);
  const productData = initializeProductData(productFile, templateFile);
  const referenceRows = new Map(productData.rows);
  mergeGeneratedOutputHistory(productData, destination, cleanName, outputFile);
  if (fs.existsSync(outputFile)) {
    const previousOutput = parseProductDatasheet(outputFile);
    previousOutput.rows.forEach((entry, key) => productData.rows.set(key, entry));
  }
  recoverRowsFromHtmlBackup(htmlFile, fs.readFileSync(htmlFile, "utf8"), cleanName, productData, globalEntries);
  const knownEntries = new Map();
  productData.rows.forEach((entry, key) => knownEntries.set(key, {
    key: entry.key,
    source: entry.values[productData.headers[0]] || ""
  }));
  const html = fs.readFileSync(htmlFile, "utf8");
  const htmlKeys = extractHtmlKeys(html, knownEntries, globalEntries);
  const extracted = extractNewProductRows(html, cleanName, productKey, productData, globalEntries, referenceRows);
  const convertedHtml = replaceHtmlText(html, extracted.replacements);
  const rekeyed = rekeyUnmatchedHtmlTokens(convertedHtml, htmlKeys, referenceRows, productData, productKey, globalEntries, extracted.newRows);
  const currentProductRows = new Map(extracted.newRows.concat(
    htmlKeys.filter((entry) => !isListPlaceholder(entry.key) && !referenceRows.has(entry.key.toLowerCase()) && !rekeyed.keyMap.has(entry.key.toLowerCase())),
    rekeyed.rows
  ).map((entry) => [entry.key.toLowerCase(), entry]));
  const currentPrefix = `${productKey.toLowerCase()}_`;
  const translationRows = new Map(referenceRows);
  productData.rows.forEach((entry, key) => {
    if (!translationRows.has(key) && key.startsWith(currentPrefix)) translationRows.set(key, entry);
  });
  const reusedKeys = new Map(htmlKeys.concat(extracted.reusedRows)
    .filter((entry) => referenceRows.has(entry.key.toLowerCase()))
    .map((entry) => [entry.key.toLowerCase(), entry]));
  const { workbook, ...stats } = buildWorkbook({
    productName: cleanName,
    referenceProductName: workbookProductName(productFile, cleanName),
    productData,
    globalEntries: new Map(),
    translationRows,
    htmlKeys: [...reusedKeys.values()],
    newProductRows: [...currentProductRows.values()].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true })),
    templateFile
  });
  const headerStyleSnapshot = path.join(os.tmpdir(), `local-i18n-header-style-${process.pid}-${Date.now()}.xlsx`);
  fs.copyFileSync(fs.existsSync(HEADER_STYLE_REFERENCE_PATH) ? HEADER_STYLE_REFERENCE_PATH : templateFile, headerStyleSnapshot);
  let styleResult;
  try {
    try {
      XLSX.writeFile(workbook, outputFile, { bookType: "xlsx" });
    } catch (error) {
      if (configuredOutputFile && ['EBUSY', 'EPERM'].includes(error.code)) {
        throw new Error(`最终保存文件正在被占用，请关闭 Excel 后重试：${outputFile}`);
      }
      if (!['EBUSY', 'EPERM'].includes(error.code)) throw error;
      outputFile = path.join(destination, `${cleanName} datasheet.updated.xlsx`);
      XLSX.writeFile(workbook, outputFile, { bookType: "xlsx" });
    }
    styleResult = childProcess.spawnSync(
      resolvePython(),
      [path.join(__dirname, "local-i18n-datasheet-style.py"), templateFile, outputFile, headerStyleSnapshot],
      { encoding: "utf8" }
    );
  } finally {
    fs.rmSync(headerStyleSnapshot, { force: true });
  }
  if (styleResult.error || styleResult.status !== 0) {
    throw new Error(`Datasheet 样式处理失败：${styleResult.stderr || styleResult.error?.message || "Python 未返回成功状态"}`);
  }
  const updatedHtml = rekeyed.updatedHtml;
  const backupFile = updatedHtml === html ? "" : backupAndWriteHtml(htmlFile, updatedHtml);
  return {
    outputFile,
    htmlFile,
    htmlBackupFile: backupFile,
    htmlReplacementCount: extracted.replacements.length + rekeyed.replacementCount,
    globalFile,
    productFile,
    templateFile,
    outputDir: destination,
    ...stats
  };
}

function generateTextTranslationWorkbook(input = {}) {
  const parseRows = (rows) => {
    if (typeof rows !== "string") return rows;
    try { return JSON.parse(rows); }
    catch { throw new Error("语言字段数据格式不正确。"); }
  };
  const cleanRows = (rows) => (Array.isArray(rows = parseRows(rows)) ? rows : [])
    .filter((item) => !isListPlaceholder(item?.key))
    .slice(0, 50000);
  const generatedRows = cleanRows(input.generatedRows);
  const alignedRows = cleanRows(input.alignedRows);
  const existingRows = cleanRows(input.existingRows);
  const sheetDefinitions = [
    ["新语言包字段", ["字段名", "英文原文"], generatedRows, (item) => [text(item.key), singleLineCellText(i18nRules.normalize(item.value))], [48, 90]],
    ["产品包复用字段", ["字段名", "单产品语言包英文原文"], alignedRows, (item) => [text(item.key), singleLineCellText(item.value)], [48, 90]],
    ["已有字段原文", ["字段名", "总语言包英文原文", "匹配状态"], existingRows, (item) => [text(item.key), singleLineCellText(item.value), item.matched ? "已匹配" : "总语言包未找到"], [48, 90, 20]]
  ].filter(([, , rows]) => rows.length);
  if (!sheetDefinitions.length) throw new Error("没有可导出的语言字段。");

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "text-translation-workbook-"));
  try {
  const prefix = text(input.prefix || "language-package").replace(/^goods\./i, "").replace(/[\\/:*?"<>|]/g, "-") || "language-package";
  const productWorkbookFile = input.productWorkbookFile || "";
  const templateFile = productWorkbookFile && /\.xlsx$/i.test(productWorkbookFile)
    ? productWorkbookFile
    : !productWorkbookFile && fs.existsSync(DEFAULT_TEMPLATE_PATH)
      ? DEFAULT_TEMPLATE_PATH
      : path.join(folder, "datasheet-template.xlsx");
  if (!productWorkbookFile && !fs.existsSync(templateFile)) {
    const template = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(template,
      XLSX.utils.aoa_to_sheet([["", "1_English (English-英文)"], ["", ""]]), "Datasheet");
    XLSX.writeFile(template, templateFile);
  } else if (productWorkbookFile && templateFile !== productWorkbookFile) {
    XLSX.writeFile(XLSX.readFile(productWorkbookFile), templateFile);
  }
  const productData = initializeProductData(productWorkbookFile, templateFile);
  const shortKey = (value) => text(value).replace(/^goods\./i, "");
  const seen = new Set();
  const newProductRows = generatedRows.map((item) => ({
    key: shortKey(item.key), source: i18nRules.normalize(item.value)
  })).filter((item) => {
    const key = item.key.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const htmlKeys = alignedRows.map((item) => ({
    key: shortKey(item.key), source: text(item.value)
  })).filter((item) => {
    const key = item.key.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const { workbook } = buildWorkbook({
    productName: text(input.productName || prefix),
    referenceProductName: workbookProductName(productWorkbookFile, prefix),
    productData,
    globalEntries: new Map(),
    htmlKeys,
    newProductRows,
    templateFile
  });
  sheetDefinitions.forEach(([name, headers, rows, mapRow, widths]) => {
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows.map(mapRow)]);
    sheet["!cols"] = widths.map((wch) => ({ wch }));
    sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ r: 0, c: 0 }, { r: rows.length, c: headers.length - 1 }) };
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  });

  const fileName = `${prefix}.语言字段结果.xlsx`;
  const outputFile = path.join(folder, fileName);
    XLSX.writeFile(workbook, outputFile, { bookType: "xlsx" });
    const styleResult = childProcess.spawnSync(
      resolvePython(),
      [path.join(__dirname, "local-i18n-datasheet-style.py"),
        templateFile,
        outputFile,
        fs.existsSync(HEADER_STYLE_REFERENCE_PATH) ? HEADER_STYLE_REFERENCE_PATH : templateFile],
      { encoding: "utf8" }
    );
    if (styleResult.error || styleResult.status !== 0) {
      throw new Error(`文字翻译 Excel 样式处理失败：${styleResult.stderr || styleResult.error?.message || "Python 未返回成功状态"}`);
    }
    return { outputFile, fileName, outputDir: folder };
  } catch (error) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

module.exports = {
  generateLocalI18nDatasheet,
  generateTextTranslationWorkbook,
  findProductWorkbook,
  initializeProductData,
  parseGlobalPackage,
  buildWorkbook,
  workbookProductName,
  isListPlaceholder,
  extractNewProductRows,
  replaceHtmlText,
  isProductNameOnlyText,
  normalizePathDefaults,
  readLocalI18nPathDefaults,
  saveLocalI18nPathDefaults
};
