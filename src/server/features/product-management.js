const {
  normalizeProductNameForMatch,
  productNameSearchVariants
} = require("./product-name-utils");
const { goodsIdFromEditorUrl, readProductBackendRecord } = require("./product-backend-record");

const INT_GOODS_COPY_URL = "https://shop.ezvizlife.com/goods/save-cite";
const INT_GOODS_CATEGORY_PRIORITY = ["WiFi Cameras", "For Home"];
const INT_GOODS_SOURCE_SITE_VALUE = "0";
const LEGACY_SHOP_HOSTNAME = "shop.ezvizlife.com";
const LEGACY_GOODS_INDEX_URL = "https://shop.ezvizlife.com/goods/index";
const NEW_GOODS_LIST_API = "https://sgpshop-api.ezvizlife.com/goods/get-goods-list";

function shopUrlForPage(_page, pathname) {
  return new URL(pathname, LEGACY_GOODS_INDEX_URL).href;
}

async function openLegacyProductIndex(page, options = {}) {
  const url = shopUrlForPage(page, "/goods/index");
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  if (!isShopProductIndexUrl(page.url()) || response?.status?.() >= 400) {
    throw new Error(`产品列表打开失败：${page.url()}，请检查商城后台登录状态。`);
  }
  await page.locator(".goods-item.ng-scope, .ant-list-items, tr, input[placeholder*='Product']")
    .first().waitFor({ timeout: 10000 }).catch(() => {
      throw new Error(`产品列表未加载：${page.url()}，请检查商城后台页面状态。`);
    });
  await page.waitForTimeout(options.settleMs ?? 1800);
}

function isShopProductIndexUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:"
      && /^(?:shop|new-shop|new-[a-z]{2,3}-shop)\.ezvizlife\.com$/i.test(url.hostname)
      && url.pathname === "/goods/index";
  } catch {
    return false;
  }
}

function isLegacyShopPath(rawUrl, pathName) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:"
      && url.hostname.toLowerCase() === LEGACY_SHOP_HOSTNAME
      && url.pathname === pathName;
  } catch {
    return false;
  }
}

function isLegacyShopUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" && url.hostname.toLowerCase() === LEGACY_SHOP_HOSTNAME;
  } catch {
    return false;
  }
}

function orderedIntGoodsCategories(options = []) {
  const usable = options
    .map((option) => ({ value: String(option.value ?? "").trim(), text: String(option.text || "").trim() }))
    .filter((option) => option.value
      && option.value !== "0"
      && !/^\?/.test(option.value)
      && Boolean(option.text)
      && !/^\u25c6/.test(option.text));
  const byName = new Map(usable.map((option) => [option.text.toLowerCase(), option]));
  const preferred = INT_GOODS_CATEGORY_PRIORITY
    .map((name) => byName.get(name.toLowerCase()))
    .filter(Boolean);
  const preferredValues = new Set(preferred.map((option) => option.value));
  return [...preferred, ...usable.filter((option) => !preferredValues.has(option.value))];
}

