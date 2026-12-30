import { action, block, empty, escape as esc, external, icon, pill, table, time, warning } from "./ui.js";
import { api } from "./data.js";
import { buildLocalFixAction, buildTdkFixAction } from "./workbench-links.js";

const num = (v) => (v == null ? "—" : Number(v).toLocaleString("en-US"));
const sevPill = (sev) => {
  const map = { high: ["高", "red"], medium: ["中", "amber"], low: ["低", ""], error: ["异常", "red"], warn: ["预警", "amber"], ok: ["正常", "green"] };
  const [label, tone] = map[sev] || [sev || "—", ""];
  return pill(label, tone);
};

export function healthPage(state) {
  const { health, healthCat = "", busy } = state;
  const result = health?.lastResult;
  const stats = result?.stats;
  const running = health?.running || busy.has("health");
  const allIssues = result?.issues || [];
  const filtered = allIssues.filter((i) => !healthCat || i.category === healthCat);
  const certs = result?.sslCertificates || [];
  const sites = result?.sites || [];

  const catLabels = { availability: "可用性", redirect: "跨区跳转", ssl: "SSL 证书", seo: "首页 SEO", "product-tdk": "产品页 TDK" };
  const filter = `<select aria-label="筛选分类" id="health-cat">
    <option value="">全部分类</option>
    ${Object.entries(catLabels).map(([k, l]) => `<option value="${k}" ${healthCat === k ? "selected" : ""}>${l}</option>`).join("")}
  </select>`;
  const download = health?.lastReportPath
    ? `<a class="btn" href="${api.health}/report">${icon("Download", 16)}下载 Excel</a>`
    : "";

  const hero = `<section class="card hero">
    <div class="hero-head"><h2>35+ 站点可用性 / SSL / TDK-SEO</h2><span>${icon("ShieldCheck", 14)}${running ? "巡检中" : health?.enabled ? `每 ${health.intervalDays} 天` : "手动巡检"}</span></div>
    <p>${health?.lastError ? "上次巡检失败，显示最近成功结果" : result ? `上次巡检 ${time(result.checkedAt, true)}` : "点击立即全站巡检，包含首页和产品详情页抽查"}</p>
    <div class="metrics">
      <div><strong class="${stats?.httpErrorCount ? "red" : "green"}">${num(stats?.healthySites)} / ${num(stats?.totalSites)}</strong><span>可用正常</span></div>
      <div><strong class="${stats?.sslExpiringCount ? "amber" : "green"}">${num(stats?.sslExpiringCount)}</strong><span>SSL 临期/异常</span></div>
      <div><strong class="${stats?.seoIssueCount ? "amber" : "green"}">${num(stats?.seoIssueCount)}</strong><span>首页 SEO 问题</span></div>
    </div>
    <div class="actions">
      ${action("health", running ? "巡检中" : "立即全站巡检", running ? "RefreshCw" : "Play", "btn primary", running || !health)}
      ${action("health-schedule", health?.enabled ? "暂停定时巡检" : "开启定时巡检", "CalendarClock", "btn", busy.has("health-schedule") || !health)}
      ${download}
    </div>
  </section>`;

  const ruleCard = block("监测范围", `
    <p class="explain">并发探测全球站点 HTTP 状态码、非法跨区重定向、SSL 证书剩余有效期（≤14 天高优告警，≤30 天提醒），以及 <code>noindex</code>、缺失/重复 Title 与 Description、<code>canonical</code> 与 <code>hreflang</code> 配置。</p>
    <dl>
      <dt>下次定时</dt><dd>${health?.enabled ? time(health.nextRunAt, true) : "未开启"}</dd>
      <dt>跨区跳转</dt><dd>${num(stats?.redirectErrorCount)} 项</dd>
      <dt>产品页 TDK</dt><dd><a class="link" href="#products">${num(stats?.productCount)} 页 · ${num(stats?.productIssueCount)} 页异常</a></dd>
      <dt>异常总数</dt><dd>${num(stats?.issueCount)} 项（高优 ${num(stats?.highIssueCount)}）</dd>
    </dl>
  `);

  return `<div class="overview-top">${hero}${ruleCard}</div>
    ${warning(health?.lastError)}
    ${block("异常问题清单", filtered.length
      ? table(
          ["级别", "分类", "站点", "问题与详情", "操作"],
          filtered.map((item) => {
            const fix = buildLocalFixAction("health", item);
            const ops = [
              fix ? `<a class="btn compact primary" href="${esc(fix.href)}">${icon("Wrench", 14)}${esc(fix.label)}</a>` : "",
              external(item.url, "访问页面", "btn compact")
            ].filter(Boolean).join(" ");
            return [
              sevPill(item.severity),
              pill(catLabels[item.category] || item.category),
              esc(item.siteName),
              `<strong>${esc(item.label)}</strong><br><span class="muted">${esc(item.reason)}</span>`,
              `<div class="actions">${ops}</div>`
            ];
          })
        )
      : empty(result ? "当前筛选条件下未发现异常" : "等待首次巡检"),
      filter
    )}
    ${block("SSL 证书健康状态", certs.length
      ? table(
          ["域名", "状态", "剩余天数", "到期时间", "签发机构"],
          certs.map((c) => [
            esc(c.hostname),
            c.error || c.daysRemaining == null ? pill("检测失败", "red") : c.daysRemaining <= 14 ? pill("即将过期", "red") : c.daysRemaining <= 30 ? pill("临期提醒", "amber") : pill("正常", "green"),
            esc(c.daysRemaining != null ? `${c.daysRemaining} 天` : "—"),
            esc(c.validTo ? time(c.validTo, true) : (c.error || "—")),
            esc(c.issuer || "—")
          ])
        )
      : empty("等待 SSL 证书检测")
    )}
    ${block("全球站点状态矩阵", sites.length
      ? table(
          ["站点", "状态码", "耗时", "跨区跳转", "Robots", "Title 摘要", "Hreflang"],
          sites.map((s) => [
            external(s.finalUrl || s.url, `${s.siteName} (${s.siteCode})`),
            s.error ? pill("失败", "red") : pill(String(s.status), s.status >= 400 ? "red" : "green"),
            esc(s.responseMs != null ? `${s.responseMs} ms` : "—"),
            s.crossRegionRedirect ? pill("异常", "red") : icon("CircleCheck", 16),
            /noindex/i.test(s.robots) ? pill("noindex", "red") : esc(s.robots || "—"),
            esc((s.title || "(空)").slice(0, 46)),
            esc(String(s.hreflangCount || 0))
          ])
        )
      : empty("等待站点扫描")
    )}`;
}

