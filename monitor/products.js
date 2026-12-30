import { action, empty, escape as esc, external, icon, pill, table, time, warning } from "./ui.js";
import { api } from "./data.js";
import { buildTdkFixAction } from "./workbench-links.js";

function detail(row) {
  const level = { high: "red", medium: "amber", low: "amber" }[row.severity];
  const changed = row.changed.length ? pill("变化 · " + row.changed.join(" / "), "blue") : "";
  const outcome = row.problems.length ? pill(row.problems.join("、"), level) : pill("完整", "green");
  const fix = buildTdkFixAction({ siteCode: row.siteCode, siteName: row.siteName, productName: row.name, url: row.url, from: "monitor-products" });
  return `<details class="product-row" id="tdk-${esc(row.siteCode)}-${esc(row.productId)}">
    <summary>${icon("ChevronRight", 16)}
      <span>${esc(row.siteName)} · <strong>${esc(row.name)}</strong></span>
      <span class="actions">${row.watched ? pill("重点关注") : ""}${changed}${outcome}</span>
    </summary>
    <dl>
      <dt>产品链接</dt><dd>${external(row.url, row.url)}</dd>
      ${row.readable ? `<dt>Title</dt><dd>${esc(row.title || "未填写")}</dd>
      <dt>Description</dt><dd>${esc(row.description || "未填写")}</dd>
      <dt>Keywords</dt><dd>${esc(row.keywords || "未填写")}</dd>` : "<dt>读取结果</dt><dd>无法读取页面，未判断 TDK 完整性。</dd>"}
      <dt>快捷修复</dt><dd><a class="btn compact primary" href="${esc(fix.href)}">${icon("Wrench", 14)}${esc(fix.label)}（带入站点与产品）</a></dd>
    </dl>
  </details>`;
}

export function productsPage(state) {
  const { health, busy, productSite, productFilter } = state;
  const result = health?.lastResult;
  const products = result?.products || [];
  const coverage = result?.productCoverage || [];
  const missing = coverage.filter(site => !site.watched && !site.sampled);
  const watchlist = health?.productWatchlist || [];
  const saving = busy.has("health-products");
  const running = health?.running || busy.has("health");
  const locked = !health || running || saving;
  const draft = state.productDraft ?? watchlist.join("\n");
  const unsaved = draft.trim() !== watchlist.join("\n");
  const filters = [
    ["", "全部结果", () => true], ["issues", "存在问题", p => p.problems.length],
    ["missing", "字段缺失", p => p.readable && (!p.title || !p.description || !p.keywords)],
    ["duplicates", "同站重复", p => p.problems.some(problem => problem.startsWith("同站 "))],
    ["changes", "有变化", p => p.changed.length], ["watched", "重点关注", p => p.watched],
    ["unreadable", "读取失败", p => !p.readable]
  ];
  const keep = filters.find(([code]) => code === productFilter)[2];
  const rank = row => ({ high: 0, medium: 1, low: 2 }[row.severity] ?? (row.changed.length ? 3 : 4));
  const site = coverage.some(item => item.siteCode === productSite) ? productSite : "";
  const visible = products.filter(p => (!site || site === p.siteCode) && keep(p)).sort((a, b) => rank(a) - rank(b));
  const download = health?.lastReportPath && result?.products
    ? `<a class="btn" href="${api.health}/report">${icon("Download", 16)}下载 Excel</a>` : "";
  const intro = `<section class="card hero">
    <div class="hero-head"><h2>产品详情页巡检</h2><span>${running ? "巡检中" : health?.enabled ? `每 ${health.intervalDays} 天` : "手动巡检"}</span></div>
    <p>${result?.products ? "最近巡检 " + time(result.checkedAt, true) : "等待首次产品巡检"} · 与 <a class="link" href="#health">站点与 SEO</a> 共用定时设置</p>
    <div class="metrics">
      <div><strong>${result?.stats?.productCount ?? "—"}</strong><span>本次抽查及关注</span></div>
      <div><strong class="${result?.stats?.productIssueCount ? "amber" : ""}">${result?.stats?.productIssueCount ?? "—"}</strong><span>异常页面</span></div>
      <div><strong>${result?.stats?.productChangedCount ?? "—"}</strong><span>TDK 有变化</span></div>
    </div>
    <div class="actions">
      ${action("health", running ? "巡检中" : "立即巡检", running ? "RefreshCw" : "Play", "btn primary", locked || unsaved)}
      ${action("health-schedule", health?.enabled ? "暂停定时巡检" : "开启定时巡检", "CalendarClock", "btn", busy.has("health-schedule") || !health)}
      ${download}
    </div>
  </section>`;
  const settings = `<section class="card block product-settings">
    <h2><label for="product-watchlist">重点关注 · ${watchlist.length} / ${health?.productWatchLimit ?? 50}</label></h2>
    <p class="explain">每行一个产品详情页链接。保存后每次巡检都会检查，清空后保存可取消关注。</p>
    <textarea id="product-watchlist" rows="3" spellcheck="false" placeholder="https://www.ezviz.com/inter/product/c6n+g1/71072" ${locked ? "disabled" : ""}>${esc(draft)}</textarea>
    ${action("health-products", saving ? "保存中" : "保存关注清单", "Check", "btn", locked || !unsaved)}
  </section>`;
  const list = `<section class="card block product-results">
    <div class="block-head">
      <h2>巡检明细 · ${visible.length} 页</h2>
      <div class="actions">
        <select id="product-site" aria-label="按站点筛选"><option value="">全部站点</option>
          ${coverage.map(s => `<option value="${esc(s.siteCode)}" ${site === s.siteCode ? "selected" : ""}>${esc(s.siteName)} (${esc(s.siteCode)})</option>`).join("")}
        </select>
        <select id="product-filter" aria-label="按结果筛选">${filters.map(([id, text]) =>
          `<option value="${id}" ${id === productFilter ? "selected" : ""}>${text}</option>`).join("")}</select>
      </div>
    </div>
    <p class="explain">展开产品查看 TDK。仅缺 Keywords 时作低优提示，同站重复问题在告警中心合并显示。变化仅比较连续两轮都成功读取的产品。</p>
    ${visible.length ? visible.map(detail).join("") : empty(result?.products ? "当前范围没有匹配的产品页，请查看覆盖范围或添加关注链接。" : "点击「立即巡检」获取产品页 TDK")}
  </section>`;
  return `<div class="overview-top">${intro}${settings}</div>
    ${warning(health?.lastError)}
    <details id="product-coverage" class="card block product-coverage">
      <summary>覆盖范围 · 从每个启用站点的首页轮换抽查最多 ${health?.productSampleSize ?? 5} 页，另查重点关注产品${coverage.length ? ` · 已覆盖 ${coverage.length - missing.length} / ${coverage.length} 站` : ""}</summary>
      ${coverage.length ? table(["站点", "首页发现", "抽查", "重点关注", "说明"], coverage.map(s =>
        [esc(s.siteName), s.discovered, s.sampled, s.watched, esc(s.note || "—")])) : empty("首次巡检后会列出各站点覆盖情况")}
    </details>
    <div>${list}</div>`;
}
