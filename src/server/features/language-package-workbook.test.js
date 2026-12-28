const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const XLSX = require("xlsx");
const { singleLineCellText } = require("./spreadsheet-text");
const {
  parseLanguageDatasheet,
  yellowPublishingDependency,
  resolveDatasheetLanguage,
  readLanguagePackage,
  languagePackageImportDatasheet,
  planLanguagePackageUpdates,
  planPublishingLanguagePackageUpdates,
  planDatasheetRevisionLanguagePackageUpdates,
  languagePackageKeySnapshot,
  languagePackageSheetSnapshot,
  assertSafePlan,
  assertPlanPreservesSheet,
  writeUpdatedLanguagePackage,
  writeUpdatedLanguagePackageNative,
  normalizeSourceForComparison,
  normalizeTranslationForComparison,
  workbookContentFingerprintForGlobalRebase
} = require("./language-package-workbook");

test("recognizes only yellow proofread-dependency rows", () => {
  const text = "If you have proofread CP8, then no need to review the following strings.";
  assert.equal(yellowPublishingDependency({ v: text, s: {
    patternType: "solid", fgColor: { rgb: "FFFF00" }
  } }), "CP8");
  assert.equal(yellowPublishingDependency({ v: text, s: {
    patternType: "solid", fgColor: { rgb: "FFFFFF" }
  } }), "");
  assert.equal(yellowPublishingDependency({ v: text, s: { patternType: "none" } }), "CP8");
  assert.equal(yellowPublishingDependency({ v: "CP8_5", s: {
    patternType: "solid", fgColor: { rgb: "FFFF00" }
  } }), "");
});

test("keeps the dependency section when a combined workbook loses its yellow fill", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "French"],
    ["HP8_1", "Own source", "HP8 text"],
    ["If you have proofread CP8, then no need to review the following strings.", "", ""],
    ["CP8_5", "Shared source", "CP8 text"]
  ]));
  assert.deepEqual(parsed.dependencies, [{
    productName: "CP8", markerRow: 3, keys: ["CP8_5"]
  }]);
  assert.equal(parsed.rows.find((row) => row.key === "CP8_5").dependencyProductName, "CP8");
  assert.equal(parsed.rows.find((row) => row.key === "HP8_1").dependencyProductName, undefined);
});

test("source comparison ignores casing and whitespace but not changed words", () => {
  assert.equal(
    normalizeSourceForComparison("Great Brands Don't Age. They Adapt."),
    normalizeSourceForComparison("Great brands don't age. They adapt.")
  );
  assert.equal(
    normalizeSourceForComparison("appearance) from 2022"),
    normalizeSourceForComparison("appearance)from 2022")
  );
  assert.notEqual(
    normalizeSourceForComparison("ULTRA HD"),
    normalizeSourceForComparison("ULTRA UD")
  );
});

test("source comparison tolerates HTML spaces, footnote glyphs, and trailing punctuation", () => {
  assert.equal(
    normalizeSourceForComparison("Time intervals&nbsp;create video4"),
    normalizeSourceForComparison("Time intervals create video⁴.")
  );
});

test("translation comparison ignores Excel line-ending conversion", () => {
  assert.equal(
    normalizeTranslationForComparison("restez connecté\r\n\r\nà tout moment"),
    normalizeTranslationForComparison("restez connecté\n\nà tout moment")
  );
});

test("translation comparison ignores invisible direction markers", () => {
  assert.equal(
    normalizeTranslationForComparison("دقة 2K\u200e"),
    normalizeTranslationForComparison("دقة 2K")
  );
});

function workbookBuffer(rows, bookType = "xlsx") {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
  return XLSX.write(workbook, { type: "buffer", bookType });
}

function datasheetBuffer() {
  return workbookBuffer([
    ["Field", "Source", "Spanish", "French"],
    ["product_title", "Smart camera", "Cámara inteligente", "Caméra intelligente"],
    ["duplicate_key", "Same source", "Mismo texto", "Même texte"],
    ["blank_translation", "Keep existing", "", ""]
  ]);
}

function packageBuffer() {
  return workbookBuffer([
    [
      "Category (cannot be modified)",
      "Serial number (cannot be modified)",
      "Single word (cannot be modified)",
      "en-US(cannot be modified)",
      "es-ES(need translation)",
      "Descr"
    ],
    ["goods", "G1", "product_title", "Smart camera", "Cámara antigua", ""],
    ["goods", "G2", "duplicate_key", "Same source", "Anterior 1", ""],
    ["goods", "G3", "duplicate_key", "Same source", "Anterior 2", ""],
    ["goods", "G4", "blank_translation", "Keep existing", "Conservar", ""]
  ], "biff8");
}

test("parses language Datasheet and resolves a target language", () => {
  const parsed = parseLanguageDatasheet(datasheetBuffer());
  assert.deepEqual(parsed.headers, ["Spanish", "French"]);
  assert.equal(parsed.rows[0].key, "product_title");
  assert.equal(
    resolveDatasheetLanguage(parsed, { siteCode: "es" }, { es: ["spanish"] }),
    "Spanish"
  );
});

