const fs = require("node:fs");
const path = require("node:path");
const tls = require("node:tls");
const cheerio = require("cheerio");
const XLSX = require("xlsx");
const {
  SAMPLE_SIZE, MAX_WATCHED, productLink, discoverProducts, normalizeWatchlist, selectProducts, analyzeProductTdk
} = require("./product-tdk-monitor");

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FAILED_RETRY_MS = 2 * 60 * 60 * 1000;
const SSL_HIGH_DAYS = 14;
const SSL_WARN_DAYS = 30;
const ALLOWED_EZVIZ_HOSTS = ["ezviz.com", "ezvizlife.com", "ezviz.com.au"];

function siteSlugFromUrl(rawUrl) {
  try {
    return new URL(String(rawUrl || "")).pathname.split("/").filter(Boolean)[0]?.toLowerCase() || "";
  } catch {
    return "";
  }
}

function isAllowedEzvizHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return ALLOWED_EZVIZ_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function checkSslCertificate(hostname, options = {}) {
  const port = Number(options.port) || 443;
  const timeoutMs = Number(options.timeoutMs) || 10000;
  const nowMs = options.nowMs || Date.now();

  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = tls.connect(
      { host: hostname, servername: hostname, port, rejectUnauthorized: false },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (!cert || !cert.valid_to) {
            done({ hostname, ok: false, error: "未获取到 SSL 证书", daysRemaining: null });
            socket.destroy();
            return;
          }
          const validToMs = Date.parse(cert.valid_to);
          const daysRemaining = Number.isFinite(validToMs)
            ? Math.floor((validToMs - nowMs) / ONE_DAY_MS)
            : null;
          done({
            hostname,
            ok: daysRemaining !== null && daysRemaining > 0,
            validFrom: cert.valid_from ? new Date(Date.parse(cert.valid_from)).toISOString() : null,
            validTo: Number.isFinite(validToMs) ? new Date(validToMs).toISOString() : cert.valid_to,
            daysRemaining,
            issuer: cert.issuer?.O || cert.issuer?.CN || "",
            subject: cert.subject?.CN || hostname,
            authorized: Boolean(socket.authorized),
            authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
            error: null
          });
        } catch (err) {
          done({ hostname, ok: false, error: err?.message || "解析证书失败", daysRemaining: null });
        } finally {
          socket.destroy();
        }
      }
    );
    socket.setTimeout(timeoutMs, () => {
      done({ hostname, ok: false, error: "SSL 检测超时", daysRemaining: null });
      socket.destroy();
    });
    socket.on("error", (err) => {
      done({ hostname, ok: false, error: err?.message || "SSL 连接失败", daysRemaining: null });
      socket.destroy();
    });
  });
}

function extractSeoMetadata(html, pageUrl = "", $ = cheerio.load(String(html || ""))) {
  const title = $("title").first().text().replace(/\s+/g, " ").trim();
  const meta = name => ($(`meta[name="${name}" i]`).attr("content") || "").replace(/\s+/g, " ").trim();
  const description = meta("description");
  const keywords = meta("keywords");
  const robots = meta("robots");
  const canonicalRaw = ($('link[rel="canonical"]').attr("href") || "").trim();
  let canonical = "";
  if (canonicalRaw) {
    try { canonical = new URL(canonicalRaw, pageUrl || undefined).href; } catch { canonical = canonicalRaw; }
  }
  const htmlLang = ($("html").attr("lang") || "").trim();
  const hreflangs = [];
  $('link[rel="alternate"][hreflang]').each((_, el) => {
    const lang = String($(el).attr("hreflang") || "").trim().toLowerCase();
    const hrefRaw = String($(el).attr("href") || "").trim();
    if (!lang || !hrefRaw) return;
    let href = hrefRaw;
    try { href = new URL(hrefRaw, pageUrl || undefined).href; } catch {}
    hreflangs.push({ lang, href });
  });
  return { title, description, keywords, robots, canonical, htmlLang, hreflangs };
}

