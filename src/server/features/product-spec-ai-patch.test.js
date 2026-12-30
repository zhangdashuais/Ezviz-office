const assert = require("node:assert/strict");
const test = require("node:test");
const { applySpecOperations, createSpecAiPatch } = require("./product-spec-ai-patch");
const { validateRevisionRequest, contentSyncFingerprint } = require("./product-revision-sync");

test("applySpecOperations enforces unique matchCount === 1 and returns exact diffs", () => {
  const html = '<table><tr><th>View Angle</th><td>70° / 126° / 150°</td></tr><tr><th>Voice Control</th><td>Alexa</td></tr></table>';
  const res = applySpecOperations(html, [
    { type: "replace", targetText: "70° / 126° / 150°", replacementText: "70° / 105° / 132°", summary: "更新视角" },
    { type: "delete", targetText: "<tr><th>Voice Control</th><td>Alexa</td></tr>", replacementText: "", summary: "删除 Voice Control" }
  ]);
  assert.equal(res.changed, true);
  assert.match(res.nextHtml, /70° \/ 105° \/ 132°/);
  assert.doesNotMatch(res.nextHtml, /Voice Control/);
  assert.equal(res.appliedOperations.length, 2);

  assert.throws(
    () => applySpecOperations("<td>dup</td><td>dup</td>", [{ type: "replace", targetText: "dup", replacementText: "x", summary: "dup" }]),
    /匹配了 2 次/
  );
});

test("createSpecAiPatch previews multilingual AI adaptations and submits while preserving Overview", async () => {
  const sites = [
    { siteCode: "hq", name: "Global", enabled: true },
    { siteCode: "es", name: "Espana", enabled: true }
  ];
  const specs = {
    hq: "<table><tr><th>View Angle</th><td>70° / 126° / 150°</td></tr></table>",
    es: "<table><tr><th>Ángulo de visión</th><td>70° / 126° / 150°</td></tr></table>"
  };
  const writes = [];
  const feature = createSpecAiPatch({
    getCampaignSites: () => sites,
    readCampaignConfig: () => ({}),
    validateRevisionRequest,
    prepareSiteSession: async (site) => ({ page: site.siteCode }),
    productExistsInCurrentSite: async () => ({ exists: true }),
    readProductSnapshot: async (page) => ({
      goodsId: page === "hq" ? "275273" : "330003",
      productDescription: "keep-desc",
      detail: {
        overview: "<p>keep-overview</p>",
        specifications: specs[page],
        specificationsFieldName: "Specification"
      },
      pcView: { customs: [] }
    }),
    saveProductContentAndVerify: async (args) => {
      writes.push(args);
      return {
        after: { goodsId: args.goodsId },
        readback: { skipped: Boolean(args.skipReadbackVerification), verification: { passed: true } }
      };
    },
    contentSyncFingerprint,
    normalize: (v) => String(v || "").trim(),
    logLine: () => {},
    runAgy: async ({ prompt }) => {
      const payload = JSON.parse(prompt.split("\n").at(-1));
      const target = payload.siteCode === "es"
        ? "<tr><th>Ángulo de visión</th><td>70° / 126° / 150°</td></tr>"
        : "<tr><th>View Angle</th><td>70° / 126° / 150°</td></tr>";
      const replacement = payload.siteCode === "es"
        ? "<tr><th>Ángulo de visión</th><td>70° / 105° / 132°</td></tr>"
        : "<tr><th>View Angle</th><td>70° / 105° / 132°</td></tr>";
      return JSON.stringify({
        status: "SUCCESS",
        structured_output: {
          noChange: false,
          note: "已按当前语言适配",
          operations: [{ type: "replace", targetText: target, replacementText: replacement, summary: "修改镜头视角" }]
        }
      });
    }
  });

  const preview = await feature.previewSpecAiPatch({
    productName: "DL20FVS Plus",
    targets: [{ siteCode: "hq" }, { siteCode: "es" }],
    specAiInstruction: "镜头视角改为 70° / 105° / 132°"
  }, []);
  assert.equal(preview.readyCount, 2);
  assert.equal(preview.failedCount, 0);

  const expectedTargetFingerprints = Object.fromEntries(preview.results.map((r) => [r.site.siteCode, r.fingerprint]));
  const plannedOperationsBySite = Object.fromEntries(preview.results.map((r) => [r.site.siteCode, r.operations]));

  const submit = await feature.submitSpecAiPatch({
    productName: "DL20FVS Plus",
    targets: [{ siteCode: "hq" }, { siteCode: "es" }],
    expectedTargetFingerprints,
    plannedOperationsBySite,
    skipReadbackVerification: "1"
  }, []);
  assert.equal(submit.completedCount, 2);
  assert.equal(submit.skipReadbackVerification, true);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].overview, "<p>keep-overview</p>");
  assert.equal(writes[0].skipReadbackVerification, true);
  assert.match(writes[1].specifications, /Ángulo de visión/);
  assert.match(writes[1].specifications, /70° \/ 105° \/ 132°/);
});
