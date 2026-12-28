const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const cheerio = require("cheerio");
const XLSX = require("xlsx");
const { resolvePython } = require("./python-runtime");

const PYTHON_SCRIPT_PATH = path.resolve(__dirname, "..", "..", "..", "scripts", "extract-excel-red-marks.py");

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : delta / max;
  return { h, s, v: max };
}

function normalizeHex(raw) {
  const value = String(raw || "").trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{8}$/.test(value)) {
    if (value.startsWith("00")) return "";
    return value.slice(2);
  }
  return /^[0-9A-F]{6}$/.test(value) ? value : "";
}

function isRedHex(raw) {
  const hex = normalizeHex(raw);
  if (!hex) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if (r < 110 || r <= g + 25 || r <= b + 25) return false;
  const { h, s, v } = rgbToHsv(r, g, b);
  return (h <= 18 || h >= 330) && s >= 0.16 && v >= 0.35;
}

function extractRedMarksFromXlsFallback(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellStyles: true });
  const sheets = {};
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const redCells = [];
    if (sheet?.["!ref"]) {
      const range = XLSX.utils.decode_range(sheet["!ref"]);
      for (let r = range.s.r; r <= range.e.r; r += 1) {
        for (let c = range.s.c; c <= range.e.c; c += 1) {
          const address = XLSX.utils.encode_cell({ r, c });
          const cell = sheet[address];
          const style = cell?.s;
          if (!style) continue;
          const reasons = [];
          const colors = {};
          const fontRgb = normalizeHex(style.font?.color?.rgb || style.font?.color?.argb);
          if (fontRgb && isRedHex(fontRgb)) {
            reasons.push("font");
            colors.font = `#${fontRgb}`;
          }
          const fillType = String(style.patternType || style.fill?.patternType || "").toLowerCase();
          if (fillType && fillType !== "none") {
            const fg = normalizeHex(style.fgColor?.rgb || style.fill?.fgColor?.rgb);
            const bg = normalizeHex(style.bgColor?.rgb || style.fill?.bgColor?.rgb);
            const fillHex = isRedHex(fg) ? fg : (isRedHex(bg) ? bg : "");
            if (fillHex) {
              reasons.push("fill");
              colors.fill = `#${fillHex}`;
            }
          }
          if (reasons.length) {
            redCells.push({
              row: r + 1,
              col: c + 1,
              address,
              reasons,
              colors,
              value: cell.v == null ? "" : String(cell.v)
            });
          }
        }
      }
    }
    sheets[sheetName] = {
      redCells,
      redRows: [...new Set(redCells.map((item) => item.row))].sort((a, b) => a - b)
    };
  }
  return { sheets, engine: "sheetjs-fallback" };
}

function isZipWorkbook(buffer, filePath) {
  if (filePath && /\.xls$/i.test(filePath)) return false;
  return buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

function extractRedMarksFromWorkbook(input, options = {}) {
  const isBuffer = Buffer.isBuffer(input);
  const buffer = isBuffer ? input : fs.readFileSync(input);
  const filePath = isBuffer ? "" : String(input || "");
  if (!isZipWorkbook(buffer, filePath)) {
    return extractRedMarksFromXlsFallback(buffer);
  }
  let targetPath = filePath;
  let cleanup = false;
  if (!targetPath || !/\.xls[xm]$/i.test(targetPath)) {
    targetPath = path.join(os.tmpdir(), `ezviz-red-marks-${Date.now()}-${Math.random().toString(16).slice(2)}.xlsx`);
    fs.writeFileSync(targetPath, buffer);
    cleanup = true;
  }
  try {
    const python = options.python || resolvePython();
    const res = childProcess.spawnSync(python, [PYTHON_SCRIPT_PATH, targetPath], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000
    });
    if (res.error || res.status !== 0) {
      const detail = (res.error?.message || res.stderr || res.stdout || "").trim();
      throw new Error(`读取 Excel 标红信息失败：${detail || "Python 执行失败"}`);
    }
    const parsed = JSON.parse(res.stdout || "{}");
    return { sheets: parsed.sheets || {}, engine: "openpyxl" };
  } finally {
    if (cleanup) fs.rmSync(targetPath, { force: true });
  }
}

