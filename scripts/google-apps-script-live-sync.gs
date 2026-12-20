/**
 * EZVIZ Product Status — Category Live Sync Webhook (Google Apps Script)
 *
 * 部署步骤：
 * 1. 打开 Google 表格 -> 扩展程序 -> Apps Script
 * 2. 将本文件全部内容粘贴到 Code.gs 并保存
 * 3. 左侧「项目设置」->「脚本属性」-> 添加属性：
 *      属性名：LIVE_SYNC_SECRET
 *      值：自定义一串随机密钥（例如 32 位字符），与 Ezviz Office 本地配置保持一致
 * 4. 右上角「部署」->「新建部署」-> 类型选「Web 应用」：
 *      - 执行身份：我（Me）
 *      - 谁可以访问：任何人（Anyone）
 * 5. 完成首次授权后，复制生成的 Web 应用 URL（以 /exec 结尾），填入 Ezviz Office
 *
 * 说明：每次修改脚本代码后，需在「管理部署」中新建版本重新部署，/exec 才会生效。
 */

var TARGET_SPREADSHEET_ID = "1WB-qHIK6_jjH56ubzytJyOerl_HsrYJ08zslkMg3Vig";
var STATUS_SHEET_NAME = "Product Status";
var SKIPPED_TAB_NAMES = { "read me": true, "readme": true, "product status": true };

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function constantTimeEquals_(a, b) {
  var s1 = String(a || "");
  var s2 = String(b || "");
  if (s1.length !== s2.length) return false;
  var diff = 0;
  for (var i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeName_(value) {
  return String(value == null ? "" : value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "");
}

function openTargetSpreadsheet_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active && active.getId() === TARGET_SPREADSHEET_ID) return active;
  return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
}

function verifySecret_(payload) {
  var expected = PropertiesService.getScriptProperties().getProperty("LIVE_SYNC_SECRET") || "";
  if (!expected) {
    throw new Error("脚本属性未设置 LIVE_SYNC_SECRET，请先在项目设置中添加。");
  }
  if (!payload || !constantTimeEquals_(payload.secret, expected)) {
    throw new Error("密钥校验失败（Unauthorized）。");
  }
}

function readSheetBlock_(sheet, maxCols) {
  var lastRow = Math.min(Math.max(sheet.getLastRow(), 1), 1500);
  var lastCol = Math.min(Math.max(sheet.getLastColumn(), 1), maxCols);
  var range = sheet.getRange(1, 1, lastRow, lastCol);
  return {
    title: sheet.getName(),
    sheetId: sheet.getSheetId(),
    hidden: sheet.isSheetHidden(),
    values: range.getDisplayValues(),
    formulas: range.getFormulas()
  };
}

function handleReadStatus_(payload) {
  var ss = openTargetSpreadsheet_();
  var allowedCodes = {};
  var rawCodes = Array.isArray(payload.siteCodes) ? payload.siteCodes : [];
  for (var i = 0; i < rawCodes.length; i++) {
    allowedCodes[String(rawCodes[i] || "").trim().toLowerCase()] = true;
  }
  var hasFilter = rawCodes.length > 0;
  var sheets = ss.getSheets();
  var statusSheet = null;
  var tabs = [];

  for (var j = 0; j < sheets.length; j++) {
    var s = sheets[j];
    if (s.isSheetHidden()) continue;
    var name = s.getName();
    var trimmedLower = name.trim().toLowerCase();
    if (name === STATUS_SHEET_NAME || s.getSheetId() === 0) {
      statusSheet = readSheetBlock_(s, 6);
    } else if (!SKIPPED_TAB_NAMES[trimmedLower]) {
      if (hasFilter && !allowedCodes[trimmedLower]) continue;
      tabs.push(readSheetBlock_(s, 10));
    }
  }
  if (!statusSheet) {
    throw new Error("未找到 Product Status 工作表。");
  }
  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetTitle: ss.getName(),
    statusSheet: statusSheet,
    tabs: tabs
  };
}

