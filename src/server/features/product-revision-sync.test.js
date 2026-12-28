const test = require("node:test");
const assert = require("node:assert/strict");
const XLSX = require("xlsx");
const {
  SITE_LANGUAGE_NEEDLES,
  SITE_SPECIFICATION_TITLES,
  extractSpecificationImage,
  parseSpecificationWorkbook,
  resolveWorkbookLanguage,
  buildPcSpecificationHtml,
  specificationVisibleContent,
  normalizeSpecificationLayout,
  readDetailFromPcView,
  revisionPreviewStatus,
  isSpecificationLanguageOnly,
  isSpecificationOnly,
  isLanguagePackageOnly,
  isForceTranslationOverwrite,
  isRedOnlyLanguage,
  isRedOnlySpec,
  isSkipReadbackVerification,
  usesPublishingLanguageRules,
  effectiveProductDescriptionForScope,
  normalizeInternationalImageUrl,
  internationalListSource,
  validateRevisionRequest,
  validateDirectRevision,
  applyContentOperations,
  applySpecificationOperations,
  buildCommonRevisionTargets,
  applyAutoSpecificationFieldName,
  resolveProductDescription,
  findSpecificationDetailField,
  productSnapshotStabilitySignature,
  contentSyncFingerprint,
  contentSyncDifference,
  contentSyncCustomFieldChanges,
  normalizeProductAvailabilityName,
  buildProductAvailabilityQueries,
  japanProductAvailabilityNameVariants,
  buildProductAvailabilityQueriesForSite,
  productAvailabilityMatchNamesForSite,
  parseProductSearchResults,
  retryProductReadback,
  specificationTitleForSite,
  specificationFieldTitleForSite,
  fillAdsAdditionalProductTitle,
  buildNewShopRevisionPayload,
  normalizeJapanPublishingProductName,
  publishingProductNameForSite,
  LEGACY_INT_GOODS_URL
} = require("./product-revision-sync");

test("new selectable sites have language and Specification mappings", () => {
  assert.deepEqual(SITE_LANGUAGE_NEEDLES.sas, ["english"]);
  assert.deepEqual(SITE_LANGUAGE_NEEDLES.hu, ["hungarian", "magyar"]);
  assert.deepEqual(SITE_LANGUAGE_NEEDLES.gr, ["greek", "ελληνικά"]);
  assert.equal(SITE_SPECIFICATION_TITLES.sas, "Specifications");
  assert.equal(SITE_SPECIFICATION_TITLES.hu, "Műszaki adatok");
  assert.equal(SITE_SPECIFICATION_TITLES.gr, "Προδιαγραφές");
});

test("my, id, and in sites use English and Specification field title while still recognizing legacy Spesifikasi fields", () => {
  ["my", "id", "in"].forEach((siteCode) => {
    assert.deepEqual(SITE_LANGUAGE_NEEDLES[siteCode], ["english"]);
    assert.equal(SITE_SPECIFICATION_TITLES[siteCode], "Specifications");
    assert.equal(specificationTitleForSite(siteCode), "Specifications");
    assert.equal(specificationFieldTitleForSite(siteCode), "Specification");
  });
  ["hq", "us", "ca", "au", "uk", "eu", "af", "sas"].forEach((siteCode) => {
    assert.equal(specificationFieldTitleForSite(siteCode), "Specification");
  });
  const parsedWorkbook = {
    languages: [
      { header: "1_English (English-英文)", index: 0, title: "Specifications", rows: [] },
      { header: "36_indonesia(Indonesian-印尼语)", index: 1, title: "Spesifikasi", rows: [] }
    ]
  };
  ["my", "id", "in"].forEach((siteCode) => {
    assert.equal(resolveWorkbookLanguage(parsedWorkbook, { siteCode }).header, "1_English (English-英文)");
  });
  assert.equal(findSpecificationDetailField([{ name: "Spesifikasi", value: "<table></table>" }])?.name, "Spesifikasi");
});

test("revision option helpers parse red-only and skip-readback flags safely", () => {
  assert.equal(isRedOnlyLanguage({}), false);
  assert.equal(isRedOnlyLanguage({ redOnlyLanguage: "1" }), true);
  assert.equal(isRedOnlySpec({ redOnlySpec: "true" }), true);
  assert.equal(isRedOnlySpec({ redOnlySpec: "0" }), false);
  assert.equal(isSkipReadbackVerification({ skipReadbackVerification: "on" }), true);
  assert.equal(isSkipReadbackVerification({}), false);
});

test("parseSpecificationWorkbook records Excel formula errors like #VALUE! for warning", () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ["1_English (English-英文)", ""],
    ["Specifications", ""],
    ["Color", "#VALUE!"],
    ["Panel Size", "360 x 67 x 27 mm"]
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "Spec");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const parsed = parseSpecificationWorkbook(buf);
  assert.equal(parsed.languages[0].formulaErrors.length, 1);
  assert.equal(parsed.languages[0].formulaErrors[0].value, "#VALUE!");
  assert.equal(parsed.languages[0].formulaErrors[0].rowNumber, 3);
});

test("new editor revision payload changes only requested product fields", () => {
  const source = {
    goodsId: 351650, goodsName: "DP2 Pro", goodsCode: "DP2 Pro", brief: "Old description",
    pcDetail: { summary: "Old overview", ext: [
      { nameKey: "Specifications", nameValue: "Old spec" },
      { nameKey: "Other", nameValue: "Keep" }
    ] }, goodsExtraInfo: { goodsTitle: "Existing ads title", images: ["ad.png"] },
    images: [{ imageId: 12, imageUrl: "album.png", isDefault: true }],
    products: [{ productId: 7, isOnsale: true, productBn: "SKU", productSpec: [], salePrice: "5.00", marketPrice: "0.00", store: 2 }],
    isSearch: 1, setUptime: 1
  };
  const next = buildNewShopRevisionPayload(source, {
    overview: "New overview", specifications: "New spec",
    productDescription: "New description", productTitle: "DP2 Pro",
    currentProductTitle: "DP2 Pro"
  }, [{ title: "amazon", hrefUrl: "https://shop.example", sort: "5" }]);
  assert.equal(next.pcDetail.summary, "New overview");
  assert.equal(next.pcDetail.ext[0].nameValue, "New spec");
  assert.equal(next.brief, "New description");
  assert.equal(next.pcDetail.ext[1].nameValue, "Keep");
  assert.deepEqual(next.images, source.images);
  assert.equal(next.isSearch, true);
  assert.equal(next.setUptime, 1);
  assert.equal(next.goodsExtraInfo.goodsTitle, "Existing ads title");
  assert.deepEqual(next.whereToBuy, [{ title: "amazon", hrefUrl: "https://shop.example", sort: 5 }]);
  assert.equal(next.products[0].productId, 7);
  assert.deepEqual(source.pcDetail.ext[0], { nameKey: "Specifications", nameValue: "Old spec" });
});

