import { groupMetrics } from "./data.js";
import { icon, time } from "./ui.js";
import { quotaPeek, topbarQuota, topbarQuotaTitle } from "./quota-view.js";

export function createConsoleToolbar(container, { routePrefix = "/monitor/", onSync }) {
  const quotaHref = routePrefix + "#quota";
  container.innerHTML = [
    '<div class="console-toolbar">',
    '<div class="quota-peek">',
    '<a class="top-quota" href="' + quotaHref + '" aria-label="AI 额度概览"></a>',
    '<div class="quota-panel" aria-label="AI 额度详情"></div>',
    '</div>',
    '<time class="console-clock">' + icon("CalendarDays", 15) + '<span></span><b></b></time>',
    '<div class="console-toolbar-actions">',
    '<button type="button" class="console-icon-btn" aria-label="同步面板数据" title="同步面板数据">' + icon("RefreshCw", 16) + '</button>',
    '<a class="console-icon-btn console-bell" href="' + routePrefix + '#alerts" aria-label="告警中心" title="告警中心">' + icon("Bell", 17) + '</a>',
    '</div>',
    '<span class="console-sync-feedback" role="status"></span>',
    '</div>',
  ].join("");

  const quotaLink = container.querySelector(".top-quota");
  const quotaPanel = container.querySelector(".quota-panel");
  const clock = container.querySelector(".console-clock");
  const clockDate = clock.querySelector("span");
  const clockTime = clock.querySelector("b");
  const sync = container.querySelector("button");
  const bell = container.querySelector(".console-bell");
  const feedback = container.querySelector(".console-sync-feedback");
  sync.addEventListener("click", onSync);

  function setQuota(quota, active = false) {
    quotaLink.innerHTML = topbarQuota(quota);
    const label = topbarQuotaTitle(quota);
    quotaLink.setAttribute("aria-label", "AI 额度概览，" + label.replaceAll("\n", "；"));
    quotaPanel.innerHTML = quotaPeek(quota, quotaHref);
    quotaLink.classList.toggle("active", active);
    quotaLink.classList.toggle("has-low", groupMetrics(quota).some((group) => group.rows.some((row) => row.low)));
  }

  function setAlertCount(count) {
    bell.classList.toggle("has-alert", count > 0);
    const label = count > 0 ? "告警中心，" + count + " 条待处理告警" : "告警中心";
    bell.setAttribute("aria-label", label);
    bell.title = label;
  }

  function setSyncing(active, message = "") {
    sync.disabled = active;
    sync.setAttribute("aria-busy", String(active));
    feedback.textContent = active ? "正在同步面板数据" : message;
  }

  function tick(now = new Date()) {
    clock.dateTime = now.toISOString();
    clockDate.textContent = time(now, true).slice(0, 10);
    clockTime.textContent = now.toTimeString().slice(0, 8);
  }

  setQuota(null);
  tick();
  return { setQuota, setAlertCount, setSyncing, tick };
}
