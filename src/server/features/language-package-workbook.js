const crypto = require("crypto");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");
const { singleLineCellText } = require("./spreadsheet-text");
const {
  ENGLISH_SOURCE_HEADER,
  isEnglishPublishingHeader,
  publishingSheetName
} = require("../../../办公软件/111/src/product-publishing-input-rules");

function normalize(value) {
  return String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTranslationLineBreaks(value) {
  return String(value == null ? "" : value)
    .replace(/(?:_x000d_|\r\n?|\n)+/gi, " ")
    .replace(/ +/g, " ")
    .trim();
}

function hashBuffer(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function readInputBuffer(input) {
  return Buffer.isBuffer(input) ? input : fs.readFileSync(input);
}

function cellValue(sheet, row, column) {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
  return cell ? (cell.v == null ? "" : cell.v) : "";
}

function yellowPublishingDependency(cell) {
  const fill = cell?.s;
  const color = fill?.fgColor?.rgb || fill?.bgColor?.rgb || "";
  // ExcelJS may discard the marker fill when it splits a combined workbook.
  if (fill?.patternType === "solid" && !/^(?:ff|00)?ffff00$/i.test(color)) return "";
  const text = normalize(cell?.v);
  return text.match(/^If you have proofread\s+(.+?),\s*then no need to review the following strings\.?$/i)?.[1]?.trim() || "";
}

function parseLanguageDatasheet(input, options = {}) {
  const buffer = readInputBuffer(input);
  const workbook = XLSX.read(buffer, { type: "buffer", cellText: true, cellStyles: true });
  const sheetName = publishingSheetName(workbook.SheetNames, "datasheet");
  if (!sheetName) throw new Error("语言包 Datasheet 中没有工作表。");
  const sheet = workbook.Sheets[sheetName];
  if (!sheet?.["!ref"]) throw new Error(`语言包 Datasheet 的 ${sheetName} 工作表为空。`);
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const headers = [];
  for (let column = range.s.c + 2; column <= range.e.c; column += 1) {
    const header = normalize(cellValue(sheet, range.s.r, column));
    if (header) headers.push({ header, column });
  }
  if (options.includeSourceAsEnglish === true
    && !headers.some(({ header }) => isEnglishPublishingHeader(header))) {
    headers.unshift({
      header: ENGLISH_SOURCE_HEADER,
      column: range.s.c + 1,
      sourceColumn: true
    });
  }
  const rows = [];
  const dependencies = [];
  let currentDependency = null;
  for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
    const dependencyProductName = yellowPublishingDependency(
      sheet[XLSX.utils.encode_cell({ r: row, c: range.s.c })]
    );
    if (dependencyProductName) {
      currentDependency = { productName: dependencyProductName, markerRow: row + 1, keys: [] };
      dependencies.push(currentDependency);
      continue;
    }
    const key = normalize(cellValue(sheet, row, range.s.c));
    const source = normalize(cellValue(sheet, row, range.s.c + 1));
    const translations = {};
    headers.forEach(({ header, column, sourceColumn }) => {
      const value = sourceColumn ? source : cellValue(sheet, row, column);
      translations[header] = normalizeTranslationLineBreaks(value);
    });
    const hasTranslation = Object.values(translations).some((value) => normalize(value));
    if (!key && !source && !hasTranslation) continue;
    if (key && !source && !hasTranslation) continue;
    rows.push({ key, source, rowNumber: row + 1, translations,
      ...(currentDependency ? { dependencyProductName: currentDependency.productName } : {}) });
    if (currentDependency && key) currentDependency.keys.push(key);
  }
  return {
    sheetName,
    fingerprint: hashBuffer(buffer),
    headers: headers.map((item) => item.header),
    headerColumns: Object.fromEntries(headers.map((item) => [item.header, item.column])),
    rows,
    dependencies
  };
}

function resolveDatasheetLanguage(parsedDatasheet, target, siteLanguageNeedles) {
  const requested = normalize(target?.languagePackageHeader).toLowerCase();
  if (requested) {
    const exact = parsedDatasheet.headers.find(
      (header) => header.toLowerCase() === requested
    );
    if (!exact) {
      throw new Error(
        `${target.siteCode} 指定的语言包 Datasheet 译文列不存在：`
        + `${target.languagePackageHeader}`
      );
    }
    return exact;
  }
  const needles = siteLanguageNeedles[target.siteCode] || [target.siteCode];
  const matches = parsedDatasheet.headers.filter((header) => {
    const normalizedHeader = header.toLowerCase();
    return needles.some((needle) =>
      normalizedHeader.includes(String(needle).toLowerCase()));
  });
  if (matches.length !== 1) {
    throw new Error(
      matches.length
        ? `${target.siteCode} 自动匹配到多个语言包 Datasheet 译文列，请手工选择。`
        : `${target.siteCode} 没有自动匹配到语言包 Datasheet 译文列，请手工选择。`
    );
  }
  return matches[0];
}

function findLanguagePackageSections(workbook, langCode) {
  const sections = [];
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.["!ref"]) return;
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const lastHeaderRow = Math.min(range.e.r, range.s.r + 10);
    for (let row = range.s.r; row <= lastHeaderRow; row += 1) {
      let keyColumn = -1;
      let sourceColumn = -1;
      let targetColumn = -1;
      for (let column = range.s.c; column <= range.e.c; column += 1) {
        const header = normalize(cellValue(sheet, row, column));
        const lower = header.toLowerCase();
        if (/single\s*word/.test(lower)) keyColumn = column;
        if (/^en-us\b/.test(lower) && !/\bneed\s*translation\b/.test(lower)) sourceColumn = column;
        if (/\bneed\s*translation\b/.test(lower)) targetColumn = column;
        if (langCode && lower.startsWith(String(langCode).toLowerCase())) {
          targetColumn = column;
        }
      }
      if (keyColumn >= 0 && sourceColumn >= 0 && targetColumn >= 0) {
        let lastDataRow = range.e.r;
        while (lastDataRow > row) {
          const key = normalize(cellValue(sheet, lastDataRow, keyColumn));
          const source = normalize(cellValue(sheet, lastDataRow, sourceColumn));
          if (key || source) break;
          lastDataRow -= 1;
        }
        sections.push({
          sheetName,
          headerRow: row,
          firstDataRow: row + 1,
          lastDataRow,
          keyColumn,
          sourceColumn,
          targetColumn,
          targetHeader: normalize(cellValue(sheet, row, targetColumn))
        });
        break;
      }
    }
  });
  if (!sections.length) {
    throw new Error(
      "当前语言包中没有识别到字段名、en-US 原文和 need translation 目标列。"
    );
  }
  return sections;
}