test("single-line conversion leaves cells without line breaks untouched", () => {
  assert.equal(singleLineCellText("  keep  spacing  "), "  keep  spacing  ");
  assert.equal(singleLineCellText("first\n \r\n_x000D_ second"), "first second");
});

test("replaces cell line breaks and Excel carriage-return escapes before writing translations", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["product_title", "Smart camera", "Cámara\r\ninteligente\n_x000D_ para casa\r"]
  ]));
  assert.equal(parsed.rows[0].translations.Spanish, "Cámara inteligente para casa");
  const packageInfo = readLanguagePackage(packageBuffer(), "es-ES");
  const plan = planLanguagePackageUpdates(packageInfo, parsed, "Spanish");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "language-single-line-"));
  try {
    const output = path.join(directory, "es-ES.xls");
    writeUpdatedLanguagePackage(packageInfo, plan, output);
    const result = readLanguagePackage(output, "es-ES");
    assert.equal(result.workbook.Sheets.Sheet1.E2.v, "Cámara inteligente para casa");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("Datasheet parser selects the Datasheet sheet from a combined Europe-drive workbook", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["English", "", "German", ""],
    ["Specifications", "", "Technische Daten", ""]
  ]), "Specifications");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Key", "English (Source)", "German"],
    ["goods.title", "Camera", "Kamera"]
  ]), "Datasheet");
  const parsed = parseLanguageDatasheet(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(parsed.sheetName, "Datasheet");
  assert.deepEqual(parsed.headers, ["German"]);
  assert.equal(parsed.rows[0].key, "goods.title");
});

test("only validates the selected language column and reports usable row issues", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish", "French"],
    ["Review note for the following strings", "", "", ""],
    ["product_title", "Smart camera", "Cámara inteligente", "Caméra intelligente"],
    ["french_only_problem", "", "", "Texte français"]
  ]));
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].key, "product_title");
  const languagePackage = readLanguagePackage(packageBuffer(), "es-ES");
  const plan = planLanguagePackageUpdates(languagePackage, parsed, "Spanish");
  assert.equal(plan.inputWarnings.length, 0);
  assert.equal(plan.changedCellCount, 1);
});

test("selected-language row errors become located warnings instead of blocking updates", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish", "French"],
    ["product_title", "Smart camera", "Primero", "Caméra"],
    ["product_title", "Smart camera", "Último", ""],
    ["", "Missing key", "Sin clave", ""],
    ["french_problem", "", "", "Texte français"]
  ]));
  const plan = planLanguagePackageUpdates(readLanguagePackage(packageBuffer(), "es-ES"), parsed, "Spanish");
  assert.equal(plan.changedCellCount, 1);
  assert.equal(plan.updates[0].translation, "Último");
  assert.deepEqual(plan.inputWarnings.map((item) => item.type), ["duplicate-key", "missing-key"]);
  assert.deepEqual(plan.inputWarnings.map((item) => item.location), ["Sheet1!C3", "Sheet1!C4"]);
});

test("a readable Datasheet without translation columns remains parseable", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source"],
    ["product_title", "Smart camera"]
  ]));
  assert.deepEqual(parsed.headers, []);
  assert.equal(parsed.rows.length, 1);
});

test("product publishing can expose the Datasheet source column as English translation", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "German"],
    ["product_title", "Smart camera", "Smarte Kamera"]
  ]), { includeSourceAsEnglish: true });
  assert.deepEqual(parsed.headers, ["English (Source)", "German"]);
  assert.equal(parsed.rows[0].translations["English (Source)"], "Smart camera");
  assert.equal(
    resolveDatasheetLanguage(parsed, { siteCode: "uk" }, { uk: ["english"] }),
    "English (Source)"
  );
});

test("plans exact field and source matches, including identical duplicates", () => {
  const datasheet = parseLanguageDatasheet(datasheetBuffer());
  const languagePackage = readLanguagePackage(packageBuffer(), "es-ES");
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
  assert.equal(plan.safe, true);
  assert.equal(plan.matchedFieldCount, 2);
  assert.equal(plan.changedCellCount, 3);
  assert.equal(plan.skippedBlankCount, 1);
});

test("plans to remove existing translation line endings", () => {
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "French"],
    ["HP8_2", "Doorbell description", "Première ligne\r\n\r\nDeuxième ligne"]
  ]));
  const languagePackage = readLanguagePackage(workbookBuffer([
    ["Category", "Serial", "Single word", "en-US", "fr-FR(need translation)"],
    ["goods", "G1", "HP8_2", "Doorbell description", "Première ligne\n\nDeuxième ligne"]
  ], "biff8"), "fr-FR");
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "French");
  assert.equal(plan.changedCellCount, 1);
  assert.equal(plan.updates[0].translation, "Première ligne Deuxième ligne");
});

