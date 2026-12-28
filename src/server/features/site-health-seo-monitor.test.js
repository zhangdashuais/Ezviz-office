const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  extractSeoMetadata,
  analyzeSiteHealthAndSeo,
  writeSiteHealthSeoExcelReport
} = require("./site-health-seo-monitor");

test("extractSeoMetadata parses title, description, robots, canonical and hreflang", () => {
  const html = `<!doctype html><html lang="de"><head>
    <title>EZVIZ Deutschland</title>
    <meta name="description" content="Smart Home Kameras">
    <meta name="robots" content="index, follow">
    <link rel="canonical" href="/de">
    <link rel="alternate" hreflang="de" href="https://www.ezviz.com/de">
  </head><body></body></html>`;
  const seo = extractSeoMetadata(html, "https://www.ezviz.com/de");
  assert.equal(seo.title, "EZVIZ Deutschland");
  assert.equal(seo.description, "Smart Home Kameras");
  assert.equal(seo.canonical, "https://www.ezviz.com/de");
  assert.equal(seo.hreflangs.length, 1);
});

test("analyzeSiteHealthAndSeo flags HTTP errors, cross-region redirects, SSL expiry, and TDK/SEO issues", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "site-health-seo-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = analyzeSiteHealthAndSeo({
    checkedAt: "2026-12-21T08:00:00Z",
    sslResults: [
      { hostname: "www.ezviz.com", ok: true, daysRemaining: 10, validTo: "2026-12-31T00:00:00Z", issuer: "DigiCert" }
    ],
    siteSnapshots: [
      {
        siteCode: "de", siteName: "Deutschland", url: "https://www.ezviz.com/de", finalUrl: "https://www.ezviz.com/de", status: 200,
        seo: { title: "Shared Title", description: "", robots: "noindex", canonical: "https://www.ezviz.com/fr", hreflangs: [{ lang: "fr", href: "https://www.ezviz.com/fr" }] }
      },
      {
        siteCode: "fr", siteName: "France", url: "https://www.ezviz.com/fr", finalUrl: "https://www.ezviz.com/es", status: 200,
        seo: { title: "Shared Title", description: "FR Desc", robots: "", canonical: "", hreflangs: [] }
      },
      {
        siteCode: "it", siteName: "Italia", url: "https://www.ezviz.com/it", finalUrl: "https://www.ezviz.com/it", status: 500, seo: null
      }
    ]
  });

  const ids = result.issues.map((i) => i.id);
  assert.ok(ids.includes("ssl::www.ezviz.com::expiring-high"));
  assert.ok(ids.includes("avail::it::http"));
  assert.ok(ids.includes("redirect::fr"));
  assert.ok(ids.includes("seo::de::noindex"));
  assert.ok(ids.includes("seo::de::missing-desc"));
  assert.ok(ids.includes("seo::de::canonical"));
  assert.ok(ids.includes("seo::de::hreflang-self"));
  assert.ok(ids.some((id) => id.startsWith("seo::dup-title::")));

  const reportPath = writeSiteHealthSeoExcelReport(result, { outputDir: root });
  assert.ok(fs.existsSync(reportPath));
});
