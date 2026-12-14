(() => {
  const byId = id => document.getElementById(id);
  const nav = byId("tools");
  const search = byId("toolSearch");
  const monitor = byId("monitor");
  const workspace = byId("workspace");
  const menu = byId("menuToggle");
  const groups = [...nav.querySelectorAll(".nav-group")];
  let selected = nav.querySelector(".nav-item.active");

  function toggleMenu(open) {
    nav.classList.toggle("open", open);
    menu.setAttribute("aria-expanded", open);
    if (open) search.focus();
  }

  function show(monitoring) {
    toggleMenu(false);
    nav.hidden = menu.hidden = monitoring;
    monitor.setAttribute("aria-pressed", monitoring);
    workspace.setAttribute("aria-pressed", !monitoring);
    selected.classList.toggle("active", !monitoring);
    document.querySelector(".tab-content.active")?.classList.remove("active");
    byId(monitoring ? "tab-monitor" : selected.dataset.target).classList.add("active");
    byId("pageTitle").textContent = (monitoring ? (monitor.dataset.title || "监测中心") : selected.textContent).trim();
    document.querySelector(".content-area").scrollTop = 0;
  }

  document.querySelectorAll(".revision-switch").forEach(group => {
    const modes = group.querySelectorAll("button[aria-controls]");
    for (const mode of modes) {
      mode.onclick = () => {
        for (const button of modes) {
          button.setAttribute("aria-pressed", button === mode);
          const panel = byId(button.getAttribute("aria-controls"));
          if (panel) panel.hidden = button !== mode;
        }
      };
    }
  });

  monitor.onclick = () => show(true);
  workspace.onclick = byId("backToTools").onclick = () => show(false);
  document.querySelectorAll(".monitor-shortcut[data-jump-target]").forEach(button => {
    button.onclick = () => {
      const target = nav.querySelector(`.nav-item[data-target="${button.dataset.jumpTarget}"]`);
      if (target) target.click();
      else show(false);
    };
  });
  menu.onclick = () => toggleMenu(!nav.classList.contains("open"));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav.classList.contains("open")) {
      toggleMenu(false);
      menu.focus();
    }
  });
  nav.querySelectorAll(".nav-label,.nav-item").forEach(item => {
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.onkeydown = event => {
      if (["Enter", " "].includes(event.key)) {
        event.preventDefault();
        item.click();
      }
    };
    if (!item.dataset.target) {
      item.setAttribute("aria-expanded", true);
      item.onclick = () => item.setAttribute("aria-expanded", !item.parentElement.classList.toggle("collapsed"));
      return;
    }
    item.onclick = () => {
      selected.classList.remove("active");
      selected = item;
      show(false);
      const select = byId("revisionSyncOperation");
      if (item.dataset.operation && select && !select.closest("[inert]")) {
        select.value = item.dataset.operation;
        select.dispatchEvent(new Event("change"));
      }
    };
  });
  search.oninput = () => {
    const query = search.value.trim().toLowerCase();
    for (const group of groups) {
      for (const item of group.querySelectorAll(".nav-item")) {
        item.hidden = !item.textContent.toLowerCase().includes(query);
      }
      group.hidden = !group.querySelector(".nav-item:not([hidden])");
      if (query) {
        group.classList.remove("collapsed");
        group.querySelector(".nav-label").setAttribute("aria-expanded", true);
      }
    }
    byId("noTools").hidden = groups.some(group => !group.hidden);
  };
})();
