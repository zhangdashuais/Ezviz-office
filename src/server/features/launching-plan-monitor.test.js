const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const XLSX = require("xlsx");
const {
  ONE_WEEK_MS,
  isLaunchTimeNotApplicable,
  isTranslationReturnedChecked,
  isPageStatusLive,
  detectLaunchingPlanColumns,
  analyzeLaunchingPlanWorkbook,
  createLaunchingPlanMonitor
} = require("./launching-plan-monitor");

test("N/A and not-launching values are recognized accurately", () => {
  for (const value of ["N/A", "n/a", "NA", "N.A.", "Not Applicable", "do not launch", "don't launch", "不上市", "不上架", "无", "/", "-", "—"]) {
    assert.equal(isLaunchTimeNotApplicable(value), true, `expected ${value} to be N/A-like`);
  }
  for (const value of ["", "11.12.2026", "2026/10/1", "ASAP", "TBD", "非重点产品", "9月底"]) {
    assert.equal(isLaunchTimeNotApplicable(value), false, `expected ${value} NOT to be N/A-like`);
  }
});

test("Translation Returned Status and Page Status matchers handle real sheet values", () => {
  assert.equal(isTranslationReturnedChecked("√"), true);
  assert.equal(isTranslationReturnedChecked(" ✓ "), true);
  assert.equal(isTranslationReturnedChecked("TRUE"), true);
  assert.equal(isTranslationReturnedChecked("N/A"), false);
  assert.equal(isTranslationReturnedChecked(""), false);

  assert.equal(isPageStatusLive("Live"), true);
  assert.equal(isPageStatusLive(" live "), true);
  assert.equal(isPageStatusLive("已上线"), true);
  assert.equal(isPageStatusLive(""), false);
  assert.equal(isPageStatusLive("Removed"), false);
  assert.equal(isPageStatusLive("Draft"), false);
});

test("detectLaunchingPlanColumns supports Launch time, Delivery time, and Lauch typo headers", () => {
  const roRows = [
    ["", "", "", "", "Need to Fill", "Need to Fill - Region/GTM", "Need to Fill", "Do NOT fill"],
    ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "RO"],
    ["", "", "", "", "Launch Time (上市时间 - GTM)", "Launch time (到货售卖时间)", "Translation Returned Status (语言包是否返还)", "Page Status（详情页上线情况）"]
  ];
  const plRows = [
    [],
    ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "PL"],
    ["", "", "", "", "Launch Time (上市时间 - GTM)", "Lauch time (到货售卖时间)", "Translation Returned Status (语言包是否返还)", "Page Status（详情页上线情况）"]
  ];
  const caRows = [
    [],
    ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "CA"],
    ["", "", "", "", "Launch Time (上市时间 - GTM)", "Delivery time (到货售卖时间 - GTM)", "Translation Version语言包是否返还（Region）", "Page Status（详情页上线情况）"]
  ];

  for (const [label, rows] of [["RO", roRows], ["PL", plRows], ["CA", caRows]]) {
    const cols = detectLaunchingPlanColumns(rows, label);
    assert.ok(cols, `expected columns for ${label}`);
    assert.equal(cols.productCol, 0);
    assert.equal(cols.launchTimeCol, 5);
    assert.equal(cols.translationCol, 6);
    assert.equal(cols.pageStatusCol, 7);
    assert.equal(cols.headerRowIndex, 2);
  }

  assert.equal(detectLaunchingPlanColumns(roRows, "Read Me"), null);
  assert.equal(detectLaunchingPlanColumns(roRows, "Product Status"), null);
});

test("analyzeLaunchingPlanWorkbook flags non-N/A launch time + checked translation + non-Live page status", () => {
  const result = analyzeLaunchingPlanWorkbook({
    spreadsheetId: "sheet-123",
    defaultGid: 972482843,
    spreadsheetTitle: "[NEW] Website Product Launching Plan",
    checkedAt: "2026-12-14T06:00:00.000Z",
    sheets: [
      { sheetId: 1430351979, title: "Read Me", hidden: false, values: [["Read Me"]] },
      { sheetId: 0, title: "Product Status", hidden: false, values: [["Product"]] },
      {
        sheetId: 972482843,
        title: "RO",
        hidden: false,
        values: [
          ["", "", "", "", "Need to Fill", "Need to Fill - Region/GTM", "Need to Fill", "Do NOT fill"],
          ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "RO"],
          ["", "", "", "", "Launch Time (上市时间 - GTM)", "Launch time (到货售卖时间)", "Translation Returned Status (语言包是否返还)", "Page Status（详情页上线情况）"],
          ["CP8", "2026/6/8", "Live", "Live", "2026/7/7", "N/A", "√", ""],
          ["HP8", "2026/6/15", "Live", "Live", "", "01.08.2026", "√", "Live"],
          ["DL50", "2026/6/30", "Live", "Live", "", "do not launch", "√", ""],
          ["TP5 Poe Kit", "2026/10/1", "Live", "Live", "", "11.12.2026", "√", ""],
          ["X6_16 4G", "2026/10/2", "Live", "Live", "", "", "√", ""],
          ["Pending Copy", "2026/10/3", "Live", "Live", "", "12.12.2026", "", ""]
        ]
      },
      {
        sheetId: 777,
        title: "HiddenTab",
        hidden: true,
        values: [
          [],
          ["Product"],
          ["", "", "", "", "", "Launch time (到货售卖时间)", "Translation Returned Status", "Page Status"],
          ["Ignored", "", "", "", "", "2026/12/1", "√", ""]
        ]
      }
    ]
  });

  assert.equal(result.totalSheets, 1);
  assert.equal(result.totalRowsChecked, 6);
  assert.equal(result.issueCount, 2);
  assert.deepEqual(result.affectedSheets, ["RO"]);
  assert.deepEqual(result.issues.map((i) => ({ product: i.product, row: i.rowNumber, launch: i.launchTime })), [
    { product: "TP5 Poe Kit", row: 7, launch: "11.12.2026" },
    { product: "X6_16 4G", row: 8, launch: "" }
  ]);
  assert.match(result.issues[0].sheetUrl, /gid=972482843#gid=972482843&range=A7$/);
});

