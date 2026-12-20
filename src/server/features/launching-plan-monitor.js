const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");

const DEFAULT_SPREADSHEET_ID = "1WB-qHIK6_jjH56ubzytJyOerl_HsrYJ08zslkMg3Vig";
const DEFAULT_SHEET_GID = 972482843;
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FAILED_RETRY_MS = 6 * 60 * 60 * 1000;
const SKIPPED_SHEET_NAMES = new Set(["read me", "readme", "product status"]);

function buildSpreadsheetUrl(spreadsheetId = DEFAULT_SPREADSHEET_ID, gid = DEFAULT_SHEET_GID, range = "") {
  const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
  const hasGid = gid !== null && gid !== undefined && gid !== "";
  const query = hasGid ? `?gid=${encodeURIComponent(String(gid))}` : "";
  const hashParts = [];
  if (hasGid) hashParts.push(`gid=${encodeURIComponent(String(gid))}`);
  if (range) hashParts.push(`range=${encodeURIComponent(String(range))}`);
  const hash = hashParts.length ? `#${hashParts.join("&")}` : "";
  return `${base}${query}${hash}`;
}

function normalizeCellText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLaunchTimeNotApplicable(value) {
  const text = normalizeCellText(value);
  if (!text) return false;
  const lower = text.toLowerCase();
  if (/^(n\s*[/\\.\-]?\s*a\.?|not\s*applicable|none|nil|null|no\s*need)$/i.test(lower)) {
    return true;
  }
  if (/^[-–—_/\\]+$/.test(lower)) {
    return true;
  }
  if (/^(do\s*not\s*launch|don'?t\s*launch|dont\s*launch|not\s*launch(ing)?|no\s*launch|won'?t\s*launch|not\s*for\s*launch|cancelled|canceled|cancel)$/i.test(lower)) {
    return true;
  }
  if (/^(无|暂无|不上市|不上架|不发布|不上线|无需上线|不适用|取消|取消上市|暂不上市)$/.test(text)) {
    return true;
  }
  return false;
}

function isTranslationReturnedChecked(value) {
  const text = normalizeCellText(value);
  if (!text) return false;
  if (/[√✓✔☑✅]/.test(text)) return true;
  return /^(true|yes|y|是)$/i.test(text);
}

function isPageStatusLive(value) {
  const text = normalizeCellText(value);
  if (!text) return false;
  return /^(live|online|已上线)$/i.test(text);
}

function detectLaunchingPlanColumns(rows = [], sheetTitle = "") {
  const normalizedTitle = normalizeCellText(sheetTitle).toLowerCase();
  if (SKIPPED_SHEET_NAMES.has(normalizedTitle)) return null;

  const maxHeaderRow = Math.min(5, rows.length);
  for (let rowIndex = 0; rowIndex < maxHeaderRow; rowIndex += 1) {
    const row = rows[rowIndex] || [];
    let productCol = -1;
    let launchTimeCol = -1;
    let fallbackLaunchTimeCol = -1;
    let translationCol = -1;
    let pageStatusCol = -1;

    for (let col = 0; col < row.length; col += 1) {
      const header = normalizeCellText(row[col]);
      if (!header) continue;
      if (productCol < 0 && /^product$/i.test(header)) {
        productCol = col;
      }
      if (/到货售卖时间/.test(header)) {
        launchTimeCol = col;
      } else if (
        fallbackLaunchTimeCol < 0
        && /(launch|lauch|delivery)\s*time/i.test(header)
        && !/global|上市时间\s*-\s*gtm/i.test(header)
      ) {
        fallbackLaunchTimeCol = col;
      }
      if (translationCol < 0 && /(translation\s*(returned|version)|语言包是否返还)/i.test(header)) {
        translationCol = col;
      }
      if (pageStatusCol < 0 && /(page\s*status|详情页上线情况)/i.test(header) && !/global/i.test(header)) {
        pageStatusCol = col;
      }
    }

    const effectiveLaunchCol = launchTimeCol >= 0 ? launchTimeCol : fallbackLaunchTimeCol;
    if (effectiveLaunchCol >= 0 && translationCol >= 0 && pageStatusCol >= 0) {
      if (productCol < 0) {
        for (let r = 0; r <= rowIndex; r += 1) {
          const idx = (rows[r] || []).findIndex((cell) => /^product$/i.test(normalizeCellText(cell)));
          if (idx >= 0) {
            productCol = idx;
            break;
          }
        }
      }
      return {
        headerRowIndex: rowIndex,
        productCol: productCol >= 0 ? productCol : 0,
        launchTimeCol: effectiveLaunchCol,
        translationCol,
        pageStatusCol,
        launchTimeHeader: normalizeCellText(row[effectiveLaunchCol]),
        translationHeader: normalizeCellText(row[translationCol]),
        pageStatusHeader: normalizeCellText(row[pageStatusCol])
      };
    }
  }
  return null;
}