test("fill-blank planning preserves existing wording while removing its line breaks", () => {
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "French"],
    ["HP8_2", "Doorbell description", "Different new wording"]
  ]));
  const languagePackage = readLanguagePackage(workbookBuffer([
    ["Category", "Serial", "Single word", "en-US", "fr-FR(need translation)"],
    ["goods", "G1", "HP8_2", "Doorbell description", "Texte existant\n deuxième ligne"]
  ], "biff8"), "fr-FR");
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "French", {
    fillBlankOnly: true, preserveSource: true
  });
  assert.equal(plan.changedCellCount, 1);
  assert.equal(plan.updates[0].translation, "Texte existant deuxième ligne");
});

test("plans new Datasheet fields for append and treats the site package source as authoritative", () => {
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["product_title", "Different source", "Nuevo"],
    ["not_in_package", "Unknown", "Desconocido"]
  ]));
  const languagePackage = readLanguagePackage(packageBuffer(), "es-ES");
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
  assert.equal(plan.safe, true);
  assert.equal(plan.missing.length, 1);
  assert.equal(plan.newFields.length, 1);
  assert.equal(plan.sourceMismatches.length, 1);
  assert.equal(plan.changedCellCount, 1);
  if (plan.newFields.length) return;
  assert.throws(() => assertSafePlan(plan), /预检未通过/);
});

test("copies translations by stable key while only reporting a source mismatch", () => {
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["product_title", "Revised source", "Nuevo"]
  ]));
  const languagePackage = readLanguagePackage(packageBuffer(), "es-ES");
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
  assert.equal(plan.safe, true);
  assert.equal(plan.sourceMismatches.length, 1);
  assert.deepEqual(plan.sourceMismatches[0].packageEntries, [
    { location: "Sheet1!D2", source: "Smart camera" }
  ]);
  assert.equal(plan.sourceMismatches[0].expectedSource, "Revised source");
  assert.equal(plan.sourceMismatches[0].datasheetSourceLocation, "Sheet1!B2");
  assert.equal(plan.sourceChangedCellCount, 1);
  assert.equal(plan.sourceUpdates[0].source, "Revised source");
  assert.equal(plan.changedCellCount, 1);
  assert.doesNotThrow(() => assertSafePlan(plan));
});