test("createLaunchingPlanMonitor persists state, writes Excel report, and schedules next weekly run", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "launching-plan-monitor-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const statePath = path.join(root, "state.json");
  const outputDir = path.join(root, "outputs");
  const fixedNow = Date.parse("2026-12-14T08:00:00.000Z");

  const monitor = createLaunchingPlanMonitor({
    statePath,
    outputDir,
    intervalMs: ONE_WEEK_MS,
    now: () => fixedNow,
    ga4Feature: {
      status: () => ({ configured: true, connected: true, sheetsConnected: true }),
      readSpreadsheetSheets: async () => ({
        spreadsheetId: "1WB-qHIK6_jjH56ubzytJyOerl_HsrYJ08zslkMg3Vig",
        spreadsheetTitle: "[NEW] Website Product Launching Plan",
        sheets: [{
          sheetId: 972482843,
          title: "RO",
          hidden: false,
          values: [
            [],
            ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "RO"],
            ["", "", "", "", "Launch Time (上市时间 - GTM)", "Launch time (到货售卖时间)", "Translation Returned Status (语言包是否返还)", "Page Status（详情页上线情况）"],
            ["TP5 Poe Kit", "", "", "", "", "11.12.2026", "√", ""]
          ]
        }]
      })
    }
  });

  const run = await monitor.runCheck({ source: "manual" });
  assert.equal(run.result.issueCount, 1);
  assert.equal(run.state.lastStatus, "completed");
  assert.equal(run.state.intervalDays, 7);
  assert.equal(run.state.nextRunAt, new Date(fixedNow + ONE_WEEK_MS).toISOString());
  assert.ok(run.reportPath && fs.existsSync(run.reportPath));

  const workbook = XLSX.readFile(run.reportPath);
  assert.deepEqual(workbook.SheetNames, ["监测摘要", "异常清单", "各站点统计"]);
  const issueSheetRows = XLSX.utils.sheet_to_json(workbook.Sheets["异常清单"], { header: 1 });
  assert.equal(issueSheetRows[1][0], "RO");
  assert.equal(issueSheetRows[1][2], "TP5 Poe Kit");
});

test("shared sheet uses Google gids and keeps row offsets within A:H", () => {
  const { parseSharedWorkbook } = require("./shared-launching-sheet");
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[], ["A", "", "", "", "", "", "", "H", "I"]]), "EU");
  const bytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  const { sheets } = parseSharedWorkbook(bytes, 'items.push({name: "EU", pageUrl: "url", gid: "972482843"});');
  assert.equal(sheets[0].sheetId, 972482843);
  assert.equal(sheets[0].values[1][7], "H");
  assert.equal(sheets[0].values[1].length, 8);
  assert.throws(() => parseSharedWorkbook(bytes, ""), /无法匹配/);
  assert.throws(() => parseSharedWorkbook(Buffer.from("login"), ""), /无法匿名下载/);
});

test("manual and scheduled checks sync Live once before evaluating alerts and reject overlap", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "combined-plan-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const calls = [];
  let status = "";
  let fail = false;
  const monitor = createLaunchingPlanMonitor({
    statePath: path.join(root, "state.json"),
    writeReport: false,
    liveSync: {
      getState: () => ({ running: false }),
      async runSync({ source, dryRun }) {
        calls.push(source);
        assert.equal(dryRun, false);
        if (fail) throw new Error("offline");
        await Promise.resolve();
        status = "Live";
        return { result: { writeMode: "written" } };
      }
    },
    sheetsFeature: {
      async readSpreadsheetSheets() {
        calls.push("read");
        return { sheets: [{ title: "RO", sheetId: 7, values: [
          [], ["Product"],
          ["", "", "", "", "", "Launch time", "Translation Returned Status", "Page Status"],
          ["CP8", "", "", "", "", "2026/10/3", "√", status]
        ] }] };
      }
    }
  });
  for (const source of ["manual", "schedule"]) {
    status = "";
    const first = monitor.runCheck({ source });
    await assert.rejects(monitor.runCheck(), { statusCode: 409 });
    const run = await first;
    assert.equal(run.result.issueCount, 0);
    assert.equal(run.state.liveWarning, null);
  }
  assert.deepEqual(calls, ["manual", "read", "schedule", "read"]);
  fail = true;
  status = "";
  const failed = await monitor.runCheck();
  assert.match(failed.state.liveWarning, /offline/);
  assert.equal(failed.result.issueCount, 1);
});
