const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const XLSX = require("xlsx");
const {
  mapTabTitleToSiteCode,
  cellA1,
  extractCategoryLinks,
  extractCategoryProducts,
  crawlSiteCategories,
  planCategoryLiveUpdates,
  createCategoryLiveSync
} = require("./category-live-sync");

const SAMPLE_SITES = [
  { siteCode: "hq", name: "Global", url: "https://www.ezviz.com/inter", enabled: true },
  { siteCode: "de", name: "Deutschland", url: "https://www.ezviz.com/de", enabled: true },
  { siteCode: "th", name: "Thailand", url: "https://www.ezviz.com/th", enabled: true },
  { siteCode: "arg", name: "Argentina", url: "https://www.ezviz.com/arg", enabled: true },
  { siteCode: "jp", name: "Japan", url: "https://www.ezviz.com/jp", enabled: true },
  { siteCode: "eu", name: "Europe", url: "https://www.ezviz.com/eu", enabled: true }
];

test("mapTabTitleToSiteCode handles whitespace-padded tabs and skips non-country sheets", () => {
  assert.equal(mapTabTitleToSiteCode(" TH", SAMPLE_SITES), "th");
  assert.equal(mapTabTitleToSiteCode("ARG ", SAMPLE_SITES), "arg");
  assert.equal(mapTabTitleToSiteCode("DE", SAMPLE_SITES), "de");
  assert.equal(mapTabTitleToSiteCode("Product Status", SAMPLE_SITES), "");
  assert.equal(mapTabTitleToSiteCode("Read Me", SAMPLE_SITES), "");
  assert.equal(cellA1(" TH", 4, 7), "' TH'!H4");
  assert.equal(cellA1("ARG ", 12, 7), "'ARG '!H12");
});

test("extractCategoryLinks keeps same-site category URLs and strips query/hash", () => {
  const html = `
    <a href="https://www.ezviz.com/de/category/security-wifi-cameras?utm_source=x#Outdoor">Cam</a>
    <a href="/de/category/smart-home#Sensors">Smart</a>
    <a href="https://www.ezviz.com/fr/category/security-wifi-cameras">OtherCountry</a>
    <a href="https://example.com/de/category/fake">External</a>
  `;
  const links = extractCategoryLinks(html, "https://www.ezviz.com/de");
  assert.deepEqual(links, [
    "https://www.ezviz.com/de/category/security-wifi-cameras",
    "https://www.ezviz.com/de/category/smart-home"
  ]);
});

