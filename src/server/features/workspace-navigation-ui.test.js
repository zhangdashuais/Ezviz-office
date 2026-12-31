const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { load } = require("cheerio");

const root = path.resolve(__dirname, "../../..");
const html = fs.readFileSync(path.join(root, "办公软件/111/inline-packager.html"), "utf8");
const $ = load(html);

test("the workbench starts on the home page with the shared greeting and retains inline packaging", () => {
  assert.equal($(".tab-content.active").length, 1);
  assert.equal($(".tab-content.active").attr("id"), "tab-home");
  assert.equal($("#tools .nav-item.active").attr("data-target"), "tab-home");
  assert.equal($("#tools [data-target='tab-inline'], #tab-inline").length, 2);
  assert.equal($("#cozyHealingBar + #tab-home").length, 1);
  assert.equal($("#tab-home #homeSearch").length, 1);
});

test("the two consoles link to each other from the header and use shared shell styling", () => {
  const monitor = load(fs.readFileSync(path.join(root, "monitor/index.html"), "utf8"));
  const officeStyle = fs.readFileSync(path.join(root, "办公软件/111/assets/style.css"), "utf8");
  assert.equal($('.top-navbar .top-nav-tabs a[href="/monitor/"]').length, 1);
  assert.equal(monitor('.top-navbar .top-nav-tabs a[href="/inline-packager.html"]').length, 1);
  assert.equal(monitor('.top-navbar .top-nav-tabs a[href="/monitor/"][aria-current="page"]').length, 1);
  assert.equal($('.top-navbar > #consoleToolbar').length, 1);
  assert.equal(monitor('.top-navbar > #consoleToolbar').length, 1);
  assert.equal(monitor('main #consoleToolbar').length, 0);
  assert.equal(monitor('.navbar-right a[href*="google-data"]').length, 0);
  assert.equal(monitor('link[href^="/assets/console-shell.css"]').length, 1);
  assert.match(officeStyle, /@import url\("\.\/console-shell\.css/);
});

test("the workbench and monitoring navigation exclude the retired marketing and audit pages", () => {
  for (const tab of ["tab-campaign-tools", "tab-ezviz-site-audit", "tab-ga4"]) {
    assert.equal($(`#${tab}, [data-target="${tab}"], [data-monitor-target="${tab}"]`).length, 0);
  }
  assert.doesNotMatch($("#tools").text(), /营销与巡查/);
  assert.equal($('script[src*="module-campaign-tools"], script[src*="module-ezviz-site-audit"]').length, 0);
});

test("WTB and the independent reporting and monitoring pages remain accessible", () => {
  assert.equal($('#tools [data-target="tab-wtb-tools"]').length, 1);
  assert.equal($("#tab-wtb-tools #wtbSiteSelect, #tab-wtb-tools #wtbBuildPlanBtn, #tab-wtb-tools #wtbSubmitBtn").length, 3);
  assert.equal($('script[src="src/module-wtb.js"],script[src^="src/module-wtb.js?"]').length, 1);
  assert.equal($('#monitorNav [data-monitor-target="tab-monitor"]').length, 1);
  assert.equal($('#monitorNav [data-monitor-target="tab-monitor-alerts"]').length, 1);
  assert.equal($('.navbar-right a[href*="google-data"]').length, 0);
  assert.equal($('#monitorNav a[href="/monitor/#google"]').length, 1);
  assert.equal($('#monitorNav a[href="/monitor/#products"]').length, 1);
});

test("general site campaigns have a separate entry and custom links", () => {
  assert.equal($('#tools [data-target="tab-banner"]').length,1);
  assert.equal($("#tab-banner #siteCampaignName, #tab-banner #siteCampaignDestination, #tab-banner #siteCampaignPopupDestination").length,3);
  assert.equal($("#tab-dtc #siteCampaignLinks").length,0);
});

test("DTC Banner and Popup share a preflight tab with opt-in expired slot reuse", () => {
  assert.equal($('#tools [data-target="tab-dtc"]').length, 1);
  assert.deepEqual($("#dtcMode option").map((_,option)=>option.attribs.value).get(),["banner","popup","both"]);
  assert.equal($("#dtcFields #dtcReuse[type=checkbox]:not([checked])").length,1);
  assert.equal($("#dtcImageDialog img").length,1);
  assert.equal($("#dtcFolder[checked], #dtcSingle[type=radio]").length,2);
  assert.deepEqual($("#dtcFiles input[type=file]").map((_,input)=>input.attribs.name).get(),
    ["bannerPcImage","bannerMobileImage","popupImage"]);
  assert.equal($("#tab-dtc #dtcPlan, #tab-dtc #dtcInspect, #tab-dtc #dtcPublish[disabled]").length, 3);
  assert.equal($('script[src^="src/module-dtc.js?"]').length, 1);
  assert.equal($("#dtcUtmPreview, #dtcUtmApply[disabled]").length, 2);
});

test("template organizer opens from the three workflows only", () => {
  assert.equal($("#tab-template-organizer, [data-target=tab-template-organizer]").length, 0);
  assert.equal($("#tab-wtb-tools [data-organize=wtb], #officeTdkPublish [data-organize=tdk]").length, 2);
  assert.equal($("#organizerDialog #organizerApply").length, 1);
  const view = fs.readFileSync(path.join(root, "办公软件/111/src/tdk-generator-view.js"), "utf8");
  assert.match(view, /data-organize="tdk-products"/);
});
