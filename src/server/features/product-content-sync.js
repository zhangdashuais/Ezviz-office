const { diffArrays } = require("diff");

function extractReadableChunks(html) {
  const chunks = [];
  const pattern = /<(?:img|source|video|a)\b[^>]*>|[^<]+/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const token = match[0];
    if (token.startsWith("<")) {
      const urlMatch = token.match(/\b(?:src|href|poster|data-src)\s*=\s*["']([^"']+)["']/i);
      if (urlMatch) chunks.push({ offset: match.index, text: token });
    } else if (token.trim()) {
      chunks.push({ offset: match.index, text: token.replace(/\s+/g, " ").trim() });
    }
  }
  return chunks;
}

function fallbackOverviewChanges(before, after) {
  const beforeChunks = extractReadableChunks(before);
  const afterChunks = extractReadableChunks(after);
  const parts = diffArrays(
    beforeChunks.map((item) => item.text),
    afterChunks.map((item) => item.text),
    { maxEditLength: 600, timeout: 120 }
  );
  if (!parts) return null;
  const groups = [];
  let beforeIndex = 0;
  let current = null;
  for (const part of parts) {
    const text = part.value.join(" ");
    if (part.added || part.removed) {
      if (!current) {
        const offset = beforeChunks[Math.min(beforeIndex, Math.max(0, beforeChunks.length - 1))]?.offset || 0;
        current = { offset, before: "", after: "" };
        groups.push(current);
      }
      const key = part.added ? "after" : "before";
      current[key] = current[key] ? `${current[key]} ${text}` : text;
    } else {
      current = null;
    }
    if (!part.added) beforeIndex += part.value.length;
  }
  return groups;
}

function overviewChanges(before, after) {
  if (before === after) return [];
  // Keep markup as text, including changes to image URLs and attributes.
  const tokens = html => html.match(/<[^>]*>|[^<]+|</g) || [];
  const parts = diffArrays(tokens(before), tokens(after), { maxEditLength: 600, timeout: 80 });
  let groups = [];
  if (parts) {
    let offset = 0;
    let current;
    for (const part of parts) {
      const value = part.value.join("");
      if (part.added || part.removed) {
        if (!current) {
          current = { offset, before: "", after: "" };
          groups.push(current);
        }
        current[part.added ? "after" : "before"] += value;
      } else {
        current = null;
      }
      if (!part.added) offset += value.length;
    }
  } else {
    groups = fallbackOverviewChanges(before, after) || [{ offset: 0, before, after }];
  }
  return groups.slice(0, 20).map((group, index) => {
    let start = 0;
    while (start < group.before.length && group.before[start] === group.after[start]) start++;
    const excerpt = value => {
      const left = Math.max(0, start - 45);
      const right = start + 145;
      return (left ? "…" : "") + value.slice(left, right) + (value.length > right ? "…" : "");
    };
    return {
      position: group.offset + start + 1,
      before: excerpt(group.before),
      after: excerpt(group.after),
      omitted: index === 19 ? Math.max(0, groups.length - 20) : 0
    };
  });
}

