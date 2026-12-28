const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const XLSX = require("xlsx");
const {
  DEFAULT_MODEL,
  normalizeUrlInput,
  extractProductContextFromHtml,
  parseAgyModelsOutput,
  parseAgyTdkOutput,
  validateTdkItem,
  writeTdkExcelReport,
  createTdkGenerator,
} = require("./tdk-generator");

test("normalizeUrlInput deduplicates valid URLs and rejects invalid or private hosts", () => {
  const res = normalizeUrlInput([
    "https://www.ezviz.com/us/product/cp8/123#overview",
    "https://www.ezviz.com/us/product/cp8/123",
    "https://www.ezviz.com/de/product/hb8-lite/456",
    "http://127.0.0.1:3218/api/health",
    "http://192.168.1.10/admin",
    "file:///etc/passwd",
    "not-a-url",
  ].join("\n"));

  assert.equal(res.valid.length, 2);
  assert.equal(res.valid[0].url, "https://www.ezviz.com/us/product/cp8/123");
  assert.equal(res.valid[0].urlPath, "/us/product/cp8/123");
  assert.equal(res.valid[1].urlPath, "/de/product/hb8-lite/456");
  assert.equal(res.rejected.length, 4);
});

test("extractProductContextFromHtml strips scripts/styles and infers language", () => {
  const html = `
    <html lang="de-DE">
      <head>
        <title>EZVIZ HB8 Lite</title>
        <meta name="description" content="Akku-Überwachungskamera">
        <meta name="keywords" content="ezviz, camera">
        <style>.hidden{display:none}</style>
      </head>
      <body>
        <script>alert('x')</script>
        <main>
          <h1 class="site-product-title">HB8 Lite 2K+</h1>
          <p class="site-product-desc">Kabellose 360°-Schutzlösung</p>
          <h2>Lange Akkulaufzeit</h2>
        </main>
      </body>
    </html>`;
  const ctx = extractProductContextFromHtml(html, "https://www.ezviz.com/de/product/hb8-lite/1");
  assert.equal(ctx.effectiveLang, "de");
  assert.equal(ctx.productName, "HB8 Lite 2K+");
  assert.equal(ctx.tagline, "Kabellose 360°-Schutzlösung");
  assert.equal(ctx.currentTitle, "EZVIZ HB8 Lite");
  assert.ok(!ctx.bodyText.includes("alert"));
  assert.ok(!ctx.bodyText.includes(".hidden"));
});

test("parseAgyModelsOutput and parseAgyTdkOutput parse Gemini CLI output safely", () => {
  const models = parseAgyModelsOutput([
    "Fetching available models...",
    "gemini-4-neon-low\tGemini Neon (Low)",
    "gemini-4-neon-high\tGemini Neon (High)",
    "claude-opus-5-5-low\tClaude Opus 5.5 (Low)",
  ].join("\n"));
  assert.deepEqual(models.map((m) => m.id), ["gemini-4-neon-low", "gemini-4-neon-high"]);

  const parsed = parseAgyTdkOutput(JSON.stringify({
    status: "SUCCESS",
    duration_seconds: 12.34,
    conversation_id: "c1",
    structured_output: {
      title: "EZVIZ CP8 Pro 3K Wi-Fi Camera",
      keywords: "EZVIZ CP8 Pro, 3K camera, Wi-Fi camera",
      description: "Smart indoor pan-tilt camera with 3K clarity.",
      notes: "",
    },
  }));
  assert.equal(parsed.title, "EZVIZ CP8 Pro 3K Wi-Fi Camera");
  assert.equal(parsed.durationSeconds, 12.3);
  assert.throws(() => parseAgyTdkOutput(JSON.stringify({ status: "ERROR" })), /异常状态/);
});

test("writeTdkExcelReport creates mall-compatible headers and neutralizes formulas", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tdk-xlsx-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const reportPath = writeTdkExcelReport({
    id: "tdk-1",
    startedAt: "2026-12-25T08:00:00Z",
    finishedAt: "2026-12-25T08:00:10Z",
    config: { model: "gemini-4-neon-low", language: "en", brandTerm: "EZVIZ", titleMaxLen: 60, descriptionMaxLen: 155, keywordCount: 8 },
    items: [
      {
        url: "https://www.ezviz.com/us/product/cp8/1",
        urlPath: "/us/product/cp8/1",
        effectiveLang: "en",
        title: "=SUM(1,2)",
        keywords: "EZVIZ, CP8",
        description: "Clear indoor protection.",
        titleLen: 9,
        descriptionLen: 24,
        warnings: [],
        reviewStatus: "pending",
      },
      {
        url: "https://www.ezviz.com/us/product/fail/2",
        urlPath: "/us/product/fail/2",
        error: "timeout",
        warnings: [],
      },
    ],
  }, { outputDir: root });

  const wb = XLSX.readFile(reportPath);
  assert.deepEqual(wb.SheetNames, ["TDK审核", "TDK配置", "生成摘要"]);
  const reviewRows = XLSX.utils.sheet_to_json(wb.Sheets["TDK审核"], { header: 1 });
  assert.deepEqual(reviewRows[0].slice(0, 4), ["Url Path", "Title", "Keyword", "Discription"]);
  assert.equal(reviewRows[1][1], "'=SUM(1,2)");
  const importRows = XLSX.utils.sheet_to_json(wb.Sheets["TDK配置"], { header: 1 });
  assert.equal(importRows.length, 1);
});