test("writes an xls package and verifies updated cells", () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "language-package-"));
  try {
    const datasheet = parseLanguageDatasheet(datasheetBuffer());
    const languagePackage = readLanguagePackage(packageBuffer(), "es-ES");
    const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
    const outputPath = path.join(temporaryDirectory, "es-ES.xls");
    const result = writeUpdatedLanguagePackage(languagePackage, plan, outputPath);
    assert.equal(result.verifiedCellCount, 3);
    const verified = readLanguagePackage(outputPath, "es-ES");
    const sheet = verified.workbook.Sheets.Sheet1;
    assert.equal(sheet.E2.v, "Cámara inteligente");
    assert.equal(sheet.E3.v, "Mismo texto");
    assert.equal(sheet.E4.v, "Mismo texto");
    assert.equal(sheet.E5.v, "Conservar");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("appends new Datasheet fields to the language package end", () => {
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["new_field", "New source", "Nuevo"]
  ]));
  const languagePackage = readLanguagePackage(packageBuffer(), "es-ES");
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "language-package-append-"));
  try {
    const outputPath = path.join(temporaryDirectory, "es-ES.xlsx");
    const result = writeUpdatedLanguagePackage(languagePackage, plan, outputPath);
    assert.equal(result.appendedFieldCount, 1);
    const verified = readLanguagePackage(outputPath, "es-ES");
    const sheet = verified.workbook.Sheets.Sheet1;
    assert.equal(sheet.C6.v, "new_field");
    assert.equal(sheet.D6.v, "New source");
    assert.equal(sheet.E6.v, "Nuevo");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("publishing fills blank translations but preserves populated keys and mismatched sources", () => {
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["reviewed", "Same source", "Máquina"],
    ["empty", "Same source", "Nuevo"],
    ["different_source", "Changed source", "Cambio"],
    ["different_source_filled", "Changed source", "Cambio 2"],
    ["new_key", "New source", "Nuevo campo"]
  ]));
  const current = readLanguagePackage(workbookBuffer([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "reviewed", "Same source", "Revisado"],
    ["goods", "G2", "empty", "Same source", ""],
    ["goods", "G3", "different_source", "Old source", ""],
    ["goods", "G4", "different_source_filled", "Old source", "Revisado también"]
  ], "biff8"), "es-ES");
  const publishing = planLanguagePackageUpdates(current, datasheet, "Spanish", { fillBlankOnly: true });
  assert.deepEqual(publishing.updates.map((item) => item.key), ["empty", "different_source"]);
  assert.equal(publishing.updates[1].sourceMismatch, true);
  assert.deepEqual(publishing.newFields.map((item) => item.key), ["new_key"]);
  assert.equal(publishing.preservedExistingCount, 2);
  assert.equal(publishing.preservedExisting[0].current, "Revisado");
  assert.equal(publishing.preservedExisting[1].sourceMismatch, true);
  assert.equal(publishing.sourceChangedCellCount, 0);
  assert.deepEqual(publishing.sourceMismatches.map((item) => item.key), [
    "different_source", "different_source_filled"
  ]);
  const forcedDatasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["reviewed", "Same source", "Máquina"],
    ["empty", "Same source", "Nuevo"],
    ["different_source", "Changed source", "Cambio"],
    ["different_source_filled", "Changed source", "Cambio 2"]
  ]));
  const forcedWorkbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(forcedWorkbook, XLSX.utils.aoa_to_sheet([["protected"]]), "Sheet1");
  XLSX.utils.book_append_sheet(forcedWorkbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "reviewed", "Same source", "Revisado"],
    ["goods", "G2", "empty", "Same source", ""],
    ["goods", "G3", "different_source", "Old source", ""],
    ["goods", "G4", "different_source_filled", "Old source", "Revisado también"]
  ]), "Sheet2");
  const forcedPackage = readLanguagePackage(
    XLSX.write(forcedWorkbook, { type: "buffer", bookType: "xlsx" }), "es-ES"
  );
  const forced = planPublishingLanguagePackageUpdates(forcedPackage, forcedDatasheet, "Spanish", {
    forceOverwriteExisting: true
  });
  assert.deepEqual(forced.updates.map((item) => item.key), [
    "reviewed", "empty", "different_source", "different_source_filled"
  ]);
  assert.equal(forced.preservedExistingCount, 0);
  assert.equal(forced.sourceChangedCellCount, 0);
  const datasheetRevision = planDatasheetRevisionLanguagePackageUpdates(
    forcedPackage, forcedDatasheet, "Spanish"
  );
  assert.deepEqual(datasheetRevision.updates.map((item) => item.key),
    forced.updates.map((item) => item.key));
  assert.equal(datasheetRevision.preservedExistingCount, 0);
  assert.equal(datasheetRevision.sourceChangedCellCount, 0);
  assert.doesNotThrow(() => assertPlanPreservesSheet(forcedPackage, datasheetRevision, "Sheet1"));
  const revision = planLanguagePackageUpdates(current, datasheet, "Spanish");
  assert.ok(revision.updates.some((item) => item.key === "reviewed"));
  assert.ok(revision.sourceUpdates.some((item) => item.key === "different_source"));
  const outputDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-source-mismatch-"));
  try {
    const outputPath = path.join(outputDirectory, "filled.xlsx");
    writeUpdatedLanguagePackage(current, publishing, outputPath);
    const filled = readLanguagePackage(outputPath, "es-ES");
    assert.deepEqual(languagePackageKeySnapshot(filled, ["different_source"]).different_source,
      [JSON.stringify([normalizeSourceForComparison("Old source"), "Cambio"])]);
  } finally {
    fs.rmSync(outputDirectory, { recursive: true, force: true });
  }
  const originalSnapshot = languagePackageKeySnapshot(current, ["reviewed", "empty"]);
  const changed = readLanguagePackage(workbookBuffer([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "reviewed", "Same source", "Máquina"],
    ["goods", "G2", "empty", "Same source", "Nuevo"]
  ], "biff8"), "es-ES");
  const changedSnapshot = languagePackageKeySnapshot(changed, ["reviewed", "empty"]);
  assert.notDeepEqual(changedSnapshot.reviewed, originalSnapshot.reviewed);
});

test("product publishing preserves Sheet1 and updates only Sheet2", () => {
  const workbook = XLSX.utils.book_new();
  const heading = ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    heading, ["common", "C1", "system_copy", "System source", "Sistema"]
  ]), "Sheet1");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    heading, ["goods", "G1", "product_copy", "Product source", ""]
  ]), "Sheet2");
  const packageInfo = readLanguagePackage(XLSX.write(workbook, { type: "buffer", bookType: "biff8" }), "es-ES");
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"], ["product_copy", "Product source", "Producto"]
  ]));
  const plan = planLanguagePackageUpdates(packageInfo, datasheet, "Spanish", { fillBlankOnly: true });
  assert.doesNotThrow(() => assertPlanPreservesSheet(packageInfo, plan, "Sheet1"));
  const outputDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-preserve-sheet1-"));
  try {
    const outputPath = path.join(outputDirectory, "updated.xlsx");
    writeUpdatedLanguagePackage(packageInfo, plan, outputPath, { preserveSheets: ["Sheet1"] });
    const result = readLanguagePackage(outputPath, "es-ES");
    assert.equal(result.workbook.Sheets.Sheet1.E2.v, "Sistema");
    assert.equal(result.workbook.Sheets.Sheet2.E2.v, "Producto");
    const forbidden = planLanguagePackageUpdates(result, parseLanguageDatasheet(workbookBuffer([
      ["Field", "Source", "Spanish"], ["system_copy", "System source", "Nuevo"]
    ])), "Spanish");
    assert.throws(() => assertPlanPreservesSheet(result, forbidden, "Sheet1"), /仅允许修改 Sheet2/);
  } finally {
    fs.rmSync(outputDirectory, { recursive: true, force: true });
  }
});

