import { action, block, empty, escape as esc, external, icon, pill, time, warning } from "/monitor/ui.js";

const num = (value) => (value == null ? "—" : Number(value).toLocaleString("zh-CN"));

export function renderTdkGenerator(state) {
  const { tdk, tdkConfigDraft, tdkUrls = "", tdkExtra = "", reviewDrafts, busy } = state;
  if (!tdk) return empty("正在读取 TDK 配置…");
  const cfg = { ...tdk.config, ...tdkConfigDraft };
  const channelStatus = tdk.agyAvailable ? "已检测到 agy CLI" : "未检测到 agy CLI";
  const job = tdk.latestJob;
  const running = Boolean(tdk.running || busy.has("tdk-run"));
  const models = [...(tdk.models || [])];
  if (cfg.model && !models.some(({ id }) => id === cfg.model)) models.unshift({ id: cfg.model });
  const languages = tdk.languages || [{ code: "auto", label: "自动识别" }];
  const download = tdk.lastReportPath
    ? `<a class="btn" href="/api/tdk-generator/report">${icon("Download", 16)}下载审核 Excel</a>`
    : "";
  const items = job?.items || [];
  const summary = job?.summary || {};
  const pct = job?.total ? Math.round(((job.completed || 0) / job.total) * 100) : 0;

  const hero = `<section class="card hero tdk-hero">
    <div class="hero-head"><h2>TDK 智能生成</h2><span>${icon("Sparkles", 14)}${running ? `生成中 ${job?.completed || 0}/${job?.total || 0}` : channelStatus}</span></div>
    <p>${job ? (running ? `正在处理：${esc(job.currentUrl || "准备中…")}` : `上次生成 ${time(job.finishedAt || job.startedAt, true)} · ${esc(job.config?.model || "")}`) : "粘贴产品 URL，自动抓取摘要并通过本机 agy CLI 生成审核 Excel"}</p>
    <div class="metrics">
      <div><strong>${num(summary.total)}</strong><span>本批 URL</span></div>
      <div><strong class="${summary.succeeded ? "green" : ""}">${num(summary.succeeded)}</strong><span>已生成</span></div>
      <div><strong class="${summary.failed ? "red" : summary.warnCount ? "amber" : "green"}">${num(summary.failed || summary.warnCount || 0)}</strong><span>${summary.failed ? "失败" : "待复核提示"}</span></div>
    </div>
    ${running ? `<progress class="tdk-progress" max="100" value="${pct}">${pct}%</progress>` : ""}
    <div class="actions">
      ${action("tdk-run", running ? `生成中（${job?.completed || 0}/${job?.total || 0}）` : "开始生成 TDK", running ? "RefreshCw" : "Sparkles", "btn primary", running || !tdk.agyAvailable || busy.has("tdk-save-config"))}
      ${action("tdk-save-config", "保存默认配置", "Check", "btn", running || busy.has("tdk-save-config"))}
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

  const inputCard = block("输入产品 URL", `
    <p class="muted">审核 Excel 的「TDK配置」工作表只收录审核通过且字段齐全的项目，可在商城 TDK 配置中按站点预检和提交。</p>
    ${tdk.agyAvailable ? "" : warning(tdk.agyHint || "未检测到本机 agy CLI")}
    <label class="tdk-field-full">产品页 URL（每行一个，单次最多 ${esc(tdk.maxUrlsPerJob || 20)} 个，自动去重）
      <textarea id="tdk-urls" rows="5" placeholder="https://www.ezviz.com/us/product/cp8/...\nhttps://www.ezviz.com/de/product/hb8-lite/...">${esc(tdkUrls)}</textarea>
    </label>
    <label class="tdk-field-full">优先突出页面中已有的卖点（可选）
      <textarea id="tdk-extra" rows="2" placeholder="例如：优先突出详情页已有的夜视能力">${esc(tdkExtra)}</textarea>
    </label>
    <p class="explain" style="margin-bottom:0;">导出的审核 Excel 包含 <strong>TDK审核</strong>、<strong>TDK配置</strong>和<strong>生成摘要</strong>。「TDK配置」沿用 <code>Url Path / Title / Keyword / Discription</code> 四列。</p>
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
      items.length ? `<div class="tdk-review-list">${reviewRows}</div>` : empty("输入产品 URL 并点击「开始生成 TDK」，结果将显示在这里供审核与导出 Excel"),
      download,
    )}`;
}
