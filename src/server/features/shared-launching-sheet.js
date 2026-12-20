const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const XLSX = require("xlsx");

async function download(url) {
  try {
    const { stdout } = await promisify(execFile)("curl", [
      "-q", "--proto", "=https", "--location", "--fail", "--silent", "--show-error",
      "--max-time", "60", url
    ], { encoding: "buffer", maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    return stdout;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("缺少 curl，请安装后重试。");
    throw new Error("无法读取上线计划表，请检查网络、共享链接和下载权限。");
  }
}

function parseSharedWorkbook(bytes, html) {
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) throw new Error("无法匿名下载表格，请确认共享链接允许查看和下载。");
  // Excel sheet IDs differ from the Google tab IDs used in issue links.
  const gids = new Map();
  for (const item of html.matchAll(/items\.push\(\{name:\s*"((?:\\.|[^"\\])*)",\s*pageUrl:[^}]*?gid:\s*"(\d+)"/g)) {
    const title = JSON.parse('"' + item[1].replace(/\\x([0-9a-f]{2})/gi, "\\u00$1") + '"');
    gids.set(title, Number(item[2]));
  }
  const book = XLSX.read(bytes, { type: "buffer", bookVBA: false });
  const sheets = book.SheetNames.map((title, i) => {
    const hidden = Boolean(book.Workbook?.Sheets?.[i]?.Hidden);
    if (!hidden && !gids.has(title)) throw new Error("无法匹配 Google 工作表链接，请稍后重试。");
    const sheet = book.Sheets[title];
    const range = XLSX.utils.decode_range(sheet["!ref"] || "A1");
    range.s = { r: 0, c: 0 };
    range.e.c = Math.min(7, range.e.c);
    const values = hidden ? [] : XLSX.utils.sheet_to_json(sheet, { range, header: 1, raw: false, defval: "", blankrows: true });
    return { title, hidden, sheetId: gids.get(title), values };
  });
  return { spreadsheetTitle: book.Props?.Title || "Website Product Launching Plan", sheets };
}

async function readSpreadsheetSheets(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error("上线计划表 ID 不合法。");
  const base = "https://docs.google.com/spreadsheets/d/" + id;
  const [bytes, page] = await Promise.all([download(base + "/export?format=xlsx"), download(base + "/htmlview")]);
  return parseSharedWorkbook(bytes, page.toString("utf8"));
}

module.exports = { readSpreadsheetSheets, parseSharedWorkbook };
