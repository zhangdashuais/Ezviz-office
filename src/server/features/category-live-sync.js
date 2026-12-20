const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");
const cheerio = require("cheerio");
const {
  DEFAULT_SPREADSHEET_ID,
  buildSpreadsheetUrl,
  normalizeCellText,
  isPageStatusLive
} = require("./launching-plan-monitor");

const DEFAULT_STATUS_SHEET_GID = 0;
const DEFAULT_STATUS_SHEET_TITLE = "Product Status";
const SKIPPED_TAB_NAMES = new Set(["read me", "readme", "product status"]);
const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) EZVIZ Category Live Sync/1.0";
const FALLBACK_CATEGORY_SLUGS = ["security-wifi-cameras", "security-cameras", "smart-home"];

const JAPAN_RESOLUTION_PAIRS = [
  { k: /(^|[^A-Za-z0-9])1080\s*P(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])2\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "1080P", mpValue: "2MP" },
  { k: /(^|[^A-Za-z0-9])2\s*K\s*\+(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])4\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "2K+", mpValue: "4MP" },
  { k: /(^|[^A-Za-z0-9])2\s*K(?!\s*\+)(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])3\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "2K", mpValue: "3MP" },
  { k: /(^|[^A-Za-z0-9])3\s*K(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])5\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "3K", mpValue: "5MP" },
  { k: /(^|[^A-Za-z0-9])4\s*K(?=$|[^A-Za-z0-9])/gi, mp: /(^|[^A-Za-z0-9])8\s*MP(?=$|[^A-Za-z0-9])/gi, kValue: "4K", mpValue: "8MP" }
];

function normalizeProductName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "");
}

function siteSlugFromUrl(urlValue) {
  try {
    return new URL(urlValue).pathname.split("/").filter(Boolean)[0]?.toLowerCase() || "";
  } catch {
    return "";
  }
}

function isSameEzvizSite(expectedUrl, actualUrl) {
  try {
    const expected = new URL(expectedUrl);
    const actual = new URL(actualUrl);
    const hostOk = actual.hostname.toLowerCase() === expected.hostname.toLowerCase()
      || (actual.hostname.toLowerCase().endsWith("ezviz.com") && expected.hostname.toLowerCase().endsWith("ezviz.com"));
    if (!hostOk) return false;
    const expectedSlug = siteSlugFromUrl(expectedUrl);
    const actualSlug = siteSlugFromUrl(actualUrl);
    return !expectedSlug || expectedSlug === actualSlug;
  } catch {
    return false;
  }
}

function mapTabTitleToSiteCode(tabTitle, sites = []) {
  const code = normalizeCellText(tabTitle).toLowerCase();
  if (!code || SKIPPED_TAB_NAMES.has(code)) return "";
  const match = sites.find((site) => String(site.siteCode || "").trim().toLowerCase() === code);
  if (match) return String(match.siteCode).trim().toLowerCase();
  const slugMatch = sites.find((site) => siteSlugFromUrl(site.url) === code);
  return slugMatch ? String(slugMatch.siteCode).trim().toLowerCase() : "";
}

function quoteSheetTitle(title) {
  return `'${String(title || "").replace(/'/g, "''")}'`;
}

function cellA1(sheetTitle, rowNumber, colIndex) {
  const col = XLSX.utils.encode_col(colIndex);
  return `${quoteSheetTitle(sheetTitle)}!${col}${rowNumber}`;
}

function isFormulaText(value) {
  return typeof value === "string" && value.trimStart().startsWith("=");
}

function japanProductNameVariants(value) {
  const text = normalizeCellText(value);
  if (!text) return [];
  const variants = [text];
  for (const pair of JAPAN_RESOLUTION_PAIRS) {
    pair.k.lastIndex = 0;
    if (pair.k.test(text)) {
      pair.k.lastIndex = 0;
      variants.push(text.replace(pair.k, (_m, lead) => `${lead}${pair.mpValue}`));
    }
    pair.mp.lastIndex = 0;
    if (pair.mp.test(text)) {
      pair.mp.lastIndex = 0;
      variants.push(text.replace(pair.mp, (_m, lead) => `${lead}${pair.kValue}`));
    }
  }
  return [...new Set(variants.filter(Boolean))];
}

function matchKeysForSite(productName, siteCode) {
  const code = String(siteCode || "").trim().toLowerCase();
  const names = code === "jp" ? japanProductNameVariants(productName) : [normalizeCellText(productName)];
  return [...new Set(names.map(normalizeProductName).filter(Boolean))];
}

function extractCategoryLinks(html, baseUrl) {
  const $ = cheerio.load(String(html || ""));
  const baseSlug = siteSlugFromUrl(baseUrl);
  const found = new Map();
  $("a[href]").each((_idx, el) => {
    const rawHref = $(el).attr("href");
    if (!rawHref) return;
    let parsed;
    try {
      parsed = new URL(rawHref, baseUrl);
    } catch {
      return;
    }
    if (!parsed.hostname.toLowerCase().endsWith("ezviz.com")) return;
    const slug = siteSlugFromUrl(parsed.href);
    if (baseSlug && slug !== baseSlug) return;
    if (!/\/category\/[^/]+/i.test(parsed.pathname)) return;
    parsed.search = "";
    parsed.hash = "";
    const normalized = parsed.href.replace(/\/+$/, "");
    if (!found.has(normalized)) found.set(normalized, normalized);
  });
  return [...found.values()];
}

