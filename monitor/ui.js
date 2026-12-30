// HTML renderers accept markup only from other renderers. Escape all API text.
export const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );

export const icon = (name, size = 18) =>
  `<svg class="icon" width="${size}" height="${size}" aria-hidden="true"><use href="/monitor/icons.svg#${name}"/></svg>`;

export function action(id, label, glyph, style = "btn", disabled = false, extra = "") {
  return `<button class="${style}" data-action="${id}" ${disabled ? "disabled" : ""} ${extra}>
    ${glyph ? icon(glyph, 16) : ""}${escape(label)}</button>`;
}

export function external(url, label, style = "link") {
  if (!/^https?:\/\//i.test(url)) return escape(label);
  return `<a class="${style}" href="${escape(url)}" rel="noopener noreferrer" target="_blank">${escape(label)}${icon("ArrowUpRight", 15)}</a>`;
}

export const more = (page, label = "查看详情") =>
  `<a class="link" href="#${page}">${label}${icon("ArrowRight", 15)}</a>`;
export const pill = (label, tone = "") => `<span class="pill ${tone}">${escape(label)}</span>`;
export const empty = (message) => `<div class="empty">${icon("ListChecks", 24)}${escape(message)}</div>`;
export const warning = (message) =>
  message ? `<div class="warning">${icon("CircleAlert", 16)}${escape(message)}</div>` : "";
export const block = (title, body, right = "") => `<section class="card block">
  <div class="block-head"><h2>${title}</h2><div class="actions">${right}</div></div>${body}</section>`;
export const table = (headers, rows) => `<div class="scroll"><table>
  <thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((row) => `<tr>${row.map((cell, i) => `<td data-label="${escape(headers[i])}">${cell}</td>`).join("")}</tr>`).join("")}</tbody>
  </table></div>`;

export function time(value, year = false) {
  const d = new Date(value);
  if (!value || isNaN(d)) return "—";
  const pad = (n) => String(n).padStart(2, "0");
  return (
    (year ? d.getFullYear() + "/" : "") +
    `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}
export const remaining = (date) => {
  if (!date) return "未提供重置时间";
  const m = Math.ceil((Date.parse(date) - Date.now()) / 60000);
  if (m <= 0) return "已到期，待查询";
  const h = Math.floor(m / 60);
  return (
    (h >= 24 ? `${Math.floor(h / 24)} 天 ${h % 24} 小时` : `${h ? h + " 小时 " : ""}${m % 60} 分钟`) +
    "后重置"
  );
};

export const pages = {
  overview: ["LayoutDashboard", "监测总览"],
  alerts: ["Bell", "告警中心"],
  cloud: ["Cloud", "Windy 云端待办"],
  products: ["SearchCheck", "产品详情页 TDK"],
  health: ["ShieldCheck", "站点与 SEO"],
  google: ["Gauge", "GA4 / GSC 看板"],
  analytics: ["TrendingDown", "GA4 / GSC 预警"],
  quota: ["Cpu", "AI 额度"],
  plan: ["FileSpreadsheet", "上线计划（本地备查）"],
  system: ["HeartPulse", "心跳与凭证"],
};

const navigationGroups = [
  ["概览", ["overview", "alerts"]],
  ["云端监测联动", ["cloud"]],
  ["后台整改监测", ["products", "health", "google", "analytics"]],
  ["本机与备查", ["quota", "plan", "system"]],
];

export function navigation(page, count) {
  return navigationGroups.map(([heading, ids]) => {
    const links = ids.map((id) => {
      const [glyph, title] = pages[id];
      const current = id === page ? 'aria-current="page"' : "";
      const badge = id === "alerts" && count ? `<span class="sidebar-count-badge">${count}</span>` : "";
      return `<a class="nav-item" href="#${id}" ${current}>${icon(glyph, 16)}<span class="nav-item-label">${title}</span>${badge}</a>`;
    }).join("");
    return `<div class="nav-group"><div class="nav-label">${heading}</div><div class="nav-items-wrapper">${links}</div></div>`;
  }).join("");
}
