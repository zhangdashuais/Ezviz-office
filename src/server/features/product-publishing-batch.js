const {
  publishingWorkbookInfo,
  publishingProductMatchKey
} = require("../../../办公软件/111/src/product-publishing-input-rules");
const fs = require("node:fs");
const { parseLanguageDatasheet } = require("./language-package-workbook");
const { productSupportBindingEnabled } = require("./product-support-binding");
const { isLaunchingPlanSyncEnabled } = require("./launching-plan-publish-sync");

const MAX_BATCH_PRODUCTS = 20;

function isClosedBrowserError(error) {
  return /target page, context or browser has been closed|target.*(?:page|context|browser).*closed/i
    .test(String(error?.message || error));
}

async function retryAfterBrowserClosed(run, logLine, logs, label) {
  try {
    return await run();
  } catch (error) {
    if (!isClosedBrowserError(error)) throw error;
    logLine(logs, `${label} 的商城浏览器已关闭，重新登录后重试一次。`);
    return run();
  }
}

function normalize(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
}

function forceTranslationOverwrite(body) {
  return ["1", "true", "on"].includes(normalize(body?.forceTranslationOverwrite).toLowerCase());
}

function parseManifest(value) {
  let manifest = value;
  if (typeof manifest === "string") {
    try {
      manifest = JSON.parse(manifest);
    } catch {
      throw new Error("产品文件夹清单格式不正确。");
    }
  }
  if (!Array.isArray(manifest) || !manifest.length) {
    throw new Error("请选择包含产品资料的文件夹。");
  }
  return manifest;
}

function fileKind(relativePath) {
  return publishingWorkbookInfo(relativePath).kind;
}

function productNameFromPath(relativePath) {
  return normalize(publishingWorkbookInfo(relativePath).productName);
}

function uploadSequence(value) {
  return String(value || "").match(/^(\d{4})__/)?.[1] || "";
}

function groupProductFiles(files, manifestValue) {
  const manifest = parseManifest(manifestValue);
  const uploadedByName = new Map((files || []).map((file) => [file.originalname, file]));
  const uploadedBySequence = new Map((files || [])
    .map((file) => [uploadSequence(file.originalname), file])
    .filter(([sequence]) => sequence));
  const groups = new Map();
  manifest.forEach((entry) => {
    const uploadName = String(entry?.uploadName || "").trim();
    const relativePath = String(entry?.relativePath || "").trim();
    const kind = fileKind(relativePath);
    if (!kind) return;
    const file = uploadedByName.get(uploadName)
      || uploadedBySequence.get(uploadSequence(uploadName));
    if (!file) throw new Error(`文件夹清单中的文件没有上传成功：${relativePath}`);
    const productName = productNameFromPath(relativePath);
    if (!productName) throw new Error(`无法从文件名识别产品名称：${relativePath}`);
    const key = publishingProductMatchKey(productName);
    const group = groups.get(key) || { productName, files: {}, relativePaths: {} };
    if (group.files[kind]) {
      throw new Error(`${productName} 存在多份 ${kind === "datasheet" ? "Datasheet" : "Specifications"} 文件。`);
    }
    group.files[kind] = file;
    group.relativePaths[kind] = relativePath;
    if (kind === "datasheet") group.productName = productName;
    groups.set(key, group);
  });
  const products = [...groups.values()];
  if (!products.length) {
    throw new Error("文件夹中没有识别到 Datasheet 和 Specifications Excel。");
  }
  if (products.length > MAX_BATCH_PRODUCTS) {
    throw new Error(`一次最多上架 ${MAX_BATCH_PRODUCTS} 个产品，请分批执行。`);
  }
  products.forEach((product) => {
    if (!product.files.specification || !product.files.datasheet) {
      const missing = [
        !product.files.specification ? "Specifications" : "",
        !product.files.datasheet ? "Datasheet" : ""
      ].filter(Boolean).join("、");
      throw new Error(`${product.productName} 缺少 ${missing} Excel。`);
    }
  });
  return products.sort((left, right) => left.productName.localeCompare(right.productName));
}

