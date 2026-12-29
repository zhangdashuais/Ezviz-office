const SAMPLE_SIZE = 5;
const MAX_WATCHED = 50;
const fields = { title: "Title", description: "Description", keywords: "Keywords" };

// AU and CN homepages link to dedicated storefronts. Keep those exceptions
// restricted to their respective configured region and product path.
function productLink(raw, site) {
  try {
    const base = new URL(site.url);
    const au = site.siteCode === "au" && base.origin === "https://www.ezviz.com";
    const cn = site.siteCode === "cn" && base.origin === "https://www.ezviz.com";
    const url = new URL(raw, au ? "https://ezviz.com.au/" : base.href.replace(/\/?$/, "/"));
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const item = (productId, name) => ({
      siteCode: site.siteCode, siteName: site.name || site.siteCode, productId, name,
      url: url.origin + url.pathname.replace(/\/$/, "")
    });
    if (au && url.origin === "https://ezviz.com.au") {
      const slug = url.pathname.match(/^\/products\/([a-z0-9-]{1,200})\/?$/i)?.[1];
      return slug ? item(slug, slug.replace(/-/g, " ")) : null;
    }
    if (cn && url.origin === "https://www.ys7.com") {
      const id = url.pathname.match(/^\/item\/(\d{1,20})\.html$/)?.[1];
      return id ? item(id, "商品 " + id) : null;
    }
    if (url.origin !== base.origin) return null;
    const prefix = base.pathname.replace(/\/$/, "") + "/product/";
    if (!url.pathname.startsWith(prefix)) return null;
    const match = /^([^/]{1,320})\/(\d{1,20})\/?$/.exec(url.pathname.slice(prefix.length));
    if (!match) return null;
    const name = decodeURIComponent(match[1].replace(/\+/g, " "));
    if (/[/\\\x00-\x1f]/.test(name)) return null;
    return item(match[2], name);
  } catch {
    return null;
  }
}

function discoverProducts($, site) {
  const products = new Map();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (!/products?\/|\/item\//.test(href)) return;
    const item = productLink(href, site);
    if (item && !products.has(item.productId)) products.set(item.productId, item);
  });
  return [...products.values()];
}

function normalizeWatchlist(urls, sites) {
  if (!Array.isArray(urls) || urls.length > MAX_WATCHED) throw new Error(`最多可关注 ${MAX_WATCHED} 个产品页。`);
  const entries = new Map();
  for (const [i, raw] of urls.entries()) {
    const item = typeof raw === "string" && /^https:\/\//i.test(raw.trim()) &&
      sites.map(site => productLink(raw.trim(), site)).find(Boolean);
    if (!item) throw new Error(`第 ${i + 1} 行需要填写已启用站点的完整产品详情页链接。`);
    entries.set(item.siteCode + ":" + item.productId, item.url);
  }
  return [...entries.values()];
}

function selectProducts(snapshots, sites, watchlist, round) {
  const products = [];
  const coverage = [];
  for (const [index, site] of sites.entries()) {
    const fixed = watchlist.map(raw => productLink(raw, site)).filter(Boolean);
    const ids = new Set(fixed.map(p => p.productId));
    const found = snapshots[index].products || [];
    const pool = found.filter(p => !ids.has(p.productId));
    const sampleCount = Math.min(SAMPLE_SIZE, pool.length);
    products.push(...fixed.map(item => ({ ...item, watched: true })));
    for (let i = 0; i < sampleCount; i++) {
      products.push({ ...pool[(round * SAMPLE_SIZE + i) % pool.length], watched: false });
    }
    coverage.push({
      siteCode: site.siteCode, siteName: site.name || site.siteCode, discovered: found.length,
      watched: fixed.length, sampled: sampleCount,
      note: found.length ? "" : snapshots[index].error || (snapshots[index].status !== 200
        ? `首页 HTTP ${snapshots[index].status}` : "首页未发现本站产品链接")
    });
  }
  return { products, coverage };
}

function analyzeProductTdk(snapshots, previous = []) {
  const key = p => p.siteCode + ":" + p.productId;
  const prior = new Map(previous.map(p => [key(p), p]));
  const duplicates = new Map();
  const rows = snapshots.map(snap => {
    const { product, seo, status, error } = snap;
    const row = { ...product, status, title: "", description: "", keywords: "", problems: [], changed: [] };
    if (error || status !== 200 || !seo) {
      row.problems.push(error || `HTTP ${status}`);
      row.severity = "high";
      return row;
    }
    const old = prior.get(key(row));
    if (product.siteCode === "cn" && seo.title) {
      row.name = seo.title.split("【")[0].trim().slice(0, 100) || row.name;
    }
    if (/\b(noindex|none)\b/i.test(`${seo.robots} ${snap.xRobotsTag}`)) row.problems.push("禁止索引");
    for (const [field, label] of Object.entries(fields)) {
      row[field] = (seo[field] || "").slice(0, 4000);
      if (!row[field]) row.problems.push(`缺少 ${label}`);
      if (old?.readable && old[field] !== row[field]) row.changed.push(label);
      if (field === "keywords" || !row[field]) continue;
      const unique = JSON.stringify([row.siteCode, field, row[field].toLowerCase()]);
      if (!duplicates.has(unique)) duplicates.set(unique, { label, entries: [] });
      duplicates.get(unique).entries.push(row);
    }
    row.readable = true;
    if (!row.title || row.problems.includes("禁止索引")) row.severity = "high";
    return row;
  });
  for (const { label, entries } of duplicates.values()) {
    if (entries.length > 1) for (const row of entries) row.problems.push(`同站 ${label} 重复（${entries.length} 页）`);
  }
  const issues = [];
  const duplicateGroups = new Map();
  for (const row of rows) {
    if (!row.problems.length) continue;
    row.severity ||= row.problems.length === 1 && row.problems[0] === "缺少 Keywords" ? "low" : "medium";
    if (row.problems.every(problem => problem.startsWith("同站 "))) {
      const group = duplicateGroups.get(row.siteCode) || [];
      group.push(row);
      duplicateGroups.set(row.siteCode, group);
      continue;
    }
    issues.push({
      id: `product-tdk::${key(row)}::${row.problems.join("|")}`,
      category: "product-tdk", severity: row.severity, siteCode: row.siteCode, siteName: row.siteName,
      label: `${row.name} · 产品页 TDK`, reason: row.problems.join("、"), url: row.url
    });
  }
  for (const [siteCode, entries] of duplicateGroups) {
    const first = entries[0];
    const labels = new Set(entries.flatMap(row => row.problems.map(p => p.split(" ")[1])));
    issues.push({
      id: `product-tdk::${siteCode}::duplicates::${[...labels].sort().join("-")}`,
      category: "product-tdk", severity: "medium", siteCode, siteName: first.siteName,
      label: `${entries.length} 个产品页存在重复的 ${[...labels].join(" / ")}`,
      reason: `涉及 ${entries.slice(0, 5).map(row => row.name).join("、")}${entries.length > 5 ? " 等产品" : ""}。可在产品详情页 TDK 中按站点筛选查看。`,
      url: first.url, grouped: true
    });
  }
  return { rows, issues };
}

module.exports = { SAMPLE_SIZE, MAX_WATCHED, productLink, discoverProducts, normalizeWatchlist, selectProducts, analyzeProductTdk };
