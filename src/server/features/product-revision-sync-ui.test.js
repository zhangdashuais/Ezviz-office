const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("cheerio");

const html = fs.readFileSync(
  path.resolve(__dirname, "../../../办公软件/111/inline-packager.html"),
  "utf8"
);
const script = fs.readFileSync(
  path.resolve(__dirname, "../../../办公软件/111/src/module-product-revision-sync.js"),
  "utf8"
);
const style = fs.readFileSync(
  path.resolve(__dirname, "../../../办公软件/111/assets/style.css"),
  "utf8"
);
const campaignConfig = JSON.parse(fs.readFileSync(
  path.resolve(__dirname, "../../../config/banner-check.json"),
  "utf8"
));

test("Details sync target sites include South Asia, Hungary and Greece", () => {
  const enabledCodes = new Set(campaignConfig.sites
    .filter((site) => site.enabled !== false)
    .map((site) => site.siteCode));
  ["sas", "hu", "gr"].forEach((siteCode) => assert.ok(enabledCodes.has(siteCode)));
  assert.match(script, /fetch\(serviceBase \+ "\/api\/campaign\/sites"\)/);
  assert.match(script, /!includesDetails\(\) \|\| site\.siteCode !== "hq"/);
});

test("hidden product options stay hidden even when their component class sets display", () => {
  assert.match(style, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
});

test("publishing and revisions use their own navigation, options and forms", () => {
  const $ = load(html);
  const optionValues = (selector) => $(selector).find("option").map((_, option) => $(option).val()).get();
  assert.deepEqual(optionValues("#tab-product-revision-sync #revisionSyncOperation"), [
    "publish-batch", "publish-single", "delist"
  ]);
  assert.deepEqual(optionValues("#tab-global-revision #revisionNormalFlowPanel #globalRevisionOperation"), [
    "revision", "common", "datasheet"
  ]);
  assert.equal($('#tab-global-revision button[aria-controls="revisionNormalFlowPanel"][aria-pressed="true"]').text(), "正常修订流程");
  assert.equal($('#tab-global-revision button[aria-controls="revisionRegionalSheetPanel"][aria-pressed="false"]').text(), "区域修订表");
  assert.deepEqual($("#globalRevisionScopes input[type=checkbox]").map((_, input) => $(input).val()).get(), [
    "content-sync", "specification-only", "spec-ai-patch", "language-only", "ump-datasheet"
  ]);
  assert.deepEqual($("#globalRevisionScopes input[type=checkbox]:checked").map((_, input) => $(input).val()).get(), [
    "content-sync", "ump-datasheet"
  ]);
  assert.equal($("#tab-global-revision #revisionCommonPartPanel").length, 1);
  const datasheetForm = $("#tab-global-revision form#revisionDatasheetPanel[hidden]");
  assert.equal(datasheetForm.find('input[type="file"][required]').attr("accept"), ".pdf,.xls,.xlsx");
  assert.equal(datasheetForm.find('button[type="submit"]').length, 1);
  const regionalSheetPanel = $("#tab-global-revision #revisionRegionalSheetPanel[hidden]");
  assert.equal(regionalSheetPanel.find("#regionalRevisionForm, #regionalRevisionAppsScriptForm").length, 2);
  assert.equal($('.nav-item[data-target="tab-regional-revision-sheet"]').length, 0);
  assert.equal($('[aria-controls="revisionSpec"], #revisionSpec, script[src*="module-specification-translation"]').length, 0);
  assert.equal($('[aria-controls="revisionDetail"], #revisionDetail, script[src*="module-detail-address-replacement"]').length, 0);
  assert.match(html, /id="revisionSyncLanguageDatasheet"/);
  assert.match(script, /operationSelect\.addEventListener\("change", updateModeUi\)/);
  assert.doesNotMatch(script, /nav-item\[data-target="tab-language-package"\]/);
  assert.match(script, /form\.append\("revisionOperations", JSON\.stringify\(scopes\)\)/);
});

test("language-only results show both English sources and their cell addresses", () => {
  assert.match(script, /appendSourceMismatches\(lines, item\.languagePackage\?\.sourceMismatches/);
});

test("batch publishing only renders sites whose Specification language is ready", () => {
  assert.match(script, /workbookHeaders\(product\.files\.specification, "specification", true\)/);
  assert.match(script, /!isBatchPublishing\(\)[\s\S]*autoLanguageHeader\(site\.siteCode, specificationHeaders\)/);
});

test("batch publishing exposes force translation overwrite and includes it in the request signature", () => {
  assert.match(html, /id="revisionForceTranslationOverwrite" type="checkbox"/);
  assert.ok(html.indexOf('id="revisionForceTranslationOverwriteLabel"')
    < html.indexOf('id="revisionSyncSelectMatched"'));
  assert.match(html, /覆盖当前冲突语言包译文（默认关闭；仅覆盖目标译文，不修改英文原文或 Sheet1）/);
  assert.match(script, /forceTranslationOverwrite: forceTranslationOverwriteInput\.checked/);
  assert.match(script, /form\.append\("forceTranslationOverwrite", forceTranslationOverwriteInput\.checked \? "1" : "0"\)/);
  assert.match(script, /forceTranslationOverwriteLabel\.hidden = !isPublishing\(\)/);
  assert.match(script, /const shouldRefreshPreview = Boolean\(validatedPreview\) && isPublishing\(\)/);
  assert.match(script, /invalidatePreview\(true\)/);
});

test("single-product publishing accepts separate Spec and Datasheet uploads", () => {
  assert.match(html, /value="publish-single">产品上架（单产品：Spec \+ Datasheet）/);
  assert.match(script, /workbookHeaders\(file, "specification", isSinglePublishing\(\)\)/);
  assert.match(script, /if \(isSinglePublishing\(\)\) return `\/api\/product-publishing\/\$\{action\}`/);
  assert.match(script, /form\.append\("specExcel", file\)/);
  assert.match(script, /form\.append\("languageDatasheet", languageDatasheet\)/);
  assert.match(script, /if \(isSinglePublishing\(\)\) \{[\s\S]*form\.append\("forceTranslationOverwrite"/);
  assert.match(script, /form\.append\("bindProductSupport", bindProductSupportInput\.checked/);
  assert.match(script, /forceTranslationOverwriteLabel\.hidden = !isPublishing\(\)/);
  assert.match(script, /bindProductSupportLabel\.hidden = !isPublishing\(\)/);
});

test("batch publishing enables exact Product Support binding by default", () => {
  assert.match(html, /id="revisionBindProductSupport" type="checkbox" checked/);
  assert.match(html, /仅按产品名称精确匹配，缺失或重名时告警并跳过/);
  assert.match(script, /bindProductSupport: bindProductSupportInput\.checked/);
  assert.match(script, /form\.append\("bindProductSupport", bindProductSupportInput\.checked \? "1" : "0"\)/);
  assert.match(script, /bindProductSupportLabel\.hidden = !isPublishing\(\)/);
  assert.match(script, /appendProductSupport\(lines, siteResult\.productSupport/);
});

test("single-product publishing supports uploading a single combined Europe Website workbook", () => {
  assert.match(script, /function resolvedSingleFiles\(\)/);
  assert.match(script, /async function applySingleCombinedWorkbook\(file\)/);
  assert.match(script, /isSinglePublishing\(\) && file && await isCombinedPublishingWorkbook\(file, true\)/);
  assert.match(script, /const detectedName = await combinedPublishingProductName\(file\)/);
  assert.match(script, /Specification \/ 欧洲 Website 合并表/);
});

test("single-product publish submit rendering handles null sourceSite safely", () => {
  assert.match(script, /publishing\s*\?\s*"复制源：逐目标站从本站国际产品列表读取，不登录国际站账号"\s*:\s*\(languageOnly \|\| !result\.sourceSite\)/);
});

test("my, id, and in target sites auto-match English in the publishing UI", () => {
  assert.match(script, /\bin:\s*\["english"\]/);
  assert.match(script, /\bmy:\s*\["english"\]/);
  assert.match(script, /\bid:\s*\["english"\]/);
});

test("revision UI exposes red-only language, red-only Spec, and skip-readback checkboxes", () => {
  assert.match(html, /id="revisionRedOnlyLanguage" type="checkbox"/);
  assert.match(html, /id="revisionRedOnlySpec" type="checkbox"/);
  assert.match(html, /id="revisionSkipReadback" type="checkbox"/);
  assert.match(script, /form\.append\("redOnlyLanguage", "1"\)/);
  assert.match(script, /form\.append\("redOnlySpec", "1"\)/);
  assert.match(script, /form\.append\("skipReadbackVerification", "1"\)/);
  assert.match(script, /成功（已跳过回读核验）/);
});

test("publishing UI enables launching plan sync by default and alerts when rows are missing", () => {
  assert.match(html, /id="revisionSyncLaunchingPlan" type="checkbox" checked/);
  assert.match(script, /form\.append\("syncLaunchingPlan", syncLaunchingPlanInput\.checked \? "1" : "0"\)/);
  assert.match(script, /alertLaunchingPlanIssues\(data\.result\)/);
  assert.match(script, /window\.alert\(/);
});

test("global revision UI integrates default-checked optional UMP Datasheet, AI Spec patch, and auto-select live sites", () => {
  assert.match(html, /id="revisionSpecAiInstruction"/);
  assert.match(html, /id="revisionUmpDatasheetFile"/);
  assert.match(html, /id="revisionUmpCoverFile"/);
  assert.match(html, /id="revisionSyncAutoSelectLive"/);
  assert.match(script, /form\.append\("specAiInstruction"/);
  assert.match(script, /form\.append\("umpDatasheetFile"/);
  assert.match(script, /form\.append\("umpCoverFile"/);
  assert.match(script, /\/api\/product-availability\/search/);
  assert.match(script, /\(isPublishing\(\) \|\| isRevision\(\)\) && skipReadbackInput\?\.checked/);
});