test("extractCategoryProducts parses data-jsond variants and blocks cross-country URLs", () => {
  const json = JSON.stringify([
    { goods_name: "CP8", learn_more: "https://www.ezviz.com/de/product/cp8/100" },
    { goods_name: "CP8 Kit", learn_more: "https://www.ezviz.com/de/product/cp8-kit/101" },
    { goods_name: "Foreign", learn_more: "https://www.ezviz.com/fr/product/foreign/102" }
  ]).replace(/"/g, "&quot;");
  const html = `
    <ul>
      <li class="J_SiteProduct" data-jsond="${json}">
        <a class="J_SiteProductTitle" href="/de/product/cp8/100">CP8</a>
      </li>
    </ul>
  `;
  const products = extractCategoryProducts(html, "https://www.ezviz.com/de/category/security-wifi-cameras");
  assert.deepEqual(products.map((item) => item.name), ["CP8", "CP8 Kit"]);
});

test("planCategoryLiveUpdates protects formulas, non-empty values, variants, and matches JP K/MP", () => {
  const workbook = {
    sheets: [{
      title: "Product Status",
      sheetId: 0,
      values: [
        ["notice"],
        ["Product", "Global Launch Time", "Global Product Status", "Global Page Status", "EU", "EU", "DE"],
        ["", "", "", "", "Proofreading", "Page Status", "Page Status"],
        ["CP8", "2026/6/8", "Live", "", "", "", ""],
        ["HP8", "2026/6/15", "Live", "Live", "", "", ""],
        ["Y3000FVP Plus (5085)", "2026/6/18", "Live", "=IF(TRUE,\"Live\",\"\")", "", "", ""],
        ["Y3000FVP Plus (6068)", "2026/6/18", "Live", "", "", "", ""],
        ["TY8 2K", "2026/7/1", "Live", "", "", "", ""],
        ["OldCam", "2026/7/1", "Live", "", "", "", ""]
      ],
      formulas: [
        [],
        [],
        [],
        ["", "", "", ""],
        ["", "", "", ""],
        ["", "", "", "=IF(TRUE,\"Live\",\"\")"],
        ["", "", "", ""],
        ["", "", "", ""],
        ["", "", "", ""]
      ]
    }],
    tabs: [
      {
        title: "DE",
        sheetId: 1,
        siteCode: "de",
        values: [
          ["", "", "", "", "", "", "", "Do NOT fill"],
          ["Product", "", "", "", "DE"],
          ["", "", "", "", "Launch", "Delivery", "Translation", "Page Status（详情页上线情况）"],
          ["CP8", "", "", "", "", "", "", ""],
          ["HP8", "", "", "", "", "", "", "Live"],
          ["Y3000FVP Plus (5085)", "", "", "", "", "", "", ""],
          ["Y3000FVP Plus (6068)", "", "", "", "", "", "", ""],
          ["TY8 2K", "", "", "", "", "", "", ""],
          ["OldCam", "", "", "", "", "", "", "Removed"]
        ],
        formulas: [
          [], [], [],
          [], [], [], [], [], []
        ]
      },
      {
        title: "JP",
        sheetId: 2,
        siteCode: "jp",
        values: [
          ["", "", "", "", "", "", "", "Do NOT fill"],
          ["Product", "", "", "", "JP"],
          ["", "", "", "", "Launch", "Delivery", "Translation", "Page Status（详情页上线情况）"],
          ["TY8 2K", "", "", "", "", "", "", ""]
        ],
        formulas: [[], [], [], []]
      },
      {
        title: "EU",
        sheetId: 3,
        siteCode: "eu",
        values: [
          ["", "", "", "", "", "", "", "Do NOT fill"],
          ["Product", "", "", "", "EU"],
          ["", "", "", "", "Launch", "Delivery", "Translation", "Page Status（详情页上线情况）"],
          ["#REF!", "", "", "", "", "", "", ""]
        ],
        formulas: [[], [], [], []]
      }
    ]
  };

  const siteResults = [
    {
      site: SAMPLE_SITES[0],
      status: "ok",
      categoryUrls: ["https://www.ezviz.com/inter/category/security-wifi-cameras"],
      products: [
        { name: "CP8", url: "https://www.ezviz.com/inter/product/cp8/1", categoryUrl: "c1" },
        { name: "HP8", url: "https://www.ezviz.com/inter/product/hp8/2", categoryUrl: "c1" },
        { name: "Y3000FVP Plus (5085)", url: "https://www.ezviz.com/inter/product/y3/3", categoryUrl: "c1" }
      ]
    },
    {
      site: SAMPLE_SITES[1],
      status: "ok",
      categoryUrls: ["https://www.ezviz.com/de/category/security-wifi-cameras"],
      products: [
        { name: "CP8", url: "https://www.ezviz.com/de/product/cp8/1", categoryUrl: "c2" },
        { name: "HP8", url: "https://www.ezviz.com/de/product/hp8/2", categoryUrl: "c2" },
        { name: "Y3000FVP Plus (5085)", url: "https://www.ezviz.com/de/product/y3/3", categoryUrl: "c2" },
        { name: "OldCam", url: "https://www.ezviz.com/de/product/old/4", categoryUrl: "c2" }
      ]
    },
    {
      site: SAMPLE_SITES[4],
      status: "ok",
      categoryUrls: ["https://www.ezviz.com/jp/category/security-wifi-cameras"],
      products: [
        { name: "TY8 3MP", url: "https://www.ezviz.com/jp/product/ty8/5", categoryUrl: "c3" }
      ]
    },
    {
      site: SAMPLE_SITES[5],
      status: "ok",
      categoryUrls: ["https://www.ezviz.com/eu/category/security-wifi-cameras"],
      products: [
        { name: "CP8", url: "https://www.ezviz.com/eu/product/cp8/1", categoryUrl: "c4" }
      ]
    }
  ];

  const plan = planCategoryLiveUpdates({ workbook, siteResults });
  assert.deepEqual(plan.updates.map((u) => u.cell), [
    "'Product Status'!D4",
    "'DE'!H4",
    "'DE'!H6",
    "'JP'!H4"
  ]);
  assert.equal(plan.stats.alreadyLiveCount, 2);
  assert.equal(plan.stats.skippedFormulaCount, 1);
  assert.equal(plan.stats.skippedExistingCount, 1);
  assert.equal(plan.stats.missingInTabCount, 1);
  // Y3000FVP Plus (6068) must NOT match Y3000FVP Plus (5085)
  const y6068 = plan.matrixRows.find((r) => r.productName === "Y3000FVP Plus (6068)");
  assert.equal(y6068.cells.hq, "未发现");
  assert.equal(y6068.cells.de, "未发现");
});

test("createCategoryLiveSync writes empty cells, verifies read-back, and generates Excel report", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cat-live-sync-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const updates = [];
  let sheetReads = 0;
  const ga4Feature = {
    status: () => ({ sheetsConnected: true }),
    readSpreadsheetSheetList: async () => ({
      spreadsheetTitle: "Plan",
      sheets: [
        { sheetId: 0, title: "Product Status", hidden: false },
        { sheetId: 1, title: " TH", hidden: false }
      ]
    }),
    readSpreadsheetValues: async (_id, ranges, opts) => {
      if (opts.valueRenderOption === "FORMULA") sheetReads += 1;
      if (ranges.length === 1 && ranges[0] === "' TH'!H4") {
        return { valueRanges: [{ values: [["Live"]] }] };
      }
      if (opts.valueRenderOption === "FORMULA") {
        return {
          valueRanges: [
            { values: [[], [], [], ["", "", "", ""]] },
            { values: [[], [], [], [""]] }
          ]
        };
      }
      return {
        valueRanges: [
          {
            values: [
              ["notice"],
              ["Product", "Global Launch Time", "Global Product Status", "Global Page Status"],
              [],
              ["CP8", "2026/6/8", "Live", "Live"]
            ]
          },
          {
            values: [
              ["", "", "", "", "", "", "", "Do NOT fill"],
              ["Product", "", "", "", "Thailand"],
              ["", "", "", "", "Launch", "Delivery", "Translation", "Page Status（详情页上线情况）"],
              ["CP8", "", "", "", "", "", "", ""]
            ]
          }
        ]
      };
    },
    batchUpdateSpreadsheetValues: async (_id, data, opts) => {
      updates.push({ data, opts });
      return { totalUpdatedCells: data.length };
    }
  };

  const fetchImpl = async (url) => {
    if (url.endsWith("/th")) {
      return {
        ok: true,
        status: 200,
        url,
        text: async () => `<a href="https://www.ezviz.com/th/category/security-wifi-cameras">Cam</a>`
      };
    }
    if (url.includes("/th/category/security-wifi-cameras")) {
      return {
        ok: true,
        status: 200,
        url,
        text: async () => `<li class="J_SiteProduct" data-jsond='[{"goods_name":"CP8","learn_more":"https://www.ezviz.com/th/product/cp8/1"}]'></li>`
      };
    }
    return {
      ok: true,
      status: 200,
      url,
      text: async () => `<a href="https://www.ezviz.com/inter/category/security-wifi-cameras">Cam</a>`
    };
  };

  const sync = createCategoryLiveSync({
    spreadsheetId: "sheet-id",
    readCampaignConfig: () => ({ sites: SAMPLE_SITES.filter((s) => ["hq", "th"].includes(s.siteCode)) }),
    getCampaignSites: (cfg) => cfg.sites,
    ga4Feature,
    fetchImpl,
    outputDir: path.join(root, "outputs"),
    statePath: path.join(root, "state.json"),
    now: () => Date.parse("2026-12-19T12:00:00.000Z")
  });

  const { result, reportPath, state } = await sync.runSync({ source: "manual" });
  assert.equal(result.writeMode, "written");
  assert.equal(result.stats.writtenVerifiedCount, 1);
  assert.equal(sheetReads, 2);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].data, [{ range: "' TH'!H4", values: [["Live"]] }]);
  assert.equal(updates[0].opts.valueInputOption, "RAW");
  assert.equal(fs.existsSync(reportPath), true);
  assert.equal(state.lastStatus, "completed");

  const wb = XLSX.readFile(reportPath);
  assert.deepEqual(wb.SheetNames, ["巡查摘要", "Live变更清单", "站点抓取状态", "产品上架矩阵"]);
});

