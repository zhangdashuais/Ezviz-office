const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const XLSX = require("xlsx");
const {
  applyWtbLinksToMap,
  parseWtbWorkbook,
  createWtbFeature
} = require("./wtb");

function writeWorkbook(sheets) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wtb-test-"));
  const filePath = path.join(tempDir, "wtb.xlsx");
  const workbook = XLSX.utils.book_new();
  sheets.forEach(({ name, rows }) => {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  });
  XLSX.writeFile(workbook, filePath);
  return { tempDir, filePath };
}

function createPlanFeature() {
  const config = {
    sites: [
      { name: "Viet Nam", siteCode: "vn", url: "https://www.ezviz.com/vn", enabled: true },
      { name: "Indonesia", siteCode: "id", url: "https://www.ezviz.com/id", enabled: true }
    ]
  };
  return createWtbFeature({
    fs,
    path,
    readCampaignConfig: () => config,
    requireSingleCampaignSite(currentConfig, body) {
      const codes = Array.isArray(body.sites) ? body.sites : JSON.parse(body.sites || "[]");
      if (codes.length !== 1) throw new Error("WTB 一次只允许选择一个站点。");
      return currentConfig.sites.find((site) => site.siteCode === codes[0]);
    }
  });
}

test("WTB 模板解析配置页并跳过填写说明", (t) => {
  const temp = writeWorkbook([
    {
      name: "WTB配置",
      rows: [
        ["Product", "Product Page URL", "Channel", "Purchasing Link"],
        ["H8c", "https://www.ezviz.com/id/product/h8c/1", "Shopee", "https://shopee.co.id/h8c"]
      ]
    },
    {
      name: "填写说明",
      rows: [
        ["字段", "是否必填", "填写规范"],
        ["Product", "是", "产品名称"]
      ]
    }
  ]);
  t.after(() => fs.rmSync(temp.tempDir, { recursive: true, force: true }));
  assert.deepEqual(parseWtbWorkbook(temp.filePath), [{
    sheetNumber: 1,
    sheetName: "WTB配置",
    rowNumber: 2,
    productName: "H8c",
    productPageUrl: "https://www.ezviz.com/id/product/h8c/1",
    platform: "Shopee",
    url: "https://shopee.co.id/h8c"
  }]);
});

test("WTB 非说明工作表缺少必填表头时给出清晰错误", (t) => {
  const temp = writeWorkbook([{
    name: "错误数据",
    rows: [["Product", "Channel"], ["H8c", "Shopee"]]
  }]);
  t.after(() => fs.rmSync(temp.tempDir, { recursive: true, force: true }));
  assert.throws(
    () => parseWtbWorkbook(temp.filePath),
    /工作表“错误数据”的表头需要包含 Product、Channel、Purchasing Link/
  );
});

test("WTB 使用下拉框选择的单个站点，并校验 Product Page URL 与其一致", (t) => {
  const temp = writeWorkbook([{
    name: "WTB配置",
    rows: [
      ["Product", "Product Page URL", "Channel", "Purchasing Link"],
      ["H8c", "https://www.ezviz.com/vn/product/h8c/1", "TikTok Shop", "https://shop.example/h8c"]
    ]
  }]);
  t.after(() => fs.rmSync(temp.tempDir, { recursive: true, force: true }));
  const feature = createPlanFeature();

  const plan = feature.buildWtbPlan(
    { sites: JSON.stringify(["vn"]) },
    { excel: [{ path: temp.filePath }] }
  );
  assert.equal(plan.site.siteCode, "vn");
  assert.equal(plan.siteSource, "manual-selection-validated-by-product-page-url");

  assert.throws(
    () => feature.buildWtbPlan(
      { sites: JSON.stringify(["id"]) },
      { excel: [{ path: temp.filePath }] }
    ),
    /Product Page URL 属于 Viet Nam \(vn\).*与下拉框选择的 Indonesia \(id\) 不一致/
  );
});

test("WTB 直接请求只更新目标平台链接并保留排序", () => {
  const current = {
    Amazon: { href_url: "https://old.example/amazon", sort: "10" },
    "Media Markt": { href_url: "https://old.example/mm", sort: "20" }
  };
  const result = applyWtbLinksToMap(current, [
    { platform: "amazon", url: "https://new.example/amazon" },
    { platform: "media-markt", url: "https://new.example/mm" }
  ]);

  assert.deepEqual(result.whereToBuy, {
    Amazon: { href_url: "https://new.example/amazon", sort: "10" },
    "Media Markt": { href_url: "https://new.example/mm", sort: "20" }
  });
  assert.equal(current.Amazon.href_url, "https://old.example/amazon");
});