function extractCategoryProducts(html, pageUrl) {
  const $ = cheerio.load(String(html || ""));
  const expectedSlug = siteSlugFromUrl(pageUrl);
  const items = [];
  const seen = new Set();

  const add = (nameValue, urlValue, source) => {
    const name = normalizeCellText(nameValue);
    if (!name) return;
    let resolvedUrl = "";
    if (urlValue) {
      try {
        const parsed = new URL(urlValue, pageUrl);
        if (expectedSlug && !isSameEzvizSite(pageUrl, parsed.href)) return;
        resolvedUrl = parsed.href;
      } catch {
        resolvedUrl = "";
      }
    }
    const key = `${normalizeProductName(name)}\n${resolvedUrl}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ name, url: resolvedUrl, categoryUrl: pageUrl, source });
  };

  $("li.J_SiteProduct[data-jsond]").each((_idx, el) => {
    const raw = $(el).attr("data-jsond");
    if (!raw) return;
    try {
      const variants = JSON.parse(raw);
      for (const variant of Array.isArray(variants) ? variants : []) {
        add(variant?.goods_name, variant?.learn_more, "data-jsond");
      }
    } catch {}
  });

  $("a.J_SiteProductTitle, .J_SiteProductTitle").each((_idx, el) => {
    const href = $(el).attr("href") || $(el).closest("a[href]").attr("href") || "";
    add($(el).text(), href, "title");
  });

  $(".J_SiteProductDetailLink[gtm-item_name]").each((_idx, el) => {
    const name = $(el).attr("gtm-item_name");
    const href = $(el).attr("href") || "";
    add(name, href, "gtm");
  });

  return items;
}

async function fetchHtml(url, fetchImpl, timeoutMs = 25000) {
  const response = await fetchImpl(url, {
    headers: { "user-agent": DEFAULT_USER_AGENT },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs)
  });
  const html = await response.text();
  return { status: response.status, ok: response.ok, url: response.url || url, html };
}

async function crawlSiteCategories(site, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number(options.timeoutMs) || 25000;
  const maxCategoriesPerSite = Math.max(1, Number(options.maxCategoriesPerSite) || 10);
  const siteUrl = String(site?.url || "").replace(/\/+$/, "");
  const slug = siteSlugFromUrl(siteUrl);

  const visited = new Set();
  const queue = [];
  const categoryUrls = [];
  const products = [];
  const productKeys = new Set();
  const categoryErrors = [];
  let homepageError = null;

  try {
    const home = await fetchHtml(siteUrl, fetchImpl, timeoutMs);
    if (!home.ok) {
      homepageError = `首页 HTTP ${home.status}`;
    } else if (!isSameEzvizSite(siteUrl, home.url)) {
      let host = "";
      try { host = new URL(home.url).hostname.toLowerCase(); } catch {}
      const isIndependentAu = host === "ezviz.com.au" || host.endsWith(".ezviz.com.au");
      return {
        site,
        status: isIndependentAu ? "unsupported" : "failed",
        error: isIndependentAu
          ? `澳洲站已跳转至独立域名 ${home.url}（非标准 /category/ 结构），已跳过自动标记`
          : `站点发生跨国家跳转：${home.url}`,
        categoryUrls: [],
        products: [],
        categoryErrors: []
      };
    } else {
      for (const link of extractCategoryLinks(home.html, home.url)) {
        if (!visited.has(link)) queue.push(link);
      }
    }
  } catch (error) {
    homepageError = error?.message || String(error);
  }

  if (!queue.length && slug) {
    for (const catSlug of FALLBACK_CATEGORY_SLUGS) {
      queue.push(`https://www.ezviz.com/${slug}/category/${catSlug}`);
    }
  }

  while (queue.length && visited.size < maxCategoriesPerSite) {
    const url = queue.shift();
    if (visited.has(url)) continue;
    visited.add(url);
    try {
      const page = await fetchHtml(url, fetchImpl, timeoutMs);
      if (!page.ok) {
        categoryErrors.push({ url, error: `HTTP ${page.status}` });
        continue;
      }
      if (!isSameEzvizSite(siteUrl, page.url)) {
        categoryErrors.push({ url, error: `发生跨国家跳转：${page.url}` });
        continue;
      }
      categoryUrls.push(page.url);
      for (const item of extractCategoryProducts(page.html, page.url)) {
        const key = `${normalizeProductName(item.name)}\n${item.url}`;
        if (!productKeys.has(key)) {
          productKeys.add(key);
          products.push(item);
        }
      }
      for (const link of extractCategoryLinks(page.html, page.url)) {
        if (!visited.has(link) && !queue.includes(link) && visited.size + queue.length < maxCategoriesPerSite * 2) {
          queue.push(link);
        }
      }
    } catch (error) {
      categoryErrors.push({ url, error: error?.message || String(error) });
    }
  }

  if (!categoryUrls.length) {
    const reason = homepageError
      || categoryErrors.map((entry) => `${entry.url}: ${entry.error}`).join("; ")
      || "未发现可访问的分类页";
    return {
      site,
      status: "failed",
      error: reason,
      categoryUrls,
      products,
      categoryErrors
    };
  }

  if (!products.length) {
    return {
      site,
      status: "empty",
      error: "分类页已打开但未解析到任何产品卡片",
      categoryUrls,
      products,
      categoryErrors
    };
  }

  return {
    site,
    status: "ok",
    error: categoryErrors.length ? `部分分类页异常（${categoryErrors.length} 个）` : null,
    categoryUrls,
    products,
    categoryErrors
  };
}

function detectStatusSheetLayout(rows = [], formulas = []) {
  let headerRowIndex = -1;
  let productCol = 0;
  let globalPageStatusCol = -1;

  const limit = Math.min(6, rows.length);
  for (let r = 0; r < limit; r += 1) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c += 1) {
      const text = normalizeCellText(row[c]);
      if (/^product$/i.test(text)) {
        headerRowIndex = r;
        productCol = c;
      }
      if (/^global\s*page\s*status$/i.test(text)) {
        globalPageStatusCol = c;
      }
    }
    if (headerRowIndex >= 0) break;
  }
  if (headerRowIndex < 0) {
    throw new Error("未在 Product Status 工作表中找到 Product 表头列。");
  }

  const subHeaderRowIndex = headerRowIndex + 1 < rows.length ? headerRowIndex + 1 : headerRowIndex;
  const products = [];
  for (let r = headerRowIndex + 2; r < rows.length; r += 1) {
    const rawName = normalizeCellText(rows[r]?.[productCol]);
    if (!rawName) continue;
    products.push({
      rowNumber: r + 1,
      rowIndex: r,
      productName: rawName,
      normalizedName: normalizeProductName(rawName),
      globalPageStatus: globalPageStatusCol >= 0 ? normalizeCellText(rows[r]?.[globalPageStatusCol]) : "",
      globalPageStatusFormula: globalPageStatusCol >= 0 ? String(formulas[r]?.[globalPageStatusCol] || "") : ""
    });
  }

  return {
    headerRowIndex,
    subHeaderRowIndex,
    productCol,
    globalPageStatusCol,
    products
  };
}