test("publishing replaces a Spec field without requiring an existing image", () => {
  const oldSpec = '<table><tr><td>Old specification</td></tr></table>';
  const source = {
    goodsId: 123, goodsName: "CP8", brief: "Keep description",
    pcDetail: { summary: "Keep overview", ext: [
      { nameKey: "FAQ", nameValue: "Keep FAQ" },
      { nameKey: "Spec", nameValue: oldSpec }
    ] }
  };
  const before = readDetailFromPcView({ customs: source.pcDetail.ext.map((item) => ({
    name: item.nameKey, value: item.nameValue
  })) });
  assert.equal(before.specificationsFound, true);
  const image = extractSpecificationImage(before.specifications);
  assert.deepEqual(image, { src: "", alt: "", emptyPlaceholder: true });
  const html = buildPcSpecificationHtml({ title: "Specifications", rows: [[
    { name: "A1", value: "Resolution" }, { name: "B1", value: "4K" }
  ]] }, image);
  assert.match(html, /4K/);
  assert.doesNotMatch(html, /<img\b/);
  const next = buildNewShopRevisionPayload(source, {
    overview: source.pcDetail.summary, specifications: html,
    productDescription: source.brief, productTitle: "CP8", currentProductTitle: "CP8",
    specificationFieldName: before.specificationsFieldName,
    nextSpecificationFieldName: "Specifications"
  });
  const after = readDetailFromPcView({ customs: next.pcDetail.ext.map((item) => ({
    name: item.nameKey, value: item.nameValue
  })) });
  assert.equal(after.specifications, html);
  assert.equal(after.specificationsFieldName, "Specifications");
  assert.deepEqual(next.pcDetail.ext[0], source.pcDetail.ext[0]);
  assert.equal(next.pcDetail.summary, source.pcDetail.summary);
  assert.equal(next.brief, source.brief);
  assert.equal(source.pcDetail.ext[1].nameValue, oldSpec);
});

test("an empty existing Specification can be populated without an image", () => {
  assert.deepEqual(extractSpecificationImage(""), { src: "", alt: "", emptyPlaceholder: true });
  assert.equal(readDetailFromPcView({ customs: [{ name: " Spec ", value: "" }] }).specificationsFound, true);
  assert.equal(readDetailFromPcView({ customs: [{ name: "Specificaton", value: "legacy typo" }] }).specificationsFound, true);
});

test("international product copy always uses the legacy global page", () => {
  assert.equal(LEGACY_INT_GOODS_URL, "https://shop.ezvizlife.com/goods/int-goods-list");
});

test("international copy fingerprint ignores volatile list fields but keeps the product identity", () => {
  const preview = internationalListSource("TY1 Pro 3K", {
    goodsId: "59863", brief: "old brief", imageUrl: "https://example.com/old.jpg"
  });
  const refreshedList = internationalListSource("TY1 Pro 3K", {
    goodsId: "59863", brief: "new brief", imageUrl: "https://example.com/new.jpg"
  });
  const differentProduct = internationalListSource("TY1 Pro 3K", { goodsId: "99999" });
  assert.equal(preview.fingerprint, refreshedList.fingerprint);
  assert.notEqual(preview.fingerprint, differentProduct.fingerprint);
});

test("Japan publishing converts resolution labels in product names but keeps 4K", () => {
  assert.equal(normalizeJapanPublishingProductName("TY1 G1 1080P"), "TY1 G1 2MP");
  assert.equal(normalizeJapanPublishingProductName("H6c 2K"), "H6c 3MP");
  assert.equal(normalizeJapanPublishingProductName("H6c 2K+"), "H6c 4MP");
  assert.equal(normalizeJapanPublishingProductName("H9c 3K"), "H9c 5MP");
  assert.equal(normalizeJapanPublishingProductName("H8c Pro 4K"), "H8c Pro 4K");
  assert.equal(publishingProductNameForSite("H9c 3K", "jp"), "H9c 5MP");
  assert.equal(publishingProductNameForSite("H9c 3K", "de"), "H9c 3K");
});

test("Specification and language-only scope preserves unrelated product content", () => {
  assert.equal(isSpecificationLanguageOnly({ updateScope: "specification-language" }), true);
  assert.equal(isSpecificationLanguageOnly({}), false);
  assert.equal(isSpecificationOnly({ updateScope: "specification-only" }), true);
  assert.equal(isLanguagePackageOnly({ updateScope: "language-only" }), true);
});

test("only publishing and content-only updates use publishing language rules", () => {
  assert.equal(usesPublishingLanguageRules({}, true), true);
  assert.equal(usesPublishingLanguageRules({ updateScope: "specification-language" }), true);
  assert.equal(usesPublishingLanguageRules({ updateScope: "language-only" }), false);
  assert.equal(usesPublishingLanguageRules({ updateScope: "revision" }), false);
  assert.equal(usesPublishingLanguageRules({ updateScope: "common" }), false);
});

test("Specification and language-only scope updates Product Description when Datasheet provides it", () => {
  assert.equal(effectiveProductDescriptionForScope(true, "Old description", {
    description: "Nieuwe beschrijving"
  }), "Nieuwe beschrijving");
  assert.equal(effectiveProductDescriptionForScope(true, "Old description", {
    description: "Old description",
    inherited: true
  }), "Old description");
});