test("WTB 直接请求拒绝后台未配置的平台", () => {
  assert.throws(
    () => applyWtbLinksToMap(
      { Amazon: { href_url: "", sort: "" } },
      [{ platform: "Shopee", url: "https://shopee.example/product" }]
    ),
    /后台未配置这些购买平台：Shopee.*当前可用平台：Amazon/
  );
});

test("WTB 渠道简称可以匹配带 Shop 或 Store 的后台平台", () => {
  const result = applyWtbLinksToMap({
    "TikTok Shop": { href_url: "", sort: "10" },
    Amazon: { href_url: "", sort: "20" }
  }, [
    { platform: "TIKtok", url: "https://shop.tiktok.example/product" },
    { platform: "Amazon Store", url: "https://amazon.example/product" }
  ]);

  assert.equal(result.whereToBuy["TikTok Shop"].href_url, "https://shop.tiktok.example/product");
  assert.equal(result.whereToBuy.Amazon.href_url, "https://amazon.example/product");
  assert.deepEqual(result.applied.map((item) => item.platform), ["TikTok Shop", "Amazon"]);
});

test("WTB 渠道简称命中多个后台平台时要求填写完整名称", () => {
  assert.throws(
    () => applyWtbLinksToMap({
      "TikTok Shop": { href_url: "", sort: "" },
      "TikTok Official Shop": { href_url: "", sort: "" }
    }, [{ platform: "TikTok", url: "https://shop.tiktok.example/product" }]),
    /TikTok（TikTok Shop, TikTok Official Shop）.*请填写更完整的渠道名称/
  );
});

test("WTB 前台平台跳转允许同域重定向路径但拒绝错误电商域名", () => {
  const { retailerTargetMatches } = createPlanFeature()._test;
  assert.equal(
    retailerTargetMatches(
      "https://shop.tiktok.com/view/product/123",
      "https://shop.tiktok.com/view/product/123?region=VN"
    ),
    true
  );
  assert.equal(
    retailerTargetMatches(
      "https://www.lazada.vn/products/example.html",
      "https://www.tiki.vn/products/example.html"
    ),
    false
  );
});

test("WTB 重复行相同时跳过，冲突链接只跳过对应产品", () => {
  const { groupWtbRows } = createPlanFeature()._test;
  const products = groupWtbRows([
    {
      productName: "H1c",
      productPageUrl: "https://www.ezviz.com/vn/product/h1c/1",
      platform: "TikTok Shop",
      url: "https://shop.tiktok.com/product/1",
      rowNumber: 2
    },
    {
      productName: "H1c",
      productPageUrl: "",
      platform: "tiktok-shop",
      url: "https://shop.tiktok.com/product/1",
      rowNumber: 3
    },
    {
      productName: "H1c",
      productPageUrl: "",
      platform: "TikTok",
      url: "https://shop.tiktok.com/product/2",
      rowNumber: 4
    },
    {
      productName: "TY1 Pro 2K",
      productPageUrl: "",
      platform: "Lazada",
      url: "https://www.lazada.vn/products/ty1.html",
      rowNumber: 5
    }
  ]);
  assert.equal(products.length, 2);
  assert.equal(products[0].links.length, 1);
  assert.equal(products[0].duplicateRowsSkipped.length, 1);
  assert.equal(products[0].inputErrors.length, 1);
  assert.equal(products[1].inputErrors.length, 0);
});

test("WTB 错误分类区分产品缺失、平台缺失、超时和保存错误", () => {
  const { classifyWtbProductError } = createPlanFeature()._test;
  assert.equal(classifyWtbProductError("没有在产品列表中找到产品：H1c"), "product-not-found");
  assert.equal(classifyWtbProductError("后台未配置这些购买平台：Tiki"), "platform-not-available");
  assert.equal(classifyWtbProductError("Timeout 30000ms exceeded"), "timeout");
  assert.equal(classifyWtbProductError("产品保存接口返回异常"), "save-error");
});

