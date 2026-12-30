import { action, block, empty, escape as esc, external, icon, pill, table, time, warning } from "./ui.js";

const number = (v) => (v == null ? "—" : Number(v).toLocaleString("en-US"));

const TASK_STATUS_PILL = {
  completed: ["正常", "green"],
  running: ["云端运行中", "blue"],
  failed: ["云端失败", "red"],
  error: ["读取失败", "red"],
  empty: ["尚无记录", ""],
};

export function cloudHero(state) {
  const cloud = state.cloud;
  const result = cloud?.lastResult;
  const syncing = cloud?.running || state.busy.has("cloud-sync");
  const isOverview = state.page === "overview";
  const metric = (label, value, cls = "") =>
    `<div><strong class="${cls}">${number(value)}</strong><span>${label}</span></div>`;

  const statusText = syncing
    ? "同步云端中"
    : !cloud?.authConnected
      ? "待配置 Service Account"
      : cloud?.lastStatus === "failed"
        ? "同步异常"
        : result
          ? `自动同步 · 每 ${Math.max(1, Math.round((cloud.intervalMs || 600000) / 60000))} 分钟`
          : "等待首次同步";

  return `<section class="card hero">
    <div class="hero-head"><h2>Windy Lite 云端待办</h2><span>${icon("Cloud", 14)}${esc(statusText)}</span></div>
    <p>${
      !cloud?.authConnected
        ? "连接 Google 服务账号后，可汇总表格、官网、WTB 和 GA4 的云端预警。"
        : cloud?.lastError
          ? "上次云端同步失败，以下展示最近一次缓存结果"
          : result
            ? `最近同步 ${time(result.syncedAt, true)}`
            : "点击「立即同步云端」拉取 Windy Lite 全部定时任务最新结果"
    }</p>
    <div class="metrics">
      ${metric("云端已运行任务", result?.activeTaskCount)}
      ${metric("云端待处理告警", result?.alertCount, result?.alertCount ? "amber" : "green")}
      ${metric("可前往修复", result?.actionableCount, result?.actionableCount ? "red" : "green")}
    </div>
    <div class="actions">
      ${cloud && !cloud.authConnected ? '<a class="btn primary" href="#google">连接 Google 服务账号</a>' : action("cloud-sync", syncing ? "同步中" : "立即同步云端", "RefreshCw", "btn primary", syncing || !cloud)}
      ${cloud?.panelUrl ? external(cloud.panelUrl, "打开 Windy Lite", "btn") : ""}
      ${isOverview ? `<a class="btn subtle" href="#cloud">查看云端明细 ${icon("ArrowRight", 15)}</a>` : ""}
    </div>
  </section>`;
}

export function cloudPage(state) {
  const cloud = state.cloud || {};
  const result = cloud.lastResult;
  const tasks = result?.tasks || [];
  const alerts = result?.alerts || [];
  const kindFilter = state.cloudKind || "";
  const visibleAlerts = alerts.filter((item) => !kindFilter || item.kind === kindFilter);
  const saving = state.busy.has("cloud-config");

  const filterHtml = `<select id="cloud-kind" aria-label="按云端任务筛选">
    <option value="">全部云端任务（${alerts.length}）</option>
    ${tasks.map((t) => `<option value="${esc(t.kind)}" ${kindFilter === t.kind ? "selected" : ""}>${esc(t.title)}（${t.alerts?.length || 0}）</option>`).join("")}
  </select>`;

  const configCard = block("云端同步配置与权限", `
    <p class="explain">方案 1 分工：<strong>Windy Lite（GCloud）</strong>负责 24h 无人值守运行 Google 表格（Live / 上线计划 / 运维提需）、官网轮查、WTB 抽查与 GA4/GSC 异常预警；<strong>本机监测中心</strong>直读其私有 GCS 结果桶，汇总需进商城/UMP 后台修改的待办并提供一键预填跳转。</p>
    <div class="fields">
      <label>GCS 结果桶<input id="cloud-bucket" type="text" value="${esc(state.cloudBucketDraft ?? cloud.bucket ?? "")}" placeholder="windy-city-494410-v3-ezviz-monitor-results"></label>
      <label>Windy 面板地址<input id="cloud-panel-url" type="url" value="${esc(state.cloudPanelDraft ?? cloud.panelUrl ?? "")}" placeholder="https://ezviz-windy-lite-81840830987.asia-east1.run.app"></label>
    </div>
    <div class="actions" style="margin-top:10px;">
      ${action("cloud-config", saving ? "保存中" : "保存云端配置", "Check", "btn", saving)}
      <a class="btn subtle" href="#google">前往配置 Service Account ${icon("ArrowRight", 14)}</a>
    </div>
    <dl style="margin-top:12px;">
      <dt>当前凭据</dt><dd>${esc(cloud.authMode || "none")}${cloud.serviceAccountEmail ? ` · ${esc(cloud.serviceAccountEmail)}` : ""}</dd>
      <dt>下次自动同步</dt><dd>${cloud.nextRunAt ? time(cloud.nextRunAt, true) : "手动"}</dd>
    </dl>
  `);

  const taskTable = tasks.length
    ? table(
        ["云端任务", "分类", "调度周期", "状态", "最近完成", "告警数", "云端详情"],
        tasks.map((task) => {
          const [label, tone] = TASK_STATUS_PILL[task.status] || [task.status || "—", ""];
          return [
            `<strong>${esc(task.title)}</strong>${task.error ? `<br><span class="muted">${esc(task.error)}</span>` : ""}`,
            pill(task.category),
            esc(task.schedule),
            pill(label, tone),
            esc(task.finishedAt ? time(task.finishedAt, true) : "—"),
            task.flagged ? pill(`${task.flagged} 条`, "amber") : pill("0", "green"),
            external(task.taskUrl, "查看 Windy")
          ];
        }),
      )
    : empty(cloud.authConnected ? "点击上方「立即同步云端」拉取 Windy Lite 任务状态。" : "请先在「GA4 / GSC 看板」上传或配置 Service Account JSON，授予结果桶只读权限即可自动同步。");

  const alertTable = visibleAlerts.length
    ? table(
        ["级别", "云端来源", "站点 / 范围", "问题与详情", "快速修复"],
        visibleAlerts.map((item) => {
          const sev = item.severity === "high" ? pill("高", "red") : item.severity === "low" ? pill("低", "") : pill("中", "amber");
          const actions = [
            item.kind === "analytics" ? action("ai-diagnose", "AI 归因", "Sparkles", "btn compact", false, `data-cloud-id="${esc(item.id)}"`) : "",
            item.fixAction ? `<a class="btn compact primary" href="${esc(item.fixAction.href)}">${icon("Wrench", 14)}${esc(item.fixAction.label)}</a>` : "",
            item.url ? external(item.url, "查看源页", "btn compact") : ""
          ].filter(Boolean).join(" ");
          return [
            sev,
            pill(item.taskTitle),
            esc(item.site || item.siteCode?.toUpperCase() || "—"),
            `<strong>${esc(item.title)}</strong>${item.detail ? `<br><span class="muted">${esc(item.detail)}</span>` : ""}`,
            `<div class="actions">${actions || "—"}</div>`
          ];
        }),
      )
    : empty(result ? "当前筛选下没有云端待处理告警。" : "等待首次同步云端结果。");

  return `<div class="overview-top">${cloudHero(state)}${configCard}</div>
    ${warning(cloud.lastError)}
    ${block("云端 24h 定时任务运行状态", taskTable)}
    ${block("云端汇总待办（一键带参跳工作台修复）", alertTable, filterHtml)}`;
}
