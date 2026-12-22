const LEGACY_PRODUCT_API = "https://shop.ezvizlife.com/goods/edit-goods";
const NEW_SHOP_GOODS_API_BASE = "https://sgpshop-api.ezvizlife.com";

function isNewShopUrl(rawUrl) {
  return /^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\//i.test(String(rawUrl || ""));
}

async function goodsApiOriginForPage(page) {
  try {
    const candidate = typeof page?.evaluate === "function"
      ? await page.evaluate(() => window.config?.goodsApi || "")
      : "";
    const normalized = String(candidate || "").trim().replace(/\/+$/, "");
    if (/^https:\/\/[a-z0-9.-]+\.ezvizlife\.com$/i.test(normalized)) return normalized;
  } catch {
    // ignore evaluate errors and fall back to default origin
  }
  return NEW_SHOP_GOODS_API_BASE;
}

function normalizeName(value) {
  return String(value || "").normalize("NFKC")
    .replace(/\u207a/g, "+").replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeNewShopBackendRecord(record) {
  return {
    goods_id: record.goodsId,
    name: record.goodsName || "",
    bn: record.goodsCode || "",
    brief: record.brief || "",
    is_search: record.isSearch === true || Number(record.isSearch) === 1 ? 1 : 0,
    set_uptime: record.setUptime,
    cat_id: record.goodsCatId,
    type_id: record.goodsTypeId,
    summary_intro: record.pcDetail?.summary || "",
    mobile_summary_intro: record.mobileDetail?.summary || "",
    extra: (Array.isArray(record.pcDetail?.ext) ? record.pcDetail.ext : []).map((item) => ({
      name_key: String(item?.nameKey || ""),
      name_value: String(item?.nameValue || "")
    })),
    images: Array.isArray(record.images) ? record.images : [],
    spec: Array.isArray(record.products) ? record.products : [],
    _source: "new-shop",
    _newShopRecord: record
  };
}

function goodsIdFromEditorUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:"
      || !/^(?:shop|new-shop|new-[a-z]{2,3}-shop)\.ezvizlife\.com$/i.test(url.hostname)) return "";
    const match = url.pathname.match(/^\/goods\/edit\/(\d+)\/?$/);
    if (match) return match[1];
    if (/^\/goods\/(?:add|edit)$/.test(url.pathname)) {
      const id = url.searchParams.get("id") || url.searchParams.get("goods_id");
      return /^\d+$/.test(id || "") ? id : "";
    }
    return "";
  } catch {
    return "";
  }
}

async function readNewShopProductBackendRecord(page, goodsId, options = {}) {
  const origin = await goodsApiOriginForPage(page);
  const response = await page.request.post(`${origin}/goods/get-detail`, {
    data: { goodsId: Number(goodsId) },
    timeout: 60000
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error(`新版产品数据接口没有返回 JSON（HTTP ${response.status()}）。`); }
  const record = result?.data;
  if (!response.ok() || Number(result?.code) !== 200 || !record || typeof record !== "object") {
    throw new Error(result?.msg || result?.message || `新版产品数据读取失败（HTTP ${response.status()}）。`);
  }
  if (String(record.goodsId) !== goodsId) {
    throw new Error(`产品 goods_id 不一致：期望 ${goodsId}，实际 ${record.goodsId ?? "空"}。`);
  }
  if (options.productName) {
    if (normalizeName(record.goodsName) !== normalizeName(options.productName)) {
      throw new Error(`产品名称不一致：期望 ${options.productName}，实际 ${record.goodsName || "空"}。`);
    }
  }
  return normalizeNewShopBackendRecord(record);
}

async function readProductBackendRecord(page, options = {}) {
  const goodsId = String(options.goodsId || goodsIdFromEditorUrl(page.url()));
  if (!/^\d+$/.test(goodsId)) throw new Error("产品编辑地址中没有有效的 goods_id。" + page.url());
  const canPost = typeof page.request?.post === "function";
  if (isNewShopUrl(page.url()) && canPost) {
    try {
      return await readNewShopProductBackendRecord(page, goodsId, options);
    } catch (error) {
      if (typeof page.request?.get !== "function"
        || !/新版产品数据读取失败/.test(error?.message || "")) {
        throw error;
      }
    }
  }
  const url = `${LEGACY_PRODUCT_API}?goods_id=${encodeURIComponent(goodsId)}`;
  const response = await page.request.get(url, {
    headers: { "x-requested-with": "XMLHttpRequest" },
    timeout: 60000
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error(`产品数据接口没有返回 JSON（HTTP ${response.status()}）。`); }
  const record = result?.data;
  if (!response.ok() || !result?.status || !record || typeof record !== "object") {
    if (canPost && (Number(result?.code) === 404 || !response.ok() || !result?.status)) {
      return readNewShopProductBackendRecord(page, goodsId, options);
    }
    throw new Error(result?.msg || `产品数据读取失败（HTTP ${response.status()}）。`);
  }
  if (String(record.goods_id) !== goodsId) {
    throw new Error(`产品 goods_id 不一致：期望 ${goodsId}，实际 ${record.goods_id ?? "空"}。`);
  }
  if (options.productName) {
    if (normalizeName(record.name) !== normalizeName(options.productName)) {
      throw new Error(`产品名称不一致：期望 ${options.productName}，实际 ${record.name || "空"}。`);
    }
  }
  return record;
}

function pcViewFromBackendRecord(record) {
  return {
    summary: String(record?.summary_intro || ""),
    customs: (Array.isArray(record?.extra) ? record.extra : []).map((item) => ({
      name: String(item?.name_key || ""),
      value: String(item?.name_value || "")
    }))
  };
}

module.exports = {
  LEGACY_PRODUCT_API,
  NEW_SHOP_GOODS_API_BASE,
  isNewShopUrl,
  goodsApiOriginForPage,
  normalizeNewShopBackendRecord,
  goodsIdFromEditorUrl,
  readProductBackendRecord,
  pcViewFromBackendRecord
};
