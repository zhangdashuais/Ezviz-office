const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_EMPTY_DETAIL,
  parseProductNames,
  buildEmptyProductPayload,
  buildNewShopEmptyCreatePayload,
  buildNewShopEmptyDetailPayload,
  isNewShopEditorUrl,
  legacyReferenceEditorUrl,
  normalizedDetailHtml,
  publicProductUrl,
  createProductEmptyLinkFeature
} = require("./product-empty-link");

test("empty-link names are trimmed and de-duplicated", () => {
  assert.deepEqual(parseProductNames("A\nB，a; C"), ["A", "B", "C"]);
  assert.equal(legacyReferenceEditorUrl("351076"),
    "https://shop.ezvizlife.com/goods/add?id=351076");
  assert.equal(normalizedDetailHtml("<p>1<p>"), "<p>1</p>");
});

test("empty-link payload keeps product configuration and clears identity/detail content", () => {
  const source = {
    name: "Reference",
    bn: "Reference",
    is_search: 1,
    cat_id: 7,
    type_id: 24,
    images: [{ id: 1 }],
    spec: [{ product_id: 99, product_bn: "Reference" }],
    summary_intro: "old",
    function_intro: "old function",
    mobile_summary_intro: "old mobile",
    extra: [{ value: "old" }],
    seo: { web_name: "Reference" },
    goods_extra_info: {}
  };
  const result = buildEmptyProductPayload(source, "New Product");
  assert.equal(result.cat_id, 7);
  assert.deepEqual(result.images, [{ id: 1 }]);
  assert.equal(result.name, "New Product");
  assert.equal(result.bn, "New Product");
  assert.equal(result.is_search, 0);
  assert.equal(result.spec[0].product_id, 0);
  assert.equal(result.spec[0].product_bn, "New Product");
  assert.equal(result.summary_intro, DEFAULT_EMPTY_DETAIL);
  assert.equal(result.mobile_summary_intro, DEFAULT_EMPTY_DETAIL);
  assert.equal(result.function_intro, "");
  assert.deepEqual(result.extra, []);
  assert.equal(result.seo.web_name, "New Product");
  assert.equal(
    publicProductUrl("https://www.ezvizlife.com/inter/en/product/new-product/123"),
    "https://www.ezviz.com/inter/product/new-product/123"
  );
});

test("empty-link saves through the new product editor payload", () => {
  const record = {
    goodsId: 522926,
    goodsCatId: 7,
    goodsTypeId: 24,
    goodsName: "DL02-JP",
    goodsCode: "DL02-JP",
    brandId: 1,
    brief: "DL02-JP",
    images: [{ imageId: 3, imageUrl: "https://mfs.ezvizlife.com/a.jpg", isDefault: true }],
    products: [],
    pcDetail: { summary: "old", ext: [] },
    mobileDetail: { summary: "old mobile", ext: [] },
    pcRelations: [],
    mobileRelations: [],
    recommend: [],
    recommendedGoodsIds: [],
    goodsExtraInfo: { goodsTitle: "DL02-JP", images: [] }
  };
  const result = buildNewShopEmptyDetailPayload(record, [], "DL02-JP", "<p>1<p>");
  assert.equal(isNewShopEditorUrl("https://new-shop.ezvizlife.com/goods/edit/522926"), true);
  assert.equal(result.goodsId, 522926);
  assert.equal(result.pcDetail.summary, "<p>1</p>");
  assert.equal(result.mobileDetail.summary, "<p>1</p>");
  assert.equal(result.isSearch, false);
});

