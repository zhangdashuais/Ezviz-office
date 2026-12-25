const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ENGLISH_SOURCE_HEADER,
  isEnglishPublishingHeader,
  publishingDatasheetHeaders,
  hasCombinedPublishingSheets,
  publishingSheetName,
  readyPublishingHeaders,
  preferredPublishingLanguageHeader,
  productNameFromCombinedWorkbook,
  productNameFromDatasheetKey,
  resolveCombinedPublishingProductName,
  isOfficeTemporaryWorkbook,
  publishingWorkbookInfo,
  publishingProductMatchKey
} = require("../../../办公软件/111/src/product-publishing-input-rules");

test("adds the Datasheet source column as an English publishing choice only when needed", () => {
  assert.equal(isEnglishPublishingHeader("1_English (English-英文)"), true);
  assert.deepEqual(
    publishingDatasheetHeaders(["German", "French"], true),
    [ENGLISH_SOURCE_HEADER, "German", "French"]
  );
  assert.deepEqual(
    publishingDatasheetHeaders(["English", "German"], true),
    ["English", "German"]
  );
  assert.deepEqual(publishingDatasheetHeaders(["German"], false), ["German"]);
});

test("detects and names a combined Europe-drive publishing workbook", () => {
  assert.equal(hasCombinedPublishingSheets(["Datasheet", "Specification"]), true);
  assert.equal(hasCombinedPublishingSheets(["Data Sheet", "Spec"]), true);
  assert.equal(hasCombinedPublishingSheets(["Notes", "Datasheet", "Specifications"]), true);
  assert.equal(hasCombinedPublishingSheets(["Datasheet"]), false);
  assert.equal(productNameFromCombinedWorkbook("TY1 G1 3K 网站翻译表.xlsx"), "TY1 G1 3K");
  assert.equal(productNameFromCombinedWorkbook("S10_website.xlsx"), "S10");
  assert.equal(productNameFromCombinedWorkbook("S10 - Website .xlsx"), "S10");
  assert.equal(
    productNameFromCombinedWorkbook("CB90f Triple Kit 3K - Website.xlsx"),
    "CB90f Triple Kit 3K"
  );
  assert.equal(
    productNameFromCombinedWorkbook("HB60 Dual 4G Kit - Website (1).xlsx"),
    "HB60 Dual 4G Kit"
  );
  assert.equal(
    productNameFromCombinedWorkbook("HB60 Dual 4G Kit - Website (2).xlsx"),
    "HB60 Dual 4G Kit"
  );
  assert.equal(
    productNameFromCombinedWorkbook("TY8 2K 网站翻译表 (3).xlsx"),
    "TY8 2K"
  );
  assert.equal(productNameFromCombinedWorkbook("Camera (1).xlsx"), "Camera (1)");
  assert.equal(productNameFromCombinedWorkbook("CB90x_Dual_4G_Kit - Website.xlsx"), "CB90x Dual 4G Kit");
  assert.equal(publishingSheetName(["Datasheet", "Specifications"], "specification"), "Specifications");
  assert.equal(publishingSheetName(["Specifications", "Datasheet"], "datasheet"), "Datasheet");
  assert.equal(publishingSheetName(["Sheet1"], "datasheet"), "Sheet1");
  assert.deepEqual(
    readyPublishingHeaders(["English", "German", "French"], ["OK", "Pending", "ok"]),
    ["English", "French"]
  );
  assert.deepEqual(
    readyPublishingHeaders(["English", "German"], ["Specifications", "Spezifikationen"]),
    ["English", "German"]
  );
});

test("Spanish publishing headers distinguish Spain from Latin America", () => {
  const headers = [
    "15_Español (Spanish-西班牙语)",
    "42_Español (Latinoamérica)(Spanish(Latin)_拉美西班牙语）"
  ];
  assert.equal(preferredPublishingLanguageHeader("es", headers), headers[0]);
  assert.equal(preferredPublishingLanguageHeader("la", headers), headers[1]);
  assert.equal(preferredPublishingLanguageHeader("arg", headers), headers[1]);
  assert.equal(preferredPublishingLanguageHeader("nl", headers), "");
});

test("uses the first Datasheet field as a safe additional product-name rule", () => {
  assert.equal(productNameFromDatasheetKey("CB8_Lite_4G_3K_Kit_2"), "CB8 Lite 4G 3K Kit");
  assert.equal(productNameFromDatasheetKey("CP8_1"), "CP8");
  assert.equal(productNameFromDatasheetKey("goods.CP8_1"), "");
  assert.equal(
    resolveCombinedPublishingProductName("HB60 Dual 4G Kit - Website (1).xlsx", "HB60_DUAL_4G_KIT_1"),
    "HB60 Dual 4G Kit"
  );
  assert.equal(
    resolveCombinedPublishingProductName("CB8 Lite 4G 3K Kit Website draft.xlsx", "CB8_Lite_4G_3K_Kit_2"),
    "CB8 Lite 4G 3K Kit"
  );
  assert.equal(
    resolveCombinedPublishingProductName("CB90 Dual Kit 3K - Website.xlsx", "CB90_DUAL_3K_KIT_2"),
    "CB90 DUAL 3K KIT"
  );
  assert.equal(
    resolveCombinedPublishingProductName("HB60 Dual 4G Kit - Website.xlsx", "HB60_DUAL_4G_1"),
    "HB60 Dual 4G Kit"
  );
});

test("parses batch workbook type and product name from the filename", () => {
  assert.deepEqual(publishingWorkbookInfo("Folder/CP8 datasheet.xlsx"), {
    kind: "datasheet", productName: "CP8"
  });
  assert.deepEqual(publishingWorkbookInfo("Folder/CP8 spec.xlsx"), {
    kind: "specification", productName: "CP8"
  });
  assert.deepEqual(publishingWorkbookInfo("CP8 Specifications_VN_revised.xlsx"), {
    kind: "specification", productName: "CP8"
  });
  assert.deepEqual(publishingWorkbookInfo("CB90x_Dual_4G_Kit_datasheet.xlsx"), {
    kind: "datasheet", productName: "CB90x Dual 4G Kit"
  });
  assert.deepEqual(publishingWorkbookInfo("CB90x_Dual_4G_Kit_spec.xlsx"), {
    kind: "specification", productName: "CB90x Dual 4G Kit"
  });
  assert.deepEqual(publishingWorkbookInfo("Spectra datasheet.xlsx"), {
    kind: "datasheet", productName: "Spectra"
  });
  assert.deepEqual(publishingWorkbookInfo("readme.txt"), { kind: "", productName: "" });
  assert.equal(isOfficeTemporaryWorkbook("Products/Alarm Light Camera/~$Alarm Light Camera Datasheet.xlsx"), true);
  assert.deepEqual(publishingWorkbookInfo("Products/~$Alarm Light Camera Datasheet.xlsx"), {
    kind: "", productName: ""
  });
  assert.equal(
    publishingProductMatchKey("CB90 Dual 3K Kit"),
    publishingProductMatchKey("CB90 Dual Kit 3K")
  );
});
