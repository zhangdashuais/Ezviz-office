import {
  action,
  block,
  empty,
  escape as esc,
  external,
  icon,
  more,
  pages,
  pill,
  remaining,
  table,
  time,
  warning,
} from "./ui.js";
import { api, groupMetrics, threshold, alertRoute } from "./data.js";
import { cloudHero } from "./cloud-view.js";
import { buildPublishFixAction } from "./workbench-links.js";

import { quotaEmptyMessage, quotaVisual } from "./quota-view.js";

const number = (value) => (value == null ? "—" : value.toLocaleString("en-US"));
const running = (state) => state.plan?.running || state.live?.running || state.busy.has("live") || state.busy.has("plan");

function planHero(state) {
  const { plan, page } = state;
  const result = plan?.lastResult;
  const busy = running(state);
  const preview = state.busy.has("live") || (state.live?.running && state.live.lastSource === "preview");
  const canWrite = state.live?.autoWrite && (state.live.sheetsConnected || state.live.webhookConfigured);
  const label = !plan?.liveSyncEnabled ? "立即监测" : canWrite ? "同步 Live 并监测" : "巡查 Live 并监测";
  const status = busy ? (preview ? "正在预览" : "正在监测") : plan?.enabled ? `每 ${plan.intervalDays} 天` : "手动监测";
  const metric = (label, value, className = "") =>
    `<div><strong class="${className}">${number(value)}</strong><span>${label}</span></div>`;
  return `<section class="card hero">
    <div class="hero-head"><h2>上线计划监测</h2><span>${icon("CalendarClock", 14)}${status}</span></div>
    <p>${
      plan?.lastError
        ? "上次监测失败，显示最近成功结果"
        : !result
          ? "暂未生成报告"
          : `上次监测 ${time(result.checkedAt || plan.lastFinishedAt, true)}`
    }</p>
    <div class="metrics">
      ${metric("已扫描工作表", result?.totalSheets)}
      ${metric("检查行数", result?.totalRowsChecked)}
      ${metric("异常记录", result?.issueCount, result?.issueCount ? "red" : "green")}
    </div>
    <div class="actions">
      ${action("plan", busy ? (preview ? "预览中" : "监测中") : label, busy ? "RefreshCw" : "Play", "btn primary", busy || !plan || (plan.liveSyncEnabled && !state.live))}
      ${
        page === "plan"
          ? external(plan?.spreadsheetUrl, "打开源表", "btn") + '<a class="btn" href="/inline-packager.html?view=live-settings">Live 回填设置</a>'
          : `<a class="btn subtle" href="#plan">查看详情 ${icon("ArrowRight", 15)}</a>`
      }
    </div>
  </section>`;
}

function alertGlyph(alert) {
  const quota = alert.page === "quota";
  return `<span class="tile ${quota ? "amber" : "red"}">${icon(alert.page === "quota" ? "Gauge" : "TriangleAlert", 17)}</span>`;
}

function alertSummary(type, items) {
  let summary = items[0].title;
  if (items.length > 1) summary += ` 等 ${items.length} 条`;
  if (type === "plan") {
    const tags = [...new Set(items.map((item) => item.tag).filter(Boolean))].slice(0, 3);
    if (tags.length) summary += ` · ${tags.join("、")}`;
  }
  return summary;
}

function recentAlerts(state) {
  const active = state.alerts.filter((alert) => !alert.archived);
  const groups = groupAlertsByType(active);
  return `<section class="card recent">
    <div class="block-head"><h2>待处理告警 <span class="count">${active.length}</span></h2><a href="#alerts" class="link" data-alert-scope="">查看全部 ${icon("ArrowRight", 15)}</a></div>
    <div class="alert-list">${
      groups
        .map(
          (group) => `
      <a class="alert-row" href="#alerts" data-alert-scope="${esc(group.type)}">
        <span class="tile ${group.tileClass}">${icon(group.glyph, 17)}</span>
        <span class="alert-cat"><strong>${esc(group.label)}</strong><small>${esc(alertSummary(group.type, group.items))}</small></span>
        <b class="tag">${group.items.length} 条</b>${icon("ChevronRight", 15)}
      </a>`,
        )
        .join("") || empty("当前没有待处理告警")
    }</div>
  </section>`;
}

