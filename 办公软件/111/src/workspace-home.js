(() => {
  const byId = id => document.getElementById(id);
  const home = byId("tab-home");
  if (!home) return;

  const search = byId("homeSearch");
  const shelves = byId("homeShelves");
  const recent = byId("homeRecent");
  const recentLinks = byId("homeRecentLinks");
  const historyKey = "ezviz.home.recent";
  const entries = new Map();
  const groups = [
    ["photos", "图片与视频", [
      ["tab-asset-upload", "Image", "素材 图片上传"],
      ["tab-video-upload", "Video", "视频上传 海外"],
      ["tab-ai-badge", "Stamp", "图片水印"],
      ["tab-html-ai-badge", "Code", "网页水印"],
      ["tab-blog-ai-badge", "Images", "博客水印"]
    ]],
    ["books", "文档与页面", [
      ["tab-inline", "Package", "HTML Webflow 打包"],
      ["tab-text", "Languages", "翻译 多语言"],
      ["tab-pdf-upload", "FileUp", "PDF 上传"],
      ["tab-spec-upload", "FileText", "规格 参数表"],
      ["tab-ump-upload", "FileUp", "UMP Datasheet 下载中心 上传 替换 新增"],
      ["tab-tdk-config", "Tags", "SEO 批量生成 商城提交"],
    ]],
    ["globe", "产品与站点", [
      ["tab-product-revision-sync", "Files", "资料发布 产品上架 下架 批量 单产品 语言包 替换 Datasheet 译文 总结 Gemini"],
      ["tab-product-availability", "MapPin", "查找站点 产品查询"],
      ["tab-product-empty-link", "Link2", "创建链接"],
      ["tab-global-revision", "NotebookPen", "区域修订 语言包 替换 Overview Specification 全球同步"],
      ["tab-banner", "Images", "站点 Banner Popup 弹窗 轮播 上架 单站"],
      ["tab-dtc", "Image", "DTC Banner Popup 弹窗 轮播 上架"],
      ["tab-wtb-tools", "ShoppingBag", "购买渠道"]
    ]],
    ["clock", "监测中心", [
      ["overview", "LayoutDashboard", "巡检", "监测总览"],
      ["cloud", "Cloud", "Windy 云端待办 表格 官网 WTB", "Windy 云端待办"],
      ["products", "SearchCheck", "SEO 巡检 TDK", "产品详情页 TDK"],
      ["google", "Gauge", "流量 搜索 Google GA4 GSC", "GA4 / GSC 看板"],
      ["plan", "CalendarDays", "上线计划表 备查", "上线计划备查"],
      ["alerts", "Bell", "消息 提醒 异常 总结 Gemini", "告警中心"]
    ]]
  ];

  const glyph = name => `<svg width="17" height="17" aria-hidden="true"><use href="/monitor/icons.svg#${name}"/></svg>`;
  const fold = value => value.toLowerCase().replace(/[\s/·-]+/g, "");
  let history = [];
  try {
    const ids = JSON.parse(localStorage.getItem(historyKey));
    if (Array.isArray(ids)) history = ids.slice(0, 4);
  } catch {}

  function shortcut(entry, compact = false) {
    const node = document.createElement(entry.nav ? "button" : "a");
    if (entry.nav) node.type = "button";
    else node.href = "/monitor/#" + entry.id;
    node.className = compact ? "home-last" : "home-tool";
    node.innerHTML = compact ? "<span></span>" : glyph(entry.icon) + "<span></span>" + glyph("ChevronRight");
    node.querySelector("span").textContent = entry.label;
    node.addEventListener("click", () => {
      if (!entry.nav) {
        remember(entry.id);
        return;
      }
      // Keep the same activation and form initialization as the sidebar.
      entry.nav.click();
      byId("pageTitle").focus({ preventScroll: true });
    });
    return node;
  }

  for (const [art, title, tools] of groups) {
    const section = document.createElement("section");
    section.className = "home-group home-" + art;
    section.innerHTML = `<div class="home-group-heading">
      <h3>${title}</h3>
      <svg viewBox="0 0 120 86" aria-hidden="true"><use href="assets/home-illustrations.svg#${art}"/></svg>
    </div>`;
    for (const [id, icon, words, monitorTitle] of tools) {
      const nav = byId("tools").querySelector(`[data-target="${id}"]`);
      const label = monitorTitle || nav?.textContent.trim();
      if (!label) continue;
      const entry = { id, icon, nav, label, terms: fold([title, label, words].join(" ")) };
      if (nav) nav.dataset.searchTerms = entry.terms;
      const button = shortcut(entry);
      entries.set(id, { ...entry, button });
      section.append(button);
    }
    shelves.append(section);
  }

  function renderRecent() {
    const items = history.map(id => entries.get(id)).filter(Boolean);
    recentLinks.replaceChildren(...items.map(entry => shortcut(entry, true)));
    recent.hidden = !items.length || Boolean(search.value.trim());
  }

  function remember(id) {
    if (!entries.has(id)) return;
    history = [id, ...history.filter(key => key !== id)].slice(0, 4);
    try { localStorage.setItem(historyKey, JSON.stringify(history)); } catch {}
  }

  shelves.before(recent);
  byId("homeSummarize").onclick = () => {
    if (byId("projectAssistantPanel").hidden) byId("projectAssistantLauncher").click();
    byId("projectAssistantForm").querySelector('[data-mode="note"]').click();
    byId("projectAssistantQuestion").focus();
  };

  const matches = byId("homeMatches");
  let results = [];
  let active = 0;
  function selectResult(index) {
    results[active]?.classList.remove("is-match");
    active = index;
    results[active]?.classList.add("is-match");
    matches.textContent = results.length ? "匹配 " + results.length + " 项 · 回车打开「" +
      results[active].textContent.trim() + "」" : "";
  }

  function filterTools() {
    const terms = search.value.trim().toLowerCase().split(/\s+/).map(fold).filter(Boolean);
    for (const { button, terms: text } of entries.values()) {
      button.hidden = !terms.every(term => text.includes(term));
    }
    for (const group of shelves.children) group.hidden = !group.querySelector(".home-tool:not([hidden])");
    const found = [...shelves.querySelectorAll(".home-tool:not([hidden])")];
    byId("homeEmpty").hidden = found.length > 0;
    results[active]?.classList.remove("is-match");
    results = terms.length ? found : [];
    matches.hidden = !results.length;
    selectResult(0);
    renderRecent();
  }

  search.addEventListener("input", filterTools);
  search.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Enter") results[active]?.click();
    if (results.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      selectResult((active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
      results[active].scrollIntoView({ block: "nearest" });
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "/" || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
        event.target.closest('input, textarea, select, [contenteditable], dialog') || !home.classList.contains("active")) return;
    event.preventDefault();
    search.focus();
    search.select();
  });
  byId("tools").addEventListener("click", event => {
    const id = event.target.closest("[data-target]")?.dataset.target;
    if (id === "tab-home") {
      search.value = "";
      filterTools();
    } else {
      remember(id);
    }
  });

  function showDate() {
    const date = new Date();
    const stamp = byId("homeDate");
    stamp.dateTime = date.toISOString();
    stamp.textContent = date.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  }

  showDate();
  filterTools();
  window.addEventListener("pageshow", () => {
    try {
      const ids = JSON.parse(localStorage.getItem(historyKey));
      if (Array.isArray(ids)) history = ids.slice(0, 4);
    } catch {}
    filterTools();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) showDate(); });
})();