function workbookContentFingerprint(workbook) {
  const content = workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName] || {};
    const cells = Object.keys(sheet)
      .filter((address) => !address.startsWith("!"))
      .sort()
      .map((address) => {
        const cell = sheet[address] || {};
        return [address, cell.t || "", cell.v ?? "", cell.f || ""];
      });
    return [sheetName, sheet["!ref"] || "", cells];
  });
  return hashBuffer(Buffer.from(JSON.stringify(content), "utf8"));
}

function workbookContentFingerprintForGlobalRebase(packageInfo, propagationProbe) {
  const existingKeys = new Set(propagationProbe?.existingKeys || []);
  const newKeys = new Set(propagationProbe?.newKeys || []);
  const omittedCells = new Map();
  const omittedRows = new Map();
  packageInfo.sections.forEach((section) => {
    const sheet = packageInfo.workbook.Sheets[section.sheetName];
    for (let row = section.firstDataRow; row <= section.lastDataRow; row += 1) {
      const key = normalize(cellValue(sheet, row, section.keyColumn));
      if (existingKeys.has(key)) {
        const cells = omittedCells.get(section.sheetName) || new Set();
        cells.add(XLSX.utils.encode_cell({ r: row, c: section.sourceColumn }));
        omittedCells.set(section.sheetName, cells);
      }
      if (newKeys.has(key)) {
        const rows = omittedRows.get(section.sheetName) || new Set();
        rows.add(row);
        omittedRows.set(section.sheetName, rows);
      }
    }
  });
  const content = packageInfo.workbook.SheetNames.map((sheetName) => {
    const sheet = packageInfo.workbook.Sheets[sheetName] || {};
    const ignoredCells = omittedCells.get(sheetName) || new Set();
    const ignoredRows = omittedRows.get(sheetName) || new Set();
    const cells = Object.keys(sheet)
      .filter((address) => !address.startsWith("!"))
      .filter((address) => !ignoredCells.has(address))
      .filter((address) => !ignoredRows.has(XLSX.utils.decode_cell(address).r))
      .sort()
      .map((address) => {
        const cell = sheet[address] || {};
        return [address, cell.t || "", cell.v ?? "", cell.f || ""];
      });
    return [sheetName, newKeys.size ? "" : (sheet["!ref"] || ""), cells];
  });
  return hashBuffer(Buffer.from(JSON.stringify(content), "utf8"));
}