export function analyticsPage(state) {
  const { analytics, dropThreshold = 30, busy } = state;
  const result = analytics?.lastResult;
  const stats = result?.stats;
  const auth = analytics?.auth || {};
  const expired = state.google.expired || (!state.google.loaded && result?.authStatus === "expired");
  const running = analytics?.running || busy.has("analytics");
  const download = analytics?.lastReportPath
    ? `<a class="btn" href="${api.analytics}/report">${icon("Download", 16)}下载 Excel</a>`
    : "";

  const hero = `<section class="card hero">
    <div class="hero-head"><h2>GA4 流量 &amp; GSC 索引异常预警</h2><span>${icon("TrendingDown", 14)}${expired ? "请重新授权" : auth.connected ? "已配置 Google 授权" : "未授权"}</span></div>
    <p>${analytics?.lastError ? "上次分析失败" : result ? `${result.authStatus === "disconnected" ? esc(result.note) : `上次分析 ${time(result.checkedAt, true)}（近 7 天对比前 7 天）`}` : "对比前 7 天与上周均值，捕获流量断崖、出站点击下跌及索引异常"}</p>
    <div class="metrics">
      <div><strong class="${stats?.ga4IssueCount ? "amber" : "green"}">${num(stats?.ga4IssueCount)}</strong><span>GA4 下跌告警</span></div>
      <div><strong class="${stats?.gscIssueCount ? "red" : "green"}">${num(stats?.gscIssueCount)}</strong><span>GSC 收录/死链</span></div>
      <div><strong>${num(result?.dropThresholdPct || dropThreshold)}%</strong><span>下跌告警阈值</span></div>
    </div>
    <div class="actions">
      <a class="btn" href="#google">打开 GA4 / GSC 看板</a>
      ${action("analytics", running ? "分析中" : "立即分析 GA4/GSC", running ? "RefreshCw" : "Play", "btn primary", running || !analytics)}
      ${action("analytics-schedule", analytics?.enabled ? "暂停定时预警" : "开启定时预警", "CalendarClock", "btn", busy.has("analytics-schedule") || !analytics)}
      ${download}
    </div>
  </section>`;

  const configCard = block("预警参数与凭证", `
    <div class="fields">
      <label>下跌阈值 (%)<input id="drop-threshold" type="number" min="10" max="90" value="${result?.dropThresholdPct || dropThreshold}"></label>
    </div>
    <dl style="margin-top:12px;">
      <dt>认证方式</dt><dd>${esc(auth.authMode || "none")} ${auth.propertyId ? `· Property ${esc(auth.propertyId)}` : ""}</dd>
      <dt>巡查周期</dt><dd>每 ${esc(analytics?.intervalDays || 2)} 天</dd>
      <dt>GSC 站点</dt><dd>${esc(result?.gsc?.siteUrl || "优先选取 ezviz.com 域名资源")}</dd>
      <dt>下次定时</dt><dd>${analytics?.enabled ? time(analytics.nextRunAt, true) : "未开启"}</dd>
    </dl>
    ${result?.note ? warning(result.note) : ""}
  `);

  const issues = result?.issues || [];
  const overall = result?.ga4?.overallComparison || [];
  const regions = result?.ga4?.regionRows || [];
  const gscPages = result?.gsc?.droppedPages || [];

  return `<div class="overview-top">${hero}${configCard}</div>
    ${warning(analytics?.lastError)}
    ${block("异常预警明细", issues.length
      ? table(
          ["级别", "来源", "范围", "问题与详情", "操作"],
          issues.map((i, idx) => {
            const fix = buildLocalFixAction("analytics", i);
            const ops = [
              action("ai-diagnose", "AI 归因", "Sparkles", "btn compact", false, `data-analytics-index="${idx}"`),
              fix ? `<a class="btn compact primary" href="${esc(fix.href)}">${icon("Wrench", 14)}${esc(fix.label)}</a>` : "",
              i.url ? external(i.url, "查看页面", "btn compact") : ""
            ].filter(Boolean).join(" ");
            return [
              sevPill(i.severity),
              pill(String(i.source || "").toUpperCase()),
              esc(i.scope),
              `<strong>${esc(i.label)}</strong><br><span class="muted">${esc(i.reason)}</span>`,
              `<div class="actions">${ops || "—"}</div>`
            ];
          })
        )
      : empty(result?.note ? "本轮数据不完整，请检查数据源连接和授权。" : result ? "未检测到显著流量或索引异常" : "等待首次分析")
    )}
    ${overall.length ? block("GA4 全局核心指标（近 7 天 vs 前 7 天）", table(
      ["指标", "近 7 天", "前 7 天", "跌幅"],
      [
        ...overall.map((m) => [
          esc(m.label), num(m.current), num(m.previous),
          pill(m.dropPct > 0 ? `-${m.dropPct}%` : `+${Math.abs(m.dropPct)}%`, m.dropPct >= (result?.dropThresholdPct || 30) ? "red" : "green")
        ]),
        [
          "WTB / Banner 出站点击",
          num(result.ga4.outbound?.current),
          num(result.ga4.outbound?.previous),
          pill((result.ga4.outbound?.dropPct || 0) > 0 ? `-${result.ga4.outbound.dropPct}%` : `+${Math.abs(result.ga4.outbound?.dropPct || 0)}%`, (result.ga4.outbound?.dropPct || 0) >= (result?.dropThresholdPct || 30) ? "red" : "green")
        ]
      ]
    )) : ""}
    ${regions.length ? block("GA4 分站点趋势（前 40 个站点）", table(
      ["站点", "Sessions 近7天", "Sessions 前7天", "跌幅", "产品页 PV 近7天", "产品页 PV 前7天", "跌幅"],
      regions.map((r) => [
        pill("/" + r.siteCode),
        num(r.sessionsCurrent), num(r.sessionsPrevious),
        pill(`${r.sessionsDropPct > 0 ? "-" : "+"}${Math.abs(r.sessionsDropPct)}%`, r.sessionsDropPct >= 30 ? "amber" : ""),
        num(r.productViewsCurrent), num(r.productViewsPrevious),
        pill(`${r.productViewsDropPct > 0 ? "-" : "+"}${Math.abs(r.productViewsDropPct)}%`, r.productViewsDropPct >= 30 ? "amber" : "")
      ])
    )) : ""}
    ${gscPages.length ? block("GSC 搜索曝光/点击大幅下跌页", table(
      ["页面 URL", "点击（前→近）", "点击跌幅", "曝光（前→近）", "曝光跌幅", "快捷修复"],
      gscPages.map((p) => {
        const fix = buildTdkFixAction({ url: p.url, from: "monitor-gsc" });
        return [
          external(p.url, p.url.replace(/^https?:\/\/[^/]+/, "") || p.url),
          esc(`${p.clicksPrevious} → ${p.clicksCurrent}`),
          pill(`-${p.clickDropPct}%`, p.clickDropPct >= 40 ? "red" : ""),
          esc(`${p.impressionsPrevious} → ${p.impressionsCurrent}`),
          pill(`-${p.impressionDropPct}%`, p.impressionDropPct >= 40 ? "red" : ""),
          `<a class="btn compact primary" href="${esc(fix.href)}">${icon("Wrench", 14)}去优化 TDK</a>`
        ];
      })
    )) : ""}`;
}

