window.contentSyncReport = (() => {
  function appendChanges(lines, changes, field) {
    for (const change of changes || []) {
      lines.push(`  · ${field} 第 ${change.position} 个字符附近`);
      lines.push(`    − 原内容  ${JSON.stringify(change.before)}`);
      lines.push(`    + 目标值  ${JSON.stringify(change.after)}`);
      if (change.omitted) lines.push(`    另有 ${change.omitted} 处差异未展开`);
    }
  }

  function contentSyncLines(result) {
    const preview = result.mode === "product-content-sync-preview";
    const lines = [
      preview ? "Details 一键同步预览（尚未保存）" : "Details 一键同步结果",
      `产品：${result.productName}`,
      `源站点：International (hq)${result.source?.goodsId ? ` / Goods ID ${result.source.goodsId}` : ""}`,
      preview
        ? `目标 ${result.targetCount}：待同步 ${result.readyCount}，内容相同 ${result.noChangeCount}，产品不存在 ${result.skippedCount}，失败 ${result.failedCount}`
        : `目标 ${result.targetCount}：完成 ${result.completedCount}，已同步但需核查 ${result.warningCount || 0}，已保存待核验 ${result.unverifiedCount || 0}，内容相同 ${result.noChangeCount}，产品不存在/无快照 ${result.skippedCount}，失败 ${result.failedCount}`,
      "",
      result.albumImageRequested
        ? "同步 PC Details → Overview，并替换 Product Album 高清图；不修改 Specifications、语言包或 Product Description。"
        : "仅同步 PC Details → Overview；不修改 Specifications、语言包、Product Description 或其他配置。"
    ];
    result.results.forEach((item) => {
      const label = item.status === "ready" ? "有差异，待同步"
        : item.status === "completed" ? (item.readbackSkipped || result.skipReadbackVerification ? "完成（已跳过回读核验）" : "完成并回读通过")
          : item.status === "completed-with-warning" ? "Overview 已回读通过，其他字段需核查"
            : item.status === "saved-unverified" ? "保存请求成功，回读未确认"
          : item.status === "no-change" ? "跳过（内容相同）"
            : item.status === "skipped" ? "跳过（产品不存在或无可执行快照）" : "失败";
      lines.push(`- ${item.site.name} (${item.site.siteCode}) | ${label}${item.error ? ` | ${item.error}` : ""}`);
      if (preview && item.status !== "skipped" && item.status !== "failed") {
        lines.push(`  · Details：${item.detailChanged ? "将替换" : "相同"} (${item.currentOverviewLength} → ${item.desiredOverviewLength} 字符)`);
        if (result.albumImageRequested) {
          lines.push(`  · Product Album 高清图：${item.albumChanged ? "将替换" : "未找到可替换字段"}`);
        }
      }
      appendChanges(lines, item.overviewChanges, "Overview");
      if (!preview && result.albumImageRequested) {
        lines.push(`  · Product Album 高清图：${item.album === "passed" ? "回读通过" : item.album === "failed" ? `失败（${item.albumError || "未确认"}）` : "未执行"}`);
      }
      (item.customFieldChanges || []).forEach((change) => {
        lines.push(`  · 自定义字段 ${change.index}：${change.beforeName} → ${change.afterName}${change.valueChanged ? "，内容不同" : ""}`);
        if (change.valueChanged) lines.push(`    首处差异 ${change.difference.offset + 1} 字符，长度 ${change.difference.beforeLength} → ${change.difference.afterLength}；保存前「${change.difference.beforeExcerpt}」，回读「${change.difference.afterExcerpt}」`);
      });
      if (item.readback?.overviewDifference && !item.readback.detail) {
        const difference = item.readback.overviewDifference;
        lines.push(`  · Overview 首处差异 ${difference.offset + 1} 字符，长度 ${difference.beforeLength} → ${difference.afterLength}；国际站「${difference.beforeExcerpt}」，回读「${difference.afterExcerpt}」`);
      }
    });
    return lines;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function statusMeta(status) {
    return ({
      ready: { label: "有差异，待执行", cls: "is-ready", open: true },
      completed: { label: "完成并回读通过", cls: "is-ok", open: false },
      "completed-with-warning": { label: "已同步但需核查", cls: "is-warn", open: true },
      "saved-unverified": { label: "已保存待核验", cls: "is-warn", open: true },
      partial: { label: "部分通过", cls: "is-warn", open: true },
      "no-change": { label: "内容相同（跳过）", cls: "is-muted", open: false },
      skipped: { label: "跳过", cls: "is-muted", open: false },
      failed: { label: "失败", cls: "is-error", open: true }
    })[status] || { label: String(status || ""), cls: "is-muted", open: false };
  }

  function renderDiffGroupHtml(field, changes) {
    if (!changes?.length) return "";
    const blocks = changes.map((change) => {
      const before = change.before ? `<div class="diff-line diff-before"><span class="diff-sign">−</span><code>${escapeHtml(change.before)}</code></div>` : "";
      const after = change.after ? `<div class="diff-line diff-after"><span class="diff-sign">+</span><code>${escapeHtml(change.after)}</code></div>` : "";
      const omitted = change.omitted ? `<div class="diff-omitted">另有 ${change.omitted} 处差异未展开</div>` : "";
      return `<div class="diff-change-block">`
        + `<div class="diff-change-pos">${escapeHtml(field)} · 第 ${Number(change.position) || 1} 字符附近</div>`
        + before + after + omitted
        + `</div>`;
    }).join("");
    return `<div class="diff-change-group">${blocks}</div>`;
  }

  function collectSiteEntries(result) {
    if (!result || !Array.isArray(result.results)) return [];
    if (result.mode?.startsWith("product-publishing-batch-")) {
      const entries = [];
      result.results.forEach((product) => {
        const siteResults = product.result?.results || [];
        if (!siteResults.length) {
          entries.push({
            title: product.productName,
            status: product.status,
            error: product.error,
            overviewChanges: [],
            specificationChanges: []
          });
          return;
        }
        siteResults.forEach((siteItem) => {
          entries.push({
            ...siteItem,
            title: `${product.productName} · ${siteItem.site?.name || siteItem.site?.siteCode || ""}`
              + (siteItem.site?.siteCode ? ` (${siteItem.site.siteCode})` : "")
          });
        });
      });
      return entries;
    }
    return result.results.map((item) => ({
      ...item,
      title: item.title || (`${item.site?.name || item.site?.siteCode || ""}`
        + (item.site?.siteCode ? ` (${item.site.siteCode})` : "")
        + (item.productName && item.productName !== result.productName ? ` · ${item.productName}` : ""))
    }));
  }

  function renderVisualReport(container, result) {
    if (!container) return;
    const entries = collectSiteEntries(result);
    if (!entries.length) {
      container.innerHTML = "";
      container.hidden = true;
      return;
    }
    const counts = {
      ready: 0, ok: 0, warn: 0, muted: 0, error: 0
    };
    entries.forEach((item) => {
      const meta = statusMeta(item.status);
      if (meta.cls === "is-ready") counts.ready += 1;
      else if (meta.cls === "is-ok") counts.ok += 1;
      else if (meta.cls === "is-warn") counts.warn += 1;
      else if (meta.cls === "is-error") counts.error += 1;
      else counts.muted += 1;
    });

    const summaryChips = [
      counts.ready ? `<span class="diff-chip is-ready">待执行 ${counts.ready}</span>` : "",
      counts.ok ? `<span class="diff-chip is-ok">完成 ${counts.ok}</span>` : "",
      counts.warn ? `<span class="diff-chip is-warn">需核查 ${counts.warn}</span>` : "",
      counts.muted ? `<span class="diff-chip is-muted">无变化/跳过 ${counts.muted}</span>` : "",
      counts.error ? `<span class="diff-chip is-error">失败 ${counts.error}</span>` : ""
    ].filter(Boolean).join("");

    const cards = entries.map((item) => {
      const meta = statusMeta(item.status);
      const badgeLabel = item.status === "completed" && (item.readbackSkipped || result.skipReadbackVerification)
        ? "完成（已跳过回读核验）"
        : meta.label;
      const diffCount = (item.overviewChanges?.length || 0) + (item.specificationChanges?.length || 0);
      const openByDefault = meta.open || diffCount > 0 || Boolean(item.customFieldChanges?.length) || Boolean(item.operations?.length);
      const detailParts = [];
      if (item.error) {
        detailParts.push(`<div class="diff-error-msg">${escapeHtml(item.error)}</div>`);
      }
      if (item.reason || item.note) {
        detailParts.push(`<div class="diff-meta-line">${escapeHtml(item.reason || item.note)}</div>`);
      }
      if (item.downloadId) {
        detailParts.push(`<div class="diff-meta-line">UMP Download ID：${escapeHtml(item.downloadId)}</div>`);
      }
      if (item.datasheetFileName || item.afterDirect) {
        const beforeVal = item.beforeDirect || item.currentDirect || "（空）";
        const afterVal = item.afterDirect || `待上传：${item.datasheetFileName}`;
        detailParts.push(`<div class="diff-meta-line">Datasheet (direct)：${escapeHtml(beforeVal)} → ${escapeHtml(afterVal)}</div>`);
      }
      if (item.coverFileName || item.afterCover) {
        const beforeVal = item.beforeCover || item.currentCover || "（空）";
        const afterVal = item.afterCover || `待上传：${item.coverFileName}`;
        detailParts.push(`<div class="diff-meta-line">图标 (cover)：${escapeHtml(beforeVal)} → ${escapeHtml(afterVal)}</div>`);
      }
      if (item.operations?.length) {
        item.operations.forEach((op) => {
          detailParts.push(`<div class="diff-meta-line">[${op.type === "delete" ? "删除" : "替换"}] ${escapeHtml(op.summary || op.targetText || "")}</div>`);
        });
      }
      if (typeof item.currentOverviewLength === "number" && typeof item.desiredOverviewLength === "number" && item.detailChanged) {
        detailParts.push(`<div class="diff-meta-line">Overview 长度：${item.currentOverviewLength} → ${item.desiredOverviewLength} 字符</div>`);
      }
      if (typeof item.currentSpecificationLength === "number" && typeof item.desiredSpecificationLength === "number" && item.specificationChanged) {
        detailParts.push(`<div class="diff-meta-line">Specification 长度：${item.currentSpecificationLength} → ${item.desiredSpecificationLength} 字符</div>`);
      }
      if (item.albumChanged || (item.album && item.album !== "not-requested")) {
        const albumText = item.album === "passed" ? "回读通过"
          : item.album === "failed" ? `失败（${item.albumError || "未确认"}）`
            : item.albumChanged ? "将替换高清图" : "未执行";
        detailParts.push(`<div class="diff-meta-line">Product Album：${escapeHtml(albumText)}</div>`);
      }
      detailParts.push(renderDiffGroupHtml("Overview", item.overviewChanges));
      detailParts.push(renderDiffGroupHtml("Specification", item.specificationChanges));
      if (item.customFieldChanges?.length) {
        item.customFieldChanges.forEach((change) => {
          detailParts.push(
            `<div class="diff-warn-msg">自定义字段 ${escapeHtml(change.index)}：${escapeHtml(change.beforeName)} → ${escapeHtml(change.afterName)}${change.valueChanged ? "（内容发生变化）" : ""}</div>`
          );
        });
      }
      if (item.warnings?.length) {
        item.warnings.forEach((warning) => {
          detailParts.push(`<div class="diff-warn-msg">${escapeHtml(warning.message || String(warning))}</div>`);
        });
      }
      const bodyHtml = detailParts.filter(Boolean).join("");
      const badgeExtra = diffCount ? ` · ${diffCount} 处差异` : "";
      if (!bodyHtml) {
        return `<div class="diff-site-row ${meta.cls}">`
          + `<span class="diff-site-title">${escapeHtml(item.title)}</span>`
          + `<span class="diff-badge ${meta.cls}">${escapeHtml(badgeLabel)}</span>`
          + `</div>`;
      }
      return `<details class="diff-site-card ${meta.cls}"${openByDefault ? " open" : ""}>`
        + `<summary>`
        + `<span class="diff-site-title">${escapeHtml(item.title)}</span>`
        + `<span class="diff-badge ${meta.cls}">${escapeHtml(badgeLabel + badgeExtra)}</span>`
        + `</summary>`
        + `<div class="diff-site-body">${bodyHtml}</div>`
        + `</details>`;
    }).join("");

    container.innerHTML = `<div class="diff-summary-bar">${summaryChips}</div><div class="diff-site-list">${cards}</div>`;
    container.hidden = false;
  }

  return { appendChanges, contentSyncLines, renderVisualReport };
})();