function orderProductsByLanguageDependencies(products, readDependencies = (filePath) =>
  parseLanguageDatasheet(filePath).dependencies || []) {
  const byName = new Map(products.map((product) => [
    publishingProductMatchKey(product.productName), product
  ]));
  const dependencies = products.map((product) => {
    const filePath = product.files.datasheet?.path;
    const markers = filePath && fs.existsSync(filePath)
      ? readDependencies(filePath) : [];
    return { productName: product.productName, markers };
  });
  const markersByName = new Map(dependencies.map((item) => [
    publishingProductMatchKey(item.productName), item.markers
  ]));
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();
  function visit(product) {
    const key = publishingProductMatchKey(product.productName);
    if (visiting.has(key)) throw new Error(`本批次产品语言包存在循环依赖：${product.productName}。`);
    if (visited.has(key)) return;
    visiting.add(key);
    for (const marker of markersByName.get(key) || []) {
      const dependency = byName.get(publishingProductMatchKey(marker.productName));
      if (dependency) visit(dependency);
    }
    visiting.delete(key);
    visited.add(key);
    ordered.push(product);
  }
  products.forEach(visit);
  return {
    products: ordered,
    dependencies: dependencies.flatMap((item) => item.markers.map((marker) => ({
      productName: item.productName,
      dependsOn: marker.productName,
      markerRow: marker.markerRow,
      fieldCount: marker.keys.length,
      inBatch: byName.has(publishingProductMatchKey(marker.productName))
    })))
  };
}

