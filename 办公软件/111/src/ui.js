(() => {
  const byId = id => document.getElementById(id);
  const sidebar = byId("appSidebar") || byId("tools");
  const toolsNav = byId("tools");
  const monitorNav = byId("monitorNav");
  const search = byId("toolSearch");
  const monitor = byId("monitor");
  const workspace = byId("workspace");
  const menu = byId("menuToggle");
  const scrim = byId("workspaceScrim");
  const breadcrumb = byId("pageBreadcrumb");
  const pageTitle = byId("pageTitle");
  const homeNav = toolsNav?.querySelector('[data-target="tab-home"]');
  const backToTools = byId("backToTools");
  const groups = toolsNav ? [...toolsNav.querySelectorAll(".nav-group")] : [];

  let selectedTool = toolsNav?.querySelector(".nav-item.active") || null;
  let selectedMonitorTab = monitorNav?.querySelector(".monitor-nav-item.active") || null;
  let isMonitoringMode = false;

  function toggleMenu(open) {
    if (!sidebar) return;
    sidebar.classList.toggle("open", open);
    menu?.setAttribute("aria-expanded", String(open));
    if (open && !isMonitoringMode && search) search.focus();
  }

  function activateTab(tabId) {
    document.querySelector(".tab-content.active")?.classList.remove("active");
    const target = byId(tabId);
    if (target) target.classList.add("active");
    const contentArea = document.querySelector(".content-area");
    if (contentArea) contentArea.scrollTop = 0;
  }

  function show(monitoring, monitorTabId) {
    isMonitoringMode = Boolean(monitoring);
    toggleMenu(false);

    if (toolsNav) toolsNav.hidden = isMonitoringMode;
    if (monitorNav) monitorNav.hidden = !isMonitoringMode;

    if (isMonitoringMode) monitor?.setAttribute("aria-current", "page");
    else monitor?.removeAttribute("aria-current");
    workspace?.setAttribute("aria-pressed", String(!isMonitoringMode));

    if (isMonitoringMode) {
      if (monitorTabId && monitorNav) {
        const match = monitorNav.querySelector(`.monitor-nav-item[data-monitor-target="${monitorTabId}"]`);
        if (match) {
          selectedMonitorTab?.classList.remove("active");
          selectedMonitorTab = match;
        }
      }
      selectedMonitorTab?.classList.add("active");
      const targetId = selectedMonitorTab?.dataset.monitorTarget || "tab-monitor";
      const titleText = (selectedMonitorTab?.dataset.title || selectedMonitorTab?.querySelector(".nav-item-label")?.textContent || monitor?.dataset.title || "监测中心").trim();
      activateTab(targetId);
      if (pageTitle) pageTitle.textContent = titleText;
      if (breadcrumb) breadcrumb.textContent = `EZVIZ 工作台 / 监测中心`;
    } else {
      selectedTool?.classList.add("active");
      const targetId = selectedTool?.dataset.target || "tab-home";
      const titleText = (selectedTool?.textContent || "运营工具箱").trim();
      activateTab(targetId);
      if (pageTitle) pageTitle.textContent = titleText;
      if (breadcrumb) breadcrumb.textContent = `EZVIZ 工作台 / 运营工具箱`;
    }
  }

  window.ezvizConsole = {
    openMonitorTab(tabId = "tab-monitor") {
      show(true, tabId);
    },
    openWorkspace() {
      show(false);
    }
  };

  document.querySelectorAll(".revision-switch").forEach(group => {
    const modes = group.querySelectorAll("button[aria-controls]");
    for (const mode of modes) {
      mode.onclick = () => {
        for (const button of modes) {
          button.setAttribute("aria-pressed", String(button === mode));
          const panel = byId(button.getAttribute("aria-controls"));
          if (panel) panel.hidden = button !== mode;
        }
      };
    }
  });

  if (workspace) workspace.onclick = () => homeNav ? homeNav.click() : show(false);
  if (backToTools) backToTools.onclick = () => show(false);

  document.querySelectorAll(".monitor-shortcut[data-jump-target]").forEach(button => {
    button.onclick = () => {
      const target = toolsNav?.querySelector(`.nav-item[data-target="${button.dataset.jumpTarget}"]`);
      if (target) target.click();
      else show(false);
    };
  });

  if (menu) menu.onclick = () => toggleMenu(!sidebar?.classList.contains("open"));
  if (scrim) scrim.onclick = () => {
    toggleMenu(false);
    menu?.focus();
  };
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && sidebar?.classList.contains("open")) {
      toggleMenu(false);
      menu?.focus();
    }
  });

  function bindNavGroupLabels(container) {
    if (!container) return;
    container.querySelectorAll(".nav-label").forEach(label => {
      label.tabIndex = 0;
      label.setAttribute("role", "button");
      label.setAttribute("aria-expanded", "true");
      label.onkeydown = event => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          label.click();
        }
      };
      label.onclick = () => {
        const collapsed = label.parentElement.classList.toggle("collapsed");
        label.setAttribute("aria-expanded", String(!collapsed));
      };
    });
  }

  bindNavGroupLabels(toolsNav);
  bindNavGroupLabels(monitorNav);

  toolsNav?.querySelectorAll(".nav-item[data-target]").forEach(item => {
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.onkeydown = event => {
      if (["Enter", " "].includes(event.key)) {
        event.preventDefault();
        item.click();
      }
    };
    item.onclick = () => {
      selectedTool?.classList.remove("active");
      selectedTool = item;
      show(false);
      if (item === homeNav) pageTitle?.focus({ preventScroll: true });
      const select = byId("revisionSyncOperation");
      if (item.dataset.operation && select && !select.value && !select.closest("[inert]")) {
        select.value = item.dataset.operation;
        select.dispatchEvent(new Event("change"));
      }
    };
  });

  monitorNav?.querySelectorAll(".monitor-nav-item[data-monitor-target]").forEach(item => {
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.onkeydown = event => {
      if (["Enter", " "].includes(event.key)) {
        event.preventDefault();
        item.click();
      }
    };
    item.onclick = () => {
      selectedMonitorTab?.classList.remove("active");
      selectedMonitorTab = item;
      show(true, item.dataset.monitorTarget);
    };
  });

  const params = new URLSearchParams(window.location.search);
  const toolParam = (params.get("tool") || "").trim().toLowerCase();
  const prefill = toolParam ? {
    tool: toolParam,
    site: (params.get("site") || "").trim().toLowerCase(),
    product: (params.get("product") || "").trim(),
    url: (params.get("url") || "").trim(),
    mode: (params.get("mode") || "").trim().toLowerCase(),
    downloadId: (params.get("downloadId") || "").trim(),
    from: (params.get("from") || "").trim()
  } : null;
  if (prefill) window.__ezvizWorkbenchPrefill = prefill;

  const toolTabMap = {
    tdk: "tab-tdk-config",
    dtc: "tab-dtc",
    banner: "tab-banner",
    wtb: "tab-wtb-tools",
    ump: "tab-ump-upload",
    revision: "tab-global-revision",
    publish: "tab-product-revision-sync",
    inline: "tab-inline"
  };

  if (params.get("view") === "live-settings") {
    show(true, "tab-monitor");
  } else if (toolTabMap[toolParam]) {
    toolsNav?.querySelector(`[data-target="${toolTabMap[toolParam]}"]`)?.click();
    if (toolParam === "publish") {
      const op = byId("revisionSyncOperation");
      if (op) {
        op.value = "publish-single";
        op.dispatchEvent(new Event("change"));
      }
    }
    if (prefill) {
      queueMicrotask(() => window.dispatchEvent(new CustomEvent("ezviz-workbench-prefill", { detail: prefill })));
    }
  }

  if (search) {
    const fold = text => text.toLowerCase().replace(/[\s/·-]+/g, "");
    search.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === "Escape" && search.value) {
        event.stopPropagation();
        event.preventDefault();
        search.value = "";
        search.oninput();
      }
      if (event.key === "Enter" && search.value.trim()) {
        const match = toolsNav.querySelector(".nav-group .nav-item:not([hidden])");
        if (match) {
          match.click();
          pageTitle?.focus({ preventScroll: true });
        }
      }
    };
    search.oninput = () => {
      const query = search.value.trim().split(/\s+/).map(fold).filter(Boolean);
      for (const group of groups) {
        for (const item of group.querySelectorAll(".nav-item")) {
          const text = item.dataset.searchTerms || fold(item.textContent);
          item.hidden = !query.every(word => text.includes(word));
        }
        group.hidden = !group.querySelector(".nav-item:not([hidden])");
        if (query.length || group.dataset.beforeSearch != null) {
          group.dataset.beforeSearch ??= String(group.classList.contains("collapsed"));
          const collapsed = !query.length && group.dataset.beforeSearch === "true";
          group.classList.toggle("collapsed", collapsed);
          group.querySelector(".nav-label")?.setAttribute("aria-expanded", String(!collapsed));
          if (!query.length) delete group.dataset.beforeSearch;
        }
      }
      const noTools = byId("noTools");
      if (noTools) noTools.hidden = groups.some(group => !group.hidden);
    };
  }
})();
