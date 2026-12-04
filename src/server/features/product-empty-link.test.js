const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_EMPTY_DETAIL,
  parseProductNames,
  buildEmptyProductPayload,
  buildNewShopEmptyDetailPayload,
  isNewShopEditorUrl,
  legacyReferenceEditorUrl,
  normalizedDetailHtml,
  publicProductUrl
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
