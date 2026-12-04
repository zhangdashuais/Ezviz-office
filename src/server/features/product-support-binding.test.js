const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  supportProductMatchKey,
  planProductSupportBinding,
  productSupportBindingEnabled
} = require("./product-support-binding");

const source = fs.readFileSync(require.resolve("./product-support-binding"), "utf8");

test("Product Support passes its page size into the isolated browser context", () => {
  assert.match(source, /page\.evaluate\(async \(\{ pageNumber, pageSize, goodsId, supportGoodsId \}\)/);
  assert.match(source, /pageSize: SUPPORT_PAGE_SIZE/);
  assert.equal((source.match(/page_size=\$\{pageSize\}/g) || []).length, 2);
});

test("Product Support matching ignores case, spacing, punctuation, and superscript plus", () => {
  assert.equal(supportProductMatchKey(" HB8 Lite 4G 3K⁺ Kit "), "hb8lite4g3k+kit");
  assert.equal(supportProductMatchKey("hb8-lite-4g-3k+kit"), "hb8lite4g3k+kit");
});

test("Product Support preview selects one exact support product", () => {
  const result = planProductSupportBinding({
    localProducts: [{ goods_id: 900, name: "HB8 Lite 4G 3K+ Kit", inter_goods_id: null }],
    supportProducts: [{ goods_id: 506331, name: "HB8 Lite 4G 3K⁺ Kit" }]
  }, "HB8 Lite 4G 3K⁺ Kit");
  assert.equal(result.status, "ready");
  assert.equal(result.goodsId, "900");
  assert.equal(result.supportGoodsId, "506331");
});

test("Product Support preview reports an already correct binding", () => {
  const result = planProductSupportBinding({
    localProducts: [{ goods_id: 900, name: "DL10", inter_goods_id: 421264 }],
    supportProducts: [{ goods_id: 421264, name: "DL10" }]
  }, "DL10");
  assert.equal(result.status, "no-change");
});

test("Product Support preview never guesses between duplicate support products", () => {
  const result = planProductSupportBinding({
    localProducts: [{ goods_id: 900, name: "DP2 Pro", inter_goods_id: null }],
    supportProducts: [
      { goods_id: 351650, name: "DP2 Pro" },
      { goods_id: 501203, name: "DP2 Pro" }
    ]
  }, "DP2 Pro");
  assert.equal(result.status, "ambiguous-support-product");
  assert.equal(result.candidates.length, 2);
});

test("Product Support binding is opt-in for API callers", () => {
  assert.equal(productSupportBindingEnabled({ bindProductSupport: "1" }), true);
  assert.equal(productSupportBindingEnabled({}), false);
});
