const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const path = require("node:path");
const fs = require("node:fs");
const { translationChangeCounts } = require("./language-package-workbook");

const window = {};
for (const file of ["operation-brief.js", "product-brief.js"]) {
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../../../办公软件/111/src", file), "utf8"), { window });
}

test("translation change counts distinguish fill, overwrite, cleaning and new fields", () => {
  const counts = translationChangeCounts({
    updates: [{ current: " ", translation: "a" }, { current: "old", translation: "new" },
      { current: "two\nlines", translation: "two lines" }],
    newFields: [{ key: "color" }]
  });
  assert.deepEqual(counts, { filled: 1, replaced: 1, normalized: 1, added: 1 });
});

const site = { name: "西班牙", siteCode: "es" };
const languagePackage = {
  changedCellCount: 4, appendedFieldCount: 3, translationHeader: "Español",
  changeCounts: { filled: 2, replaced: 1, normalized: 1, added: 3 },
  preservedExisting: [
    { key: "color", same: false, translation: "private text", current: "old value" },
    { key: "model", same: true, sourceMismatch: true }, { key: "box", same: true }
  ]
};
const product = { productName: "X1", status: "ready", result: {
  results: [{ site, status: "ready", languagePackage, desiredProductDescription: "private description" }]
} };

test("preview summarizes the plan without raw translations, logs or saved claims", () => {
  const report = window.productReport({ mode: "product-publishing-batch-preview", results: [product],
    logs: ["private logs"] }, false, "批量上架");
  assert.equal(report.body.phase, "preview");
  assert.match(report.body.text, /预计变更 7（补空 2、替换 1、新增 3、格式整理 1）/);
  assert.match(report.body.text, /待校对 2/);
  assert.doesNotMatch(report.body.text, /private|old value|已核验变更/);
});

test("batch submission counts merged packages once and includes failed sites", () => {
  const report = window.productReport({ mode: "product-publishing-batch-submit", results: [product, product],
    languagePackageResults: [{ site, status: "completed", changedCellCount: 4 },
      { site: { name: "法国" }, status: "failed", warnings: [{message: "回读不一致"}] }] }, true, "批量上架");
  assert.match(report.body.text, /已核验变更 4/);
  assert.match(report.body.text, /法国.*回读不一致/);
  assert.equal(report.details.length, 2);
});

test("unverified changes are never included in verified totals", () => {
  const report = window.productReport({ results: [{ site, status: "completed",
    components: { languagePackage: "passed-unverified" }, languagePackage }] }, true, "单产品");
  assert.match(report.body.text, /已核验变更 0.*未确认变更 7/);
});

test("large reports keep the task total and failures ahead of sample details", () => {
  const report = window.productReport({ productCount: 500,
    results: [...Array(499).fill(product), { status: "failed", error: "最后一项预检失败" }] }, false, "上架");
  assert.ok(report.body.text.length <= 9000);
  assert.ok(report.omitted > 0);
  assert.match(report.body.text, /产品 500/);
  assert.match(report.body.text, /最后一项预检失败/);
});
