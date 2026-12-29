/**
 * 在区域修订表的「扩展程序 → Apps Script」中粘贴本文件。
 * 在「服务」中添加 Google Sheets API，并在脚本属性中设置 REGIONAL_REVISION_SECRET（至少 24 位）。
 * 部署为 Web 应用，以部署者身份执行。工作台须能访问 /exec，部署者须有目标表的编辑权限。
 */

const REGIONAL_SHEET_ID = '1wGIErUHty37GbRTcfPAa6CjSk_QG86GeaRFdgQk4exU';
const REGIONAL_TEMPLATE_ROW = 6;

function regionalResponse_(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}

function regionalAuthorized_(supplied) {
  const secret = PropertiesService.getScriptProperties().getProperty('REGIONAL_REVISION_SECRET') || '';
  if (secret.length < 24 || typeof supplied !== 'string' || secret.length !== supplied.length) return false;
  let difference = 0;
  for (let i = 0; i < secret.length; i++) difference |= secret.charCodeAt(i) ^ supplied.charCodeAt(i);
  return difference === 0;
}

function regionalMetadata_() {
  const file = Sheets.Spreadsheets.get(REGIONAL_SHEET_ID, { fields: 'sheets(properties(sheetId,title,gridProperties(rowCount)))' });
  const tab = file.sheets.find(item => item.properties.sheetId === 0 && item.properties.title === 'Total');
  if (!tab) throw new Error('找不到区域修订表的 Total 页。');
  return { sheets: [{ sheetId: 0, title: 'Total', rowCount: tab.properties.gridProperties.rowCount }] };
}

function regionalRangeAllowed_(range) {
  return typeof range === 'string' && /^'Total'!(?:A1:K2|B3:B\d+|A(\d+):BT\1)$/.test(range);
}

function regionalValues_(ranges, valueRenderOption) {
  if (!Array.isArray(ranges) || !ranges.length || ranges.length > 2 || !ranges.every(regionalRangeAllowed_)
    || !['FORMULA', 'UNFORMATTED_VALUE'].includes(valueRenderOption)) throw new Error('无效的区域修订表读取范围。');
  return Sheets.Spreadsheets.Values.batchGet(REGIONAL_SHEET_ID, { ranges, valueRenderOption });
}

function regionalSingleCell_(range, row) {
  return range?.sheetId === 0 && range.startRowIndex === row - 1 && range.endRowIndex === row
    && Number.isInteger(range.startColumnIndex) && range.startColumnIndex >= 0
    && range.endColumnIndex === range.startColumnIndex + 1 && range.endColumnIndex <= 72;
}

function regionalWriteAllowed_(request, row, rowCount) {
  if (!request || Object.keys(request).length !== 1) return false;
  if (request.appendDimension) {
    const append = request.appendDimension;
    return append.sheetId === 0 && append.dimension === 'ROWS' && row === rowCount + 1 && append.length === 1;
  }
  if (request.copyPaste) {
    const copy = request.copyPaste;
    const column = copy.source?.startColumnIndex;
    return regionalSingleCell_(copy.source, REGIONAL_TEMPLATE_ROW) && regionalSingleCell_(copy.destination, row)
      && copy.destination.startColumnIndex === column && copy.pasteOrientation === 'NORMAL'
      && (column === 2 ? copy.pasteType === 'PASTE_DATA_VALIDATION'
        : (column === 0 || [6, 7, 8, 9].includes(column) || column > 10) && copy.pasteType === 'PASTE_FORMULA');
  }
  const update = request.updateCells;
  if (!regionalSingleCell_(update?.range, row) || update.start || update.rows?.length !== 1 || update.rows[0]?.values?.length !== 1) return false;
  const column = update.range.startColumnIndex;
  const cell = update.rows[0].values[0];
  if ([1, 10].includes(column)) return update.fields === 'userEnteredValue' && typeof cell?.userEnteredValue?.stringValue === 'string';
  return [4, 5].includes(column) && update.fields === 'userEnteredValue,userEnteredFormat.numberFormat'
    && Number.isInteger(cell?.userEnteredValue?.numberValue) && cell?.userEnteredFormat?.numberFormat?.type === 'DATE';
}

function regionalUpdate_(payload) {
  const { row, requests, expected } = payload;
  if (!Number.isInteger(row) || row < 3 || !Array.isArray(expected) || !Array.isArray(requests) || !requests.length) throw new Error('无效的区域修订表更新。');
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const rowCount = regionalMetadata_().sheets[0].rowCount;
    if (row > rowCount + 1 || !requests.every(request => regionalWriteAllowed_(request, row, rowCount))) throw new Error('更新范围超出区域修订表的允许范围。');
    const current = row > rowCount ? [] : regionalValues_([`'Total'!A${row}:BT${row}`], 'FORMULA').valueRanges[0].values?.[0] || [];
    if (JSON.stringify(current) !== JSON.stringify(expected)) throw new Error('区域修订表目标行已变更，请重新预览。');
    Sheets.Spreadsheets.batchUpdate({ requests }, REGIONAL_SHEET_ID);
    return { row };
  } finally {
    lock.releaseLock();
  }
}

function doPost(event) {
  try {
    const payload = JSON.parse(event?.postData?.contents || '{}');
    if (!regionalAuthorized_(payload.secret)) throw new Error('Apps Script 密钥校验失败。');
    let result;
    if (payload.action === 'metadata') result = regionalMetadata_();
    else if (payload.action === 'values') result = regionalValues_(payload.ranges, payload.valueRenderOption);
    else if (payload.action === 'update') result = regionalUpdate_(payload);
    else throw new Error('不支持的区域修订表操作。');
    return regionalResponse_({ ok: true, spreadsheetId: REGIONAL_SHEET_ID, result });
  } catch (error) {
    return regionalResponse_({ ok: false, error: error.message });
  }
}
