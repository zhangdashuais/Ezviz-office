import { pages, navigation, icon, escape as esc, action, warning, time, pill, table } from "./ui.js";
import { api, sources, request, collectAlerts, archiveKey, read } from "./data.js";
import { overview, alertsPage, alertDetail, filteredAlerts, planPage, quotaPage } from "./dashboard.js?v=brief1";
import { cloudPage } from "./cloud-view.js";
import { sheetPreview, previewRow } from "./sheet-preview.js";
import { healthPage, analyticsPage, systemPage } from "./monitors-ext.js";
import { createGooglePanel, googlePage } from "./google.js";
import { productsPage } from "./products.js";

import { createConsoleToolbar } from "./console-toolbar.js";
import { createFolds } from "./folds.js";

const views = {
  overview,
  alerts: alertsPage,
  cloud: cloudPage,
  plan: planPage,
  quota: quotaPage,
  health: healthPage,
  products: productsPage,
  google: googlePage,
  analytics: analyticsPage,
  system: systemPage,
};
const $ = (selector) => document.querySelector(selector);
const dialog = $("#dialog");
const sideMenu = $("#monitorSidebar");
const menuToggle = $("#monitorMenuToggle");

function setMenu(open, restoreFocus = false) {
  sideMenu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  if (restoreFocus) menuToggle.focus();
}
const state = {
  page: "overview",
  cloud: null,
  cloudKind: "",
  live: null,
  plan: null,
  quota: null,
  health: null,
  healthCat: "",
  productSite: "",
  productFilter: "",
  google: {},
  analytics: null,
  dropThreshold: 30,
  system: null,
  notifications: null,
  archived: new Set(read(archiveKey, [])),
  alerts: [],
  showArchived: false,
  alertType: "",
  alertQuery: "",
  selectedAlerts: new Set(),
  collapsedAlertGroups: new Set(),
  region: "",
  busy: new Set(),
  interval: read("monitor.sync", 30),
  notify: read("monitor.notify", true),
};

const toolbar = createConsoleToolbar($("#consoleToolbar"), {
  routePrefix: "",
  onSync: () => sync(true),
});
const folds = createFolds($("#content"), $("#fold-all"), state);
const google = createGooglePanel(state, render, sync);

let noticeTimeout;
function notice(message) {
  const el = $("#notice");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => (el.hidden = true), 3800);
}

const showBrief = window.operationBrief.controller();

function renderBrief() {
  const host = $("#alertBrief");
  if (!host) return;
  const inList = state.page === "alerts";
  const alerts = inList ? filteredAlerts(state) : state.alerts.filter(item => !item.archived);
  const selected = inList && state.selectedAlerts.size;
  const items = selected ? alerts.filter(item => state.selectedAlerts.has(item.id)) : alerts;
  if (!items.length) {
    host.hidden = true;
    return;
  }
  const groups = new Map();
  const rows = items.map(item => {
    const type = pages[item.page]?.[1] || "其他";
    groups.set(type, (groups.get(type) || 0) + 1);
    return [item.severity === "high" ? "高优先级" : "", type, item.tag, item.title, item.detail]
      .filter(Boolean).map(text => String(text).replace(/\s+/g, " ").slice(0, 160)).join(" · ");
  });
  const high = items.filter(item => item.severity === "high").length;
  const scope = selected ? "已选 " : inList && (state.alertType || state.alertQuery.trim()) ? "筛选出 " : "";
  const label = scope + items.length + " 条" + (inList && state.showArchived ? "已处理" : "待处理") + "告警" +
    (high ? " · " + high + " 条高优先级" : "");
  const counts = [...groups].map(([type, count]) => type + " " + count + " 条").join("，");
  const { text, omitted } = window.operationBrief.compact(label + "\n" + counts,
    rows.sort((a, b) => Number(b.startsWith("高优先级")) - Number(a.startsWith("高优先级"))));
  showBrief(host, { label, omitted, body: { kind: "alerts", phase: "current", title: "监测告警", text } });
}

