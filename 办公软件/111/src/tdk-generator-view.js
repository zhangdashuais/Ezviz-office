import { action, block, empty, escape as esc, external, icon, pill, time, warning } from "/monitor/ui.js";

const num = (value) => (value == null ? "—" : Number(value).toLocaleString("zh-CN"));

export function renderTdkGenerator(state) {
  const {
    tdk,
    tdkConfigDraft,
    tdkSiteCode = "",
    tdkProductNames = "",
    tdkUrls = "",
    tdkExtra = "",
    tdkResolution = null,
    tdkUploadSummary = "",
    tdkImportUrls,
    tdkCandidateUrls,
    reviewDrafts,
    busy
  } = state;
  if (!tdk) return empty("正在读取 TDK 配置…");
  const cfg = { ...tdk.config, ...tdkConfigDraft };
  const channelStatus = tdk.agyAvailable ? "已检测到 agy CLI" : "未检测到 agy CLI";
  const job = tdk.latestJob;
  const running = Boolean(tdk.running || busy.has("tdk-run"));
  const resolving = busy.has("tdk-resolve-products");
  const uploading = busy.has("tdk-upload-products");
  const locked = running || busy.size > 0;
  const models = [...(tdk.models || [])];
  if (cfg.model && !models.some(({ id }) => id === cfg.model)) models.unshift({ id: cfg.model });
  const languages = tdk.languages || [{ code: "auto", label: "自动识别" }];
  const sites = tdk.sites || [];
  const download = tdk.lastReportPath
    ? `<a class="btn" href="/api/tdk-generator/report">${icon("Download", 16)}下载审核 Excel</a>`
    : "";
  const items = job?.items || [];
  const summary = job?.summary || {};
  const pct = job?.total ? Math.round(((job.completed || 0) / job.total) * 100) : 0;

  const jobCard = job ? `<section class="card tdk-job">
    <div class="hero-head"><h2>生成进度</h2>
      <span>${running ? `已处理 ${job.completed || 0}/${job.total || 0}` : `上次生成 ${time(job.finishedAt || job.startedAt, true)}`}</span>
    </div>
    ${tdk.running ? `<p class="muted">正在处理 ${esc(job.currentUrl || "任务准备中")}</p>
      <progress class="tdk-progress" aria-label="TDK 生成进度" max="100" value="${pct}">${pct}%</progress>` : ""}
    <div class="metrics">
      <div><strong>${num(summary.total)}</strong><span>本批链接</span></div>
      <div><strong class="green">${num(summary.succeeded)}</strong><span>已生成</span></div>
      <div><strong class="${summary.failed ? "red" : ""}">${num(summary.failed)}</strong><span>失败</span></div>
    </div>
  </section>` : "";

  const configCard = `<details id="tdk-config-options" class="card tdk-options">
    <summary>生成参数</summary>
    <fieldset id="tdk-config" class="tdk-options-body" aria-label="生成参数" ${locked ? "disabled" : ""}>
    <div class="tdk-config-grid">
      <label>Gemini 模型
        <select id="tdk-model">${models.map((m) => `<option value="${esc(m.id)}" ${cfg.model === m.id ? "selected" : ""}>${esc(m.label || m.id)}</option>`).join("")}</select>
      </label>
      <label>目标语言
        <select id="tdk-lang">${languages.map((l) => `<option value="${esc(l.code)}" ${cfg.language === l.code ? "selected" : ""}>${esc(l.code === "auto" ? "自动识别语言" : l.label)}</option>`).join("")}</select>
      </label>
      <label>品牌词
        <input id="tdk-brand" type="text" maxlength="40" placeholder="EZVIZ" value="${esc(cfg.brandTerm ?? "EZVIZ")}">
      </label>
      <label>Title 上限（字符）
        <input id="tdk-title-max" type="number" min="20" max="120" value="${esc(cfg.titleMaxLen ?? 60)}">
      </label>
      <label>Description 上限（字符）
        <input id="tdk-desc-max" type="number" min="60" max="320" value="${esc(cfg.descriptionMaxLen ?? 155)}">
      </label>
      <label>关键词数量目标
        <input id="tdk-kw-count" type="number" min="3" max="20" value="${esc(cfg.keywordCount ?? 8)}">
      </label>
    </div>
    <label class="tdk-field-full">补充 Prompt 规则（可选）
      <input id="tdk-instruction" type="text" maxlength="1000" placeholder="例如：语气偏专业安防，突出 AI 人形侦测与夜视能力，不要写促销价格" value="${esc(cfg.customInstruction || "")}">
    </label>
    <label class="tdk-field-full">本批优先突出卖点（可选）
      <textarea id="tdk-extra" rows="2" placeholder="例如，优先突出详情页已有的夜视能力">${esc(tdkExtra)}</textarea>
    </label>
    <div class="actions tdk-lookup-actions">
      ${action("tdk-save-config", "保存默认参数", "Check", "btn", locked)}
    </div>
    </fieldset>
  </details>`;

  const entries = tdkResolution?.items || [];
  const matched = entries.filter((entry) => entry.status === "matched");
  const resolutionHtml = tdkResolution ? `<div class="tdk-resolution-box">
    <div class="tdk-resolution-head">
      <strong>站点匹配 · ${esc(tdkResolution.site.name)}</strong>
      <div class="actions">
        ${pill(`已匹配 ${matched.length + tdkCandidateUrls.size}/${tdkResolution.total}`, "green")}
        ${tdkResolution.unmatchedCount > tdkCandidateUrls.size
          ? pill(`待处理 ${tdkResolution.unmatchedCount - tdkCandidateUrls.size}`, "amber") : ""}
      </div>
    </div>
    ${tdkResolution.unmatchedCount ? `<ul class="tdk-resolution-list">
      ${entries.map((entry, index) => {
        if (entry.status === "matched") return "";
        const selected = tdkCandidateUrls.get(index);
        const candidates = (entry.candidates || []).slice(0, 3).map((candidate, candidateIndex) =>
          `<button id="tdk-candidate-${index}-${candidateIndex}" type="button" class="btn compact tdk-cand-btn"
            data-action="tdk-pick-candidate" data-index="${index}" data-candidate="${candidateIndex}"
            aria-pressed="${selected === candidate.url}" ${locked ? "disabled" : ""}>
            ${selected === candidate.url ? "已选" : "选用"} · ${esc(candidate.name)}
          </button>`
        ).join("");
        return `<li class="${selected ? "is-matched" : "is-missing"}">
          <span class="tdk-res-name">${esc(entry.productName)}</span>
          ${selected ? external(selected, "已选链接") : `<span class="muted">${esc(entry.error || "未匹配")}</span>`}
          ${candidates ? `<div class="tdk-cand-row">${candidates}</div>` : ""}
        </li>`;
      }).join("")}
    </ul>` : ""}
    ${matched.length ? `<details id="tdk-matched-links" class="tdk-matched-links">
      <summary>查看已匹配链接（${matched.length}）</summary>
      <ul class="tdk-resolution-list">${matched.map((entry) => `<li class="is-matched">
        <span class="tdk-res-name">${esc(entry.productName)}</span>
        ${external(entry.url, entry.urlPath || entry.url)}
      </li>`).join("")}</ul>
    </details>` : ""}
  </div>` : "";

  const inputCard = `<section class="card tdk-intake">
    <div class="block-head"><h2>产品清单</h2><span class="tdk-channel">${esc(channelStatus)}</span></div>
    ${tdk.agyAvailable ? "" : warning(tdk.agyHint || "未检测到本机 agy CLI")}
    <div class="tdk-lookup-grid">
      <label class="tdk-site-field">目标站点
        <select id="tdk-site" ${locked ? "disabled" : ""}>
          <option value="">${sites.length ? "选择站点" : "未读取到站点配置"}</option>
          ${sites.map((site) => `<option value="${esc(site.siteCode)}" ${tdkSiteCode === site.siteCode ? "selected" : ""}>${esc(site.name)} (${esc(site.siteCode)})</option>`).join("")}
        </select>
      </label>
      <div class="tdk-excel-upload">
        <label for="tdk-product-excel">从 Excel 导入产品</label>
        <div class="tdk-excel-row">
          <input id="tdk-product-excel" type="file" accept=".xlsx,.xls,.csv" aria-describedby="tdk-import-help" ${locked ? "disabled" : ""}>
          <a class="btn compact" href="/api/tdk-generator/products-template" download>${icon("Download", 14)}下载模板</a>
          <button type="button" class="btn compact" data-organize="tdk-products" ${locked ? "disabled" : ""}>用 Gemini 整理原始资料</button>
        </div>
        <p id="tdk-import-help" class="tdk-field-hint">${uploading ? "正在导入产品清单…" : "首列填产品名，支持 .xlsx、.xls 或 .csv。"}</p>
      </div>
    </div>
    <label class="tdk-field-full">产品名称
      <textarea id="tdk-product-names" rows="4" aria-describedby="tdk-name-help" placeholder="CP8&#10;HB8 Lite&#10;H9c Dual" ${locked ? "disabled" : ""}>${esc(tdkProductNames)}</textarea>
    </label>
    <p id="tdk-name-help" class="tdk-field-hint">每行写一个产品名，也可用逗号或分号分隔。每批最多 ${esc(tdk.maxUrlsPerJob || 100)} 个链接。</p>
    ${tdkUploadSummary ? `<p class="tdk-upload-summary">已导入 ${esc(tdkUploadSummary)}${tdkImportUrls.length ? ` · 含 ${tdkImportUrls.length} 个产品链接` : ""}</p>` : ""}
    ${resolutionHtml}
    <details id="tdk-manual-links" class="tdk-manual-links">
      <summary>手动添加产品链接</summary>
      <label class="tdk-field-full">产品页 URL（每行一个）
        <textarea id="tdk-urls" rows="3" placeholder="https://www.ezviz.com/…" ${locked ? "disabled" : ""}>${esc(tdkUrls)}</textarea>
      </label>
    </details>
    <div class="tdk-intake-footer">
      <div class="actions">
        ${action("tdk-run", running ? "正在生成 TDK…" : "开始生成 TDK", running ? "RefreshCw" : "Sparkles", "btn primary", locked || !tdk.agyAvailable, 'id="tdk-run-action"')}
        ${action("tdk-resolve-products", resolving ? "正在匹配链接…" : "先匹配链接", resolving ? "RefreshCw" : "SearchCheck", "btn", locked, 'id="tdk-match-action"')}
        ${action("tdk-clear-inputs", "清空", "X", "btn tdk-clear", locked)}
      </div>
      <p class="tdk-field-hint">开始后会自动匹配产品页，生成结果可下载为 Excel。</p>
    </div>
  </section>`;

  const reviewRows = items.map((item, idx) => {
    const draft = { ...item, ...reviewDrafts.get(idx) };
    const statusPill = item.status === "running"
      ? pill("生成中", "blue")
      : item.status === "pending" && !item.error && !item.title
        ? pill("等待中")
        : item.error
          ? pill("失败", "red")
          : item.reviewStatus === "approved"
            ? pill("已通过", "green")
            : item.reviewStatus === "rejected"
              ? pill("需重做", "red")
              : item.warnings?.length
                ? pill("待复核", "amber")
                : pill("待审核", "green");
    const warningsHtml = (item.warnings || []).length
      ? `<div class="tdk-hints">${item.warnings.map((w) => `<span>${esc(w)}</span>`).join("")}</div>`
      : "";
    const errorHtml = item.error ? warning(item.error) : "";
    const currentHtml = (item.currentTitle || item.currentDescription)
      ? `<div class="tdk-orig"><b>原 Title：</b>${esc(item.currentTitle || "—")}<br><b>原 Desc：</b>${esc((item.currentDescription || "—").slice(0, 140))}</div>`
      : "";
    const saving = busy.has(`tdk-item-${idx}`);
    return `<article class="tdk-review-row" data-tdk-index="${idx}">
      <div class="tdk-review-head">
        <div>
          <strong>${external(item.url, item.urlPath || item.url)}</strong>
          ${pill(item.effectiveLang || "auto")}
          ${statusPill}
          ${item.durationSeconds != null ? `<small>${esc(item.durationSeconds)}s</small>` : ""}
        </div>
        <div class="actions">
          <select class="tdk-review-status" id="tdk-status-${idx}" aria-label="审核状态">
            <option value="pending" ${draft.reviewStatus !== "approved" && draft.reviewStatus !== "rejected" ? "selected" : ""}>待审核</option>
            <option value="approved" ${draft.reviewStatus === "approved" ? "selected" : ""}>已通过</option>
            <option value="rejected" ${draft.reviewStatus === "rejected" ? "selected" : ""}>需重做</option>
          </select>
          ${action("tdk-save-item", saving ? "保存中" : "保存并更新 Excel", "Check", "btn compact", saving || running, `data-index="${idx}"`)}
        </div>
      </div>
      ${errorHtml}
      ${currentHtml}
      <div class="tdk-edit-grid">
        <label>Title <small>(${esc((draft.title || "").length)} / ${esc(job?.config?.titleMaxLen ?? cfg.titleMaxLen ?? 60)})</small>
          <input id="tdk-title-${idx}" type="text" value="${esc(draft.title || "")}" ${running ? "disabled" : ""}>
        </label>
        <label>Keyword
          <input id="tdk-kw-${idx}" type="text" value="${esc(draft.keywords || "")}" ${running ? "disabled" : ""}>
        </label>
        <label class="tdk-edit-desc">Discription <small>(${esc((draft.description || "").length)} / ${esc(job?.config?.descriptionMaxLen ?? cfg.descriptionMaxLen ?? 155)})</small>
          <textarea id="tdk-desc-${idx}" rows="2" ${running ? "disabled" : ""}>${esc(draft.description || "")}</textarea>
        </label>
      </div>
      ${item.research ? `<div class="tdk-orig"><b>SEO 研究参考：</b>${esc(item.research)}</div>` : ""}
      ${warningsHtml}
    </article>`;
  }).join("");

  const rejectedBlock = (job?.rejectedUrls || []).length
    ? warning(`已跳过 ${job.rejectedUrls.length} 个无效/受限输入：${job.rejectedUrls.map((r) => `${r.input}（${r.error}）`).join("；")}`)
    : "";

  return `${inputCard}
    ${configCard}
    ${jobCard}
    ${warning(job?.error)}
    ${rejectedBlock}
    ${block(
      "生成结果与人工审核",
      items.length ? `<div class="tdk-review-list">${reviewRows}</div>` : empty("生成后可在这里查看结果和下载 Excel。"),
      download,
    )}`;
}
