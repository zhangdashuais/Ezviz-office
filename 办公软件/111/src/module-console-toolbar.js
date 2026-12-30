import { createConsoleToolbar } from "/monitor/console-toolbar.js";
import { archiveKey, collectAlerts, read, request, sources } from "/monitor/data.js";

const state = {};
const toolbar = createConsoleToolbar(document.getElementById("consoleToolbar"), { onSync: () => sync(true) });
const summarySources = ["cloud", "quota", "plan", "health", "analytics", "system"];
let syncing = false;
let lastSync = 0;
let priorMinute = -1;

function renderSummary() {
  toolbar.setQuota(state.quota);
  const archived = new Set(read(archiveKey, []));
  const count = collectAlerts({ ...state, archived }).filter((alert) => !alert.archived).length;
  toolbar.setAlertCount(count);
  const badge = document.getElementById("monitorAlertBadge");
  badge.hidden = !count;
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.title = count + " 条待处理告警";
}

async function sync(manual = false) {
  if (syncing) return;
  syncing = true;
  toolbar.setSyncing(true);
  if (manual) {
    window.dispatchEvent(new Event("console-monitor-sync"));
  }
  const results = await Promise.allSettled(summarySources.map(async (key) => {
    const [url, field] = sources[key];
    state[key] = (await request(url))[field];
  }));
  lastSync = Date.now();
  syncing = false;
  toolbar.setSyncing(false, manual
    ? (results.every((result) => result.status === "fulfilled") ? "面板数据已同步" : "部分监测数据同步失败")
    : "");
  renderSummary();
}

window.addEventListener("storage", (event) => {
  if (event.key === archiveKey) renderSummary();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) sync();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) sync();
});

sync();
setInterval(() => {
  if (document.hidden) return;
  toolbar.tick();
  const now = Date.now();
  const minute = Math.floor(now / 60000);
  if (minute !== priorMinute) {
    priorMinute = minute;
    renderSummary();
  }
  if (now - lastSync >= Number(read("monitor.sync", 30)) * 1000) sync();
}, 1000);