function isAllowedTargetHeader_(sheet, rowNumber, colIndex) {
  var headerLimit = Math.min(3, sheet.getLastRow());
  var headerVals = sheet.getRange(1, colIndex + 1, headerLimit, 1).getDisplayValues();
  for (var i = 0; i < headerVals.length; i++) {
    var text = String(headerVals[i][0] || "").trim();
    if (/详情页上线情况|page\s*status/i.test(text)) return true;
  }
  return false;
}

function handleWriteLive_(payload) {
  var ss = openTargetSpreadsheet_();
  var updates = Array.isArray(payload.updates) ? payload.updates : [];
  if (updates.length > 200) {
    throw new Error("单批更新不允许超过 200 个单元格。");
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  var results = [];
  try {
    for (var i = 0; i < updates.length; i++) {
      var item = updates[i] || {};
      var sheetTitle = String(item.sheetTitle || "");
      var rowNumber = Number(item.rowNumber);
      var colIndex = Number(item.colIndex); // 0-based
      var expectedName = String(item.expectedProductName || "");

      if (!sheetTitle || !Number.isInteger(rowNumber) || rowNumber < 4 || !Number.isInteger(colIndex) || colIndex < 0) {
        results.push({ ok: false, cell: item.cell || "", error: "非法更新参数" });
        continue;
      }
      var sheet = ss.getSheetByName(sheetTitle);
      if (!sheet) {
        results.push({ ok: false, cell: item.cell || "", error: "工作表不存在：" + sheetTitle });
        continue;
      }
      var isStatusTab = sheetTitle === STATUS_SHEET_NAME || sheet.getSheetId() === 0;
      if (isStatusTab && colIndex !== 3) {
        results.push({ ok: false, cell: item.cell || "", error: "Product Status 仅允许写入 D 列（Global Page Status），禁止覆盖公式列" });
        continue;
      }
      if (!isStatusTab && !isAllowedTargetHeader_(sheet, rowNumber, colIndex)) {
        results.push({ ok: false, cell: item.cell || "", error: "目标列不是 Page Status（详情页上线情况）列" });
        continue;
      }

      if (expectedName) {
        var actualName = sheet.getRange(rowNumber, 1).getDisplayValue();
        if (normalizeName_(actualName) !== normalizeName_(expectedName)) {
          results.push({ ok: false, cell: item.cell || "", error: "行产品名不匹配：" + actualName });
          continue;
        }
      }

      var target = sheet.getRange(rowNumber, colIndex + 1);
      var formula = String(target.getFormula() || "").trim();
      if (formula) {
        results.push({ ok: false, skipped: true, reason: "formula", cell: item.cell || "", actual: target.getDisplayValue() });
        continue;
      }
      var current = String(target.getDisplayValue() || "").trim();
      if (current) {
        results.push({ ok: false, skipped: true, reason: "non-empty", cell: item.cell || "", actual: current });
        continue;
      }

      target.setValue("Live");
      results.push({ ok: true, cell: item.cell || "", rowNumber: rowNumber, colIndex: colIndex });
    }

    SpreadsheetApp.flush();

    for (var k = 0; k < results.length; k++) {
      if (!results[k].ok) continue;
      var u = updates[k];
      var s = ss.getSheetByName(String(u.sheetTitle));
      results[k].actual = String(s.getRange(results[k].rowNumber, results[k].colIndex + 1).getDisplayValue() || "").trim();
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, results: results };
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    var payload = JSON.parse(raw);
    verifySecret_(payload);
    var action = String(payload.action || "");
    if (action === "ping") {
      var ss = openTargetSpreadsheet_();
      return jsonResponse_({ ok: true, spreadsheetId: ss.getId(), title: ss.getName() });
    }
    if (action === "readStatus") {
      return jsonResponse_(handleReadStatus_(payload));
    }
    if (action === "writeLive") {
      return jsonResponse_(handleWriteLive_(payload));
    }
    return jsonResponse_({ ok: false, error: "不支持的操作：" + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doGet() {
  return jsonResponse_({ ok: true, service: "ezviz-category-live-sync" });
}