test("WTB 前台复查地址只接受后台返回且属于所选站点的产品页", () => {
  const { selectBackendFrontendCandidates } = createPlanFeature()._test;
  const site = { name: "Viet Nam", siteCode: "vn", url: "https://www.ezviz.com/vn" };
  const candidates = selectBackendFrontendCandidates(site, "H8c Pro", [
    {
      source: "backend-product-list-primary",
      key: "productPageUrl",
      value: "https://www.ezviz.com/vn/product/h8c-pro/12345"
    },
    {
      source: "backend-product-model",
      key: "vm.request_path",
      value: "/vn/product/h8c-pro/12345"
    },
    {
      source: "backend-product-list-link",
      key: "rowLink",
      value: "https://www.ezviz.com/id/product/h8c-pro/12345"
    },
    {
      source: "backend-product-list-link",
      key: "rowLink",
      value: "https://shop.ezvizlife.com/goods/add?id=12345"
    },
    {
      source: "backend-product-model",
      key: "vm.home_url",
      value: "https://www.ezviz.com/vn"
    }
  ]);
  assert.deepEqual(candidates.map((item) => item.url), [
    "https://www.ezviz.com/vn/product/h8c-pro/12345"
  ]);
  assert.equal(candidates[0].source, "backend-product-list-primary");
});

test("WTB 前台复查优先使用配置中的 Product Page URL", () => {
  const { selectBackendFrontendCandidates } = createPlanFeature()._test;
  const site = { name: "Viet Nam", siteCode: "vn", url: "https://www.ezviz.com/vn" };
  const candidates = selectBackendFrontendCandidates(site, "H8c Pro", [
    {
      source: "configured-product-page-url",
      key: "productPageUrl",
      value: "https://www.ezviz.com/vn/product/h8c-pro/12345"
    },
    {
      source: "backend-product-list-primary",
      key: "productPageUrl",
      value: "https://www.ezviz.com/vn/product/other/999"
    }
  ]);
  assert.equal(candidates[0].url, "https://www.ezviz.com/vn/product/h8c-pro/12345");
  assert.equal(candidates[0].source, "configured-product-page-url");
});

test("WTB accepts the official ezvizlife product link from td.lb", () => {
  const { selectBackendFrontendCandidates, isOfficialEzvizProductUrl } = createPlanFeature()._test;
  const url = "https://www.ezvizlife.com/inter/en/product/rs20-max/63807";
  assert.equal(isOfficialEzvizProductUrl(url), true);
  const candidates = selectBackendFrontendCandidates(
    { name: "International", siteCode: "hq", url: "https://www.ezviz.com/inter" },
    "RS20 Max",
    [{ source: "backend-product-list-primary", key: "productPageUrl", value: url }]
  );
  assert.equal(candidates[0].url, url);
});

test("WTB forces the legacy shop backend before opening product editor", async () => {
  const visited = [];
  const page = {
    currentUrl: "https://new-vn-shop.ezvizlife.com/goods/index",
    url() {
      return this.currentUrl;
    },
    async goto(url) {
      visited.push(url);
      this.currentUrl = url;
    },
    async waitForTimeout() {}
  };
  const feature = createWtbFeature({
    fs,
    path,
    readCampaignConfig: () => ({
      sites: [
        { name: "Viet Nam", siteCode: "vn", url: "https://www.ezviz.com/vn", enabled: true }
      ]
    }),
    requireSingleCampaignSite(currentConfig) {
      return currentConfig.sites[0];
    },
    openProductEditorByName(openPage, productName) {
      assert.equal(productName, "H8c");
      assert.equal(openPage.url(), "https://shop.ezvizlife.com/goods/index");
      return { productName, editUrl: "https://shop.ezvizlife.com/goods/add?id=123" };
    }
  });

  const result = await feature._test.findAndOpenProductEdit(page, "H8c", []);

  assert.deepEqual(visited, ["https://shop.ezvizlife.com/goods/index"]);
  assert.equal(result.editUrl, "https://shop.ezvizlife.com/goods/add?id=123");
});

test("WTB reads the authenticated identity from the legacy product index", async () => {
  const visited = [];
  const page = {
    currentUrl: "https://new-eu-shop.ezvizlife.com/templates/list",
    url() {
      return this.currentUrl;
    },
    async goto(url) {
      visited.push(url);
      this.currentUrl = url;
    },
    async waitForTimeout() {},
    async evaluate() {
      return "fr114514";
    }
  };
  const feature = createPlanFeature();

  const identity = await feature._test.readWtbAuthenticatedIdentity(page);

  assert.equal(identity, "fr114514");
  assert.deepEqual(visited, ["https://shop.ezvizlife.com/goods/index"]);
});