test("publishing ignores BIFF8 blank placeholders but still protects Sheet1 content", () => {
  const workbook = XLSX.utils.book_new();
  const heading = ["Category", "Serial", "Single word", "en-US", "ro-RO(need translation)"];
  const sheet1 = XLSX.utils.aoa_to_sheet([
    heading, ["common", "C1", "system_copy", "System source", "Original"]
  ]);
  sheet1.F2 = { t: "z" };
  sheet1["!ref"] = "A1:F2";
  XLSX.utils.book_append_sheet(workbook, sheet1, "Sheet1");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    heading, ["goods", "G1", "product_copy", "Product source", ""]
  ]), "Sheet2");
  const source = readLanguagePackage(
    XLSX.write(workbook, { type: "buffer", bookType: "biff8" }), "ro-RO"
  );
  assert.equal(source.workbook.Sheets.Sheet1.F2.t, "z");
  const plan = planPublishingLanguagePackageUpdates(source, parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Romanian"],
    ["product_copy", "Product source", "Traducere"]
  ])), "Romanian");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-blank-sheet1-"));
  try {
    const generated = writeUpdatedLanguagePackage(source, plan,
      path.join(directory, "updated.xlsx"), { preserveSheets: ["Sheet1"] });
    const result = readLanguagePackage(generated.filePath, "ro-RO");
    assert.equal(languagePackageSheetSnapshot(source, "Sheet1"),
      languagePackageSheetSnapshot(result, "Sheet1"));
    assert.equal(result.workbook.Sheets.Sheet2.E2.v, "Traducere");
    result.workbook.Sheets.Sheet1.E2.v = "Changed";
    assert.notEqual(languagePackageSheetSnapshot(source, "Sheet1"),
      languagePackageSheetSnapshot(result, "Sheet1"));
    result.workbook.Sheets.Sheet1.E2.v = "Original";
    result.workbook.Sheets.Sheet1.E2.f = "1+1";
    assert.notEqual(languagePackageSheetSnapshot(source, "Sheet1"),
      languagePackageSheetSnapshot(result, "Sheet1"));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("protected-sheet snapshot ignores only empty Excel UsedRange edges", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Source", "Translation"], ["A long source", "Bản dịch"]
  ]), "Sheet1");
  const first = { workbook };
  const baseline = languagePackageSheetSnapshot(first, "Sheet1");
  workbook.Sheets.Sheet1["!ref"] = "A1:C3";
  assert.equal(languagePackageSheetSnapshot(first, "Sheet1"), baseline);
  workbook.Sheets.Sheet1.B2.v = "Changed";
  assert.notEqual(languagePackageSheetSnapshot(first, "Sheet1"), baseline);
});