test("fills empty Ads Additional Information product title from product name", () => {
  const model = {
    title: "",
    adsAdditionalInformation: {
      productTitle: "",
      nested: { product_title: "Existing Ad Title" }
    }
  };
  assert.equal(fillAdsAdditionalProductTitle(model, "  H8c Pro 4K  "), true);
  assert.equal(model.title, "");
  assert.equal(model.adsAdditionalInformation.productTitle, "H8c Pro 4K");
  assert.equal(model.adsAdditionalInformation.nested.product_title, "Existing Ad Title");
});

test("overwrites Ads product title when Japan publishing renames the product", () => {
  const model = { adsAdditionalInformation: { productTitle: "H9c 3K" } };
  assert.equal(fillAdsAdditionalProductTitle(model, "H9c 5MP", true), true);
  assert.equal(model.adsAdditionalInformation.productTitle, "H9c 5MP");
});

test("common product revision expands multiple countries and products into independent targets", () => {
  const result = buildCommonRevisionTargets({
    sites: ["de", "fr", "de"],
    productNames: "CP8\nH9c"
  }, [
    { siteCode: "de", name: "Germany" },
    { siteCode: "fr", name: "France" },
    { siteCode: "it", name: "Italy", enabled: false }
  ]);
  assert.deepEqual(result.targets.map(({ site, productName }) => `${site.siteCode}:${productName}`), [
    "de:CP8", "de:H9c", "fr:CP8", "fr:H9c"
  ]);
});

test("common product revision can target only the Specification custom field name", () => {
  assert.deepEqual(applyAutoSpecificationFieldName({
    revisionType: "detail",
    autoSpecificationFieldName: "true",
    specificationOperations: [{ type: "replace", targetText: "old", replacementText: "new" }]
  }, "de"), {
    revisionType: "specification",
    autoSpecificationFieldName: "true",
    specificationOperations: [],
    specificationFieldName: "Technische Daten"
  });
});

test("retries stale product readback without resubmitting the save", async () => {
  let reads = 0;
  let waits = 0;
  const result = await retryProductReadback(
    async () => ({ detail: reads++ ? "new" : "old" }),
    (snapshot) => ({ passed: snapshot.detail === "new" }),
    { wait: async () => { waits += 1; } }
  );
  assert.equal(result.snapshot.detail, "new");
  assert.equal(result.attempt, 2);
  assert.equal(reads, 2);
  assert.equal(waits, 1);
});

test("direct product revision validates Detail and applies delete/replace operations", () => {
  const request = validateDirectRevision({
    revisionType: "specification",
    siteCode: "de",
    productName: "CP8",
    detailHtml: "<section>new detail</section>",
    specificationOperations: [
      { type: "delete", targetText: "REMOVE" },
      { type: "replace", targetText: "OLD", replacementText: "NEW" }
    ]
  });
  assert.equal(request.productName, "CP8");
  const result = applySpecificationOperations("A REMOVE B OLD", request.operations);
  assert.equal(result.value, "A  B NEW");
  assert.deepEqual(result.results.map((item) => item.matchCount), [1, 1]);
});

test("Specification frame-rate deletion preserves the site's remaining text", () => {
  const request = validateDirectRevision({
    revisionType: "specification",
    siteCode: "de",
    productName: "H1c",
    specificationOperations: [{ type: "delete-frame-rate" }]
  });
  const result = applySpecificationOperations(
    "<td>Max:25fps; Selbstanpassend bei Netzwerkübertragung</td>"
      + "<td>Max. 15 fps；テキスト</td>",
    request.operations
  );
  assert.equal(result.value, "<td>Selbstanpassend bei Netzwerkübertragung</td><td>テキスト</td>");
  assert.equal(result.results[0].matchCount, 2);
  assert.throws(() => validateDirectRevision({
    revisionType: "detail",
    siteCode: "de",
    productName: "H1c",
    detailOperations: [{ type: "delete-frame-rate" }]
  }), /只允许用于 Specification/);
});

test("Wi-Fi 6 Specification cleanup replaces the HaLow phrase and removes all spaced 802.11ax variants", () => {
  const request = validateDirectRevision({
    revisionType: "specification",
    siteCode: "de",
    productName: "CP8",
    specificationOperations: [{ type: "sanitize-wifi6" }]
  });
  const result = applySpecificationOperations(
    "<td>Wi-Fi 6: IEEE 802. 11b/g/a/n/ac/ax Wi-Fi HaLow: IEEE 802.11ah</td>"
      + "<td>Other: IEEE 802 . 11ax; 802.11ax</td>",
    request.operations
  );
  assert.equal(
    result.value,
    "<td>Wi-Fi : IEEE 802.11b/g/a/n/ac Wi-Fi HaLow: IEEE 802.11ah</td><td>Other: IEEE ; </td>"
  );
  assert.equal(result.results[0].phraseMatchCount, 1);
  assert.equal(result.results[0].axMatchCount, 2);
  assert.equal(result.results[0].matchCount, 3);
  assert.doesNotMatch(result.value, /802\s*\.\s*11ax/i);
});

test("Wi-Fi 6 Specification cleanup reports no change instead of failing when a product has no Wi-Fi 6 text", () => {
  const result = applySpecificationOperations("<td>Wi-Fi: IEEE 802.11b/g/n/ac</td>", [{ type: "sanitize-wifi6" }]);
  assert.equal(result.value, "<td>Wi-Fi: IEEE 802.11b/g/n/ac</td>");
  assert.equal(result.results[0].matchCount, 0);
});

test("Detail and Specification direct revisions validate independently", () => {
  const detail = validateDirectRevision({
    revisionType: "detail", siteCode: "de", productName: "CP8", detailHtml: "<main>new</main>"
  });
  assert.equal(detail.revisionType, "detail");
  assert.deepEqual(detail.operations, []);
  const specification = validateDirectRevision({
    revisionType: "specification", siteCode: "de", productName: "CP8",
    specificationOperations: [{ type: "delete", targetText: "obsolete" }]
  });
  assert.equal(specification.revisionType, "specification");
  assert.equal(specification.detailHtml, "");
});

