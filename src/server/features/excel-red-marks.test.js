const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { resolvePython } = require("./python-runtime");
const {
  isRedHex,
  extractRedMarksFromWorkbook,
  filterDatasheetRedRows,
  applyRedSpecRowsToCurrentHtml
} = require("./excel-red-marks");
const { parseSpecificationWorkbook } = require("./product-revision-sync");
const { parseLanguageDatasheet } = require("./language-package-workbook");

function buildTestWorkbooks(dir) {
  const dsPath = path.join(dir, "datasheet.xlsx");
  const specPath = path.join(dir, "spec.xlsx");
  const py = resolvePython();
  const script = `
import openpyxl
from openpyxl.styles import Font, PatternFill

# Datasheet with:
# R1 header (red header should be ignored)
# R2 field key red (A2 font red) -> applies to all languages
# R3 French cell red only (D3 fill light red) -> applies to French, NOT German
# R4 German cell red only (C4 font dark red) -> applies to German, NOT French
# R5 yellow/orange non-red noise (should be ignored)
# R6 source text red (B6 font red) -> applies to all languages
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Datasheet"
ws.append(["Key", "en-US", "7_Deutsch (German-德语)", "11_Français (France-法语)"])
ws["A1"].font = Font(color="FF0000")
ws.append(["DL05_1", "Unlock", "Entsperren", "Déverrouiller"])
ws["A2"].font = Font(color="FFFF0000")
ws.append(["DL05_2", "Lock", "Verriegeln", "Verrouiller"])
ws["D3"].fill = PatternFill(fill_type="solid", fgColor="FFFFC7CE")
ws.append(["DL05_3", "Color", "Metallisch grau", "Gris métallisé"])
ws["C4"].font = Font(color="FFC00000")
ws.append(["DL05_4", "Noise", "Lärm", "Bruit"])
ws["A5"].fill = PatternFill(fill_type="solid", fgColor="FFFFFF00")
ws["C5"].fill = PatternFill(fill_type="solid", fgColor="FFED7D31")
ws.append(["DL05_5", "Weatherproof", "IP65", "IP65"])
ws["B6"].font = Font(color="FFDC143C")
wb.save(${JSON.stringify(dsPath)})

# Spec workbook with English (A:B) and German (C:D)
swb = openpyxl.Workbook()
sws = swb.active
sws.title = "Spec"
sws.append(["1_English (English-英文)", "", "7_Deutsch (German-德语)", ""])
sws.append(["Specifications", "", "Spezifikationen", ""])
sws.merge_cells("A2:B2")
sws.merge_cells("C2:D2")
sws.append(["Color", "Metallic Grey", "Farbe", "Metallisch grau"])
sws["D3"].font = Font(color="FFFF0000")
sws.append(["Weatherproof", "IP65 (Front Panel)", "Wetterfest", "IP65 (Frontplatte)"])
sws["A4"].fill = PatternFill(fill_type="solid", fgColor="FFFFCCCC")
sws.append(["Panel Size", "360 x 67 x 27 mm", "Paneelgröße", "360 x 67 x 27 mm"])
swb.save(${JSON.stringify(specPath)})
`;
  const res = childProcess.spawnSync(py, ["-c", script], { encoding: "utf8" });
  if (res.status !== 0) throw new Error(res.stderr || res.stdout || "python failed");
  return { dsPath, specPath };
}

test("isRedHex accurately classifies red colors and rejects non-red accents", () => {
  ["FF0000", "#C00000", "FFFFC7CE", "F4CCCC", "DC143C"].forEach((hex) => assert.equal(isRedHex(hex), true, hex));
  ["000000", "FFFFFF", "FFFF00", "ED7D31", "00B050", "4472C4", "A6A6A6", "FCE4D6", "00FF0000"].forEach((hex) => {
    assert.equal(isRedHex(hex), false, hex);
  });
});

test("filterDatasheetRedRows keeps only red-marked fields or target-language cells", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-red-test-"));
  try {
    const { dsPath } = buildTestWorkbooks(dir);
    const parsed = parseLanguageDatasheet(dsPath);
    const redMarks = extractRedMarksFromWorkbook(dsPath);
    assert.equal(redMarks.engine, "openpyxl");

    const de = filterDatasheetRedRows(parsed, redMarks, "7_Deutsch (German-德语)");
    assert.deepEqual(de.filteredDatasheet.rows.map((r) => r.key), ["DL05_1", "DL05_3", "DL05_5"]);
    assert.equal(de.skippedUnmarkedCount, 2);
    assert.deepEqual(de.matchedRows[0].reasons, ["field-key"]);
    assert.deepEqual(de.matchedRows[1].reasons, ["translation"]);
    assert.deepEqual(de.matchedRows[2].reasons, ["source-text"]);

    const fr = filterDatasheetRedRows(parsed, redMarks, "11_Français (France-法语)");
    assert.deepEqual(fr.filteredDatasheet.rows.map((r) => r.key), ["DL05_1", "DL05_2", "DL05_5"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("applyRedSpecRowsToCurrentHtml patches only red-marked rows and preserves layout and images", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-red-spec-"));
  try {
    const { specPath } = buildTestWorkbooks(dir);
    const parsed = parseSpecificationWorkbook(specPath);
    const redMarks = extractRedMarksFromWorkbook(specPath);
    const deLang = parsed.languages.find((l) => /deutsch/i.test(l.header));
    assert.equal(deLang.startColumn, 2);

    const currentHtml = [
      '<div class="p960">',
      '  <div class="pro-img"><img class="pro-img__src" src="//mfs.ezvizlife.com/demo.jpg" alt="DL05"></div>',
      '  <div class="pro-title">Spezifikationen</div>',
      '  <table class="pro_infobox"><tbody>',
      '    <tr class="firstRow"><th class="title" colspan="2">Spezifikationen</th></tr>',
      '    <tr class="lines"><th width="200">Farbe</th><td class="tdline3">Schwarz</td></tr>',
      '    <tr class="lines"><th width="200">Wetterfest</th><td class="tdline3">IPX5 (Frontplatte)</td></tr>',
      '    <tr class="lines"><th width="200">Paneelgröße</th><td class="tdline3">KEEP OLD VALUE</td></tr>',
      '  </tbody></table>',
      '</div>'
    ].join("\n");

    const res = applyRedSpecRowsToCurrentHtml(currentHtml, parsed, deLang, redMarks);
    assert.equal(res.changed, true);
    assert.equal(res.updatedCount, 2);
    assert.match(res.html, /Metallisch grau/);
    assert.match(res.html, /IP65 \(Frontplatte\)/);
    assert.match(res.html, /KEEP OLD VALUE/);
    assert.match(res.html, /\/\/mfs\.ezvizlife\.com\/demo\.jpg/);
    assert.deepEqual(res.matchedRows.map((m) => m.excelRow), [3, 4]);
    assert.equal(res.skippedUnmarkedCount, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
