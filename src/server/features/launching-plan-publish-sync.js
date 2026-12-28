const XLSX = require("xlsx");
const {
  DEFAULT_SPREADSHEET_ID,
  buildSpreadsheetUrl,
  normalizeCellText
} = require("./launching-plan-monitor");
const {
  DEFAULT_STATUS_SHEET_GID,
  DEFAULT_STATUS_SHEET_TITLE,
  normalizeProductName,
  quoteSheetTitle,
  matchKeysForSite
} = require("./category-live-sync");

function isLaunchingPlanSyncEnabled(body) {
  const raw = body?.syncLaunchingPlan;
  if (raw === undefined || raw === null || String(raw).trim() === "") return true;
  return ["1", "true", "on", "yes"].includes(String(raw).trim().toLowerCase());
}

function isFormula(value) {
  return typeof value === "string" && value.trimStart().startsWith("=");
}

function findSheetBySiteCode(sheets = [], siteCode = "") {
  const code = normalizeCellText(siteCode).toLowerCase();
  if (!code) return null;
  const normalizedTarget = code === "hq" ? "global" : code;
  return sheets.find((sheet) => {
    const title = normalizeCellText(sheet.title || "").toLowerCase();
    return title === code || title === normalizedTarget;
  }) || null;
}

function detectMasterSiteColumns(rows = [], formulas = []) {
  const headerRow = rows[1] || rows[0] || [];
  const subHeaderRow = rows[2] || rows[1] || [];
  const headerIdx = rows.findIndex((row) => (row || []).some((cell) => /^product$/i.test(normalizeCellText(cell))));
  const productRowIdx = headerIdx >= 0 ? headerIdx : 1;
  const subRowIdx = productRowIdx + 1 < rows.length ? productRowIdx + 1 : productRowIdx;
  const effectiveHeader = rows[productRowIdx] || headerRow;
  const effectiveSub = rows[subRowIdx] || subHeaderRow;

  const productCol = Math.max(0, effectiveHeader.findIndex((cell) => /^product$/i.test(normalizeCellText(cell))));
  const siteCols = new Map();
  let lastSiteHeader = "";
  const maxCols = Math.max(effectiveHeader.length, effectiveSub.length);
  for (let c = 0; c < maxCols; c += 1) {
    const top = normalizeCellText(effectiveHeader[c]);
    if (top) lastSiteHeader = top;
    const sub = normalizeCellText(effectiveSub[c]);
    if (/page\s*status/i.test(sub) && !/global/i.test(lastSiteHeader) && lastSiteHeader) {
      const code = lastSiteHeader.toLowerCase();
      if (!siteCols.has(code)) {
        siteCols.set(code, {
          colIndex: c,
          colLetter: XLSX.utils.encode_col(c),
          siteHeader: lastSiteHeader,
          headerFormula: String(formulas[productRowIdx + 2]?.[c] || "")
        });
      }
    }
  }
  return {
    headerRowIndex: productRowIdx,
    subHeaderRowIndex: subRowIdx,
    dataStartRowIndex: subRowIdx + 1,
    productCol,
    siteCols
  };
}

function detectChildPageStatusColumn(rows = []) {
  const limit = Math.min(6, rows.length);
  let headerRowIndex = -1;
  let productCol = 0;
  for (let r = 0; r < limit; r += 1) {
    const row = rows[r] || [];
    const idx = row.findIndex((cell) => /^product$/i.test(normalizeCellText(cell)));
    if (idx >= 0) {
      headerRowIndex = r;
      productCol = idx;
      break;
    }
  }
  const subRowIdx = headerRowIndex >= 0 && headerRowIndex + 1 < rows.length ? headerRowIndex + 1 : 2;
  const searchRows = [subRowIdx, ...Array.from({ length: limit }, (_v, i) => i).filter((i) => i !== subRowIdx)];
  let pageStatusCol = -1;
  for (const r of searchRows) {
    const row = rows[r] || [];
    for (let c = row.length - 1; c >= 0; c -= 1) {
      const text = normalizeCellText(row[c]);
      if (/详情页上线情况/.test(text) || (/page\s*status/i.test(text) && !/global/i.test(text))) {
        pageStatusCol = c;
        break;
      }
    }
    if (pageStatusCol >= 0) break;
  }
  if (pageStatusCol < 0) return null;
  return {
    productCol,
    pageStatusCol,
    colLetter: XLSX.utils.encode_col(pageStatusCol),
    dataStartRowIndex: headerRowIndex >= 0 ? headerRowIndex + 2 : 3
  };
}

