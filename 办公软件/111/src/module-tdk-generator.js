import { renderTdkGenerator } from "./tdk-generator-view.js";

const panel = document.getElementById("officeTdkGenerator");
const tab = document.getElementById("tab-tdk-config");
const status = document.getElementById("officeTdkGeneratorStatus");
const content = document.getElementById("officeTdkGeneratorContent");
const api = "/api/tdk-generator";
const state = {
  tdk: null,
  tdkConfigDraft: {},
  tdkUrls: "",
  tdkExtra: "",
  reviewDrafts: new Map(),
  busy: new Set()
};

const fields = {
  "tdk-model": "model",
  "tdk-lang": "language",
  "tdk-brand": "brandTerm",
  "tdk-title-max": "titleMaxLen",
  "tdk-desc-max": "descriptionMaxLen",
  "tdk-kw-count": "keywordCount",
  "tdk-instruction": "customInstruction"
};

const reviewFields = { title: "title", kw: "keywords", desc: "description", status: "reviewStatus" };

function active() {
  return tab.classList.contains("active") && !panel.hidden && !document.hidden;
}

function setStatus(message, kind) {
  status.hidden = !message;
  status.textContent = message;
  status.classList.toggle("warn", kind === "warn");
}

function render() {
  const focused = document.activeElement;
  const id = content.contains(focused) ? focused.id : "";
  const range = id && focused.selectionStart != null ? [focused.selectionStart, focused.selectionEnd] : null;
  content.innerHTML = renderTdkGenerator(state);
  if (id) {
    const replacement = document.getElementById(id);
    replacement?.focus({ preventScroll: true });
    if (range && replacement?.setSelectionRange) replacement.setSelectionRange(...range);
  }
}

function accept(tdk) {
  if (tdk.latestJob?.id !== state.tdk?.latestJob?.id) state.reviewDrafts.clear();
  state.tdk = tdk;
  render();
}

async function request(path, data) {
  const response = await fetch(api + path, data === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.ok) throw new Error(body.error || "TDK 请求失败（HTTP " + response.status + "）。");
  return body.tdk;
}

let timer;
let reading = false;
function poll() {
  clearTimeout(timer);
  if (active() && state.tdk?.running) timer = setTimeout(load, 2500);
}

async function load() {
  if (!active() || reading || state.busy.size) return;
  reading = true;
  try {
    accept(await request("/status"));
    if (status.classList.contains("warn")) setStatus("");
    if (status.textContent === "正在读取 TDK 配置...") setStatus("");
  } catch (error) {
    setStatus(error.message, "warn");
  } finally {
    reading = false;
    poll();
  }
}

function readReview(index) {
  return Object.fromEntries(Object.entries(reviewFields).map(([key, field]) => [
    field, document.getElementById("tdk-" + key + "-" + index).value
  ]));
}

function updateDraft(event) {
  const input = event.target;
  const field = fields[input.id];
  if (field) state.tdkConfigDraft[field] = input.type === "number" ? Number(input.value) : input.value;
  if (input.id === "tdk-urls") state.tdkUrls = input.value;
  if (input.id === "tdk-extra") state.tdkExtra = input.value;
  const row = input.closest(".tdk-review-row");
  if (row) {
    const index = Number(row.dataset.tdkIndex);
    state.reviewDrafts.set(index, readReview(index));
  }
}

panel.addEventListener("input", updateDraft);
panel.addEventListener("change", updateDraft);
panel.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || !state.tdk || state.busy.size || reading) return;

  const action = button.dataset.action;
  let key = action;
  let path;
  let data;
  let success;
  let index;
  if (action === "tdk-run") {
    path = "/run";
    data = { urls: state.tdkUrls, extraContext: state.tdkExtra, ...state.tdk.config, ...state.tdkConfigDraft };
    success = "已启动 TDK 生成任务。";
  } else if (action === "tdk-save-config") {
    path = "/config";
    data = { ...state.tdk.config, ...state.tdkConfigDraft };
    success = "TDK 默认配置已保存。";
  } else if (action === "tdk-save-item") {
    index = Number(button.dataset.index);
    key = "tdk-item-" + index;
    path = "/items/" + index;
    data = readReview(index);
    state.reviewDrafts.set(index, data);
    success = "已保存审核结果并更新 Excel。";
  } else {
    return;
  }

  clearTimeout(timer);
  state.busy.add(key);
  render();
  try {
    const tdk = await request(path, data);
    if (action === "tdk-save-config") state.tdkConfigDraft = {};
    if (index !== undefined) state.reviewDrafts.delete(index);
    accept(tdk);
    setStatus(success);
  } catch (error) {
    setStatus(error.message, "warn");
  } finally {
    state.busy.delete(key);
    render();
    poll();
  }
});

const observer = new MutationObserver(() => {
  if (active()) load();
  else clearTimeout(timer);
});
observer.observe(tab, { attributeFilter: ["class"] });
observer.observe(panel, { attributeFilter: ["hidden"] });
document.addEventListener("visibilitychange", () => {
  if (active()) load();
  else clearTimeout(timer);
});
load();