function analyzeLaunchingPlanSheet({ sheetId, title, values = [], spreadsheetId = DEFAULT_SPREADSHEET_ID }) {
  const columns = detectLaunchingPlanColumns(values, title);
  if (!columns) return null;

  const sheetTitle = normalizeCellText(title) || `Sheet ${sheetId}`;
  const issues = [];
  let rowCount = 0;

  for (let rowIndex = columns.headerRowIndex + 1; rowIndex < values.length; rowIndex += 1) {
    const row = values[rowIndex] || [];
    const product = normalizeCellText(row[columns.productCol]);
    const launchTime = normalizeCellText(row[columns.launchTimeCol]);
    const translationReturned = normalizeCellText(row[columns.translationCol]);
    const pageStatus = normalizeCellText(row[columns.pageStatusCol]);

    if (!product && !launchTime && !translationReturned && !pageStatus) continue;
    rowCount += 1;

    if (
      !isLaunchTimeNotApplicable(launchTime)
      && isTranslationReturnedChecked(translationReturned)
      && !isPageStatusLive(pageStatus)
    ) {
      const rowNumber = rowIndex + 1;
      issues.push({
        sheetId,
        sheetTitle,
        rawSheetTitle: title,
        rowNumber,
        product: product || "(未填产品名)",
        launchTime,
        launchTimeDisplay: launchTime || "(未填写)",
        launchTimeBlank: !launchTime,
        translationReturned,
        pageStatus,
        pageStatusDisplay: pageStatus || "未上线（空）",
        reason: launchTime
          ? `Launch time 为「${launchTime}」（非 N/A），Translation Returned Status 已打勾，但 Page Status 未上线`
          : "Launch time 未填写 N/A（当前为空），Translation Returned Status 已打勾，但 Page Status 未上线",
        sheetUrl: buildSpreadsheetUrl(spreadsheetId, sheetId, `A${rowNumber}`)
      });
    }
  }

  return {
    sheetId,
    sheetTitle,
    rawSheetTitle: title,
    rowCount,
    issueCount: issues.length,
    sheetUrl: buildSpreadsheetUrl(spreadsheetId, sheetId),
    columns,
    issues
  };
}

function analyzeLaunchingPlanWorkbook({
  spreadsheetId = DEFAULT_SPREADSHEET_ID,
  defaultGid = DEFAULT_SHEET_GID,
  spreadsheetTitle = "",
  sheets = [],
  checkedAt = new Date().toISOString()
}) {
  const scannedSheets = [];
  const skippedSheets = [];
  const issues = [];
  let totalRowsChecked = 0;

  for (const sheet of sheets) {
    if (sheet.hidden) {
      skippedSheets.push(normalizeCellText(sheet.title) || String(sheet.sheetId));
      continue;
    }
    const analyzed = analyzeLaunchingPlanSheet({
      sheetId: sheet.sheetId,
      title: sheet.title,
      values: sheet.values || [],
      spreadsheetId
    });
    if (!analyzed) {
      skippedSheets.push(normalizeCellText(sheet.title) || String(sheet.sheetId));
      continue;
    }
    totalRowsChecked += analyzed.rowCount;
    scannedSheets.push({
      sheetId: analyzed.sheetId,
      sheetTitle: analyzed.sheetTitle,
      rowCount: analyzed.rowCount,
      issueCount: analyzed.issueCount,
      sheetUrl: analyzed.sheetUrl
    });
    issues.push(...analyzed.issues);
  }

  const affectedSheets = scannedSheets
    .filter((sheet) => sheet.issueCount > 0)
    .map((sheet) => sheet.sheetTitle);

  return {
    spreadsheetId,
    spreadsheetTitle: spreadsheetTitle || "[NEW] Website Product Launching Plan",
    spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, defaultGid),
    checkedAt,
    totalSheets: scannedSheets.length,
    totalRowsChecked,
    issueCount: issues.length,
    affectedSheets,
    scannedSheets,
    skippedSheets,
    issues
  };
}