function render() {
  state.alerts = collectAlerts(state);
  const count = state.alerts.filter((x) => !x.archived).length;
  const title = pages[state.page][1];
  $("#title").textContent = title;
  document.title = `${title} · EZVIZ 监测中心`;
  $("#nav").innerHTML = navigation(state.page, count);
  const headerCount = $("#headerAlertCount");
  headerCount.hidden = !count;
  headerCount.textContent = count;
  toolbar.setQuota(state.quota, state.page === "quota");
  toolbar.setAlertCount(count);
  const expanded = [...document.querySelectorAll("#content details[open]")].map((x) => x.id);
  const focus = document.activeElement?.id;
  const selection = focus && document.activeElement.selectionStart != null
    ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  $("#content").innerHTML = views[state.page](state);
  renderBrief();
  const selectVisible = $("#select-visible-alerts");
  if (selectVisible) selectVisible.indeterminate = state.selectedAlerts.size > 0 && !selectVisible.checked;
  const illustration = {
    overview: "books", cloud: "globe", plan: "books", health: "globe", products: "photos",
    google: "globe", analytics: "globe", system: "clock"
  }[state.page];
  if (illustration) {
    $("#content .hero-head")?.insertAdjacentHTML("beforeend",
      `<svg class="monitor-hero-art" viewBox="0 0 120 86" aria-hidden="true"><use href="/assets/home-illustrations.svg#${illustration}"/></svg>`);
  }
  for (const id of expanded) if (document.getElementById(id)) document.getElementById(id).open = true;
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  if (selection) document.getElementById(focus)?.setSelectionRange?.(...selection);
  folds.mount();
  clock();
}

function navigate() {
  const requested = location.hash.slice(1);
  state.page = Object.hasOwn(views, requested) ? requested : "overview";
  setMenu(false);
  dialog.close();
  folds.reset();
  if (state.page === "alerts" && state.alertType) state.collapsedAlertGroups.delete(state.alertType);
  render();
  $(".monitor-content").scrollTop = 0;
  if (state.page === "google" && (!state.google.loaded || Date.now() - state.google.loaded > 300000)) google.load();
}

function clock() {
  toolbar.tick();
  const query = $("#query");
  if (query && state.quota?.available && !state.quota.busy && !state.busy.has("quota")) {
    const wait = Math.ceil((state.quota.retryAt - Date.now()) / 1000);
    query.disabled = wait > 0;
    query.lastChild.textContent = wait > 0 ? `${wait} 秒` : "查询额度";
  }
}

let syncing = false;
let lastSync = 0;
let priorMinute = Math.floor(Date.now() / 60000);
let ready = false;
const errors = new Map();
async function sync(manual = false) {
  if (syncing) return;
  syncing = true;
  toolbar.setSyncing(true);
  const previous = new Set(state.alerts.map((a) => a.id));
  let changed = false;
  try {
    await Promise.all(
      Object.entries(sources).map(async ([key, [url, field, label]]) => {
        try {
          const data = (await request(url))[field];
          if (JSON.stringify(data) !== JSON.stringify(state[key])) {
            state[key] = data;
            changed = true;
          }
          errors.delete(key);
        } catch (error) {
          errors.set(key, label + "同步失败，" + error.message);
        }
      }),
    );
    const online = errors.size < Object.keys(sources).length - 1;
    $("#connection").classList.toggle("is-alert", !online);
    $("#connection").innerHTML =
      `<span class="status-pulse-dot" aria-hidden="true"></span><span>${online ? "本地服务在线" : "服务连接中断"}</span>`;
    $("#errors").innerHTML = online
      ? [...errors.values()].map(warning).join("")
      : warning("本地服务连接中断，正在显示上次数据");
    if (changed || !ready) render();
    const added = state.alerts.filter((a) => !a.archived && !previous.has(a.id));
    if (ready && state.notify && added.length) notice(`新增 ${added.length} 条告警 · ${added[0].title}`);
    else if (manual) notice(errors.size ? "部分数据同步失败" : "面板数据已同步");
    ready = true;
  } finally {
    lastSync = Date.now();
    syncing = false;
    toolbar.setSyncing(false);
  }
}

