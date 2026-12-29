const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createRegionalRevisionSheet, spreadsheetId } = require("./regional-revision-sheet");
const { createRegionalRevisionAppsScript } = require("./regional-revision-apps-script");

function fixture(existing = false) {
  const requests = [];
  const row = Array(11).fill("");
  row[0] = "=ROW()-2";
  row[6] = '=COUNTIF(M6:BT6,"Wait Live")';
  if (existing) {
    row[1] = "Demo Product";
    row[2] = "Both";
    row[10] = "DE, US";
  }
  const headers = [
    ["No.", "Product", "Request Type", "Request Date", "Revision Email Publish Date", "Language Pack Deadline"],
    Array(10).fill("").concat("Launch Sites")
  ];
  const feature = createRegionalRevisionSheet({
    searchProductAvailability: async () => ({ results: [
      { site: { siteCode: "br" }, status: "matched" },
      { site: { siteCode: "de" }, status: "failed" },
      { site: { siteCode: "us" }, status: "not-found" }
    ] }),
    sheets: {
      readSpreadsheetSheetList: async () => ({ sheets: [{ sheetId: 0, title: "Total", rowCount: 1998 }] }),
      readSpreadsheetValues: async (_id, ranges) => ({
        valueRanges: ranges.map((range) => {
          if (range.endsWith("A1:K2")) return { values: headers };
          if (range.endsWith("B3:B1998")) return { values: [["Other 1"], ["Other 2"], ["Other 3"], [row[1]]] };
          return { values: [row.slice()] };
        })
      }),
      batchUpdateSpreadsheet: async (_id, updates) => {
        for (const request of updates) {
          const { range, rows } = request.updateCells;
          assert.equal(range.startRowIndex, 5);
          const value = rows[0].values[0].userEnteredValue;
          row[range.startColumnIndex] = value.stringValue ?? value.numberValue;
          requests.push(request);
        }
      }
    }
  });
  return { feature, row, requests };
}

test("regional sheet fills B, E, F and K in the prepared row and leaves formulas and request type intact", async () => {
  const { feature, row, requests } = fixture();
  const plan = await feature.preview({ productName: "Demo Product", emailDate: "2026-12-29", deadline: "2027-01-04" }, []);
  assert.equal(plan.row, 6);
  assert.equal(plan.sites, "BR");
  assert.deepEqual(plan.failedSites, ["DE"]);
  assert.equal(requests.length, 0);
  assert.equal((await feature.submit(plan.token)).row, 6);
  assert.deepEqual(requests.map(({ updateCells }) => updateCells.range.startColumnIndex), [1, 10, 4, 5]);
  assert.equal(row[1], "Demo Product");
  assert.equal(row[2], "");
  assert.equal(row[4], 46385);
  assert.equal(row[5] - row[4], 6);
  assert.equal(row[6], '=COUNTIF(M6:BT6,"Wait Live")');
  assert.equal(row[10], "BR");
  await assert.rejects(() => feature.submit(plan.token), /预览已失效/);
});

test("regional sheet keeps previously confirmed failed sites and rejects a changed target row", async () => {
  const { feature, row, requests } = fixture(true);
  const plan = await feature.preview({ productName: "demo product" }, []);
  assert.equal(plan.exists, true);
  assert.equal(plan.sites, "BR, DE");
  row[2] = "Only Spec";
  await assert.rejects(() => feature.submit(plan.token), /目标行已变更/);
  assert.equal(requests.length, 0);
  const refreshed = await feature.preview({ productName: "demo product" }, []);
  await feature.submit(refreshed.token);
  assert.deepEqual(requests.map(({ updateCells }) => updateCells.range.startColumnIndex), [10]);
  assert.equal(row[2], "Only Spec");
  assert.equal(row[10], "BR, DE");
});

test("configured Apps Script handles the sheet adapter and rejects stale rows and out-of-scope cells", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "regional-revision-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = await fs.readFile(path.join(__dirname, "../../../scripts/google-apps-script-regional-revision.gs"), "utf8");
  const secret = "regional-test-secret-no-production";
  let writes = 0;
  const script = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => secret }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (value) => ({ setMimeType: () => value }) },
    Sheets: { Spreadsheets: {
      get: () => ({ sheets: [{ properties: { sheetId: 0, title: "Total", gridProperties: { rowCount: 1998 } } }] }),
      Values: { batchGet: () => ({ valueRanges: [{ values: [["=ROW()-2"]] }] }) },
      batchUpdate: () => { writes += 1; }
    } }
  });
  vm.runInContext(source, script);
  const adapter = createRegionalRevisionAppsScript({
    configPath: path.join(directory, "apps-script.json"),
    sheets: {},
    fetchImpl: async (_url, request) => new Response(script.doPost({ postData: { contents: request.body } }))
  });
  assert.deepEqual(await adapter.status(), { configured: false });
  await adapter.configure({ url: "https://script.google.com/macros/s/testing/exec", secret });
  assert.deepEqual(await adapter.status(), { configured: true });
  const requests = [{ updateCells: {
    range: { sheetId: 0, startRowIndex: 5, endRowIndex: 6, startColumnIndex: 1, endColumnIndex: 2 },
    rows: [{ values: [{ userEnteredValue: { stringValue: "Test Product" } }] }], fields: "userEnteredValue"
  } }];
  await assert.rejects(() => adapter.batchUpdateSpreadsheet(spreadsheetId, requests, { row: 6, expected: [] }), /目标行已变更/);
  assert.deepEqual(await adapter.batchUpdateSpreadsheet(spreadsheetId, requests, { row: 6, expected: ["=ROW()-2"] }), { row: 6 });
  requests[0].updateCells.range.sheetId = 1;
  await assert.rejects(() => adapter.batchUpdateSpreadsheet(spreadsheetId, requests, { row: 6, expected: ["=ROW()-2"] }), /更新范围超出/);
  assert.equal(writes, 1);
});
