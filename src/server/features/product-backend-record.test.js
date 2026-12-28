const test = require("node:test");
const assert = require("node:assert/strict");
const {
  goodsIdFromEditorUrl,
  readProductBackendRecord,
  pcViewFromBackendRecord
} = require("./product-backend-record");

test("product editor ids are accepted only from approved backend URLs", () => {
  assert.equal(goodsIdFromEditorUrl("https://new-shop.ezvizlife.com/goods/edit/351650"), "351650");
  assert.equal(goodsIdFromEditorUrl("https://new-eu-shop.ezvizlife.com/goods/edit/123"), "123");
  assert.equal(goodsIdFromEditorUrl("https://shop.ezvizlife.com/goods/add?id=456"), "456");
  assert.equal(goodsIdFromEditorUrl("https://evil.example/goods/edit/123"), "");
  assert.equal(goodsIdFromEditorUrl("http://new-shop.ezvizlife.com/goods/edit/123"), "");
});

test("product backend reader verifies the id and name before returning data", async () => {
  const visited = [];
  const page = {
    url: () => "https://new-shop.ezvizlife.com/goods/edit/351650",
    request: { async get(url) {
      visited.push(url);
      return { ok: () => true, status: () => 200,
        json: async () => ({ status: true, data: { goods_id: 351650, name: "DP2 Pro" } }) };
    } }
  };
  const record = await readProductBackendRecord(page, { productName: "DP2 Pro" });
  assert.equal(record.goods_id, 351650);
  assert.deepEqual(visited, ["https://shop.ezvizlife.com/goods/edit-goods?goods_id=351650"]);
  await assert.rejects(readProductBackendRecord(page, { productName: "Other" }), /产品名称不一致/);
});

test("product backend reader rejects mismatched product records", async () => {
  const page = {
    url: () => "https://new-shop.ezvizlife.com/goods/edit/351650",
    request: { async get() {
      return { ok: () => true, status: () => 200,
        json: async () => ({ status: true, data: { goods_id: 123, name: "DP2 Pro" } }) };
    } }
  };
  await assert.rejects(readProductBackendRecord(page), /goods_id 不一致/);
});

test("product backend reader uses new-shop get-detail API when post is available", async () => {
  for (const host of ["new-shop.ezvizlife.com", "new-eu-shop.ezvizlife.com"]) {
    const calls = [];
    const page = {
      url: () => `https://${host}/goods/edit/351650`,
      evaluate: async () => "https://sgpshop-api.ezvizlife.com",
      request: {
        async get() { throw new Error("legacy GET should not be called"); },
        async post(url, options) {
          calls.push({ url, data: options.data });
          return {
            ok: () => true,
            status: () => 200,
            json: async () => ({
              code: 200,
              data: {
                goodsId: 351650,
                goodsName: "Solar panel 3W",
                goodsCode: "SP-3W",
                brief: "Solar brief",
                isSearch: true,
                setUptime: 1,
                goodsCatId: 7,
                goodsTypeId: 24,
                pcDetail: {
                  summary: "<p>Overview</p>",
                  ext: [{ nameKey: "Specification", nameValue: "<p>Spec</p>" }]
                },
                mobileDetail: { summary: "<p>Mobile</p>", ext: [] },
                images: [{ imageId: 1, imageUrl: "https://mfs.ezvizlife.com/a.png" }],
                products: [{ productId: 99 }]
              }
            })
          };
        }
      }
    };
    const record = await readProductBackendRecord(page, { productName: "Solar panel 3W" });
    assert.deepEqual(calls, [{ url: "https://sgpshop-api.ezvizlife.com/goods/get-detail", data: { goodsId: 351650 } }]);
    assert.equal(record.goods_id, 351650);
    assert.equal(record.name, "Solar panel 3W");
    assert.equal(record.bn, "SP-3W");
    assert.equal(record.brief, "Solar brief");
    assert.equal(record.is_search, 1);
    assert.equal(record.set_uptime, 1);
    assert.equal(record.summary_intro, "<p>Overview</p>");
    assert.equal(record.mobile_summary_intro, "<p>Mobile</p>");
    assert.equal(record.images.length, 1);
    assert.equal(record.spec.length, 1);
    assert.equal(record._source, "new-shop");
    assert.deepEqual(pcViewFromBackendRecord(record), {
      summary: "<p>Overview</p>",
      customs: [{ name: "Specification", value: "<p>Spec</p>" }]
    });
  }
});

test("product backend reader rejects mismatched goodsId or goodsName on new-shop API", async () => {
  const makePage = (data) => ({
    url: () => "https://new-shop.ezvizlife.com/goods/edit/351650",
    request: {
      async post() {
        return { ok: () => true, status: () => 200, json: async () => ({ code: 200, data }) };
      }
    }
  });
  await assert.rejects(
    readProductBackendRecord(makePage({ goodsId: 999, goodsName: "Solar panel 3W" })),
    /goods_id 不一致/
  );
  await assert.rejects(
    readProductBackendRecord(makePage({ goodsId: 351650, goodsName: "Other" }), { productName: "Solar panel 3W" }),
    /产品名称不一致/
  );
});

test("backend record maps Overview and custom Specification fields", () => {
  assert.deepEqual(pcViewFromBackendRecord({
    summary_intro: "<p>Overview</p>",
    extra: [{ name_key: "Specification", name_value: "<p>Spec</p>" }]
  }), {
    summary: "<p>Overview</p>",
    customs: [{ name: "Specification", value: "<p>Spec</p>" }]
  });
});