function normalizeCellText(value) {
  return String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function filterDatasheetRedRows(parsedDatasheet, redMarks, translationHeader) {
  const sheetData = redMarks?.sheets?.[parsedDatasheet.sheetName] || { redCells: [], redRows: [] };
  const targetColIndex = parsedDatasheet.headerColumns?.[translationHeader];
  if (!Number.isInteger(targetColIndex)) {
    throw new Error(`语言包 Datasheet 译文列不存在：${translationHeader}`);
  }
  const targetCol1Based = targetColIndex + 1;
  const cellsByRow = new Map();
  for (const cell of sheetData.redCells || []) {
    if (cell.row <= 1) continue; // Ignore header row.
    const list = cellsByRow.get(cell.row) || [];
    list.push(cell);
    cellsByRow.set(cell.row, list);
  }
  const matchedRows = [];
  const filteredRows = [];
  for (const entry of parsedDatasheet.rows || []) {
    const rowCells = cellsByRow.get(entry.rowNumber) || [];
    const hitReasons = [];
    const hitAddresses = [];
    for (const cell of rowCells) {
      if (cell.col === 1) {
        hitReasons.push("field-key");
        hitAddresses.push(cell.address);
      } else if (cell.col === 2) {
        hitReasons.push("source-text");
        hitAddresses.push(cell.address);
      } else if (cell.col === targetCol1Based) {
        hitReasons.push("translation");
        hitAddresses.push(cell.address);
      }
    }
    if (hitReasons.length) {
      filteredRows.push(entry);
      matchedRows.push({
        key: entry.key,
        rowNumber: entry.rowNumber,
        reasons: [...new Set(hitReasons)],
        addresses: hitAddresses
      });
    }
  }
  return {
    filteredDatasheet: {
      ...parsedDatasheet,
      rows: filteredRows,
      redOnlyApplied: true
    },
    matchedRows,
    skippedUnmarkedCount: (parsedDatasheet.rows || []).length - filteredRows.length,
    totalRedCellsInSheet: (sheetData.redCells || []).filter((c) => c.row > 1).length
  };
}

function collectSpecRedRowNumbers(sheetName, language, redMarks, options = {}) {
  const sheetData = redMarks?.sheets?.[sheetName] || { redCells: [] };
  const startCol1 = Number.isInteger(language?.startColumn) ? language.startColumn + 1 : 1;
  const allowedCols = new Set([startCol1, startCol1 + 1]);
  const includeEnglishColumns = options.includeEnglishColumns !== false;
  if (includeEnglishColumns && Number.isInteger(options.englishStartColumn)) {
    allowedCols.add(options.englishStartColumn + 1);
    allowedCols.add(options.englishStartColumn + 2);
  }
  const headerRow1Based = Number.isInteger(options.headerRow) ? options.headerRow + 1 : 1;
  const redByRow = new Map();
  for (const cell of sheetData.redCells || []) {
    if (cell.row <= headerRow1Based) continue;
    if (!allowedCols.has(cell.col)) continue;
    const list = redByRow.get(cell.row) || [];
    list.push({
      address: cell.address,
      col: cell.col,
      scope: cell.col === startCol1 || cell.col === startCol1 + 1 ? "target" : "english",
      reasons: cell.reasons
    });
    redByRow.set(cell.row, list);
  }
  return redByRow;
}

function applyRedSpecRowsToCurrentHtml(currentHtml, parsedWorkbook, language, redMarks, options = {}) {
  const englishLang = parsedWorkbook?.languages?.[0];
  const redByExcelRow = collectSpecRedRowNumbers(
    parsedWorkbook.sheetName,
    language,
    redMarks,
    {
      englishStartColumn: englishLang?.startColumn,
      headerRow: parsedWorkbook.headerRow ?? 0,
      includeEnglishColumns: options.includeEnglishColumns !== false
    }
  );
  if (!redByExcelRow.size) {
    return {
      html: String(currentHtml || ""),
      changed: false,
      redOnlyApplied: true,
      matchedRows: [],
      skippedUnmarkedCount: (language.rows || []).filter(Boolean).length,
      message: `${language.header} 没有检测到标红单元格，保持现有 Specification 不变。`
    };
  }
  const $ = cheerio.load(String(currentHtml || ""));
  const container = $(".p960").first();
  const table = container.find("table.pro_infobox").first();
  if (!container.length || !table.length) {
    throw new Error("当前站点 Specification 不是可识别的 p960 / pro_infobox 表格结构，无法按标红局部修订；请改用整表模式。");
  }
  const trs = table.find("tr").toArray();
  const visibleRows = (language.rows || []).filter(Boolean);
  const sameRowCount = visibleRows.length === trs.length;
  const matchedRows = [];
  let updatedCount = 0;

  for (let idx = 0; idx < visibleRows.length; idx += 1) {
    const items = visibleRows[idx];
    const excelRow = items.find((item) => Number.isInteger(item?.rowNumber))?.rowNumber;
    if (!excelRow || !redByExcelRow.has(excelRow)) continue;

    let targetTr = null;
    if (sameRowCount) {
      targetTr = trs[idx];
    } else {
      const label = normalizeCellText(items[0]?.value);
      const isSingleValueContinuation = items.length === 1 && String(items[0]?.name || "").startsWith("B");
      if (!label || isSingleValueContinuation) {
        throw new Error(
          `Specification 行数与线上不一致（Excel ${visibleRows.length} 行 / 线上 ${trs.length} 行），`
          + `无法唯一定位第 ${excelRow} 行（${label || "续行"}）。请先核对结构或取消“仅修订标红”。`
        );
      }
      const hits = trs.filter((tr) => normalizeCellText($(tr).find("th,td").first().text()) === label);
      if (hits.length !== 1) {
        throw new Error(
          `Specification 按字段名“${label}”（Excel 第 ${excelRow} 行）匹配到 ${hits.length} 行，无法安全局部修订。`
        );
      }
      targetTr = hits[0];
    }

    const rowEl = $(targetTr);
    const cells = rowEl.find("th,td").toArray();
    if (!cells.length) {
      throw new Error(`线上 Specification 第 ${idx + 1} 行没有可更新的单元格。`);
    }
    const before = cells.map((c) => normalizeCellText($(c).text()));
    const after = [];
    let rowChanged = false;
    // Match paired A/B or single-cell title/continuation rows without changing existing layout attributes.
    if (cells.length === items.length) {
      items.forEach((item, cellIdx) => {
        const nextText = normalizeCellText(item.value);
        const cellEl = $(cells[cellIdx]);
        after.push(nextText);
        if (normalizeCellText(cellEl.text()) !== nextText) {
          cellEl.text(nextText);
          rowChanged = true;
        }
      });
    } else if (items.length === 1 && String(items[0]?.name || "").startsWith("B") && cells.length === 2) {
      const nextText = normalizeCellText(items[0].value);
      const valueEl = $(cells[1]);
      after.push(before[0], nextText);
      if (normalizeCellText(valueEl.text()) !== nextText) {
        valueEl.text(nextText);
        rowChanged = true;
      }
    } else {
      throw new Error(
        `Specification 第 ${excelRow} 行列数与线上不匹配（Excel ${items.length} 列 / 线上 ${cells.length} 列），无法安全局部修订。`
      );
    }

    if (idx === 0 && options.syncTitleOnFirstRow && rowChanged && after[0]) {
      const titleEl = container.find(".pro-title").first();
      if (titleEl.length) titleEl.text(after[0]);
    }
    if (rowChanged) updatedCount += 1;
    matchedRows.push({
      excelRow,
      tableRow: idx + 1,
      addresses: redByExcelRow.get(excelRow).map((item) => item.address),
      scopes: [...new Set(redByExcelRow.get(excelRow).map((item) => item.scope))],
      before,
      after,
      changed: rowChanged
    });
  }

  // Warn if a red Excel row wasn't present in visibleRows (e.g. empty/status row).
  const unmatchedExcelRows = [...redByExcelRow.keys()].filter(
    (r) => !matchedRows.some((m) => m.excelRow === r)
  );
  if (unmatchedExcelRows.length && !matchedRows.length) {
    throw new Error(`检测到标红行（第 ${unmatchedExcelRows.join("、")} 行），但没有匹配到可更新的 Specification 数据行。`);
  }

  return {
    html: $.html(container),
    changed: updatedCount > 0,
    updatedCount,
    redOnlyApplied: true,
    matchedRows,
    unmatchedExcelRows,
    skippedUnmarkedCount: Math.max(0, visibleRows.length - matchedRows.length)
  };
}

module.exports = {
  isRedHex,
  extractRedMarksFromWorkbook,
  filterDatasheetRedRows,
  collectSpecRedRowNumbers,
  applyRedSpecRowsToCurrentHtml
};