function matchProductRows(rows = [], productCol = 0, dataStartRowIndex = 3, productName = "", siteCode = "") {
  const keys = new Set(matchKeysForSite(productName, siteCode));
  const matches = [];
  for (let r = dataStartRowIndex; r < rows.length; r += 1) {
    const rawName = normalizeCellText(rows[r]?.[productCol]);
    if (!rawName) continue;
    const norm = normalizeProductName(rawName);
    if (keys.has(norm)) matches.push({ rowIndex: r, rowNumber: r + 1, productName: rawName });
  }
  return matches;
}

function planLaunchingPlanPublishUpdates({
  masterSheet,
  childSheets = [],
  items = [],
  statusSheetTitle = DEFAULT_STATUS_SHEET_TITLE
}) {
  const masterRows = masterSheet?.values || [];
  const masterFormulas = masterSheet?.formulas || [];
  const masterLayout = detectMasterSiteColumns(masterRows, masterFormulas);
  const updates = [];
  const missing = [];
  const ambiguous = [];
  const skipped = [];
  const notes = [];
  const childByCode = new Map();
  for (const sheet of childSheets) {
    const key = normalizeCellText(sheet.title).toLowerCase();
    if (key) childByCode.set(key, sheet);
  }

  for (const item of items) {
    const productName = normalizeCellText(item.productName);
    const siteCode = normalizeCellText(item.siteCode).toLowerCase();
    if (!productName || !siteCode) continue;

    // 1. Master sheet (Product Status)
    const masterMatches = matchProductRows(
      masterRows,
      masterLayout.productCol,
      masterLayout.dataStartRowIndex,
      productName,
      siteCode
    );
    const masterCol = masterLayout.siteCols.get(siteCode);
    const masterTitle = masterSheet?.title || statusSheetTitle;

    // 2. Child sheet (country tab, trimmed for trailing/leading spaces like " TH", " LA", "ARG ")
    const childSheet = childByCode.get(siteCode) || findSheetBySiteCode(childSheets, siteCode);
    const childLayout = childSheet ? detectChildPageStatusColumn(childSheet.values || []) : null;
    const childMatches = childSheet && childLayout
      ? matchProductRows(childSheet.values || [], childLayout.productCol, childLayout.dataStartRowIndex, productName, siteCode)
      : [];

    if (!masterMatches.length && !childMatches.length) {
      missing.push({
        siteCode,
        productName,
        scope: "master+child",
        reason: `总表 ${masterTitle} 与分表 ${childSheet?.title || siteCode.toUpperCase()} 中均未找到产品「${productName}」`
      });
      continue;
    }
    if (masterMatches.length > 1 || childMatches.length > 1) {
      ambiguous.push({
        siteCode,
        productName,
        masterCount: masterMatches.length,
        childCount: childMatches.length,
        reason: `匹配到多行同名产品（总表 ${masterMatches.length} 行，分表 ${childMatches.length} 行），请人工确认`
      });
      continue;
    }
    if (!masterMatches.length) {
      missing.push({
        siteCode,
        productName,
        scope: "master",
        reason: `总表 ${masterTitle} 中未找到产品「${productName}」`
      });
    }
    if (childSheet && childLayout && !childMatches.length) {
      missing.push({
        siteCode,
        productName,
        scope: "child",
        reason: `分表 ${childSheet.title} 中未找到产品「${productName}」`
      });
    }

    // Decide writes safely: never overwrite a formula or existing non-empty value.
    let wroteMaster = false;
    if (masterMatches.length === 1 && masterCol) {
      const mRow = masterMatches[0];
      const cellFormula = String(masterFormulas[mRow.rowIndex]?.[masterCol.colIndex] || "");
      const cellValue = normalizeCellText(masterRows[mRow.rowIndex]?.[masterCol.colIndex]);
      const colHasArrayFormula = isFormula(masterCol.headerFormula);
      const range = `${quoteSheetTitle(masterTitle)}!${masterCol.colLetter}${mRow.rowNumber}`;
      if (isFormula(cellFormula) || colHasArrayFormula) {
        skipped.push({ scope: "master", siteCode, productName, range, reason: "formula-protected" });
        notes.push(`${siteCode} 总表 ${range} 当前为 XLOOKUP 公式，未直接覆盖；将改写子表联动或请先迁移表格公式方向。`);
      } else if (cellValue) {
        skipped.push({ scope: "master", siteCode, productName, range, reason: "already-filled", currentValue: cellValue });
      } else {
        updates.push({
          scope: "master",
          siteCode,
          productName,
          sheetTitle: masterTitle,
          rowNumber: mRow.rowNumber,
          colIndex: masterCol.colIndex,
          range,
          value: "Live"
        });
        wroteMaster = true;
      }
    } else if (masterMatches.length === 1 && !masterCol) {
      notes.push(`总表 ${masterTitle} 尚未包含站点列 ${siteCode.toUpperCase()}，仅检查子表。`);
    }

    if (childSheet && childLayout && childMatches.length === 1) {
      const cRow = childMatches[0];
      const cFormula = String(childSheet.formulas?.[cRow.rowIndex]?.[childLayout.pageStatusCol] || "");
      const cValue = normalizeCellText(childSheet.values?.[cRow.rowIndex]?.[childLayout.pageStatusCol]);
      const range = `${quoteSheetTitle(childSheet.title)}!${childLayout.colLetter}${cRow.rowNumber}`;
      if (isFormula(cFormula)) {
        skipped.push({ scope: "child", siteCode, productName, range, reason: "formula-linked" });
      } else if (cValue) {
        skipped.push({ scope: "child", siteCode, productName, range, reason: "already-filled", currentValue: cValue });
      } else {
        updates.push({
          scope: "child",
          siteCode,
          productName,
          sheetTitle: childSheet.title,
          rowNumber: cRow.rowNumber,
          colIndex: childLayout.pageStatusCol,
          range,
          value: "Live",
          syncedWithMaster: wroteMaster
        });
      }
    } else if (!childSheet) {
      missing.push({
        siteCode,
        productName,
        scope: "child-sheet",
        reason: `表格中不存在站点 ${siteCode.toUpperCase()} 对应的国家分表`
      });
    }
  }

  return { updates, missing, ambiguous, skipped, notes };
}

