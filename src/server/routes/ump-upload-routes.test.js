const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const express = require("express");
const multer = require("multer");
const { load } = require("cheerio");
const { registerUmpUploadRoutes } = require("./ump-upload-routes");

function startTestServer(umpDownloadCenter) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ump-routes-"));
  const upload = multer({ dest: tempDir });
  const app = express();
  app.use(express.json());
  registerUmpUploadRoutes(app, { upload, umpDownloadCenter, logLine: (logs, msg) => logs.push(msg) });
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(() => {
          try {
            fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 50 });
          } catch (_) {
            // Windows temp handle cleanup fallback
          }
          done();
        }))
      });
    });
  });
}

test("UMP upload routes expose masked credential status and separate defaultCoverFile from per-row covers", async () => {
  const prevUser = process.env.ECADMIN_USER;
  const prevPass = process.env.ECADMIN_PASSWORD;
  process.env.ECADMIN_USER = "zhangtianle7";
  process.env.ECADMIN_PASSWORD = "super-secret-value";

  let previewCall = null;
  let submitCall = null;
  const srv = await startTestServer({
    async previewBatchItems(items, options) {
      previewCall = { items, options };
      return { mode: "ump-upload-preview", itemCount: items.length, readyCount: 1, skippedCount: 0, failedCount: 0, results: [{ itemKey: "row-1", status: "ready", action: "create" }] };
    },
    async submitBatchItems(items, options) {
      submitCall = { items, options };
      return { mode: "ump-upload-submit", itemCount: items.length, completedCount: 1, skippedCount: 0, failedCount: 0, results: [{ itemKey: "row-1", status: "completed", action: "create" }] };
    },
    async searchRecords({ query }) {
      return { query, total: 1, records: [{ downloadId: "ID1", title: "HG1 250 Pro", typeTitle: "Product Datasheet" }] };
    },
    async getCatalog() {
      return { downloadTypes: [], level2ByType: {}, productCount: 0, products: [] };
    }
  });

  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/ump-upload/status`);
    const statusData = await statusRes.json();
    assert.equal(statusRes.status, 200);
    assert.equal(statusData.ok, true);
    assert.equal(statusData.result.configured, true);
    assert.equal(statusData.result.accountHint, "zh***7");
    assert.doesNotMatch(JSON.stringify(statusData), /super-secret-value/);

    const previewForm = new FormData();
    previewForm.append("itemsJson", JSON.stringify([
      { itemKey: "row-1", mode: "auto", productName: "HG1 250 Pro", datasheetField: "datasheet_0", coverField: "cover_0" }
    ]));
    previewForm.append("datasheet_0", new Blob(["%PDF-1.4"], { type: "application/pdf" }), "HG1_250_Pro.pdf");
    previewForm.append("defaultCover", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "default.png");

    const previewRes = await fetch(`${srv.baseUrl}/api/ump-upload/preview`, { method: "POST", body: previewForm });
    const previewJson = await previewRes.json();
    assert.equal(previewRes.status, 200);
    assert.equal(previewJson.ok, true);
    assert.equal(previewCall.items[0].datasheetFile.originalname, "HG1_250_Pro.pdf");
    assert.equal(previewCall.items[0].coverFile, null);
    assert.equal(previewCall.options.defaultCoverFile.originalname, "default.png");

    const badSubmit = new FormData();
    badSubmit.append("itemsJson", JSON.stringify([{ itemKey: "row-1", productName: "HG1 250 Pro" }]));
    const badRes = await fetch(`${srv.baseUrl}/api/ump-upload/submit`, { method: "POST", body: badSubmit });
    assert.equal(badRes.status, 400);

    const submitForm = new FormData();
    submitForm.append("itemsJson", JSON.stringify([
      { itemKey: "row-1", mode: "create", productName: "HG1 250 Pro", datasheetField: "datasheet_0", coverField: "cover_0" }
    ]));
    submitForm.append("expectedPlansJson", JSON.stringify({ "row-1": { action: "create", pathname: "hg1-250-pro" } }));
    submitForm.append("skipReadbackVerification", "1");
    submitForm.append("datasheet_0", new Blob(["%PDF-1.4"], { type: "application/pdf" }), "HG1_250_Pro.pdf");
    submitForm.append("cover_0", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "icon.png");

    const submitRes = await fetch(`${srv.baseUrl}/api/ump-upload/submit`, { method: "POST", body: submitForm });
    const submitJson = await submitRes.json();
    assert.equal(submitRes.status, 200);
    assert.equal(submitJson.result.completedCount, 1);
    assert.equal(submitCall.options.skipReadbackVerification, "1");
    assert.equal(submitCall.options.expectedPlans["row-1"].action, "create");
  } finally {
    if (prevUser === undefined) delete process.env.ECADMIN_USER;
    else process.env.ECADMIN_USER = prevUser;
    if (prevPass === undefined) delete process.env.ECADMIN_PASSWORD;
    else process.env.ECADMIN_PASSWORD = prevPass;
    await srv.close();
  }
});

test("Product Docs sidebar and workbench HTML expose dedicated UMP Upload single and batch panels", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../../../办公软件/111/inline-packager.html"), "utf8");
  const homeJs = fs.readFileSync(path.resolve(__dirname, "../../../办公软件/111/src/workspace-home.js"), "utf8");
  const $ = load(html);
  const productDocItems = $(".nav-group").filter((_, g) => $(g).find(".nav-label").text().trim() === "产品资料")
    .find(".nav-item").map((_, el) => $(el).attr("data-target")).get();
  assert.deepEqual(productDocItems, ["tab-pdf-upload", "tab-spec-upload", "tab-ump-upload"]);
  assert.equal($("#tab-ump-upload #umpSinglePanel").length, 1);
  assert.equal($("#tab-ump-upload #umpBatchPanel[hidden]").length, 1);
  assert.equal($("#tab-ump-upload #umpCredentialBadge").length, 1);
  assert.match(homeJs, /"tab-ump-upload"/);
});
