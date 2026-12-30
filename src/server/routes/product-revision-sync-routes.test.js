const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const XLSX = require("xlsx");
const { registerProductRevisionSyncRoutes } = require("./product-revision-sync-routes");

function setup(overrides = {}) {
  const routes = new Map();
  const calls = [];
  const app = {
    post(path, _upload, handler) {
      routes.set(path, handler);
    }
  };
  const upload = {
    fields: () => (_req, _res, next) => next(),
    array: () => (_req, _res, next) => next(),
    single: () => (_req, _res, next) => next(),
    none: () => (_req, _res, next) => next()
  };
  const feature = {
    preview: async () => ({ mode: "product-revision-sync-preview" }),
    submit: async () => ({ mode: "product-revision-sync-submit" }),
    previewPublishing: async (body, specificationExcel, languageDatasheet) => {
      calls.push(["previewPublishing", body, specificationExcel, languageDatasheet]);
      return { mode: "product-publishing-preview" };
    },
    submitPublishing: async (body, specificationExcel, languageDatasheet) => {
      calls.push(["submitPublishing", body, specificationExcel, languageDatasheet]);
      return { mode: "product-publishing-submit" };
    },
    previewCommonRevision: async () => ({ mode: "product-common-revision-preview" }),
    submitCommonRevision: async () => ({ mode: "product-common-revision-submit" }),
    previewContentSync: async () => ({ mode: "product-content-sync-preview" }),
    submitContentSync: async () => ({ mode: "product-content-sync-submit" }),
    searchProductAvailability: async () => ({ mode: "product-availability-search" }),
    ...overrides
  };
  registerProductRevisionSyncRoutes(app, {
    upload,
    feature,
    batchFeature: {
      preview: async () => ({ mode: "product-publishing-batch-preview" }),
      submit: async () => ({ mode: "product-publishing-batch-submit" })
    },
    delistingFeature: {
      preview: async () => ({ mode: "product-delisting-preview" }),
      submit: async () => ({ mode: "product-delisting-submit" })
    },
    umpDownloadCenter: overrides.umpDownloadCenter,
    logLine: (logs, message) => logs.push(message)
  });
  return { routes, calls };
}

async function invoke(handler, request = {}) {
  const response = { statusCode: 200 };
  response.status = (statusCode) => {
    response.statusCode = statusCode;
    return response;
  };
  response.json = (body) => {
    response.body = body;
  };
  await handler({
    body: request.body || { productName: "CP8" },
    file: request.file || null,
    files: request.files || {
      specExcel: [{ path: "spec.xlsx" }],
      languageDatasheet: [{ path: "datasheet.xlsx" }]
    }
  }, response);
  return response;
}

test("product publishing routes use the copy-before-revision workflow", async () => {
  const { routes, calls } = setup();
  const preview = await invoke(routes.get("/api/product-publishing/preview"));
  const submit = await invoke(routes.get("/api/product-publishing/submit"));

  assert.equal(preview.statusCode, 200);
  assert.equal(preview.body.result.mode, "product-publishing-preview");
  assert.equal(submit.statusCode, 200);
  assert.equal(submit.body.result.mode, "product-publishing-submit");
  assert.deepEqual(calls.map(([name]) => name), ["previewPublishing", "submitPublishing"]);
});

test("common partial revision has dedicated routes instead of publishing batch routes", async () => {
  const { routes } = setup();
  const preview = await invoke(routes.get("/api/product-revision/common-preview"));
  const submit = await invoke(routes.get("/api/product-revision/common-submit"));

  assert.equal(preview.body.result.mode, "product-common-revision-preview");
  assert.equal(submit.body.result.mode, "product-common-revision-submit");
  assert.equal(routes.has("/api/product-revision/batch-preview"), false);
});

test("product content sync has preview and submit routes with an optional album upload", async () => {
  const { routes } = setup();
  const preview = await invoke(routes.get("/api/product-content-sync/preview"));
  const submit = await invoke(routes.get("/api/product-content-sync/submit"));

  assert.equal(preview.body.result.mode, "product-content-sync-preview");
  assert.equal(submit.body.result.mode, "product-content-sync-submit");
});

test("product availability search has a read-only route", async () => {
  const { routes } = setup();
  const response = await invoke(routes.get("/api/product-availability/search"));
  assert.equal(response.body.result.mode, "product-availability-search");
});

test("Specification-only revision accepts only the Specification workbook", async () => {
  const { routes } = setup();
  const response = await invoke(routes.get("/api/product-revision-sync/preview"), {
    body: { productName: "CP8", updateScope: "specification-only" },
    files: { specExcel: [{ path: "spec.xlsx" }] }
  });
  assert.equal(response.statusCode, 200);
});

test("language-only revision accepts only the Datasheet workbook", async () => {
  const { routes } = setup();
  const response = await invoke(routes.get("/api/product-revision-sync/preview"), {
    body: { productName: "CP8", updateScope: "language-only" },
    files: { languageDatasheet: [{ path: "datasheet.xlsx" }] }
  });
  assert.equal(response.statusCode, 200);
});