test("buildNewShopEmptyCreatePayload omits ids, normalizes urls, and formats specs", () => {
  const single = buildNewShopEmptyCreatePayload({
    goodsId: 100,
    goodsCatId: 7,
    goodsTypeId: 24,
    brandId: 2,
    goodsName: "Solar panel 3W",
    goodsCode: "SP-3W",
    images: [{ imageId: 11, imageUrl: "//mfs.ezvizlife.com/a.jpg", isDefault: true }],
    products: [{
      productId: 55,
      isOnsale: 1,
      imageId: 0,
      imageUrl: "",
      productSpec: [{ goodsSpecValueId: 9, specName: "Color", specValue: "White" }],
      salePrice: "12.5",
      marketPrice: 20,
      store: 5,
      weight: 0.5,
      volumn: 1.2,
      frozenStore: 1,
      desc: "d",
      isDefault: 1
    }],
    pcDetail: { summary: "old", ext: [{ nameKey: "Spec", nameValue: "old" }] },
    mobileDetail: { summary: "old mob", ext: [] },
    setUptime: 1,
    pointRate: 0,
    goodsExtraInfo: {
      goodsTitle: "Old",
      defaultImage: "//mfs.ezvizlife.com/def.jpg",
      images: ["//mfs.ezvizlife.com/ext.jpg"]
    }
  }, "New Empty Link", "<p>1<p>");

  assert.equal("goodsId" in single, false);
  assert.equal("productId" in single.products[0], false);
  assert.equal(single.goodsBrandId, 2);
  assert.equal(single.goodsName, "New Empty Link");
  assert.equal(single.goodsCode, "New Empty Link");
  assert.equal(single.isSearch, false);
  assert.deepEqual(single.pcDetail, { summary: "<p>1</p>", ext: [] });
  assert.deepEqual(single.mobileDetail, { summary: "<p>1</p>", ext: [] });
  assert.equal(single.images[0].imageUrl, "https://mfs.ezvizlife.com/a.jpg");
  assert.equal(single.products[0].isOnSale, true);
  assert.equal(single.products[0].imageId, 11);
  assert.equal(single.products[0].imageUrl, "https://mfs.ezvizlife.com/a.jpg");
  assert.equal(single.products[0].productBn, "New Empty Link");
  assert.equal(single.products[0].salePrice, "12.50");
  assert.equal(single.products[0].marketPrice, "20.00");
  assert.equal(single.products[0].volume, "1.2");
  assert.deepEqual(single.whereToBuy, []);
  assert.equal(single.goodsExtraInfo.goodsTitle, "New Empty Link");
  assert.equal(single.goodsExtraInfo.defaultImage, "https://mfs.ezvizlife.com/def.jpg");
  assert.deepEqual(single.goodsExtraInfo.images, ["https://mfs.ezvizlife.com/ext.jpg"]);

  const multi = buildNewShopEmptyCreatePayload({
    goodsCatId: 7,
    goodsTypeId: 24,
    images: [{ imageId: 11, imageUrl: "https://mfs.ezvizlife.com/a.jpg", isDefault: true }],
    products: [{ productId: 1 }, { productId: 2 }]
  }, "Multi Link", "<p>1</p>");
  assert.deepEqual(multi.products.map((p) => p.productBn), ["Multi Link-1", "Multi Link-2"]);
});