test("createCategoryLiveSync falls back to preview-only when Google Sheets OAuth is not connected", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cat-live-preview-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["notice"],
    ["Product", "Global Launch Time", "Global Product Status", "Global Page Status"],
    [],
    ["CP8", "2026/6/8", "Live", ""]
  ]), "Product Status");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["", "", "", "", "", "", "", "Do NOT fill"],
    ["Product", "", "", "", "DE"],
    ["", "", "", "", "Launch", "Delivery", "Translation", "Page Status（详情页上线情况）"],
    ["CP8", "", "", "", "", "", "", ""]
  ]), "DE");
  const xlsxBytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" });

  const fetchImpl = async (url) => {
    if (url.includes("docs.google.com")) {
      return { ok: true, status: 200, url, arrayBuffer: async () => xlsxBytes };
    }
    if (url.endsWith("/de") || url.endsWith("/inter")) {
      const slug = url.endsWith("/de") ? "de" : "inter";
      return { ok: true, status: 200, url, text: async () => `<a href="https://www.ezviz.com/${slug}/category/security-wifi-cameras">Cam</a>` };
    }
    const slug = url.includes("/de/") ? "de" : "inter";
    return {
      ok: true,
      status: 200,
      url,
      text: async () => `<li class="J_SiteProduct" data-jsond='[{"goods_name":"CP8","learn_more":"https://www.ezviz.com/${slug}/product/cp8/1"}]'></li>`
    };
  };

  const sync = createCategoryLiveSync({
    spreadsheetId: "sheet-id",
    readCampaignConfig: () => ({ sites: SAMPLE_SITES.filter((s) => ["hq", "de"].includes(s.siteCode)) }),
    getCampaignSites: (cfg) => cfg.sites,
    ga4Feature: { status: () => ({ sheetsConnected: false }) },
    fetchImpl,
    outputDir: path.join(root, "outputs"),
    statePath: path.join(root, "state.json")
  });

  const { result } = await sync.runSync({ source: "manual" });
  assert.equal(result.writeMode, "preview-only");
  assert.equal(result.stats.pendingWriteCount, 2);
  assert.equal(result.stats.writtenVerifiedCount, 0);
  assert.match(result.writeNote, /OAuth/);
});