function analyzeSiteHealthAndSeo({ siteSnapshots = [], sslResults = [], productSnapshots = [], previousProducts = [], coverage = [], checkedAt = new Date().toISOString() }) {
  const issues = [];
  const titleMap = new Map();
  const descMap = new Map();

  for (const cert of sslResults) {
    if (cert.error || cert.daysRemaining == null) {
      issues.push({
        id: `ssl::${cert.hostname}::error`,
        category: "ssl",
        severity: "high",
        siteCode: "ssl",
        siteName: cert.hostname,
        url: `https://${cert.hostname}`,
        label: "SSL 证书检测失败",
        reason: cert.error || "无法读取证书有效期"
      });
    } else if (cert.daysRemaining <= 0) {
      issues.push({
        id: `ssl::${cert.hostname}::expired`,
        category: "ssl",
        severity: "high",
        siteCode: "ssl",
        siteName: cert.hostname,
        url: `https://${cert.hostname}`,
        label: "SSL 证书已过期",
        reason: `${cert.hostname} 证书已于 ${cert.validTo} 过期`
      });
    } else if (cert.daysRemaining <= SSL_HIGH_DAYS) {
      issues.push({
        id: `ssl::${cert.hostname}::expiring-high`,
        category: "ssl",
        severity: "high",
        siteCode: "ssl",
        siteName: cert.hostname,
        url: `https://${cert.hostname}`,
        label: "SSL 证书即将过期（≤14 天）",
        reason: `${cert.hostname} 剩余 ${cert.daysRemaining} 天（到期：${cert.validTo}）`
      });
    } else if (cert.daysRemaining <= SSL_WARN_DAYS) {
      issues.push({
        id: `ssl::${cert.hostname}::expiring-warn`,
        category: "ssl",
        severity: "medium",
        siteCode: "ssl",
        siteName: cert.hostname,
        url: `https://${cert.hostname}`,
        label: "SSL 证书临期提醒（≤30 天）",
        reason: `${cert.hostname} 剩余 ${cert.daysRemaining} 天（到期：${cert.validTo}）`
      });
    }
  }

  for (const snap of siteSnapshots) {
    const expectedSlug = siteSlugFromUrl(snap.url);
    const actualSlug = siteSlugFromUrl(snap.finalUrl || snap.url);

    if (snap.error) {
      issues.push({
        id: `avail::${snap.siteCode}::unreachable`,
        category: "availability",
        severity: "high",
        siteCode: snap.siteCode,
        siteName: snap.siteName,
        url: snap.url,
        label: "站点无法访问",
        reason: snap.error
      });
      continue;
    }

    if (snap.status >= 400) {
      issues.push({
        id: `avail::${snap.siteCode}::http`,
        category: "availability",
        severity: "high",
        siteCode: snap.siteCode,
        siteName: snap.siteName,
        url: snap.url,
        label: `HTTP ${snap.status} 错误`,
        reason: `请求 ${snap.url} 返回状态码 ${snap.status}`
      });
      continue;
    }

    const crossRegionRedirect = Boolean(
      expectedSlug && actualSlug && expectedSlug !== actualSlug
    );
    snap.crossRegionRedirect = crossRegionRedirect;
    if (crossRegionRedirect) {
      issues.push({
        id: `redirect::${snap.siteCode}`,
        category: "redirect",
        severity: "high",
        siteCode: snap.siteCode,
        siteName: snap.siteName,
        url: snap.url,
        finalUrl: snap.finalUrl,
        label: "非法跨区重定向",
        reason: `期望 /${expectedSlug}，实际跳转到 /${actualSlug}（${snap.finalUrl}）`
      });
    }

    const seo = snap.seo || {};
    const robotsCombined = [seo.robots || "", snap.xRobotsTag || ""].join(" ").toLowerCase();
    if (/\bnoindex\b/.test(robotsCombined)) {
      issues.push({
        id: `seo::${snap.siteCode}::noindex`,
        category: "seo",
        severity: "high",
        siteCode: snap.siteCode,
        siteName: snap.siteName,
        url: snap.finalUrl || snap.url,
        label: "误加 noindex",
        reason: `检测到 noindex 指令（${robotsCombined.trim()}）`
      });
    }

    if (!seo.title) {
      issues.push({
        id: `seo::${snap.siteCode}::missing-title`,
        category: "seo",
        severity: "high",
        siteCode: snap.siteCode,
        siteName: snap.siteName,
        url: snap.finalUrl || snap.url,
        label: "缺少 Title",
        reason: "页面 <title> 为空"
      });
    } else {
      const key = seo.title.toLowerCase();
      if (!titleMap.has(key)) titleMap.set(key, []);
      titleMap.get(key).push({ siteCode: snap.siteCode, siteName: snap.siteName, title: seo.title, url: snap.url });
    }

    if (!seo.description) {
      issues.push({
        id: `seo::${snap.siteCode}::missing-desc`,
        category: "seo",
        severity: "medium",
        siteCode: snap.siteCode,
        siteName: snap.siteName,
        url: snap.finalUrl || snap.url,
        label: "缺少 Description",
        reason: '页面缺少 <meta name="description">'
      });
    } else {
      const key = seo.description.toLowerCase();
      if (!descMap.has(key)) descMap.set(key, []);
      descMap.get(key).push({ siteCode: snap.siteCode, siteName: snap.siteName, description: seo.description, url: snap.url });
    }

    if (seo.canonical) {
      try {
        const canonicalUrl = new URL(seo.canonical);
        const canonicalSlug = siteSlugFromUrl(seo.canonical);
        if (!isAllowedEzvizHost(canonicalUrl.hostname) || (expectedSlug && canonicalSlug && canonicalSlug !== expectedSlug)) {
          issues.push({
            id: `seo::${snap.siteCode}::canonical`,
            category: "seo",
            severity: "high",
            siteCode: snap.siteCode,
            siteName: snap.siteName,
            url: snap.url,
            label: "Canonical 指向异常",
            reason: `当前站点 /${expectedSlug || "root"}，canonical 指向 ${seo.canonical}`
          });
        }
      } catch {}
    }

    if (Array.isArray(seo.hreflangs) && seo.hreflangs.length > 0) {
      const badHosts = seo.hreflangs.filter((item) => {
        try { return !isAllowedEzvizHost(new URL(item.href).hostname); } catch { return true; }
      });
      if (badHosts.length) {
        issues.push({
          id: `seo::${snap.siteCode}::hreflang-host`,
          category: "seo",
          severity: "medium",
          siteCode: snap.siteCode,
          siteName: snap.siteName,
          url: snap.url,
          label: "Hreflang 指向异常域名",
          reason: `发现 ${badHosts.length} 条 hreflang 指向非 EZVIZ 域名`
        });
      }
      const hasSelfSlug = !expectedSlug || seo.hreflangs.some((item) => siteSlugFromUrl(item.href) === expectedSlug);
      if (!hasSelfSlug) {
        issues.push({
          id: `seo::${snap.siteCode}::hreflang-self`,
          category: "seo",
          severity: "medium",
          siteCode: snap.siteCode,
          siteName: snap.siteName,
          url: snap.url,
          label: "Hreflang 缺少自引用",
          reason: `已声明 ${seo.hreflangs.length} 条 hreflang，但未包含当前站点 /${expectedSlug}`
        });
      }
    }
  }

  for (const [, entries] of titleMap) {
    if (entries.length >= 2) {
      issues.push({
        id: `seo::dup-title::${entries.map((e) => e.siteCode).sort().join(",")}`,
        category: "seo",
        severity: "medium",
        siteCode: entries.map((e) => e.siteCode).join(","),
        siteName: entries.map((e) => e.siteName).join(" / "),
        url: entries[0].url,
        label: `跨站点 Title 重复（${entries.length} 站）`,
        reason: `重复标题：「${entries[0].title.slice(0, 80)}」`
      });
    }
  }

  for (const [, entries] of descMap) {
    if (entries.length >= 2) {
      issues.push({
        id: `seo::dup-desc::${entries.map((e) => e.siteCode).sort().join(",")}`,
        category: "seo",
        severity: "medium",
        siteCode: entries.map((e) => e.siteCode).join(","),
        siteName: entries.map((e) => e.siteName).join(" / "),
        url: entries[0].url,
        label: `跨站点 Description 重复（${entries.length} 站）`,
        reason: `重复描述：「${entries[0].description.slice(0, 80)}」`
      });
    }
  }

  const tdk = analyzeProductTdk(productSnapshots, previousProducts);
  issues.push(...tdk.issues);
  const order = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

  return {
    checkedAt,
    stats: {
      totalSites: siteSnapshots.length,
      healthySites: siteSnapshots.filter((s) => !s.error && s.status >= 200 && s.status < 400 && !s.crossRegionRedirect).length,
      httpErrorCount: siteSnapshots.filter((s) => s.error || s.status >= 400).length,
      redirectErrorCount: siteSnapshots.filter((s) => s.crossRegionRedirect).length,
      sslExpiringCount: sslResults.filter((c) => c.error || (c.daysRemaining != null && c.daysRemaining <= SSL_WARN_DAYS)).length,
      seoIssueCount: issues.filter((i) => i.category === "seo").length,
      productCount: tdk.rows.length,
      productIssueCount: tdk.rows.filter(p => p.problems.length).length,
      productChangedCount: tdk.rows.filter(p => p.changed.length).length,
      issueCount: issues.length,
      highIssueCount: issues.filter((i) => i.severity === "high").length
    },
    sites: siteSnapshots.map((s) => ({
      siteCode: s.siteCode,
      siteName: s.siteName,
      url: s.url,
      finalUrl: s.finalUrl || "",
      status: s.status ?? null,
      responseMs: s.responseMs ?? null,
      crossRegionRedirect: Boolean(s.crossRegionRedirect),
      error: s.error || null,
      title: s.seo?.title || "",
      description: s.seo?.description || "",
      robots: s.seo?.robots || "",
      canonical: s.seo?.canonical || "",
      hreflangCount: s.seo?.hreflangs?.length || 0
    })),
    sslCertificates: sslResults,
    products: tdk.rows,
    productCoverage: coverage,
    issues
  };
}