function detectCountryTabLayout(rows = [], formulas = []) {
  let headerRowIndex = -1;
  let productCol = 0;
  let pageStatusCol = -1;

  const limit = Math.min(6, rows.length);
  for (let r = 0; r < limit; r += 1) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c += 1) {
      const text = normalizeCellText(row[c]);
      if (/^product$/i.test(text) && headerRowIndex < 0) {
        headerRowIndex = r;
        productCol = c;
      }
    }
  }

  // Prefer the sub-header row (e.g. row 3 "Page Status（详情页上线情况）") over row 2's Global "Page Status" column.
  const subHeaderRowIndex = headerRowIndex >= 0 && headerRowIndex + 1 < rows.length ? headerRowIndex + 1 : -1;
  const searchOrder = [];
  if (subHeaderRowIndex >= 0) searchOrder.push(subHeaderRowIndex);
  for (let r = 0; r < limit; r += 1) {
    if (r !== subHeaderRowIndex) searchOrder.push(r);
  }
  for (const r of searchOrder) {
    const row = rows[r] || [];
    for (let c = row.length - 1; c >= 0; c -= 1) {
      const text = normalizeCellText(row[c]);
      if (/详情页上线情况/.test(text)) {
        pageStatusCol = c;
        break;
      }
    }
    if (pageStatusCol >= 0) break;
    for (let c = row.length - 1; c >= 0; c -= 1) {
      const text = normalizeCellText(row[c]);
      if (/page\s*status/i.test(text) && !/global/i.test(text)) {
        pageStatusCol = c;
        break;
      }
    }
    if (pageStatusCol >= 0) break;
  }
  if (pageStatusCol < 0) return null;

  const dataStartRow = headerRowIndex >= 0 ? headerRowIndex + 2 : 3;
  const productRows = new Map();
  for (let r = dataStartRow; r < rows.length; r += 1) {
    const name = normalizeCellText(rows[r]?.[productCol]);
    const normalized = normalizeProductName(name);
    if (!normalized || normalized === "#ref!" || normalized === "#n/a") continue;
    if (!productRows.has(normalized)) {
      productRows.set(normalized, {
        rowNumber: r + 1,
        productName: name,
        pageStatus: normalizeCellText(rows[r]?.[pageStatusCol]),
        pageStatusFormula: String(formulas[r]?.[pageStatusCol] || "")
      });
    }
  }

  return {
    productCol,
    pageStatusCol,
    pageStatusColumnLetter: XLSX.utils.encode_col(pageStatusCol),
    productRows
  };
}

function indexSiteProducts(siteResult) {
  const index = new Map();
  for (const item of siteResult?.products || []) {
    const key = normalizeProductName(item.name);
    if (key && !index.has(key)) index.set(key, item);
  }
  return index;
}

function findMatchedCatalogItem(productName, siteCode, productIndex) {
  for (const key of matchKeysForSite(productName, siteCode)) {
    const hit = productIndex.get(key);
    if (hit) return hit;
  }
  return null;
}

