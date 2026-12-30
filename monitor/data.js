import { buildLocalFixAction } from "./workbench-links.js";

export const api = {
  sheets: "/api/monitor/alert-sheets",
  aiDiagnosis: "/api/monitor/ai-diagnosis",
  cloud: "/api/monitor/windy-cloud",
  live: "/api/monitor/category-live-sync",
  plan: "/api/monitor/launching-plan",
  quota: "/api/monitor/quota",
  health: "/api/monitor/site-health-seo",
  analytics: "/api/monitor/ga4-gsc-anomaly",
  system: "/api/monitor/system-health",
  notifications: "/api/monitor/notifications",
};

export async function request(path, data) {
  const options =
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        };
  const res = await fetch(path, {
    ...options,
    signal: AbortSignal.timeout(data === undefined ? 15000 : 900000),
  });
  const result = await res.json();
  if (!res.ok || !result.ok) throw Object.assign(new Error(result.error || "请求失败"), { code: result.code });
  return result;
}

export const sources = {
  cloud: [api.cloud + "/status", "cloud", "Windy 云端待办"],
  live: [api.live + "/status", "sync", "Live 巡查"],
  plan: [api.plan + "/status", "monitor", "上线计划"],
  quota: [api.quota, "quota", "AI 额度"],
  health: [api.health + "/status", "monitor", "站点与 SEO"],
  analytics: [api.analytics + "/status", "monitor", "GA4/GSC 预警"],
  system: [api.system, "health", "服务心跳"],
  notifications: [api.notifications + "/status", "notifications", "桌面通知"],
};

export function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export const archiveKey = "ezviz_monitor_dismissed_alerts_v1";
export const threshold = 20;

export function groupMetrics(quota) {
  const groups = new Map();
  for (const source of quota?.sources || []) {
    for (const row of source.metrics) {
      const parts = row.name.split(/\s*·\s*/);
      const window = parts.pop();
      const name = parts.join(" · ") || source.name;
      if (!groups.has(name)) groups.set(name, { name, source, rows: [] });
      const expired = Boolean(row.reset && Date.parse(row.reset) <= Date.now());
      groups.get(name).rows.push({
        ...row,
        window,
        expired,
        low: !expired && row.percent != null && row.percent <= threshold,
      });
    }
  }
  for (const group of groups.values())
    group.rows.sort((a, b) => Number(a.window === "每周") - Number(b.window === "每周"));
  return [...groups.values()];
}

export function planId(item) {
  return [
    "launching-plan",
    item.sheetTitle,
    item.rowNumber,
    item.product,
    item.launchTime,
    item.pageStatusDisplay || item.pageStatus,
  ].join("::");
}

export function collectAlerts(state) {
  const { plan, cloud, quota, health, analytics, system } = state;
  const alerts = (plan?.lastResult?.issues || []).map((item) => ({
    id: planId(item),
    syncSheet: true,
    page: "plan",
    title: `${item.product} 页面未上线`,
    tag: item.sheetTitle,
    detail: `${item.sheetTitle} · 第 ${item.rowNumber} 行 · 上线时间 ${item.launchTime || "未填写"} · 翻译已返还 · ${item.pageStatusDisplay}`,
    url: item.sheetUrl,
    link: "定位表格",
    fixAction: buildLocalFixAction("plan", item),
  }));
  for (const item of cloud?.lastResult?.alerts || []) {
    alerts.push({
      id: item.id,
      page: "cloud",
      cloudKind: item.kind || "",
      site: item.site || "",
      siteCode: item.siteCode || "",
      canDiagnose: item.kind === "analytics",
      severity: item.severity || "medium",
      title: item.title,
      tag: [item.taskTitle, item.site].filter(Boolean).join(" · "),
      detail: item.detail || `${item.taskTitle}（Windy Lite 云端发现）`,
      url: item.url || item.taskUrl,
      link: item.url ? "打开源链接" : "查看 Windy",
      fixAction: item.fixAction || null,
    });
  }
  for (const item of plan?.lastResult?.reverseIssues || []) {
    alerts.push({
      id: `plan-rev::${item.sheetTitle}::${item.rowNumber}::${item.type}`,
      page: "plan",
      severity: item.severity,
      title: `${item.product} · ${item.label}`,
      tag: item.sheetTitle,
      detail: item.reason,
      url: item.sheetUrl,
      link: "定位表格",
    });
  }
  for (const item of health?.lastResult?.issues || []) {
    if (item.severity !== "high" && item.severity !== "medium") continue;
    alerts.push({
      id: item.id,
      page: item.category === "product-tdk" ? "products" : "health",
      severity: item.severity,
      title: `${item.siteName} · ${item.label}`,
      tag: item.category.toUpperCase(),
      detail: item.reason,
      url: item.url,
      link: item.grouped ? "查看示例产品" : "访问页面",
      fixAction: buildLocalFixAction(item.category === "product-tdk" ? "products" : "health", item),
    });
  }
  for (const item of analytics?.lastResult?.issues || []) {
    if (item.severity !== "high" && item.severity !== "medium") continue;
    alerts.push({
      id: item.id,
      page: "analytics",
      canDiagnose: true,
      site: item.scope || "",
      siteCode: /^[a-z]{2,5}$/i.test(String(item.scope || "")) ? String(item.scope).toLowerCase() : "",
      severity: item.severity,
      title: item.label,
      tag: String(item.source || "GA4").toUpperCase(),
      detail: item.reason,
      url: item.url,
      link: "查看页面",
      fixAction: buildLocalFixAction("analytics", item),
    });
  }
  for (const check of system?.checks || []) {
    if (check.status !== "error" && check.status !== "warn") continue;
    alerts.push({
      id: check.id,
      page: "system",
      severity: check.status === "error" ? "high" : "medium",
      title: `系统自检 · ${check.label}`,
      tag: check.status === "error" ? "异常" : "预警",
      detail: check.detail,
    });
  }
  for (const group of groupMetrics(quota)) {
    for (const row of group.rows.filter((r) => r.low)) {
      alerts.push({
        id: ["quota", group.name, row.window, row.reset || group.source.updated].join("::"),
        page: "quota",
        title: `${group.name} ${row.window}额度偏低`,
        tag: row.value,
        detail: `${group.source.name} · 剩余 ${row.value}，低于或等于 ${threshold}% 提醒线${group.source.error ? "（上次成功查询）" : ""}`,
      });
    }
  }
  for (const source of quota?.sources || []) {
    if (source.error && !source.uninstalled)
      alerts.push({
        id: "query:" + source.name + quota.at,
        page: "quota",
        title: source.name + " 查询失败",
        tag: "查询",
        detail: source.error,
      });
  }
  if (plan?.liveWarning)
    alerts.push({
      id: "live:" + plan.lastStartedAt,
      page: "plan",
      title: "Live 同步需要检查",
      tag: "Live",
      detail: plan.liveWarning,
    });
  if (plan?.lastError)
    alerts.push({
      id: "plan:" + plan.lastStartedAt,
      page: "plan",
      title: "上线计划读取失败",
      tag: "表格",
      detail: plan.lastError,
    });
  return alerts.map((item, index) => ({ ...item, index, archived: state.archived.has(item.id) }));
}

export function alertRoute(item) {
  return item.page || "alerts";
}