function normalizeSourceForComparison(value) {
  return normalize(String(value == null ? "" : value)
    .replace(/&nbsp;|&#160;/gi, " "))
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[.。]+$/g, "")
    .replace(/\s+/g, "");
}

function normalizeTranslationForComparison(value) {
  return normalizeTranslationLineBreaks(value)
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "");
}

function readLanguagePackage(input, langCode) {
  const buffer = readInputBuffer(input);
  const workbook = XLSX.read(buffer, {
    type: "buffer",
    cellStyles: true,
    cellDates: true,
    cellNF: true,
    cellText: true
  });
  return {
    workbook,
    fingerprint: hashBuffer(buffer),
    contentFingerprint: workbookContentFingerprint(workbook),
    sections: findLanguagePackageSections(workbook, langCode)
  };
}

function languagePackageImportDatasheet(packageInfo) {
  const translationHeader = "Imported translation";
  const sections = packageInfo.sections.filter((section) =>
    section.sheetName.toLowerCase() !== "sheet1");
  if (!sections.length) {
    throw new Error("导入语言包没有可用的 Sheet2 数据；非修订操作不能修改 Sheet1。");
  }
  const rows = [];
  sections.forEach((section) => {
    const sheet = packageInfo.workbook.Sheets[section.sheetName];
    for (let row = section.firstDataRow; row <= section.lastDataRow; row += 1) {
      const key = normalize(cellValue(sheet, row, section.keyColumn));
      const source = normalize(cellValue(sheet, row, section.sourceColumn));
      const translation = normalizeTranslationLineBreaks(
        cellValue(sheet, row, section.targetColumn)
      );
      if (!key && !source && !normalize(translation)) continue;
      rows.push({ key, source, rowNumber: row + 1,
        translations: { [translationHeader]: translation } });
    }
  });
  return {
    sheetName: sections.map((section) => section.sheetName).join(", "),
    fingerprint: packageInfo.fingerprint,
    headers: [translationHeader],
    rows
  };
}