function safeCell(value) {
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function timestamp(value = new Date()) {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function writeLaunchingPlanExcelReport(result, options = {}) {
  const outputDir = options.outputDir || path.resolve("outputs", "launching-plan-monitor");
  fs.mkdirSync(outputDir, { recursive: true });
  const filename = options.filename || `launching-plan-monitor-${timestamp(result.checkedAt || new Date())}.xlsx`;
  const outputPath = path.join(outputDir, filename);

  const summaryRows = [
    ["字段", "内容"],
    ["表格名称", result.spreadsheetTitle || ""],
    ["表格链接", result.spreadsheetUrl || ""],
    ["监测时间", result.checkedAt || ""],
    ["扫描区域工作表数", result.totalSheets || 0],
    ["检测数据行数", result.totalRowsChecked || 0],
    ["异常记录数", result.issueCount || 0],
    ["涉及区域", (result.affectedSheets || []).join(", ") || "无"]
  ].map((row) => row.map(safeCell));

  const issueRows = [[
    "区域 / 工作表",
    "行号",
    "产品名称 (Product)",
    "Launch / Delivery time",
    "Translation Returned Status",
    "Page Status",
    "异常说明",
    "定位链接"
  ]];
  for (const issue of result.issues || []) {
    issueRows.push([
      issue.sheetTitle,
      issue.rowNumber,
      issue.product,
      issue.launchTimeDisplay || issue.launchTime || "",
      issue.translationReturned,
      issue.pageStatusDisplay || issue.pageStatus || "",
      issue.reason,
      issue.sheetUrl
    ].map(safeCell));
  }
  if (issueRows.length === 1) {
    issueRows.push(["", "", "", "", "", "", "本次监测未发现异常记录", ""]);
  }

  const sheetRows = [["区域 / 工作表", "检测行数", "异常数", "工作表链接"]];
  for (const sheet of result.scannedSheets || []) {
    sheetRows.push([sheet.sheetTitle, sheet.rowCount, sheet.issueCount, sheet.sheetUrl].map(safeCell));
  }

  const workbook = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  const issuesSheet = XLSX.utils.aoa_to_sheet(issueRows);
  const statsSheet = XLSX.utils.aoa_to_sheet(sheetRows);

  summarySheet["!cols"] = [{ wch: 22 }, { wch: 76 }];
  issuesSheet["!cols"] = [
    { wch: 14 }, { wch: 8 }, { wch: 28 }, { wch: 22 }, { wch: 24 }, { wch: 18 }, { wch: 52 }, { wch: 68 }
  ];
  issuesSheet["!autofilter"] = { ref: issuesSheet["!ref"] };
  statsSheet["!cols"] = [{ wch: 16 }, { wch: 12 }, { wch: 12 }, { wch: 68 }];
  statsSheet["!autofilter"] = { ref: statsSheet["!ref"] };

  XLSX.utils.book_append_sheet(workbook, summarySheet, "监测摘要");
  XLSX.utils.book_append_sheet(workbook, issuesSheet, "异常清单");
  XLSX.utils.book_append_sheet(workbook, statsSheet, "各站点统计");
  XLSX.writeFile(workbook, outputPath, { compression: true });
  return outputPath;
}

function readState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return {};
  }
}

function writeState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), "utf8");
}