export function alertDetail(item) {
  return `<div class="alert-detail">
    ${alertGlyph(item)}<div><strong>${esc(item.title)} ${item.severity === "high" ? pill("高优先级", "red") : ""} ${item.tag ? pill(item.tag) : ""}</strong><p>${esc(item.detail)}</p></div></div>
    <div class="actions">
      ${item.canDiagnose ? action("ai-diagnose", "AI 归因", "Sparkles", "btn", false, `data-alert-index="${item.index}"`) : ""}
      ${item.fixAction ? `<a class="btn primary" href="${esc(item.fixAction.href)}">${icon("Wrench", 15)}${esc(item.fixAction.label)}</a>` : ""}
      ${item.url ? external(item.url, item.link, "btn") : ""}
      ${Object.hasOwn(pages, item.page) ? `<a class="btn" href="#${esc(alertRoute(item))}">查看详情${icon("ArrowRight", 15)}</a>` : ""}
      ${action("archive", item.archived ? "恢复提醒" : "标为已处理", item.archived ? "RotateCcw" : "Check", item.fixAction ? "btn" : "btn primary", false, `data-index="${item.index}"`)}
    </div>`;
}

const ALERT_TYPE_ORDER = [
  "cloud",
  "products",
  "health",
  "analytics",
  "plan",
  "quota",
  "system",
];

const ALERT_TYPE_TILES = {
  cloud: "blue",
  plan: "teal",
  health: "emerald",
  products: "teal",
  analytics: "indigo",
  quota: "amber",
  system: "rose",
};

function alertTypeMeta(type) {
  const known = Object.hasOwn(pages, type) ? pages[type] : null;
  return {
    type: type || "other",
    label: known ? known[1] : "其他告警",
    glyph: known ? known[0] : "Bell",
    tileClass: Object.hasOwn(ALERT_TYPE_TILES, type) ? ALERT_TYPE_TILES[type] : "red",
    hasPage: Boolean(known),
  };
}