function createProductPublishingBatchFeature(deps) {
  const { revisionFeature, launchingPlanPublishSync, logLine } = deps;

  async function preview(body, files, logs) {
    const { products, dependencies } = orderProductsByLanguageDependencies(
      groupProductFiles(files, body?.batchManifest)
    );
    const results = [];
    const sharedLanguagePackages = new Map();
    const sharedDependencyChecks = new Map();
    const sharedSupportCatalogs = new Map();
    for (const product of products) {
      try {
        logLine(logs, `预览上架产品：${product.productName}`);
        const result = await revisionFeature.previewPublishing(
          { ...(body || {}), productName: product.productName },
          product.files.specification,
          product.files.datasheet,
          logs,
          sharedLanguagePackages,
          sharedDependencyChecks,
          sharedSupportCatalogs
        );
        const executable = Number(result.readyCount || 0) > 0;
        results.push({
          status: executable ? (result.failedCount ? "partial" : "ready") : "failed",
          productName: product.productName,
          result,
          ...(!executable ? { error: "没有可执行的目标站点，请查看逐站预览错误。" } : {})
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({ status: "failed", productName: product.productName, error: error?.message || String(error) });
      }
    }
    return {
      mode: "product-publishing-batch-preview",
      forceTranslationOverwrite: forceTranslationOverwrite(body),
      bindProductSupport: productSupportBindingEnabled(body),
      productCount: products.length,
      readyCount: results.filter((item) => ["ready", "partial"].includes(item.status)).length,
      partialCount: results.filter((item) => item.status === "partial").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      dependencies,
      results
    };
  }

  async function submit(body, files, logs) {
    const { products, dependencies } = orderProductsByLanguageDependencies(
      groupProductFiles(files, body?.batchManifest)
    );
    let expected;
    try {
      expected = JSON.parse(String(body?.expectedBatchPreviews || "{}"));
    } catch {
      throw new Error("批量预览校验信息格式不正确，请重新预览。");
    }
    const overwriteExisting = forceTranslationOverwrite(body);
    if (products.some((product) => forceTranslationOverwrite(expected[product.productName])
      !== overwriteExisting)) {
      throw new Error("强制覆盖译文选项与预览时不一致，请重新预览。");
    }
    const bindProductSupport = productSupportBindingEnabled(body);
    if (products.some((product) => Boolean(expected[product.productName]?.bindProductSupport)
      !== bindProductSupport)) {
      throw new Error("Product Support 绑定选项与预览时不一致，请重新预览。");
    }
    const expectedLanguagePackageFingerprints = {};
    products.forEach((product) => {
      const previewResult = expected[product.productName];
      (previewResult?.results || []).forEach((item) => {
        if (item.site?.siteCode && item.languagePackage?.sourceFingerprint
          && !expectedLanguagePackageFingerprints[item.site.siteCode]) {
          expectedLanguagePackageFingerprints[item.site.siteCode] =
            item.languagePackage.sourceFingerprint;
        }
      });
    });
    logLine(logs, "先合并本批次全部产品译文，并按站点一次上传语言包。");
    let languagePackageBatch = { results: [], warnings: [] };
    try {
      languagePackageBatch = await retryAfterBrowserClosed(
        () => revisionFeature.submitPublishingLanguagePackageBatch(
          { ...(body || {}), productName: products[0].productName },
          products.map((product) => ({
            productName: product.productName,
            file: product.files.datasheet
          })),
          expectedLanguagePackageFingerprints,
          logs
        ),
        logLine,
        logs,
        "批量语言包处理"
      ) || { results: [], warnings: [] };
    } catch (error) {
      if (error?.code === "TASK_CANCELLED") throw error;
      const message = `语言包处理失败，已停止本批次产品上架：${error?.message || String(error)}`;
      languagePackageBatch = { results: [], warnings: [{ type: "language-package", message }] };
      logLine(logs, message);
    }
    const passedSites = new Set((languagePackageBatch.results || [])
      .filter((item) => item.status === "completed")
      .map((item) => item.site?.siteCode));
    const selectedTargets = JSON.parse(String(body?.targetsJson || "[]"));
    const results = [];
    for (const product of products) {
      const previewResult = expected[product.productName];
      if (!previewResult) {
        results.push({ status: "failed", productName: product.productName, error: "缺少该产品的预览校验信息，请重新预览。" });
        continue;
      }
      try {
        const eligibleTargets = selectedTargets.filter((item) => passedSites.has(item.siteCode)
          && (previewResult.results || []).some((site) => site.site?.siteCode === item.siteCode
            && ["ready", "no-change"].includes(site.status)));
        if (!eligibleTargets.length) {
          throw new Error("所选站点的语言包预检或回读未通过，已停止产品上架。");
        }
        logLine(logs, `执行上架产品：${product.productName}`);
        const result = await retryAfterBrowserClosed(
          () => revisionFeature.submitPublishingWithoutLanguagePackage({
            ...(body || {}),
            targetsJson: JSON.stringify(eligibleTargets),
            productName: product.productName,
            expectedSourceFingerprint: previewResult.source?.fingerprint || "",
            expectedCopySourceFingerprints: JSON.stringify(Object.fromEntries(
              (previewResult.results || [])
                .filter((item) => item.copySource?.sourceFingerprint)
                .map((item) => [item.site.siteCode, item.copySource.sourceFingerprint])
            )),
            expectedWorkbookFingerprint: previewResult.workbook?.fingerprint || "",
            expectedLanguageDatasheetFingerprint: previewResult.languageDatasheet?.fingerprint || "",
            expectedLanguagePackageFingerprints: JSON.stringify(Object.fromEntries(
              (previewResult.results || [])
                .filter((item) => item.languagePackage?.sourceFingerprint)
                .map((item) => [item.site.siteCode, item.languagePackage.sourceFingerprint])
            ))
          }, product.files.specification, product.files.datasheet, logs),
          logLine,
          logs,
          `${product.productName} 上架`
        );
        results.push({
          status: result.failedCount || eligibleTargets.length < selectedTargets.length
            ? "partial" : "completed",
          productName: product.productName,
          skippedSiteCodes: selectedTargets.filter((item) =>
            !eligibleTargets.some((eligible) => eligible.siteCode === item.siteCode))
            .map((item) => item.siteCode),
          result
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({ status: "failed", productName: product.productName, error: error?.message || String(error) });
      }
    }
    let launchingPlanSync = null;
    if (isLaunchingPlanSyncEnabled(body) && launchingPlanPublishSync?.sync) {
      const syncItems = [];
      results.forEach((productItem) => {
        (productItem.result?.results || [])
          .filter((siteResult) => ["completed", "no-change"].includes(siteResult.status))
          .forEach((siteResult) => syncItems.push({
            siteCode: siteResult.site.siteCode,
            productName: siteResult.targetProductName || productItem.productName
          }));
      });
      launchingPlanSync = await launchingPlanPublishSync.sync(syncItems, logs);
    }
    return {
      mode: "product-publishing-batch-submit",
      forceTranslationOverwrite: overwriteExisting,
      bindProductSupport,
      syncLaunchingPlan: isLaunchingPlanSyncEnabled(body),
      productCount: products.length,
      completedCount: results.filter((item) => item.status === "completed").length,
      partialCount: results.filter((item) => item.status === "partial").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      warnings: languagePackageBatch.warnings || [],
      dependencies,
      languagePackageResults: languagePackageBatch.results || [],
      launchingPlanSync,
      results
    };
  }

  return { preview, submit };
}

module.exports = {
  MAX_BATCH_PRODUCTS,
  isClosedBrowserError,
  forceTranslationOverwrite,
  fileKind,
  productNameFromPath,
  uploadSequence,
  groupProductFiles,
  orderProductsByLanguageDependencies,
  createProductPublishingBatchFeature
};
