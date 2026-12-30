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
      ["tab-template-organizer", "FileText", "Gemini Excel 信息模板 整理"]
    ]],
    ["globe", "产品与站点", [
      ["tab-product-revision-sync", "Files", "资料发布 批量修订"],
      ["tab-product-availability", "MapPin", "查找站点 产品查询"],
      ["tab-product-empty-link", "Link2", "创建链接"],
      ["tab-global-revision", "NotebookPen", "区域修订"],
      ["tab-wtb-tools", "ShoppingBag", "购买渠道"]
    ]],
    ["clock", "监测中心", [
      ["overview", "LayoutDashboard", "巡检", "监测总览"],
      ["cloud", "Cloud", "Windy 云端待办 表格 官网 WTB", "Windy 云端待办"],
      ["products", "SearchCheck", "SEO 巡检 TDK", "产品详情页 TDK"],
      ["google", "Gauge", "流量 搜索 Google GA4 GSC", "GA4 / GSC 看板"],
      ["plan", "CalendarDays", "上线计划表 备查", "上线计划（本地备查）"],
      ["alerts", "Bell", "消息 提醒", "告警中心"]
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

  function filterTools() {
    const terms = search.value.trim().toLowerCase().split(/\s+/).map(fold).filter(Boolean);
    for (const { button, terms: text } of entries.values()) {
      button.hidden = !terms.every(term => text.includes(term));
    }
    for (const group of shelves.children) group.hidden = !group.querySelector(".home-tool:not([hidden])");
    byId("homeEmpty").hidden = Boolean(shelves.querySelector(".home-tool:not([hidden])"));
    renderRecent();
  }

  search.addEventListener("input", filterTools);
  search.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) shelves.querySelector(".home-tool:not([hidden])")?.click();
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