function createProductManagement({ logLine, normalizeBool }) {
  const productEditCache = new Map();
  const PRODUCT_EDIT_CACHE_TTL_MS = 15 * 60 * 1000;

  async function productCacheScope(page) {
    return page.evaluate(() => (
      document.querySelector("#username > a")?.textContent
      || document.querySelector('[class*="_username_"]')?.textContent
      || document.querySelector(".clearfix.login-bar")?.innerText
      || document.querySelector(".login-bar")?.innerText
      || ""
    )).catch(() => "").then((value) => value.replace(/\s+/g, " ").trim().toLowerCase());
  }

  function pruneProductEditCache(now = Date.now()) {
    for (const [key, entry] of productEditCache.entries()) {
      if (now - entry.cachedAt > PRODUCT_EDIT_CACHE_TTL_MS) productEditCache.delete(key);
    }
    while (productEditCache.size > 200) productEditCache.delete(productEditCache.keys().next().value);
  }

  async function openProductEditorByName(page, productName, logs, options = {}) {
    const targetName = String(productName || "").trim();
    if (!targetName) throw new Error("请填写产品名称。");
    pruneProductEditCache();
    const initialScope = await productCacheScope(page);
    const cacheKey = initialScope + "\n" + normalizeProductNameForMatch(targetName);
    const cached = initialScope ? productEditCache.get(cacheKey) : null;
    if (cached) {
      // Always reload the cached edit URL so callers that perform save -> readback
      // validate backend state instead of re-reading the mutated in-page Angular model.
      await page.goto(cached.editUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(1200);
      let cachedRecordValid = false;
      if (goodsIdFromEditorUrl(page.url()) && !/signin|login/i.test(page.url())) {
        cachedRecordValid = await readProductBackendRecord(page, { productName: targetName })
          .then(() => true).catch(() => false);
      }
      if (cachedRecordValid) {
        logLine(logs, "已复用产品编辑地址缓存：" + targetName);
        return { ...cached, editUrl: page.url(), cacheHit: true };
      }
      productEditCache.delete(cacheKey);
    }

    if (!isShopProductIndexUrl(page.url())) {
      await openLegacyProductIndex(page);
    }

    async function findAndClickEdit() {
      return page.evaluate(({ name, exactOnly }) => {
        const normalizeProductName = (value) => String(value || "")
          .normalize("NFKC")
          .replace(/\u207a/g, "+")
          .replace(/\s*([()])\s*/g, "$1")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        const normalized = normalizeProductName(name);
        const visible = (el) => Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
        const rows = [...document.querySelectorAll("tr, .goods-item.ng-scope, .ant-list-items .ant-card")].filter(visible);
        const exact = rows.find((row) => [...row.querySelectorAll("td, .goods-name, .product-name, [ng-bind*='name'], a, span, div")]
          .some((cell) => normalizeProductName(cell.innerText || cell.textContent || "") === normalized));
        const row = exact;
        if (!row) return { ok: false };
        const controls = [...row.querySelectorAll("a, button")].filter(visible);
        const edit = controls.find((el) => /^(edit|编辑)$/i.test((el.innerText || el.textContent || "").trim()))
          || controls.find((el) => /\/goods\/add\?id=|\/goods\/edit/i.test(el.getAttribute("href") || ""));
        if (!edit) return { ok: false, reason: "找到产品行，但没有找到 Edit 按钮。" };
        const href = edit.href || edit.getAttribute("href") || "";
        const primaryProductUrl = row.querySelector("td.lb > a[href], td.lb a[href]")?.href || "";
        const candidateUrls = [...row.querySelectorAll("a[href]")]
          .map((link) => link.href || link.getAttribute("href") || "")
          .filter((value) => value && !/\/goods\/(?:add|edit)|javascript:/i.test(value));
        edit.click();
        return {
          ok: true,
          href,
          productPageUrl: primaryProductUrl || candidateUrls[0] || "",
          candidateUrls: [...new Set(candidateUrls)],
          rowText: (row.innerText || "").trim().slice(0, 500)
        };
      }, { name: targetName, exactOnly: options.exactOnly === true });
    }

    let found = await findAndClickEdit();
    if (!found.ok) {
      const searchInput = page.locator(
        'input[placeholder*="Product Name"]:visible:not([readonly]), input[type="text"]:visible:not([readonly]), input[type="search"]:visible:not([readonly])'
      ).first();
      if (await searchInput.count()) {
        for (const searchName of productNameSearchVariants(targetName)) {
          await searchInput.fill(searchName);
          const searchButton = page.getByRole("button", { name: /^(Product Search|Search|查询|搜索)$/i }).first();
          if (await searchButton.count()) await searchButton.click();
          else await searchInput.press("Enter");
          await page.waitForTimeout(3500);
          found = await findAndClickEdit();
          if (found.ok) break;
        }
      }
    }
    if (!found.ok) {
      const suggestions = await page.evaluate(() => {
        const visible = (el) => Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
        const rows = [...document.querySelectorAll("tr, .goods-item.ng-scope, .ant-list-items .ant-card")]
          .filter(visible);
        const names = rows.map((row) => {
          const preferred = row.querySelector("td.lb > a, .goods-name, .product-name, [ng-bind*='name']");
          if (preferred) return (preferred.innerText || preferred.textContent || "").trim();
          const cells = [...row.querySelectorAll("td")].map((cell) => (cell.innerText || "").trim()).filter(Boolean);
          return cells.find((value) => !/^\d+$/.test(value) && value.length < 120) || "";
        }).filter(Boolean);
        return [...new Set(names)].slice(0, 12);
      }).catch(() => []);
      const suggestionText = suggestions.length ? `；当前搜索结果：${suggestions.join(" | ")}` : "";
      throw new Error("没有在产品列表中找到产品：" + targetName
        + (found.reason ? "；" + found.reason : "") + suggestionText);
    }
    await page.waitForTimeout(2500);
    if (goodsIdFromEditorUrl(page.url())) {
      await readProductBackendRecord(page, { productName: targetName });
    }
    logLine(logs, "已打开产品编辑页：" + targetName + " / " + page.url());
    const result = {
      productName: targetName,
      editUrl: page.url(),
      productPageUrl: found.productPageUrl || "",
      candidateUrls: found.candidateUrls || [],
      rowText: found.rowText || "",
      cacheHit: false,
      cachedAt: Date.now()
    };
    const resolvedScope = await productCacheScope(page);
    if (resolvedScope) {
      productEditCache.set(resolvedScope + "\n" + normalizeProductNameForMatch(targetName), result);
    }
    return result;
  }

  async function productExistsInCurrentSite(page, productName, logs) {
    const targetName = String(productName || "").trim();
    if (!targetName) throw new Error("请填写产品名称。");
    await openLegacyProductIndex(page);

    async function findExactProduct() {
      return page.evaluate((name) => {
        const normalizeProductName = (value) => String(value || "")
          .normalize("NFKC")
          .replace(/\u207a/g, "+")
          .replace(/\s*([()])\s*/g, "$1")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        const normalized = normalizeProductName(name);
        const visible = (el) => Boolean(
          el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length)
        );
        const rows = [...document.querySelectorAll("tr, .goods-item.ng-scope, .ant-list-items .ant-card")].filter(visible);
        const row = rows.find((candidate) =>
          [...candidate.querySelectorAll("td, .goods-name, .product-name, [ng-bind*='name'], a, span, div")]
            .some((cell) => (cell.innerText || cell.textContent || "")
              && normalizeProductName(cell.innerText || cell.textContent || "") === normalized)
        );
        return row ? { exists: true, rowText: (row.innerText || "").trim().slice(0, 500) } : { exists: false };
      }, targetName);
    }

    let result = await findExactProduct();
    if (!result.exists) {
      const searchInput = page.locator(
        'input[placeholder*="Product Name"]:visible:not([readonly]), input[type="text"]:visible:not([readonly]), input[type="search"]:visible:not([readonly])'
      ).first();
      if (await searchInput.count()) {
        for (const searchName of productNameSearchVariants(targetName)) {
          await searchInput.fill(searchName);
          const searchButton = page.getByRole("button", { name: /^(Product Search|Search|查询|搜索)$/i }).first();
          if (await searchButton.count()) await searchButton.click();
          else await searchInput.press("Enter");
          await page.waitForTimeout(3500);
          result = await findExactProduct();
          if (result.exists) break;
        }
      }
    }
    logLine(logs, `${targetName} 在当前站点${result.exists ? "已存在" : "不存在"}。`);
    return { ...result, productName: targetName };
  }

  async function inspectCurrentSiteProducts(page) {
    await openLegacyProductIndex(page, { settleMs: 1800 });
    if (/^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/index\/?(?:\?|$)/i.test(page.url())) {
      const products = [];
      const pageSize = 100;
      let fieldKeys = [];
      for (let pageNumber = 1; pageNumber <= 500; pageNumber += 1) {
        const response = await page.request.post(NEW_GOODS_LIST_API, {
          data: { page: pageNumber, pageSize }, timeout: 60000
        });
        const result = await response.json().catch(() => null);
        if (!response.ok() || Number(result?.code) !== 200 || !Array.isArray(result?.data)) {
          throw new Error(`产品列表接口读取失败（HTTP ${response.status()}）。`);
        }
        if (!fieldKeys.length && result.data[0]) fieldKeys = Object.keys(result.data[0]);
        for (const item of result.data) {
          const firstValue = (...keys) => keys.map((key) => item?.[key]).find((value) => value !== undefined && value !== null && value !== "");
          products.push({
            goodsId: String(firstValue("goodsId", "goods_id", "id") || ""),
            name: String(firstValue("name", "goodsName", "goods_name", "title") || ""),
            createTime: String(firstValue("createTime", "create_time", "createdAt", "created_at", "addTime", "add_time") || ""),
            updateTime: String(firstValue("updateTime", "update_time", "updatedAt", "updated_at") || ""),
            isOnsale: firstValue("isOnsale", "is_onsale", "onSale", "status") ?? null,
            url: String(firstValue("url", "link", "productUrl", "product_url") || "")
          });
        }
        const total = Number(result.meta?.total);
        if (!result.data.length || (Number.isFinite(total) && products.length >= total) || result.data.length < pageSize) break;
      }
      return { source: "new-goods-list-api", currentUrl: page.url(), fieldKeys, products };
    }

    const products = [];
    const seenPages = new Set();
    for (let pageNumber = 0; pageNumber < 500; pageNumber += 1) {
      const snapshot = await page.evaluate(() => {
        const visible = (element) => Boolean(element && (element.offsetWidth || element.offsetHeight || element.getClientRects().length));
        const rows = [...document.querySelectorAll("tr, .goods-item.ng-scope")].filter(visible);
        const items = rows.map((row) => {
          const scope = window.angular && window.angular.element(row).scope();
          const good = scope?.good || scope?.item || scope?.goods || null;
          const edit = [...row.querySelectorAll("a[href]")].find((link) => /\/goods\/(?:add\?id=|edit)/i.test(link.getAttribute("href") || ""));
          const nameCell = row.querySelector("td.lb, .goods-name, .product-name, [ng-bind*='name']");
          if (!edit && !good) return null;
          return {
            goodsId: String(good?.goods_id ?? good?.goodsId ?? ""),
            name: String(good?.name ?? good?.goods_name ?? nameCell?.textContent ?? "").trim(),
            createTime: String(good?.create_time ?? good?.createTime ?? ""),
            updateTime: String(good?.update_time ?? good?.updateTime ?? ""),
            isOnsale: good?.is_onsale ?? good?.isOnsale ?? null,
            url: String(good?.url ?? ""),
            editUrl: edit?.href || ""
          };
        }).filter(Boolean);
        const next = [...document.querySelectorAll("a,button")].find((element) => {
          const text = (element.textContent || "").trim();
          const marker = `${element.className || ""} ${element.getAttribute("aria-label") || ""}`;
          return visible(element) && (/^(next|下一页|›|»|>)$/i.test(text) || /\bnext\b/i.test(marker));
        });
        const disabled = !next || next.disabled || next.getAttribute("aria-disabled") === "true" || /disabled/.test(next.className || "");
        return { items, signature: items.map((item) => item.goodsId + ":" + item.name).join("|"), hasNext: !disabled };
      });
      if (!snapshot.signature || seenPages.has(snapshot.signature)) break;
      seenPages.add(snapshot.signature);
      products.push(...snapshot.items);
      if (!snapshot.hasNext) break;
      await page.evaluate(() => {
        const visible = (element) => Boolean(element && (element.offsetWidth || element.offsetHeight || element.getClientRects().length));
        const next = [...document.querySelectorAll("a,button")].find((element) => {
          const text = (element.textContent || "").trim();
          const marker = `${element.className || ""} ${element.getAttribute("aria-label") || ""}`;
          return visible(element) && (/^(next|下一页|›|»|>)$/i.test(text) || /\bnext\b/i.test(marker));
        });
        next?.click();
      });
      await page.waitForTimeout(1200);
    }
    return { source: "legacy-goods-page", currentUrl: page.url(), fieldKeys: [], products };
  }

  async function openFirstProductEditPage(page, logs) {
    await openLegacyProductIndex(page, { settleMs: 3000 });
    const clicked = await page.evaluate(() => {
      const candidates = [...document.querySelectorAll("a, button")].filter((el) => {
        const text = (el.innerText || el.textContent || "").trim();
        const href = el.getAttribute("href") || "";
        const visible = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        return visible && (
          /^edit$/i.test(text)
          || /编辑/.test(text)
          || /\/goods\/(edit|update|view|save|detail)/i.test(href)
        );
      });
      const target = candidates.find((el) => {
        const row = el.closest("tr");
        return row && row.innerText.trim();
      }) || candidates[0];
      if (!target) return { ok: false, reason: "没有找到产品编辑入口" };
      const href = target.getAttribute("href") || "";
      target.click();
      return { ok: true, text: (target.innerText || target.textContent || "").trim(), href };
    });
    if (!clicked.ok) throw new Error(clicked.reason || "没有找到产品编辑入口");
    logLine(logs, "已点击第一条产品编辑入口：" + JSON.stringify(clicked));
    await page.waitForTimeout(5000);
    return page.url();
  }

  async function inspectIntGoodsCopyPage(page) {
    return page.evaluate(() => {
      const complete = document.querySelector("a.new.link-btn, button.new.link-btn");
      const firstCopy = document.querySelector(".pro-list-ul .pro-list-li .link-btn.pro-list-link");
      const productItems = [...document.querySelectorAll(".pro-list-ul .pro-list-li")];
      return {
      url: location.href,
      selects: [...document.querySelectorAll("select")].map((el, index) => ({
        index,
        name: el.name,
        id: el.id,
        className: el.className,
        value: el.value,
        options: [...el.options].map((option) => ({ value: option.value, text: option.textContent.trim() }))
      })),
      buttons: [...document.querySelectorAll("button, a, input[type=button], input[type=submit]")]
        .filter((el) => el.offsetWidth || el.offsetHeight || el.getClientRects().length)
        .map((el, index) => ({ index, tag: el.tagName, text: (el.innerText || el.value || el.textContent || "").trim(), className: el.className, href: el.getAttribute("href") || "" }))
        .filter((item) => /copy|complete|cp8|goods/i.test(item.text + " " + item.className + " " + item.href)),
      cp8Text: [...document.querySelectorAll("body *")]
        .filter((el) => /\bCP8\b/i.test((el.innerText || el.textContent || "").trim()) && el.children.length < 8)
        .slice(0, 20)
        .map((el) => ({ tag: el.tagName, text: (el.innerText || el.textContent || "").trim().slice(0, 500), className: el.className })),
      products: productItems.map((item) => {
        const title = item.querySelector("p.pro-list-title");
        const copy = item.querySelector(".link-btn.pro-list-link");
        const good = window.angular && window.angular.element(item).scope()?.good;
        const sourceFields = [];
        const collect = (value, fieldPath, depth = 0) => {
          if (sourceFields.length >= 80 || depth > 4 || value == null) return;
          if (["string", "number", "boolean"].includes(typeof value)) {
            const text = String(value);
            if (/spec|detail|image|img|pic|summary|description/i.test(fieldPath)
              || /<img\b|https?:\/\//i.test(text)) {
              sourceFields.push({ path: fieldPath, value: text.slice(0, 1000) });
            }
            return;
          }
          if (Array.isArray(value)) {
            value.slice(0, 20).forEach((entry, index) => collect(entry, `${fieldPath}[${index}]`, depth + 1));
            return;
          }
          if (typeof value === "object") {
            Object.entries(value).slice(0, 80).forEach(([key, entry]) =>
              collect(entry, fieldPath ? `${fieldPath}.${key}` : key, depth + 1));
          }
        };
        collect(good, "good");
        return {
          name: (title?.innerText || title?.textContent || "").trim(),
          goodsId: good?.goods_id == null ? "" : String(good.goods_id),
          bn: good?.bn == null ? "" : String(good.bn),
          goodsType: good?.goods_type == null ? "" : String(good.goods_type),
          isOnsale: good?.is_onsale == null ? null : Number(good.is_onsale),
          isSearchable: good?.isSearchable ?? good?.is_searchable ?? null,
          createTime: good?.create_time == null ? "" : String(good.create_time),
          url: good?.url == null ? "" : String(good.url),
          itemNgRepeat: item.getAttribute("ng-repeat") || "",
          copyNgClick: copy?.getAttribute("ng-click") || "",
          copyHref: copy?.getAttribute("href") || "",
          modelKeys: good ? Object.keys(good) : [],
          sourceFields
        };
      }),
      actionBindings: {
        complete: complete ? {
          text: (complete.innerText || complete.textContent || "").trim(),
          ngClick: complete.getAttribute("ng-click") || "",
          href: complete.getAttribute("href") || ""
        } : null,
        firstCopy: firstCopy ? {
          text: (firstCopy.innerText || firstCopy.textContent || "").trim(),
          ngClick: firstCopy.getAttribute("ng-click") || "",
          href: firstCopy.getAttribute("href") || ""
        } : null
      }
    };
    });
  }

  async function copyIntGoodsProduct(page, productName, logs) {
    const normalized = String(productName || "").trim();
    if (!normalized) throw new Error("Product name is required.");
    const items = page.locator("li.pro-list-li");
    let exactItem = null;
    for (let index = 0; index < await items.count(); index += 1) {
      const candidate = items.nth(index);
      const title = await candidate.locator("p.pro-list-title").first().innerText().catch(() => "");
      if (normalizeProductNameForMatch(title) === normalizeProductNameForMatch(normalized)) {
        exactItem = candidate;
        break;
      }
    }
    if (!exactItem) throw new Error("Product not found in selected category: " + normalized);
    const title = (await exactItem.locator("p.pro-list-title").first().innerText()).trim();
    if (normalizeProductNameForMatch(title) !== normalizeProductNameForMatch(normalized)) {
      throw new Error("Product verification failed: " + title);
    }
    const copyButton = exactItem.getByText(/^Copy$/i).first();
    if (!(await copyButton.count())) throw new Error("Copy button not found for " + title);
    await copyButton.click();
    await page.waitForTimeout(800);
    logLine(logs, "Selected product for copy: " + title);

    const captured = [];
    const onResponse = async (response) => {
      const request = response.request();
      if (!["POST", "PUT", "PATCH"].includes(request.method())) return;
      if (!/ezvizlife\.com/i.test(request.url())) return;
      captured.push({ method: request.method(), url: request.url(), status: response.status() });
    };
    page.on("response", onResponse);
    try {
      const completeButton = page.getByText(/^Complete$/i).first();
      if (!(await completeButton.count())) throw new Error("Complete button not found.");
      await completeButton.click();
      await page.waitForTimeout(2500);
    } finally {
      page.off("response", onResponse);
    }
    logLine(logs, "Completed product copy: " + title);
    return { productName: title, url: page.url(), requests: captured };
  }

  async function findIntGoodsProduct(page, productName, logs) {
    const normalized = String(productName || "").trim();
    if (!normalized) throw new Error("Product name is required.");
    const primaryDiagnosticToken = normalized.split(/\s+/)[0].toLowerCase();
    const baseDiagnosticToken = /\d[a-z]+$/i.test(primaryDiagnosticToken)
      ? primaryDiagnosticToken.replace(/[a-z]+$/i, "")
      : primaryDiagnosticToken;
    const diagnosticTokens = [...new Set([primaryDiagnosticToken, baseDiagnosticToken])]
      .filter((token) => token.length >= 3);
    const nearMatches = [];
    const sourceSiteSelect = page.locator("select.form-control").nth(0);
    await sourceSiteSelect.waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
    if (!(await sourceSiteSelect.count())) throw new Error("International source-site selector was not found.");
    await page.waitForFunction(() => {
      const select = document.querySelectorAll("select.form-control")[0];
      return Boolean(select && [...select.options].some((o) => o.value === "0"));
    }, null, { timeout: 15000 }).catch(() => {});
    if (await sourceSiteSelect.inputValue() !== INT_GOODS_SOURCE_SITE_VALUE) {
      await sourceSiteSelect.selectOption(INT_GOODS_SOURCE_SITE_VALUE);
      await page.waitForTimeout(300);
    }
    const sourceSiteText = await sourceSiteSelect.locator(
      `option[value="${INT_GOODS_SOURCE_SITE_VALUE}"]`
    ).first().innerText().catch(() => "International");
    logLine(logs, `Copy source fixed to ${sourceSiteText.trim() || "International"}.`);

    const categorySelect = page.locator("select.form-control").nth(1);
    await categorySelect.waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
    if (!(await categorySelect.count())) throw new Error("Product category selector was not found.");
    await page.waitForFunction(() => {
      const select = document.querySelectorAll("select.form-control")[1];
      if (!select) return false;
      const usable = [...select.options].filter((option) => {
        const value = String(option.value ?? "").trim();
        const text = String(option.textContent || "").trim();
        return value && value !== "0" && !/^\?/.test(value) && Boolean(text) && !/^\u25c6/.test(text);
      });
      return usable.length >= 2;
    }, null, { timeout: 15000 }).catch(() => {});
    const options = await categorySelect.locator("option").evaluateAll((items) => items.map((option) => ({
      value: option.value,
      text: (option.textContent || "").trim()
    })));
    const categories = orderedIntGoodsCategories(options);
    if (!categories.length) {
      throw new Error("国际产品分类列表尚未加载完成，请稍后重试。");
    }

    for (const category of categories) {
      const previousSignature = await page.locator(
        ".pro-list-ul li.pro-list-li p.pro-list-title"
      ).allInnerTexts().then((titles) => titles.map((title) => title.trim()).join("\n"))
        .catch(() => "");
      await categorySelect.selectOption(category.value);
      await page.waitForFunction(({ categoryValue, oldSignature }) => {
        const selects = [...document.querySelectorAll("select.form-control")];
        const titles = [...document.querySelectorAll(
          ".pro-list-ul li.pro-list-li p.pro-list-title"
        )].map((element) => (element.textContent || "").trim()).filter(Boolean);
        return selects[1]?.value === categoryValue
          && titles.length > 0
          && titles.join("\n") !== oldSignature;
      }, { categoryValue: String(category.value), oldSignature: previousSignature }, {
        timeout: 8000
      }).catch(() => {});
      await page.waitForTimeout(250);
      const categoryTitles = await page.locator(".pro-list-ul li.pro-list-li p.pro-list-title")
        .allInnerTexts().catch(() => []);
      categoryTitles.forEach((title) => {
        const cleaned = String(title || "").trim();
        if (cleaned && diagnosticTokens.some((token) => cleaned.toLowerCase().includes(token))) {
          nearMatches.push(`${category.text}: ${cleaned}`);
        }
      });
      const listedProducts = await page.locator(".pro-list-ul li.pro-list-li").evaluateAll((elements) =>
        elements.map((element) => {
          const title = (element.querySelector("p.pro-list-title")?.textContent || "").trim();
          const scope = window.angular && window.angular.element(element).scope();
          const good = scope?.good || null;
          return {
            title,
            goodsId: good?.goods_id == null ? "" : String(good.goods_id),
            brief: good?.brief == null ? "" : String(good.brief),
            imageUrl: good?.image_url == null ? "" : String(good.image_url)
          };
        })
      );
      for (const product of listedProducts) {
        const title = product.title;
        if (normalizeProductNameForMatch(title)
          !== normalizeProductNameForMatch(normalized)) continue;
        if (!product.goodsId) {
          throw new Error("Product was found but goods_id is missing: " + title);
        }
        logLine(logs, `Found ${title} in ${category.text}, goods_id=${product.goodsId}.`);
        return {
          productName: title,
          category,
          goodsId: product.goodsId,
          brief: product.brief,
          imageUrl: product.imageUrl
        };
      }
    }
    throw new Error(
      `Product not found after checking ${categories.length} categories: ${normalized}`
      + (nearMatches.length
        ? `; similar products: ${[...new Set(nearMatches)].slice(0, 20).join(" | ")}`
        : "")
    );
  }

  async function copyIntGoodsProductDirect(page, productName, logs, verifiedSource = null) {
    const product = verifiedSource?.goodsId
      && normalizeProductNameForMatch(verifiedSource.productName)
        === normalizeProductNameForMatch(productName)
      ? verifiedSource
      : await findIntGoodsProduct(page, productName, logs);
    const requestUrl = shopUrlForPage(page, "/goods/save-cite");
    const response = await page.request.post(requestUrl, {
      form: { cite: "", copy: product.goodsId + "," },
      headers: { "x-requested-with": "XMLHttpRequest" },
      timeout: 60000
    });
    const responseText = await response.text();
    let result = null;
    try { result = JSON.parse(responseText); } catch {}
    if (!response.ok() || !result?.status) {
      throw new Error(
        `Direct product copy failed (${response.status()}): `
        + (result?.msg || responseText.slice(0, 500) || "empty response")
      );
    }
    logLine(logs, `Direct product copy completed: ${product.productName} / ${product.category.text}.`);
    return {
      strategy: "direct-request",
      productName: product.productName,
      goodsId: product.goodsId,
      category: product.category,
      request: { method: "POST", url: requestUrl, status: response.status() },
      result: {
        status: result.status,
        msg: result.msg || "",
        redirect: result.redirect || ""
      }
    };
  }

  async function openProductAdditionalInformation(page, logs) {
    if (/^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/edit\/\d+/i.test(page.url())) {
      const tab = page.getByRole("tab", { name: /^Additional Information$/i });
      if (!(await tab.count())) throw new Error("没有找到 Additional Information");
      await tab.click();
      await page.waitForTimeout(1200);
      const active = await tab.getAttribute("aria-selected");
      if (active !== "true") throw new Error("Additional Information tab did not switch in new shop editor.");
      logLine(logs, "已进入新版 Additional Information。 ");
      return page.url();
    }
    const clicked = await page.evaluate(() => {
      const candidates = [...document.querySelectorAll('ul.nav-tabs a[role="tab"], a[ng-click]')].filter((el) => {
        const text = (el.innerText || el.textContent || "").trim();
        const visible = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        return visible && /^additional information$/i.test(text);
      });
      const target = candidates[0];
      if (!target) return { ok: false, reason: "没有找到 Additional information" };
      target.scrollIntoView({ block: "center", inline: "center" });
      target.click();
      return {
        ok: true,
        text: (target.innerText || target.textContent || "").trim(),
        ngClick: target.getAttribute("ng-click") || "",
        controls: target.getAttribute("aria-controls") || ""
      };
    });
    if (!clicked.ok) throw new Error(clicked.reason || "没有找到 Additional information");
    logLine(logs, "已进入 Additional information：" + JSON.stringify(clicked));
    await page.waitForTimeout(1200);
    let active = await page.evaluate(() => {
      const pane = document.querySelector(".tab-content .tab-pane.active");
      return { id: pane?.id || "", text: (pane?.innerText || "").trim().slice(0, 300) };
    }).catch(() => ({ id: "", text: "" }));
    if (active.id !== "replenish") {
      await page.evaluate(() => {
        const anchor = [...document.querySelectorAll('ul.nav-tabs a[role="tab"], a[ng-click]')]
          .find((el) => /^additional information$/i.test((el.innerText || el.textContent || "").trim()));
        if (!anchor) return;
        if (window.angular) {
          const scope = window.angular.element(anchor).scope();
          const vm = scope?.vm || scope?.$parent?.vm;
          if (vm?.tabNav?.moveTo) {
            vm.tabNav.moveTo(7);
            (scope.$root || scope).$applyAsync?.();
          }
        }
        anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
      }).catch(() => {});
      await page.waitForTimeout(1500);
      active = await page.evaluate(() => {
        const pane = document.querySelector(".tab-content .tab-pane.active");
        return { id: pane?.id || "", text: (pane?.innerText || "").trim().slice(0, 300) };
      }).catch(() => ({ id: "", text: "" }));
    }
    logLine(logs, "Additional Information active panel: " + JSON.stringify(active));
    if (active.id !== "replenish") {
      throw new Error("Additional Information tab did not switch, current panel: " + (active.id || "unknown"));
    }
    return page.url();
  }

  async function clickTextInProductEditor(page, textPattern, label, logs) {
    const clicked = await page.evaluate(({ source, flags, label }) => {
      const pattern = new RegExp(source, flags);
      const candidates = [...document.querySelectorAll("a, button, li, span, div")].filter((el) => {
        const text = (el.innerText || el.textContent || "").trim();
        const visible = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        return visible && pattern.test(text);
      });
      const target = candidates[0];
      if (!target) return { ok: false, reason: "没有找到 " + label };
      target.click();
      return { ok: true, text: (target.innerText || target.textContent || "").trim() };
    }, { source: textPattern.source, flags: textPattern.flags, label });
    if (!clicked.ok) throw new Error(clicked.reason || ("没有找到 " + label));
    logLine(logs, "已点击 " + label + "：" + JSON.stringify(clicked));
    await page.waitForTimeout(1500);
    return clicked;
  }

  async function probeProductWhereToBuySettings(page, logs, options = {}) {
    const captured = [];
    const onRequest = (request) => {
      const url = request.url();
      if (!/shop\.ezvizlife\.com|sgpshop-api\.ezvizlife\.com|whereToBuy|goods|buy/i.test(url)) return;
      captured.push({
        type: "request",
        method: request.method(),
        url,
        postData: request.postData() || ""
      });
    };
    const onResponse = (response) => {
      const url = response.url();
      if (!/shop\.ezvizlife\.com|sgpshop-api\.ezvizlife\.com|whereToBuy|goods|buy/i.test(url)) return;
      captured.push({
        type: "response",
        status: response.status(),
        url
      });
    };

    page.on("request", onRequest);
    page.on("response", onResponse);
    try {
      await openProductAdditionalInformation(page, logs);
      if (/^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/edit\/\d+/i.test(page.url())) {
        const fields = await page.evaluate(() => [...document.querySelectorAll(
          '#rc-tabs-0-panel-additional input, [role="tabpanel"][aria-hidden="false"] input'
        )].map((input) => {
          const item = input.closest('.ant-form-item');
          const label = item?.querySelector('label')?.textContent?.trim() || "";
          return { id: input.id, name: input.getAttribute('name') || "", label, placeholder: input.getAttribute('placeholder') || "", value: input.value || "", visible: Boolean(input.offsetWidth || input.offsetHeight || input.getClientRects().length) };
        }));
        let modifyWhereToBuy = null;
        if (normalizeBool(options.clickComplete)) {
          const responsePromise = page.waitForResponse((response) =>
            /\/goods\/modify$/i.test(response.url()) && response.request().method() === "POST", {
            timeout: 60000
          });
          await page.getByRole("button", { name: /^Submit$/i }).click();
          await responsePromise;
          const modifyRequest = [...captured].reverse().find((item) =>
            item.type === "request" && /\/goods\/modify$/i.test(item.url) && item.postData
          );
          if (modifyRequest?.postData) {
            try { modifyWhereToBuy = JSON.parse(modifyRequest.postData)?.whereToBuy || null; } catch {}
          }
        }
        return {
          currentUrl: page.url(),
          captured: captured.map(({ postData, ...item }) => item),
          fields,
          modifyWhereToBuy,
          visibleText: await visibleTextSafe(page, 2500)
        };
      }
      await clickTextInProductEditor(page, /wheretobuy\s*settings/i, "WhereToBuy Settings", logs);
      await page.waitForTimeout(3000);

      if (normalizeBool(options.clickComplete)) {
        await clickTextInProductEditor(page, /^complete$/i, "Complete", logs);
        await page.waitForTimeout(4000);
      }

      const visibleText = await visibleTextSafe(page, 2500);
      return {
        currentUrl: page.url(),
        captured,
        visibleText
      };
    } finally {
      page.off("request", onRequest);
      page.off("response", onResponse);
    }
  }

  async function visibleTextSafe(page, limit = 1200) {
    return page.evaluate((max) => document.body.innerText.slice(0, max), limit).catch(() => "");
  }

  async function productEditorKeywordSnapshot(page) {
    return page.evaluate(() => {
      const keyword = /buy|where|purchase|setting|shop|store|additional|product title/i;
      return [...document.querySelectorAll("a, button, li, span, label, div, input, textarea")]
        .map((el) => ({
          tag: el.tagName,
          text: (el.innerText || el.textContent || el.getAttribute("placeholder") || el.value || "").trim(),
          id: el.id || "",
          name: el.getAttribute("name") || "",
          cls: String(el.className || ""),
          href: el.getAttribute("href") || "",
          role: el.getAttribute("role") || "",
          onclick: el.getAttribute("onclick") || "",
          dataToggle: el.getAttribute("data-toggle") || "",
          dataTarget: el.getAttribute("data-target") || "",
          ngClick: el.getAttribute("ng-click") || "",
          parentTag: el.parentElement?.tagName || "",
          parentCls: String(el.parentElement?.className || ""),
          parentText: (el.parentElement?.innerText || "").trim().slice(0, 160),
          outerHTML: el.outerHTML.slice(0, 500),
          visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
        }))
        .filter((item) => item.visible && keyword.test([item.text, item.id, item.name, item.cls, item.href].join(" ")))
        .slice(0, 120);
    }).catch(() => []);
  }

  return {
    openFirstEdit: openFirstProductEditPage, inspectCopyPage: inspectIntGoodsCopyPage,
    openByName: openProductEditorByName,
    copy: copyIntGoodsProductDirect, copyViaUi: copyIntGoodsProduct,
    findIntGoodsProduct, existsInCurrentSite: productExistsInCurrentSite,
    inspectCurrentSiteProducts,
    openAdditionalInformation: openProductAdditionalInformation,
    clickText: clickTextInProductEditor, probeWhereToBuySettings: probeProductWhereToBuySettings,
    keywordSnapshot: productEditorKeywordSnapshot,
    visibleText: visibleTextSafe
  };
}

module.exports = {
  INT_GOODS_COPY_URL,
  INT_GOODS_CATEGORY_PRIORITY,
  INT_GOODS_SOURCE_SITE_VALUE,
  LEGACY_GOODS_INDEX_URL,
  isShopProductIndexUrl,
  isLegacyShopPath,
  isLegacyShopUrl,
  shopUrlForPage,
  orderedIntGoodsCategories,
  normalizeProductNameForMatch,
  productNameSearchVariants,
  createProductManagement
};