function planCategoryLiveUpdates({ workbook, siteResults, statusSheetTitle = DEFAULT_STATUS_SHEET_TITLE }) {
  const statusSheet = (workbook?.sheets || []).find((sheet) => sheet.title === statusSheetTitle)
    || (workbook?.sheets || []).find((sheet) => Number(sheet.sheetId) === DEFAULT_STATUS_SHEET_GID);
  if (!statusSheet) {
    throw new Error(`未在 Google 表格中找到 ${statusSheetTitle}（gid=${DEFAULT_STATUS_SHEET_GID}）工作表。`);
  }

  const statusLayout = detectStatusSheetLayout(statusSheet.values || [], statusSheet.formulas || []);
  const siteResultByCode = new Map(siteResults.map((res) => [String(res.site.siteCode).toLowerCase(), res]));
  const productIndexByCode = new Map(siteResults.map((res) => [String(res.site.siteCode).toLowerCase(), indexSiteProducts(res)]));

  const tabTargets = [];
  if (statusLayout.globalPageStatusCol >= 0 && siteResultByCode.has("hq")) {
    tabTargets.push({
      siteCode: "hq",
      sheetTitle: statusSheet.title,
      sheetId: statusSheet.sheetId,
      isGlobalSummary: true,
      colIndex: statusLayout.globalPageStatusCol,
      columnLetter: XLSX.utils.encode_col(statusLayout.globalPageStatusCol),
      layout: null
    });
  }

  for (const tab of workbook.tabs || []) {
    const layout = detectCountryTabLayout(tab.values || [], tab.formulas || []);
    if (!layout) continue;
    tabTargets.push({
      siteCode: tab.siteCode,
      sheetTitle: tab.title,
      sheetId: tab.sheetId,
      isGlobalSummary: false,
      colIndex: layout.pageStatusCol,
      columnLetter: layout.pageStatusColumnLetter,
      layout
    });
  }

  const updates = [];
  const actions = [];
  const matrixRows = [];
  const stats = {
    productCount: statusLayout.products.length,
    targetSiteCount: tabTargets.length,
    pendingWriteCount: 0,
    alreadyLiveCount: 0,
    skippedExistingCount: 0,
    skippedFormulaCount: 0,
    missingInTabCount: 0,
    notFoundCount: 0,
    siteFailedCount: 0
  };

  for (const product of statusLayout.products) {
    const matrix = { productName: product.productName, rowNumber: product.rowNumber, cells: {} };
    for (const target of tabTargets) {
      const siteResult = siteResultByCode.get(target.siteCode);
      if (!siteResult || siteResult.status !== "ok") {
        stats.siteFailedCount += 1;
        matrix.cells[target.siteCode] = "站点抓取失败";
        continue;
      }

      const matched = findMatchedCatalogItem(product.productName, target.siteCode, productIndexByCode.get(target.siteCode));
      if (!matched) {
        stats.notFoundCount += 1;
        matrix.cells[target.siteCode] = "未发现";
        continue;
      }

      let rowNumber;
      let currentValue;
      let formulaText;
      if (target.isGlobalSummary) {
        rowNumber = product.rowNumber;
        currentValue = product.globalPageStatus;
        formulaText = product.globalPageStatusFormula;
      } else {
        const entry = target.layout.productRows.get(product.normalizedName);
        if (!entry) {
          stats.missingInTabCount += 1;
          matrix.cells[target.siteCode] = "表格缺失";
          actions.push({
            siteCode: target.siteCode,
            siteName: siteResult.site.name,
            sheetTitle: target.sheetTitle,
            cell: "",
            rowNumber: null,
            productName: product.productName,
            matchedName: matched.name,
            categoryUrl: matched.categoryUrl,
            productUrl: matched.url,
            currentValue: "",
            targetValue: "Live",
            action: "missing-in-tab",
            reason: `工作表「${target.sheetTitle}」A 列未找到对应产品（可能是公式异常或未同步）`
          });
          continue;
        }
        rowNumber = entry.rowNumber;
        currentValue = entry.pageStatus;
        formulaText = entry.pageStatusFormula;
      }

      const range = cellA1(target.sheetTitle, rowNumber, target.colIndex);
      if (isFormulaText(formulaText)) {
        stats.skippedFormulaCount += 1;
        matrix.cells[target.siteCode] = "跳过(公式)";
        actions.push({
          siteCode: target.siteCode,
          siteName: siteResult.site.name,
          sheetTitle: target.sheetTitle,
          cell: range,
          rowNumber,
          productName: product.productName,
          matchedName: matched.name,
          categoryUrl: matched.categoryUrl,
          productUrl: matched.url,
          currentValue,
          targetValue: "Live",
          action: "skipped-formula",
          reason: "目标单元格包含公式，已自动保护跳过"
        });
        continue;
      }

      if (isPageStatusLive(currentValue)) {
        stats.alreadyLiveCount += 1;
        matrix.cells[target.siteCode] = "Live (已有)";
        continue;
      }

      if (normalizeCellText(currentValue)) {
        stats.skippedExistingCount += 1;
        matrix.cells[target.siteCode] = `跳过(${currentValue})`;
        actions.push({
          siteCode: target.siteCode,
          siteName: siteResult.site.name,
          sheetTitle: target.sheetTitle,
          cell: range,
          rowNumber,
          productName: product.productName,
          matchedName: matched.name,
          categoryUrl: matched.categoryUrl,
          productUrl: matched.url,
          currentValue,
          targetValue: "Live",
          action: "skipped-existing",
          reason: `当前已有非空值「${currentValue}」，不自动覆盖`
        });
        continue;
      }

      stats.pendingWriteCount += 1;
      matrix.cells[target.siteCode] = "待写入 Live";
      const update = {
        siteCode: target.siteCode,
        siteName: siteResult.site.name,
        sheetTitle: target.sheetTitle,
        cell: range,
        rowNumber,
        colIndex: target.colIndex,
        productName: product.productName,
        matchedName: matched.name,
        categoryUrl: matched.categoryUrl,
        productUrl: matched.url,
        currentValue: "",
        targetValue: "Live",
        action: "pending-live",
        reason: "已在对应站点分类页发现精确匹配产品，且目标单元格为空"
      };
      updates.push(update);
      actions.push(update);
    }
    matrixRows.push(matrix);
  }

  return {
    statusSheetTitle: statusSheet.title,
    statusSheetId: statusSheet.sheetId,
    targetSites: tabTargets.map(({ siteCode, sheetTitle, columnLetter, isGlobalSummary }) => ({
      siteCode, sheetTitle, columnLetter, isGlobalSummary
    })),
    stats,
    updates,
    actions,
    matrixRows
  };
}