function planLanguagePackageUpdates(packageInfo, parsedDatasheet, translationHeader, options = {}) {
  if (!parsedDatasheet.headers.includes(translationHeader)) {
    throw new Error(`语言包 Datasheet 译文列不存在：${translationHeader}`);
  }
  const candidatesByKey = new Map();
  packageInfo.sections.forEach((section) => {
    const sheet = packageInfo.workbook.Sheets[section.sheetName];
    for (let row = section.firstDataRow; row <= section.lastDataRow; row += 1) {
      const key = normalize(cellValue(sheet, row, section.keyColumn));
      if (!key) continue;
      const candidates = candidatesByKey.get(key) || [];
      candidates.push({
        sheetName: section.sheetName,
        row,
        rowNumber: row + 1,
        sourceColumn: section.sourceColumn,
        targetColumn: section.targetColumn,
        source: normalize(cellValue(sheet, row, section.sourceColumn)),
        current: String(cellValue(sheet, row, section.targetColumn) ?? "")
      });
      candidatesByKey.set(key, candidates);
    }
  });

  const updates = [];
  const missing = [];
  const newFields = [];
  const sourceMismatches = [];
  const sourceUpdates = [];
  const inputWarnings = [];
  const skippedBlank = [];
  const unchanged = [];
  const preservedExisting = [];
  const selectedByKey = new Map();
  parsedDatasheet.rows.forEach((entry) => {
    const translation = normalizeTranslationLineBreaks(entry.translations[translationHeader]);
    if (!normalize(translation)) {
      skippedBlank.push({ key: entry.key, datasheetRow: entry.rowNumber });
      if (!options.reportSourceMismatchesForBlank) return;
    }
    const datasheetColumn = parsedDatasheet.headerColumns?.[translationHeader];
    const location = `${parsedDatasheet.sheetName}!${XLSX.utils.encode_cell({
      r: entry.rowNumber - 1,
      c: Number.isInteger(datasheetColumn) ? datasheetColumn : 0
    })}`;
    if (!entry.key) {
      inputWarnings.push({
        type: "missing-key",
        datasheetRow: entry.rowNumber,
        location,
        message: `${location} 缺少字段名，已跳过`
      });
      return;
    }
    if (selectedByKey.has(entry.key)) {
      inputWarnings.push({
        type: "duplicate-key",
        key: entry.key,
        datasheetRow: entry.rowNumber,
        location,
        message: `${location} 字段 ${entry.key} 重复，采用最后一行`
      });
    }
    selectedByKey.set(entry.key, entry);
  });

  selectedByKey.forEach((entry) => {
    const translation = normalizeTranslationLineBreaks(entry.translations[translationHeader]);
    const translationBlank = !normalize(translation);
    const candidates = candidatesByKey.get(entry.key) || [];
    if (!candidates.length) {
      if (translationBlank) return;
      if (!entry.source) {
        const datasheetColumn = parsedDatasheet.headerColumns?.[translationHeader];
        const location = `${parsedDatasheet.sheetName}!${XLSX.utils.encode_cell({
          r: entry.rowNumber - 1,
          c: Number.isInteger(datasheetColumn) ? datasheetColumn : 0
        })}`;
        inputWarnings.push({
          type: "missing-source",
          key: entry.key,
          datasheetRow: entry.rowNumber,
          location,
          message: `${location} 字段 ${entry.key} 缺少原文且语言包中不存在，已跳过`
        });
        return;
      }
      const item = {
        key: entry.key,
        source: entry.source,
        translation,
        datasheetRow: entry.rowNumber
      };
      missing.push(item);
      newFields.push(item);
      return;
    }
    const sourceMatches = candidates.filter(
      (candidate) => normalizeSourceForComparison(candidate.source)
        === normalizeSourceForComparison(entry.source)
    );
    if (!sourceMatches.length) {
      const datasheetColumn = parsedDatasheet.headerColumns?.[translationHeader];
      const location = `${parsedDatasheet.sheetName}!${XLSX.utils.encode_cell({
        r: entry.rowNumber - 1,
        c: Number.isInteger(datasheetColumn) ? datasheetColumn : 0
      })}`;
      sourceMismatches.push({
        key: entry.key,
        datasheetRow: entry.rowNumber,
        datasheetSourceLocation: `${parsedDatasheet.sheetName}!${XLSX.utils.encode_cell({
          r: entry.rowNumber - 1, c: 1
        })}`,
        location,
        translationBlank,
        expectedSource: entry.source,
        packageSources: [...new Set(candidates.map((candidate) => candidate.source))],
        packageEntries: candidates.map((candidate) => ({
          location: `${candidate.sheetName}!${XLSX.utils.encode_cell({
            r: candidate.row, c: candidate.sourceColumn
          })}`,
          source: candidate.source
        }))
      });
    }
    if (translationBlank) return;
    candidates.forEach((candidate) => {
      const sourceMatches = normalizeSourceForComparison(candidate.source)
        === normalizeSourceForComparison(entry.source);
      if (!sourceMatches && options.preserveMismatchedTranslation) {
        preservedExisting.push({ ...candidate, key: entry.key, translation,
          datasheetSource: entry.source, datasheetRow: entry.rowNumber,
          sourceMismatch: true, same: false });
        return;
      }
      if (options.fillBlankOnly && !sourceMatches) {
        const item = { ...candidate, key: entry.key, translation,
          datasheetSource: entry.source, datasheetRow: entry.rowNumber,
          sourceMismatch: true };
        if (normalize(candidate.current)) {
          const cleanCurrent = singleLineCellText(candidate.current);
          if (cleanCurrent !== candidate.current) updates.push({ ...item, translation: cleanCurrent });
          else preservedExisting.push({ ...item, same: false });
        }
        else updates.push(item);
        return;
      }
      if (!sourceMatches && !options.preserveSource) {
        sourceUpdates.push({ ...candidate, key: entry.key, source: entry.source });
      }
      const item = { ...candidate, key: entry.key, translation,
        datasheetSource: entry.source, datasheetRow: entry.rowNumber };
      if (options.fillBlankOnly && normalize(candidate.current)) {
        const cleanCurrent = singleLineCellText(candidate.current);
        if (cleanCurrent !== candidate.current) updates.push({ ...item, translation: cleanCurrent });
        else preservedExisting.push({ ...item, same: normalizeTranslationForComparison(candidate.current)
          === normalizeTranslationForComparison(translation) });
        return;
      }
      if (singleLineCellText(candidate.current) !== candidate.current
        || normalizeTranslationForComparison(candidate.current)
          !== normalizeTranslationForComparison(translation)) updates.push(item);
      else unchanged.push(item);
    });
  });

  return {
    translationHeader,
    safe: missing.length === 0 || newFields.length === missing.length,
    requestedCount: parsedDatasheet.rows.length - skippedBlank.length,
    matchedFieldCount: new Set(
      updates.concat(unchanged, preservedExisting).map((item) => item.key)
    ).size,
    changedCellCount: updates.length,
    unchangedCellCount: unchanged.length,
    skippedBlankCount: skippedBlank.length,
    preservedExistingCount: preservedExisting.length,
    preservedExisting,
    missing,
    newFields,
    sourceMismatches,
    sourceChangedCellCount: sourceUpdates.length,
    sourceUpdates,
    inputWarnings,
    skippedBlank,
    updates
  };
}