test("Datasheet revision overwrites English only when requested and preserves Sheet1", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["common", "C1", "protected_key", "Do not touch", "保留"]
  ]), "Sheet1");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "shared_key", "Old English", "Traducción"]
  ]), "Sheet2");
  const input = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["shared_key", "New English", "Traducción"]
  ]));
  const original = readLanguagePackage(input, "es-ES");
  assert.equal(planDatasheetRevisionLanguagePackageUpdates(
    original, datasheet, "Spanish"
  ).sourceChangedCellCount, 0);
  const plan = planDatasheetRevisionLanguagePackageUpdates(
    original, datasheet, "Spanish", { overwriteEnglishSource: true }
  );
  assert.equal(plan.changedCellCount, 0);
  assert.equal(plan.sourceChangedCellCount, 1);
  assert.throws(() => planDatasheetRevisionLanguagePackageUpdates(
    original,
    parseLanguageDatasheet(workbookBuffer([
      ["Field", "Source", "Spanish"], ["shared_key", "", "Traducción"]
    ])),
    "Spanish", { overwriteEnglishSource: true }
  ), /英文原文为空/);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "language-source-choice-"));
  try {
    const output = path.join(directory, "updated.xlsx");
    writeUpdatedLanguagePackage(original, plan, output,
      { syncSource: true, preserveSheets: ["Sheet1"] });
    const verified = readLanguagePackage(output, "es-ES");
    assert.equal(verified.workbook.Sheets.Sheet1.E2.v, "保留");
    assert.equal(verified.workbook.Sheets.Sheet2.D2.v, "New English");
    assert.equal(verified.workbook.Sheets.Sheet2.E2.v, "Traducción");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("Datasheet revision uploads a translation despite wrong Datasheet English and keeps site English", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["common", "C1", "protected_key", "Protected source", "保留"]
  ]), "Sheet1");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "product_title", "Correct site English", "Old translation"]
  ]), "Sheet2");
  const original = readLanguagePackage(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), "es-ES");
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["product_title", "Wrong Datasheet English", "New translation"]
  ]));
  const plan = planDatasheetRevisionLanguagePackageUpdates(original, datasheet, "Spanish");
  assert.doesNotThrow(() => assertSafePlan(plan));
  assert.equal(plan.changedCellCount, 1);
  assert.equal(plan.sourceChangedCellCount, 0);
  assert.deepEqual(plan.sourceMismatches[0].packageEntries, [
    { location: "Sheet2!D2", source: "Correct site English" }
  ]);
  assert.equal(plan.sourceMismatches[0].datasheetSourceLocation, "Sheet1!B2");
  assert.equal(plan.sourceMismatches[0].expectedSource, "Wrong Datasheet English");

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "language-mismatched-source-"));
  try {
    const output = path.join(directory, "updated.xlsx");
    writeUpdatedLanguagePackage(original, plan, output, { preserveSheets: ["Sheet1"] });
    const verified = readLanguagePackage(output, "es-ES");
    assert.equal(verified.workbook.Sheets.Sheet2.D2.v, "Correct site English");
    assert.equal(verified.workbook.Sheets.Sheet2.E2.v, "New translation");
    const readbackPlan = planDatasheetRevisionLanguagePackageUpdates(verified, datasheet, "Spanish");
    assert.equal(readbackPlan.changedCellCount, 0);
    assert.equal(readbackPlan.sourceMismatches.length, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("Datasheet revision reports source differences even when the translation cell is blank", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "blank_translation", "Correct site source", "Existing translation"]
  ]), "Sheet2");
  const original = readLanguagePackage(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), "es-ES");
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["blank_translation", "Wrong Datasheet source", ""]
  ]));
  const plan = planDatasheetRevisionLanguagePackageUpdates(original, datasheet, "Spanish");
  assert.equal(plan.skippedBlankCount, 1);
  assert.equal(plan.changedCellCount, 0);
  assert.equal(plan.sourceChangedCellCount, 0);
  assert.equal(plan.sourceMismatches[0].translationBlank, true);
  assert.deepEqual(plan.sourceMismatches[0].packageEntries, [
    { location: "Sheet2!D2", source: "Correct site source" }
  ]);
});

test("English Source revision keeps both English cells when Datasheet source is wrong", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "en-US(need translation)"],
    ["common", "C1", "protected_key", "Protected", "Protected"]
  ]), "Sheet1");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Category", "Serial", "Single word", "en-US", "en-US(need translation)"],
    ["goods", "G1", "wrong_in_datasheet", "Correct site English", "Correct site English"],
    ["goods", "G2", "same_source", "Same source", ""]
  ]), "Sheet2");
  const original = readLanguagePackage(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), "en-US");
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "English (Source)"],
    ["wrong_in_datasheet", "Wrong Datasheet English", "Wrong Datasheet English"],
    ["same_source", "Same source", "Same source"]
  ]));
  const plan = planDatasheetRevisionLanguagePackageUpdates(original, datasheet, "English (Source)");
  assert.equal(plan.sourceMismatches.length, 1);
  assert.equal(plan.changedCellCount, 1);
  assert.equal(plan.preservedExistingCount, 1);
  assert.equal(plan.sourceChangedCellCount, 0);
  assert.equal(plan.updates[0].key, "same_source");

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "language-english-source-"));
  try {
    const output = path.join(directory, "updated.xlsx");
    writeUpdatedLanguagePackage(original, plan, output, { preserveSheets: ["Sheet1"] });
    const verified = readLanguagePackage(output, "en-US");
    assert.equal(verified.workbook.Sheets.Sheet2.D2.v, "Correct site English");
    assert.equal(verified.workbook.Sheets.Sheet2.E2.v, "Correct site English");
    assert.equal(verified.workbook.Sheets.Sheet2.E3.v, "Same source");
    assert.equal(planDatasheetRevisionLanguagePackageUpdates(
      verified, datasheet, "English (Source)"
    ).changedCellCount, 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("reading translations converts Excel carriage returns and line breaks to spaces", () => {
  const parsed = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["product_title", "Smart camera", "Cámara_x000d_\r\ninteligente\n"]
  ]));
  assert.equal(parsed.rows[0].translations.Spanish, "Cámara inteligente");
  const plan = planLanguagePackageUpdates(readLanguagePackage(packageBuffer(), "es-ES"), parsed, "Spanish");
  assert.equal(plan.updates[0].translation, "Cámara inteligente");
  assert.equal(
    normalizeTranslationForComparison("先頭_x000d_\n本文_x000d_\n_x000d_\n"),
    "先頭 本文"
  );
  assert.equal(normalizeTranslationForComparison("先頭\r\n本文"), "先頭 本文");
  assert.notEqual(
    normalizeTranslationForComparison("先頭_x000d_\n別の本文"),
    normalizeTranslationForComparison("先頭\r\n本文")
  );
  const heading = ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    heading, ["goods", "G1", "product_title", "Smart camera", "Cámara_x000d_\ninteligente"]
  ]), "Sheet2");
  const importedPackage = readLanguagePackage(
    XLSX.write(book, { type: "buffer", bookType: "biff8" }), "es-ES"
  );
  const imported = languagePackageImportDatasheet(importedPackage);
  assert.equal(imported.rows[0].translations["Imported translation"], "Cámara inteligente");
  const cleanupPlan = planLanguagePackageUpdates(importedPackage, parsed, "Spanish");
  assert.equal(cleanupPlan.changedCellCount, 1);
  assert.equal(cleanupPlan.updates[0].translation, "Cámara inteligente");
});