export function groupAlertsByType(alerts = []) {
  const map = new Map();
  for (const item of alerts) {
    const key = item?.page || "other";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  const rank = (key) => {
    const idx = ALERT_TYPE_ORDER.indexOf(key);
    return idx === -1 ? 999 : idx;
  };
  return [...map.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || String(a[0]).localeCompare(String(b[0])))
    .map(([type, items]) => ({ ...alertTypeMeta(type), items }));
}

// Display and batch operations must agree, even if a sync removes the last
// result for the chosen category. Never widen an empty filter to "all".
function alertScope(state) {
  const terms = (state.alertQuery || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = state.alerts.filter((item) => {
    if (item.archived !== state.showArchived) return false;
    if (!terms.length) return true;
    const text = [item.title, item.tag, item.detail, item.site, item.siteCode, item.url, item.severity === "high" ? "高优先级" : "",
      alertTypeMeta(item.page).label].join(" ").toLowerCase();
    return terms.every((word) => text.includes(word));
  });
  const visible = state.alertType ? matches.filter((item) => (item.page || "other") === state.alertType) : matches;
  return { matches, visible };
}

export function filteredAlerts(state) {
  return alertScope(state).visible;
}

export function alertsPage(state) {
  const { matches, visible } = alertScope(state);
  const active = state.alerts.filter((x) => !x.archived).length;
  const allGroups = groupAlertsByType(matches);
  const selectedType = state.alertType;
  if (selectedType && !allGroups.some((group) => group.type === selectedType)) {
    allGroups.push({ ...alertTypeMeta(selectedType), items: [] });
  }
  const visibleGroups = selectedType ? allGroups.filter((group) => group.type === selectedType) : allGroups;
  const filtered = selectedType || state.alertQuery?.trim();
  const selected = new Set(visible.filter((item) => state.selectedAlerts?.has(item.id)).map((item) => item.id));
  state.selectedAlerts = selected;
  const collapsed = state.collapsedAlertGroups;

  const filterBar = allGroups.length || filtered
    ? `<div class="alert-type-filters" role="group" aria-label="按告警类型筛选">
      <button type="button" class="type-chip ${selectedType ? "" : "selected"}" data-action="alert-type" data-type="" id="alert-type-all" aria-pressed="${!selectedType}">
        全部 <span>${matches.length}</span>
      </button>
      ${allGroups
        .map(
          (group) => `<button type="button" class="type-chip ${selectedType === group.type ? "selected" : ""}" data-action="alert-type" data-type="${esc(group.type)}" id="alert-type-${esc(group.type)}" aria-pressed="${selectedType === group.type}">
            ${icon(group.glyph, 14)}${esc(group.label)} <span>${group.items.length}</span>
          </button>`,
        )
        .join("")}
      ${filtered ? action("reset-alerts", "清除筛选", "X", "link") : ""}
    </div>`
    : "";

  const groupMarkup = visibleGroups
    .map((group) => {
      const isOpen = !collapsed?.has(group.type);
      const picked = group.items.filter((item) => selected.has(item.id)).length;
      const allSelected = picked === group.items.length;
      const high = group.items.filter((item) => item.severity === "high").length;
      return `<details class="alert-group" id="alert-group-${esc(group.type)}" data-type="${esc(group.type)}" ${isOpen ? "open" : ""}>
        <summary class="alert-group-head">
          <span class="tile ${group.tileClass}">${icon(group.glyph, 17)}</span>
          <strong>${esc(group.label)}</strong>
          <span class="count">${picked ? `已选 ${picked}/` : ""}${group.items.length}</span>
          ${high ? pill(`高优先级 ${high}`, "red") : ""}
          <span class="alert-group-ops">
            ${action("select-alert-type", allSelected ? "取消本组选中" : "全选本组", null, "btn compact", false, `id="select-group-${esc(group.type)}" data-type="${esc(group.type)}"`)}
            ${group.hasPage ? `<a class="btn compact subtle" href="#${esc(group.type)}">查看模块${icon("ArrowRight", 14)}</a>` : ""}
          </span>
          <span class="alert-group-chevron">${icon("ChevronRight", 16)}</span>
        </summary>
        <div class="alert-group-body">
          ${group.items.map((item) => `<article class="inbox-row">
            <label class="alert-pick"><input type="checkbox" data-alert-pick="${item.index}" id="alert-pick-${esc(item.id)}" aria-label="选择 ${esc(item.title)}" ${selected.has(item.id) ? "checked" : ""}></label>
            ${alertDetail(item)}
          </article>`).join("")}
        </div>
      </details>`;
    })
    .join("");

  const emptyMessage = filtered ? "没有符合筛选条件的告警" : state.showArchived ? "暂无已处理记录" : "当前没有待处理告警";
  // Only groups fold on this page. Keep filters and selection reachable at any height.
  return `<section class="card block alert-center" aria-label="告警记录">
    <div class="alert-controls">
      <div class="tabs" role="group" aria-label="处理状态">
        ${action("active", `待处理（${active}）`, null, state.showArchived ? "" : "selected", false, `id="alerts-active" aria-pressed="${!state.showArchived}"`)}
        ${action("archived", `已处理（${state.alerts.length - active}）`, null, state.showArchived ? "selected" : "", false, `id="alerts-archived" aria-pressed="${state.showArchived}"`)}
      </div>
      <label class="alert-search">${icon("Search", 16)}<input id="alert-search" type="search" autocomplete="off" aria-label="搜索告警" placeholder="搜索站点、标题或告警内容" value="${esc(state.alertQuery)}"></label>
      ${action("settings", state.notifications?.enabled ? "桌面通知已开" : "桌面通知已关", "Bell", "btn compact")}
    </div>
    ${filterBar}
    ${visible.length ? '<div id="alertBrief"></div>' : ""}
    <div class="alert-batch">
      ${visible.length ? `<label><input type="checkbox" id="select-visible-alerts" ${visible.every((item) => selected.has(item.id)) ? "checked" : ""}>全选</label>` : ""}
      <span role="status">共 ${visible.length} 条${selected.size ? ` · 已选 ${selected.size} 条` : ""}</span>
      ${visible.length ? action("archive-selected", state.showArchived ? "恢复所选" : "标为已处理", state.showArchived ? "RotateCcw" : "Check", "btn compact primary", !selected.size) : ""}
    </div>
    ${visible.length ? `<div class="alert-groups">${groupMarkup}</div>` : empty(emptyMessage)}
  </section>`;
}

function livePanel(state) {
  const live = state.live;
  if (!live) return empty("等待 Live 巡查数据");
  const result = live.lastResult;
  const stats = result?.stats;
  const writable = live.sheetsConnected || live.webhookConfigured;
  const mode = !live.enabled ? "联动已关闭" : !live.autoWrite || !writable ? "只读巡查" : "自动填写已开启";
  const note = !live.enabled ? "上线计划单独运行，仍可只读预览。"
    : !live.autoWrite || !writable ? "仅巡查分类页，不写入表格。"
    : "手动与定时监测都会先巡查分类页，仅在匹配的空白非公式单元格填写 Live，回读验证后再检查上线计划。";
  const failedSites = result?.siteResults?.filter((row) => row.status !== "ok" && row.status !== "unsupported") || [];
  const unsupportedSites = result?.siteResults?.filter((row) => row.status === "unsupported") || [];
  const unsupportedNames = unsupportedSites.map((row) => row.site?.name || row.site?.siteCode || "").filter(Boolean);
  const buttons = action("live", "只读预览", "ListChecks", "btn", running(state)) +
    (live.lastReportPath ? `<a class="btn" href="${api.live}/report">${icon("Download",16)}Live 报告</a>` : "");
  return block("分类页 Live 巡查", `
    <div class="actions">${pill(mode)}${external(live.spreadsheetUrl, "打开 Product Status")}</div>
    <p class="explain">${note}</p>
    ${stats ? `<div class="live-summary">
      <span>${result.source === "preview" ? "上次预览" : "上次巡查"} ${time(result.checkedAt,true)}</span>
      <span>站点 ${number(stats.targetSiteCount)}</span><span>产品 ${number(stats.productCount)}</span>
      <span>匹配空白单元格 ${number(stats.pendingWriteCount)}</span>
      <span>写入并验证 ${number(stats.writtenVerifiedCount)}</span>
      <span>回读异常 ${number(stats.writeVerifyFailedCount)}</span></div>
      ${result.writeNote ? `<p class="explain">${esc(result.writeNote)}</p>` : ""}` : ""}
    ${warning(live.lastError || state.plan?.liveWarning)}
    ${failedSites.length ? warning(failedSites.length + " 个站点未完成巡查，详见 Live 报告。") : ""}
    ${unsupportedSites.length ? `<p class="muted">已跳过 ${unsupportedSites.length} 个独立域名站点${unsupportedNames.length ? `（${esc(unsupportedNames.join("、"))}）` : ""}，详见 Live 报告。</p>` : ""}
  `, buttons);
}

export function planPage(state) {
  const { plan, region } = state;
  const result = plan?.lastResult;
  const rows = (result?.issues || []).filter((item) => !region || item.sheetTitle === region);
  const sheets = result?.scannedSheets || [];
  const filter = `<select aria-label="筛选区域" id="region"><option value="">全部区域</option>${(
    result?.affectedSheets || []
  )
    .map((name) => `<option ${name === region ? "selected" : ""}>${esc(name)}</option>`)
    .join("")}</select>`;
  const download = plan?.lastReportPath
    ? `<a class="btn" href="${api.plan}/report">${icon("Download", 16)}下载 Excel</a>`
    : "";
  return `<div class="overview-top">${planHero(state)}
    ${block(
      "监测规则",
      `<p class="explain">翻译已返还、上线时间未标记为 N/A，且页面仍未上线时产生告警。点击行号可直接打开对应表格。</p>
      <dl><dt>下次监测</dt><dd>${plan?.enabled ? time(plan.nextRunAt, true) : "手动监测"}</dd>
      <dt>涉及区域</dt><dd>${esc(result?.affectedSheets?.join("、") || "—")}</dd></dl>`,
    )}
    </div>
    ${warning(plan?.lastError)}
    ${livePanel(state)}
    ${block(
      "异常记录",
      rows.length
        ? table(
            ["区域", "产品", "上线时间", "翻译返还", "页面状态", "表格位置", "工作台处理"],
            rows.map((item) => {
              const fix = buildPublishFixAction({ siteName: item.sheetTitle, productName: item.product, from: "monitor-plan" });
              return [
                pill(item.sheetTitle),
                esc(item.product),
                esc(item.launchTime || "未填写"),
                esc(item.translationReturned),
                pill(item.pageStatusDisplay, "red"),
                external(item.sheetUrl, `第 ${item.rowNumber} 行`),
                `<a class="btn compact primary" href="${esc(fix.href)}">${icon("Wrench", 14)}${esc(fix.label)}</a>`,
              ];
            }),
          )
        : empty(result ? "当前范围内没有异常记录" : "等待首次监测"),
      filter + download,
    )}
    ${block(
      "反向闭环异常（临期缺翻译 / N/A 误上架）",
      (result?.reverseIssues || []).length
        ? table(
            ["级别", "区域", "问题类型", "产品", "上线时间", "说明", "表格位置"],
            result.reverseIssues.map((item) => [
              pill(item.severity === "high" ? "高" : "中", item.severity === "high" ? "red" : "amber"),
              pill(item.sheetTitle),
              esc(item.label),
              esc(item.product),
              esc(item.launchTime || "—"),
              esc(item.reason),
              external(item.sheetUrl, `第 ${item.rowNumber} 行`),
            ]),
          )
        : empty(result ? "未发现反向闭环异常" : "等待首次监测"),
    )}
    ${block(
      "工作表覆盖情况",
      `<div class="sheets">${sheets
        .map(
          (sheet) => `<div>
      ${external(sheet.sheetUrl, sheet.sheetTitle)}<span>${number(sheet.rowCount)} 行</span>
      ${sheet.issueCount ? pill(sheet.issueCount + " 异常", "red") : icon("CircleCheck", 16)}</div>`,
        )
        .join("")}</div>
      ${result?.skippedSheets?.length ? `<p class="muted">已跳过 ${esc(result.skippedSheets.join("、"))}</p>` : ""}`,
    )}`;
}

function quotaCard(group, full) {
  const { name, source, rows } = group;
  const [logo, color] = quotaVisual(name);
  return `<article class="card quota-card ${color}">
    <div class="provider">
      ${logo ? `<img width="27" height="27" alt="" src="./${logo}.svg">` : icon("Cpu", 26)}
      <h3>${esc(name)}</h3>
      ${
        source.error
          ? pill("旧数据", "red")
          : rows.some((r) => r.expired)
            ? pill("待更新", "amber")
            : rows.some((r) => r.low)
              ? pill("额度偏低", "amber")
              : pill("正常", "green")
      }
    </div>
    ${rows
      .map(
        (row) => `<div class="quota-line ${row.low ? "low" : ""}">
      <div class="quota-label"><span>${esc(row.window)}额度${row.expired ? "（上次）" : ""}</span>
      <b title="剩余额度">${esc(row.value)}</b></div>
      ${row.percent == null ? "" : `<div class="track" role="meter" aria-label="${esc(name + " " + row.window)}剩余额度" aria-valuenow="${row.percent}" aria-valuemin="0" aria-valuemax="100"><div style="width:${row.percent}%"></div></div>`}
      <small title="${time(row.reset, true)}">${row.reset ? icon("Clock3", 12) : ""}${remaining(row.reset)}
      ${full && row.reset ? `<time class="reset-date">${time(row.reset)}</time>` : ""}</small>
    </div>`,
      )
      .join("")}
    ${full ? `<div class="source-line">${esc(source.name)} · 更新于 ${time(source.updated, true)}</div>` : ""}
  </article>`;
}

function quotaSection(state, full = false) {
  const { quota } = state;
  const pending = state.busy.has("quota") || quota?.busy;
  const wait = Math.ceil((quota?.retryAt - Date.now()) / 1000);
  const groups = groupMetrics(quota);
  const errors = (quota?.sources || [])
    .filter((src) => src.error)
    .map((src) =>
      warning(`${src.name} 查询失败，${src.error}。${src.metrics.length ? "保留上次成功数据。" : ""}`),
    )
    .join("");
  const refreshed = quota?.at ? `<small>更新于 ${time(quota.at)}</small>` : "";
  return `<section><div class="section-heading">
      <h2>AI 额度监测</h2><span class="hint">剩余额度</span>
      <div class="actions">${refreshed}
        ${action("quota", pending ? "查询中" : "查询额度", "RefreshCw", "btn compact", pending || wait > 0 || !quota?.available, 'id="query"')}
        ${full ? (quota?.desktopAvailable ? action("desktop", "打开桌面工具", "ExternalLink", "btn compact", false) : "") : more("quota", "详情")}
      </div></div>
    ${quota && !quota.available ? warning("未检测到本机 Codex / Antigravity CLI 或 QuotaMonitor.exe，暂时只能查看上次记录。") : ""}
    ${errors}
    ${
      groups.length
        ? `<div class="quota-grid">${groups.map((g) => quotaCard(g, full)).join("")}</div>`
        : `<div class="card">${empty(quotaEmptyMessage(quota))}</div>`
    }</section>`;
}

export function quotaPage(state) {
  const auto = state.quota?.autoRefresh;
  const autoText = auto?.enabled
    ? `后台每 ${Math.max(1, Math.round((auto.intervalMs || 3600000) / 3600000))} 小时自动更新${auto.nextRunAt ? `（下次：${time(auto.nextRunAt)}）` : ""}`
    : "自动更新未开启";
  return (
    quotaSection(state, true) +
    block(
      "查询与提醒",
      `<p class="explain">使用内置脚本调用本机官方 Codex CLI / Antigravity CLI 实时查询额度（也兼容 QuotaMonitor.exe）。${esc(autoText)}，手动查询间隔为 30 秒。剩余不超过 ${threshold}% 时会生成告警。倒计时到期后需重新查询。</p>
    <div class="source-list">${(state.quota?.sources || [])
      .map(
        (src) => `<div><strong>${esc(src.name)}</strong>
    <span>上次成功查询　${time(src.updated, true)}</span>${src.uninstalled ? pill("未安装 CLI", "amber") : pill(src.error ? "查询失败" : "已连接", src.error ? "red" : "green")}</div>`,
      )
      .join("")}</div>`,
    )
  );
}

function taskRows(state) {
  const { cloud, plan, live, health, analytics, system, busy } = state;
  const cloudSyncing = cloud?.running || busy.has("cloud-sync");
  const planBusy = running(state);
  const healthActive = health?.running || busy.has("health");
  const analyticsActive = analytics?.running || busy.has("analytics");
  const expired = state.google?.expired || (!state.google?.loaded && analytics?.lastResult?.authStatus === "expired");
  const systemActive = busy.has("system");

  const row = (id, glyph, tileClass, title, note, status, runBtn) => `<div class="task-row">
    <span class="tile ${tileClass}">${icon(glyph, 21)}</span>
    <a class="task-title" href="#${id}"><strong>${title}</strong></a>
    <span class="task-note">${note}</span>
    <div class="task-side">${status}${runBtn}<a class="task-link" href="#${id}">进入 ${icon("ChevronRight", 15)}</a></div>
  </div>`;

  const planStatus = planBusy
    ? pill("运行中", "blue")
    : plan?.enabled
      ? pill("本地定时开启", "green")
      : pill("云端托管 · 手动备查");
  return `<section><div class="section-heading"><h2>监测任务</h2></div><div class="card">
    ${row(
      "cloud",
      "Cloud",
      "blue",
      "Windy Lite 云端待办",
      cloud?.lastResult
        ? `已同步 ${cloud.lastResult.activeTaskCount}/${cloud.lastResult.taskCount} 项云端任务 · 待办 ${cloud.lastResult.alertCount} 条（可一键改后台 ${cloud.lastResult.actionableCount} 条）`
        : cloud?.authConnected
          ? "直读 Windy Lite 私有结果桶，汇总表格/官网/WTB/GA4 告警"
          : "请先在「GA4 / GSC 看板」配置 Service Account JSON",
      cloudSyncing
        ? pill("同步中", "blue")
        : cloud?.lastStatus === "failed"
          ? pill("同步异常", "red")
          : cloud?.lastResult?.actionableCount
            ? pill(`${cloud.lastResult.actionableCount} 条待改后台`, "amber")
            : !cloud?.authConnected ? pill("待连接", "amber") : cloud.lastResult ? pill("已同步", "green") : pill("待同步"),
      action("cloud-sync", cloudSyncing ? "同步中" : "同步云端", "RefreshCw", "btn compact", cloudSyncing || !cloud),
    )}
    ${row(
      "products", "SearchCheck", "teal", "产品详情页 TDK",
      health?.lastResult?.products
        ? `已查 ${health.lastResult.products.length} 页 · ${health.lastResult.stats.productIssueCount} 页异常（支持一键去改 TDK）`
        : "首页轮换抽查和重点关注清单，异常直达 TDK 配置",
      healthActive ? pill("巡检中", "blue") : pill("随站点巡检"), "",
    )}
    ${row(
      "health",
      "ShieldCheck",
      "emerald",
      "站点与 SEO",
      health?.lastResult?.stats
        ? `可用 ${health.lastResult.stats.healthySites}/${health.lastResult.stats.totalSites} · SSL 异常 ${health.lastResult.stats.sslExpiringCount} · SEO ${health.lastResult.stats.seoIssueCount}`
        : "点击进入全站体检",
      healthActive
        ? pill("巡检中", "blue")
        : health?.lastResult?.stats?.highIssueCount
          ? pill(`${health.lastResult.stats.highIssueCount} 项高优`, "red")
          : health?.enabled
            ? pill(`每 ${health.intervalDays || 2} 天`, "green")
            : pill("待巡检"),
      action("health", healthActive ? "巡检中" : "立即运行", "Play", "btn compact", healthActive || !health),
    )}
    ${row(
      "google", "Gauge", "indigo", "GA4 / GSC 看板",
      analytics?.auth?.authMode === "service-account"
        ? `服务账号已连接，可查询近 7 天的流量和搜索表现`
        : "近 7 天的会话、浏览量与搜索表现",
      expired ? pill("请重新授权", "amber") : analytics?.auth?.authMode === "service-account" ? pill("已连接", "green") : pill(analytics?.auth?.connected ? "已配置授权" : "待授权"), "",
    )}
    ${row(
      "analytics",
      "TrendingDown",
      "indigo",
      "GA4 / GSC 预警",
      analytics?.lastResult?.note ? "上次分析数据不完整" : analytics?.lastResult
        ? analytics.lastResult.authStatus === "disconnected"
          ? "待连接 Google 授权"
          : `GA4 异常 ${analytics.lastResult.stats?.ga4IssueCount || 0} · GSC 异常 ${analytics.lastResult.stats?.gscIssueCount || 0}`
        : "定时由云端 Windy 跑；本机可随时手动即时分析",
      analyticsActive
        ? pill("分析中", "blue")
        : expired ? pill("请重新授权", "amber") : analytics?.lastResult?.stats?.issueCount
          ? pill(`${analytics.lastResult.stats.issueCount} 项预警`, "amber")
          : analytics?.auth?.connected
            ? pill("可手动分析", "green")
            : pill("未授权"),
      action("analytics", analyticsActive ? "分析中" : "立即运行", "Play", "btn compact", analyticsActive || !analytics),
    )}
    ${row(
      "plan",
      "FileSpreadsheet",
      "teal",
      "上线计划（本地备查）",
      plan
        ? plan.enabled
          ? `本地定时已开 · 下次 ${time(plan.nextRunAt)}`
          : "表格定时由 Windy Lite 云端托管，本地仅按需手动补跑"
        : "正在读取",
      planStatus,
      action(
        "plan",
        planBusy ? "运行中" : "手动补跑",
        "Play",
        "btn compact",
        planBusy || !plan || (plan.liveSyncEnabled && !live),
      ),
    )}
    ${row(
      "system",
      "HeartPulse",
      "rose",
      "心跳与凭证健康",
      system?.counts
        ? `正常 ${system.counts.ok} · 预警 ${system.counts.warn} · 异常 ${system.counts.error}`
        : "自检 AI 额度 / Google 凭证 / 定时心跳",
      systemActive
        ? pill("自检中", "blue")
        : system?.overallStatus === "error"
          ? pill("存在异常", "red")
          : system?.overallStatus === "warn"
            ? pill("存在预警", "amber")
            : system
              ? pill("全部健康", "green")
              : pill("待自检"),
      action("system-check", systemActive ? "自检中" : "立即运行", "Play", "btn compact", systemActive),
    )}
  </div></section>`;
}

export function overview(state) {
  return `<div id="alertBrief"></div><div class="overview-top">${cloudHero(state)}${recentAlerts(state)}</div>${taskRows(state)}`;
}
