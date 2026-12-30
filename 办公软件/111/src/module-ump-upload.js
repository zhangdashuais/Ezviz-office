/** 产品资料 → UMP 下载中心上传（支持单条/批量新增与替换，自动读取本机 .env 凭据）。 */
(() => {
  "use strict";

  const root = document.getElementById("tab-ump-upload");
  if (!root) return;

  const byId = (id) => document.getElementById(id);
  const credentialBadge = byId("umpCredentialBadge");
  const refreshCatalogBtn = byId("umpRefreshCatalogBtn");
  const modeSingleBtn = byId("umpModeSingleBtn");
  const modeBatchBtn = byId("umpModeBatchBtn");
  const singlePanel = byId("umpSinglePanel");
  const batchPanel = byId("umpBatchPanel");

  const searchInput = byId("umpSearchInput");
  const searchBtn = byId("umpSearchBtn");
  const searchStatus = byId("umpSearchStatus");
  const searchResults = byId("umpSearchResults");

  const singleAction = byId("umpSingleAction");
  const singleTitle = byId("umpSingleTitle");
  const singleDownloadId = byId("umpSingleDownloadId");
  const singleType = byId("umpSingleType");
  const singleLevel2Label = byId("umpSingleLevel2Label");
  const singleLevel2 = byId("umpSingleLevel2");
  const singlePathnameLabel = byId("umpSinglePathnameLabel");
  const singlePathname = byId("umpSinglePathname");
  const singleProductQueryLabel = byId("umpSingleProductQueryLabel");
  const singleProductQuery = byId("umpSingleProductQuery");
  const singleDatasheetFile = byId("umpSingleDatasheetFile");
  const singleCoverFile = byId("umpSingleCoverFile");
  const singleAutoLinkProduct = byId("umpSingleAutoLinkProduct");
  const singleSkipReadback = byId("umpSingleSkipReadback");
  const singlePreviewBtn = byId("umpSinglePreviewBtn");
  const singleSubmitBtn = byId("umpSingleSubmitBtn");

  const batchMode = byId("umpBatchMode");
  const batchType = byId("umpBatchType");
  const batchLevel2 = byId("umpBatchLevel2");
  const batchDatasheetsInput = byId("umpBatchDatasheetsInput");
  const batchCoversInput = byId("umpBatchCoversInput");
  const batchDefaultCoverInput = byId("umpBatchDefaultCoverInput");
  const batchAutoLinkProduct = byId("umpBatchAutoLinkProduct");
  const batchSkipReadback = byId("umpBatchSkipReadback");
  const batchAddRowBtn = byId("umpBatchAddRowBtn");
  const batchClearBtn = byId("umpBatchClearBtn");
  const batchCount = byId("umpBatchCount");
  const batchTableBody = byId("umpBatchTableBody");
  const batchPreviewBtn = byId("umpBatchPreviewBtn");
  const batchSubmitBtn = byId("umpBatchSubmitBtn");

  const statusEl = byId("umpUploadStatus");
  const visualReportEl = byId("umpUploadVisualReport");
  const outputEl = byId("umpUploadOutput");

  let activeTab = "single";
  let rowSeq = 0;
  let batchRows = [];
  let downloadTypes = ["Product Datasheet", "Firmware and Software", "Limited Warranty", "Test Report", "Other"];
  let level2Options = ["Security Cameras", "Smart Home", "Alarm & Sensor", "NVR", "Network", "Action Camera"];
  let validatedPreview = null;
  let validatedSignature = "";

  function setStatus(message, type = "") {
    statusEl.textContent = message;
    statusEl.classList.remove("ok", "warn");
    if (type) statusEl.classList.add(type);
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

  function normalizeKey(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "");
  }

  function inferTitleFromFileName(fileName) {
    const clean = String(fileName || "").replace(/\.[^.]+$/, "");
    return clean
      .replace(/[\-_]+/g, " ")
      .replace(/\(\s*\d+\s*\)$/g, "")
      .replace(/\b\d{3,4}\s*x\s*\d{3,4}\b/gi, "")
      .replace(/\b(?:product\s+)?datasheet\b/gi, "")
      .replace(/\b(?:user\s+)?manual\b/gi, "")
      .replace(/\b(?:quick\s+start\s+guide|qsg)\b/gi, "")
      .replace(/\b(?:cover|icon|thumb|thumbnail|logo)\b/gi, "")
      .replace(/\bv\d+(?:\.\d+)*\b$/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function fileSig(file) {
    return file ? [file.name, file.size, file.lastModified] : null;
  }

  function invalidatePreview() {
    validatedPreview = null;
    validatedSignature = "";
    singleSubmitBtn.disabled = true;
    batchSubmitBtn.disabled = true;
  }

  function populateTypeSelects() {
    const typeHtml = downloadTypes
      .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
      .join("");
    const level2Html = ['<option value="">不指定 / 自动</option>']
      .concat(level2Options.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`))
      .join("");
    const keepVal = (select, html, fallback) => {
      const prev = select.value;
      select.innerHTML = html;
      select.value = [...select.options].some((o) => o.value === prev) ? prev : fallback;
    };
    keepVal(singleType, typeHtml, "Product Datasheet");
    keepVal(batchType, typeHtml, "Product Datasheet");
    keepVal(singleLevel2, level2Html, "Security Cameras");
    keepVal(batchLevel2, level2Html, "Security Cameras");
  }

  function updateSingleFieldVisibility() {
    const replaceOnly = singleAction.value === "replace";
    singleLevel2Label.hidden = singleLevel2.hidden = replaceOnly;
    singlePathnameLabel.hidden = singlePathname.hidden = replaceOnly;
    singleProductQueryLabel.hidden = singleProductQuery.hidden = replaceOnly;
    invalidatePreview();
  }

  function switchTab(next) {
    activeTab = next === "batch" ? "batch" : "single";
    const isSingle = activeTab === "single";
    modeSingleBtn.setAttribute("aria-pressed", String(isSingle));
    modeBatchBtn.setAttribute("aria-pressed", String(!isSingle));
    singlePanel.hidden = !isSingle;
    batchPanel.hidden = isSingle;
    invalidatePreview();
  }

  function renderBatchTable() {
    batchCount.textContent = `共 ${batchRows.length} 条待处理资料`;
    if (!batchRows.length) {
      batchTableBody.innerHTML = '<tr><td colspan="8" class="ump-empty-cell">请先批量选择资料文件，或点击「手动添加一行」。</td></tr>';
      return;
    }
    const modeOpts = [
      ["", "跟随批量默认"],
      ["auto", "自动判断"],
      ["replace", "仅替换"],
      ["create", "仅新增"]
    ];
    batchTableBody.innerHTML = batchRows.map((row, idx) => {
      const modeHtml = modeOpts.map(([v, label]) =>
        `<option value="${v}"${row.mode === v ? " selected" : ""}>${label}</option>`
      ).join("");
      const typeHtml = downloadTypes.map((t) =>
        `<option value="${escapeHtml(t)}"${row.downloadTypeTitle === t ? " selected" : ""}>${escapeHtml(t)}</option>`
      ).join("");
      const lv2Html = ['<option value="">不指定</option>']
        .concat(level2Options.map((c) =>
          `<option value="${escapeHtml(c)}"${row.level2Title === c ? " selected" : ""}>${escapeHtml(c)}</option>`
        )).join("");
      const dsName = row.datasheetFile ? row.datasheetFile.name : "未选资料文件";
      const coverName = row.coverFile
        ? row.coverFile.name
        : (batchDefaultCoverInput.files?.[0] ? `默认图标：${batchDefaultCoverInput.files[0].name}` : "未选图标（新增必填）");
      return `<tr data-row-key="${escapeHtml(row.itemKey)}">`
        + `<td>${idx + 1}</td>`
        + `<td><select class="ump-row-mode" aria-label="第 ${idx + 1} 行上传模式">${modeHtml}</select></td>`
        + `<td><input type="text" class="ump-row-title" value="${escapeHtml(row.productName)}" placeholder="产品标题" aria-label="第 ${idx + 1} 行产品标题"></td>`
        + `<td><input type="text" class="ump-row-id" value="${escapeHtml(row.downloadId)}" placeholder="可选" aria-label="第 ${idx + 1} 行 Download ID"></td>`
        + `<td><select class="ump-row-type" aria-label="第 ${idx + 1} 行文件类型">${typeHtml}</select>`
        + `<select class="ump-row-level2" aria-label="第 ${idx + 1} 行二级分类" style="margin-top:4px;">${lv2Html}</select></td>`
        + `<td class="ump-batch-file-cell"><div class="ump-batch-file-name${row.datasheetFile ? "" : " is-missing"}">${escapeHtml(dsName)}</div>`
        + `<input type="file" class="ump-row-ds-file" accept=".pdf,.zip,.rar,.exe,.xls,.xlsx" aria-label="第 ${idx + 1} 行资料文件"></td>`
        + `<td class="ump-batch-file-cell"><div class="ump-batch-file-name${row.coverFile ? "" : " is-missing"}">${escapeHtml(coverName)}</div>`
        + `<input type="file" class="ump-row-cover-file" accept=".jpg,.jpeg,.png,.gif,image/jpeg,image/png,image/gif" aria-label="第 ${idx + 1} 行图标文件"></td>`
        + `<td><button type="button" class="monitor-secondary-btn ump-row-mini-btn ump-row-remove">删除</button></td>`
        + `</tr>`;
    }).join("");
  }

  function addBatchRow(partial = {}) {
    rowSeq += 1;
    batchRows.push({
      itemKey: `row-${rowSeq}`,
      mode: partial.mode || "",
      productName: partial.productName || "",
      downloadId: partial.downloadId || "",
      downloadTypeTitle: partial.downloadTypeTitle || batchType.value || "Product Datasheet",
      level2Title: partial.level2Title ?? batchLevel2.value ?? "",
      datasheetFile: partial.datasheetFile || null,
      coverFile: partial.coverFile || null
    });
  }

  function currentPayloadItems() {
    if (activeTab === "single") {
      return [{
        itemKey: "single-1",
        mode: singleAction.value,
        productName: singleTitle.value.trim(),
        downloadId: singleDownloadId.value.trim(),
        pathname: singlePathname.value.trim(),
        downloadTypeTitle: singleType.value || "Product Datasheet",
        level2Title: singleLevel2.value || "",
        productQuery: singleProductQuery.value.trim(),
        autoLinkProduct: singleAutoLinkProduct.checked,
        datasheetFile: singleDatasheetFile.files?.[0] || null,
        coverFile: singleCoverFile.files?.[0] || null
      }];
    }
    return batchRows.map((row) => ({
      itemKey: row.itemKey,
      mode: row.mode || batchMode.value,
      productName: row.productName.trim(),
      downloadId: row.downloadId.trim(),
      pathname: "",
      downloadTypeTitle: row.downloadTypeTitle || batchType.value || "Product Datasheet",
      level2Title: row.level2Title ?? batchLevel2.value ?? "",
      productQuery: "",
      autoLinkProduct: batchAutoLinkProduct.checked,
      datasheetFile: row.datasheetFile,
      coverFile: row.coverFile
    }));
  }

  function currentSignature() {
    const items = currentPayloadItems();
    return JSON.stringify({
      activeTab,
      skipReadback: activeTab === "single" ? singleSkipReadback.checked : batchSkipReadback.checked,
      defaultCover: activeTab === "batch" ? fileSig(batchDefaultCoverInput.files?.[0]) : null,
      items: items.map((it) => ({
        itemKey: it.itemKey,
        mode: it.mode,
        productName: it.productName,
        downloadId: it.downloadId,
        pathname: it.pathname,
        downloadTypeTitle: it.downloadTypeTitle,
        level2Title: it.level2Title,
        productQuery: it.productQuery,
        autoLinkProduct: it.autoLinkProduct,
        ds: fileSig(it.datasheetFile),
        cover: fileSig(it.coverFile)
      }))
    });
  }

  function buildFormData(extra = {}) {
    const items = currentPayloadItems();
    if (!items.length) throw new Error("请至少添加一条待上传的产品资料。");
    const form = new FormData();
    const manifest = [];

    items.forEach((item, idx) => {
      if (!item.productName && !item.downloadId) {
        throw new Error(`第 ${idx + 1} 条缺少产品标题或 Download ID。`);
      }
      if (!item.datasheetFile && !item.coverFile) {
        throw new Error(`第 ${idx + 1} 条「${item.productName || item.downloadId}」未选择资料文件或图标文件。`);
      }
      const dsField = `datasheet_${idx}`;
      const coverField = `cover_${idx}`;
      if (item.datasheetFile) form.append(dsField, item.datasheetFile, item.datasheetFile.name);
      if (item.coverFile) form.append(coverField, item.coverFile, item.coverFile.name);
      manifest.push({
        itemKey: item.itemKey,
        mode: item.mode,
        productName: item.productName,
        downloadId: item.downloadId,
        pathname: item.pathname,
        downloadTypeTitle: item.downloadTypeTitle,
        level2Title: item.level2Title,
        productQuery: item.productQuery,
        autoLinkProduct: item.autoLinkProduct,
        datasheetField: dsField,
        coverField
      });
    });

    form.append("itemsJson", JSON.stringify(manifest));
    form.append("mode", activeTab === "single" ? singleAction.value : batchMode.value);
    form.append("defaultDownloadType", activeTab === "single" ? singleType.value : batchType.value);
    form.append("defaultLevel2", activeTab === "single" ? singleLevel2.value : batchLevel2.value);
    form.append("autoLinkProduct", (activeTab === "single" ? singleAutoLinkProduct.checked : batchAutoLinkProduct.checked) ? "1" : "0");
    if ((activeTab === "single" ? singleSkipReadback.checked : batchSkipReadback.checked)) {
      form.append("skipReadbackVerification", "1");
    }
    if (activeTab === "batch" && batchDefaultCoverInput.files?.[0]) {
      const defCover = batchDefaultCoverInput.files[0];
      form.append("defaultCover", defCover, defCover.name);
    }
    Object.entries(extra).forEach(([key, value]) => form.append(key, value));
    return { form, items, signature: currentSignature() };
  }

  function renderResult(data, submitting) {
    const result = data.result || {};
    const rows = Array.isArray(result.results) ? result.results : [];
    const lines = [
      submitting ? "UMP 下载中心上传执行结果" : "UMP 下载中心上传预览（尚未写入）",
      submitting
        ? `共 ${result.itemCount || rows.length} 条：完成 ${result.completedCount || 0}，跳过 ${result.skippedCount || 0}，失败 ${result.failedCount || 0}`
        : `共 ${result.itemCount || rows.length} 条：待执行 ${result.readyCount || 0}，跳过 ${result.skippedCount || 0}，失败 ${result.failedCount || 0}`,
      ""
    ];

    rows.forEach((item) => {
      const actionTag = item.action === "create" ? "新增" : item.action === "replace" ? "替换" : "处理";
      const statusText = item.status === "ready" ? `待${actionTag}`
        : item.status === "completed" ? (item.readbackSkipped || result.skipReadbackVerification ? `${actionTag}成功（已跳过回读核验）` : `${actionTag}成功并回读通过`)
          : item.status === "skipped" ? "已跳过" : "失败";
      lines.push(`- ${item.title || item.productName || "UMP 记录"} | ${statusText}${item.error ? ` | ${item.error}` : ""}`);
      if (item.downloadId) lines.push(`  · Download ID：${item.downloadId}`);
      if (item.note) lines.push(`  · 说明：${item.note}`);
      if (item.datasheetFileName || item.afterDirect) {
        lines.push(`  · 资料文件 (direct)：${item.beforeDirect || item.currentDirect || "（新建）"} → ${item.afterDirect || `待上传 ${item.datasheetFileName}`}`);
      }
      if (item.coverFileName || item.afterCover) {
        lines.push(`  · 图标文件 (cover)：${item.beforeCover || item.currentCover || "（新建）"} → ${item.afterCover || `待上传 ${item.coverFileName}`}`);
      }
      if (item.extendUrl) lines.push(`  · 补全多语言链接：${item.extendUrl}`);
      (item.warnings || []).forEach((w) => lines.push(`  · 提醒：${w.message || w}`));
    });
    if (data.logs?.length) {
      lines.push("", "执行日志：", ...data.logs.map((line) => `- ${line}`));
    }
    outputEl.value = lines.join("\n");

    if (window.contentSyncReport?.renderVisualReport) {
      window.contentSyncReport.renderVisualReport(visualReportEl, {
        ...result,
        results: rows.map((item) => ({
          ...item,
          note: [item.note, item.extendUrl ? `补全多语言链接：${item.extendUrl}` : ""].filter(Boolean).join(" | ")
        }))
      });
    }
  }

  async function postJsonOrForm(url, body, isJson = false) {
    const response = await fetch(url, isJson
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { method: "POST", body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      const error = new Error(data.error || `请求失败（HTTP ${response.status}）`);
      error.logs = data.logs || [];
      throw error;
    }
    return data;
  }

  async function runPreview() {
    invalidatePreview();
    singlePreviewBtn.disabled = batchPreviewBtn.disabled = true;
    try {
      const req = buildFormData();
      setStatus(`正在执行 UMP 只读预览（共 ${req.items.length} 条），不会写入下载中心…`);
      const data = await postJsonOrForm("/api/ump-upload/preview", req.form);
      if (req.signature !== currentSignature()) {
        setStatus("表单或文件已变动，请重新预览。", "warn");
        return;
      }
      renderResult(data, false);
      validatedPreview = data.result;
      validatedSignature = req.signature;
      const canSubmit = Number(data.result?.readyCount || 0) > 0;
      if (activeTab === "single") singleSubmitBtn.disabled = !canSubmit;
      else batchSubmitBtn.disabled = !canSubmit;
      setStatus(
        `预览完成：待执行 ${data.result.readyCount}，跳过 ${data.result.skippedCount || 0}，失败 ${data.result.failedCount}。`,
        data.result.failedCount ? "warn" : "ok"
      );
    } catch (error) {
      outputEl.value = [`预览失败：${error.message || error}`, ...(error.logs || [])].join("\n");
      visualReportEl.hidden = true;
      setStatus(`预览失败：${error.message || error}`, "warn");
    } finally {
      singlePreviewBtn.disabled = batchPreviewBtn.disabled = false;
    }
  }

  async function runSubmit(event) {
    event.preventDefault();
    if (!validatedPreview) {
      setStatus("请先执行只读预览，再提交上传。", "warn");
      return;
    }
    let req;
    try {
      const readyItems = (validatedPreview.results || []).filter((item) => item.status === "ready");
      if (!readyItems.length) {
        setStatus("没有通过预览的可执行项，无法提交。", "warn");
        return;
      }
      const expectedPlans = Object.fromEntries(readyItems.map((item) => [item.itemKey, {
        action: item.action,
        downloadId: item.downloadId || "",
        fingerprint: item.fingerprint || "",
        pathname: item.pathname || "",
        downloadTypeTitle: item.downloadTypeTitle || "",
        level2Title: item.level2Title || "",
        linkedProduct: item.linkedProduct || null
      }]));
      req = buildFormData({ expectedPlansJson: JSON.stringify(expectedPlans) });
    } catch (error) {
      setStatus(error.message || String(error), "warn");
      return;
    }
    if (req.signature !== validatedSignature) {
      invalidatePreview();
      setStatus("输入或文件已修改，请重新预览后再提交。", "warn");
      return;
    }
    const createCount = (validatedPreview.results || []).filter((r) => r.status === "ready" && r.action === "create").length;
    const replaceCount = (validatedPreview.results || []).filter((r) => r.status === "ready" && r.action === "replace").length;
    const skipNote = (activeTab === "single" ? singleSkipReadback.checked : batchSkipReadback.checked)
      ? "（已勾选跳过保存后回读核验）" : "";
    const confirmed = window.confirm(
      `确认向 UMP 海外支持下载中心提交：新增 ${createCount} 条、替换 ${replaceCount} 条${skipNote}？`
    );
    if (!confirmed) return;

    singlePanel.inert = batchPanel.inert = true;
    singleSubmitBtn.disabled = batchSubmitBtn.disabled = true;
    singlePreviewBtn.disabled = batchPreviewBtn.disabled = true;
    setStatus("正在登录 UMP 并上传提交，请勿关闭页面…");
    try {
      const data = await postJsonOrForm("/api/ump-upload/submit", req.form);
      renderResult(data, true);
      setStatus(
        `上传完成：成功 ${data.result.completedCount}，跳过 ${data.result.skippedCount || 0}，失败 ${data.result.failedCount}。`,
        data.result.failedCount ? "warn" : "ok"
      );
      invalidatePreview();
    } catch (error) {
      outputEl.value = [`上传失败：${error.message || error}`, ...(error.logs || [])].join("\n");
      setStatus(`上传失败：${error.message || error}`, "warn");
      invalidatePreview();
    } finally {
      singlePanel.inert = batchPanel.inert = false;
      singlePreviewBtn.disabled = batchPreviewBtn.disabled = false;
    }
  }

  async function loadStatus() {
    try {
      const res = await fetch("/api/ump-upload/status");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "状态读取失败");
      const info = data.result || {};
      if (info.configured) {
        credentialBadge.textContent = `本机 .env 凭据已就绪（${info.accountHint || "ECADMIN"}）`;
        credentialBadge.classList.remove("is-warn");
      } else {
        credentialBadge.textContent = "未检测到 .env 中的 ECADMIN 账号密码";
        credentialBadge.classList.add("is-warn");
      }
      if (Array.isArray(info.downloadTypes) && info.downloadTypes.length) {
        downloadTypes = info.downloadTypes.map((d) => d.title).filter(Boolean);
      }
      const lv2 = info.level2ByType?.["Product Datasheet"];
      if (Array.isArray(lv2) && lv2.length) {
        level2Options = lv2.map((d) => d.title).filter(Boolean);
      }
      populateTypeSelects();
    } catch (error) {
      credentialBadge.textContent = "凭据状态检测失败";
      credentialBadge.classList.add("is-warn");
      setStatus(`初始化 UMP 状态失败：${error.message || error}`, "warn");
    }
  }

  refreshCatalogBtn?.addEventListener("click", async () => {
    refreshCatalogBtn.disabled = true;
    setStatus("正在登录 UMP 读取最新文件类型与二级分类…");
    try {
      const res = await fetch("/api/ump-upload/catalog?refresh=1");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "目录刷新失败");
      if (Array.isArray(data.result?.downloadTypes) && data.result.downloadTypes.length) {
        downloadTypes = data.result.downloadTypes.map((d) => d.title).filter(Boolean);
      }
      const lv2 = data.result?.level2ByType?.["Product Datasheet"];
      if (Array.isArray(lv2) && lv2.length) {
        level2Options = lv2.map((d) => d.title).filter(Boolean);
      }
      populateTypeSelects();
      renderBatchTable();
      setStatus(`已同步最新 UMP 目录（文件类型 ${downloadTypes.length} 个、二级分类 ${level2Options.length} 个、关联产品 ${data.result?.productCount || 0} 个）。`, "ok");
    } catch (error) {
      setStatus(`刷新 UMP 目录失败：${error.message || error}`, "warn");
    } finally {
      refreshCatalogBtn.disabled = false;
    }
  });

  searchBtn?.addEventListener("click", async () => {
    searchBtn.disabled = true;
    searchStatus.hidden = false;
    searchStatus.textContent = "正在查询 UMP 下载中心记录…";
    searchStatus.className = "status";
    try {
      const data = await postJsonOrForm("/api/ump-upload/search", { query: searchInput.value.trim() }, true);
      const records = data.result?.records || [];
      searchStatus.textContent = `查询完成，返回 ${records.length} 条记录。点击右侧按钮可一键回填到表单。`;
      searchStatus.className = "status ok";
      searchResults.hidden = false;
      if (!records.length) {
        searchResults.innerHTML = '<div class="ump-search-row"><span>未找到匹配记录。</span></div>';
        return;
      }
      searchResults.innerHTML = records.map((rec) =>
        `<div class="ump-search-row">`
        + `<div><strong>${escapeHtml(rec.title)}</strong> <span class="ump-search-meta">${escapeHtml(rec.typeTitle || "未知类型")} · ID: <code>${escapeHtml(rec.downloadId)}</code> · ${escapeHtml(rec.updatedAt || "")}</span></div>`
        + `<div style="display:flex;gap:6px;">`
        + `<button type="button" class="monitor-secondary-btn ump-row-mini-btn ump-pick-single" data-id="${escapeHtml(rec.downloadId)}" data-title="${escapeHtml(rec.title)}" data-type="${escapeHtml(rec.typeTitle || "")}">填入单条</button>`
        + `<button type="button" class="monitor-secondary-btn ump-row-mini-btn ump-pick-batch" data-id="${escapeHtml(rec.downloadId)}" data-title="${escapeHtml(rec.title)}" data-type="${escapeHtml(rec.typeTitle || "")}">加入批量</button>`
        + `</div></div>`
      ).join("");
    } catch (error) {
      searchStatus.textContent = `查询失败：${error.message || error}`;
      searchStatus.className = "status warn";
      searchResults.hidden = true;
    } finally {
      searchBtn.disabled = false;
    }
  });

  searchResults?.addEventListener("click", (event) => {
    const singleBtn = event.target.closest(".ump-pick-single");
    if (singleBtn) {
      switchTab("single");
      singleAction.value = "replace";
      singleTitle.value = singleBtn.dataset.title || "";
      singleDownloadId.value = singleBtn.dataset.id || "";
      if (singleBtn.dataset.type && downloadTypes.includes(singleBtn.dataset.type)) {
        singleType.value = singleBtn.dataset.type;
      }
      updateSingleFieldVisibility();
      setStatus(`已回填「${singleTitle.value}」（ID ${singleDownloadId.value}），请选择新文件后预览。`, "ok");
      return;
    }
    const batchBtn = event.target.closest(".ump-pick-batch");
    if (batchBtn) {
      switchTab("batch");
      addBatchRow({
        mode: "replace",
        productName: batchBtn.dataset.title || "",
        downloadId: batchBtn.dataset.id || "",
        downloadTypeTitle: batchBtn.dataset.type || batchType.value
      });
      renderBatchTable();
      invalidatePreview();
      setStatus(`已将「${batchBtn.dataset.title}」加入批量列表。`, "ok");
    }
  });

  batchDatasheetsInput?.addEventListener("change", () => {
    const files = [...(batchDatasheetsInput.files || [])];
    if (!files.length) return;
    let added = 0;
    let matched = 0;
    files.forEach((file) => {
      const inferred = inferTitleFromFileName(file.name);
      const key = normalizeKey(inferred);
      const existing = batchRows.find((row) => !row.datasheetFile && key && normalizeKey(row.productName) === key);
      if (existing) {
        existing.datasheetFile = file;
        matched += 1;
      } else {
        addBatchRow({ productName: inferred || file.name.replace(/\.[^.]+$/, ""), datasheetFile: file });
        added += 1;
      }
    });
    batchDatasheetsInput.value = "";
    renderBatchTable();
    invalidatePreview();
    setStatus(`已加入 ${added} 条资料记录${matched ? `、配对 ${matched} 条已有行` : ""}，请核对标题与图标后预览。`, "ok");
  });

  batchCoversInput?.addEventListener("change", () => {
    const files = [...(batchCoversInput.files || [])];
    if (!files.length) return;
    let paired = 0;
    let created = 0;
    files.forEach((file) => {
      const inferred = inferTitleFromFileName(file.name);
      const key = normalizeKey(inferred);
      const existing = batchRows.find((row) => key && normalizeKey(row.productName) === key);
      if (existing) {
        existing.coverFile = file;
        paired += 1;
      } else {
        addBatchRow({ productName: inferred || file.name.replace(/\.[^.]+$/, ""), coverFile: file });
        created += 1;
      }
    });
    batchCoversInput.value = "";
    renderBatchTable();
    invalidatePreview();
    setStatus(`图标配对完成：自动匹配 ${paired} 行${created ? `，新增 ${created} 个待补资料行` : ""}。`, "ok");
  });

  batchAddRowBtn?.addEventListener("click", () => {
    addBatchRow();
    renderBatchTable();
    invalidatePreview();
  });

  batchClearBtn?.addEventListener("click", () => {
    batchRows = [];
    renderBatchTable();
    invalidatePreview();
    setStatus("已清空批量上传列表。");
  });

  batchTableBody?.addEventListener("input", (event) => {
    const tr = event.target.closest("tr[data-row-key]");
    if (!tr) return;
    const row = batchRows.find((r) => r.itemKey === tr.dataset.rowKey);
    if (!row) return;
    if (event.target.classList.contains("ump-row-title")) row.productName = event.target.value;
    if (event.target.classList.contains("ump-row-id")) row.downloadId = event.target.value;
    invalidatePreview();
  });

  batchTableBody?.addEventListener("change", (event) => {
    const tr = event.target.closest("tr[data-row-key]");
    if (!tr) return;
    const row = batchRows.find((r) => r.itemKey === tr.dataset.rowKey);
    if (!row) return;
    if (event.target.classList.contains("ump-row-mode")) row.mode = event.target.value;
    else if (event.target.classList.contains("ump-row-type")) row.downloadTypeTitle = event.target.value;
    else if (event.target.classList.contains("ump-row-level2")) row.level2Title = event.target.value;
    else if (event.target.classList.contains("ump-row-ds-file")) {
      row.datasheetFile = event.target.files?.[0] || null;
      if (row.datasheetFile && !row.productName.trim()) {
        row.productName = inferTitleFromFileName(row.datasheetFile.name);
      }
      renderBatchTable();
    } else if (event.target.classList.contains("ump-row-cover-file")) {
      row.coverFile = event.target.files?.[0] || null;
      renderBatchTable();
    }
    invalidatePreview();
  });

  batchTableBody?.addEventListener("click", (event) => {
    const removeBtn = event.target.closest(".ump-row-remove");
    if (!removeBtn) return;
    const tr = removeBtn.closest("tr[data-row-key]");
    if (!tr) return;
    batchRows = batchRows.filter((r) => r.itemKey !== tr.dataset.rowKey);
    renderBatchTable();
    invalidatePreview();
  });

  modeSingleBtn?.addEventListener("click", () => switchTab("single"));
  modeBatchBtn?.addEventListener("click", () => switchTab("batch"));
  singleAction?.addEventListener("change", updateSingleFieldVisibility);
  [
    singleTitle, singleDownloadId, singleType, singleLevel2, singlePathname, singleProductQuery,
    singleDatasheetFile, singleCoverFile, singleAutoLinkProduct, singleSkipReadback,
    batchMode, batchType, batchLevel2, batchAutoLinkProduct, batchSkipReadback
  ].filter(Boolean).forEach((el) => {
    el.addEventListener("input", invalidatePreview);
    el.addEventListener("change", invalidatePreview);
  });
  batchDefaultCoverInput?.addEventListener("change", () => {
    renderBatchTable();
    invalidatePreview();
  });

  singlePreviewBtn?.addEventListener("click", runPreview);
  batchPreviewBtn?.addEventListener("click", runPreview);
  singlePanel?.addEventListener("submit", runSubmit);
  batchPanel?.addEventListener("submit", runSubmit);

  populateTypeSelects();
  updateSingleFieldVisibility();
  loadStatus();

  function applyWorkbenchPrefill() {
    const prefill = window.__ezvizWorkbenchPrefill;
    if (!prefill || prefill.tool !== "ump" || prefill.appliedUmp) return;
    prefill.appliedUmp = true;
    switchTab("single");
    if (prefill.mode && ["auto", "replace", "create"].includes(prefill.mode)) {
      singleAction.value = prefill.mode;
    } else {
      singleAction.value = "replace";
    }
    if (prefill.product) singleTitle.value = prefill.product;
    if (prefill.downloadId) singleDownloadId.value = prefill.downloadId;
    updateSingleFieldVisibility();
    setStatus(
      `已从监测告警自动预填 UMP 信息${prefill.product ? `（${prefill.product}）` : ""}，请选择新文件后先预览再上传。`,
      "ok"
    );
  }
  applyWorkbenchPrefill();
  window.addEventListener("ezviz-workbench-prefill", applyWorkbenchPrefill);
})();