// Disable just the initiating control while its request is in flight.
async function run(key, url, data, message) {
  if (state.busy.has(key)) return;
  state.busy.add(key);
  render();
  try {
    const response = await request(url, data);
    const target = key.replace(/-(schedule|products|sync|config)$/, "");
    const field = sources[target]?.[1];
    if (response[field]) state[target] = response[field];
    if (key === "health-products") state.productDraft = undefined;
    if (key === "cloud-config") {
      state.cloudBucketDraft = undefined;
      state.cloudPanelDraft = undefined;
    }
    notice(
      response.monitor?.liveWarning ? "监测完成，Live 同步需要检查" :
      key === "quota" && response.quota?.sources?.some((s) => s.error)
        ? "部分额度查询失败，请查看数据源状态"
        : message,
    );
  } catch (error) {
    notice(error.message);
  } finally {
    state.busy.delete(key);
    render();
    await sync();
  }
}

let inspected = null;
let lastDiagnosed = null;

function formatAiList(items) {
  if (!Array.isArray(items) || !items.length) return "";
  return `<ul class="ai-diag-list">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
}

function renderAiDiagnosisBody(result, fixAction) {
  const diag = result?.diagnosis || {};
  const ev = result?.evidence || {};
  const verdictTone =
    diag.verdict === "false_positive" ? "green" :
    diag.verdict === "real_drop" ? "red" : "amber";
  const daily = Array.isArray(ev.dailySeries) ? ev.dailySeries : [];
  let dailyMarkup = "";
  if (daily.length) {
    const sample = daily[0];
    if ("outboundClick" in sample) {
      dailyMarkup = table(
        ["日期", "outbound_click", "Manual Outbound", "Product Buy", "Sessions"],
        daily.map((r) => [
          ev.spikeDay?.date === r.date ? `<strong>${esc(r.date)} ⚡</strong>` : esc(r.date),
          esc(Number(r.outboundClick || 0).toLocaleString("en-US")),
          esc(Number(r.manualOutbound || 0).toLocaleString("en-US")),
          esc(Number(r.productBuy || 0).toLocaleString("en-US")),
          esc(Number(r.sessions || 0).toLocaleString("en-US")),
        ]),
      );
    } else {
      dailyMarkup = table(
        ["日期", "Sessions", "页面浏览量 (PV)"],
        daily.map((r) => [
          ev.spikeDay?.date === r.date ? `<strong>${esc(r.date)} ⚡</strong>` : esc(r.date),
          esc(Number(r.sessions || 0).toLocaleString("en-US")),
          esc(Number(r.pageViews || 0).toLocaleString("en-US")),
        ]),
      );
    }
  }
  const spikeMarkup = ev.spikeBreakdown?.length
    ? table(
        ["国家/地区", "访问路径", "事件次数"],
        ev.spikeBreakdown.map((r) => [esc(r.country), `<code>${esc(r.pagePath)}</code>`, esc(Number(r.eventCount || 0).toLocaleString("en-US"))]),
      )
    : "";
  const channelMarkup = ev.topChannels?.length
    ? table(
        ["渠道", "前 7 天", "近 7 天", "变化"],
        ev.topChannels.map((r) => [esc(r.channel), esc(String(r.prev)), esc(String(r.cur)), pill((r.diff >= 0 ? "+" : "") + r.diff, r.diff < 0 ? "red" : "green")]),
      )
    : "";
  const pagesMarkup = ev.topPages?.length
    ? table(
        ["路径", "PV（前→近）", "PV 变化"],
        ev.topPages.map((r) => [`<code>${esc(r.pagePath)}</code>`, esc(`${r.prevPv} → ${r.curPv}`), pill((r.pvDiff >= 0 ? "+" : "") + r.pvDiff, r.pvDiff < 0 ? "red" : "green")]),
      )
    : "";
  const hasDrilldown = Boolean(dailyMarkup || spikeMarkup || channelMarkup || pagesMarkup);

  return `<div class="ai-diag">
    <div class="ai-diag-head">
      ${pill(diag.verdictLabel || diag.verdict || "归因完成", verdictTone)}
      ${result.cached ? pill("15 分钟缓存 · 0 额度", "blue") : pill("本次实时 Gemini 归因")}
      ${diag.dateWindow ? `<span class="muted">${esc(diag.dateWindow)}</span>` : ""}
    </div>
    <p class="ai-diag-headline">${esc(diag.headline)}</p>
    ${diag.rootCauses?.length ? `<section class="ai-diag-sec"><h3>核心原因</h3>${formatAiList(diag.rootCauses)}</section>` : ""}
    ${diag.evidenceHighlights?.length ? `<section class="ai-diag-sec"><h3>关键数据证据</h3>${formatAiList(diag.evidenceHighlights)}</section>` : ""}
    ${diag.recommendedActions?.length ? `<section class="ai-diag-sec"><h3>建议动作</h3>${formatAiList(diag.recommendedActions)}</section>` : ""}
    ${ev.notes?.length ? warning(ev.notes.join("；")) : ""}
    ${hasDrilldown ? `<details class="ai-diag-evidence">
      <summary>展开实测 14 天逐日与来源下钻数据</summary>
      ${spikeMarkup ? `<h4>尖峰日（${esc(ev.spikeDay?.date || "")}）Top 来源</h4>${spikeMarkup}` : ""}
      ${channelMarkup ? `<h4>渠道对比（前 7 天 vs 近 7 天）</h4>${channelMarkup}` : ""}
      ${pagesMarkup ? `<h4>变动最大页面 Top 8</h4>${pagesMarkup}` : ""}
      ${dailyMarkup ? `<h4>近 14 天逐日趋势</h4>${dailyMarkup}` : ""}
    </details>` : ""}
    <div class="actions" style="margin-top:14px;">
      ${action("ai-diagnose-refresh", "重新分析", "RefreshCw", "btn")}
      ${fixAction && diag.needsBackendFix !== false ? `<a class="btn primary" href="${esc(fixAction.href)}">${icon("Wrench", 15)}${esc(fixAction.label)}</a>` : ""}
      ${action("close", "关闭", null, fixAction && diag.needsBackendFix !== false ? "btn" : "btn primary")}
    </div>
  </div>`;
}

async function runAiDiagnosis(alertPayload, fixAction = null, force = false) {
  lastDiagnosed = { alert: alertPayload, fixAction };
  const title = `AI 归因解读 · ${alertPayload.title || "异常分析"}`;
  modal(
    title,
    `<div class="ai-diag"><p class="ai-diag-loading" role="status">${icon("Sparkles", 16)} 正在拉取近 14 天 GA4/GSC 逐日明细并请 Gemini 归因分析（预计 5~15 秒）…</p><p class="muted">仅按需触发 1 次轻量调用，结果会自动缓存 15 分钟。</p></div>`,
  );
  const loading = $(".ai-diag-loading");
  try {
    const response = await request(api.aiDiagnosis, { alert: alertPayload, force });
    if (!dialog.open || !loading?.isConnected) return;
    modal(title, renderAiDiagnosisBody(response.result, fixAction));
  } catch (error) {
    if (!dialog.open || !loading?.isConnected) {
      notice(error.message);
      return;
    }
    modal(
      title,
      `<div class="ai-diag">${warning(error.message)}<div class="actions" style="margin-top:12px;">${action("ai-diagnose-refresh", "重试分析", "RefreshCw", "btn primary")}${action("close", "关闭")}</div></div>`,
    );
  }
}

function resolveDiagnoseTarget(button) {
  if (button.dataset.alertIndex != null) {
    const item = state.alerts[Number(button.dataset.alertIndex)];
    if (!item) return null;
    return {
      alert: {
        id: item.id,
        page: item.page,
        cloudKind: item.cloudKind || "",
        severity: item.severity || "",
        title: item.title,
        detail: item.detail,
        tag: item.tag,
        site: item.site || "",
        siteCode: item.siteCode || "",
        url: item.url || "",
      },
      fixAction: item.fixAction || null,
    };
  }
  if (button.dataset.cloudId) {
    const item = (state.cloud?.lastResult?.alerts || []).find((x) => x.id === button.dataset.cloudId);
    if (!item) return null;
    return {
      alert: {
        id: item.id,
        page: "cloud",
        cloudKind: item.kind || "analytics",
        severity: item.severity || "",
        title: item.title,
        detail: item.detail || "",
        tag: item.taskTitle || "",
        site: item.site || "",
        siteCode: item.siteCode || "",
        url: item.url || "",
      },
      fixAction: item.fixAction || null,
    };
  }
  if (button.dataset.analyticsIndex != null) {
    const item = (state.analytics?.lastResult?.issues || [])[Number(button.dataset.analyticsIndex)];
    if (!item) return null;
    return {
      alert: {
        id: item.id,
        page: "analytics",
        severity: item.severity || "",
        title: item.label,
        detail: item.reason || "",
        tag: String(item.source || "GA4").toUpperCase(),
        site: item.scope || "",
        siteCode: /^[a-z]{2,5}$/i.test(String(item.scope || "")) ? String(item.scope).toLowerCase() : "",
        url: item.url || "",
      },
      fixAction: null,
    };
  }
  return null;
}

function modal(title, content) {
  dialog.innerHTML = `<div class="block-head"><h2 id="dialog-title">${esc(title)}</h2>
    ${action("close", "", "X", "icon-btn", false, 'aria-label="关闭"')}</div>${content}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function settingsContent() {
  const n = state.notifications;
  const supported = Boolean(n?.supported);
  const testing = state.busy.has("test-desktop-notify");
  return `<div class="setting">
    <label for="sync-period">同步间隔</label>
    <select id="sync-period">${[15, 30, 60, 120].map((v) => `<option value="${v}" ${state.interval === v ? "selected" : ""}>${v} 秒</option>`).join("")}</select></div>
    <label class="setting">新告警弹出提醒（网页内）<input type="checkbox" id="notify" ${state.notify ? "checked" : ""}></label>
    <label class="setting">Windows 右下角系统通知<input type="checkbox" id="desktop-notify" ${n?.enabled ? "checked" : ""} ${!supported ? "disabled" : ""}></label>
    <div class="setting">
      <label for="desktop-notify-level">桌面通知级别</label>
      <select id="desktop-notify-level" ${!supported ? "disabled" : ""}>
        <option value="all" ${n?.minSeverity !== "high" ? "selected" : ""}>全部新增告警（高/中优）</option>
        <option value="high" ${n?.minSeverity === "high" ? "selected" : ""}>仅高优先级告警</option>
      </select>
    </div>
    <label class="setting">通知静音（无提示音）<input type="checkbox" id="desktop-notify-silent" ${n?.silent ? "checked" : ""} ${!supported ? "disabled" : ""}></label>
    <div class="actions">
      ${action("test-desktop-notify", testing ? "发送中" : "发送测试弹窗", "Bell", "btn", testing || !supported)}
      ${n?.lastNotifiedAt ? `<small>上次推送 ${time(n.lastNotifiedAt, true)}</small>` : ""}
    </div>
    ${n?.lastError ? warning(n.lastError) : ""}
    <p class="muted">由后台本地服务推送到 Windows 通知中心，关闭浏览器也能收到；点击通知可直达告警页面。同步间隔与网页提醒保存在此浏览器。</p>`;
}

function settings() {
  modal("面板设置", settingsContent());
}

async function updateDesktopNotificationSettings(patch, message) {
  try {
    const response = await request(api.notifications + "/settings", patch);
    if (response.notifications) state.notifications = response.notifications;
    if (dialog.open && $("#dialog-title")?.textContent === "面板设置") {
      dialog.innerHTML = `<div class="block-head"><h2 id="dialog-title">面板设置</h2>
        ${action("close", "", "X", "icon-btn", false, 'aria-label="关闭"')}</div>${settingsContent()}`;
    }
    render();
    notice(message);
  } catch (error) {
    notice(error.message);
  }
}

function saveArchive(items, undo = false) {
  for (const item of items) {
    if (undo) state.archived.delete(item.id);
    else state.archived.add(item.id);
  }
  localStorage.setItem(archiveKey, JSON.stringify([...state.archived]));
  render();
}

let sheetBatch;
async function archive(items, undo) {
  const selected = items.filter((x) => x.syncSheet);
  const rows = new Set(selected.map((x) => x.sheetRow).filter(Boolean));
  const ids = new Set(selected.map((x) => x.id));
  for (const x of state.alerts) {
    if (!x.archived && x.syncSheet && rows.has(x.sheetRow)) ids.add(x.id);
  }
  if (undo || !ids.size) {
    saveArchive(items, undo);
    dialog.close();
    notice(undo ? `本机已恢复 ${items.length} 条提醒，原表未改动` : `本机已处理 ${items.length} 条提醒，原表未改动`);
    return;
  }

  const local = items.filter((x) => !x.syncSheet);
  const title = "预览 Google 表格修改";
  modal(title, '<p class="sheet-loading" role="status">正在读取原表并核对告警…</p>');
  const loading = $(".sheet-loading");
  try {
    const result = await request(api.sheets + "/preview", { ids: [...ids] });
    if (!dialog.open || !loading.isConnected) return;
    sheetBatch = { items, local, ...result };
    modal(title, sheetPreview(result, local));
  } catch (e) {
    if (dialog.open && loading.isConnected) modal(title, warning(e.message));
  }
}

async function confirmSheets() {
  if (!sheetBatch?.token) return;
  const { token, local, rows } = sheetBatch;
  sheetBatch = null;
  modal(
    "正在同步 Google 表格",
    '<p class="sheet-writing" role="status">正在核对原值、写入并回读。关闭弹窗不会中止写入。</p>',
  );
  const writing = $(".sheet-writing");
  const visible = () => dialog.open && writing.isConnected;
  try {
    const { synced, failed } = await request(api.sheets + "/confirm", { token });
    saveArchive([...local, ...synced.map((id) => ({ id }))]);
    const skipped = [...rows.filter((row) => row.error), ...failed];
    const summary = `已核对 ${synced.length} 条告警${local.length ? "，另有 " + local.length + " 条仅在本机处理" : ""}`;
    if (skipped.length && visible()) {
      modal(
        "部分告警仍待处理",
        `<div class="sheet-preview"><p>${esc(summary)}</p>
        <div class="sheet-list">${skipped.map(previewRow).join("")}</div>
        <div class="actions">${action("close", "知道了")}</div></div>`,
      );
      return;
    }
    if (visible()) dialog.close();
    notice(summary + (skipped.length ? "，有未同步项" : "，已标为已处理"));
  } catch (e) {
    const message = e.message + "。请核对原表后重新预览。";
    if (visible()) modal("同步未确认", warning(message));
    else notice(message);
  }
}

const handlers = {
  fold: folds.toggleOne,
  "fold-all": folds.toggleAll,
  "copy-link": async (button) => {
    try {
      await navigator.clipboard.writeText(button.closest("dd").querySelector("a").href);
      notice("已复制建议链接");
    } catch {
      notice("浏览器未允许复制，请手动复制链接");
    }
  },
  menu: () => {
    const opening = !sideMenu.classList.contains("open");
    setMenu(opening, !opening);
  },
  settings,
  "test-desktop-notify": async () => {
    if (state.busy.has("test-desktop-notify")) return;
    state.busy.add("test-desktop-notify");
    if (dialog.open && $("#dialog-title")?.textContent === "面板设置") {
      dialog.innerHTML = `<div class="block-head"><h2 id="dialog-title">面板设置</h2>
        ${action("close", "", "X", "icon-btn", false, 'aria-label="关闭"')}</div>${settingsContent()}`;
    }
    try {
      const response = await request(api.notifications + "/test", {});
      if (response.notifications) state.notifications = response.notifications;
      notice("已发送 Windows 桌面测试通知");
    } catch (error) {
      notice(error.message);
    } finally {
      state.busy.delete("test-desktop-notify");
      if (dialog.open && $("#dialog-title")?.textContent === "面板设置") {
        dialog.innerHTML = `<div class="block-head"><h2 id="dialog-title">面板设置</h2>
          ${action("close", "", "X", "icon-btn", false, 'aria-label="关闭"')}</div>${settingsContent()}`;
      }
      render();
    }
  },
  close: () => dialog.close(),
  "confirm-sheets": confirmSheets,
  "retry-sheets": () => archive(sheetBatch.items),
  "archive-local": () => archive(sheetBatch.local),
  inspect: (button) => {
    inspected = state.alerts[Number(button.dataset.index)];
    modal("告警详情", alertDetail(inspected));
  },
  archive: (button) => {
    const item = dialog.open ? inspected : state.alerts[Number(button.dataset.index)];
    archive([item], item.archived);
  },
  "alert-type": (button) => {
    state.alertType = button.dataset.type || "";
    if (state.alertType) state.collapsedAlertGroups.delete(state.alertType);
    render();
  },
  "select-alert-type": (button) => {
    const type = button.dataset.type || "other";
    const items = filteredAlerts(state).filter((item) => (item.page || "other") === type);
    selectAlerts(items, !items.every((item) => state.selectedAlerts.has(item.id)));
  },
  "archive-selected": () => {
    const items = filteredAlerts(state).filter((item) => state.selectedAlerts.has(item.id));
    if (items.length) archive(items, state.showArchived);
  },
  "reset-alerts": () => {
    state.alertType = "";
    state.alertQuery = "";
    render();
    $("#alert-search").focus({ preventScroll: true });
  },
  active: () => {
    state.showArchived = false;
    render();
  },
  archived: () => {
    state.showArchived = true;
    render();
  },
  live: () => run("live", api.live + "/preview", {}, "Live 预览完成，未写入表格"),
  plan: () => run("plan", api.plan + "/run", {}, "上线计划监测完成"),
  quota: () => run("quota", api.quota + "/refresh", {}, "额度已更新"),
  desktop: () => run("desktop", api.quota + "/open", {}, "已请求打开额度工具"),
  health: () => run("health", api.health + "/run", {}, "站点与产品页巡检完成"),
  "health-products": () => {
    const urls = state.productDraft.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    return run("health-products", api.health + "/products", { urls }, "关注清单已保存，下次巡检生效");
  },
  "google-refresh": () => google.load(),
  "google-connect": () => google.connect(),
  "google-save-property": () => google.saveProperty(),
  "google-sa-trigger": () => $("#google-sa-file")?.click(),
  "cloud-sync": () => run("cloud-sync", api.cloud + "/sync", {}, "Windy Lite 云端结果同步完成"),
  "cloud-config": () => {
    const bucket = ($("#cloud-bucket")?.value || "").trim();
    const panelUrl = ($("#cloud-panel-url")?.value || "").trim();
    return run("cloud-config", api.cloud + "/config", { bucket, panelUrl }, "Windy Lite 云端配置已保存");
  },
  "health-schedule": () => run("health-schedule", api.health + "/schedule", { enabled: !state.health?.enabled }, "站点与 SEO 定时设置已更新"),
  analytics: () => run("analytics", api.analytics + "/run", { dropThresholdPct: state.dropThreshold }, "GA4 / GSC 异常分析完成"),
  "analytics-schedule": () => run("analytics-schedule", api.analytics + "/schedule", { enabled: !state.analytics?.enabled }, "GA4 / GSC 定时设置已更新"),
  "ai-diagnose": (button) => {
    const target = resolveDiagnoseTarget(button);
    if (target) runAiDiagnosis(target.alert, target.fixAction, false);
  },
  "ai-diagnose-refresh": () => {
    if (lastDiagnosed?.alert) runAiDiagnosis(lastDiagnosed.alert, lastDiagnosed.fixAction, true);
  },
  "system-check": () => run("system", api.system + "/check", { testGoogleToken: true }, "服务心跳与凭证自检完成"),
};

function selectAlerts(items, checked) {
  for (const item of items) {
    if (checked) state.selectedAlerts.add(item.id);
    else state.selectedAlerts.delete(item.id);
  }
  render();
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  const link = event.target.closest('a[href^="#"]');
  const groupSummary = event.target.closest("summary.alert-group-head");
  if (groupSummary && !button && !link) {
    event.preventDefault();
    const details = groupSummary.closest("details.alert-group");
    const type = details?.dataset.type;
    if (details && type) {
      const willOpen = !details.open;
      details.open = willOpen;
      if (willOpen) state.collapsedAlertGroups.delete(type);
      else state.collapsedAlertGroups.add(type);
    }
    return;
  }
  if (button) {
    if (button.dataset.action === "select-alert-type") {
      event.preventDefault();
      event.stopPropagation();
    }
    handlers[button.dataset.action]?.(button);
  }
  if (link) {
    if (link.hasAttribute("data-alert-scope")) {
      state.alertType = link.dataset.alertScope;
      state.alertQuery = "";
      state.showArchived = false;
      state.selectedAlerts.clear();
    }
    if (groupSummary) event.stopPropagation();
    setMenu(false);
    dialog.close();
  }
});
function searchAlerts(value) {
  if (value === state.alertQuery) return;
  state.alertQuery = value;
  if (value.trim()) state.collapsedAlertGroups.clear();
  render();
}