test("full-package import follows publishing rules and appends only to Sheet2", () => {
  const heading = ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"];
  const makePackage = (sheet2Rows, sheet1Translation) => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      heading, ["common", "C1", "system_copy", "System source", sheet1Translation]
    ]), "Sheet1");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([heading, ...sheet2Rows]), "Sheet2");
    return readLanguagePackage(XLSX.write(book, { type: "buffer", bookType: "biff8" }), "es-ES");
  };
  const current = makePackage([
    ["goods", "G1", "existing", "Existing source", "Correcto"],
    ["goods", "G2", "empty", "Empty source", ""]
  ], "Original");
  const incoming = makePackage([
    ["goods", "G1", "existing", "Existing source", "Incorrecto"],
    ["goods", "G2", "empty", "Empty source", "Lleno"],
    ["goods", "G3", "new_key", "New source", "Nuevo"],
    ["goods", "G4", "missing_source", "", "No append"]
  ], "Changed");
  const datasheet = languagePackageImportDatasheet(incoming);
  const plan = planPublishingLanguagePackageUpdates(current, datasheet, "Imported translation");
  assert.equal(plan.changedCellCount, 1);
  assert.deepEqual(plan.newFields.map((field) => field.key), ["new_key"]);
  assert.equal(plan.preservedExistingCount, 1);
  assert.ok(plan.inputWarnings.some((warning) => warning.type === "missing-source"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-import-safe-"));
  try {
    const output = path.join(dir, "merged.xlsx");
    writeUpdatedLanguagePackage(current, plan, output, { preserveSheets: ["Sheet1"] });
    const result = readLanguagePackage(output, "es-ES");
    assert.equal(result.workbook.Sheets.Sheet1.E2.v, "Original");
    assert.equal(result.workbook.Sheets.Sheet2.E2.v, "Correcto");
    assert.equal(result.workbook.Sheets.Sheet2.E3.v, "Lleno");
    assert.equal(result.workbook.Sheets.Sheet2.C4.v, "new_key");
    assert.equal(result.workbook.Sheets.Sheet2.C5, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const newOnly = { ...datasheet, rows: datasheet.rows.filter((row) => row.key === "new_key") };
  assert.equal(planPublishingLanguagePackageUpdates(current, newOnly, "Imported translation")
    .appendSheetName, "Sheet2");
});

test("publishing a later product preserves translations filled by an earlier batch", () => {
  const initial = readLanguagePackage(workbookBuffer([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "shared", "Shared source", ""],
    ["goods", "G2", "four_k_only", "4K source", ""]
  ], "biff8"), "es-ES");
  const first = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["shared", "Shared source", "Reviewed 3K text"]
  ]));
  const later = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["shared", "Shared source", "Machine 4K text"],
    ["four_k_only", "4K source", "New 4K text"]
  ]));
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-fill-only-"));
  try {
    const firstPlan = planLanguagePackageUpdates(initial, first, "Spanish", { fillBlankOnly: true });
    const firstFile = path.join(temporaryDirectory, "first.xlsx");
    writeUpdatedLanguagePackage(initial, firstPlan, firstFile);
    const current = readLanguagePackage(firstFile, "es-ES");
    const laterPlan = planLanguagePackageUpdates(current, later, "Spanish", { fillBlankOnly: true });
    assert.deepEqual(laterPlan.updates.map((item) => item.key), ["four_k_only"]);
    assert.deepEqual(laterPlan.preservedExisting.map((item) => item.key), ["shared"]);
    const secondFile = path.join(temporaryDirectory, "second.xlsx");
    writeUpdatedLanguagePackage(current, laterPlan, secondFile);
    const finalPackage = readLanguagePackage(secondFile, "es-ES");
    const snapshot = languagePackageKeySnapshot(finalPackage, ["shared", "four_k_only"]);
    assert.match(snapshot.shared[0], /Reviewed 3K text/);
    assert.match(snapshot.four_k_only[0], /New 4K text/);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("ignores formatted blank rows when choosing the append position", () => {
  const workbook = XLSX.read(packageBuffer(), { type: "buffer" });
  workbook.Sheets.Sheet1["!ref"] = "A1:F8";
  const languagePackage = readLanguagePackage(
    XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }),
    "es-ES"
  );
  assert.equal(languagePackage.sections[0].lastDataRow, 4);
});

