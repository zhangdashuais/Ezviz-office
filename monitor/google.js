import { request } from "./data.js";
import { action, block, empty, escape as esc, icon, more, pill, table, time, warning } from "./ui.js";

const num = value => Number(value).toLocaleString("zh-CN");
const sum = (rows, field) => rows.reduce((total, row) => total + Number(row[field] || 0), 0);
const metric = (label, value) => `<div><strong>${value ?? "—"}</strong><span>${label}</span></div>`;
const pct = ratio => (100 * ratio).toFixed(2) + "%";
const day = value => esc(String(value).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"));

export function googlePage({ google: g }) {
  const ga = g.ga?.report?.rows || [];
  const sc = g.sc?.rows || [];
  const impressions = sum(sc, "impressions");
  const clicks = sum(sc, "clicks");
  const connected = g.auth?.connected && !g.expired;
  const isSa = g.auth?.authMode === "service-account";
  const status = g.expired ? "授权已失效" : g.error ? "连接异常" : g.busy ? "正在读取" :
    !connected ? "等待授权" : g.gaError || g.scError ? "部分数据不可用" : isSa ? "Service Account · 永不过期" : "Google 已连接";
  const hint = g.busy ? "正在读取 Google 数据…" : connected ? "这段时间没有返回数据" : "上传 Service Account JSON（免过期）或点击连接 Google 后查看近 7 天数据";
  const disabled = g.busy || g.connecting;
  const summary = `<section class="card hero">
    <div class="hero-head"><h2>近 7 天的访问与搜索</h2>${pill(status, g.expired || g.error ? "amber" : isSa ? "green" : "")}</div>
    <p>截至昨天 · ${g.loaded ? "最近读取 " + time(g.loaded, true) : "按日统计"} · ${more("analytics", "查看流量与索引预警")}</p>
    <div class="metrics report-metrics">
      ${metric("GA4 会话", ga.length ? num(sum(ga, 2)) : null)}
      ${metric("GA4 浏览量", ga.length ? num(sum(ga, 3)) : null)}
      ${metric("GSC 点击", sc.length ? num(clicks) : null)}
      ${metric("搜索点击率", impressions ? pct(clicks / impressions) : null)}
    </div>
    <div class="actions">${action("google-refresh", g.busy ? "读取中" : "刷新数据", "RefreshCw", "btn primary", disabled)}</div>
  </section>`;
  const controls = `<section class="card block google-settings">
    <h2>Google 数据源（推荐 Service Account 免过期）</h2>
    <div class="fields">
      <label>GA4 资源 ID<input id="ga-property" inputmode="numeric" placeholder="例如 311294431" value="${esc(g.property ?? g.auth?.propertyId)}" ${disabled ? "disabled" : ""}></label>
      ${action("google-save-property", "保存资源 ID", "Check", "btn", disabled)}
      ${action("google-sa-trigger", "导入 Service Account JSON", "FileUp", "btn primary", disabled)}
      <input id="google-sa-file" type="file" accept=".json,application/json" hidden>
      ${action("google-connect", g.connecting ? "等待授权" : g.auth?.connected ? "个人 OAuth 重新授权" : "个人 OAuth 登录", "Link2", "btn", disabled)}
      <label>GSC 站点<select id="gsc-site" ${disabled || !g.sites?.length ? "disabled" : ""}>
        ${g.sites?.length ? g.sites.map(site => `<option value="${esc(site)}" ${g.site === site ? "selected" : ""}>${esc(site)}</option>`).join("") : "<option>等待获取授权站点</option>"}
      </select></label>
    </div>
    <p class="explain">${
      g.auth?.serviceAccountConfigured
        ? `当前服务账号：<code>${esc(g.auth.serviceAccountEmail)}</code>（同时用于 GA4、GSC、Google 表格和直读 Windy 云端 GCS 桶，不会 7 天过期）。`
        : "支持两种方式：① 导入 GCP Service Account JSON 密钥（永不过期）；② 若 GCP 组织策略禁止创建静态 JSON 密钥，直接点击「个人 OAuth 重新授权」同样已包含 GA4 / GSC / 表格 / Windy 云端 GCS 只读权限（将 GCP OAuth 同意屏幕从 Testing 发布为 Production 即可告别 7 天过期）。"
    }</p>
  </section>`;
  return `<div class="overview-top">${summary}${controls}</div>
    ${warning(g.error || (g.expired ? "Google 授权已失效，请点击「重新授权」恢复 GA4 和 GSC 数据读取。" : ""))}
    <div class="pair report-tables">
    ${block("GA4 · 网站访问", !g.expired && g.gaError ? warning(g.gaError) : ga.length
      ? table(["日期", "活跃用户", "会话", "浏览量"], ga.map(([date, users, sessions, views]) =>
          [day(date), num(users), num(sessions), num(views)]))
      : empty(hint), g.ga ? pill("资源 " + g.ga.propertyId) : "")}
    ${block("GSC · 搜索表现", !g.expired && g.scError ? warning(g.scError) : sc.length
      ? table(["日期", "点击", "曝光", "点击率", "平均排名"], sc.map(row =>
          [day(row.keys?.[0]), num(row.clicks), num(row.impressions), pct(row.ctr), Number(row.position).toFixed(1)]))
      : empty(hint), sc.length ? pill("共 " + num(impressions) + " 次曝光") : "")}
    </div>`;
}

export function createGooglePanel(state, render, sync) {
  const g = state.google;
  const refreshView = () => { if (state.page === "google") render(); };

  async function readSource(key, read) {
    try {
      await read();
    } catch (error) {
      if (error.code === "GOOGLE_AUTH_EXPIRED") g.expired = true;
      g[key + "Error"] = error.message;
    }
  }

  async function searchReport() {
    if (!g.site) throw new Error("未找到可读取的 GSC 站点，请检查 Search Console 权限。");
    const { result } = await request("/api/gsc/query", { siteUrl: g.site });
    result.rows.sort((a, b) => String(b.keys[0]).localeCompare(String(a.keys[0])));
    g.sc = result;
  }

  async function load(site = "") {
    if (g.busy || g.connecting) return;
    Object.assign(g, { busy: true, sc: null, scError: "", error: "", expired: false });
    if (!site) Object.assign(g, { ga: null, gaError: "", sites: [], loaded: null });
    refreshView();
    try {
      if (site) {
        g.site = site;
        await readSource("sc", searchReport);
      } else {
        g.auth = await request("/api/ga4/status");
        if (!g.auth.connected) return;
        await Promise.all([
          readSource("ga", async () => {
            if (!g.auth.propertyId) throw new Error("请输入 GA4 资源 ID 并重新授权。");
            g.ga = (await request("/api/ga4/test", {})).result;
          }),
          readSource("sc", async () => {
            const { result } = await request("/api/gsc/sites");
            g.sites = result.filter(s => s.permissionLevel !== "siteUnverifiedUser").map(s => s.siteUrl);
            g.site = [g.site, state.analytics?.lastResult?.gsc?.siteUrl, "sc-domain:ezviz.com"]
              .find(s => g.sites.includes(s)) || g.sites.find(s => /ezviz\.com/i.test(s)) || g.sites[0];
            await searchReport();
          })
        ]);
        if (g.ga || g.sc) g.loaded = Date.now();
      }
    } catch (error) {
      g.error = error.message;
    } finally {
      g.busy = false;
      refreshView();
    }
  }

  let popup;
  async function connect() {
    if (g.connecting || g.busy) return;
    const propertyId = (g.property ?? g.auth?.propertyId ?? "").trim();
    if (!/^\d+$/.test(propertyId)) {
      g.error = "请先输入数字格式的 GA4 资源 ID。";
      return refreshView();
    }
    popup = window.open("about:blank", "googleOAuth", "width=620,height=760");
    if (!popup) {
      g.error = "浏览器已拦截授权窗口，请允许弹窗后重试。";
      return refreshView();
    }
    g.connecting = true;
    g.error = "";
    refreshView();
    try {
      const { result } = await request("/api/ga4/oauth/start", { propertyId });
      popup.location = result.authUrl;
      const timer = setInterval(() => {
        if (!popup || popup.closed) {
          clearInterval(timer);
          g.connecting = false;
          refreshView();
        }
      }, 700);
    } catch (error) {
      popup.close();
      g.error = error.message;
      g.connecting = false;
      refreshView();
    }
  }

  window.addEventListener("message", event => {
    if (!popup || event.source !== popup || event.origin !== location.origin || event.data?.type !== "ga4-connected") return;
    popup = null;
    g.connecting = false;
    g.property = undefined;
    load();
    sync();
  });
  async function saveProperty() {
    const propertyId = (g.property ?? g.auth?.propertyId ?? "").trim();
    if (!/^\d+$/.test(propertyId)) {
      g.error = "请先输入数字格式的 GA4 资源 ID。";
      return refreshView();
    }
    g.error = "";
    try {
      await request("/api/ga4/property", { propertyId });
      g.property = undefined;
      await load();
      await sync();
    } catch (error) {
      g.error = error.message;
      refreshView();
    }
  }

  async function uploadServiceAccount(file) {
    if (!file) return;
    g.error = "";
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const propertyId = (g.property ?? g.auth?.propertyId ?? "").trim();
      await request("/api/ga4/service-account", {
        serviceAccount: parsed,
        propertyId: /^\d+$/.test(propertyId) ? propertyId : ""
      });
      g.property = undefined;
      await load();
      await sync();
    } catch (error) {
      g.error = error.message || "Service Account JSON 无效。";
      refreshView();
    }
  }

  return { load, connect, saveProperty, uploadServiceAccount };
}