function safeCell(value) {
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function timestamp(value = new Date()) {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function writeCategoryLiveReport(result, options = {}) {
  const outputDir = options.outputDir || path.resolve("outputs", "category-live-sync");
  fs.mkdirSync(outputDir, { recursive: true });
  const filename = options.filename || `category-live-sync-${timestamp(result.checkedAt || new Date())}.xlsx`;
  const outputPath = path.join(outputDir, filename);

  const summaryRows = [
    ["字段", "内容"],
    ["表格链接", result.spreadsheetUrl || ""],
    ["巡查时间", result.checkedAt || ""],
    ["运行模式", result.writeMode || ""],
    ["说明", result.writeNote || ""],
    ["监测产品数", result.stats?.productCount || 0],
    ["目标站点数", result.stats?.targetSiteCount || 0],
    ["待写入 Live", result.stats?.pendingWriteCount || 0],
    ["已写入并回读通过", result.stats?.writtenVerifiedCount || 0],
    ["回读异常", result.stats?.writeVerifyFailedCount || 0],
    ["原本已为 Live", result.stats?.alreadyLiveCount || 0],
    ["跳过（已有其他值）", result.stats?.skippedExistingCount || 0],
    ["跳过（公式保护）", result.stats?.skippedFormulaCount || 0],
    ["工作表缺少对应产品行", result.stats?.missingInTabCount || 0],
    ["站点抓取失败/异常", (result.siteResults || []).filter((item) => item.status !== "ok").length]
  ].map((row) => row.map(safeCell));

  const actionRows = [[
    "站点代码",
    "站点名称",
    "工作表",
    "单元格",
    "行号",
    "产品名称",
    "分类页匹配名称",
    "当前值",
    "目标值",
    "动作状态",
    "说明",
    "产品链接",
    "分类页链接"
  ]];
  for (const item of result.actions || []) {
    actionRows.push([
      item.siteCode,
      item.siteName,
      item.sheetTitle,
      item.cell,
      item.rowNumber ?? "",
      item.productName,
      item.matchedName,
      item.currentValue,
      item.targetValue,
      item.action,
      item.reason,
      item.productUrl,
      item.categoryUrl
    ].map(safeCell));
  }
  if (actionRows.length === 1) {
    actionRows.push(["", "", "", "", "", "", "", "", "", "no-action", "本次巡查无新增待写入或异常记录", "", ""]);
  }

  const siteRows = [[
    "站点代码",
    "站点名称",
    "站点首页",
    "抓取状态",
    "分类页数",
    "在架产品数",
    "错误/告警",
    "分类页链接"
  ]];
  for (const site of result.siteResults || []) {
    siteRows.push([
      site.site?.siteCode || "",
      site.site?.name || "",
      site.site?.url || "",
      site.status,
      site.categoryCount ?? (site.categoryUrls || []).length,
      site.productCount ?? (site.products || []).length,
      site.error || "",
      (site.categoryUrls || []).join("\n")
    ].map(safeCell));
  }

  const siteCodes = (result.targetSites || []).map((target) => target.siteCode);
  const matrixHeader = ["行号", "产品名称", ...siteCodes.map((code) => code.toUpperCase())];
  const matrixSheetRows = [matrixHeader];
  for (const row of result.matrixRows || []) {
    matrixSheetRows.push([
      row.rowNumber,
      row.productName,
      ...siteCodes.map((code) => row.cells?.[code] || "")
    ].map(safeCell));
  }

  const workbook = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  const actionsSheet = XLSX.utils.aoa_to_sheet(actionRows);
  const sitesSheet = XLSX.utils.aoa_to_sheet(siteRows);
  const matrixSheet = XLSX.utils.aoa_to_sheet(matrixSheetRows);

  summarySheet["!cols"] = [{ wch: 24 }, { wch: 76 }];
  actionsSheet["!cols"] = [
    { wch: 10 }, { wch: 16 }, { wch: 12 }, { wch: 16 }, { wch: 8 },
    { wch: 26 }, { wch: 26 }, { wch: 12 }, { wch: 10 }, { wch: 18 },
    { wch: 42 }, { wch: 52 }, { wch: 52 }
  ];
  actionsSheet["!autofilter"] = { ref: actionsSheet["!ref"] };
  sitesSheet["!cols"] = [
    { wch: 10 }, { wch: 16 }, { wch: 30 }, { wch: 10 },
    { wch: 10 }, { wch: 12 }, { wch: 42 }, { wch: 56 }
  ];
  sitesSheet["!autofilter"] = { ref: sitesSheet["!ref"] };
  matrixSheet["!cols"] = [{ wch: 8 }, { wch: 28 }, ...siteCodes.map(() => ({ wch: 14 }))];
  matrixSheet["!autofilter"] = { ref: matrixSheet["!ref"] };

  XLSX.utils.book_append_sheet(workbook, summarySheet, "巡查摘要");
  XLSX.utils.book_append_sheet(workbook, actionsSheet, "Live变更清单");
  XLSX.utils.book_append_sheet(workbook, sitesSheet, "站点抓取状态");
  XLSX.utils.book_append_sheet(workbook, matrixSheet, "产品上架矩阵");
  XLSX.writeFile(workbook, outputPath, { compression: true });
  return outputPath;
}

function parseXlsxWorkbookForSync(bytes, sites, options = {}) {
  if (!bytes || bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) {
    throw new Error("无法匿名下载 Google 表格，请确认共享链接允许查看和下载，或先配置 Google Sheets OAuth。");
  }
  const statusSheetTitle = options.statusSheetTitle || DEFAULT_STATUS_SHEET_TITLE;
  const book = XLSX.read(bytes, { type: "buffer", bookVBA: false, cellFormula: true });
  const sheets = [];
  const tabs = [];

  for (let i = 0; i < book.SheetNames.length; i += 1) {
    const title = book.SheetNames[i];
    const hidden = Boolean(book.Workbook?.Sheets?.[i]?.Hidden);
    if (hidden) continue;
    const ws = book.Sheets[title];
    if (!ws || !ws["!ref"]) continue;
    const isStatus = title === statusSheetTitle;
    const range = XLSX.utils.decode_range(ws["!ref"]);
    range.s = { r: 0, c: 0 };
    if (!isStatus) range.e.c = Math.min(9, range.e.c);
    range.e.r = Math.min(range.e.r, 1500);
    const values = [];
    const formulas = [];
    for (let r = range.s.r; r <= range.e.r; r += 1) {
      const rowVals = [];
      const rowFormulas = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        rowVals.push(cell ? (cell.w ?? cell.v ?? "") : "");
        rowFormulas.push(cell?.f ? `=${cell.f}` : "");
      }
      values.push(rowVals);
      formulas.push(rowFormulas);
    }
    const entry = { title, sheetId: isStatus ? DEFAULT_STATUS_SHEET_GID : null, hidden, values, formulas };
    sheets.push(entry);
    const siteCode = mapTabTitleToSiteCode(title, sites);
    if (siteCode) tabs.push({ ...entry, siteCode });
  }

  return { spreadsheetTitle: book.Props?.Title || "[NEW] Website Product Launching Plan", sheets, tabs, source: "shared-export" };
}

function readState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return {};
  }
}

function writeState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), "utf8");
}

function isValidAppsScriptUrl(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    return parsed.protocol === "https:"
      && parsed.hostname === "script.google.com"
      && /^\/macros\/s\/[^/]+\/exec$/.test(parsed.pathname)
      && !parsed.search
      && !parsed.hash;
  } catch {
    return false;
  }
}

function readWebhookConfig(configPath) {
  if (!configPath) return {};
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    return {};
  }
}