function createMockNewShopFeature({ createPersistsDetail = true } = {}) {
  const apiCalls = [];
  const referenceRecord = {
    goodsId: 351001,
    goodsCatId: 7,
    goodsTypeId: 24,
    brandId: 1,
    goodsName: "Solar panel 3W",
    goodsCode: "Solar panel 3W",
    brief: "Solar brief",
    isSearch: true,
    setUptime: 1,
    images: [{ imageId: 10, imageUrl: "https://mfs.ezvizlife.com/ref.jpg", isDefault: true }],
    products: [{ productId: 20, isOnsale: 1, salePrice: "10.00", marketPrice: "12.00", store: 1, isDefault: 1 }],
    pcDetail: { summary: "<p>ref</p>", ext: [] },
    mobileDetail: { summary: "<p>ref</p>", ext: [] }
  };
  let createdRecord = null;
  const page = {
    currentUrl: "https://new-shop.ezvizlife.com/goods/index",
    url() { return this.currentUrl; },
    setDefaultTimeout() {},
    async goto(url) { this.currentUrl = url; },
    async waitForTimeout() {},
    async evaluate(fn) {
      const src = String(fn);
      if (src.includes("goodsApi")) return "https://sgpshop-api.ezvizlife.com";
      return "global114514";
    },
    request: {
      async post(url, options) {
        apiCalls.push({ url, data: options?.data });
        if (url.endsWith("/goods/get-detail")) {
          const id = Number(options?.data?.goodsId);
          const data = id === 351001 ? referenceRecord : createdRecord;
          return { ok: () => true, status: () => 200, json: async () => ({ code: 200, data }) };
        }
        if (url.endsWith("/goods/create")) {
          createdRecord = {
            ...options.data,
            goodsId: 522999,
            isSearch: createPersistsDetail ? options.data.isSearch : true,
            pcDetail: createPersistsDetail ? options.data.pcDetail : { summary: "", ext: [] },
            mobileDetail: createPersistsDetail ? options.data.mobileDetail : { summary: "", ext: [] }
          };
          return {
            ok: () => true,
            status: () => 200,
            text: async () => JSON.stringify({ code: 200, data: { goodsId: 522999 } })
          };
        }
        if (url.endsWith("/goods/get-goods-list")) {
          return {
            ok: () => true,
            status: () => 200,
            json: async () => ({
              code: 200,
              data: createdRecord ? [{
                goodsId: 522999,
                name: createdRecord.goodsName,
                url: "https://www.ezvizlife.com/inter/en/product/test-empty/522999"
              }] : []
            })
          };
        }
        if (url.endsWith("/goods/get-where-to-buy")) {
          return { ok: () => true, status: () => 200, json: async () => ({ code: 200, data: [] }) };
        }
        if (url.endsWith("/goods/modify")) {
          createdRecord = { ...createdRecord, ...options.data };
          return { ok: () => true, status: () => 200, json: async () => ({ code: 200, data: true }) };
        }
        throw new Error("Unexpected URL: " + url);
      }
    }
  };
  const feature = createProductEmptyLinkFeature({
    logLine() {},
    readCampaignConfig: () => ({}),
    getCampaignSites: () => [{ siteCode: "hq", name: "Global", url: "https://www.ezviz.com/inter/" }],
    getShopContext: async () => ({}),
    getOpenPage: async () => page,
    ensureShopLoggedIn: async (p) => p,
    credentialDomainForSite: () => "www.ezviz.com",
    openProductEditorByName: async (p, name) => {
      if (name === "Solar panel 3W") {
        p.currentUrl = "https://new-shop.ezvizlife.com/goods/edit/351001";
        return { editUrl: p.currentUrl, productPageUrl: "" };
      }
      if (createdRecord && name === createdRecord.goodsName) {
        p.currentUrl = "https://new-shop.ezvizlife.com/goods/edit/522999";
        return {
          editUrl: p.currentUrl,
          productPageUrl: "https://www.ezvizlife.com/inter/en/product/test-empty/522999"
        };
      }
      throw new Error("not found");
    },
    productExistsInCurrentSite: async () => ({ exists: false })
  });
  return { feature, apiCalls };
}

test("new-shop preview and submit pass without modify when create persists detail", async () => {
  const { feature, apiCalls } = createMockNewShopFeature({ createPersistsDetail: true });
  const body = {
    referenceProductName: "Solar panel 3W",
    productNames: "Test Empty",
    detailHtml: "<p>1<p>"
  };
  const preview = await feature.preview(body, []);
  assert.equal(preview.reference.goodsId, "351001");
  assert.equal(preview.reference.imageCount, 1);
  assert.equal(preview.reference.specificationCount, 1);
  assert.equal(preview.readyCount, 1);

  const submitted = await feature.submit({ ...body, previewFingerprint: preview.previewFingerprint }, []);
  assert.equal(submitted.completedCount, 1);
  assert.equal(submitted.failedCount, 0);
  assert.equal(submitted.results[0].goodsId, "522999");
  assert.equal(submitted.results[0].productUrl, "https://www.ezviz.com/inter/product/test-empty/522999");
  assert.equal(apiCalls.some((c) => c.url.endsWith("/goods/modify")), false);
});

test("new-shop submit falls back to modify when create leaves stale detail or isSearch", async () => {
  const { feature, apiCalls } = createMockNewShopFeature({ createPersistsDetail: false });
  const body = {
    referenceProductName: "Solar panel 3W",
    productNames: "Test Empty",
    detailHtml: "<p>1<p>"
  };
  const preview = await feature.preview(body, []);
  const submitted = await feature.submit({ ...body, previewFingerprint: preview.previewFingerprint }, []);
  assert.equal(submitted.completedCount, 1);
  assert.equal(submitted.failedCount, 0);
  assert.equal(apiCalls.some((c) => c.url.endsWith("/goods/modify")), true);
});