function createLaunchingPlanMonitor(options = {}) {
  const sheetsFeature = options.sheetsFeature;
  const liveSync = options.liveSync;
  const liveSyncEnabled = Boolean(liveSync) && options.liveSyncEnabled !== false;
  const spreadsheetId = options.spreadsheetId || DEFAULT_SPREADSHEET_ID;
  const defaultGid = options.defaultGid ?? DEFAULT_SHEET_GID;
  const intervalMs = Math.max(60000, Number(options.intervalMs) || ONE_WEEK_MS);
  const checkEveryMs = Math.max(15000, Number(options.checkEveryMs) || 5 * 60 * 1000);
  const statePath = options.statePath || path.resolve("runtime", "launching-plan-monitor-state.json");
  const outputDir = options.outputDir || path.resolve("outputs", "launching-plan-monitor");
  const nowFn = options.now || (() => Date.now());
  const writeReport = options.writeReport !== false;

  let state = readState(statePath);
  let timer = null;
  let startupTimer = null;
  let runningPromise = null;

  function persist(patch) {
    state = { ...state, ...patch };
    writeState(statePath, state);
  }

  function nextRunTimestamp() {
    if (state.nextRunAt) {
      const parsed = new Date(state.nextRunAt).getTime();
      if (Number.isFinite(parsed)) return parsed;
    }
    return nowFn();
  }

  function getState() {
    const auth = options.ga4Feature?.status?.();
    return {
      googleConnected: Boolean(auth?.connected),
      sheetsConnected: Boolean(auth?.sheetsConnected),
      enabled: true,
      spreadsheetId,
      defaultGid,
      spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, defaultGid),
      intervalMs,
      intervalDays: Number((intervalMs / 86400000).toFixed(2)),
      running: Boolean(runningPromise),
      sourceType: auth?.sheetsConnected ? "google-sheets" : "shared-link",
      liveSyncEnabled,
      liveWarning: state.liveWarning || null,
      lastSource: state.lastSource || null,
      lastStartedAt: state.lastStartedAt || null,
      lastFinishedAt: state.lastFinishedAt || null,
      lastStatus: state.lastStatus || null,
      lastError: state.lastError || null,
      lastReportPath: state.lastReportPath || null,
      nextRunAt: state.nextRunAt || new Date(nextRunTimestamp()).toISOString(),
      lastResult: state.lastResult || null
    };
  }

  async function runCheck({ source = "manual" } = {}) {
    if (runningPromise || liveSync?.getState().running) {
      const error = new Error("产品上线计划表监测正在执行中，请稍候。");
      error.statusCode = 409;
      throw error;
    }
    const startedAt = new Date(nowFn()).toISOString();
    persist({
      lastSource: source,
      lastStartedAt: startedAt,
      lastStatus: "running",
      liveWarning: null,
      lastError: null
    });

    const task = (async () => {
      try {
        const reader = options.ga4Feature?.status?.().sheetsConnected ? options.ga4Feature : sheetsFeature;
        if (!reader || typeof reader.readSpreadsheetSheets !== "function") {
          throw new Error("未配置 Google Sheets 读取服务。");
        }
        // Finish writes and read-back before scanning for missing Live statuses.
        if (liveSyncEnabled) {
          try {
            const { result } = await liveSync.runSync({ source, dryRun: false });
            if (result.writeMode === "preview-only" || result.writeMode === "written-with-warning") {
              persist({ liveWarning: result.writeNote });
            }
          } catch (error) {
            persist({ liveWarning: "Live 巡查失败，已继续检查上线计划：" + error.message });
          }
        }
        const workbook = await reader.readSpreadsheetSheets(spreadsheetId, { rangeSuffix: "A:H" });
        const finishedAt = new Date(nowFn()).toISOString();
        const result = analyzeLaunchingPlanWorkbook({
          spreadsheetId,
          defaultGid,
          spreadsheetTitle: workbook.spreadsheetTitle,
          sheets: workbook.sheets,
          checkedAt: finishedAt
        });
        if (!result.totalSheets) throw new Error("未识别到上线计划工作表，请检查表格结构。");
        let reportPath = state.lastReportPath || null;
        if (writeReport) {
          reportPath = writeLaunchingPlanExcelReport(result, { outputDir });
        }
        const nextRunAt = new Date(nowFn() + intervalMs).toISOString();
        persist({
          lastFinishedAt: finishedAt,
          lastStatus: "completed",
          lastError: null,
          lastReportPath: reportPath,
          nextRunAt,
          lastResult: result
        });
        return { result, reportPath, state: getState() };
      } catch (error) {
        const finishedAt = new Date(nowFn()).toISOString();
        const message = error?.message || String(error);
        const retryAt = new Date(nowFn() + Math.min(intervalMs, FAILED_RETRY_MS)).toISOString();
        persist({
          lastFinishedAt: finishedAt,
          lastStatus: "failed",
          lastError: message,
          nextRunAt: source === "schedule" ? retryAt : (state.nextRunAt || retryAt)
        });
        throw error;
      }
    })();

    runningPromise = task;
    try {
      return await task;
    } finally {
      runningPromise = null;
    }
  }

  function tick() {
    if (runningPromise || liveSync?.getState().running) return;
    if (nowFn() >= nextRunTimestamp()) {
      runCheck({ source: "schedule" }).catch((error) => {
        console.warn("[launching-plan-monitor] 定时监测失败:", error?.message || error);
      });
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(tick, checkEveryMs);
    timer.unref?.();
    startupTimer = setTimeout(tick, 5000);
    startupTimer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    if (startupTimer) clearTimeout(startupTimer);
    timer = null;
    startupTimer = null;
  }

  return {
    start,
    stop,
    runCheck,
    getState,
    getLastReportPath: () => state.lastReportPath || null
  };
}

module.exports = {
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SHEET_GID,
  ONE_WEEK_MS,
  buildSpreadsheetUrl,
  normalizeCellText,
  isLaunchTimeNotApplicable,
  isTranslationReturnedChecked,
  isPageStatusLive,
  detectLaunchingPlanColumns,
  analyzeLaunchingPlanSheet,
  analyzeLaunchingPlanWorkbook,
  writeLaunchingPlanExcelReport,
  createLaunchingPlanMonitor
};