document.addEventListener("compositionend", ({ target }) => {
  if (target.id === "alert-search") searchAlerts(target.value);
});
document.addEventListener("input", ({ target, isComposing }) => {
  if (target.id === "alert-search" && !isComposing) searchAlerts(target.value);
  if (target.id === "ga-property") state.google.property = target.value;
  if (target.id === "cloud-bucket") state.cloudBucketDraft = target.value;
  if (target.id === "cloud-panel-url") state.cloudPanelDraft = target.value;
  if (target.id === "product-watchlist") {
    state.productDraft = target.value;
    const unsaved = target.value.trim() !== (state.health?.productWatchlist || []).join("\n");
    $('[data-action="health-products"]').disabled = !unsaved;
    $('[data-action="health"]').disabled = unsaved;
  }
});
document.addEventListener("change", ({ target }) => {
  if (target.id === "select-visible-alerts") selectAlerts(filteredAlerts(state), target.checked);
  if (target.dataset.alertPick != null) selectAlerts([state.alerts[Number(target.dataset.alertPick)]], target.checked);
  if (target.id === "google-sa-file") {
    const file = target.files?.[0];
    target.value = "";
    if (file) google.uploadServiceAccount(file);
  }
  if (target.id === "cloud-kind") { state.cloudKind = target.value; render(); }
  if (target.id === "gsc-site") google.load(target.value);
  if (target.id === "product-site") { state.productSite = target.value; render(); }
  if (target.id === "product-filter") { state.productFilter = target.value; render(); }
  if (target.id === "region") {
    state.region = target.value;
    render();
  }
  if (target.id === "health-cat") { state.healthCat = target.value; render(); }
  if (target.id === "drop-threshold") { state.dropThreshold = Math.max(10, Math.min(90, Math.round(+target.value || 30))); target.value = state.dropThreshold; }
  if (target.id === "sync-period") {
    state.interval = Number(target.value);
    localStorage.setItem("monitor.sync", state.interval);
  }
  if (target.id === "notify") {
    state.notify = target.checked;
    localStorage.setItem("monitor.notify", state.notify);
  }
  if (target.id === "desktop-notify") {
    updateDesktopNotificationSettings(
      { enabled: target.checked },
      target.checked ? "已开启 Windows 桌面通知" : "已关闭 Windows 桌面通知",
    );
  }
  if (target.id === "desktop-notify-level") {
    updateDesktopNotificationSettings(
      { minSeverity: target.value },
      target.value === "high" ? "已切换为仅推送高优先级告警" : "已切换为推送全部新增告警",
    );
  }
  if (target.id === "desktop-notify-silent") {
    updateDesktopNotificationSettings(
      { silent: target.checked },
      target.checked ? "已开启桌面通知静音" : "已恢复桌面通知提示音",
    );
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && sideMenu.classList.contains("open")) setMenu(false, true);
});
window.addEventListener("hashchange", navigate);
window.addEventListener("storage", (event) => {
  if (event.key === archiveKey) {
    state.archived = new Set(read(archiveKey, []));
    render();
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) sync();
});

navigate();
sync();
setInterval(() => {
  if (document.hidden) return;
  clock();
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== priorMinute && ["overview", "quota", "alerts"].includes(state.page)) render();
  priorMinute = minute;
  const polling =
    state.live?.running || state.busy.has("live") || state.busy.has("plan") ||
    state.plan?.running ||
    state.health?.running || state.busy.has("health") || state.analytics?.running || state.busy.has("analytics") ||
    state.quota?.busy;
  if (Date.now() - lastSync >= (polling ? 2500 : state.interval * 1000)) sync();
}, 1000);