function safeCell(value) {
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = String(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function writeSiteHealthSeoExcelReport(result, options = {}) {
  const outputDir = options.outputDir || path.resolve("outputs", "site-health-seo");
  fs.mkdirSync(outputDir, { recursive: true });
  const stamp = new Date(result.checkedAt || Date.now()).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const outputPath = path.join(outputDir, `site-health-seo-${stamp}.xlsx`);

  const summary = [
    ["指标", "数值"],
    ["巡检时间", result.checkedAt || ""],
    ["检测站点数", result.stats?.totalSites || 0],
    ["可用正常站点", result.stats?.healthySites || 0],
    ["HTTP / 不可达站点", result.stats?.httpErrorCount || 0],
    ["非法跨区重定向", result.stats?.redirectErrorCount || 0],
    ["SSL 临期 / 异常证书", result.stats?.sslExpiringCount || 0],
    ["首页 SEO 异常", result.stats?.seoIssueCount || 0],
    ["抽查及关注产品页", result.stats?.productCount || 0],
    ["产品页 TDK 异常", result.stats?.productIssueCount || 0],
    ["产品页 TDK 变化", result.stats?.productChangedCount || 0],
    ["异常总数", result.stats?.issueCount || 0]
  ].map((row) => row.map(safeCell));

  const issues = [["级别", "分类", "站点", "问题", "详情", "URL"]];
  for (const item of result.issues || []) {
    issues.push([item.severity, item.category, item.siteName, item.label, item.reason, item.url].map(safeCell));
  }
  if (issues.length === 1) issues.push(["", "", "", "无异常", "已巡检的页面未发现异常", ""]);

  const sites = [["代码", "站点", "状态码", "耗时(ms)", "跨区跳转", "Title", "Description", "Robots", "Canonical", "Hreflang数", "最终地址"]];
  for (const s of result.sites || []) {
    sites.push([
      s.siteCode, s.siteName, s.status ?? "", s.responseMs ?? "", s.crossRegionRedirect ? "是" : "否",
      s.title, s.description, s.robots, s.canonical, s.hreflangCount, s.finalUrl || s.url
    ].map(safeCell));
  }

  const ssl = [["域名", "剩余天数", "到期时间", "签发机构", "状态", "错误信息"]];
  for (const c of result.sslCertificates || []) {
    ssl.push([c.hostname, c.daysRemaining ?? "", c.validTo || "", c.issuer || "", c.ok ? "正常" : "异常", c.error || ""].map(safeCell));
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "巡检摘要");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(issues), "异常清单");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sites), "全部站点");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ssl), "SSL证书");
  const products = [["站点", "产品", "来源", "HTTP", "Title", "Description", "Keywords", "异常", "变化字段", "URL"]];
  for (const p of result.products || []) {
    products.push([p.siteCode, p.name, p.watched ? "重点关注" : "首页抽查", p.status, p.title, p.description,
      p.keywords, p.problems.join("、"), p.changed.join("、"), p.url].map(safeCell));
  }
  const coverage = [["站点", "首页发现", "抽查", "重点关注", "说明"]];
  for (const s of result.productCoverage || []) {
    coverage.push([s.siteCode, s.discovered, s.sampled, s.watched, s.note].map(safeCell));
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(products), "产品页TDK");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(coverage), "产品覆盖范围");
  XLSX.writeFile(wb, outputPath, { compression: true });
  return outputPath;
}

