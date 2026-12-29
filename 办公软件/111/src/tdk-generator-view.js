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
    reviewDrafts,
    busy
  } = state;
  if (!tdk) return empty("正在读取 TDK 配置…");
  const cfg = { ...tdk.config, ...tdkConfigDraft };
  const channelStatus = tdk.agyAvailable ? "已检测到 agy CLI" : "未检测到 agy CLI";
  const job = tdk.latestJob;
  const running = Boolean(tdk.running || busy.has("tdk-run"));
  const resolving = busy.has("tdk-resolve-products") || busy.has("tdk-upload-products");
  const models = [...(tdk.models || [])];
  if (cfg.model && !models.some(({ id }) => id === cfg.model)) models.unshift({ id: cfg.model });
  const languages = tdk.languages || [{ code: "auto", label: "自动识别" }];
  const sites = tdk.sites || [];
  const activeSite = tdkSiteCode || (sites.some((s) => s.siteCode === "hq") ? "hq" : sites[0]?.siteCode || "");
  const download = tdk.lastReportPath
    ? `<a class="btn" href="/api/tdk-generator/report">${icon("Download", 16)}下载审核 Excel</a>`
    : "";
  const items = job?.items || [];
  const summary = job?.summary || {};
  const pct = job?.total ? Math.round(((job.completed || 0) / job.total) * 100) : 0;

  const hero = `<section class="card hero tdk-hero">
    <div class="hero-head"><h2>TDK 智能生成</h2><span>${icon("Sparkles", 14)}${running ? `生成中 ${job?.completed || 0}/${job?.total || 0}` : channelStatus}</span></div>
    <p>${job ? (running ? `正在处理：${esc(job.currentUrl || "准备中…")}` : `上次生成 ${time(job.finishedAt || job.startedAt, true)} · ${esc(job.config?.model || "")}`) : "选择站点并输入多个产品名或上传产品 Excel，自动获取产品 URL 并生成审核 Excel（完成后无需回读验证）"}</p>
    <div class="metrics">
      <div><strong>${num(summary.total)}</strong><span>本批 URL</span></div>
      <div><strong class="${summary.succeeded ? "green" : ""}">${num(summary.succeeded)}</strong><span>已生成</span></div>
      <div><strong class="${summary.failed ? "red" : summary.warnCount ? "amber" : "green"}">${num(summary.failed || summary.warnCount || 0)}</strong><span>${summary.failed ? "失败" : "待复核提示"}</span></div>
    </div>
    ${running ? `<progress class="tdk-progress" max="100" value="${pct}">${pct}%</progress>` : ""}
    <div class="actions">
      ${action("tdk-run", running ? `生成中（${job?.completed || 0}/${job?.total || 0}）` : "开始生成 TDK", running ? "RefreshCw" : "Sparkles", "btn primary", running || resolving || !tdk.agyAvailable || busy.has("tdk-save-config"))}
      ${action("tdk-save-config", "保存默认配置", "Check", "btn", running || resolving || busy.has("tdk-save-config"))}
      ${download}
    </div>
  </section>`;

  const configCard = block("生成参数配置", `<div id="tdk-config">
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
    </label></div>
  `);

  const resolutionHtml = tdkResolution ? `<div class="tdk-resolution-box">
    <div class="tdk-resolution-head">
      <strong>站点匹配结果 · ${esc(tdkResolution.site?.name || "")} (${esc(tdkResolution.site?.siteCode || "")})</strong>
      <div class="actions">
        ${pill(`成功 ${tdkResolution.matchedCount}/${tdkResolution.total}`, tdkResolution.matchedCount ? "green" : "amber")}
        ${tdkResolution.unmatchedCount ? pill(`待处理 ${tdkResolution.unmatchedCount}`, "amber") : ""}
        ${pill("无需回读验证")}
      </div>
    </div>
    <ul class="tdk-resolution-list">
      ${(tdkResolution.items || []).map((entry) => {
        if (entry.status === "matched") {
          return `<li class="is-matched">
            <span class="tdk-res-name">${esc(entry.productName)}</span>
            ${pill("已匹配", "green")}
            ${external(entry.url, entry.urlPath || entry.url)}
          </li>`;
        }
        const candBtns = (entry.candidates || []).slice(0, 3).map((cand) =>
          `<button type="button" class="btn compact tdk-cand-btn" data-action="tdk-pick-candidate" data-url="${esc(cand.url)}">选用：${esc(cand.name)}</button>`
        ).join("");
        return `<li class="is-missing">
          <span class="tdk-res-name">${esc(entry.productName)}</span>
          ${pill(entry.status === "error" ? "查询失败" : "未精确匹配", "amber")}
          <span class="muted">${esc(entry.error || "")}</span>
          ${candBtns ? `<div class="tdk-cand-row">${candBtns}</div>` : ""}
        </li>`;
      }).join("")}
    </ul>
  </div>` : "";

  const inputCard = block("获取产品与输入 URL", `
    <p class="muted">输入多个产品名称或上传产品 Excel，选择目标站点后自动获取产品 URL；完成后直接产出 TDK 与审核 Excel，<strong>不需要回读验证</strong>。</p>
    ${tdk.agyAvailable ? "" : warning(tdk.agyHint || "未检测到本机 agy CLI")}
    <div class="tdk-lookup-panel">
      <div class="tdk-lookup-grid">
        <label>目标站点（用于自动获取产品 URL）
          <select id="tdk-site" ${resolving || running ? "disabled" : ""}>
            ${sites.length
              ? sites.map((s) => `<option value="${esc(s.siteCode)}" ${activeSite === s.siteCode ? "selected" : ""}>${esc(s.name)} (${esc(s.siteCode)})</option>`).join("")
              : `<option value="">未读取到站点配置</option>`}
          </select>
        </label>
        <div class="tdk-excel-upload">
          <label for="tdk-product-excel">Excel 批量上传产品（首列填产品名，支持 .xlsx / .xls / .csv）</label>
          <div class="tdk-excel-row">
            <input id="tdk-product-excel" type="file" accept=".xlsx,.xls,.csv" ${resolving || running ? "disabled" : ""}>
            <a class="btn compact" href="/api/tdk-generator/products-template" download>${icon("Download", 14)}产品模板</a>
          </div>
          ${tdkUploadSummary ? `<div class="tdk-upload-summary">${esc(tdkUploadSummary)}</div>` : ""}
        </div>
      </div>
      <label class="tdk-field-full">产品名称（支持多个产品，每行一个，或用逗号 / 分号分隔）
        <textarea id="tdk-product-names" rows="3" placeholder="例如：\nCP8\nHB8 Lite\nH9c Dual" ${resolving || running ? "disabled" : ""}>${esc(tdkProductNames)}</textarea>
      </label>
      <div class="actions tdk-lookup-actions">
        ${action("tdk-resolve-products", resolving ? "正在获取产品 URL…" : "自动获取产品 URL", resolving ? "RefreshCw" : "SearchCheck", "btn warm-action", resolving || running || !activeSite)}
        ${action("tdk-clear-inputs", "清空产品与 URL", "X", "btn compact", resolving || running)}
        <span class="muted tdk-inline-note">也可直接点上方「开始生成 TDK」，系统会自动先获取 URL 再生成</span>
      </div>
      ${resolutionHtml}
    </div>
    <label class="tdk-field-full">产品页 URL（自动填入或手动粘贴，每行一个，单次最多 ${esc(tdk.maxUrlsPerJob || 100)} 个，自动去重）
      <textarea id="tdk-urls" rows="4" placeholder="选择站点并输入产品名后点击「自动获取产品 URL」，也可直接粘贴 https://www.ezviz.com/...">${esc(tdkUrls)}</textarea>
    </label>
    <label class="tdk-field-full">优先突出页面中已有的卖点（可选）
      <textarea id="tdk-extra" rows="2" placeholder="例如：优先突出详情页已有的夜视能力">${esc(tdkExtra)}</textarea>
    </label>
    <p class="explain" style="margin-bottom:0;">导出的审核 Excel 包含 <strong>TDK审核</strong>、<strong>TDK配置</strong>和<strong>生成摘要</strong>。「TDK配置」沿用 <code>Url Path / Title / Keyword / Discription</code> 四列，完成后不执行回读验证。</p>
  `);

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

  return `<div class="overview-top">${hero}${configCard}</div>
    ${warning(job?.error)}
    ${rejectedBlock}
    ${inputCard}
    ${block(
      "生成结果与人工审核",
      items.length ? `<div class="tdk-review-list">${reviewRows}</div>` : empty("选择站点并输入产品名（或上传 Excel / 粘贴 URL），点击「开始生成 TDK」，结果将显示在这里"),
      download,
    )}`;
}
