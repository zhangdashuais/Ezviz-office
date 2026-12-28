import { icon, pages } from "./ui.js";

// The full form/table stays in the DOM. Changing the level of detail never
// submits a form, reruns an audit, or discards the current input.
const LISTS = [
  ["tbody > tr", "条"],
  [".sheets > div", "张表"],
  ["details[id^='report-']", "站"],
  [".link-detail", "条链接"],
  [".site-list label", "站"],
  [".task-row", "项"],
  [".quota-card", "组"],
];
function prepare(panel, head, index) {
  const title = head.querySelector("h2");
  const key = title.firstChild.textContent.trim() || String(index);
  const list = LISTS.find(([selector])=>panel.querySelector(selector));
  const records = list && panel.querySelectorAll(list[0]);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "fold-button";
  button.dataset.action = "fold";
  button.setAttribute("aria-controls", "panel-body-" + index);
  const body = document.createElement("div");
  body.className = "fold-body";
  body.id = "panel-body-" + index;
  while (head.nextSibling) body.append(head.nextSibling);
  panel.append(body);
  panel.classList.add("fold-panel");
  head.classList.add("fold-head");
  if (records) {
    const badge = document.createElement("span");
    badge.className = "fold-count";
    badge.textContent = records.length + " " + list[1];
    title.append(badge);
  }
  head.append(button);
  const rows = list?.[0] === "tbody > tr" ? [...records] : [];
  const special = body.querySelector(".site-list, .task-row, .quota-card");
  return {key,panel,head,button,body,rows,special};
}

function show(item,mode) {
  const {panel,button,body,key} = item;
  panel.dataset.view = mode;
  panel.classList.toggle("is-folded",mode==="folded");
  body.hidden = mode==="folded";
  const open = mode==="open";
  const label = open ? "收起" : "展开";
  button.setAttribute("aria-expanded",String(open));
  button.setAttribute("aria-label",label+" · "+key);
  button.innerHTML = label + icon("ChevronRight",14);
}

export function createFolds(content, toggle, state) {
  const overrides = new Map();
  let panels = [];
  let all = false;
  const groups = () => [...content.querySelectorAll(".alert-group")];

  function updateButton() {
    const active = all || [...overrides.values()].includes("open") || content.querySelector(".alert-group[open], .fold-body details[open]");
    toggle.textContent = active ? "返回一屏" : "展开全部";
    toggle.dataset.reset = active ? "yes" : "no";
    toggle.hidden = !panels.length && !groups().length;
  }

  // Measure whole panels first, then add only complete table rows with spare room.
  function layout() {
    const main = content.closest("main");
    const fits = () => main.offsetHeight <= document.documentElement.clientHeight;
    content.classList.remove("fit-tight");
    const tables = [];
    for (const item of panels) {
      for (const row of item.rows) row.hidden = false;
      show(item,"folded");
    }
    if (!fits()) content.classList.add("fit-tight");
    for (const item of panels) {
      if (overrides.get(item.key)==="folded") continue;
      const mode = item.special ? "preview" : "open";
      show(item,mode);
      const internalScroll = [...item.body.querySelectorAll(".scroll,.logs")].some(el =>
        el.clientWidth && (el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1));
      if (!fits() || internalScroll) {
        show(item,"folded");
        if (item.rows.length && !internalScroll) tables.push(item);
      }
    }
    for (const item of tables) {
      show(item,"preview");
      let low=0,high=Math.min(item.rows.length,12);
      while(low<high) {
        const mid=Math.ceil((low+high)/2);
        item.rows.forEach((row,i)=>row.hidden=i>=mid);
        if(fits()) low=mid;
        else high=mid-1;
      }
      item.rows.forEach((row,i)=>row.hidden=i>=low);
      if(!low) show(item,"folded");
    }
    for (const item of panels) {
      if (overrides.get(item.key)==="open" || (all && !overrides.has(item.key))) {
        for(const row of item.rows) row.hidden=false;
        show(item,"open");
      }
    }
    updateButton();
  }
  function setGroups(open) {
    state.collapsedAlertGroups = open ? new Set() : new Set([...Object.keys(pages), "other"]);
    for(const group of groups()) group.open=open;
  }

  function reset() {
    overrides.clear();
    all=false;
    setGroups(false);
    for(const detail of content.querySelectorAll("details[open]")) detail.open=false;
    layout();
    window.scrollTo(0,0);
  }

  function mount() {
    content.dataset.page = state.page;
    const heads = content.querySelectorAll(":scope > section > .block-head, :scope > section > .section-heading, :scope > .overview-top > section > .block-head, :scope > .pair > section > .block-head");
    panels = [...heads].map((head,i)=>prepare(head.parentElement,head,i));
    layout();
  }

  function toggleOne(button) {
    const item=panels.find(p=>p.button===button);
    if (!item) return;
    const mode=item.panel.dataset.view==="open" ? "folded" : "open";
    overrides.set(item.key,mode);
    item.rows.forEach(row=>row.hidden=false);
    show(item,mode);
    updateButton();
    if (mode==="open" && item.panel.getBoundingClientRect().bottom>innerHeight)
      item.panel.scrollIntoView({block:"start"});
  }

  function toggleAll() {
    if(toggle.dataset.reset==="yes") return reset();
    overrides.clear();
    all=true;
    setGroups(true);
    layout();
  }

  let frame;
  function resize() {
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(layout);
  }
  window.addEventListener("resize",resize);
  document.fonts.ready.then(resize);
  content.addEventListener("toggle",updateButton,true);
  return {mount,reset,toggleOne,toggleAll};
}