function readState(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); } catch { return {}; }
}

function writeState(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function createSiteHealthSeoMonitor(options = {}) {
  const readCampaignConfig = options.readCampaignConfig;
  const getCampaignSites = options.getCampaignSites;
  const fetchImpl = options.fetchImpl || fetch;
  const tlsChecker = options.tlsChecker || checkSslCertificate;
  const statePath = options.statePath || path.resolve("runtime", "site-health-seo-state.json");
  const outputDir = options.outputDir || path.resolve("outputs", "site-health-seo");
  const intervalMs = Math.max(60000, Number(options.intervalMs) || ONE_DAY_MS);
  const checkEveryMs = Math.max(15000, Number(options.checkEveryMs) || 5 * 60 * 1000);
  const concurrency = Math.max(1, Number(options.concurrency) || 6);
  const nowFn = options.now || (() => Date.now());
  const writeReport = options.writeReport !== false;

  let state = readState(statePath);
  let timer = null;
  let startupTimer = null;
  let runningPromise = null;

  function persist(patch) {
    state = { ...state, ...patch };
    writeState(statePath, state);
  }

  function nextRunTimestamp() {
    if (state.nextRunAt) {
      const t = Date.parse(state.nextRunAt);
      if (Number.isFinite(t)) return t;
    }
    return nowFn();
  }

  function getState() {
    return {
      enabled: Boolean(timer),
      intervalMs,
      intervalDays: Number((intervalMs / ONE_DAY_MS).toFixed(2)),
      productWatchlist: state.productWatchlist || [],
      productSampleSize: SAMPLE_SIZE,
      productWatchLimit: MAX_WATCHED,
      running: Boolean(runningPromise),
      lastSource: state.lastSource || null,
      lastStartedAt: state.lastStartedAt || null,
      lastFinishedAt: state.lastFinishedAt || null,
      lastStatus: state.lastStatus || null,
      lastError: state.lastError || null,
      lastReportPath: state.lastReportPath || null,
      nextRunAt: state.nextRunAt || new Date(nextRunTimestamp()).toISOString(),
      lastResult: state.lastResult || null
    };
  }

  const enabledSites = () => getCampaignSites(readCampaignConfig()).filter(s => s.enabled !== false);

  function setProductWatchlist(urls) {
    if (runningPromise) throw Object.assign(new Error("巡检进行中，请结束后再更新关注清单。"), { statusCode: 409 });
    persist({ productWatchlist: normalizeWatchlist(urls, enabledSites()) });
    return getState();
  }

  async function fetchSiteSnapshot(site, product = null) {
    const startMs = nowFn();
    try {
      const request = {
        method: "GET",
        redirect: product ? "manual" : "follow",
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; EZVIZ-HealthSEO-Monitor/1.0)",
          accept: "text/html,application/xhtml+xml"
        },
        signal: AbortSignal.timeout(15000)
      };
      let target = product?.url || site.url;
      let response = await fetchImpl(target, request);
      // Only follow redirects for the same product on the same configured regional site.
      for (let redirects = 0; product && response.status >= 300 && response.status < 400; redirects++) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        const url = location && new URL(location, target);
        if (!url || redirects >= 3 || productLink(url.href, site)?.productId !== product.productId) {
          throw new Error("产品页跳转异常");
        }
        target = url.href;
        response = await fetchImpl(target, request);
      }
      const html = await response.text();
      const $ = cheerio.load(html);
      const finalUrl = response.url || target;
      return {
        siteCode: site.siteCode,
        siteName: site.name,
        url: product?.url || site.url,
        finalUrl,
        status: response.status,
        responseMs: Math.max(0, nowFn() - startMs),
        xRobotsTag: response.headers.get("x-robots-tag") || "",
        error: null,
        seo: extractSeoMetadata(html, finalUrl, $),
        products: !product && response.status === 200 ? discoverProducts($, site) : []
      };
    } catch (error) {
      return {
        siteCode: site.siteCode,
        siteName: site.name,
        url: site.url,
        finalUrl: "",
        status: null,
        responseMs: Math.max(0, nowFn() - startMs),
        xRobotsTag: "",
        error: error?.name === "TimeoutError" ? "请求超时" : (error?.message || "网络异常"),
        seo: null
      };
    }
  }

  async function fetchBatch(items, getSnapshot) {
    const snapshots = [];
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        snapshots[i] = await getSnapshot(items[i]);
      }
    }));
    return snapshots;
  }

  async function runCheck({ source = "manual" } = {}) {
    if (runningPromise) {
      const err = new Error("站点可用性与 SEO 巡检正在执行中，请稍候。");
      err.statusCode = 409;
      throw err;
    }
    const startedAt = new Date(nowFn()).toISOString();
    persist({ lastSource: source, lastStartedAt: startedAt, lastStatus: "running", lastError: null });

    const task = (async () => {
      try {
        const sites = enabledSites();
        const siteSnapshots = await fetchBatch(sites, site => fetchSiteSnapshot(site));
        const round = state.productRound || 0;
        const { products, coverage } = selectProducts(siteSnapshots, sites, state.productWatchlist || [], round);
        const byCode = new Map(sites.map(site => [site.siteCode, site]));
        const productSnapshots = await fetchBatch(products, async product => ({
          ...await fetchSiteSnapshot(byCode.get(product.siteCode), product), product
        }));

        const hostSet = new Set();
        for (const site of sites) {
          try { hostSet.add(new URL(site.url).hostname.toLowerCase()); } catch {}
        }
        hostSet.add("mfs.ezvizlife.com");
        const sslResults = await Promise.all([...hostSet].map((host) => tlsChecker(host, { nowMs: nowFn() })));

        const checkedAt = new Date(nowFn()).toISOString();
        const result = analyzeSiteHealthAndSeo({
          siteSnapshots, sslResults, checkedAt, productSnapshots, coverage, previousProducts: state.lastResult?.products
        });
        const reportPath = writeReport ? writeSiteHealthSeoExcelReport(result, { outputDir }) : (state.lastReportPath || null);
        persist({
          productRound: round + 1,
          lastFinishedAt: checkedAt,
          lastStatus: "completed",
          lastError: null,
          lastReportPath: reportPath,
          nextRunAt: new Date(nowFn() + intervalMs).toISOString(),
          lastResult: result
        });
        return { result, reportPath, state: getState() };
      } catch (error) {
        const finishedAt = new Date(nowFn()).toISOString();
        persist({
          lastFinishedAt: finishedAt,
          lastStatus: "failed",
          lastError: error?.message || String(error),
          nextRunAt: new Date(nowFn() + Math.min(intervalMs, FAILED_RETRY_MS)).toISOString()
        });
        throw error;
      }
    })();

    runningPromise = task;
    try {
      return await task;
    } finally {
      runningPromise = null;
    }
  }

  function tick() {
    if (runningPromise) return;
    if (nowFn() >= nextRunTimestamp()) {
      runCheck({ source: "schedule" }).catch((err) => {
        console.warn("[site-health-seo-monitor] 定时巡检失败:", err?.message || err);
      });
    }
  }

  function start() {
    if (timer) return;
    persist({ enabled: true });
    timer = setInterval(tick, checkEveryMs);
    timer.unref?.();
    startupTimer = setTimeout(tick, 12000);
    startupTimer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    if (startupTimer) clearTimeout(startupTimer);
    timer = null;
    startupTimer = null;
    persist({ enabled: false });
  }

  function setScheduleEnabled(enabled) {
    if (enabled) start();
    else stop();
    return getState();
  }

  return {
    start,
    stop,
    setScheduleEnabled,
    setProductWatchlist,
    runCheck,
    getState,
    isPersistedEnabled: () => state.enabled === true,
    getLastReportPath: () => state.lastReportPath || null
  };
}

module.exports = {
  ONE_DAY_MS,
  SSL_HIGH_DAYS,
  SSL_WARN_DAYS,
  siteSlugFromUrl,
  checkSslCertificate,
  extractSeoMetadata,
  analyzeSiteHealthAndSeo,
  writeSiteHealthSeoExcelReport,
  createSiteHealthSeoMonitor
};
