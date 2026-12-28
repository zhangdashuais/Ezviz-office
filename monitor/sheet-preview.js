import { action, escape as esc, external, warning, icon } from "./ui.js";

function display(value, field) {
  if (value === "") return "空";
  if (field === "Live" && /^true$/i.test(value)) return "已勾选";
  if (field === "Live" && /^false$/i.test(value)) return "未勾选";
  return esc(value);
}

export function previewRow(row) {
  const changes = row.cells
    ?.map(
      ({ field, cell, before, after }) => `
    <div class="sheet-change">
      <span>${esc(field)} <small>${esc(cell)}</small></span>
      <span>${display(before, field)}</span>${icon("ArrowRight", 15)}<b>${display(after, field)}</b>
    </div>`,
    )
    .join("");
  return `<section class="sheet-row">
    <div class="sheet-heading"><strong>${esc(row.name)}</strong>
      ${external(row.url, "第 " + row.rowNumber + " 行")}</div>
    <div class="sheet-meta">${esc(row.sheetTitle)} · ${esc(row.labels.join("、"))}</div>
    ${row.error ? warning(row.error) : changes || "<b>原表已是目标状态，确认后仅归档</b>"}
  </section>`;
}

export function sheetPreview({ rows, authorized, token }, local) {
  const cells = rows.reduce((n, r) => n + (r.cells?.length || 0), 0);
  const skipped = rows.filter((r) => r.error).length;
  const alerts = rows.reduce((n, r) => n + r.ids.length, 0);
  const localSummary = local.length ? `另有 ${local.length} 条仅在本机处理。` : "";
  const setup = authorized
    ? ""
    : warning(
        "当前仅可预览。请启用 Google Sheets API，将服务账号 JSON 放入 credentials/alert-sheets-service-account.json，并将对应表格的编辑权限授予该账号。配置后重新预览。",
      );
  const label = cells ? "确认写入并处理" : "确认核对并处理";
  const localList = local.length
    ? `<details class="sheet-local"><summary>查看 ${local.length} 条本机提醒</summary>
    ${local.map((x) => `<div>${esc(x.title)} · ${esc(x.tag)}</div>`).join("")}</details>`
    : "";
  return `<div class="sheet-preview">
    ${setup}
    <p>${alerts} 条表格告警涉及 ${rows.length} 行，拟修改 ${cells} 个单元格。${localSummary}${skipped ? "其中 " + skipped + " 行无法核对，将保留提醒。" : ""}
      请核实实际上线和完成情况。恢复提醒不会撤销表格修改。</p>
    <div class="sheet-list">${rows.map(previewRow).join("")}${localList}</div>
    <div class="actions">
      ${action("close", "取消")}
      ${!token && local.length ? action("archive-local", "仅归档本机 " + local.length + " 条") : ""}
      ${!token ? action("retry-sheets", "重新预览") : ""}
      ${action("confirm-sheets", label, "Check", "btn primary", !token)}
    </div>
  </div>`;
}
