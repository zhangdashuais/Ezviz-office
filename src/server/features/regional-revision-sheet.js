const { randomUUID } = require("node:crypto");

const spreadsheetId = "1wGIErUHty37GbRTcfPAa6CjSk_QG86GeaRFdgQk4exU";
const sheetId = 0;
const sheetTitle = "Total";
const templateRow = 6;
const columns = { product: 1, requestType: 2, emailDate: 4, deadline: 5, sites: 10 };
const sheetRange = (range) => `'${sheetTitle}'!${range}`;
const sheetLink = (row) => `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${sheetId}&range=B${row}`;
const productKey = (value) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const rowRange = (row) => sheetRange(`A${row}:BT${row}`);

function dateSerial(value, label) {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`${label}日期无效。`);
  }
  return (date.valueOf() - Date.UTC(1899, 11, 30)) / 86400000;
}

function cellRange(row, column) {
  return { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: column, endColumnIndex: column + 1 };
}

function cellUpdate(row, column, value, date = false) {
  const cell = date
    ? { userEnteredValue: { numberValue: value }, userEnteredFormat: { numberFormat: { type: "DATE", pattern: "yyyy/m/d" } } }
    : { userEnteredValue: { stringValue: value } };
  return { updateCells: {
    range: cellRange(row, column), rows: [{ values: [cell] }],
    fields: date ? "userEnteredValue,userEnteredFormat.numberFormat" : "userEnteredValue"
  } };
}

function copyCell(row, column, pasteType) {
  return { copyPaste: {
    source: cellRange(templateRow, column), destination: cellRange(row, column), pasteType, pasteOrientation: "NORMAL"
  } };
}

function createRegionalRevisionSheet({ sheets, searchProductAvailability }) {
  const previews = new Map();
  let saving = false;

  async function readValues(ranges, valueRenderOption = "FORMULA") {
    const result = await sheets.readSpreadsheetValues(spreadsheetId, ranges, { valueRenderOption });
    return result.valueRanges.map((range) => range.values || []);
  }

  async function inspect(productName) {
    const metadata = await sheets.readSpreadsheetSheetList(spreadsheetId);
    const tab = metadata.sheets.find((sheet) => sheet.sheetId === sheetId && sheet.title === sheetTitle);
    if (!tab) throw new Error("找不到区域修订表的 Total 工作表。");
    const [headers, products] = await readValues([sheetRange("A1:K2"), sheetRange(`B3:B${tab.rowCount}`)]);
    if (!headers[0]?.[columns.product]?.includes("Product")
      || !headers[0][columns.requestType]?.includes("Request Type")
      || !headers[0][columns.emailDate]?.includes("Revision Email Publish Date")
      || !headers[0][columns.deadline]?.includes("Language Pack Deadline")
      || !headers[1]?.[columns.sites]?.includes("Launch Sites")) {
      throw new Error("区域修订表 Total 的列结构已变更，无法定位产品、日期和上线站点。");
    }
    const matches = products.flatMap((item, index) => productKey(item[0]) === productKey(productName) ? [index + 3] : []);
    if (matches.length > 1) throw new Error(`找到多个同名产品（第 ${matches.join("、")} 行），请先核对目标记录。`);
    const row = matches[0] ?? 3 + products.findLastIndex((item) => productKey(item[0])) + 1;
    const exists = matches.length === 1;
    const [target] = row <= tab.rowCount ? await readValues([rowRange(row)]) : [[]];
    const current = target[0] || [];
    if (!exists && current.some((value) => value !== "" && value != null && !(typeof value === "string" && value.startsWith("=")))) {
      throw new Error(`Total 第 ${row} 行含已有数据，请先核对该行。`);
    }
    if (exists && productKey(current[columns.product]) !== productKey(productName)) {
      throw new Error("目标产品行已移动，请重新预览。");
    }
    return { row, exists, current, rowCount: tab.rowCount };
  }

  async function preview(body, logs) {
    const productName = String(body?.productName || "").trim();
    if (!productName) throw new Error("请填写产品名称。");
    const emailDate = dateSerial(body.emailDate, "修订邮件发布时间");
    const deadline = dateSerial(body.deadline, "语言包返还截止时间");
    const target = await inspect(productName);
    const availability = await searchProductAvailability({ productName }, logs);
    const failedSites = availability.results.filter(({ status }) => status === "failed").map(({ site }) => site.siteCode.toUpperCase());
    if (!availability.results.length || failedSites.length === availability.results.length) {
      throw new Error("未能完成官网站点搜索，请重试。");
    }
    const previousSites = String(target.current[columns.sites] ?? "").split(/[,，]/).map((code) => code.trim().toUpperCase());
    const sites = [...new Set(availability.results.flatMap(({ status, site }) => {
      const code = site.siteCode.toUpperCase();
      return status === "matched" || (status === "failed" && previousSites.includes(code)) ? [code] : [];
    }))].join(", ");
    const token = randomUUID();
    const now = Date.now();
    for (const [id, plan] of previews) if (plan.expiresAt <= now) previews.delete(id);
    previews.set(token, { target, productName, sites, emailDate, deadline, expiresAt: now + 30 * 60 * 1000 });
    return { token, productName, row: target.row, exists: target.exists, sites, failedSites, url: sheetLink(target.row) };
  }

  async function submit(token) {
    const plan = previews.get(token);
    if (!plan || plan.expiresAt <= Date.now()) throw new Error("预览已失效，请重新预览。");
    if (saving) throw new Error("另一个区域修订正在写入，请稍后重试。");
    saving = true;
    try {
      const target = await inspect(plan.productName);
      if (JSON.stringify(target) !== JSON.stringify(plan.target)) throw new Error("Google 表格目标行已变更，请重新预览。");
      const { row, exists } = target;
      const requests = [];
      if (row > target.rowCount) requests.push({ appendDimension: { sheetId, dimension: "ROWS", length: row - target.rowCount } });
      if (!exists) {
        if (row !== templateRow) {
          const [[template = []]] = await readValues([rowRange(templateRow)]);
          requests.push(copyCell(row, columns.requestType, "PASTE_DATA_VALIDATION"));
          template.forEach((value, column) => {
            if (column !== columns.sites && !target.current[column] && typeof value === "string" && value.startsWith("=")) {
              requests.push(copyCell(row, column, "PASTE_FORMULA"));
            }
          });
        }
        requests.push(cellUpdate(row, columns.product, plan.productName));
      }
      requests.push(cellUpdate(row, columns.sites, plan.sites));
      if (plan.emailDate !== undefined) requests.push(cellUpdate(row, columns.emailDate, plan.emailDate, true));
      if (plan.deadline !== undefined) requests.push(cellUpdate(row, columns.deadline, plan.deadline, true));
      await sheets.batchUpdateSpreadsheet(spreadsheetId, requests, { row, expected: target.current });
      const [[saved = []]] = await readValues([rowRange(row)], "UNFORMATTED_VALUE");
      if (productKey(saved[columns.product]) !== productKey(plan.productName)
        || (saved[columns.sites] ?? "") !== plan.sites
        || (plan.emailDate !== undefined && saved[columns.emailDate] !== plan.emailDate)
        || (plan.deadline !== undefined && saved[columns.deadline] !== plan.deadline)) {
        throw new Error(`Total 第 ${row} 行的写入结果未通过回读，请到表格中核对。`);
      }
      previews.delete(token);
      return { row, url: sheetLink(row) };
    } finally {
      saving = false;
    }
  }

  return { preview, submit };
}

module.exports = { createRegionalRevisionSheet, spreadsheetId };