function createLaunchingPlanPublishSync(deps = {}) {
  const ga4Feature = deps.ga4Feature;
  const spreadsheetId = deps.spreadsheetId || DEFAULT_SPREADSHEET_ID;
  const statusSheetTitle = deps.statusSheetTitle || DEFAULT_STATUS_SHEET_TITLE;
  const statusSheetGid = Number(deps.statusSheetGid ?? DEFAULT_STATUS_SHEET_GID);
  const logLine = deps.logLine || (() => {});

  async function sync(items = [], logs = []) {
    const cleanItems = (items || []).filter((item) => item?.productName && item?.siteCode);
    if (!cleanItems.length) {
      return {
        status: "no-items",
        spreadsheetId,
        spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, statusSheetGid),
        updatedCount: 0,
        updates: [],
        missing: [],
        ambiguous: [],
        skipped: [],
        notes: []
      };
    }
    const gStatus = ga4Feature?.status?.();
    if (!gStatus?.connected || !gStatus?.sheetsConnected || typeof ga4Feature.readSpreadsheetValues !== "function") {
      const msg = "上线计划表写入通道未连接或未授权 Google Sheets，请先在设置中完成 Google 授权后再试。";
      logLine(logs, `上线计划表同步跳过：${msg}`);
      return {
        status: "auth-required",
        spreadsheetId,
        spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, statusSheetGid),
        error: msg,
        updatedCount: 0,
        updates: [],
        missing: [],
        ambiguous: [],
        skipped: [],
        notes: [msg]
      };
    }
    try {
      const meta = await ga4Feature.readSpreadsheetSheetList(spreadsheetId);
      const sheetList = meta?.sheets || meta || [];
      const masterMeta = sheetList.find((s) => s.title === statusSheetTitle || Number(s.sheetId) === statusSheetGid);
      if (!masterMeta) throw new Error(`未在上线计划表中找到总表 ${statusSheetTitle}（gid=${statusSheetGid}）。`);

      const siteCodes = [...new Set(cleanItems.map((i) => normalizeCellText(i.siteCode).toLowerCase()))];
      const childMetas = [];
      for (const code of siteCodes) {
        const hit = findSheetBySiteCode(sheetList, code);
        if (hit && !childMetas.some((c) => c.title === hit.title)) childMetas.push(hit);
      }

      const ranges = [`${quoteSheetTitle(masterMeta.title)}!A1:BL1200`];
      for (const child of childMetas) {
        ranges.push(`${quoteSheetTitle(child.title)}!A1:J1450`);
      }
      const [valResp, formResp] = await Promise.all([
        ga4Feature.readSpreadsheetValues(spreadsheetId, ranges, { valueRenderOption: "FORMATTED_VALUE" }),
        ga4Feature.readSpreadsheetValues(spreadsheetId, ranges, { valueRenderOption: "FORMULA" })
      ]);
      const valRanges = valResp?.valueRanges || [];
      const formRanges = formResp?.valueRanges || [];
      const masterSheet = {
        title: masterMeta.title,
        values: valRanges[0]?.values || [],
        formulas: formRanges[0]?.values || []
      };
      const childSheets = childMetas.map((child, idx) => ({
        title: child.title,
        values: valRanges[idx + 1]?.values || [],
        formulas: formRanges[idx + 1]?.values || []
      }));

      const plan = planLaunchingPlanPublishUpdates({
        masterSheet,
        childSheets,
        items: cleanItems,
        statusSheetTitle
      });
      if (plan.updates.length) {
        await ga4Feature.batchUpdateSpreadsheetValues(
          spreadsheetId,
          plan.updates.map((u) => ({ range: u.range, values: [[u.value]] })),
          { valueInputOption: "RAW" }
        );
        logLine(logs, `上线计划表已写入 ${plan.updates.length} 个 Live 单元格。`);
      }
      if (plan.missing.length || plan.ambiguous.length) {
        logLine(logs, `上线计划表有 ${plan.missing.length} 条未找到、${plan.ambiguous.length} 条重名冲突，已返回前端弹窗提示。`);
      }
      return {
        status: plan.missing.length || plan.ambiguous.length
          ? "needs-confirmation"
          : (plan.updates.length ? "updated" : "no-change"),
        spreadsheetId,
        spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, statusSheetGid),
        updatedCount: plan.updates.length,
        ...plan
      };
    } catch (error) {
      const msg = error?.message || String(error);
      logLine(logs, `上线计划表同步失败（不影响已上架产品）：${msg}`);
      return {
        status: "error",
        spreadsheetId,
        spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, statusSheetGid),
        error: msg,
        updatedCount: 0,
        updates: [],
        missing: [],
        ambiguous: [],
        skipped: [],
        notes: [msg]
      };
    }
  }

  return { sync };
}

module.exports = {
  isLaunchingPlanSyncEnabled,
  findSheetBySiteCode,
  detectMasterSiteColumns,
  detectChildPageStatusColumn,
  matchProductRows,
  planLaunchingPlanPublishUpdates,
  createLaunchingPlanPublishSync
};