function createContentSync({
  getCampaignSites, readCampaignConfig, validateRevisionRequest, readSource,
  prepareSiteSession, productExistsInCurrentSite, readProductSnapshot,
  saveProductContentAndVerify, detailAddressReplacementFeature, normalize,
  contentSyncFingerprint, contentSyncCustomFieldChanges, contentSyncDifference
}) {
  function contentSyncRequest(body) {
    const sites = getCampaignSites(readCampaignConfig()).filter((site) => site.enabled !== false);
    return validateRevisionRequest({ ...(body || {}), sourceSiteCode: "hq" }, sites);
  }

  function parseContentSyncFingerprints(value) {
    if (!value) return {};
    if (typeof value === "object") return value;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      throw new Error("目标产品预览指纹格式不正确，请重新预览。");
    }
  }

  function contentSyncAlbumImageSource(body, file) {
    return String(file?.path || body?.productAlbumImageUrl || "").trim();
  }

  async function previewContentSyncAlbum(site, productName, imageSource, body, logs) {
    if (!imageSource) return null;
    if (!detailAddressReplacementFeature?.preview) {
      throw new Error("Details 一键同步缺少 Product Album 高清图预览能力。");
    }
    return detailAddressReplacementFeature.preview({
      ...(body || {}),
      sites: [site.siteCode],
      items: [{ productName, productAlbumImage: imageSource }]
    }, logs);
  }

  async function submitContentSyncAlbum(site, productName, imageSource, body, logs) {
    if (!imageSource) return null;
    if (!detailAddressReplacementFeature?.submit) {
      throw new Error("Details 一键同步缺少 Product Album 高清图替换能力。");
    }
    return detailAddressReplacementFeature.submit({
      ...(body || {}),
      sites: [site.siteCode],
      items: [{ productName, productAlbumImage: imageSource }]
    }, logs);
  }

  async function previewContentSync(body, productAlbumImageFile, logs) {
    if (Array.isArray(productAlbumImageFile) && logs === undefined) {
      logs = productAlbumImageFile;
      productAlbumImageFile = null;
    }
    const request = contentSyncRequest(body);
    const source = await readSource(request, body, logs, { requireSpecifications: false });
    const albumImageSource = contentSyncAlbumImageSource(body, productAlbumImageFile);
    const results = [];
    for (const target of request.targets) {
      try {
        const session = await prepareSiteSession(target.site, body, logs);
        const existing = await productExistsInCurrentSite(session.page, request.productName, logs);
        if (!existing.exists) {
          results.push({ status: "skipped", site: target.site, productName: request.productName });
          continue;
        }
        const current = await readProductSnapshot(
          session.page, request.productName, logs, "", { requireSpecifications: false }
        );
        const detailChanged = current.detail.overview !== source.snapshot.detail.overview;
        const albumPreview = await previewContentSyncAlbum(
          target.site, request.productName, albumImageSource, body, logs
        );
        const albumChanged = Boolean(albumPreview?.matchCount);
        const specificationChanged = false;
        results.push({
          status: detailChanged || albumChanged ? "ready" : "no-change",
          site: target.site,
          productName: request.productName,
          goodsId: current.goodsId,
          fingerprint: contentSyncFingerprint(current),
          detailChanged,
          overviewChanges: overviewChanges(current.detail.overview, source.snapshot.detail.overview),
          albumChanged,
          albumMatchCount: albumPreview?.matchCount || 0,
          specificationChanged,
          currentOverviewLength: current.detail.overview.length,
          desiredOverviewLength: source.snapshot.detail.overview.length,
          currentSpecificationLength: current.detail.specifications.length
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        results.push({
          status: "failed",
          site: target.site,
          productName: request.productName,
          error: error?.message || String(error)
        });
      }
    }
    return {
      mode: "product-content-sync-preview",
      productName: request.productName,
      source: {
        site: request.sourceSite,
        goodsId: source.snapshot.goodsId,
        fingerprint: contentSyncFingerprint(source.snapshot),
        overviewLength: source.snapshot.detail.overview.length,
        specificationLength: source.snapshot.detail.specifications.length
      },
      albumImageRequested: Boolean(albumImageSource),
      targetCount: results.length,
      readyCount: results.filter((item) => item.status === "ready").length,
      noChangeCount: results.filter((item) => item.status === "no-change").length,
      skippedCount: results.filter((item) => item.status === "skipped").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  function isSkipReadback(body) {
    return body?.skipReadbackVerification === true
      || ["1", "true", "on"].includes(normalize(body?.skipReadbackVerification).toLowerCase());
  }

  async function submitContentSync(body, productAlbumImageFile, logs, direct = false) {
    if (Array.isArray(productAlbumImageFile) && logs === undefined) {
      logs = productAlbumImageFile;
      productAlbumImageFile = null;
    }
    const skipReadbackVerification = isSkipReadback(body);
    const request = contentSyncRequest(body);
    const source = await readSource(request, body, logs, { requireSpecifications: false });
    const albumImageSource = contentSyncAlbumImageSource(body, productAlbumImageFile);
    const expectedSourceFingerprint = normalize(body?.expectedSourceFingerprint);
    if (!direct && (!expectedSourceFingerprint || expectedSourceFingerprint !== contentSyncFingerprint(source.snapshot))) {
      throw new Error("国际站产品内容在预览后发生变化，请重新预览。");
    }
    if (direct && !source.snapshot.detail.overview.trim()) {
      throw new Error("国际站 Overview 为空，请先预览确认。");
    }
    const expectedTargets = direct ? {} : parseContentSyncFingerprints(body?.expectedTargetFingerprints);
    const results = [];
    for (const target of request.targets) {
      let changes;
      let overviewSaved = false;
      try {
        const session = await prepareSiteSession(target.site, body, logs);
        const existing = await productExistsInCurrentSite(session.page, request.productName, logs);
        if (!existing.exists) {
          results.push({ status: "skipped", site: target.site, productName: request.productName });
          continue;
        }
        const before = await readProductSnapshot(
          session.page, request.productName, logs, "", { requireSpecifications: false }
        );
        const expectedFingerprint = normalize(expectedTargets[target.site.siteCode]);
        if (!direct && !expectedFingerprint) {
          results.push({
            status: "skipped",
            site: target.site,
            productName: request.productName,
            error: "该站点没有可执行的预览快照，未保存。"
          });
          continue;
        }
        if (!direct && expectedFingerprint !== contentSyncFingerprint(before)) {
          throw new Error("目标产品内容在预览后发生变化，请重新预览。");
        }
        const detailChanged = before.detail.overview !== source.snapshot.detail.overview;
        if (!detailChanged && !albumImageSource) {
          results.push({ status: "no-change", site: target.site, productName: request.productName, goodsId: before.goodsId });
          continue;
        }
        changes = overviewChanges(before.detail.overview, source.snapshot.detail.overview);
        const saved = detailChanged
          ? await saveProductContentAndVerify({
              page: session.page,
              productName: request.productName,
              logs,
              overview: source.snapshot.detail.overview,
              specifications: before.detail.specifications,
              productDescription: before.productDescription,
              currentSpecificationFieldName: before.detail.specificationsFieldName,
              nextSpecificationFieldName: before.detail.specificationsFieldName,
              goodsId: before.goodsId,
              requireSpecificationField: false,
              fillAdsProductTitle: false,
              skipReadbackVerification
            })
          : { after: before, readback: { skipped: false, verification: { detail: true } } };
        overviewSaved = detailChanged;
        const albumSubmit = await submitContentSyncAlbum(
          target.site, request.productName, albumImageSource, body, logs
        );
        const albumFailed = Boolean(albumSubmit && albumSubmit.completedCount !== 1);
        const readbackSkipped = Boolean(saved.readback?.skipped);
        const customFieldChanges = readbackSkipped || !saved.after?.pcView?.customs
          ? []
          : contentSyncCustomFieldChanges(before.pcView.customs, saved.after.pcView.customs);
        results.push({
          status: customFieldChanges.length || albumFailed ? "completed-with-warning" : "completed",
          readbackSkipped,
          site: target.site,
          productName: request.productName,
          goodsId: saved.after?.goodsId || before.goodsId,
          overviewChanges: changes,
          detail: readbackSkipped ? "skipped-readback" : (saved.readback.verification.detail ? "passed" : "failed"),
          album: albumImageSource ? (albumFailed ? "failed" : "passed") : "not-requested",
          albumError: albumFailed
            ? albumSubmit?.results?.[0]?.error || albumSubmit?.error || "Product Album 高清图替换失败。"
            : "",
          specification: customFieldChanges.length ? "changed-after-save" : "preserved",
          customFieldChanges
        });
      } catch (error) {
        if (error?.code === "TASK_CANCELLED") throw error;
        const readback = error?.readback;
        results.push({
          overviewChanges: changes,
          status: overviewSaved || error?.saveAccepted ? "saved-unverified" : "failed",
          site: target.site,
          productName: request.productName,
          error: error?.message || String(error),
          ...(readback ? {
            readback: {
              ...readback.verification,
              overviewDifference: contentSyncDifference(
                source.snapshot.detail.overview, readback.snapshot.detail.overview
              )
            }
          } : {})
        });
      }
    }
    return {
      mode: direct ? "product-content-sync-execute" : "product-content-sync-submit",
      productName: request.productName,
      sourceSite: request.sourceSite,
      skipReadbackVerification,
      albumImageRequested: Boolean(albumImageSource),
      targetCount: results.length,
      completedCount: results.filter((item) => item.status === "completed").length,
      warningCount: results.filter((item) => item.status === "completed-with-warning").length,
      unverifiedCount: results.filter((item) => item.status === "saved-unverified").length,
      noChangeCount: results.filter((item) => item.status === "no-change").length,
      skippedCount: results.filter((item) => item.status === "skipped").length,
      failedCount: results.filter((item) => item.status === "failed").length,
      results
    };
  }

  async function executeContentSync(body, logs) {
    if (body?.productAlbumImageUrl || body?.productAlbumImage) {
      throw new Error("替换 Product Album 高清图必须先预览。");
    }
    return submitContentSync(body, null, logs, true);
  }

  let running = false;
  function exclusive(operation) {
    return async (...args) => {
      if (running) throw new Error("已有 Details 同步任务正在运行，请等待完成。");
      running = true;
      try {
        return await operation(...args);
      } finally {
        running = false;
      }
    };
  }

  return {
    previewContentSync: exclusive(previewContentSync),
    submitContentSync: exclusive((body, file, logs) => submitContentSync(body, file, logs)),
    executeContentSync: exclusive(executeContentSync)
  };
}

module.exports = { createContentSync, overviewChanges };