test("content sync fingerprint only tracks goods id and Details", () => {
  const first = {
    goodsId: "123",
    detail: { overview: "<p>Overview</p>", specifications: "<p>Spec</p>" },
    productDescription: "Old description"
  };
  const unrelatedChange = { ...first, productDescription: "New description" };
  const detailChange = {
    ...first,
    detail: { ...first.detail, overview: "<p>Changed</p>" }
  };
  assert.equal(contentSyncFingerprint(first), contentSyncFingerprint(unrelatedChange));
  assert.equal(contentSyncFingerprint(first), contentSyncFingerprint({
    ...first,
    detail: { ...first.detail, specifications: "<p>Changed spec</p>" }
  }));
  assert.notEqual(contentSyncFingerprint(first), contentSyncFingerprint(detailChange));
});

test("content sync can compare Overview when a local custom field name is unknown", () => {
  const detail = readDetailFromPcView({
    summary: "<p>Overview</p>",
    customs: [{ name: "تحديد", value: "Local specifications" }]
  });
  assert.equal(detail.overview, "<p>Overview</p>");
  assert.equal(detail.specificationsFound, false);
  assert.equal(contentSyncFingerprint({ goodsId: "123", detail }), contentSyncFingerprint({
    goodsId: "123", detail: { overview: "<p>Overview</p>" }
  }));
});

test("content sync ignores backend-only custom field metadata but reports real content changes", () => {
  const before = [
    { name: "Specifications", value: "<p>Original</p>", id: 1 },
    { name: "FAQ", value: "Keep" }
  ];
  const metadataOnly = [
    { name: "Specifications", value: "<p>Original</p>", id: 2 },
    { name: "FAQ", value: "Keep", sort: 5 }
  ];
  assert.deepEqual(contentSyncCustomFieldChanges(before, metadataOnly), []);
  const changes = contentSyncCustomFieldChanges(before, [
    { name: "Specifications", value: "<p>Changed</p>" },
    { name: "FAQ", value: "Keep" }
  ]);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].beforeName, "Specifications");
  assert.equal(changes[0].valueChanged, true);
  assert.equal(changes[0].difference.beforeExcerpt, "<p>Original</p>");
  assert.equal(changes[0].difference.afterExcerpt, "<p>Changed</p>");
});

test("content sync readback difference identifies the first changed character", () => {
  assert.deepEqual(contentSyncDifference("<p>Old</p>", "<p>New</p>"), {
    offset: 3,
    beforeLength: 10,
    afterLength: 10,
    beforeExcerpt: "<p>Old</p>",
    afterExcerpt: "<p>New</p>"
  });
  const changes = contentSyncCustomFieldChanges(
    [{ name: "FAQ", value: "Keep" }],
    [{ name: "Questions", value: "Keep" }, { name: "More", value: "New" }]
  );
  assert.equal(changes.length, 2);
  assert.equal(changes[0].nameChanged, true);
  assert.equal(changes[0].valueChanged, false);
  assert.equal(changes[1].afterName, "More");
});

test("product availability matching ignores case and whitespace only", () => {
  assert.equal(
    normalizeProductAvailabilityName(" H8C  Pro 2K (new) "),
    normalizeProductAvailabilityName("h8cpro2k(new)")
  );
  assert.notEqual(
    normalizeProductAvailabilityName("H8c Pro 2K(new)"),
    normalizeProductAvailabilityName("H8c Pro 2K")
  );
  assert.deepEqual(buildProductAvailabilityQueries("H8c Pro 2K(new)"), [
    "H8c Pro 2K(new)",
    "H8c Pro 2K"
  ]);
  assert.deepEqual(parseProductSearchResults(`
    <a class="result-item__con-name" href="https://www.ezviz.com/es/product/h8c/1">
      H8c Pro 2K (new)
    </a>
  `), [{ name: "H8c Pro 2K (new)", url: "https://www.ezviz.com/es/product/h8c/1" }]);
});