export function systemPage(state) {
  const { system, busy } = state;
  const checking = busy.has("system");
  const checks = system?.checks || [];
  const credChecks = checks.filter((c) => c.group === "credentials");
  const hbChecks = checks.filter((c) => c.group === "heartbeat");
  const rt = system?.runtime || {};

  const statusMeta = {
    ok: ["全部健康", "green"],
    warn: ["存在预警", "amber"],
    error: ["需要处理", "red"]
  };
  const [label, tone] = statusMeta[system?.overallStatus] || ["待检测", ""];

  const hero = `<section class="card hero">
    <div class="hero-head"><h2>监测服务心跳与凭证健康</h2><span>${icon("HeartPulse", 14)}${pill(label, tone)}</span></div>
    <p>${system ? `上次自检 ${time(system.checkedAt, true)}` : "正在获取服务心跳状态…"}</p>
    <div class="metrics">
      <div><strong class="green">${num(system?.counts?.ok)}</strong><span>正常项</span></div>
      <div><strong class="${system?.counts?.warn ? "amber" : "green"}">${num(system?.counts?.warn)}</strong><span>预警项</span></div>
      <div><strong class="${system?.counts?.error ? "red" : "green"}">${num(system?.counts?.error)}</strong><span>异常项</span></div>
    </div>
    <div class="actions">
      ${action("system-check", checking ? "自检中" : "立即自检（含 Google 凭证校验）", checking ? "RefreshCw" : "SearchCheck", "btn primary", checking)}
    </div>
  </section>`;

  const runtimeCard = block("运行时信息", `
    <dl>
      <dt>运行时长</dt><dd>${rt.uptimeSeconds != null ? `${Math.floor(rt.uptimeSeconds / 60)} 分钟 ${rt.uptimeSeconds % 60} 秒` : "—"}</dd>
      <dt>内存占用</dt><dd>${rt.rssMb != null ? `${rt.rssMb} MB` : "—"}</dd>
      <dt>Node 版本</dt><dd>${esc(rt.nodeVersion || "—")}</dd>
      <dt>系统代理</dt><dd>${rt.proxyConfigured ? pill("已配置代理", "green") : pill("直连模式", "")}</dd>
    </dl>
  `);

  return `<div class="overview-top">${hero}${runtimeCard}</div>
    ${block("凭证与外部依赖", credChecks.length
      ? table(
          ["状态", "检查项", "详情"],
          credChecks.map((c) => [sevPill(c.status), esc(c.label), esc(c.detail)])
        )
      : empty("暂无检查结果")
    )}
    ${block("各监测任务心跳与新鲜度", hbChecks.length
      ? table(
          ["状态", "任务", "详情"],
          hbChecks.map((c) => [sevPill(c.status), esc(c.label), esc(c.detail)])
        )
      : empty("暂无心跳记录")
    )}`;
}
