const test = require("node:test");
const assert = require("node:assert/strict");
const { createContentSync } = require("./product-content-sync");
const {
  validateRevisionRequest, contentSyncFingerprint, contentSyncDifference, contentSyncCustomFieldChanges
} = require("./product-revision-sync");

function setup() {
  const desired = '<p>New</p><img src="new.jpg">';
  const sites = ["hq", "fr", "de", "uk"].map(siteCode => ({ siteCode }));
  const snapshot = overview => ({
    goodsId: "42", detail: { overview, specifications: "keep" }, pcView: { customs: [] }
  });
  const writes = [];
  const calls = [];
  const feature = createContentSync({
    getCampaignSites: () => sites, readCampaignConfig: () => ({}), validateRevisionRequest,
    readSource: async () => ({ snapshot: snapshot(desired) }),
    prepareSiteSession: async site => ({ page: site.siteCode }),
    productExistsInCurrentSite: async page => ({ exists: page !== "uk" }),
    readProductSnapshot: async page => {
      calls.push(page);
      return snapshot(page === "fr" ? '<p>Old</p><img src="old.jpg">' : desired);
    },
    saveProductContentAndVerify: async args => {
      writes.push(args);
      return { after: snapshot(args.overview), readback: { verification: { detail: true } } };
    },
    normalize: value => String(value || "").trim(),
    contentSyncFingerprint, contentSyncDifference, contentSyncCustomFieldChanges
  });
  const body = { productName: "CP8", targets: sites.slice(1) };
  return { body, feature, writes, calls };
}

test("direct sync reads each existing target once, writes only changes and reports text and image edits", async () => {
  const { body, feature, writes, calls } = setup();
  const result = await feature.executeContentSync(body, []);
  assert.deepEqual(calls, ["fr", "de"]);
  assert.deepEqual(result.results.map(item => item.status), ["completed", "no-change", "skipped"]);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].specifications, "keep");
  assert.equal(writes[0].fillAdsProductTitle, false);
  assert.deepEqual(result.results[0].overviewChanges.map(item => item.before), ["Old", '<img src="old.jpg">']);
});

test("direct sync refuses album updates and normal submit still rejects stale previews", async () => {
  const { body, feature, writes } = setup();
  await assert.rejects(feature.executeContentSync({ ...body, productAlbumImageUrl: "test.jpg" }, []), /预览/);
  const preview = await feature.previewContentSync(body, []);
  assert.equal(preview.results[0].overviewChanges[0].after, "New");
  await assert.rejects(feature.submitContentSync(body, []), /预览/);
  const result = await feature.submitContentSync({
    ...body, expectedSourceFingerprint: preview.source.fingerprint,
    expectedTargetFingerprints: { fr: "stale" }
  }, []);
  assert.equal(result.failedCount, 1);
  assert.equal(writes.length, 0);
});

test("TASK_CANCELLED aborts preview and direct sync immediately instead of continuing remaining sites", async () => {
  const sites = ["hq", "fr", "de", "uk"].map(siteCode => ({ siteCode }));
  const visited = [];
  const cancelError = Object.assign(new Error("任务已由用户停止。"), { code: "TASK_CANCELLED" });
  const feature = createContentSync({
    getCampaignSites: () => sites,
    readCampaignConfig: () => ({}),
    validateRevisionRequest,
    readSource: async () => ({
      snapshot: { goodsId: "42", detail: { overview: "<p>New</p>", specifications: "" }, pcView: { customs: [] } }
    }),
    prepareSiteSession: async site => {
      visited.push(site.siteCode);
      if (site.siteCode === "fr") throw cancelError;
      return { page: site.siteCode };
    },
    productExistsInCurrentSite: async () => ({ exists: true }),
    readProductSnapshot: async () => ({ goodsId: "42", detail: { overview: "", specifications: "" }, pcView: { customs: [] } }),
    saveProductContentAndVerify: async () => { throw new Error("should not save"); },
    normalize: value => String(value || "").trim(),
    contentSyncFingerprint,
    contentSyncDifference,
    contentSyncCustomFieldChanges
  });
  const body = { productName: "CP8", targets: sites.slice(1) };

  await assert.rejects(feature.previewContentSync(body, []), (err) => err.code === "TASK_CANCELLED");
  assert.deepEqual(visited, ["fr"]);

  visited.length = 0;
  await assert.rejects(feature.executeContentSync(body, []), (err) => err.code === "TASK_CANCELLED");
  assert.deepEqual(visited, ["fr"]);
});

test("direct sync and normal submit support skipReadbackVerification without touching after.pcView", async () => {
  const sites = ["hq", "fr"].map((siteCode) => ({ siteCode }));
  const writes = [];
  const feature = createContentSync({
    getCampaignSites: () => sites,
    readCampaignConfig: () => ({}),
    validateRevisionRequest,
    readSource: async () => ({
      snapshot: { goodsId: "1", detail: { overview: "<p>New</p>", specifications: "keep" }, pcView: { customs: [] } }
    }),
    prepareSiteSession: async (site) => ({ page: site.siteCode }),
    productExistsInCurrentSite: async () => ({ exists: true }),
    readProductSnapshot: async () => ({
      goodsId: "42", detail: { overview: "<p>Old</p>", specifications: "keep" }, pcView: { customs: [] }
    }),
    saveProductContentAndVerify: async (args) => {
      writes.push(args);
      return {
        after: { goodsId: "42", editUrl: "" },
        readback: { skipped: true, verification: { passed: true, detail: true } }
      };
    },
    normalize: (v) => String(v || "").trim(),
    contentSyncFingerprint,
    contentSyncDifference,
    contentSyncCustomFieldChanges
  });

  const result = await feature.executeContentSync({
    productName: "DL20FVS Plus",
    targets: [{ siteCode: "fr" }],
    skipReadbackVerification: "1"
  }, []);
  assert.equal(result.completedCount, 1);
  assert.equal(result.skipReadbackVerification, true);
  assert.equal(result.results[0].readbackSkipped, true);
  assert.equal(result.results[0].detail, "skipped-readback");
  assert.equal(writes[0].skipReadbackVerification, true);
});