test("product availability reads every product variant from tabbed cards", () => {
  const variants = JSON.stringify([
    { goods_name: "H8c Pro 3K (New)", learn_more: "https://www.ezviz.com/product/h8c-pro-3knew/1" },
    { goods_name: "H8c Pro 2K (New)", learn_more: "https://www.ezviz.com/product/h8c-pro-2knew/2" },
    { goods_name: "H8c Pro 4K (New)", learn_more: "https://www.ezviz.com/product/h8c-pro-4knew/3" }
  ]).replace(/&/g, "&amp;").replace(/\"/g, "&quot;");
  assert.deepEqual(parseProductSearchResults(`
    <li class="J_SiteProduct" data-jsond="${variants}">
      <a class="J_SiteProductTitle" href="https://www.ezviz.com/product/h8c-pro-2knew/2">H8c Pro 2K (New)</a>
    </li>
  `), [
    { name: "H8c Pro 3K (New)", url: "https://www.ezviz.com/product/h8c-pro-3knew/1" },
    { name: "H8c Pro 2K (New)", url: "https://www.ezviz.com/product/h8c-pro-2knew/2" },
    { name: "H8c Pro 4K (New)", url: "https://www.ezviz.com/product/h8c-pro-4knew/3" }
  ]);
});

test("direct product revision accepts a numeric goods_id and rejects unsafe values", () => {
  const request = validateDirectRevision({
    revisionType: "detail", siteCode: "hq", productName: "Y31", goodsId: "487350", detailHtml: "<main>new</main>"
  });
  assert.equal(request.goodsId, "487350");
  assert.throws(() => validateDirectRevision({
    revisionType: "detail", siteCode: "hq", productName: "Y31", goodsId: "487350&x=1", detailHtml: "<main>new</main>"
  }), /goods_id/);
});

test("direct product revision allows Product Description only", () => {
  const request = validateDirectRevision({
    revisionType: "detail",
    siteCode: "nl",
    productName: "CP8",
    productDescription: "Slimme beveiliging"
  });
  assert.equal(request.productDescriptionProvided, true);
  assert.equal(request.productDescription, "Slimme beveiliging");
  assert.deepEqual(request.operations, []);
});

test("direct product revision allows Specification custom field name only", () => {
  const request = validateDirectRevision({
    revisionType: "specification",
    siteCode: "fr",
    productName: "H8c Bundle (4PK)",
    specificationFieldName: "Spécifications"
  });
  assert.equal(request.specificationFieldNameProvided, true);
  assert.equal(request.specificationFieldName, "Spécifications");
  assert.deepEqual(request.operations, []);
});

test("different products can share one exact Detail operation", () => {
  const request = validateDirectRevision({
    revisionType: "detail",
    siteCode: "de",
    productName: "CP8",
    detailOperations: [{ type: "replace", targetText: "OLD BLOCK", replacementText: "NEW BLOCK" }]
  });
  const result = applyContentOperations("before OLD BLOCK after", request.operations, "Detail");

  assert.equal(request.detailHtml, "");
  assert.equal(result.value, "before NEW BLOCK after");
  assert.equal(result.results[0].matchCount, 1);
});

test("Japan product availability searches and matches both K and MP resolution names", () => {
  assert.deepEqual(japanProductAvailabilityNameVariants("H9c 3K"), ["H9c 3K", "H9c 5MP"]);
  assert.deepEqual(japanProductAvailabilityNameVariants("H9c 5MP"), ["H9c 5MP", "H9c 3K"]);
  assert.deepEqual(japanProductAvailabilityNameVariants("H8c Pro 4K"), ["H8c Pro 4K", "H8c Pro 8MP"]);
  assert.deepEqual(japanProductAvailabilityNameVariants("H6c 2K+"), ["H6c 2K+", "H6c 4MP"]);
  assert.deepEqual(buildProductAvailabilityQueriesForSite("H8c Pro 4K (New)", "jp"), [
    "H8c Pro 4K (New)", "H8c Pro 8MP (New)", "H8c Pro 4K", "H8c Pro 8MP"
  ]);
  assert.deepEqual(buildProductAvailabilityQueriesForSite("H8c Pro 4K", "de"), ["H8c Pro 4K"]);
  assert.equal(productAvailabilityMatchNamesForSite("H9c 3K", "jp")
    .has(normalizeProductAvailabilityName("H9c 5MP")), true);
  assert.equal(productAvailabilityMatchNamesForSite("H9c 3K", "de")
    .has(normalizeProductAvailabilityName("H9c 5MP")), false);
});

test("Detail responsive normalization merges desktop and mobile breakpoints without changing body HTML", () => {
  const request = validateDirectRevision({
    revisionType: "detail",
    siteCode: "hq",
    productName: "CP4 Lite",
    detailOperations: [{ type: "normalize-responsive-breakpoints" }]
  });
  const source = '<section class="hero">Keep</section><style>.hero{width:900px}'
    + '@media screen and (max-width:767px){.hero{width:500px;color:blue}}'
    + '@media screen and (max-width:479px){.hero{width:320px}}</style>';
  const result = applyContentOperations(source, request.operations, "Detail");
  assert.match(result.value, /<section class="hero">Keep<\/section>/);
  assert.equal((result.value.match(/@media/g) || []).length, 1);
  assert.match(result.value, /@media screen and \(max-width: 767px\)/);
  assert.ok(result.value.indexOf("width:500px") < result.value.indexOf("width:320px"));
  assert.equal(result.results[0].changedStyleBlockCount, 1);
});

test("responsive Detail normalization is idempotent after backend formatting", () => {
  const formattedReadback = '<style>\n.hero { width: 900px; }\n'
    + '@media screen and (max-width: 767px) { .hero { width: 320px; } }\n</style>';
  const result = applyContentOperations(
    formattedReadback,
    [{ type: "normalize-responsive-breakpoints" }],
    "Detail"
  );
  assert.equal(result.value, formattedReadback);
  assert.equal(result.results[0].changedStyleBlockCount, 0);
});

test("reads both singular and plural Specification custom field names", () => {
  const singular = readDetailFromPcView({
    summary: "Overview",
    customs: [{ name: "Specification", value: "Singular content" }]
  });
  assert.equal(singular.specificationsFound, true);
  assert.equal(singular.specifications, "Singular content");
  assert.equal(singular.specificationsFieldName, "Specification");

  const plural = readDetailFromPcView({
    customs: [
      { name: "Specification", value: "Singular content" },
      { name: "Specifications", value: "Plural content" }
    ]
  });
  assert.equal(plural.specifications, "Plural content");
  assert.equal(plural.specificationsFieldName, "Specifications");
});

test("reads the exact Japanese Specification custom field name", () => {
  const field = findSpecificationDetailField([
    { name: "概要", value: "Overview" },
    { name: "\u4ed5\u69d8", value: "Japanese specifications" }
  ]);
  assert.equal(field.name, "\u4ed5\u69d8");
  assert.equal(field.value, "Japanese specifications");
});

test("reads the legacy Specs custom field name", () => {
  const field = findSpecificationDetailField([
    { name: "Overview", value: "Overview" },
    { name: "Specs", value: "Legacy specifications" }
  ]);
  assert.equal(field.name, "Specs");
  assert.equal(field.value, "Legacy specifications");
});

test("reads a localized Specification custom field name", () => {
  const field = findSpecificationDetailField([
    { name: "Resumen", value: "Resumen" },
    { name: "Especificaciones", value: "Max: 25fps; texto local" }
  ]);
  assert.equal(field.name, "Especificaciones");
});

test("reads French and Turkish Specification custom field variants", () => {
  const french = findSpecificationDetailField([
    { name: "Résumé", value: "Overview" },
    { name: "Caractéristiques", value: "Wi-Fi: IEEE 802.11ac" }
  ]);
  assert.equal(french.name, "Caractéristiques");
  const turkish = findSpecificationDetailField([
    { name: "Genel Bakış", value: "Overview" },
    { name: "Özellikler", value: "Wi-Fi: IEEE 802.11ac" }
  ]);
  assert.equal(turkish.name, "Özellikler");
});

test("reads localized singular Specification custom field names", () => {
  const spanish = findSpecificationDetailField([
    { name: "Resumen", value: "Resumen" },
    { name: "Especificación", value: "Máx. 25 fps; texto local" }
  ]);
  assert.equal(spanish.name, "Especificación");
  const spanishTypo = findSpecificationDetailField([
    { name: "Resumen", value: "Resumen" },
    { name: "Especificaiones", value: "Máx. 25 fps; texto local" }
  ]);
  assert.equal(spanishTypo.name, "Especificaiones");
  const portuguese = findSpecificationDetailField([
    { name: "Resumo", value: "Resumo" },
    { name: "Especificação", value: "Máx.: 25 fps; texto local" }
  ]);
  assert.equal(portuguese.name, "Especificação");
  const thai = findSpecificationDetailField([
    { name: "ภาพรวม", value: "ภาพรวม" },
    { name: "รายละเอียด", value: "สูงสุด 25 fps; ข้อความท้องถิ่น" }
  ]);
  assert.equal(thai.name, "รายละเอียด");
});

test("falls back to the only custom field containing a Max fps fragment", () => {
  const field = findSpecificationDetailField([
    { name: "未知字段", value: "普通内容" },
    { name: "本地规格标题", value: "Max: 15fps；保留本地文字" }
  ]);
  assert.equal(field.name, "本地规格标题");
});

test("Specification frame-rate deletion handles localized max labels", () => {
  const result = applySpecificationOperations(
    "<td>Máx. 25 fps; texto local</td>"
      + "<td>最大：30 fps；保留本地文字</td>"
      + "<td>Макс. 15 fps; локальный текст</td>",
    [{ type: "delete-frame-rate" }]
  );
  assert.equal(result.results[0].matchCount, 3);
  assert.equal(
    result.value,
    "<td>texto local</td><td>保留本地文字</td><td>локальный текст</td>"
  );
});

test("product snapshot stability changes when asynchronously loaded Detail changes", () => {
  const first = {
    goodsId: "1",
    pcView: { summary: "Overview", customs: [{ name: "仕様", value: "Old" }] },
    basic: { summary: "Description", isSearchable: true, whenType: 0 }
  };
  const second = JSON.parse(JSON.stringify(first));
  assert.equal(
    productSnapshotStabilitySignature(first),
    productSnapshotStabilitySignature(second)
  );
  second.pcView.customs[0].value = "Loaded";
  assert.notEqual(
    productSnapshotStabilitySignature(first),
    productSnapshotStabilitySignature(second)
  );
});

test("product publishing remains executable when copied content needs no later edits", () => {
  assert.equal(revisionPreviewStatus({
    publishing: true,
    detailChanged: false,
    specificationChanged: false,
    descriptionChanged: false,
    languagePackageChanged: false
  }), "ready");
  assert.equal(revisionPreviewStatus({
    publishing: true,
    copyRequired: false,
    detailChanged: false,
    specificationChanged: false,
    descriptionChanged: false,
    languagePackageChanged: false
  }), "no-change");
  assert.equal(revisionPreviewStatus({
    publishing: true,
    copyRequired: false,
    detailChanged: false,
    specificationChanged: true,
    descriptionChanged: false,
    languagePackageChanged: false
  }), "ready");
  assert.equal(revisionPreviewStatus({
    publishing: false,
    detailChanged: false,
    specificationChanged: false,
    descriptionChanged: false,
    languagePackageChanged: false
  }), "no-change");
});

test("international list metadata provides a stable pre-copy source fingerprint", () => {
  assert.equal(
    normalizeInternationalImageUrl("//mfs.ezvizlife.com/s10.png"),
    "https://mfs.ezvizlife.com/s10.png"
  );
  const first = internationalListSource("S10", {
    goodsId: "68505",
    brief: "Robot Vacuum & Mop Combo",
    imageUrl: "//mfs.ezvizlife.com/s10.png"
  });
  const second = internationalListSource("S10", {
    goodsId: "68505",
    brief: "Robot Vacuum & Mop Combo",
    imageUrl: "//mfs.ezvizlife.com/s10.png"
  });
  assert.equal(first.fingerprint, second.fingerprint);
  assert.equal(first.snapshot.goodsId, "68505");
  assert.equal(first.image.src, "https://mfs.ezvizlife.com/s10.png");
});

function workbookBuffer() {
  const worksheet = XLSX.utils.aoa_to_sheet([
    ["1_English (English-英文)", "", "11_Français (France-法语)", ""],
    ["Specifications", "", "Caractéristiques", ""],
    ["Model", "CS-TEST", "Modèle", "CS-TEST"],
    ["Network", "", "Réseau", ""],
    ["Wi-Fi", "2.4 GHz", "Wi-Fi", "2,4 GHz"]
  ]);
  worksheet["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } },
    { s: { r: 0, c: 2 }, e: { r: 0, c: 3 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } },
    { s: { r: 1, c: 2 }, e: { r: 1, c: 3 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 1 } },
    { s: { r: 3, c: 2 }, e: { r: 3, c: 3 } }
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Spec");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

test("reads the preferred Specification image src and alt from international HTML", () => {
  const image = extractSpecificationImage([
    '<img src="ignored.jpg" alt="Ignored">',
    '<img class="hero pro-img__src active" src="https://cdn.example/spec?a=1&amp;b=2" alt="A &amp; B">'
  ].join(""));
  assert.deepEqual(image, {
    src: "https://cdn.example/spec?a=1&b=2",
    alt: "A & B"
  });
});

test("reads a lazy-loaded Specification image address", () => {
  const image = extractSpecificationImage(
    '<img class="pro-img__src" data-src="https://example.com/specification.jpg" alt="Specification">'
  );
  assert.equal(image.src, "https://example.com/specification.jpg");
  assert.equal(image.alt, "Specification");
});

test("skips an empty preferred image placeholder when another image has an address", () => {
  const image = extractSpecificationImage([
    '<img class="pro-img__src" alt="Empty placeholder">',
    '<img src="https://example.com/fallback.jpg" alt="Fallback">'
  ].join(""));
  assert.equal(image.src, "https://example.com/fallback.jpg");
  assert.equal(image.alt, "Fallback");
});

test("keeps a source Specification with an empty image placeholder image-free", () => {
  const image = extractSpecificationImage('<img class="pro-img__src" alt="No image">');
  assert.equal(image.src, "");
  assert.equal(image.emptyPlaceholder, true);
  const parsed = parseSpecificationWorkbook(workbookBuffer());
  const html = buildPcSpecificationHtml(parsed.languages[0], image);
  assert.doesNotMatch(html, /<img\b/i);
});

test("parses paired language columns and generates Specification HTML", () => {
  const parsed = parseSpecificationWorkbook(workbookBuffer());
  assert.equal(parsed.languages.length, 2);
  const french = resolveWorkbookLanguage(parsed, { siteCode: "fr" });
  assert.equal(french.title, "Caractéristiques");
  const html = buildPcSpecificationHtml(french, {
    src: "https://cdn.example/spec.jpg",
    alt: 'Caméra "Pro"'
  });
  assert.match(html, /Caractéristiques/);
  assert.match(html, /2,4 GHz/);
  assert.match(html, /src="https:\/\/cdn\.example\/spec\.jpg"/);
  assert.match(html, /alt="Caméra &quot;Pro&quot;"/);
  assert.doesNotMatch(html, /<style>|pc-content|<tr class="line">/);
  assert.match(html, /<tr class="firstRow"><th class="title"/);
  assert.match(html, /<tr><th class="title"[^>]*>Réseau<\/th><\/tr>/);
  assert.match(html, /<th colspan="1" rowspan="1" width="200">Modèle<\/th>/);
  assert.doesNotMatch(html, /<td class="tdline3" colspan="1" rowspan="1" width="200">Modèle<\/td>/);
});

test("Spain auto matching excludes the Latin American Spanish column", () => {
  const worksheet = XLSX.utils.aoa_to_sheet([
    ["15_Español (Spanish-西班牙语)", "", "42_Español (Latinoamérica)(Spanish(Latin)_拉美西班牙语）", ""],
    ["Especificaciones", "", "Especificaciones", ""]
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Spec");
  const parsed = parseSpecificationWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(resolveWorkbookLanguage(parsed, { siteCode: "es" }).header,
    "15_Español (Spanish-西班牙语)");
});

test("Europe-drive Specification skips OK status and keeps the reference table structure", () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["English", "", "Romanian", ""],
    ["OK", "", "OK", ""],
    ["Specifications", "", "Specificații", ""],
    ["Model", "CS-HP8", "Model", "CS-HP8"],
    ["Camera Parameters", "", "Parametrii camerei", ""],
    ["Lens", "2.3 mm", "Obiectiv", "2,3 mm"]
  ]);
  sheet["!merges"] = [1, 2, 4].flatMap((row) => [0, 2].map((column) => ({
    s: { r: row, c: column }, e: { r: row, c: column + 1 }
  })));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Specifications");
  const parsed = parseSpecificationWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  const romanian = parsed.languages.find((language) => language.header === "Romanian");
  assert.equal(romanian.title, "Specificații");
  const html = buildPcSpecificationHtml(romanian, null);
  assert.doesNotMatch(html, />OK<|pc-content|<style>|<tr class="line">/);
  assert.match(html, /^<div class="p960">/);
  assert.match(html, /<tr class="firstRow"><th class="title" colspan="2" rowspan="1">Specificații<\/th><\/tr>/);
  assert.match(html, /<tr class="lines"><th[^>]*>Model<\/th><td[^>]*>CS-HP8<\/td><\/tr>/);
  assert.match(html, /<tr><th class="title"[^>]*>Parametrii camerei<\/th><\/tr>/);
});

test("product publishing recognizes the force translation overwrite option", () => {
  assert.equal(isForceTranslationOverwrite({ forceTranslationOverwrite: "1" }), true);
  assert.equal(isForceTranslationOverwrite({ forceTranslationOverwrite: "true" }), true);
  assert.equal(isForceTranslationOverwrite({ forceTranslationOverwrite: "0" }), false);
  assert.equal(isForceTranslationOverwrite({}), false);
});

test("Specification parser selects the Specification sheet from a combined Europe-drive workbook", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Key", "English (Source)", "German"],
    ["goods.title", "Camera", "Kamera"]
  ]), "Datasheet");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["English", "", "German", ""],
    ["Specifications", "", "Technische Daten", ""],
    ["Model", "CS-HP8", "Modell", "CS-HP8"]
  ]), "Specifications");
  const parsed = parseSpecificationWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(parsed.sheetName, "Specifications");
  assert.deepEqual(parsed.languages.map((language) => language.header), ["English", "German"]);
});