test("createTdkGenerator runs batch job, allows inline edits, and rebuilds Excel report", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tdk-job-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const generator = createTdkGenerator({
    statePath: path.join(root, "state.json"),
    outputDir: path.join(root, "outputs"),
    findAgyBinary: () => "C:/mock/agy.exe",
    listModels: async () => [{ id: "gemini-4-neon-low", label: "Gemini Neon (Low)" }],
    fetchPage: async (url) => {
      if (url.endsWith("/2")) throw new Error("抓取页面失败（HTTP 403）");
      return `<html lang="en"><body><h1>CP8 Pro</h1><p>3K smart camera</p></body></html>`;
    },
    runAgy: async ({ prompt }) => {
      assert.match(prompt, /CP8 Pro/);
      assert.match(prompt, /use web search to research current SEO title and meta description techniques/);
      assert.match(prompt, /using only facts supported by the supplied product page/);
      assert.match(prompt, /organic click-through rate \(CTR\)/);
      return {
        title: "CP8 Pro Camera",
        keywords: "EZVIZ CP8 Pro, 3K camera",
        description: "Protect your home with CP8 Pro 3K video.",
        notes: "",
        durationSeconds: 3.5,
      };
    },
  });

  const started = generator.startJob({
    urls: "https://www.ezviz.com/us/product/cp8-pro/1\nhttps://www.ezviz.com/us/product/cp8-pro/2",
    brandTerm: "EZVIZ",
  });
  assert.equal(started.running, true);
  await generator.waitForIdle();

  const state = await generator.getState();
  assert.equal(state.config.model, DEFAULT_MODEL);
  assert.equal(state.latestJob.config.model, DEFAULT_MODEL);
  assert.equal(state.latestJob.status, "completed");
  assert.match(state.latestJob.items[1].error, /HTTP 403/);
  assert.equal(state.latestJob.items[1].title, "");
  assert.equal(state.latestJob.items[0].warnings.length, 1);
  assert.match(state.latestJob.items[0].warnings[0], /EZVIZ/);
  assert.ok(fs.existsSync(state.lastReportPath));

  const updated = generator.updateItem(0, { title: "EZVIZ CP8 Pro | 3K Security Camera", reviewStatus: "approved" });
  assert.equal(updated.item.status, "ok");
  assert.equal(updated.item.reviewStatus, "approved");
  assert.equal(validateTdkItem(updated.item, state.config).warnings.length, 0);

  const wb = XLSX.readFile(updated.reportPath);
  const reviewRows = XLSX.utils.sheet_to_json(wb.Sheets["TDK审核"], { header: 1 });
  assert.equal(reviewRows[1][1], "EZVIZ CP8 Pro | 3K Security Camera");
  assert.equal(reviewRows[1][4], "已通过");
  const importRows = XLSX.utils.sheet_to_json(wb.Sheets["TDK配置"], { header: 1 });
  assert.equal(importRows.length, 2);
  assert.equal(importRows[1][1], updated.item.title);
  assert.equal(require("./tdk-management").parseTdkWorkbook(updated.reportPath).rows[0].title, updated.item.title);
});

test("legacy settings preserve the CLI model and cannot bypass a missing CLI", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tdk-legacy-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const statePath = path.join(root, "state.json");
  const config = { provider: "api", model: "old-model", agyModel: "gemini-4-neon-high", language: "en" };
  fs.writeFileSync(statePath, JSON.stringify({ config }));
  const options = { statePath, findAgyBinary: () => null };
  const generator = createTdkGenerator(options);
  const state = await generator.getState();
  assert.equal(state.agyAvailable, false);
  assert.equal(state.config.model, config.agyModel);
  assert.equal(state.config.language, "en");
  assert.equal("provider" in state.config, false);
  assert.equal("agyModel" in state.config, false);
  assert.throws(
    () => generator.startJob({ provider: "api", urls: "https://www.ezviz.com/us/product/cp8/1" }),
    { statusCode: 400, message: /Antigravity CLI/ },
  );
  generator.updateConfig({ model: "gemini-4-neon-medium" });
  const reloaded = await createTdkGenerator(options).getState();
  assert.equal(reloaded.config.model, "gemini-4-neon-medium");
  assert.equal(reloaded.config.language, "en");
});
