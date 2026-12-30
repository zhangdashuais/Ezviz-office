const assert = require("node:assert/strict");
const test = require("node:test");
const {
  normalizeDownloadTitle,
  recordTypeLabel,
  pickDownloadRecord,
  matchSupportProduct,
  slugifyPathname,
  inferProductTitleFromFileName,
  maskAccount,
  downloadRecordFingerprint,
  validateUploadFiles,
  createEcadminDownloadCenter
} = require("./ecadmin-download-center");

test("pickDownloadRecord prefers exact Product Datasheet via live typeTitle and blocks ambiguous duplicates", () => {
  const rows = [
    { downloadId: "101", title: "DL20FVS Plus", typeTitle: "Other" },
    { downloadId: "102", title: "DL20FVS Plus", typeTitle: "Product Datasheet" },
    { downloadId: "103", title: "DL20FVS Plus Pro", typeTitle: "Product Datasheet" }
  ];
  assert.equal(recordTypeLabel(rows[1]), "Product Datasheet");
  const picked = pickDownloadRecord(rows, "dl20fvs  plus");
  assert.equal(picked.record?.downloadId, "102");
  assert.equal(picked.ambiguous, false);

  const dup = pickDownloadRecord([
    { downloadId: "201", title: "Y2000FVS", typeTitle: "Product Datasheet" },
    { downloadId: "202", title: "Y2000FVS", typeTitle: "Product Datasheet" }
  ], "Y2000FVS");
  assert.equal(dup.record, null);
  assert.equal(dup.ambiguous, true);
  assert.match(dup.reason, /2 条同名/);
});

test("UMP helper utilities infer titles, generate slugs, mask accounts, and match support products safely", () => {
  assert.equal(slugifyPathname("HG1 250 Pro"), "hg1-250-pro");
  assert.equal(slugifyPathname("CB90f&HB90f Triple 4G"), "cb90fandhb90f-triple-4g");
  assert.equal(inferProductTitleFromFileName("H8c_Pro_2K_Datasheet_v2.pdf"), "H8c Pro 2K");
  assert.equal(inferProductTitleFromFileName("HG1 250 Pro1440x900.pdf"), "HG1 250 Pro1440x900");
  assert.equal(inferProductTitleFromFileName("CP8_Pro_Cover.png"), "CP8 Pro");
  assert.equal(maskAccount("zhangtianle7@hikvision.com"), "zh***@hikvision.com");
  assert.equal(maskAccount("zhangtianle7"), "zh***7");
  assert.equal(normalizeDownloadTitle("H8c  Pro"), "h8cpro");

  const products = [
    { productId: "p1", productIdentity: 357470, productTitle: "HG1 250 Pro" },
    { productId: "p2", productIdentity: 10001, productTitle: "CP8 Pro" },
    { productId: "p3", productIdentity: 10002, productTitle: "CP8 Pro" }
  ];
  assert.equal(matchSupportProduct(products, "hg1 250 pro").product?.productId, "p1");
  assert.equal(matchSupportProduct(products, "357470").product?.productId, "p1");
  assert.equal(matchSupportProduct(products, "CP8 Pro").ambiguous, true);
  assert.equal(matchSupportProduct(products, "CP8 Pro").product, null);
});

test("UMP Datasheet replacement skips cleanly without launching a browser when no file is provided", async () => {
  let contextCalls = 0;
  const center = createEcadminDownloadCenter({
    getContext: async () => { contextCalls += 1; throw new Error("should not launch browser"); },
    ensureLoggedIn: async () => {},
    profileDir: "unused"
  });

  const logs = [];
  const preview = await center.previewDatasheetReplacement({ productName: "DL20FVS Plus" }, logs);
  assert.equal(preview.skipped, true);
  assert.equal(preview.readyCount, 0);
  assert.equal(preview.skippedCount, 1);
  assert.equal(contextCalls, 0);

  const submit = await center.submitDatasheetReplacement({ productName: "DL20FVS Plus" }, logs);
  assert.equal(submit.skipped, true);
  assert.equal(submit.completedCount, 0);
  assert.equal(contextCalls, 0);
});

test("validateUploadFiles enforces extensions, 500KB cover limit, create requirements, and fingerprint stability", () => {
  assert.doesNotThrow(() => validateUploadFiles({
    datasheetFile: { originalname: "DL20FVS Plus.pdf", size: 1024 },
    coverFile: { originalname: "icon.png", size: 200 * 1024 },
    requireDatasheet: true,
    requireCover: true
  }));
  assert.throws(
    () => validateUploadFiles({ datasheetFile: null, coverFile: { originalname: "a.png", size: 100 }, requireDatasheet: true }),
    /请上传资料文件/
  );
  assert.throws(
    () => validateUploadFiles({ datasheetFile: { originalname: "a.pdf", size: 100 }, coverFile: null, requireCover: true }),
    /必须上传图标文件/
  );
  assert.throws(
    () => validateUploadFiles({ datasheetFile: { originalname: "bad.docx" } }),
    /仅支持/
  );
  assert.throws(
    () => validateUploadFiles({ coverFile: { originalname: "big.png", size: 600 * 1024 } }),
    /500 KB/
  );

  const fp1 = downloadRecordFingerprint({ downloadId: "1", title: "A", direct: "u1", cover: "c1" });
  const fp2 = downloadRecordFingerprint({ downloadId: "1", title: "A", direct: "u2", cover: "c1" });
  assert.notEqual(fp1, fp2);
});
