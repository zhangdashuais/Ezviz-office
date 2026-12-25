const crypto = require("crypto");
const { normalizeProductNameForMatch } = require("./product-name-utils");
const {
  NEW_SHOP_GOODS_API_BASE,
  goodsIdFromEditorUrl,
  isNewShopUrl,
  goodsApiOriginForPage
} = require("./product-backend-record");
const {
  buildNewShopRevisionPayload,
  normalizeInternationalImageUrl
} = require("./product-revision-sync");

const DEFAULT_EMPTY_DETAIL = "<p>1<p>";
const MAX_EMPTY_LINK_PRODUCTS = 20;
const GOODS_ADD_URL = "https://shop.ezvizlife.com/goods/do-add";
const GOODS_EDIT_URL = "https://shop.ezvizlife.com/goods/do-edit-goods";
const GOODS_INDEX_URL = "https://shop.ezvizlife.com/goods/index";
const NEW_SHOP_GOODS_INDEX_URL = "https://new-shop.ezvizlife.com/goods/index";
const GOODS_EDITOR_URL = "https://shop.ezvizlife.com/goods/add";

function legacyReferenceEditorUrl(goodsId) {
  if (!/^\d+$/.test(String(goodsId || ""))) throw new Error("参考产品缺少有效 goods_id。");
  return `${GOODS_EDITOR_URL}?id=${encodeURIComponent(goodsId)}`;
}

function normalizedDetailHtml(value) {
  const html = String(value || "").trim();
  return html === "<p>1<p>" ? "<p>1</p>" : html;
}

