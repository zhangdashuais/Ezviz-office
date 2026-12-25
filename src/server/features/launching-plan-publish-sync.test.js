const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isLaunchingPlanSyncEnabled,
  findSheetBySiteCode,
  planLaunchingPlanPublishUpdates,
  createLaunchingPlanPublishSync
} = require("./launching-plan-publish-sync");

function sampleMaster({ formula = false, includeDl05 = false, deVal = "" } = {}) {
  const values = [
    ["Notes"],
    ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "EU", "EU", "UK", "UK", "DE", "DE"],
    ["", "", "", "", "Proofreading Link", "Page Status", "Page Status", "WTB button", "Page Status", "WTB button"],
    ["CP8", "2026/6/8", "Live", "Live", "", "", "", "", deVal, ""]
  ];
  const formulas = [
    [], [], [],
    ["", "", "", "", "", "", formula ? "=IF(A4=\"\",,XLOOKUP(A4,UK!A:A,UK!H:H))" : "", "", formula ? "=IF(A4=\"\",,XLOOKUP(A4,DE!A:A,DE!H:H))" : "", ""]
  ];
  if (includeDl05) {
    values.push(["DL05 (5085)", "", "Live", "Live", "", "", "", "", "", ""]);
    formulas.push([]);
  }
  return { title: "Product Status", values, formulas };
}

function sampleChild(title, { formula = false, cp8Val = "", includeDl05 = false } = {}) {
  const values = [
    ["Notes"],
    ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", title.trim()],
    ["", "", "", "", "Launch Time", "Delivery time", "Translation", "Page Status（详情页上线情况）", "Purchasing Link", "WTB button"],
    ["CP8", "2026/6/8", "Live", "Live", "", "", "", cp8Val, "", ""]
  ];
  const formulas = [
    [], [], [],
    ["", "", "", "", "", "", "", formula ? "=IF(A4=\"\",,XLOOKUP(A4,'Product Status'!A:A,'Product Status'!I:I))" : "", "", ""]
  ];
  if (includeDl05) {
    values.push(["DL05 (5085)", "", "Live", "Live", "", "", "", "", "", ""]);
    formulas.push([]);
  }
  return { title, values, formulas };
}

test("syncLaunchingPlan defaults to enabled unless explicitly turned off", () => {
  assert.equal(isLaunchingPlanSyncEnabled({}), true);
  assert.equal(isLaunchingPlanSyncEnabled({ syncLaunchingPlan: "1" }), true);
  assert.equal(isLaunchingPlanSyncEnabled({ syncLaunchingPlan: "0" }), false);
  assert.equal(isLaunchingPlanSyncEnabled({ syncLaunchingPlan: "false" }), false);
});

test("findSheetBySiteCode trims leading and trailing spaces in Google tab names", () => {
  const sheets = [{ title: " TH" }, { title: " LA" }, { title: "ARG " }, { title: " AU" }];
  assert.equal(findSheetBySiteCode(sheets, "th")?.title, " TH");
  assert.equal(findSheetBySiteCode(sheets, "la")?.title, " LA");
  assert.equal(findSheetBySiteCode(sheets, "arg")?.title, "ARG ");
  assert.equal(findSheetBySiteCode(sheets, "au")?.title, " AU");
});

test("writes both master and child when neither cell is a formula", () => {
  const plan = planLaunchingPlanPublishUpdates({
    masterSheet: sampleMaster({ formula: false }),
    childSheets: [sampleChild("DE", { formula: false })],
    items: [{ siteCode: "de", productName: "CP8" }]
  });
  assert.equal(plan.missing.length, 0);
  assert.equal(plan.updates.length, 2);
  assert.deepEqual(plan.updates.map((u) => u.range), ["'Product Status'!I4", "'DE'!H4"]);
  assert.ok(plan.updates.every((u) => u.value === "Live"));
});

test("protects master XLOOKUP formula before migration and writes only child", () => {
  const plan = planLaunchingPlanPublishUpdates({
    masterSheet: sampleMaster({ formula: true }),
    childSheets: [sampleChild("DE", { formula: false })],
    items: [{ siteCode: "de", productName: "CP8" }]
  });
  assert.deepEqual(plan.updates.map((u) => u.range), ["'DE'!H4"]);
  assert.equal(plan.skipped[0].reason, "formula-protected");
});

test("writes only master after migration when child H column is formula-linked", () => {
  const plan = planLaunchingPlanPublishUpdates({
    masterSheet: sampleMaster({ formula: false }),
    childSheets: [sampleChild("DE", { formula: true })],
    items: [{ siteCode: "de", productName: "CP8" }]
  });
  assert.deepEqual(plan.updates.map((u) => u.range), ["'Product Status'!I4"]);
  assert.equal(plan.skipped[0].reason, "formula-linked");
});

test("reports missing products for user confirmation popup instead of inserting rows", () => {
  const plan = planLaunchingPlanPublishUpdates({
    masterSheet: sampleMaster({ formula: false }),
    childSheets: [sampleChild(" TH", { formula: true })],
    items: [{ siteCode: "th", productName: "DL05 (5085)" }]
  });
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.missing.length, 1);
  assert.equal(plan.missing[0].productName, "DL05 (5085)");
  assert.equal(plan.missing[0].siteCode, "th");
});

test("createLaunchingPlanPublishSync degrades gracefully when Google Sheets auth is unavailable", async () => {
  const sync = createLaunchingPlanPublishSync({
    ga4Feature: { status: () => ({ connected: false, sheetsConnected: false }) }
  });
  const res = await sync.sync([{ siteCode: "de", productName: "CP8" }]);
  assert.equal(res.status, "auth-required");
  assert.equal(res.updatedCount, 0);
});
