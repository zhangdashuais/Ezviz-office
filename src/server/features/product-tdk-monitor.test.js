const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cheerio = require("cheerio");
const XLSX = require("xlsx");
const { productLink, normalizeWatchlist, discoverProducts, selectProducts, analyzeProductTdk } = require("./product-tdk-monitor");
const { createSiteHealthSeoMonitor } = require("./site-health-seo-monitor");
const { collectAlerts } = require("../../../monitor/data.js");

const de = { name: "德国", siteCode: "de", url: "https://www.ezviz.com/de" };
const link = i => `${de.url}/product/c6n+g1/${i}`;

test("regional product links are normalized and scoped to the configured site", () => {
  const withTracking = link(77) + "?from=home#view";
  const urls = [withTracking, link(77), "/de/product/new/77", "https://example.org/de/product/a/1",
    "/de/product/a/2/buy", "/fr/product/b/3", "/de/product/a%2Fb/3", "http://www.ezviz.com/de/product/a/1"];
  const $ = cheerio.load(urls.map(url => `<a href="${url}"></a>`).join(""));
  assert.deepEqual(discoverProducts($, de), [productLink(link(77), de)]);
  assert.equal(productLink(withTracking, de).name, "c6n g1");
  assert.deepEqual(normalizeWatchlist(urls.slice(0, 2), [de]), [link(77)]);
  assert.throws(() => normalizeWatchlist([link(1), urls[3]], [de]), /第 2 行/);
  assert.throws(() => normalizeWatchlist(Array(51).fill(link(1)), [de]), /最多/);
});

test("AU and CN storefront URLs stay restricted to their respective regions", () => {
  const au = { siteCode: "au", url: "https://www.ezviz.com/au" };
  const cn = { siteCode: "cn", url: "https://www.ezviz.com/cn" };
  assert.equal(productLink("/products/hb90-dual-2k-4g", au).url, "https://ezviz.com.au/products/hb90-dual-2k-4g");
  assert.equal(productLink("https://www.ys7.com/item/429207.html", cn).productId, "429207");
  assert.equal(productLink("https://www.ys7.com/item/429207.html", au), null);
  assert.equal(productLink("https://ezviz.com.au/products/hb90", de), null);
  assert.equal(productLink("https://www.ys7.com/cart/index.html", cn), null);
});

test("rotating samples exclude watched products and report empty sites", () => {
  const sites = [de, { siteCode: "fr", url: "https://www.ezviz.com/fr" }];
  const snapshots = [{ products: Array.from({ length: 8 }, (_, i) => productLink(link(i), de)) }, { error: "请求超时" }];
  const sample = selectProducts(snapshots, sites, [link(1)], 1);
  assert.deepEqual(sample.products.map(p => p.productId), ["1", "6", "7", "0", "2", "3"]);
  assert.equal(sample.products[0].watched, true);
  assert.equal(sample.coverage[1].note, "请求超时");
  assert.equal(sample.coverage[1].sampled, 0);
});

test("duplicate metadata is scoped to a site and fetch failures are not missing-field errors", () => {
  const item = (i, code, seo = {}) => ({
    product: { ...productLink(link(i), de), siteCode: code }, status: 200,
    seo: { title: "Same", description: "Text", keywords: "A", ...seo }
  });
  const result = analyzeProductTdk([
    item(1, "de"), item(2, "de", { title: "same" }), item(3, "fr", { keywords: "" }),
    { ...item(4, "fr"), status: 404 }, item(5, "us", { robots: "noindex" })
  ]);
  assert.equal(result.rows[0].problems.length, 2);
  assert.equal(result.issues.filter(i => i.siteCode === "de").length, 1);
  assert.equal(result.issues.find(i => i.siteCode === "de").grouped, true);
  assert.deepEqual(result.rows[2].problems, ["缺少 Keywords"]);
  assert.equal(result.rows[2].severity, "low");
  assert.deepEqual(result.rows[3].problems, ["HTTP 404"]);
  assert.equal(result.rows[4].severity, "high");
});

test("scheduled and manual checks persist priority URLs, flag changes, guard redirects and export TDK", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tdk-monitor-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let title = "First";
  const requests = [];
  const options = {
    statePath: path.join(root, "state.json"), outputDir: root,
    readCampaignConfig: () => ({}), getCampaignSites: () => [de],
    tlsChecker: async hostname => ({ hostname, ok: true, daysRemaining: 80 }),
    fetchImpl: async (url, options) => {
      requests.push(url);
      if (url === de.url) return new Response(`<a href="${link(99)}">link</a><title>home</title><meta name="description" content="home">`);
      assert.equal(options.redirect, "manual");
      if (url === link(99)) return Response.redirect("https://other.example.com/de/product/a/99");
      return new Response(`<title>${title}</title><meta name="Description" content="ok"><meta name="KEYWORDS" content="  some   words ">`);
    }
  };
  const first = createSiteHealthSeoMonitor(options);
  first.setProductWatchlist([link(1)]);
  await first.runCheck();
  title = "=Changed";
  const second = createSiteHealthSeoMonitor(options);
  const { result, reportPath } = await second.runCheck({ source: "schedule" });
  assert.deepEqual(requests, [de.url, link(1), link(99), de.url, link(1), link(99)]);
  assert.equal(result.stats.productCount, 2);
  assert.equal(result.stats.productIssueCount, 1);
  assert.equal(result.products[0].keywords, "some words");
  assert.deepEqual(result.products[0].changed, ["Title"]);
  assert.equal(result.products[1].problems[0], "产品页跳转异常");
  const alerts = collectAlerts({ health: second.getState(), archived: new Set() });
  assert.equal(alerts.find(a => a.page === "products").url, link(99));
  const workbook = XLSX.readFile(reportPath);
  assert.equal(workbook.Sheets["产品页TDK"].E2.v, "'=Changed");
  assert.ok(workbook.Sheets["产品覆盖范围"]);
});