function createCategoryLiveSync(options = {}) {
  const spreadsheetId = options.spreadsheetId || DEFAULT_SPREADSHEET_ID;
  const statusSheetGid = options.statusSheetGid ?? DEFAULT_STATUS_SHEET_GID;
  const statusSheetTitle = options.statusSheetTitle || DEFAULT_STATUS_SHEET_TITLE;
  const readCampaignConfig = options.readCampaignConfig;
  const getCampaignSites = options.getCampaignSites;
  const ga4Feature = options.ga4Feature || null;
  const fetchImpl = options.fetchImpl || fetch;
  const concurrency = Math.max(1, Math.min(10, Number(options.concurrency) || 6));
  const autoWrite = options.autoWrite !== false;
  const statePath = options.statePath || path.resolve("runtime", "category-live-sync-state.json");
  const webhookConfigPath = options.webhookConfigPath || path.resolve(path.dirname(statePath), "category-live-sync-webhook.json");
  const outputDir = options.outputDir || path.resolve("outputs", "category-live-sync");
  const nowFn = options.now || (() => Date.now());
  const writeReport = options.writeReport !== false;

  let webhookConfig = {
    webhookUrl: String(options.webhookUrl || "").trim(),
    webhookSecret: String(options.webhookSecret || "").trim(),
    ...readWebhookConfig(webhookConfigPath)
  };
  let state = readState(statePath);
  let runningPromise = null;

  function persist(patch) {
    state = { ...state, ...patch };
    writeState(statePath, state);
  }

  function webhookReady() {
    return Boolean(isValidAppsScriptUrl(webhookConfig.webhookUrl) && String(webhookConfig.webhookSecret || "").trim());
  }

  async function callWebhook(action, payload = {}) {
    if (!webhookReady()) throw new Error("尚未配置有效的 Google Apps Script Web App URL 或密钥。");
    const response = await fetchImpl(webhookConfig.webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, action, secret: webhookConfig.webhookSecret }),
      redirect: "follow",
      signal: AbortSignal.timeout(45000)
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Apps Script 返回了非 JSON 响应（HTTP ${response.status}），请确认部署为“任何人可访问”且 URL 以 /exec 结尾。`);
    }
    if (!response.ok || !data?.ok) {
      throw new Error(data?.error || `Apps Script 请求失败（HTTP ${response.status}）。`);
    }
    return data;
  }

  async function configureWebhook({ webhookUrl, webhookSecret } = {}) {
    const cleanUrl = String(webhookUrl ?? "").trim();
    const cleanSecret = String(webhookSecret ?? "").trim();
    if (!cleanUrl && !cleanSecret) {
      webhookConfig = { webhookUrl: "", webhookSecret: "" };
      if (fs.existsSync(webhookConfigPath)) fs.unlinkSync(webhookConfigPath);
      return { configured: false, state: getState() };
    }
    if (!isValidAppsScriptUrl(cleanUrl)) {
      throw new Error("Web App URL 必须是 https://script.google.com/macros/s/.../exec 格式。");
    }
    if (!cleanSecret) {
      throw new Error("请填写与 Apps Script 脚本属性 LIVE_SYNC_SECRET 一致的密钥。");
    }
    const previous = { ...webhookConfig };
    webhookConfig = { webhookUrl: cleanUrl, webhookSecret: cleanSecret };
    try {
      const ping = await callWebhook("ping");
      fs.mkdirSync(path.dirname(webhookConfigPath), { recursive: true });
      fs.writeFileSync(webhookConfigPath, JSON.stringify({ webhookUrl: cleanUrl, webhookSecret: cleanSecret }, null, 2), { mode: 0o600 });
      return { configured: true, ping: { spreadsheetId: ping.spreadsheetId, title: ping.title }, state: getState() };
    } catch (error) {
      webhookConfig = previous;
      throw error;
    }
  }

  async function readWorkbookViaWebhook(sites) {
    const siteCodes = [...new Set(sites.map((site) => String(site.siteCode || "").trim().toLowerCase()).filter((c) => c && c !== "hq"))];
    const data = await callWebhook("readStatus", { siteCodes });
    const statusEntry = {
      title: data.statusSheet.title,
      sheetId: data.statusSheet.sheetId,
      hidden: false,
      values: data.statusSheet.values || [],
      formulas: data.statusSheet.formulas || []
    };
    const tabs = (data.tabs || [])
      .map((tab) => ({
        title: tab.title,
        sheetId: tab.sheetId,
        hidden: Boolean(tab.hidden),
        values: tab.values || [],
        formulas: tab.formulas || [],
        siteCode: mapTabTitleToSiteCode(tab.title, sites)
      }))
      .filter((tab) => Boolean(tab.siteCode));
    return {
      spreadsheetTitle: data.spreadsheetTitle || "[NEW] Website Product Launching Plan",
      sheets: [statusEntry, ...tabs],
      tabs,
      source: "apps-script-webhook"
    };
  }

  async function applyAndVerifyWritesViaWebhook(plan) {
    if (!plan.updates.length) {
      return { writtenVerifiedCount: 0, writeVerifyFailedCount: 0 };
    }
    let writtenVerifiedCount = 0;
    let writeVerifyFailedCount = 0;
    const chunkSize = 200;
    for (let offset = 0; offset < plan.updates.length; offset += chunkSize) {
      const chunk = plan.updates.slice(offset, offset + chunkSize);
      const response = await callWebhook("writeLive", {
        updates: chunk.map((item) => ({
          cell: item.cell,
          sheetTitle: item.sheetTitle,
          rowNumber: item.rowNumber,
          colIndex: item.colIndex,
          expectedProductName: item.productName
        }))
      });
      chunk.forEach((item, idx) => {
        const res = response.results?.[idx] || {};
        const actual = normalizeCellText(res.actual || "");
        if (res.skipped) {
          item.action = res.reason === "formula" ? "skipped-formula" : "skipped-existing";
          item.currentValue = actual;
          item.reason = res.reason === "formula"
            ? "写入前检测到公式，Apps Script 已保护跳过"
            : `写入前检测到已有非空值「${actual}」，Apps Script 已跳过`;
        } else if (res.ok && isPageStatusLive(actual)) {
          item.action = "written-verified";
          item.reason = "已通过 Apps Script 写入 Live 并回读核验通过";
          writtenVerifiedCount += 1;
        } else {
          item.action = "write-verify-failed";
          item.reason = res.error
            ? `Apps Script 未写入：${res.error}`
            : `已提交写入，但回读值为「${actual || "空"}」，请人工核查`;
          writeVerifyFailedCount += 1;
        }
      });
    }

    for (const row of plan.matrixRows) {
      for (const item of plan.updates) {
        if (row.productName === item.productName) {
          row.cells[item.siteCode] = item.action === "written-verified"
            ? "Live (本次写入)"
            : (item.action.startsWith("skipped-") ? `跳过(${item.currentValue || "保护"})` : "写入待复核");
        }
      }
    }

    return { writtenVerifiedCount, writeVerifyFailedCount };
  }

  function sheetsWriteReady() {
    try {
      return Boolean(
        ga4Feature
        && typeof ga4Feature.status === "function"
        && ga4Feature.status()?.sheetsConnected
        && typeof ga4Feature.readSpreadsheetSheetList === "function"
        && typeof ga4Feature.readSpreadsheetValues === "function"
        && typeof ga4Feature.batchUpdateSpreadsheetValues === "function"
      );
    } catch {
      return false;
    }
  }

  function configuredSites() {
    if (typeof readCampaignConfig !== "function" || typeof getCampaignSites !== "function") {
      throw new Error("未配置站点清单读取方法。");
    }
    return getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
  }

  async function readWorkbookViaSheetsApi(sites) {
    const meta = await ga4Feature.readSpreadsheetSheetList(spreadsheetId);
    const statusMeta = (meta.sheets || []).find((sheet) => !sheet.hidden && sheet.title === statusSheetTitle)
      || (meta.sheets || []).find((sheet) => !sheet.hidden && Number(sheet.sheetId) === statusSheetGid);
    if (!statusMeta) throw new Error(`Google 表格中未找到 ${statusSheetTitle}（gid=${statusSheetGid}）。`);

    const countryMetas = (meta.sheets || [])
      .filter((sheet) => !sheet.hidden)
      .map((sheet) => ({ ...sheet, siteCode: mapTabTitleToSiteCode(sheet.title, sites) }))
      .filter((sheet) => Boolean(sheet.siteCode));

    const ranges = [
      `${quoteSheetTitle(statusMeta.title)}!A:F`,
      ...countryMetas.map((sheet) => `${quoteSheetTitle(sheet.title)}!A:J`)
    ];
    const [formatted, formulas] = await Promise.all([
      ga4Feature.readSpreadsheetValues(spreadsheetId, ranges, { valueRenderOption: "FORMATTED_VALUE" }),
      ga4Feature.readSpreadsheetValues(spreadsheetId, ranges, { valueRenderOption: "FORMULA" })
    ]);

    const statusEntry = {
      title: statusMeta.title,
      sheetId: statusMeta.sheetId,
      hidden: false,
      values: formatted.valueRanges?.[0]?.values || [],
      formulas: formulas.valueRanges?.[0]?.values || []
    };
    const tabs = countryMetas.map((sheet, idx) => ({
      title: sheet.title,
      sheetId: sheet.sheetId,
      siteCode: sheet.siteCode,
      hidden: false,
      values: formatted.valueRanges?.[idx + 1]?.values || [],
      formulas: formulas.valueRanges?.[idx + 1]?.values || []
    }));

    return {
      spreadsheetTitle: meta.spreadsheetTitle || "[NEW] Website Product Launching Plan",
      sheets: [statusEntry, ...tabs],
      tabs,
      source: "sheets-api"
    };
  }

  async function readWorkbookAnonymous(sites) {
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=xlsx`;
    const response = await fetchImpl(url, {
      headers: { "user-agent": DEFAULT_USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(45000)
    });
    if (!response.ok) {
      throw new Error(`无法下载 Google 表格（HTTP ${response.status}），请检查网络代理、共享权限或先配置 Google Sheets OAuth。`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return parseXlsxWorkbookForSync(bytes, sites, { statusSheetTitle });
  }

  async function crawlSites(sites, targetCodes) {
    const filtered = sites.filter((site) => targetCodes.has(String(site.siteCode || "").toLowerCase()));
    const results = new Array(filtered.length);
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < filtered.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await crawlSiteCategories(filtered[index], {
          fetchImpl,
          timeoutMs: options.timeoutMs,
          maxCategoriesPerSite: options.maxCategoriesPerSite
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, filtered.length) }, worker));
    return results;
  }

  async function applyAndVerifyWrites(plan) {
    if (!plan.updates.length) {
      return { writtenVerifiedCount: 0, writeVerifyFailedCount: 0 };
    }
    const payload = plan.updates.map((item) => ({
      range: item.cell,
      values: [["Live"]]
    }));
    await ga4Feature.batchUpdateSpreadsheetValues(spreadsheetId, payload, { valueInputOption: "RAW" });

    const readBack = await ga4Feature.readSpreadsheetValues(
      spreadsheetId,
      plan.updates.map((item) => item.cell),
      { valueRenderOption: "FORMATTED_VALUE" }
    );

    let writtenVerifiedCount = 0;
    let writeVerifyFailedCount = 0;
    plan.updates.forEach((item, idx) => {
      const actual = normalizeCellText(readBack.valueRanges?.[idx]?.values?.[0]?.[0] || "");
      if (isPageStatusLive(actual)) {
        item.action = "written-verified";
        item.reason = "已写入 Live 并回读核验通过";
        writtenVerifiedCount += 1;
      } else {
        item.action = "write-verify-failed";
        item.reason = `已提交写入，但回读值为「${actual || "空"}」，请人工核查`;
        writeVerifyFailedCount += 1;
      }
    });

    for (const row of plan.matrixRows) {
      for (const item of plan.updates) {
        if (row.productName === item.productName) {
          row.cells[item.siteCode] = item.action === "written-verified" ? "Live (本次写入)" : "写入待复核";
        }
      }
    }

    return { writtenVerifiedCount, writeVerifyFailedCount };
  }

  function getState() {
    let ga4Status = {};
    try {
      ga4Status = ga4Feature?.status?.() || {};
    } catch {}
    const oauthConfigured = Boolean(ga4Status.configured);
    const serviceAccountConfigured = Boolean(ga4Status.serviceAccountConfigured);
    const serviceAccountEmail = String(ga4Status.serviceAccountEmail || "");
    const authMode = String(ga4Status.authMode || "none");
    const sheetsConnected = sheetsWriteReady();
    const webhookConfigured = webhookReady();
    return {
      enabled: true,
      spreadsheetId,
      statusSheetGid,
      statusSheetTitle,
      spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, statusSheetGid),
      autoWrite,
      webhookConfigured,
      webhookUrl: webhookConfigured ? webhookConfig.webhookUrl : "",
      oauthConfigured,
      serviceAccountConfigured,
      serviceAccountEmail,
      authMode,
      sheetsConnected,
      writeChannel: webhookConfigured
        ? "apps-script-webhook"
        : (authMode === "service-account"
          ? "service-account"
          : (sheetsConnected ? "google-oauth" : "none")),
      running: Boolean(runningPromise),
      lastSource: state.lastSource || null,
      lastWriteMode: state.lastWriteMode || null,
      lastWriteNote: state.lastWriteNote || null,
      lastStartedAt: state.lastStartedAt || null,
      lastFinishedAt: state.lastFinishedAt || null,
      lastStatus: state.lastStatus || null,
      lastError: state.lastError || null,
      lastReportPath: state.lastReportPath || null,
      lastResult: state.lastResult || null
    };
  }

  async function runSync({ source = "manual", dryRun = false } = {}) {
    if (runningPromise) {
      const error = new Error("各站点分类页 Live 巡查正在执行中，请稍候。");
      error.statusCode = 409;
      throw error;
    }
    const startedAt = new Date(nowFn()).toISOString();
    persist({
      lastSource: source,
      lastStartedAt: startedAt,
      lastStatus: "running",
      lastError: null
    });

    const task = (async () => {
      try {
        const sites = configuredSites();
        const useWebhook = webhookReady();
        const useOAuth = !useWebhook && sheetsWriteReady();
        const workbook = useWebhook
          ? await readWorkbookViaWebhook(sites)
          : (useOAuth ? await readWorkbookViaSheetsApi(sites) : await readWorkbookAnonymous(sites));

        const targetCodes = new Set(["hq", ...workbook.tabs.map((tab) => tab.siteCode)]);
        const siteResults = await crawlSites(sites, targetCodes);
        // The crawl can take minutes. Recheck row positions, values and formulas before writing.
        const latestWorkbook = useOAuth && autoWrite && !dryRun
          ? await readWorkbookViaSheetsApi(sites)
          : workbook;
        const plan = planCategoryLiveUpdates({ workbook: latestWorkbook, siteResults, statusSheetTitle });

        let writeMode = "preview-only";
        let writeNote = "";
        let writtenVerifiedCount = 0;
        let writeVerifyFailedCount = 0;

        if (dryRun) {
          writeMode = "preview-only";
          writeNote = `只读预览完成：发现 ${plan.stats.pendingWriteCount} 个空单元格可标记 Live（未执行写入）。`;
        } else if (!autoWrite) {
          writeMode = "preview-only";
          writeNote = `已禁用自动写入（EZVIZ_CATEGORY_LIVE_SYNC_WRITE=0）：发现 ${plan.stats.pendingWriteCount} 个空单元格可标记 Live。`;
        } else if (!useWebhook && !useOAuth) {
          writeMode = "preview-only";
          writeNote = `尚未配置写入通道（Google Apps Script Web App 或 Google OAuth）：已完成巡查并生成 ${plan.stats.pendingWriteCount} 条待写入 Live 清单。`;
        } else if (!plan.updates.length) {
          writeMode = "no-changes";
          writeNote = "所有可识别且已在分类页上架的产品均已标记 Live（或包含非空值/公式），本次无需写入。";
        } else {
          const applied = useWebhook
            ? await applyAndVerifyWritesViaWebhook(plan)
            : await applyAndVerifyWrites(plan);
          writtenVerifiedCount = applied.writtenVerifiedCount;
          writeVerifyFailedCount = applied.writeVerifyFailedCount;
          writeMode = writeVerifyFailedCount > 0 ? "written-with-warning" : "written";
          const viaLabel = useWebhook
            ? "Apps Script Web App（免 OAuth）"
            : (ga4Feature?.status?.()?.authMode === "service-account"
              ? "Google 服务账号（免登录 JWT）"
              : "Google OAuth Sheets API");
          writeNote = `已通过 ${viaLabel} 写入并回读通过 ${writtenVerifiedCount} 个单元格${writeVerifyFailedCount ? `，回读异常 ${writeVerifyFailedCount} 个` : ""}。国家分表 H 列更新后，Product Status 汇总表通过 XLOOKUP 自动联动。`;
        }

        const checkedAt = new Date(nowFn()).toISOString();
        const stats = {
          ...plan.stats,
          writtenVerifiedCount,
          writeVerifyFailedCount
        };
        const slimSiteResults = siteResults.map((entry) => ({
          site: entry.site,
          status: entry.status,
          error: entry.error,
          categoryCount: entry.categoryUrls.length,
          productCount: entry.products.length,
          categoryUrls: entry.categoryUrls,
          categoryErrors: entry.categoryErrors
        }));

        const fullResult = {
          spreadsheetId,
          spreadsheetUrl: buildSpreadsheetUrl(spreadsheetId, statusSheetGid),
          workbookSource: workbook.source,
          checkedAt,
          source,
          writeMode,
          writeNote,
          targetSites: plan.targetSites,
          stats,
          siteResults: slimSiteResults,
          actions: plan.actions,
          matrixRows: plan.matrixRows
        };

        let reportPath = state.lastReportPath || null;
        if (writeReport) {
          reportPath = writeCategoryLiveReport(fullResult, { outputDir });
        }

        const summaryResult = {
          spreadsheetId,
          spreadsheetUrl: fullResult.spreadsheetUrl,
          workbookSource: workbook.source,
          checkedAt,
          source,
          writeMode,
          writeNote,
          stats,
          siteResults: slimSiteResults,
          actions: plan.actions.slice(0, 300),
          totalActions: plan.actions.length
        };

        persist({
          lastFinishedAt: checkedAt,
          lastStatus: "completed",
          lastError: null,
          lastWriteMode: writeMode,
          lastWriteNote: writeNote,
          lastReportPath: reportPath,
          lastResult: summaryResult
        });
        return { result: summaryResult, reportPath, state: getState() };
      } catch (error) {
        const finishedAt = new Date(nowFn()).toISOString();
        const message = error?.message || String(error);
        persist({
          lastFinishedAt: finishedAt,
          lastStatus: "failed",
          lastError: message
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

  return {
    runSync,
    configureWebhook,
    getState,
    getLastReportPath: () => state.lastReportPath || null
  };
}

module.exports = {
  DEFAULT_STATUS_SHEET_GID,
  DEFAULT_STATUS_SHEET_TITLE,
  normalizeProductName,
  siteSlugFromUrl,
  isSameEzvizSite,
  isValidAppsScriptUrl,
  mapTabTitleToSiteCode,
  quoteSheetTitle,
  cellA1,
  japanProductNameVariants,
  matchKeysForSite,
  extractCategoryLinks,
  extractCategoryProducts,
  crawlSiteCategories,
  detectStatusSheetLayout,
  detectCountryTabLayout,
  planCategoryLiveUpdates,
  parseXlsxWorkbookForSync,
  writeCategoryLiveReport,
  createCategoryLiveSync
};