test("crawlSiteCategories marks cross-country redirect as failed", async () => {
  const result = await crawlSiteCategories(
    { siteCode: "de", name: "Deutschland", url: "https://www.ezviz.com/de" },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        url: "https://www.ezviz.com/eu",
        text: async () => ""
      })
    }
  );
  assert.equal(result.status, "failed");
  assert.match(result.error, /跨国家跳转/);
});

test("detectCountryTabLayout picks EU column H instead of row 2 Global Page Status column C", () => {
  const { detectCountryTabLayout } = require("./category-live-sync");
  const layout = detectCountryTabLayout([
    ["", "", "", "", "Need to Fill", "Need to Fill", "Need to Fill", "Do NOT fill"],
    ["Product", "Global Launch Time", "Page Status", "Global", "EU", "", "", ""],
    ["", "", "", "Status", "Launch Time", "Delivery time", "Translation", "Page Status（详情页上线情况）"],
    ["HB30 Dual", "", "", "", "", "", "", ""]
  ]);
  assert.equal(layout.pageStatusCol, 7);
  assert.equal(layout.pageStatusColumnLetter, "H");
});

test("crawlSiteCategories marks independent ezviz.com.au domain as unsupported", async () => {
  const result = await crawlSiteCategories(
    { siteCode: "au", name: "Australia", url: "https://www.ezviz.com/au" },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        url: "https://ezviz.com.au/",
        text: async () => ""
      })
    }
  );
  assert.equal(result.status, "unsupported");
  assert.match(result.error, /ezviz\.com\.au/);
});

