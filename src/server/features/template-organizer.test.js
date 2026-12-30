const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const XLSX = require("xlsx");
const { createTemplateOrganizer } = require("./template-organizer");
const { parseProductListWorkbook } = require("./tdk-generator");

const skillPath = path.resolve(__dirname, "../../../.agents/skills/ezviz-template-organizer/SKILL.md");
const field = (key, value, ...sourceIds) => ({ key, value, sourceIds });

function organizer(template, rows) {
  return createTemplateOrganizer({
    skillPath,
    run: async ({ prompt }) => {
      assert.match(prompt, /ezviz-template-organizer/);
      return JSON.stringify({ status: "SUCCESS", structured_output: { template, rows, issues: [] } });
    }
  });
}

test("keeps conflicts and unverified purchase links out of the WTB workbook", async () => {
  const organize = organizer("wtb", [
    { fields: [field("product", "CP8", 2), field("channel", "Retail", 2), field("purchaseUrl", "https://store.example/1?tag=demo", 2)] },
    { fields: [field("product", "H9c", 3), field("channel", "Retail", 3)] },
    { fields: [field("product", "H9c", 3), field("channel", "Retail", 3), field("purchaseUrl", "https://store.example/1", 2)] },
    { fields: [field("product", "HB8", 4), field("channel", "Retail", 4), field("purchaseUrl", "https://store.example/3", 4)] },
    { fields: [field("product", "HB8", 5), field("channel", "Retail", 5), field("purchaseUrl", "https://store.example/4", 5)] }
  ]);
  const buffer = Buffer.from([
    "Product,Channel,Purchasing Link", "CP8,Retail,https://store.example/1?tag=demo",
    "H9c,Retail,", "HB8,Retail,https://store.example/3", "HB8,Retail,https://store.example/4"
  ].join("\n"));
  const result = await organize({ buffer, filename: "input.csv" });
  assert.deepEqual(result.rows, [["CP8", "", "Retail", "https://store.example/1?tag=demo"]]);
  assert.equal(result.issues.length, 3);
  const workbook = XLSX.read(result.workbookBase64, { type: "base64" });
  assert.deepEqual(workbook.SheetNames, ["WTB配置"]);
  assert.deepEqual(XLSX.utils.sheet_to_json(workbook.Sheets.WTB配置, { header: 1 }), [
    ["Product", "Product Page URL", "Channel", "Purchasing Link"], ...result.rows
  ]);
});

test("uses an explicit EZVIZ URL for a TDK path and preserves the import headers", async () => {
  const pageUrl = "https://www.ezviz.com/uk/product/demo?source=email";
  const organize = organizer("tdk", [{ fields: [
    field("urlPath", pageUrl, 1), field("title", "Outdoor Camera", 2), field("keyword", "camera, outdoor", 3),
    field("description", "See the garden at night.", 4, 5)
  ] }]);
  const buffer = Buffer.from([`URL: ${pageUrl}`, "Title: Outdoor Camera", "Keyword: camera, outdoor", "Description: See the garden", "at night."].join("\n"));
  const result = await organize({ buffer, filename: "input.txt", template: "tdk" });
  assert.deepEqual(result.rows, [["/uk/product/demo", "Outdoor Camera", "camera, outdoor", "See the garden at night."]]);
  assert.deepEqual(result.columns, ["Url Path", "Title", "Keyword", "Discription"]);
  assert.deepEqual(result.issues, []);
});

test("exports product names in the format accepted by the TDK product importer", async () => {
  const organize = organizer("tdk-products", [{ fields: [field("product", "CP8", 2)] }]);
  const { workbookBase64 } = await organize({ buffer: Buffer.from("产品清单\nCP8"), filename: "input.md" });
  assert.deepEqual(parseProductListWorkbook(Buffer.from(workbookBase64, "base64")).productNames, ["CP8"]);
});

test("does not export a workbook when a different template is detected", async () => {
  const organize = organizer("tdk-products", [{ fields: [field("product", "CP8", 1)] }]);
  const result = await organize({ buffer: Buffer.from("CP8"), filename: "input.txt", template: "wtb" });
  assert.equal(result.type, "unknown");
  assert.equal(result.workbookBase64, undefined);
  assert.equal(result.issues.length, 1);
});