// Count only target translations. Source-language edits are a separate operation.
function translationChangeCounts(plan) {
  const counts = { filled: 0, replaced: 0, normalized: 0, added: plan.newFields.length };
  for (const { current, translation } of plan.updates) {
    if (!normalize(current)) counts.filled++;
    else if (normalizeTranslationForComparison(singleLineCellText(current)) ===
             normalizeTranslationForComparison(singleLineCellText(translation))) counts.normalized++;
    else counts.replaced++;
  }
  return counts;
}

function assertSafePlan(plan) {
  if (plan.safe) return;
  const parts = [];
  if (plan.missing.length) parts.push(`缺少字段 ${plan.missing.length} 个`);
  if (plan.sourceMismatches.length) {
    parts.push(`原文不一致 ${plan.sourceMismatches.length} 个`);
  }
  throw new Error(`语言包预检未通过：${parts.join("，")}。请查看预览明细。`);
}

function languagePackageKeySnapshot(packageInfo, keys) {
  const requested = new Set(keys);
  const values = Object.fromEntries([...requested].map((key) => [key, []]));
  for (const section of packageInfo.sections) {
    const sheet = packageInfo.workbook.Sheets[section.sheetName];
    for (let row = section.firstDataRow; row <= section.lastDataRow; row += 1) {
      const key = normalize(cellValue(sheet, row, section.keyColumn));
      if (!requested.has(key)) continue;
      values[key].push(JSON.stringify([
        normalizeSourceForComparison(cellValue(sheet, row, section.sourceColumn)),
        normalizeTranslationForComparison(cellValue(sheet, row, section.targetColumn))
      ]));
    }
  }
  Object.values(values).forEach((entries) => entries.sort());
  return values;
}

function selectAppendSection(packageInfo, plan) {
  if (!packageInfo.sections.length) {
    throw new Error("语言包中没有可追加新字段的工作表。");
  }
  if (plan.appendSheetName) {
    const selected = packageInfo.sections.find((section) => section.sheetName === plan.appendSheetName);
    if (!selected) throw new Error(`语言包中不存在追加目标工作表：${plan.appendSheetName}`);
    return selected;
  }
  const counts = new Map();
  plan.updates.forEach((update) => {
    counts.set(update.sheetName, (counts.get(update.sheetName) || 0) + 1);
  });
  return packageInfo.sections.reduce((best, section) => {
    const score = counts.get(section.sheetName) || 0;
    const bestScore = counts.get(best.sheetName) || 0;
    return score > bestScore ? section : best;
  });
}

function assertPlanPreservesSheet(packageInfo, plan, sheetName) {
  if (!packageInfo.workbook.Sheets[sheetName]) return;
  if (plan.updates.some((update) => update.sheetName === sheetName)
    || plan.sourceUpdates?.some((update) => update.sheetName === sheetName)
    || (plan.newFields.length && selectAppendSection(packageInfo, plan).sheetName === sheetName)) {
    throw new Error(`产品上架语言包会修改 ${sheetName}，已停止；仅允许修改 Sheet2。`);
  }
}