test("Specification content check ignores wrapper styling but detects changed translations", () => {
  const oldHtml = '<div class="pc-content"><div class="p960"><div class="pro-title">Specifiche</div>'
    + '<table class="pro_infobox"><tr class="line"><th>Modello</th><td>CS-HP8</td></tr>'
    + '<tr class="line"><th>Camera</th></tr></table></div></div>';
  const newHtml = '<div class="p960"><div class="pro-title">Specifiche</div>'
    + '<table class="pro_infobox"><tr class="firstRow"><th>Modello</th><td>CS-HP8</td></tr>'
    + '<tr><th>Camera</th></tr></table></div>';
  assert.equal(specificationVisibleContent(oldHtml), specificationVisibleContent(newHtml));
  assert.notEqual(specificationVisibleContent(oldHtml),
    specificationVisibleContent(newHtml.replace("CS-HP8", "CS-HP8 Pro")));
});

test("Specification layout repair preserves current translation and image", () => {
  const oldHtml = '<div class="pc-content"><div class="p960">'
    + '<img class="pro-img__src" src="https://cdn.example/hp8.jpg" alt="HP8">'
    + '<div class="pro-title">Traduction vérifiée</div><table class="pro_infobox">'
    + '<tr class="line"><th class="title" colspan="2">Traduction vérifiée</th></tr>'
    + '<tr class="lines"><th>Modèle</th><td>Texte corrigé</td></tr>'
    + '<tr class="line"><th class="title" colspan="2">Caméra</th></tr>'
    + '</table></div></div><style> td{word-break: normal !important}</style>';
  const result = normalizeSpecificationLayout(oldHtml);
  assert.match(result.value, /^<div class="p960">/);
  assert.match(result.value, /<tr class="firstRow">/);
  assert.match(result.value, /<tr><th class="title" colspan="2">Caméra<\/th><\/tr>/);
  assert.doesNotMatch(result.value, /pc-content|<style>|<tr class="line">/);
  assert.match(result.value, /Texte corrigé/);
  assert.equal(specificationVisibleContent(result.value), specificationVisibleContent(oldHtml));
  assert.throws(() => normalizeSpecificationLayout("<div>unsupported</div>"), /p960/);
});