test("createCategoryLiveSync configures and writes via Apps Script webhook without OAuth", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cat-live-webhook-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const webhookUrl = "https://script.google.com/macros/s/AKfycbTestDeployId/exec";
  const secret = "test-secret-123";
  const webhookCalls = [];

  const fetchImpl = async (url, options = {}) => {
    if (url === webhookUrl) {
      const body = JSON.parse(options.body);
      webhookCalls.push(body);
      assert.equal(body.secret, secret);
      if (body.action === "ping") {
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, spreadsheetId: "sheet-id", title: "Plan" }) };
      }
      if (body.action === "readStatus") {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            ok: true,
            spreadsheetTitle: "Plan",
            statusSheet: {
              title: "Product Status",
              sheetId: 0,
              values: [
                ["notice"],
                ["Product", "Global Launch Time", "Global Product Status", "Global Page Status"],
                [],
                ["CP8", "2026/6/8", "Live", "Live"]
              ],
              formulas: [[], [], [], ["", "", "", ""]]
            },
            tabs: [{
              title: "DE",
              sheetId: 1,
              hidden: false,
              values: [
                ["", "", "", "", "", "", "", "Do NOT fill"],
                ["Product", "", "", "", "DE"],
                ["", "", "", "", "Launch", "Delivery", "Translation", "Page Status（详情页上线情况）"],
                ["CP8", "", "", "", "", "", "", ""]
              ],
              formulas: [[], [], [], [""]]
            }]
          })
        };
      }
      if (body.action === "writeLive") {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            ok: true,
            results: body.updates.map((u) => ({ ok: true, cell: u.cell, actual: "Live" }))
          })
        };
      }
    }
    if (url.endsWith("/de") || url.endsWith("/inter")) {
      const slug = url.endsWith("/de") ? "de" : "inter";
      return { ok: true, status: 200, url, text: async () => `<a href="https://www.ezviz.com/${slug}/category/security-wifi-cameras">Cam</a>` };
    }
    const slug = url.includes("/de/") ? "de" : "inter";
    return {
      ok: true,
      status: 200,
      url,
      text: async () => `<li class="J_SiteProduct" data-jsond='[{"goods_name":"CP8","learn_more":"https://www.ezviz.com/${slug}/product/cp8/1"}]'></li>`
    };
  };

  const sync = createCategoryLiveSync({
    spreadsheetId: "sheet-id",
    readCampaignConfig: () => ({ sites: SAMPLE_SITES.filter((s) => ["hq", "de"].includes(s.siteCode)) }),
    getCampaignSites: (cfg) => cfg.sites,
    ga4Feature: { status: () => ({ sheetsConnected: false }) },
    fetchImpl,
    outputDir: path.join(root, "outputs"),
    statePath: path.join(root, "state.json"),
    webhookConfigPath: path.join(root, "webhook.json")
  });

  await assert.rejects(() => sync.configureWebhook({ webhookUrl: "https://evil.example/exec", webhookSecret: secret }), /script\.google\.com/);
  const cfg = await sync.configureWebhook({ webhookUrl, webhookSecret: secret });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.state.writeChannel, "apps-script-webhook");
  assert.equal(JSON.stringify(cfg.state).includes(secret), false);

  const { result } = await sync.runSync({ source: "manual" });
  assert.equal(result.writeMode, "written");
  assert.equal(result.stats.writtenVerifiedCount, 1);
  assert.deepEqual(webhookCalls.map((c) => c.action), ["ping", "readStatus", "writeLive"]);
  assert.equal(webhookCalls[2].updates[0].sheetTitle, "DE");
  assert.equal(webhookCalls[2].updates[0].colIndex, 7);
});