function planPublishingLanguagePackageUpdates(packageInfo, parsedDatasheet, translationHeader, options = {}) {
  const plan = planLanguagePackageUpdates(packageInfo, parsedDatasheet, translationHeader,
    { fillBlankOnly: options.forceOverwriteExisting !== true,
      preserveSource: options.overwriteEnglishSource !== true,
      preserveMismatchedTranslation: options.preserveMismatchedTranslation === true,
      reportSourceMismatchesForBlank: options.reportSourceMismatchesForBlank === true });
  assertSafePlan(plan);
  if (plan.newFields.length && selectAppendSection(packageInfo, plan).sheetName === "Sheet1") {
    const sheet2 = packageInfo.sections.find((section) => section.sheetName === "Sheet2");
    if (!sheet2) throw new Error("当前语言包缺少 Sheet2，新字段不能在不修改 Sheet1 的情况下追加。");
    plan.appendSheetName = sheet2.sheetName;
  }
  assertPlanPreservesSheet(packageInfo, plan, "Sheet1");
  return plan;
}

function planDatasheetRevisionLanguagePackageUpdates(
  packageInfo, parsedDatasheet, translationHeader, options = {}
) {
  const plan = planPublishingLanguagePackageUpdates(packageInfo, parsedDatasheet, translationHeader,
    { forceOverwriteExisting: true,
      overwriteEnglishSource: options.overwriteEnglishSource === true,
      preserveMismatchedTranslation: translationHeader === "English (Source)"
        && options.overwriteEnglishSource !== true,
      reportSourceMismatchesForBlank: true });
  if (options.overwriteEnglishSource && plan.sourceUpdates.some((update) => !update.source)) {
    throw new Error("Datasheet 英文原文为空，不能覆盖站点语言包英文原文。");
  }
  return plan;
}

function sheetCellSnapshot(sheet) {
  return JSON.stringify({
    // Excel may trim an empty, formatted edge from !ref when saving BIFF8.
    // Compare actual cells so that this harmless UsedRange change does not
    // hide a real source or translation edit on the protected sheet.
    cells: Object.keys(sheet).filter((address) => !address.startsWith("!"))
      .filter((address) => {
        const cell = sheet[address];
        // BIFF8 blank placeholders (t: "z") are discarded when saved as XLSX.
        // They have no value or formula and must not look like Sheet1 edits.
        return cell?.t !== "z" || cell.v != null || cell.f != null;
      })
      .sort().map((address) => [address, sheet[address]?.t, sheet[address]?.v, sheet[address]?.f])
  });
}

function languagePackageSheetSnapshot(packageInfo, sheetName) {
  return sheetCellSnapshot(packageInfo.workbook.Sheets[sheetName] || {});
}