test("Global rebase fingerprint ignores only the propagated source cell", () => {
  const packageWith = (source, translation) => readLanguagePackage(workbookBuffer([
    ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"],
    ["goods", "G1", "product_title", source, translation]
  ]), "es-ES");
  const probe = { existingKeys: ["product_title"], newKeys: [] };
  const before = workbookContentFingerprintForGlobalRebase(
    packageWith("Old source", "Anterior"),
    probe
  );
  const propagated = workbookContentFingerprintForGlobalRebase(
    packageWith("New source", "Anterior"),
    probe
  );
  const externallyChanged = workbookContentFingerprintForGlobalRebase(
    packageWith("New source", "Cambio externo"),
    probe
  );
  assert.equal(before, propagated);
  assert.notEqual(before, externallyChanged);
});

test("appends each new field only once when a package has multiple language sheets", () => {
  const workbook = XLSX.utils.book_new();
  const header = ["Category", "Serial", "Single word", "en-US", "es-ES(need translation)"];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    header,
    ["goods", "G1", "existing", "Existing", "Anterior"]
  ]), "Primary");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    header,
    ["common", "C1", "shared", "Shared", "Compartido"]
  ]), "Secondary");
  const languagePackage = readLanguagePackage(
    XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }),
    "es-ES"
  );
  const datasheet = parseLanguageDatasheet(workbookBuffer([
    ["Field", "Source", "Spanish"],
    ["existing", "Existing", "Actualizado"],
    ["new_field", "New source", "Nuevo"]
  ]));
  const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "language-package-multi-"));
  try {
    const outputPath = path.join(temporaryDirectory, "es-ES.xlsx");
    const result = writeUpdatedLanguagePackage(languagePackage, plan, outputPath);
    assert.equal(result.appendedFieldCount, 1);
    const verified = readLanguagePackage(outputPath, "es-ES");
    const occurrences = verified.sections.flatMap((section) => {
      const sheet = verified.workbook.Sheets[section.sheetName];
      const found = [];
      for (let row = section.firstDataRow; row <= section.lastDataRow; row += 1) {
        const address = XLSX.utils.encode_cell({ r: row, c: section.keyColumn });
        if (sheet[address]?.v === "new_field") found.push(section.sheetName);
      }
      return found;
    });
    assert.deepEqual(occurrences, ["Primary"]);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("uses native Excel to update and append fields without rebuilding the xls", {
  skip: process.platform !== "win32",
  timeout: 30000
}, () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "language-package-native-"));
  try {
    const inputPath = path.join(temporaryDirectory, "before.xls");
    const outputPath = path.join(temporaryDirectory, "after.xls");
    fs.writeFileSync(inputPath, packageBuffer());
    const datasheet = parseLanguageDatasheet(workbookBuffer([
      ["Field", "Source", "Spanish"],
      ["product_title", "Smart camera", "Nuevo"],
      ["new_field", "New source", "Nueva traduccion"]
    ]));
    const languagePackage = readLanguagePackage(inputPath, "es-ES");
    const plan = planLanguagePackageUpdates(languagePackage, datasheet, "Spanish");
    const result = writeUpdatedLanguagePackageNative(
      inputPath,
      languagePackage,
      datasheet,
      plan,
      outputPath
    );
    assert.equal(result.verifiedCellCount, 2);
    const verified = readLanguagePackage(outputPath, "es-ES");
    assert.equal(verified.workbook.Sheets.Sheet1.E2.v, "Nuevo");
    assert.equal(verified.workbook.Sheets.Sheet1.C6.v, "new_field");
    assert.equal(verified.workbook.Sheets.Sheet1.E6.v, "Nueva traduccion");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("native Global update can synchronize source and translation columns", {
  skip: process.platform !== "win32",
  timeout: 30000
}, () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "language-package-global-"));
  try {
    const inputPath = path.join(temporaryDirectory, "before.xls");
    const outputPath = path.join(temporaryDirectory, "after.xls");
    fs.writeFileSync(inputPath, workbookBuffer([
      ["Category", "Serial", "Single word", "en-US", "need translation"],
      ["goods", "G1", "product_title", "Old source", "Old translation"]
    ], "biff8"));
    const parsed = parseLanguageDatasheet(workbookBuffer([
      ["Field", "Source", "English"],
      ["product_title", "Revised English", "Revised English"]
    ]));
    const languagePackage = readLanguagePackage(inputPath, "en-US");
    const plan = planLanguagePackageUpdates(languagePackage, parsed, "English");
    const result = writeUpdatedLanguagePackageNative(
      inputPath,
      languagePackage,
      parsed,
      plan,
      outputPath,
      { syncSource: true }
    );
    const sheet = readLanguagePackage(outputPath, "en-US").workbook.Sheets.Sheet1;
    assert.equal(result.verifiedCellCount, 2);
    assert.equal(sheet.D2.v, "Revised English");
    assert.equal(sheet.E2.v, "Revised English");
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