function parseProductNames(value) {
  const seen = new Set();
  return String(value || "")
    .split(/[\n,;\uff0c\uff1b]+/)
    .map((item) => item.trim())
    .filter((item) => {
      const key = item.normalize("NFKC").toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function buildEmptyProductPayload(sourcePayload, productName, detailHtml = DEFAULT_EMPTY_DETAIL) {
  const payload = JSON.parse(JSON.stringify(sourcePayload || {}));
  payload.name = productName;
  payload.bn = productName;
  payload.brief = productName;
  payload.is_search = 0;
  payload.summary_intro = detailHtml;
  payload.function_intro = "";
  payload.params_intro = "";
  payload.extra = [];
  payload.mobile_summary_intro = detailHtml;
  payload.mobile_function_intro = "";
  payload.mobile_params_intro = "";
  payload.mobile_extra = [];
  payload.recomm = "";
  payload.mobileRelations = [];
  payload.relations = [];
  payload.recommended_goods_ids = [];
  payload.seo = {
    ...(payload.seo || {}),
    web_name: productName,
    keyword: productName,
    web_desc: productName,
    set_url: ""
  };
  payload.goods_extra_info = {
    ...(payload.goods_extra_info || {}),
    goods_title: productName
  };
  (payload.spec || []).forEach((item) => {
    item.product_id = 0;
    item.product_bn = productName;
  });
  delete payload.goods_id;
  return payload;
}

function buildNewShopEmptyCreatePayload(record, productName, detailHtml = DEFAULT_EMPTY_DETAIL) {
  const data = JSON.parse(JSON.stringify(record || {}));
  const html = normalizedDetailHtml(detailHtml);
  const images = (Array.isArray(data.images) ? data.images : []).map((item) => ({
    imageId: item.imageId,
    imageUrl: normalizeInternationalImageUrl(item.imageUrl),
    isDefault: Boolean(item.isDefault)
  }));
  const defaultImage = images.find((item) => item.isDefault) || images[0] || null;
  const sourceProducts = Array.isArray(data.products) ? data.products : [];
  const products = sourceProducts.map((item, index) => ({
    isOnSale: item.isOnsale === true || item.isOnsale === 1 || item.isOnSale === true,
    imageId: item.imageId || defaultImage?.imageId || 0,
    imageUrl: normalizeInternationalImageUrl(item.imageUrl || defaultImage?.imageUrl || ""),
    productBn: sourceProducts.length > 1 ? `${productName}-${index + 1}` : productName,
    productSpec: (item.productSpec || []).map((spec) => ({
      goodsSpecValueId: spec.goodsSpecValueId,
      specName: spec.specName,
      specValue: spec.specValue
    })),
    salePrice: Number(item.salePrice || 0).toFixed(2),
    marketPrice: Number(item.marketPrice || 0).toFixed(2),
    store: Number(item.store ?? 0),
    weight: String(item.weight ?? ""),
    volume: String(item.volumn ?? item.volume ?? ""),
    frozenStore: Number(item.frozenStore ?? 0),
    desc: item.desc || "",
    productIntroduction: item.productIntroduction || "",
    productName: item.productName || productName,
    sku: (Array.isArray(item.sku) ? item.sku : []).map((s) => ({
      skuNo: s.skuNo,
      num: s.num,
      salePrice: Number(s.salePrice || 0).toFixed(2),
      marketPrice: Number(s.marketPrice || 0).toFixed(2),
      weight: String(s.weight ?? 0),
      volume: String(s.volume ?? s.volumn ?? 0),
      delisted: s.delisted ?? 0
    })),
    isSplitPrice: Number(item.isSplitPrice ?? 0),
    isDefault: item.isDefault === true || item.isDefault === 1
  }));
  return {
    goodsCatId: data.goodsCatId,
    goodsTypeId: data.goodsTypeId,
    goodsName: productName,
    goodsCode: productName,
    keyword: productName,
    goodsBrandId: data.brandId ?? data.goodsBrandId,
    brief: productName,
    goodsIntroduce: data.goodsIntroduce || "",
    templateId: 0,
    images,
    realShotCode: data.realShotCode || "",
    promotionVideoCode: data.promotionVideoCode || "",
    unit: data.unit || "",
    setUptime: data.setUptime,
    upTime: Number(data.setUptime) === 2 ? String(data.upTime || "") : "",
    frozenStoreType: data.frozenStoreType,
    pointRate: data.pointRate == null || data.pointRate === ""
      ? ""
      : (Number.isFinite(Number(data.pointRate)) ? String(Number(data.pointRate)) : String(data.pointRate)),
    isSearch: false,
    sort: data.sort ?? 100,
    products,
    pcDetail: { summary: html, ext: [] },
    mobileDetail: { summary: html, ext: [] },
    pcRelations: [],
    mobileRelations: [],
    recommend: [],
    recommendedGoodsIds: [],
    seoInfo: {
      webTitle: productName,
      keyword: productName,
      webDesc: productName,
      setUrl: ""
    },
    whereToBuy: [],
    goodsExtraInfo: {
      goodsTitle: productName,
      defaultImage: normalizeInternationalImageUrl(data.goodsExtraInfo?.defaultImage || ""),
      images: (Array.isArray(data.goodsExtraInfo?.images) ? data.goodsExtraInfo.images : [])
        .map((item) => normalizeInternationalImageUrl(typeof item === "string" ? item : item?.url || ""))
        .filter(Boolean)
    }
  };
}

function publicProductUrl(value) {
  try {
    const url = new URL(value);
    url.protocol = "https:";
    url.hostname = "www.ezviz.com";
    url.pathname = url.pathname.replace(/^\/inter\/en\/product\//, "/inter/product/");
    return url.href;
  } catch {
    return String(value || "");
  }
}

function fingerprint(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function isNewShopEditorUrl(value) {
  return /^https:\/\/new(?:-[a-z]{2,3})?-shop\.ezvizlife\.com\/goods\/edit\/\d+/i
    .test(String(value || ""));
}

function buildNewShopEmptyDetailPayload(record, whereToBuy, productName, detailHtml) {
  const html = normalizedDetailHtml(detailHtml);
  const payload = buildNewShopRevisionPayload(record, {
    overview: html,
    specifications: "",
    productDescription: String(record?.brief || ""),
    productTitle: productName,
    currentProductTitle: productName,
    requireSpecificationField: false,
    fillAdsProductTitle: false
  }, whereToBuy);
  payload.mobileDetail.summary = html;
  payload.isSearch = false;
  return payload;
}

function createProductEmptyLinkFeature(deps) {
  const {
    logLine,
    readCampaignConfig,
    getCampaignSites,
    getShopContext,
    getOpenPage,
    ensureShopLoggedIn,
    credentialDomainForSite,
    openProductEditorByName,
    productExistsInCurrentSite
  } = deps;

  function requestValues(body = {}) {
    const referenceProductName = String(body.referenceProductName || "").trim();
    const productNames = parseProductNames(body.productNames);
    const detailHtml = String(body.detailHtml || DEFAULT_EMPTY_DETAIL).trim();
    if (!referenceProductName) throw new Error("请填写参考产品名称。");
    if (!productNames.length) throw new Error("请填写至少一个新产品名称。");
    if (productNames.length > MAX_EMPTY_LINK_PRODUCTS) {
      throw new Error(`一次最多创建 ${MAX_EMPTY_LINK_PRODUCTS} 个产品，请分批执行。`);
    }
    if (!detailHtml) throw new Error("详情占位 HTML 不能为空。");
    if (detailHtml.length > 10000) throw new Error("详情占位 HTML 最多 10000 个字符。");
    if (productNames.some((name) => name.normalize("NFKC").toLowerCase()
      === referenceProductName.normalize("NFKC").toLowerCase())) {
      throw new Error("新产品名称不能与参考产品相同。");
    }
    return { referenceProductName, productNames, detailHtml };
  }

  function globalSite() {
    const sites = getCampaignSites(readCampaignConfig());
    const site = sites.find((item) => item.siteCode === "hq")
      || sites.find((item) => /\/inter\/?$/i.test(item.url || ""));
    if (!site) throw new Error("站点配置中没有找到国际站（hq）。");
    return site;
  }

  async function prepareSession(body, logs) {
    const site = globalSite();
    const context = await getShopContext();
    let page = await getOpenPage(context);
    page.setDefaultTimeout(30000);
    page = await ensureShopLoggedIn(page, {
      ...(body || {}),
      sites: [site.siteCode],
      credentialDomain: credentialDomainForSite(site),
      credentialGroup: "Website"
    }, logs);
    const identity = await page.evaluate(() => (
      document.querySelector("#username > a")?.textContent
      || document.querySelector('[class*="_username_"]')?.textContent
      || document.querySelector(".clearfix.login-bar")?.innerText
      || document.querySelector(".login-bar")?.innerText
      || ""
    )).catch(() => "");
    if (!identity.trim()) throw new Error("国际站后台登录后未能读取当前用户身份。");
    logLine(logs, `已登录国际站（${site.siteCode}）：${identity.replace(/\s+/g, " ").trim()}`);
    return { page, site };
  }

  async function readReference(page, referenceProductName, logs) {
    if (isNewShopUrl(page.url())) {
      await page.goto(new URL("/goods/index", page.url()).href, {
        waitUntil: "domcontentloaded",
        timeout: 60000
      });
    } else {
      await page.goto(GOODS_INDEX_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
      if (!/(?:shop|new(?:-[a-z]{2,3})?-shop)\.ezvizlife\.com\/goods\/index/i.test(page.url())) {
        await page.goto(NEW_SHOP_GOODS_INDEX_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
      }
    }
    await page.waitForTimeout(1200);
    const edit = await openProductEditorByName(
      page,
      referenceProductName,
      logs,
      { exactOnly: true }
    );
    const editorUrl = edit.editUrl || page.url();
    const goodsId = goodsIdFromEditorUrl(editorUrl);
    if (!/^\d+$/.test(String(goodsId || ""))) throw new Error("参考产品缺少有效 goods_id。");

    if (isNewShopEditorUrl(editorUrl)) {
      const origin = await goodsApiOriginForPage(page);
      const response = await page.request.post(`${origin}/goods/get-detail`, {
        data: { goodsId: Number(goodsId) },
        timeout: 60000
      });
      const result = await response.json().catch(() => null);
      const record = result?.data;
      if (!response.ok() || Number(result?.code) !== 200 || String(record?.goodsId) !== String(goodsId)) {
        throw new Error(result?.msg || result?.message
          || `新版参考产品详情读取失败（HTTP ${response.status()}）。`);
      }
      if (normalizeProductNameForMatch(record.goodsName) !== normalizeProductNameForMatch(referenceProductName)) {
        throw new Error(`参考产品名称不一致：期望 ${referenceProductName}，实际 ${record.goodsName || "空"}。`);
      }
      if (!record.images?.length || !record.products?.length) {
        throw new Error("参考产品尚未完整加载 Product Album 或规格，请稍后重试。");
      }
      return {
        mode: "new-shop",
        goodsId: String(record.goodsId),
        payload: record,
        editUrl: editorUrl
      };
    }

    const legacyEditUrl = legacyReferenceEditorUrl(goodsId);
    if (page.url() !== legacyEditUrl) {
      await page.goto(legacyEditUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    }
    const expectedName = normalizeProductNameForMatch(referenceProductName);
    await page.waitForFunction((name) => {
      const normalize = (value) => String(value || "")
        .normalize("NFKC")
        .replace(/\u207a/g, "+")
        .replace(/\s*([()])\s*/g, "$1")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      const element = document.querySelector("#replenish");
      const scope = window.angular && element ? window.angular.element(element).scope() : null;
      return Boolean(
        scope?.goodsId
        && normalize(scope?.vm?.basic?.name) === name
        && scope?.vm?.specification?.records?.length
        && typeof scope?.md?.toModel === "function"
      );
    }, expectedName, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const source = await page.evaluate(() => {
      const scope = window.angular.element(document.querySelector("#replenish")).scope();
      return {
        goodsId: String(scope.goodsId),
        payload: scope.md.toModel(scope.vm)
      };
    });
    if (!source.payload?.images?.length || !source.payload?.spec?.length) {
      throw new Error("参考产品尚未完整加载 Product Album 或规格，请稍后重试。");
    }
    return { mode: "legacy", ...source, editUrl: legacyEditUrl };
  }

  async function inspect(body, logs) {
    const values = requestValues(body);
    const session = await prepareSession(body, logs);
    logLine(logs, `读取参考产品：${values.referenceProductName}`);
    const reference = await readReference(session.page, values.referenceProductName, logs);
    const results = [];
    for (const productName of values.productNames) {
      const exists = await productExistsInCurrentSite(session.page, productName, logs);
      results.push({
        productName,
        status: exists.exists ? "already-exists" : "ready",
        message: exists.exists ? "国际站已存在同名产品，不会重复创建。" : "可创建"
      });
    }
    const previewFingerprint = fingerprint({
      referenceGoodsId: reference.goodsId,
      referencePayload: reference.payload,
      productNames: values.productNames,
      detailHtml: values.detailHtml,
      states: results.map((item) => [item.productName, item.status])
    });
    return { values, session, reference, results, previewFingerprint };
  }

  function publicResult(internal, mode) {
    return {
      mode,
      site: internal.session.site,
      reference: {
        productName: internal.values.referenceProductName,
        goodsId: internal.reference.goodsId,
        imageCount: (internal.reference.payload?.images || []).length,
        specificationCount: (
          internal.reference.payload?.spec
          || internal.reference.payload?.products
          || []
        ).length
      },
      detailHtml: internal.values.detailHtml,
      productCount: internal.results.length,
      readyCount: internal.results.filter((item) => item.status === "ready").length,
      existingCount: internal.results.filter((item) => item.status === "already-exists").length,
      failedCount: internal.results.filter((item) => item.status === "failed").length,
      completedCount: internal.results.filter((item) => item.status === "completed").length,
      previewFingerprint: internal.previewFingerprint,
      results: internal.results
    };
  }

  async function preview(body, logs) {
    const internal = await inspect(body, logs);
    logLine(logs, `预览完成：可创建 ${internal.results.filter((item) => item.status === "ready").length} 个。`);
    return publicResult(internal, "product-empty-link-preview");
  }

  async function addProduct(page, payload, mode = "legacy") {
    if (mode === "new-shop") {
      const origin = await goodsApiOriginForPage(page);
      const response = await page.request.post(`${origin}/goods/create`, {
        data: payload,
        timeout: 60000
      });
      const text = await response.text().catch(() => "");
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error("新版产品新增接口返回的不是 JSON：" + text.slice(0, 200));
      }
      if (!response.ok() || Number(data?.code) !== 200) {
        throw new Error(`产品新增失败（HTTP ${response.status()}）：`
          + (data?.msg || data?.message || "新版后台未返回原因"));
      }
      return data;
    }
    const response = await page.request.post(GOODS_ADD_URL, {
      data: { data: payload },
      headers: { "x-requested-with": "XMLHttpRequest" },
      timeout: 60000
    });
    const text = await response.text().catch(() => "");
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("产品新增接口返回的不是 JSON：" + text.slice(0, 200));
    }
    if (!response.ok() || Number(data?.status) !== 1) {
      throw new Error(`产品新增失败（HTTP ${response.status()}）：`
        + (data?.msg || data?.message || "后台未返回原因"));
    }
    return data;
  }

  async function findNewShopListProduct(page, productName, goodsId = "") {
    try {
      const origin = await goodsApiOriginForPage(page);
      const response = await page.request.post(`${origin}/goods/get-goods-list`, {
        data: { page: 1, pageSize: 20, search: productName },
        timeout: 60000
      });
      const result = await response.json().catch(() => null);
      if (!response.ok() || Number(result?.code) !== 200 || !Array.isArray(result?.data)) {
        return null;
      }
      const normalizedTarget = normalizeProductNameForMatch(productName);
      const match = result.data.find((row) =>
        (goodsId && String(row?.goodsId ?? row?.goods_id ?? row?.id ?? "") === String(goodsId))
        || normalizeProductNameForMatch(row?.name ?? row?.goodsName ?? row?.goods_name ?? "") === normalizedTarget
      );
      if (!match) return null;
      return {
        goodsId: String(match.goodsId ?? match.goods_id ?? match.id ?? ""),
        name: String(match.name ?? match.goodsName ?? match.goods_name ?? ""),
        url: String(match.url ?? match.link ?? match.productUrl ?? "")
      };
    } catch {
      return null;
    }
  }

  async function rawProductReadback(page, goodsId, editorUrl = page.url()) {
    if (isNewShopEditorUrl(editorUrl)) {
      const origin = await goodsApiOriginForPage(page);
      const response = await page.request.post(`${origin}/goods/get-detail`, {
        data: { goodsId: Number(goodsId) },
        timeout: 60000
      });
      const result = await response.json().catch(() => null);
      const record = result?.data;
      if (!response.ok() || Number(result?.code) !== 200 || String(record?.goodsId) !== String(goodsId)) {
        throw new Error(result?.msg || result?.message
          || `新版产品回读失败（HTTP ${response.status()}）`);
      }
      return {
        name: record.goodsName,
        bn: record.goodsCode,
        summary_intro: record.pcDetail?.summary || "",
        mobile_summary_intro: record.mobileDetail?.summary || "",
        is_search: record.isSearch === true || Number(record.isSearch) === 1 ? 1 : 0,
        cat_id: record.goodsCatId,
        type_id: record.goodsTypeId,
        images: record.images || [],
        spec: record.products || []
      };
    }
    const response = await page.request.get(
      `https://shop.ezvizlife.com/goods/edit-goods?goods_id=${encodeURIComponent(goodsId)}`,
      { timeout: 60000 }
    );
    const data = await response.json().catch(() => null);
    if (!response.ok() || data?.status !== true || !data?.data) {
      throw new Error(data?.msg || `产品回读失败（HTTP ${response.status()}）`);
    }
    return data.data;
  }

  async function saveCreatedProductDetails(
    page,
    goodsId,
    productName,
    detailHtml,
    openedEditorUrl = ""
  ) {
    const editorUrl = isNewShopEditorUrl(openedEditorUrl)
      ? openedEditorUrl
      : legacyReferenceEditorUrl(goodsId);
    if (!isNewShopEditorUrl(openedEditorUrl) || !isNewShopEditorUrl(page.url())) {
      await page.goto(editorUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    }
    if (isNewShopEditorUrl(openedEditorUrl) || isNewShopEditorUrl(page.url())) {
      const origin = await goodsApiOriginForPage(page);
      const api = `${origin}/goods`;
      const [detailResponse, channelsResponse] = await Promise.all([
        page.request.post(`${api}/get-detail`, {
          data: { goodsId: Number(goodsId) }, timeout: 60000
        }),
        page.request.post(`${api}/get-where-to-buy`, {
          data: { goodsId: Number(goodsId) }, timeout: 60000
        })
      ]);
      const detail = await detailResponse.json().catch(() => null);
      const channels = await channelsResponse.json().catch(() => null);
      if (!detailResponse.ok() || Number(detail?.code) !== 200
        || String(detail.data?.goodsId) !== String(goodsId)) {
        throw new Error(detail?.msg || detail?.message
          || `新版产品详情读取失败（HTTP ${detailResponse.status()}）。`);
      }
      if (!channelsResponse.ok() || Number(channels?.code) !== 200 || !Array.isArray(channels.data)) {
        throw new Error(channels?.msg || channels?.message
          || `新版产品购买渠道读取失败（HTTP ${channelsResponse.status()}）。`);
      }
      const payload = buildNewShopEmptyDetailPayload(
        detail.data,
        channels.data,
        productName,
        detailHtml
      );
      const response = await page.request.post(`${api}/modify`, {
        data: payload,
        timeout: 60000
      });
      const result = await response.json().catch(() => null);
      if (!response.ok() || Number(result?.code) !== 200) {
        throw new Error(`产品占位详情保存失败（HTTP ${response.status()}）：`
          + (result?.msg || result?.message || "新版后台未返回原因"));
      }
      return payload;
    }
    const expectedName = normalizeProductNameForMatch(productName);
    await page.waitForFunction((name) => {
      const normalize = (value) => String(value || "")
        .normalize("NFKC")
        .replace(/\u207a/g, "+")
        .replace(/\s*([()])\s*/g, "$1")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      const element = document.querySelector("#replenish");
      const scope = window.angular && element ? window.angular.element(element).scope() : null;
      return Boolean(
        String(scope?.goodsId || "")
        && normalize(scope?.vm?.basic?.name) === name
        && typeof scope?.md?.toModel === "function"
      );
    }, expectedName, { timeout: 30000 });
    const payload = await page.evaluate(({ id, html }) => {
      const scope = window.angular.element(document.querySelector("#replenish")).scope();
      const model = scope.md.toModel(scope.vm);
      model.goods_id = id;
      model.summary_intro = html;
      model.mobile_summary_intro = html;
      model.is_search = 0;
      return model;
    }, { id: String(goodsId), html: normalizedDetailHtml(detailHtml) });
    const response = await page.request.post(GOODS_EDIT_URL, {
      data: { data: payload },
      headers: { "x-requested-with": "XMLHttpRequest" },
      timeout: 60000
    });
    const text = await response.text().catch(() => "");
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!response.ok() || Number(data?.status) !== 1) {
      throw new Error(`产品占位详情保存失败（HTTP ${response.status()}）：`
        + (data?.msg || data?.message || text.slice(0, 200) || "后台未返回原因"));
    }
    return payload;
  }

  async function submit(body, logs) {
    const internal = await inspect(body, logs);
    const expected = String(body.previewFingerprint || "").trim();
    if (!expected || expected !== internal.previewFingerprint) {
      throw new Error("参考产品、产品列表或后台状态已变化，请重新预览。");
    }
    const isNewShop = internal.reference.mode === "new-shop";
    const results = [];
    for (const item of internal.results) {
      if (item.status !== "ready") {
        results.push(item);
        continue;
      }
      try {
        logLine(logs, `创建国际站产品空链接：${item.productName}`);
        const payload = isNewShop
          ? buildNewShopEmptyCreatePayload(
            internal.reference.payload,
            item.productName,
            internal.values.detailHtml
          )
          : buildEmptyProductPayload(
            internal.reference.payload,
            item.productName,
            internal.values.detailHtml
          );
        const createResult = await addProduct(internal.session.page, payload, internal.reference.mode);
        let edit = null;
        let goodsId = "";
        let productPageUrl = "";
        let editorUrl = "";

        if (isNewShop) {
          const createdGoodsId = String(
            createResult?.data?.goodsId
            ?? createResult?.data?.goods_id
            ?? createResult?.data?.id
            ?? (/^\d+$/.test(String(createResult?.data || "")) ? createResult.data : "")
          );
          try {
            edit = await openProductEditorByName(
              internal.session.page,
              item.productName,
              logs,
              { exactOnly: true }
            );
            goodsId = goodsIdFromEditorUrl(edit.editUrl || "");
            productPageUrl = edit.productPageUrl || "";
            editorUrl = edit.editUrl || "";
          } catch {
            edit = null;
          }
          if (!goodsId && /^\d+$/.test(createdGoodsId)) goodsId = createdGoodsId;
          if (!goodsId || !productPageUrl) {
            const listRow = await findNewShopListProduct(
              internal.session.page,
              item.productName,
              goodsId
            );
            if (!goodsId && listRow?.goodsId) goodsId = listRow.goodsId;
            if (!productPageUrl && listRow?.url) productPageUrl = listRow.url;
          }
          if (!goodsId) throw new Error("创建后未能读取 goods_id。");
          if (!editorUrl) {
            const origin = isNewShopUrl(internal.session.page.url())
              ? new URL(internal.session.page.url()).origin
              : "https://new-shop.ezvizlife.com";
            editorUrl = `${origin}/goods/edit/${goodsId}`;
          }
        } else {
          edit = await openProductEditorByName(
            internal.session.page,
            item.productName,
            logs,
            { exactOnly: true }
          );
          goodsId = goodsIdFromEditorUrl(edit.editUrl);
          if (!goodsId) throw new Error("创建后未能读取 goods_id。");
          editorUrl = edit.editUrl;
          productPageUrl = edit.productPageUrl || "";
        }

        const expectedDetail = normalizedDetailHtml(internal.values.detailHtml);
        let readback;
        if (isNewShop) {
          readback = await rawProductReadback(internal.session.page, goodsId, editorUrl);
          if (readback.summary_intro !== expectedDetail
            || readback.mobile_summary_intro !== expectedDetail
            || Number(readback.is_search) !== 0) {
            await saveCreatedProductDetails(
              internal.session.page,
              goodsId,
              item.productName,
              expectedDetail,
              editorUrl
            );
            readback = await rawProductReadback(internal.session.page, goodsId, editorUrl);
          }
        } else {
          await saveCreatedProductDetails(
            internal.session.page,
            goodsId,
            item.productName,
            expectedDetail,
            editorUrl
          );
          readback = await rawProductReadback(internal.session.page, goodsId, editorUrl);
        }

        const expectedCatId = isNewShop ? payload.goodsCatId : payload.cat_id;
        const expectedTypeId = isNewShop ? payload.goodsTypeId : payload.type_id;
        const expectedImageCount = (payload.images || []).length;
        const expectedSpecCount = (isNewShop ? payload.products : payload.spec || []).length;
        const mismatches = [];
        if (readback.name !== item.productName) mismatches.push("name");
        if (readback.bn !== item.productName) mismatches.push("bn");
        if (readback.summary_intro !== expectedDetail) mismatches.push("summary_intro");
        if (readback.mobile_summary_intro !== expectedDetail) mismatches.push("mobile_summary_intro");
        if (Number(readback.is_search) !== 0) mismatches.push("is_search");
        if (Number(readback.cat_id) !== Number(expectedCatId)) mismatches.push("cat_id");
        if (Number(readback.type_id) !== Number(expectedTypeId)) mismatches.push("type_id");
        if ((readback.images?.length || 0) !== expectedImageCount) mismatches.push("images");
        if ((readback.spec?.length || 0) !== expectedSpecCount) mismatches.push("spec");
        if (mismatches.length) {
          throw new Error(
            `产品已经创建，但后台回读内容不一致；为避免重复创建，未自动重试。（差异字段：${mismatches.join("、")}）`
          );
        }
        const productUrl = publicProductUrl(productPageUrl);
        results.push({
          productName: item.productName,
          status: "completed",
          goodsId,
          productUrl,
          readback: {
            pcDetail: readback.summary_intro,
            mobileDetail: readback.mobile_summary_intro,
            searchable: Boolean(Number(readback.is_search)),
            imageCount: readback.images.length,
            specificationCount: readback.spec.length
          }
        });
        logLine(logs, `创建并回读通过：${item.productName} / ${goodsId}`);
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({
          productName: item.productName,
          status: "failed",
          error: error?.message || String(error)
        });
        logLine(logs, `${item.productName} 创建失败：${error?.message || error}`);
      }
    }
    return publicResult({ ...internal, results }, "product-empty-link-submit");
  }

  return { preview, submit };
}

module.exports = {
  DEFAULT_EMPTY_DETAIL,
  MAX_EMPTY_LINK_PRODUCTS,
  NEW_SHOP_GOODS_INDEX_URL,
  NEW_SHOP_GOODS_API_BASE,
  parseProductNames,
  buildEmptyProductPayload,
  buildNewShopEmptyCreatePayload,
  legacyReferenceEditorUrl,
  normalizedDetailHtml,
  publicProductUrl,
  isNewShopEditorUrl,
  buildNewShopEmptyDetailPayload,
  createProductEmptyLinkFeature
};