function writeUpdatedLanguagePackage(packageInfo, plan, outputPath, options = {}) {
  assertSafePlan(plan);
  const syncSource = options.syncSource === true;
  const preservedSheets = options.preserveSheets || [];
  preservedSheets.forEach((sheetName) => assertPlanPreservesSheet(packageInfo, plan, sheetName));
  const beforeSnapshots = new Map(preservedSheets.map((sheetName) => [
    sheetName,
    sheetCellSnapshot(packageInfo.workbook.Sheets[sheetName] || {})
  ]));
  plan.updates.forEach((update) => {
    const sheet = packageInfo.workbook.Sheets[update.sheetName];
    const address = XLSX.utils.encode_cell({
      r: update.row,
      c: update.targetColumn
    });
    const existing = sheet[address] || {};
    sheet[address] = { ...existing, t: "s", v: update.translation, w: update.translation };
  });
  if (syncSource) plan.sourceUpdates.forEach((update) => {
    const sheet = packageInfo.workbook.Sheets[update.sheetName];
    const address = XLSX.utils.encode_cell({ r: update.row, c: update.sourceColumn });
    sheet[address] = { ...sheet[address], t: "s", v: update.source, w: update.source };
  });
  const appended = [];
  const appendSection = selectAppendSection(packageInfo, plan);
  plan.newFields.forEach((field) => {
    [appendSection].forEach((section) => {
      const sheet = packageInfo.workbook.Sheets[section.sheetName];
      const range = XLSX.utils.decode_range(sheet["!ref"]);
      const row = range.e.r + 1;
      for (let column = range.s.c; column <= range.e.c; column += 1) {
        const sourceAddress = XLSX.utils.encode_cell({ r: range.e.r, c: column });
        const targetAddress = XLSX.utils.encode_cell({ r: row, c: column });
        if (sheet[sourceAddress]) sheet[targetAddress] = { ...sheet[sourceAddress] };
      }
      const keyAddress = XLSX.utils.encode_cell({ r: row, c: section.keyColumn });
      const sourceAddress = XLSX.utils.encode_cell({ r: row, c: section.sourceColumn });
      const targetAddress = XLSX.utils.encode_cell({ r: row, c: section.targetColumn });
      sheet[keyAddress] = { t: "s", v: field.key, w: field.key };
      sheet[sourceAddress] = { t: "s", v: field.source, w: field.source };
      sheet[targetAddress] = { t: "s", v: field.translation, w: field.translation };
      sheet["!ref"] = XLSX.utils.encode_range({
        s: range.s,
        e: { r: row, c: range.e.c }
      });
      appended.push({
        key: field.key,
        sheetName: section.sheetName,
        row: row,
        rowNumber: row + 1,
        targetColumn: section.targetColumn,
        translation: field.translation
      });
    });
  });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const extension = path.extname(outputPath).toLowerCase();
  XLSX.writeFile(packageInfo.workbook, outputPath, {
    bookType: extension === ".xls" ? "biff8" : "xlsx",
    cellStyles: true
  });

  const verified = readLanguagePackage(outputPath);
  preservedSheets.forEach((sheetName) => {
    if (sheetCellSnapshot(verified.workbook.Sheets[sheetName] || {}) !== beforeSnapshots.get(sheetName)) {
      throw new Error(`生成的语言包 ${sheetName} 与原包不一致，已停止上传。`);
    }
  });
  const failures = [];
  plan.updates.forEach((update) => {
    const sheet = verified.workbook.Sheets[update.sheetName];
    const actual = String(cellValue(sheet, update.row, update.targetColumn) ?? "");
    if (normalizeTranslationForComparison(actual)
      !== normalizeTranslationForComparison(update.translation)) {
      failures.push({
        key: update.key,
        sheetName: update.sheetName,
        rowNumber: update.rowNumber,
        expected: update.translation,
        actual
      });
    }
  });
  appended.forEach((update) => {
    const sheet = verified.workbook.Sheets[update.sheetName];
    const actual = String(cellValue(sheet, update.row, update.targetColumn) ?? "");
    if (normalizeTranslationForComparison(actual)
      !== normalizeTranslationForComparison(update.translation)) {
      failures.push({
        key: update.key,
        sheetName: update.sheetName,
        rowNumber: update.rowNumber,
        expected: update.translation,
        actual
      });
    }
  });
  if (syncSource) plan.sourceUpdates.forEach((update) => {
    const actual = cellValue(verified.workbook.Sheets[update.sheetName],
      update.row, update.sourceColumn);
    if (String(actual) !== update.source) failures.push({ key: update.key, expected: update.source, actual });
  });
  if (failures.length) {
    throw new Error(`语言包生成后回读失败：${failures.length} 个单元格不一致。`);
  }
  return {
    filePath: outputPath,
    fileName: path.basename(outputPath),
    size: fs.statSync(outputPath).size,
    sha256: verified.fingerprint,
    verifiedCellCount: plan.updates.length + (syncSource ? plan.sourceUpdates.length : 0) + appended.length,
    appendedFieldCount: appended.length,
    appendedFields: appended
  };
}

