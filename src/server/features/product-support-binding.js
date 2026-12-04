const SUPPORT_INDEX_URL = "https://shop.ezvizlife.com/support/index";
const SUPPORT_PAGE_SIZE = 20;

function normalize(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
}

function supportProductMatchKey(value) {
  return normalize(value)
    .normalize("NFKC")
    .replace(/[\u207a＋]/g, "+")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]+/gu, "");
}

function exactProductMatches(products, productName) {
  const key = supportProductMatchKey(productName);
  if (!key) return [];
  return (products || []).filter((item) => supportProductMatchKey(item?.name) === key);
}

function planProductSupportBinding(catalog, productName, targetProductName = productName) {
  const candidates = exactProductMatches(catalog?.supportProducts, productName);
  const localProducts = exactProductMatches(catalog?.localProducts, targetProductName);
  if (!candidates.length) {
    return {
      status: "support-product-not-found",
      productName,
      targetProductName,
      message: `Support Center 中没有精确匹配产品：${productName}`
    };
  }
  if (candidates.length > 1) {
    return {
      status: "ambiguous-support-product",
      productName,
      targetProductName,
      candidates: candidates.map((item) => ({ goodsId: String(item.goods_id), name: item.name })),
      message: `Support Center 中有 ${candidates.length} 个同名产品，已停止自动绑定。`
    };
  }
  if (localProducts.length > 1) {
    return {
      status: "ambiguous-local-product",
      productName,
      targetProductName,
      candidates: localProducts.map((item) => ({ goodsId: String(item.goods_id), name: item.name })),
      message: `目标站 Product Support 中有 ${localProducts.length} 个同名商城产品，已停止自动绑定。`
    };
  }
  const supportProduct = candidates[0];
  const localProduct = localProducts[0] || null;
  const supportGoodsId = String(supportProduct.goods_id || "");
  const currentSupportGoodsId = String(localProduct?.inter_goods_id || "");
  return {
    status: localProduct && currentSupportGoodsId === supportGoodsId ? "no-change" : "ready",
    productName,
    targetProductName,
    targetExists: Boolean(localProduct),
    goodsId: String(localProduct?.goods_id || ""),
    supportGoodsId,
    supportProductName: supportProduct.name,
    currentSupportGoodsId,
    message: localProduct
      ? (currentSupportGoodsId === supportGoodsId
          ? "Product Support 已绑定到正确产品。"
          : `将绑定到 ${supportProduct.name} | ${supportGoodsId}。`)
      : `产品上架后将绑定到 ${supportProduct.name} | ${supportGoodsId}。`
  };
}

function productSupportBindingEnabled(body) {
  return ["1", "true", "on"].includes(normalize(body?.bindProductSupport).toLowerCase());
}

function createProductSupportBindingFeature({ logLine = () => {} } = {}) {
  async function openSupportPage(page) {
    await page.goto(SUPPORT_INDEX_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(800);
    if (!/^https:\/\/shop\.ezvizlife\.com\/support\/index(?:[?#]|$)/i.test(page.url())) {
      throw new Error(`Product Support 页面打开失败：${page.url()}`);
    }
  }

  async function requestCatalog(page) {
    return page.evaluate(async () => {
      async function readJson(url) {
        const response = await fetch(url, {
          headers: { "x-requested-with": "XMLHttpRequest" },
          credentials: "include"
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.status || !Array.isArray(result?.data?.data)) {
          throw new Error(result?.msg || `HTTP ${response.status}`);
        }
        return result.data.data;
      }
      const [localProducts, supportProducts] = await Promise.all([
        readJson("/support/goods-list?page=1&page_size=1000"),
        readJson("/support/inter-goods-list")
      ]);
      return { localProducts, supportProducts };
    });
  }

  async function catalog(page, cache, cacheKey) {
    if (cache?.has(cacheKey)) return cache.get(cacheKey);
    await openSupportPage(page);
    const value = await requestCatalog(page);
    cache?.set(cacheKey, value);
    return value;
  }

  async function plan(page, { productName, targetProductName = productName, cache, cacheKey = "default" }) {
    const current = await catalog(page, cache, cacheKey);
    return planProductSupportBinding(current, productName, targetProductName);
  }

  async function bind(page, { productName, targetProductName = productName, logs = [] }) {
    await openSupportPage(page);
    const initialCatalog = await requestCatalog(page);
    const initialPlan = planProductSupportBinding(initialCatalog, productName, targetProductName);
    if (initialPlan.status !== "ready") return initialPlan;
    if (!initialPlan.targetExists) {
      throw new Error(`产品上架后仍未在 Product Support 列表找到：${targetProductName}`);
    }
    const localIndex = initialCatalog.localProducts.findIndex((item) =>
      String(item.goods_id) === initialPlan.goodsId);
    if (localIndex < 0) throw new Error(`Product Support 列表缺少 Goods ID ${initialPlan.goodsId}。`);
    const pageNumber = Math.floor(localIndex / SUPPORT_PAGE_SIZE) + 1;
    const save = await page.evaluate(async ({ pageNumber, pageSize, goodsId, supportGoodsId }) => {
      async function readJson(url, options) {
        const { headers = {}, ...requestOptions } = options || {};
        const response = await fetch(url, {
          credentials: "include",
          ...requestOptions,
          headers: { "x-requested-with": "XMLHttpRequest", ...headers }
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.status) {
          throw new Error(result?.msg || `HTTP ${response.status}`);
        }
        return result;
      }
      const pageResult = await readJson(
        `/support/goods-list?page=${pageNumber}&page_size=${pageSize}`
      );
      const rows = pageResult.data?.data || [];
      const target = rows.find((item) => String(item.goods_id) === goodsId);
      if (!target) throw new Error(`当前分页没有 Goods ID ${goodsId}`);
      target.inter_goods_id = Number(supportGoodsId);
      const body = new URLSearchParams();
      rows.forEach((item, index) => {
        body.append(`data[${index}][goods_id]`, String(item.goods_id));
        body.append(`data[${index}][inter_goods_id]`, item.inter_goods_id == null ? "" : String(item.inter_goods_id));
      });
      await readJson("/support/edit-config", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: body.toString()
      });
      const readback = await readJson(
        `/support/goods-list?page=${pageNumber}&page_size=${pageSize}`
      );
      const saved = (readback.data?.data || []).find((item) => String(item.goods_id) === goodsId);
      return {
        goodsId,
        supportGoodsId,
        readbackSupportGoodsId: String(saved?.inter_goods_id || "")
      };
    }, {
      pageNumber,
      pageSize: SUPPORT_PAGE_SIZE,
      goodsId: initialPlan.goodsId,
      supportGoodsId: initialPlan.supportGoodsId
    });
    if (save.readbackSupportGoodsId !== initialPlan.supportGoodsId) {
      throw new Error(
        `Product Support 保存后回读不一致：期望 ${initialPlan.supportGoodsId}，实际 ${save.readbackSupportGoodsId || "空"}`
      );
    }
    logLine(logs, `Product Support 已绑定：${targetProductName} → ${initialPlan.supportProductName} | ${initialPlan.supportGoodsId}`);
    return { ...initialPlan, status: "completed", readback: save };
  }

  return { plan, bind, requestCatalog };
}

module.exports = {
  SUPPORT_INDEX_URL,
  SUPPORT_PAGE_SIZE,
  supportProductMatchKey,
  exactProductMatches,
  planProductSupportBinding,
  productSupportBindingEnabled,
  createProductSupportBindingFeature
};
