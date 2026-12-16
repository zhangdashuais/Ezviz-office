(function () {
  const $ = (id) => document.getElementById(id);
  const runBtn = $("launchingPlanRunBtn");
  const downloadBtn = $("launchingPlanDownloadBtn");
  const restoreAlertsBtn = $("launchingPlanRestoreAlertsBtn");
  const sheetFilter = $("launchingPlanSheetFilter");
  const statusEl = $("launchingPlanStatus");
  const summaryEl = $("launchingPlanSummary");
  const tableWrap = $("launchingPlanTableWrap");
  const sheetsWrap = $("launchingPlanSheetsWrap");
  const sheetLink = $("launchingPlanSheetLink");
  const alertBadge = $("monitorAlertBadge");
  const monitorBtn = $("monitor");
  const monitorNavWrap = $("monitorNavWrap");
  const hoverPopover = $("monitorHoverPopover");
  const popoverCount = $("monitorPopoverCount");
  const popoverList = $("monitorPopoverList");
  const popoverMeta = $("monitorPopoverMeta");
  const popoverClearBtn = $("monitorPopoverClearBtn");
  const popoverRestoreBtn = $("monitorPopoverRestoreBtn");
  const popoverOpenBtn = $("monitorPopoverOpenBtn");
  const toastStack = $("monitorToastStack");
  const navbarStatusPill = $("navbarStatusPill");
  const navbarMonitorStatusText = $("navbarMonitorStatusText");
  const sidebarLaunchingBadge = $("sidebarLaunchingBadge");
  const sidebarAlertCenterBadge = $("sidebarAlertCenterBadge");
  const kpiUnreadCard = $("monitorKpiUnreadCard");
  const kpiUnread = $("monitorKpiUnread");
  const kpiUnreadSub = $("monitorKpiUnreadSub");
  const kpiTotal = $("monitorKpiTotal");
  const kpiAffectedSub = $("monitorKpiAffectedSub");
  const kpiSheets = $("monitorKpiSheets");
  const kpiRowsSub = $("monitorKpiRowsSub");
  const kpiInterval = $("monitorKpiInterval");
  const kpiNextRun = $("monitorKpiNextRun");
  const alertCenterFilterTabs = $("alertCenterFilterTabs");
  const alertCenterList = $("alertCenterList");
  const alertCenterUnreadCount = $("alertCenterUnreadCount");
  const alertCenterDismissedCount = $("alertCenterDismissedCount");
  const alertCenterAllCount = $("alertCenterAllCount");
  const alertCenterRestoreAllBtn = $("alertCenterRestoreAllBtn");
  const alertCenterClearAllBtn = $("alertCenterClearAllBtn");
  if (!runBtn || !statusEl || !summaryEl || !tableWrap) return;

  const DISMISSED_STORAGE_KEY = "ezviz_monitor_dismissed_alerts_v1";
  const TOAST_COLLAPSED_STORAGE_KEY = "ezviz_monitor_toast_collapsed_v1";

  let currentMonitor = null;
  let pollTimer = null;
  let statusLoading = false;
  let hoverCloseTimer = null;
  let inboxFilter = "unread";
  let toastCollapsed = loadToastCollapsed();
  let dismissedIds = loadDismissedIds();
  const poppedAlertIds = new Set();
  const visibleToastIds = [];

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(iso) {
    if (!iso) return "尚未执行";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso);
    return date.toLocaleString();
  }

  function formatShortTime(iso) {
    if (!iso) return "刚刚";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso);
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function loadDismissedIds() {
    try {
      const raw = window.localStorage?.getItem(DISMISSED_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      return new Set();
    }
  }

  function saveDismissedIds() {
    try {
      window.localStorage?.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([...dismissedIds]));
    } catch {}
  }

  function loadToastCollapsed() {
    try {
      return window.localStorage?.getItem(TOAST_COLLAPSED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function saveToastCollapsed(collapsed) {
    toastCollapsed = Boolean(collapsed);
    try {
      window.localStorage?.setItem(TOAST_COLLAPSED_STORAGE_KEY, toastCollapsed ? "1" : "0");
    } catch {}
  }

  function alertIdFor(item) {
    return [
      "launching-plan",
      item?.sheetTitle || "",
      item?.rowNumber || "",
      item?.product || "",
      item?.launchTime || "",
      item?.pageStatusDisplay || item?.pageStatus || ""
    ].join("::");
  }

  function getAllAlerts() {
    const issues = currentMonitor?.lastResult?.issues || [];
    return issues.map((item) => ({
      id: alertIdFor(item),
      item
    }));
  }

  function getActiveAlerts() {
    return getAllAlerts().filter((entry) => !dismissedIds.has(entry.id));
  }

  function getDismissedInCurrent() {
    return getAllAlerts().filter((entry) => dismissedIds.has(entry.id));
  }

  function setStatus(message, type) {
    statusEl.textContent = message;
    statusEl.classList.remove("ok", "warn");
    if (type) statusEl.classList.add(type);
  }

  function updateBadge(unreadCount, totalCount) {
    const count = Number(unreadCount) || 0;
    const badgeText = count > 99 ? "99+" : String(count);
    const title = count > 0
      ? `监测中心有 ${count} 条未处理提醒（共 ${totalCount} 条异常）`
      : "";

    if (alertBadge) {
      alertBadge.hidden = count <= 0;
      alertBadge.textContent = badgeText;
      alertBadge.title = title;
    }
    if (sidebarLaunchingBadge) {
      sidebarLaunchingBadge.hidden = count <= 0;
      sidebarLaunchingBadge.textContent = badgeText;
    }
    if (sidebarAlertCenterBadge) {
      sidebarAlertCenterBadge.hidden = count <= 0;
      sidebarAlertCenterBadge.textContent = badgeText;
    }
    if (navbarStatusPill && navbarMonitorStatusText) {
      const running = Boolean(currentMonitor?.running);
      const disconnected = currentMonitor && (!currentMonitor.googleConnected || !currentMonitor.sheetsConnected);
      navbarStatusPill.classList.toggle("is-alert", count > 0);
      navbarStatusPill.classList.toggle("is-warn", Boolean(disconnected));
      if (running) {
        navbarMonitorStatusText.textContent = "监测扫描中...";
      } else if (disconnected) {
        navbarMonitorStatusText.textContent = "待连接 Google Sheets";
      } else if (count > 0) {
        navbarMonitorStatusText.textContent = `${count} 条待处理告警`;
      } else {
        navbarMonitorStatusText.textContent = "监测运行正常";
      }
    }
  }

  function updateKpiCards() {
    const result = currentMonitor?.lastResult || null;
    const all = getAllAlerts();
    const active = getActiveAlerts();
    const dismissedCount = Math.max(0, all.length - active.length);

    if (kpiUnread) kpiUnread.textContent = result ? String(active.length) : "--";
    if (kpiUnreadCard) {
      kpiUnreadCard.classList.toggle("is-alert", active.length > 0);
      kpiUnreadCard.classList.toggle("is-ok", Boolean(result) && active.length === 0);
    }
    if (kpiUnreadSub) {
      if (!currentMonitor) kpiUnreadSub.textContent = "正在读取监测数据";
      else if (!currentMonitor.googleConnected || !currentMonitor.sheetsConnected) kpiUnreadSub.textContent = "请先完成 Google OAuth 授权";
      else if (!result) kpiUnreadSub.textContent = "尚未执行首次扫描";
      else if (active.length > 0) kpiUnreadSub.textContent = dismissedCount > 0 ? `已删除 ${dismissedCount} 条，可随时恢复` : "需尽快处理上线状态";
      else kpiUnreadSub.textContent = dismissedCount > 0 ? `全部提醒已处理（已删 ${dismissedCount} 条）` : "当前无待处理告警";
    }

    if (kpiTotal) kpiTotal.textContent = result ? String(result.issueCount || 0) : "--";
    if (kpiAffectedSub) {
      const affected = result?.affectedSheets || [];
      kpiAffectedSub.textContent = result
        ? (affected.length ? `涉及区域：${affected.join(" / ")}` : "涉及区域 0 个")
        : "等待监测结果";
    }

    if (kpiSheets) kpiSheets.textContent = result ? String(result.totalSheets || 0) : "--";
    if (kpiRowsSub) {
      kpiRowsSub.textContent = result
        ? `累计检查 ${result.totalRowsChecked || 0} 行数据`
        : "等待扫描区域工作表";
    }

    if (kpiInterval) {
      kpiInterval.textContent = `每 ${currentMonitor?.intervalDays || 7} 天`;
    }
    if (kpiNextRun) {
      kpiNextRun.textContent = currentMonitor?.nextRunAt
        ? `下次：${formatShortTime(currentMonitor.nextRunAt)}`
        : "每周自动执行";
    }
  }

  function renderAlertCenter() {
    if (!alertCenterList) return;
    const all = getAllAlerts();
    const active = getActiveAlerts();
    const dismissed = getDismissedInCurrent();

    if (alertCenterUnreadCount) alertCenterUnreadCount.textContent = String(active.length);
    if (alertCenterDismissedCount) alertCenterDismissedCount.textContent = String(dismissed.length);
    if (alertCenterAllCount) alertCenterAllCount.textContent = String(all.length);
    if (alertCenterClearAllBtn) alertCenterClearAllBtn.hidden = active.length === 0;
    if (alertCenterRestoreAllBtn) {
      alertCenterRestoreAllBtn.hidden = dismissed.length === 0;
      alertCenterRestoreAllBtn.textContent = `恢复全部已删（${dismissed.length}）`;
    }

    if (!currentMonitor) {
      alertCenterList.innerHTML = '<div class="monitor-placeholder">正在读取监测消息...</div>';
      return;
    }
    if (!currentMonitor.googleConnected || !currentMonitor.sheetsConnected) {
      alertCenterList.innerHTML = '<div class="monitor-placeholder">Google Sheets 尚未授权连接，请从左侧切换至“Google 数据源连接”完成授权。</div>';
      return;
    }

    const entries = inboxFilter === "unread"
      ? active
      : inboxFilter === "dismissed"
        ? dismissed
        : all;

    if (!entries.length) {
      const emptyMsg = inboxFilter === "unread"
        ? (dismissed.length ? `暂无未读告警（已删除 ${dismissed.length} 条，可切换至“已删除”查看或恢复）。` : "当前暂无未读告警，所有计划上线产品状态正常。")
        : inboxFilter === "dismissed"
          ? "暂无已删除的告警消息。"
          : "本期监测未发现异常记录。";
      alertCenterList.innerHTML = `<div class="monitor-ok-box">${emptyMsg}</div>`;
      return;
    }

    const checkedAt = formatShortTime(currentMonitor?.lastFinishedAt);
    alertCenterList.innerHTML = entries.map(({ id, item }) => {
      const isDismissed = dismissedIds.has(id);
      const launchLabel = item.launchTimeBlank ? "未填写" : item.launchTime;
      const pageLabel = item.pageStatusDisplay || item.pageStatus || "未上线";
      return `
        <div class="monitor-inbox-item ${isDismissed ? "is-dismissed" : ""}" data-alert-id="${escapeHtml(id)}">
          <div class="monitor-inbox-status-bar" aria-hidden="true"></div>
          <div class="monitor-inbox-main">
            <div class="monitor-inbox-top">
              <span class="diff-badge ${isDismissed ? "is-muted" : "is-error"}">${escapeHtml(item.sheetTitle)}</span>
              <strong class="monitor-inbox-product">${escapeHtml(item.product)}</strong>
              <span class="monitor-popover-row">第 ${escapeHtml(item.rowNumber)} 行</span>
              <span class="diff-badge ${isDismissed ? "is-muted" : "is-warn"}">${isDismissed ? "已删除提醒" : "未读告警"}</span>
              <span class="monitor-inbox-time">检测于 ${escapeHtml(checkedAt)}</span>
            </div>
            <div class="monitor-inbox-desc">
              Launch / Delivery time：<strong>${escapeHtml(launchLabel)}</strong> · Translation Returned：<strong>${escapeHtml(item.translationReturned)}</strong> · Page Status：<strong>${escapeHtml(pageLabel)}</strong>
            </div>
            <div class="monitor-inbox-actions">
              <a class="monitor-row-link" href="${escapeHtml(item.sheetUrl)}" target="_blank" rel="noopener noreferrer">定位 Google 表格该行 ↗</a>
              <button type="button" class="monitor-inline-link" data-action="open-monitor">查看监测明细表</button>
              ${isDismissed
                ? `<button type="button" class="monitor-inline-link" data-action="restore-one" data-alert-id="${escapeHtml(id)}">恢复提醒</button>`
                : `<button type="button" class="monitor-inline-link danger" data-action="dismiss-alert" data-alert-id="${escapeHtml(id)}">删除此消息</button>`}
            </div>
          </div>
          ${isDismissed
            ? ""
            : `<button type="button" class="monitor-dismiss-btn" data-action="dismiss-alert" data-alert-id="${escapeHtml(id)}" title="删除此条消息" aria-label="删除此条消息">×</button>`}
        </div>
      `;
    }).join("");
  }

  function updateRestoreButtons() {
    const dismissedCount = getDismissedInCurrent().length;
    if (restoreAlertsBtn) {
      restoreAlertsBtn.hidden = dismissedCount <= 0;
      restoreAlertsBtn.textContent = `恢复已删提醒（${dismissedCount}）`;
    }
    if (popoverRestoreBtn) {
      popoverRestoreBtn.hidden = dismissedCount <= 0;
      popoverRestoreBtn.textContent = `恢复已删(${dismissedCount})`;
    }
  }

  function openMonitorCenter(tabId = "tab-monitor") {
    closeHoverPopover();
    if (window.ezvizConsole?.openMonitorTab) {
      window.ezvizConsole.openMonitorTab(tabId);
      return;
    }
    if (monitorBtn && monitorBtn.getAttribute("aria-pressed") !== "true") {
      monitorBtn.click();
    }
  }

  function openHoverPopover() {
    if (!hoverPopover) return;
    if (hoverCloseTimer) {
      window.clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    }
    renderHoverPopover();
    hoverPopover.hidden = false;
    monitorBtn?.setAttribute("aria-expanded", "true");
  }

  function closeHoverPopover(immediate = true) {
    if (!hoverPopover) return;
    if (hoverCloseTimer) {
      window.clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    }
    if (immediate) {
      hoverPopover.hidden = true;
      monitorBtn?.setAttribute("aria-expanded", "false");
      return;
    }
    hoverCloseTimer = window.setTimeout(() => {
      hoverPopover.hidden = true;
      monitorBtn?.setAttribute("aria-expanded", "false");
      hoverCloseTimer = null;
    }, 180);
  }

  function renderHoverPopover() {
    if (!hoverPopover || !popoverList) return;
    const active = getActiveAlerts();
    const dismissed = getDismissedInCurrent();
    if (popoverCount) {
      popoverCount.textContent = String(active.length);
      popoverCount.classList.toggle("is-zero", active.length === 0);
    }
    if (popoverClearBtn) popoverClearBtn.hidden = active.length === 0;
    updateRestoreButtons();
    if (popoverMeta) {
      popoverMeta.textContent = currentMonitor?.lastFinishedAt
        ? `上次监测：${formatShortTime(currentMonitor.lastFinishedAt)}`
        : "每周自动监测";
    }

    if (!currentMonitor) {
      popoverList.innerHTML = '<div class="monitor-popover-empty">正在读取监测消息...</div>';
      return;
    }
    if (!currentMonitor.googleConnected || !currentMonitor.sheetsConnected) {
      popoverList.innerHTML = '<div class="monitor-popover-empty">Google Sheets 尚未授权连接，点击下方进入监测中心查看。</div>';
      return;
    }
    if (!active.length) {
      popoverList.innerHTML = dismissed.length
        ? `<div class="monitor-popover-empty">暂无未读提醒（已删除 ${dismissed.length} 条，可点右上角恢复）。</div>`
        : '<div class="monitor-popover-empty">暂无异常提醒，所有计划上线产品状态正常。</div>';
      return;
    }

    popoverList.innerHTML = active.map(({ id, item }) => {
      const launchLabel = item.launchTimeBlank ? "未填写" : item.launchTime;
      const pageLabel = item.pageStatusDisplay || item.pageStatus || "未上线";
      return `
        <div class="monitor-popover-item" data-alert-id="${escapeHtml(id)}">
          <div class="monitor-popover-item-main">
            <div class="monitor-popover-item-top">
              <span class="diff-badge is-error">${escapeHtml(item.sheetTitle)}</span>
              <strong class="monitor-popover-product">${escapeHtml(item.product)}</strong>
              <span class="monitor-popover-row">第 ${escapeHtml(item.rowNumber)} 行</span>
            </div>
            <div class="monitor-popover-item-sub">
              Launch: ${escapeHtml(launchLabel)} · 翻译已返还 · ${escapeHtml(pageLabel)}
            </div>
            <div class="monitor-popover-item-links">
              <a class="monitor-row-link" href="${escapeHtml(item.sheetUrl)}" target="_blank" rel="noopener noreferrer">定位表格 ↗</a>
              <button type="button" class="monitor-inline-link" data-action="open-monitor">查看详情</button>
            </div>
          </div>
          <button type="button" class="monitor-dismiss-btn" data-action="dismiss-alert" data-alert-id="${escapeHtml(id)}" title="删除此条消息" aria-label="删除此条消息">×</button>
        </div>
      `;
    }).join("");
  }

  function renderToastStack() {
    if (!toastStack) return;
    const activeById = new Map(getActiveAlerts().map((entry) => [entry.id, entry]));

    // Prune any toast IDs that were dismissed or no longer exist
    for (let i = visibleToastIds.length - 1; i >= 0; i -= 1) {
      if (!activeById.has(visibleToastIds[i])) {
        visibleToastIds.splice(i, 1);
      }
    }

    if (!visibleToastIds.length) {
      toastStack.innerHTML = "";
      return;
    }

    const totalVisible = visibleToastIds.length;
    const checkedAt = formatShortTime(currentMonitor?.lastFinishedAt);
    const firstEntry = activeById.get(visibleToastIds[0]);

    if (toastCollapsed) {
      const firstItem = firstEntry?.item;
      const previewText = firstItem
        ? `${firstItem.sheetTitle} · ${firstItem.product}（第 ${firstItem.rowNumber} 行）${totalVisible > 1 ? ` 等 ${totalVisible} 条未读` : ""}`
        : `共 ${totalVisible} 条未读监测提醒`;
      toastStack.innerHTML = `
        <div class="monitor-toast-collapsed" role="status">
          <div class="monitor-toast-collapsed-top">
            <button type="button" class="monitor-toast-collapsed-trigger" data-action="toggle-toast-collapse" aria-expanded="false">
              <span class="monitor-toast-dot" aria-hidden="true"></span>
              <span class="monitor-toast-source">监测中心提醒</span>
              <span class="monitor-popover-count">${totalVisible}</span>
            </button>
            <div class="monitor-toast-header-actions">
              <button type="button" class="monitor-inline-link" data-action="toggle-toast-collapse">展开 ▾</button>
              <button type="button" class="monitor-inline-link" data-action="open-alert-center">查看</button>
              <button type="button" class="monitor-inline-link danger" data-action="dismiss-all">全部删除</button>
            </div>
          </div>
          <button type="button" class="monitor-toast-collapsed-preview" data-action="toggle-toast-collapse">
            ${escapeHtml(previewText)}
          </button>
        </div>
      `;
      return;
    }

    const headerBarHtml = `
      <div class="monitor-toast-header-bar">
        <div class="monitor-toast-header-title">
          <span class="monitor-toast-dot" aria-hidden="true"></span>
          <span>监测中心提醒</span>
          <span class="monitor-popover-count">${totalVisible}</span>
        </div>
        <div class="monitor-toast-header-actions">
          <button type="button" class="monitor-inline-link" data-action="toggle-toast-collapse" aria-expanded="true">收起 ▴</button>
          <button type="button" class="monitor-inline-link" data-action="open-alert-center">全部查看</button>
          <button type="button" class="monitor-inline-link danger" data-action="dismiss-all">全部删除</button>
        </div>
      </div>
    `;

    const cardsHtml = visibleToastIds.map((id) => {
      const entry = activeById.get(id);
      if (!entry) return "";
      const { item } = entry;
      const launchLabel = item.launchTimeBlank ? "未填写" : item.launchTime;
      const pageLabel = item.pageStatusDisplay || item.pageStatus || "未上线";
      return `
        <div class="monitor-toast" role="status" data-alert-id="${escapeHtml(id)}">
          <div class="monitor-toast-head">
            <span class="monitor-toast-dot" aria-hidden="true"></span>
            <span class="monitor-toast-source">监测中心 · 上线计划异常</span>
            <span class="monitor-toast-time">${escapeHtml(checkedAt)}</span>
            <button type="button" class="monitor-dismiss-btn" data-action="dismiss-alert" data-alert-id="${escapeHtml(id)}" title="删除此条消息" aria-label="删除此条消息">×</button>
          </div>
          <div class="monitor-toast-body">
            <div class="monitor-toast-title">
              <span class="diff-badge is-error">${escapeHtml(item.sheetTitle)}</span>
              <strong>${escapeHtml(item.product)}</strong>
              <span class="monitor-popover-row">第 ${escapeHtml(item.rowNumber)} 行</span>
            </div>
            <div class="monitor-toast-desc">
              翻译已返还（${escapeHtml(item.translationReturned)}），但状态为 <strong>${escapeHtml(pageLabel)}</strong> · Launch: ${escapeHtml(launchLabel)}
            </div>
          </div>
          <div class="monitor-toast-actions">
            <button type="button" class="monitor-toast-btn primary" data-action="open-monitor">查看详情</button>
            <a class="monitor-toast-btn" href="${escapeHtml(item.sheetUrl)}" target="_blank" rel="noopener noreferrer">定位表格 ↗</a>
            <button type="button" class="monitor-toast-btn subtle" data-action="dismiss-alert" data-alert-id="${escapeHtml(id)}">删除</button>
          </div>
        </div>
      `;
    }).join("");

    toastStack.innerHTML = `${headerBarHtml}<div class="monitor-toast-list">${cardsHtml}</div>`;
  }

  function enqueueNewToasts() {
    const active = getActiveAlerts();
    let added = false;
    active.forEach(({ id }) => {
      if (poppedAlertIds.has(id)) return;
      poppedAlertIds.add(id);
      if (!visibleToastIds.includes(id)) {
        visibleToastIds.push(id);
        added = true;
      }
    });
    if (added || visibleToastIds.length) {
      renderToastStack();
    }
  }

  function dismissAlert(id) {
    if (!id) return;
    dismissedIds.add(id);
    saveDismissedIds();
    const toastIdx = visibleToastIds.indexOf(id);
    if (toastIdx >= 0) visibleToastIds.splice(toastIdx, 1);
    syncNotificationsUi();
  }

  function dismissAllAlerts() {
    getActiveAlerts().forEach(({ id }) => dismissedIds.add(id));
    saveDismissedIds();
    visibleToastIds.length = 0;
    syncNotificationsUi();
  }

  function restoreAllAlerts() {
    getDismissedInCurrent().forEach(({ id }) => {
      dismissedIds.delete(id);
      poppedAlertIds.delete(id);
    });
    saveDismissedIds();
    enqueueNewToasts();
    syncNotificationsUi();
  }

  function syncNotificationsUi() {
    const all = getAllAlerts();
    const active = getActiveAlerts();
    updateBadge(active.length, all.length);
    updateRestoreButtons();
    updateKpiCards();
    renderHoverPopover();
    renderToastStack();
    renderAlertCenter();
    renderIssuesTable(currentMonitor?.lastResult || null);
  }

  function renderFilterOptions(result) {
    if (!sheetFilter) return;
    const prev = sheetFilter.value || "all";
    const affected = result?.affectedSheets || [];
    const options = [
      `<option value="all">全部异常（${result?.issueCount || 0}）</option>`,
      ...affected.map((name) => {
        const count = (result.issues || []).filter((item) => item.sheetTitle === name).length;
        return `<option value="${escapeHtml(name)}">${escapeHtml(name)}（${count}）</option>`;
      })
    ];
    sheetFilter.innerHTML = options.join("");
    sheetFilter.value = [...sheetFilter.options].some((opt) => opt.value === prev) ? prev : "all";
    sheetFilter.disabled = !affected.length;
  }

  function renderIssuesTable(result) {
    if (!result) {
      tableWrap.innerHTML = '<div class="monitor-placeholder">尚未执行监测，点击“立即监测”读取表格并检查异常。</div>';
      return;
    }
    const filterValue = sheetFilter?.value || "all";
    const allIssues = result.issues || [];
    const filtered = filterValue === "all"
      ? allIssues
      : allIssues.filter((item) => item.sheetTitle === filterValue);

    if (!allIssues.length) {
      tableWrap.innerHTML = '<div class="monitor-ok-box">本次监测未发现异常：所有已返还翻译且计划上市的产品均已上线。</div>';
      return;
    }
    if (!filtered.length) {
      tableWrap.innerHTML = '<div class="monitor-placeholder">当前筛选条件下无异常记录。</div>';
      return;
    }

    const rowsHtml = filtered.map((item) => {
      const id = alertIdFor(item);
      const isDismissed = dismissedIds.has(id);
      return `
        <tr class="${isDismissed ? "is-dismissed-row" : ""}">
          <td><span class="diff-badge is-error">${escapeHtml(item.sheetTitle)}</span></td>
          <td>${escapeHtml(item.rowNumber)}</td>
          <td><strong>${escapeHtml(item.product)}</strong></td>
          <td>${item.launchTimeBlank ? '<span class="monitor-muted">（未填写）</span>' : escapeHtml(item.launchTime)}</td>
          <td><span class="diff-badge is-ok">${escapeHtml(item.translationReturned)}</span></td>
          <td><span class="diff-badge is-warn">${escapeHtml(item.pageStatusDisplay || item.pageStatus || "未上线")}</span></td>
          <td><a class="monitor-row-link" href="${escapeHtml(item.sheetUrl)}" target="_blank" rel="noopener noreferrer">定位该行 ↗</a></td>
          <td>
            ${isDismissed
              ? `<button type="button" class="monitor-inline-link" data-action="restore-one" data-alert-id="${escapeHtml(id)}">恢复提醒</button>`
              : `<button type="button" class="monitor-inline-link danger" data-action="dismiss-alert" data-alert-id="${escapeHtml(id)}">删除提醒</button>`}
          </td>
        </tr>
      `;
    }).join("");

    tableWrap.innerHTML = `
      <div class="monitor-table-scroll">
        <table class="monitor-table">
          <thead>
            <tr>
              <th>区域</th>
              <th>行号</th>
              <th>产品名称</th>
              <th>Launch / Delivery time</th>
              <th>Translation Returned</th>
              <th>Page Status</th>
              <th>定位</th>
              <th>提醒状态</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderScannedSheets(result) {
    if (!sheetsWrap) return;
    const sheets = result?.scannedSheets || [];
    if (!sheets.length) {
      sheetsWrap.innerHTML = "";
      return;
    }
    const items = sheets.map((sheet) => {
      const cls = sheet.issueCount > 0 ? "is-error" : "is-muted";
      return `<a class="diff-chip ${cls} monitor-sheet-chip" href="${escapeHtml(sheet.sheetUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(sheet.sheetTitle)}：${sheet.issueCount > 0 ? `${sheet.issueCount} 异常` : "正常"}（${sheet.rowCount}行）</a>`;
    }).join("");
    sheetsWrap.innerHTML = `
      <details class="monitor-sheets-details">
        <summary>查看已扫描的 ${sheets.length} 个区域工作表明细</summary>
        <div class="monitor-sheets-grid">${items}</div>
      </details>
    `;
  }

  function renderMonitor(monitor) {
    currentMonitor = monitor;
    if (!monitor) return;
    if (sheetLink && monitor.spreadsheetUrl) sheetLink.href = monitor.spreadsheetUrl;
    if (downloadBtn) downloadBtn.disabled = !monitor.lastReportPath;

    const result = monitor.lastResult;
    const issueCount = result ? Number(result.issueCount || 0) : 0;
    const activeCount = getActiveAlerts().length;
    updateBadge(activeCount, issueCount);
    updateRestoreButtons();

    const sourceLabel = monitor.lastSource === "schedule"
      ? "每周定时自动"
      : monitor.lastSource === "manual"
        ? "手动触发"
        : "";
    const chips = [
      `<span class="diff-chip is-muted">周期：每 ${escapeHtml(monitor.intervalDays || 7)} 天自动监测</span>`,
      `<span class="diff-chip is-muted">上次更新：${escapeHtml(formatTime(monitor.lastFinishedAt))}${sourceLabel ? `（${sourceLabel}）` : ""}</span>`,
      `<span class="diff-chip is-muted">下次自动监测：${escapeHtml(formatTime(monitor.nextRunAt))}</span>`
    ];
    if (result) {
      chips.push(`<span class="diff-chip is-muted">已扫描区域：${escapeHtml(result.totalSheets)} 个</span>`);
      chips.push(`<span class="diff-chip ${issueCount > 0 ? "is-error" : "is-ok"}">异常数：${escapeHtml(issueCount)} 条</span>`);
      if (issueCount > 0 && activeCount !== issueCount) {
        chips.push(`<span class="diff-chip is-warn">未读提醒：${escapeHtml(activeCount)} 条</span>`);
      }
    }
    summaryEl.innerHTML = chips.join("");

    if (!monitor.googleConnected || !monitor.sheetsConnected) {
      setStatus("Google Sheets 尚未授权连接，请先前往“GA4 / GSC 数据连接”完成 Google OAuth 授权。", "warn");
    } else if (monitor.running) {
      setStatus("正在读取 Google 表格并监测各区域上线状态...");
    } else if (monitor.lastStatus === "failed") {
      setStatus(`上次监测失败：${monitor.lastError || "未知错误"}`, "warn");
    } else if (result) {
      if (issueCount > 0) {
        setStatus(`监测完成：发现 ${issueCount} 条异常记录（涉及区域：${(result.affectedSheets || []).join("、")}）。`, "warn");
      } else {
        setStatus(`监测完成：已扫描 ${result.totalSheets} 个区域共 ${result.totalRowsChecked} 行，未发现异常。`, "ok");
      }
    } else {
      setStatus("定时监测已启用（每周一次），可点击“立即监测”马上检查当前表格状态。");
    }

    renderFilterOptions(result);
    renderIssuesTable(result);
    renderScannedSheets(result);
    updateKpiCards();
    renderHoverPopover();
    renderAlertCenter();
    enqueueNewToasts();
  }

  function scheduleNextPoll(monitor) {
    if (pollTimer) window.clearTimeout(pollTimer);
    const delayMs = monitor?.running ? 3000 : 60000;
    pollTimer = window.setTimeout(() => {
      if (!document.hidden) loadStatus({ silent: true });
      else scheduleNextPoll(currentMonitor);
    }, delayMs);
  }

  async function loadStatus(options = {}) {
    if (statusLoading) return;
    statusLoading = true;
    try {
      const response = await fetch("/api/monitor/launching-plan/status", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "读取监测状态失败");
      renderMonitor(payload.monitor);
      scheduleNextPoll(payload.monitor);
    } catch (error) {
      if (!options.silent) {
        setStatus(`读取上线计划表监测状态失败：${error?.message || String(error)}`, "warn");
      }
      scheduleNextPoll(currentMonitor);
    } finally {
      statusLoading = false;
    }
  }

  function handleNotificationAction(event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    const alertId = target.dataset.alertId;
    if (action === "dismiss-alert") {
      event.preventDefault();
      event.stopPropagation();
      dismissAlert(alertId);
    } else if (action === "dismiss-all") {
      event.preventDefault();
      event.stopPropagation();
      dismissAllAlerts();
    } else if (action === "restore-one" && alertId) {
      event.preventDefault();
      event.stopPropagation();
      dismissedIds.delete(alertId);
      poppedAlertIds.delete(alertId);
      saveDismissedIds();
      enqueueNewToasts();
      syncNotificationsUi();
    } else if (action === "open-monitor") {
      event.preventDefault();
      event.stopPropagation();
      openMonitorCenter("tab-monitor");
    } else if (action === "open-alert-center") {
      event.preventDefault();
      event.stopPropagation();
      openMonitorCenter("tab-monitor-alerts");
    } else if (action === "toggle-toast-collapse") {
      event.preventDefault();
      event.stopPropagation();
      saveToastCollapsed(!toastCollapsed);
      renderToastStack();
    }
  }

  hoverPopover?.addEventListener("click", handleNotificationAction);
  toastStack?.addEventListener("click", handleNotificationAction);
  alertCenterList?.addEventListener("click", handleNotificationAction);
  tableWrap.addEventListener("click", handleNotificationAction);

  alertCenterFilterTabs?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-inbox-filter]");
    if (!btn) return;
    inboxFilter = btn.dataset.inboxFilter || "unread";
    alertCenterFilterTabs.querySelectorAll("[data-inbox-filter]").forEach((tab) => {
      const active = tab === btn;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    renderAlertCenter();
  });
  alertCenterClearAllBtn?.addEventListener("click", () => dismissAllAlerts());
  alertCenterRestoreAllBtn?.addEventListener("click", () => restoreAllAlerts());
  navbarStatusPill?.addEventListener("click", () => {
    openMonitorCenter(getActiveAlerts().length > 0 ? "tab-monitor-alerts" : "tab-monitor");
  });

  popoverClearBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    dismissAllAlerts();
  });
  popoverRestoreBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    restoreAllAlerts();
  });
  restoreAlertsBtn?.addEventListener("click", () => {
    restoreAllAlerts();
  });
  popoverOpenBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    openMonitorCenter();
  });

  if (monitorNavWrap && hoverPopover) {
    monitorNavWrap.addEventListener("mouseenter", () => openHoverPopover());
    monitorNavWrap.addEventListener("mouseleave", () => closeHoverPopover(false));
    monitorNavWrap.addEventListener("focusin", () => openHoverPopover());
    monitorNavWrap.addEventListener("focusout", (event) => {
      if (!monitorNavWrap.contains(event.relatedTarget)) closeHoverPopover(true);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !hoverPopover.hidden) closeHoverPopover(true);
    });
    document.addEventListener("click", (event) => {
      if (!hoverPopover.hidden && !monitorNavWrap.contains(event.target)) closeHoverPopover(true);
    });
  }

  runBtn.addEventListener("click", async () => {
    runBtn.disabled = true;
    setStatus("正在读取 Google 表格全部区域工作表，请稍候...");
    try {
      const response = await fetch("/api/monitor/launching-plan/run", { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (payload.monitor) renderMonitor(payload.monitor);
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || `监测请求失败 (${response.status})`);
      }
    } catch (error) {
      setStatus(`监测失败：${error?.message || String(error)}`, "warn");
    } finally {
      runBtn.disabled = false;
    }
  });

  if (downloadBtn) {
    downloadBtn.addEventListener("click", () => {
      if (!currentMonitor?.lastReportPath) return;
      window.location.href = "/api/monitor/launching-plan/report";
    });
  }

  if (sheetFilter) {
    sheetFilter.addEventListener("change", () => {
      renderIssuesTable(currentMonitor?.lastResult || null);
    });
  }

  monitorBtn?.addEventListener("click", () => {
    closeHoverPopover(true);
    loadStatus();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadStatus({ silent: true });
  });

  loadStatus();
})();
