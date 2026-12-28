const test = require("node:test");
const assert = require("node:assert/strict");
const { languageIssue } = require("./product-detail-audit");

test("reports a clear language mismatch", () => {
  const issue = languageIssue("detail", "让智能生活更简单，让您的家庭更加安全", "en");
  assert.equal(issue.type, "product-content-language-mismatch");
  assert.equal(issue.section, "detail");
});

test("accepts matching English detail content", () => {
  const issue = languageIssue("specifications", "Smart protection for your home with easy installation", "en");
  assert.equal(issue, null);
});