test("maps the Specification title to the selected target site", () => {
  assert.equal(specificationTitleForSite("la"), "Especificaciones");
  assert.equal(specificationTitleForSite("br"), "Especificações");
  assert.equal(specificationTitleForSite("jp"), "仕様");
  assert.equal(specificationTitleForSite("de"), "Spezifikationen");
  assert.equal(specificationTitleForSite("fr"), "Spécifications");
  assert.equal(specificationTitleForSite("nl"), "Specificaties");
  assert.equal(specificationTitleForSite("it"), "Specifiche");
  assert.equal(specificationTitleForSite("sa"), "المواصفات");
  assert.equal(specificationTitleForSite("unknown", "Workbook title"), "Workbook title");
});

test("maps the Specification custom field name to the selected target site", () => {
  assert.equal(specificationFieldTitleForSite("de"), "Technische Daten");
  assert.equal(specificationFieldTitleForSite("th"), "รายละเอียด");
  assert.equal(specificationFieldTitleForSite("cz"), "Technické údaje");
  assert.equal(specificationFieldTitleForSite("it"), "Specifiche");
  assert.equal(specificationFieldTitleForSite("unknown", "Workbook title"), "Workbook title");
});

test("uses a target-site title override in Detail Specification HTML", () => {
  const parsed = parseSpecificationWorkbook(workbookBuffer());
  const english = resolveWorkbookLanguage(parsed, { siteCode: "hq" });
  const html = buildPcSpecificationHtml(english, null, specificationTitleForSite("la"));
  assert.match(html, /<div class="pro-title">Especificaciones<\/div>/);
  assert.doesNotMatch(html, /<div class="pro-title">Specifications<\/div>/);
});