test("language-only revision still requires a Datasheet workbook", async () => {
  const { routes } = setup();
  const response = await invoke(routes.get("/api/product-revision-sync/preview"), {
    body: { productName: "CP8", updateScope: "language-only" },
    files: {}
  });
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /语言包 Datasheet/);
});

test("selected revision previews each selected scope with only its own file", async () => {
  const calls = [];
  const { routes } = setup({
    preview: async (body, spec, datasheet) => {
      calls.push([body.updateScope, spec?.path, datasheet?.path]);
      return { readyCount: 1 };
    },
    previewContentSync: async (body, album) => {
      calls.push([body.updateScope, album?.path]);
      return { readyCount: 1 };
    }
  });
  const operations = ["content-sync", "specification-only", "language-only"];
  const expected = [
    ["content-sync", "album.png"],
    ["specification-only", "spec.xlsx", undefined],
    ["language-only", undefined, "datasheet.xlsx"]
  ];
  for (let mask = 1; mask < 1 << operations.length; mask += 1) {
    const selected = operations.filter((_, index) => mask & (1 << index));
    calls.length = 0;
    const response = await invoke(routes.get("/api/product-revision/selected-preview"), {
      body: { productName: "CP8", revisionOperations: JSON.stringify(selected), targetsJson: '["de"]' },
      files: {
        ...(selected.includes("content-sync") ? { productAlbumImage: [{ path: "album.png" }] } : {}),
        ...(selected.includes("specification-only") ? { specExcel: [{ path: "spec.xlsx" }] } : {}),
        ...(selected.includes("language-only") ? { languageDatasheet: [{ path: "datasheet.xlsx" }] } : {})
      }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.result.readyCount, selected.length);
    assert.deepEqual(calls, expected.filter(([scope]) => selected.includes(scope)));
  }
});

test("selected revision submits only the sites approved for each scope and reports partial failure", async () => {
  const calls = [];
  const { routes } = setup({
    submitContentSync: async (body) => {
      calls.push([body.updateScope, body.targets.map(({ siteCode }) => siteCode), body.expectedTargetFingerprints]);
      throw new Error("Overview changed after preview");
    },
    submit: async (body) => {
      calls.push([body.updateScope, body.targets.map(({ siteCode }) => siteCode), body.expectedWorkbookFingerprint]);
      return { completedCount: 1 };
    }
  });
  const response = await invoke(routes.get("/api/product-revision/selected-submit"), {
    body: {
      productName: "CP8",
      revisionOperations: ["language-only", "specification-only", "content-sync"],
      targets: ["de", "fr"],
      expectedOperations: {
        "content-sync": { readySites: ["de", "uk"], expectedTargetFingerprints: { de: "overview-preview" } },
        "specification-only": { readySites: ["fr"], expectedWorkbookFingerprint: "spec-preview" },
        "language-only": { readySites: [] }
      }
    }
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.result.failedCount, 1);
  assert.equal(response.body.result.skippedCount, 1);
  assert.deepEqual(calls, [
    ["content-sync", ["de"], { de: "overview-preview" }],
    ["specification-only", ["fr"], "spec-preview"]
  ]);
});

test("routes return 499 on TASK_CANCELLED and 409 on SHOP_BROWSER_BUSY", async () => {
  const { registerProductRevisionSyncRoutes } = require("./product-revision-sync-routes");
  const routes = new Map();
  const app = { post: (route, _mw, handler) => routes.set(route, handler) };
  const noopUpload = { fields: () => {}, none: () => {}, single: () => {}, array: () => {} };

  registerProductRevisionSyncRoutes(app, {
    upload: noopUpload,
    feature: {
      executeContentSync: async () => {
        const err = new Error("任务已由用户停止。");
        err.code = "TASK_CANCELLED";
        throw err;
      },
      searchProductAvailability: async () => "ok"
    },
    batchFeature: {},
    delistingFeature: {},
    logLine: () => { throw new Error("logLine should not be called on cancel"); },
    runWithShopLock: async (label, fn) => {
      if (label === "product availability search") {
        const err = new Error("商城后台浏览器正被「Banner 配置」占用，请等待当前任务完成后再试。");
        err.code = "SHOP_BROWSER_BUSY";
        err.status = 409;
        throw err;
      }
      return fn();
    }
  });

  const cancelled = await invoke(routes.get("/api/product-content-sync/execute"));
  assert.equal(cancelled.statusCode, 499);
  assert.equal(cancelled.body.cancelled, true);

  const busy = await invoke(routes.get("/api/product-availability/search"));
  assert.equal(busy.statusCode, 409);
  assert.equal(busy.body.busy, true);
  assert.match(busy.body.error, /Banner 配置/);
});

test("single-product publishing routes accept a single combined Website workbook containing Spec and Datasheet", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combined-website-route-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const combinedPath = path.join(dir, "S10 - Website.xlsx");
  const combinedWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(combinedWb, XLSX.utils.aoa_to_sheet([["Key", "English", "German"]]), "Datasheet");
  XLSX.utils.book_append_sheet(combinedWb, XLSX.utils.aoa_to_sheet([["English", "", "German", ""]]), "Spec");
  XLSX.writeFile(combinedWb, combinedPath);

  const specOnlyPath = path.join(dir, "S10 spec.xlsx");
  const specOnlyWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(specOnlyWb, XLSX.utils.aoa_to_sheet([["English", ""]]), "Spec");
  XLSX.writeFile(specOnlyWb, specOnlyPath);

  const { routes, calls } = setup();

  const fromSpecField = await invoke(routes.get("/api/product-publishing/preview"), {
    body: { productName: "S10" },
    files: { specExcel: [{ path: combinedPath, originalname: "S10 - Website.xlsx" }] }
  });
  assert.equal(fromSpecField.statusCode, 200);
  assert.equal(calls[0][2].path, combinedPath);
  assert.equal(calls[0][3].path, combinedPath);

  const fromDatasheetField = await invoke(routes.get("/api/product-publishing/submit"), {
    body: { productName: "S10" },
    files: { languageDatasheet: [{ path: combinedPath, originalname: "S10 - Website.xlsx" }] }
  });
  assert.equal(fromDatasheetField.statusCode, 200);
  assert.equal(calls[1][2].path, combinedPath);
  assert.equal(calls[1][3].path, combinedPath);

  const nonCombinedSingle = await invoke(routes.get("/api/product-publishing/preview"), {
    body: { productName: "S10" },
    files: { specExcel: [{ path: specOnlyPath, originalname: "S10 spec.xlsx" }] }
  });
  assert.equal(nonCombinedSingle.statusCode, 400);
  assert.match(nonCombinedSingle.body.error, /语言包 Datasheet/);
});

test("selected revision auto-skips ump-datasheet when no UMP file is uploaded and runs it when provided", async () => {
  const umpCalls = [];
  const { routes } = setup({
    previewContentSync: async () => ({ readyCount: 1, results: [{ status: "ready", site: { siteCode: "de" } }] }),
    umpDownloadCenter: {
      previewDatasheetReplacement: async (args) => {
        umpCalls.push(["preview", args]);
        return {
          mode: "ump-datasheet-preview",
          readyCount: 1,
          record: { downloadId: "99", title: args.productName },
          fingerprint: "ump-fp-1",
          results: [{ status: "ready", downloadId: "99" }]
        };
      },
      submitDatasheetReplacement: async (args) => {
        umpCalls.push(["submit", args]);
        return { mode: "ump-datasheet-submit", completedCount: 1, results: [{ status: "completed" }] };
      }
    }
  });

  // 1. Default scopes (content-sync + ump-datasheet) with NO UMP file -> auto-skips UMP cleanly!
  const skippedUmp = await invoke(routes.get("/api/product-revision/selected-preview"), {
    body: {
      productName: "DL20FVS Plus",
      revisionOperations: JSON.stringify(["content-sync", "ump-datasheet"]),
      targetsJson: JSON.stringify(["de"])
    },
    files: {}
  });
  assert.equal(skippedUmp.statusCode, 200);
  assert.equal(umpCalls.length, 0);
  assert.equal(skippedUmp.body.result.stages.find((s) => s.id === "ump-datasheet")?.skipped, true);
  assert.equal(skippedUmp.body.result.readyCount, 1);

  // 2. Only ump-datasheet WITH file and NO mall targets -> previews & submits UMP directly!
  const onlyUmpPreview = await invoke(routes.get("/api/product-revision/selected-preview"), {
    body: {
      productName: "DL20FVS Plus",
      revisionOperations: JSON.stringify(["ump-datasheet"]),
      targetsJson: JSON.stringify([])
    },
    files: { umpDatasheetFile: [{ path: "dl20.pdf", originalname: "dl20.pdf" }] }
  });
  assert.equal(onlyUmpPreview.statusCode, 200);
  assert.equal(onlyUmpPreview.body.result.readyCount, 1);
  assert.equal(umpCalls[0][0], "preview");

  const onlyUmpSubmit = await invoke(routes.get("/api/product-revision/selected-submit"), {
    body: {
      productName: "DL20FVS Plus",
      revisionOperations: JSON.stringify(["ump-datasheet"]),
      targetsJson: JSON.stringify([]),
      skipReadbackVerification: "1",
      expectedOperations: JSON.stringify({
        "ump-datasheet": { downloadId: "99", expectedFingerprint: "ump-fp-1" }
      })
    },
    files: { umpDatasheetFile: [{ path: "dl20.pdf", originalname: "dl20.pdf" }] }
  });
  assert.equal(onlyUmpSubmit.statusCode, 200);
  assert.equal(umpCalls[1][0], "submit");
  assert.equal(umpCalls[1][1].downloadId, "99");
  assert.equal(umpCalls[1][1].skipReadbackVerification, "1");
});