test("WTB accepts the product index after the legacy URL redirects to new-shop", async () => {
  const visited = [];
  const page = {
    currentUrl: "https://new-shop.ezvizlife.com/templates/list",
    url() { return this.currentUrl; },
    async goto(url) {
      visited.push(url);
      this.currentUrl = "https://new-shop.ezvizlife.com/goods/index";
    },
    async waitForTimeout() {},
    async evaluate() { return "global114514"; }
  };
  const feature = createPlanFeature();
  const identity = await feature._test.readWtbAuthenticatedIdentity(page);
  assert.equal(identity, "global114514");
  assert.deepEqual(visited, ["https://shop.ezvizlife.com/goods/index"]);
});

test("WTB reads the new editor channel API and preserves existing channel metadata", async () => {
  const feature = createPlanFeature();
  const page = {
    url: () => "https://new-shop.ezvizlife.com/goods/edit/351650",
    request: { async post(url, options) {
      assert.deepEqual(options.data, { goodsId: 351650 });
      if (/\/goods\/get-detail$/.test(url)) return {
        ok: () => true, status: () => 200, async json() { return {
          code: 200,
          data: {
            goodsId: 351650, goodsName: "H8c", goodsCode: "H8c", brief: "",
            pcDetail: { summary: "overview", ext: [] },
            mobileDetail: { summary: "", ext: [] },
            goodsExtraInfo: { goodsTitle: "H8c", images: [] },
            images: [], products: []
          }
        }; }
      };
      assert.match(url, /\/goods\/get-where-to-buy$/);
      return { ok: () => true, status: () => 200, async json() { return {
        code: 200,
        data: [{ title: "amazon", hrefUrl: "https://old.example", sort: 5, src: "image.png" }]
      }; } };
    } }
  };
  const state = await feature._test.readWtbEditorState(page);
  assert.deepEqual(state.whereToBuy.amazon, {
    href_url: "https://old.example", sort: 5, src: "image.png"
  });
  const update = await feature._test.buildWtbDirectPayload(page, [
    { platform: "Amazon", url: "https://new.example" }
  ]);
  assert.equal(update.payload.goodsId, 351650);
  assert.equal(update.payload.goodsExtraInfo.goodsTitle, "H8c");
  assert.deepEqual(update.payload.whereToBuy, [
    { title: "amazon", hrefUrl: "https://new.example", sort: 5 }
  ]);
  assert.deepEqual(update.payload.__wtbApplied, [
    { platform: "amazon", url: "https://new.example" }
  ]);
  assert.equal(update.whereToBuy.amazon.sort, 5);
  assert.equal(update.whereToBuy.amazon.src, "image.png");
});

test("WTB new editor fills the matched channel and verifies the modify response", async () => {
  const filled = [];
  const page = {
    url: () => "https://new-shop.ezvizlife.com/goods/edit/351650",
    getByRole(role, options) {
      assert.match(role, /tab|button/);
      if (role === "tab") return { async click() {} };
      assert.match("Submit", options.name);
      return { async click() {} };
    },
    locator(selector) {
      assert.match(selector, /additional_whereToBuy_/);
      if (selector.endsWith('_retailerName"]')) {
        return {
          async evaluateAll() {
            return [{ id: "additional_whereToBuy_0_rows_3_retailerName", platform: "amazon" }];
          }
        };
      }
      return {
        async count() { return 1; },
        async fill(value) { filled.push(value); }
      };
    },
    async waitForResponse(predicate) {
      const response = {
        url: () => "https://sgpshop-api.ezvizlife.com/goods/modify",
        request: () => ({ method: () => "POST" }),
        ok: () => true,
        status: () => 200,
        async json() { return { code: 200 }; }
      };
      assert.equal(predicate(response), true);
      return response;
    }
  };
  const result = await createPlanFeature()._test.postWtbDirectUpdate(page, {
    goodsId: 351650,
    whereToBuy: [{ title: "amazon", hrefUrl: "https://new.example", sort: 5 }],
    __wtbApplied: [{ platform: "amazon", url: "https://new.example" }]
  });
  assert.deepEqual(filled, ["https://new.example"]);
  assert.equal(result.backendStatus, 200);
});