test("requires explicit target mappings only when auto matching is unavailable", () => {
  const parsed = parseSpecificationWorkbook(workbookBuffer());
  assert.equal(
    resolveWorkbookLanguage(parsed, {
      siteCode: "custom",
      localeHeader: "11_Français (France-法语)"
    }).title,
    "Caractéristiques"
  );
  assert.throws(
    () => resolveWorkbookLanguage(parsed, { siteCode: "custom" }),
    /没有自动匹配/
  );
});

test("validates source and target sites for product revision sync", () => {
  const sites = [
    { siteCode: "hq", name: "Global" },
    { siteCode: "fr", name: "France" },
    { siteCode: "de", name: "Germany" }
  ];
  const request = validateRevisionRequest({
    productName: "CP8",
    sourceSiteCode: "hq",
    targetsJson: JSON.stringify([
      { siteCode: "fr", localeHeader: "11_Français (France-法语)" },
      { siteCode: "de", localeHeader: "3_Deutsch (German-德语)" }
    ])
  }, sites);
  assert.equal(request.productName, "CP8");
  assert.equal(request.targets.length, 2);
  assert.equal(request.targets[0].site.name, "France");
  assert.equal(request.targets[1].site.name, "Germany");
  assert.throws(
    () => validateRevisionRequest({
      productName: "CP8",
      sourceSiteCode: "hq",
      targets: [{ siteCode: "hq" }]
    }, sites),
    /不能与源站点相同/
  );
});

test("resolves Product Description from the target Datasheet language", () => {
  const parsedDatasheet = {
    headers: ["English", "French"],
    rows: [{
      key: "Product Description",
      source: "Clearer views",
      rowNumber: 2,
      translations: { English: "Clearer views", French: "Une vision plus claire" }
    }]
  };
  const result = resolveProductDescription(parsedDatasheet, {
    siteCode: "fr",
    languagePackageHeader: "French"
  });
  assert.equal(result.description, "Une vision plus claire");
  assert.equal(result.translationHeader, "French");
});

test("product publishing may preserve the target site's international copy source description", () => {
  const parsed = {
    headers: ["Vietnamese"],
    rows: [{
      key: "product_title",
      source: "Smart camera",
      translations: { Vietnamese: "Camera thông minh" }
    }]
  };
  const result = resolveProductDescription(parsed, { siteCode: "vn" }, {
    fallbackDescription: "International source description"
  });
  assert.equal(result.description, "International source description");
  assert.equal(result.inherited, true);
  assert.equal(result.translationHeader, "国际产品复制源");
});

test("tolerant publishing preserves source description when the target language column is unusable", () => {
  const result = resolveProductDescription({
    headers: ["French"],
    rows: []
  }, {
    siteCode: "de",
    languagePackageHeader: "German"
  }, {
    fallbackDescription: "International source description",
    tolerant: true
  });
  assert.equal(result.description, "International source description");
  assert.equal(result.inherited, true);
  assert.match(result.warning, /译文列不存在/);
});

test("product revision may preserve the current target description when Datasheet omits it", () => {
  const result = resolveProductDescription({ headers: ["Japanese"], rows: [] }, {
    siteCode: "jp",
    languagePackageHeader: "Japanese"
  }, { fallbackDescription: "Existing JP product description" });
  assert.equal(result.description, "Existing JP product description");
  assert.equal(result.inherited, true);
});

test("product revision can infer Product Description from the current backend text", () => {
  const parsedDatasheet = {
    headers: ["Dutch"],
    rows: [{
      key: "CP8_4",
      source: "Smart protection made simple",
      rowNumber: 4,
      translations: { Dutch: "Slimme bescherming, eenvoudig gemaakt" }
    }]
  };
  const result = resolveProductDescription(parsedDatasheet, {
    siteCode: "nl",
    languagePackageHeader: "Dutch"
  }, {
    currentDescription: "Smart protection made simple",
    fallbackDescription: "Smart protection made simple"
  });
  assert.equal(result.description, "Slimme bescherming, eenvoudig gemaakt");
  assert.equal(result.inferredFromCurrentDescription, true);
});

test("product publishing ignores the legacy source-site selection", () => {
  const sites = [
    { siteCode: "hq", name: "Global" },
    { siteCode: "vn", name: "Viet Nam" }
  ];
  const request = validateRevisionRequest({
    productName: "CB90f Triple Kit",
    sourceSiteCode: "hq",
    targetsJson: JSON.stringify([{ siteCode: "hq" }, { siteCode: "vn" }])
  }, sites, { ignoreSourceSite: true });
  assert.equal(request.sourceSite, null);
  assert.deepEqual(request.targets.map((target) => target.siteCode), ["hq", "vn"]);
});