function writeUpdatedLanguagePackageNative(
  inputPath,
  packageInfo,
  parsedDatasheet,
  plan,
  outputPath,
  options = {}
) {
  assertSafePlan(plan);
  const syncSource = options.syncSource === true;
  const preservedSheets = options.preserveSheets || [];
  preservedSheets.forEach((sheetName) => assertPlanPreservesSheet(packageInfo, plan, sheetName));
  const beforeSnapshots = new Map(preservedSheets.map((sheetName) => [
    sheetName,
    sheetCellSnapshot(packageInfo.workbook.Sheets[sheetName] || {})
  ]));
  const instructions = {
    updates: [
      ...plan.updates.map((update) => ({
        sheetName: update.sheetName,
        rowNumber: update.row + 1,
        columnNumber: update.targetColumn + 1,
        value: update.translation
      })),
      ...(syncSource ? plan.sourceUpdates.map((update) => ({
        sheetName: update.sheetName,
        rowNumber: update.row + 1,
        columnNumber: update.sourceColumn + 1,
        value: update.source
      })) : [])
    ],
    appends: [selectAppendSection(packageInfo, plan)].flatMap((section) =>
      plan.newFields.map((field, index) => ({
        sheetName: section.sheetName,
        rowNumber: section.lastDataRow + 2 + index,
        keyColumnNumber: section.keyColumn + 1,
        sourceColumnNumber: section.sourceColumn + 1,
        targetColumnNumber: section.targetColumn + 1,
        value: field.translation,
        key: field.key,
        source: field.source
      }))
    )
  };
  const instructionPath = `${outputPath}.json`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(instructionPath, JSON.stringify(instructions), "utf8");
  try {
    // PowerShell 7 uses late-bound COM and avoids broken Excel PIA registrations.
    // Fall back only when pwsh is missing, never replay a failed workbook write.
    const args = [
      "-NoProfile",
      "-ExecutionPolicy", "Bypass",
      "-File", path.resolve("scripts", "update-language-package-from-plan.ps1"),
      "-InputPath", path.resolve(inputPath),
      "-OutputPath", path.resolve(outputPath),
      "-InstructionPath", path.resolve(instructionPath)
    ];
    const options = { encoding: "utf8", windowsHide: true, timeout: 120000 };
    let result = childProcess.spawnSync("pwsh.exe", args, options);
    if (result.error?.code === "ENOENT") result = childProcess.spawnSync("powershell.exe", args, options);
    if (result.error || result.status !== 0) {
      throw new Error(
        `Excel 原生保存失败：${result.error?.message || result.stderr || result.stdout}`.trim()
      );
    }
    if (!fs.existsSync(outputPath)) {
      throw new Error(`Excel 原生保存未生成语言包：${result.stderr || result.stdout || "未知原因"}`.trim());
    }
  } finally {
    fs.rmSync(instructionPath, { force: true });
  }

  const verified = readLanguagePackage(outputPath);
  preservedSheets.forEach((sheetName) => {
    if (sheetCellSnapshot(verified.workbook.Sheets[sheetName] || {}) !== beforeSnapshots.get(sheetName)) {
      throw new Error(`生成的语言包 ${sheetName} 与原包不一致，已停止上传。`);
    }
  });
  const verificationPlan = planLanguagePackageUpdates(
    verified,
    parsedDatasheet,
    plan.translationHeader
  );
  if (verificationPlan.changedCellCount || verificationPlan.missing.length
    || (syncSource && verificationPlan.sourceChangedCellCount)) {
    throw new Error("语言包经 Excel 保存后回读不一致。");
  }
  if (syncSource && plan.sourceUpdates.some((update) => String(cellValue(
    verified.workbook.Sheets[update.sheetName], update.row, update.sourceColumn
  )) !== update.source)) {
    throw new Error("语言包经 Excel 保存后英文原文回读不一致。");
  }
  return {
    filePath: outputPath,
    fileName: path.basename(outputPath),
    size: fs.statSync(outputPath).size,
    sha256: verified.fingerprint,
    verifiedCellCount: instructions.updates.length + instructions.appends.length,
    appendedFieldCount: instructions.appends.length
  };
}

module.exports = {
  translationChangeCounts,
  normalize,
  parseLanguageDatasheet,
  yellowPublishingDependency,
  resolveDatasheetLanguage,
  findLanguagePackageSections,
  normalizeSourceForComparison,
  normalizeTranslationForComparison,
  workbookContentFingerprint,
  workbookContentFingerprintForGlobalRebase,
  readLanguagePackage,
  languagePackageImportDatasheet,
  planLanguagePackageUpdates,
  planPublishingLanguagePackageUpdates,
  planDatasheetRevisionLanguagePackageUpdates,
  languagePackageKeySnapshot,
  languagePackageSheetSnapshot,
  assertSafePlan,
  assertPlanPreservesSheet,
  writeUpdatedLanguagePackage,
  writeUpdatedLanguagePackageNative
};
