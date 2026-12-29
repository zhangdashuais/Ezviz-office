import { escape as esc, icon, time } from "./ui.js";
import { groupMetrics } from "./data.js";

const logos = {
  Codex: ["openai", "mint"],
  Gemini: ["googlegemini", "purple"],
  "Claude / GPT": ["claude", "peach"],
};

export function quotaVisual(name) {
  return Object.hasOwn(logos, name) ? logos[name] : [null, "mint"];
}

const shortGroupNames = {
  Codex: "Codex",
  Gemini: "Gemini",
  "Claude / GPT": "Claude",
};

const groupOrder = ["Codex", "Gemini", "Claude / GPT"];

function orderedQuotaGroups(quota) {
  return groupMetrics(quota).sort((a, b) => {
    const ia = groupOrder.indexOf(a.name);
    const ib = groupOrder.indexOf(b.name);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

function shortWindowLabel(windowLabel) {
  if (windowLabel === "5 小时") return "5h";
  if (windowLabel === "每周") return "周";
  return windowLabel;
}

export function quotaEmptyMessage(quota) {
  if (!quota) return "正在读取额度状态…";
  if (quota.busy) return "正在查询额度…";
  if (!quota.available) return "未检测到可用的额度工具";
  if (quota.sources?.some((source) => source.error)) return "额度查询失败，请查看查询详情";
  if (quota.autoRefresh?.enabled && !quota.at) return "等待首次额度查询…";
  return "尚未查询额度，可在详情中查询";
}

export function topbarQuota(quota) {
  const groups = orderedQuotaGroups(quota);
  if (!groups.length) {
    return `<span class="tq-empty">${icon("Cpu", 14)}<span>AI 额度 · 待查询</span></span>`;
  }
  const visible = groups.slice(0, 3).map((group) => {
      const [logo] = quotaVisual(group.name);
      const logoImg = logo ? `<img width="14" height="14" alt="" src="/monitor/${logo}.svg">` : icon("Cpu", 14);
      const shortName = Object.hasOwn(shortGroupNames, group.name) ? shortGroupNames[group.name] : group.name;
      const vals = group.rows.slice(0, 2)
        .map((row) => {
          const cls = row.low ? "low" : row.expired ? "stale" : "ok";
          const display = row.percent != null ? `${Math.round(row.percent)}%` : row.value;
          return `<span class="tq-val ${cls}"><em>${esc(shortWindowLabel(row.window))}</em><b>${esc(display)}</b></span>`;
        })
        .join("");
      return `<span class="tq-item">${logoImg}<span class="tq-name">${esc(shortName)}</span><span class="tq-vals">${vals}</span></span>`;
    });
  if (groups.length > visible.length) {
    visible.push(`<span class="tq-more">+${groups.length - visible.length}</span>`);
  }
  return visible.join("");
}

export function topbarQuotaTitle(quota) {
  const groups = orderedQuotaGroups(quota);
  if (!groups.length) return quotaEmptyMessage(quota);
  const lines = groups.map((group) => {
    const detail = group.rows.map((row) => `${row.window} ${row.value}`).join(" / ");
    return `${group.name}：${detail}`;
  });
  if (quota?.at) lines.push(`更新于 ${time(quota.at, true)}`);
  lines.push("点击查看详情");
  return lines.join("\n");
}

export function quotaPeek(quota, href) {
  const groups = orderedQuotaGroups(quota);
  const head = `<div class="peek-head"><strong>AI 剩余额度</strong>${quota?.at ? `<small>更新于 ${time(quota.at)}</small>` : ""}</div>`;
  const body = groups.length
    ? groups
        .map(({ name, rows }) => {
          const [logo, color] = quotaVisual(name);
          return `<div class="peek-group ${color}">
            <div class="peek-name">${logo ? `<img width="16" height="16" alt="" src="/monitor/${logo}.svg">` : icon("Cpu", 16)}${esc(name)}</div>
            ${rows
              .filter((row) => row.percent != null)
              .map(
                (row) => `<div class="peek-row ${row.low ? "low" : ""} ${row.expired ? "stale" : ""}">
              <span>${esc(row.window)}${row.expired ? "（上次）" : ""}</span>
              <div class="track"><div style="width:${row.percent}%"></div></div>
              <b>${esc(row.value)}</b>
            </div>`,
              )
              .join("")}
          </div>`;
        })
        .join("")
    : `<p class="muted">${esc(quotaEmptyMessage(quota))}</p>`;
  return `${head}${body}<a class="quota-panel-link" href="${href}">查看详情${icon("ArrowRight", 15)}</a>`;
}
