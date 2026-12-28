const test = require("node:test");
const assert = require("node:assert/strict");
const { createAlertSheets } = require("./alert-sheets");
const { planId } = require("../../../monitor/data.js");

function createFixture() {
  const spreadsheetId = "launch-plan";
  const issue = {
    sheetId: 1, sheetTitle: "CA", rowNumber: 2, product: "CP8",
    launchTime: "2026/10/1", pageStatus: ""
  };
  const values = [
    ["Product", "Launch Time", "Translation Returned", "Page Status"],
    ["CP8", 46296, "√", ""]
  ];
  const writes = [];
  const plan = { getState: () => ({ spreadsheetId, lastResult: { spreadsheetId, issues: [issue] } }) };
  const google = {
    status: () => ({ connected: true, sheetsConnected: true }),
    readSpreadsheetSheetList: async () => ({ sheets: [{ sheetId: 1, title: "CA", columnCount: 8, rowCount: 20 }] }),
    readSpreadsheetValues: async (id, ranges, opts) => {
      assert.equal(id, spreadsheetId);
      assert.deepEqual(ranges, ["'CA'!A1:H5"]);
      assert.equal(opts.valueRenderOption, "FORMULA");
      return { valueRanges: [{ values: structuredClone(values) }] };
    },
    batchUpdateSpreadsheetValues: async (id, changes) => {
      assert.equal(id, spreadsheetId);
      writes.push(...changes);
      values[1][3] = changes[0].values[0][0];
    }
  };
  return { service: createAlertSheets({ plan, google }), values, writes, id: planId(issue) };
}

test("launch alerts preview, confirm and verify only the current sheet's Page Status", async () => {
  const { service, id, writes } = createFixture();
  const preview = await service.preview([id]);
  assert.ok(preview.token);
  assert.deepEqual(preview.rows[0].cells, [{ cell: "D2", field: "Page Status", before: "", after: "Live" }]);
  assert.deepEqual(writes, []);
  assert.deepEqual(await service.confirm(preview.token), { synced: [id], failed: [] });
  assert.deepEqual(writes, [{ range: "'CA'!D2", values: [["Live"]] }]);
  await assert.rejects(service.confirm(preview.token), /预览已失效/);
});

test("launch alerts reject both stale selections and cells containing formulas", async () => {
  const { service, id, values, writes } = createFixture();
  const preview = await service.preview([id]);
  values[1][3] = '=IF(TRUE,"","")';
  const result = await service.confirm(preview.token);
  assert.equal(result.failed.length, 1);
  assert.deepEqual(writes, []);
  await assert.rejects(service.preview(["unrecognized-alert"]), /告警已变化/);
});
