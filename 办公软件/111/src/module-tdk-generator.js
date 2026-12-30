import { renderTdkGenerator } from "./tdk-generator-view.js?v=cozy-window-1";

const panel = document.getElementById("officeTdkGenerator");
const tab = document.getElementById("tab-tdk-config");
const status = document.getElementById("officeTdkGeneratorStatus");
const content = document.getElementById("officeTdkGeneratorContent");
const api = "/api/tdk-generator";
const state = {
  tdk: null,
  tdkConfigDraft: {},
  tdkSiteCode: "",
  tdkProductNames: "",
  tdkUrls: "",
  tdkExtra: "",
  tdkResolution: null,
  tdkUploadSummary: "",
  tdkImportUrls: [],
  tdkCandidateUrls: new Map(),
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
  status.classList.toggle("ok", kind === "ok");
}

function mergeUrls(existingText, extraUrls = []) {
  const seen = new Set();
  const merged = [];
  const all = [
    ...String(existingText || "").split(/[\r\n,;\s]+/),
    ...(Array.isArray(extraUrls) ? extraUrls : [])
  ];
  for (const raw of all) {
    const url = String(raw || "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    merged.push(url);
  }
  return merged.join("\n");
}

function acceptResolution(resolution = null) {
  state.tdkResolution = resolution;
  state.tdkCandidateUrls.clear();
}

function pendingMatches() {
  return (state.tdkResolution?.unmatchedCount || 0) - state.tdkCandidateUrls.size;
}

function render() {
  const focused = document.activeElement;
  const id = content.contains(focused) ? focused.id : "";
  const range = id && focused.selectionStart != null ? [focused.selectionStart, focused.selectionEnd] : null;
  const openSections = [...content.querySelectorAll("details[open][id]")].map((detail) => detail.id);
  content.innerHTML = renderTdkGenerator(state);
  for (const section of openSections) {
    const detail = document.getElementById(section);
    if (detail) detail.open = true;
  }
  if (id) {
    const replacement = document.getElementById(id);
    replacement?.focus({ preventScroll: true });
    if (range && replacement?.setSelectionRange) replacement.setSelectionRange(...range);
  }
}

function applyWorkbenchPrefill(tdk) {
  const prefill = window.__ezvizWorkbenchPrefill;
  if (!prefill || prefill.tool !== "tdk" || prefill.appliedTdk) return;
  prefill.appliedTdk = true;
  const availableSites = tdk?.sites || state.tdk?.sites || [];
  if (prefill.site && availableSites.some((s) => s.siteCode === prefill.site)) {
    state.tdkSiteCode = prefill.site;
  }
  if (prefill.product) {
    state.tdkProductNames = prefill.product;
  }
  if (prefill.url) {
    state.tdkUrls = mergeUrls(state.tdkUrls, [prefill.url]);
  }
  const bits = [
    state.tdkSiteCode ? `站点 ${state.tdkSiteCode}` : "",
    prefill.product ? `产品 ${prefill.product}` : "",
    prefill.url ? "已附带目标链接" : ""
  ].filter(Boolean).join(" · ");
  if (bits) setStatus(`已从监测告警自动预填（${bits}），请核对后开始生成 TDK，不会自动提交后台。`, "ok");
}

function accept(tdk) {
  if (tdk.latestJob?.id !== state.tdk?.latestJob?.id) state.reviewDrafts.clear();
  state.tdk = tdk;
  applyWorkbenchPrefill(tdk);
  if (state.tdkSiteCode && !tdk.sites?.some((site) => site.siteCode === state.tdkSiteCode)) {
    state.tdkSiteCode = "";
    acceptResolution();
  }
  render();
}

async function requestJson(path, data) {
  const response = await fetch(api + path, data === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.ok) throw new Error(body.error || "TDK 请求失败（HTTP " + response.status + "）。");
  return body;
}

async function request(path, data) {
  const body = await requestJson(path, data);
  return body.tdk;
}

async function findProductLinks() {
  const { resolution } = await requestJson("/resolve-products", {
    siteCode: state.tdkSiteCode,
    productNames: state.tdkProductNames
  });
  acceptResolution(resolution);
  return resolution;
}

let timer;
let reading = false;
let statusReadError = "";
function poll() {
  clearTimeout(timer);
  if (active() && state.tdk?.running) timer = setTimeout(load, 2500);
}

async function load() {
  if (!active() || reading || state.busy.size) return;
  reading = true;
  try {
    accept(await request("/status"));
    if (status.textContent === statusReadError || status.textContent === "正在读取 TDK 配置...") setStatus("");
    statusReadError = "";
  } catch (error) {
    statusReadError = error.message;
    setStatus(statusReadError, "warn");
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

async function handleExcelUpload(file) {
  if (!file || state.busy.size || state.tdk?.running) return;
  clearTimeout(timer);
  state.busy.add("tdk-upload-products");
  setStatus(`正在导入 ${file.name}…`);
  render();
  try {
    const form = new FormData();
    form.append("file", file);
    if (state.tdkSiteCode) form.append("siteCode", state.tdkSiteCode);
    form.append("autoResolve", state.tdkSiteCode ? "1" : "0");
    const response = await fetch(api + "/upload-products", { method: "POST", body: form });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.ok) throw new Error(body.error || `上传解析失败（HTTP ${response.status}）`);

    const { parsed, resolution, fileName } = body;
    const productList = parsed?.productNames || [];
    const directUrls = parsed?.directUrls || [];
    state.tdkProductNames = productList.join("\n");
    state.tdkImportUrls = directUrls;
    acceptResolution(resolution);
    state.tdkUploadSummary = fileName;
    if (resolution) {
      setStatus(
        resolution.unmatchedCount
          ? `已匹配 ${resolution.matchedCount} 个产品，另有 ${resolution.unmatchedCount} 个待处理。`
          : `已匹配 ${resolution.matchedCount} 个产品，可以开始生成 TDK。`,
        resolution.unmatchedCount ? "warn" : "ok"
      );
    } else {
      setStatus(productList.length ? "已导入产品名称，选择站点后即可生成。" : "已导入产品链接，可以开始生成 TDK。", "ok");
    }
  } catch (error) {
    setStatus(error.message, "warn");
  } finally {
    state.busy.delete("tdk-upload-products");
    render();
    poll();
  }
}

function updateDraft(event) {
  const input = event.target;
  if (input.id === "tdk-product-excel" && event.type === "change") {
    const file = input.files?.[0];
    if (file) handleExcelUpload(file);
    return;
  }
  const field = fields[input.id];
  if (field) state.tdkConfigDraft[field] = input.type === "number" ? Number(input.value) : input.value;
  const lookupField = input.id === "tdk-site" ? "tdkSiteCode" : input.id === "tdk-product-names" ? "tdkProductNames" : "";
  if (lookupField && state[lookupField] !== input.value) {
    state[lookupField] = input.value;
    if (state.tdkResolution || lookupField === "tdk-site") {
      acceptResolution();
      setStatus("");
      render();
    }
  }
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
  if (action === "tdk-clear-inputs") {
    state.tdkProductNames = "";
    state.tdkUrls = "";
    state.tdkImportUrls = [];
    acceptResolution();
    state.tdkUploadSummary = "";
    setStatus("");
    render();
    return;
  }

  if (action === "tdk-pick-candidate") {
    const index = Number(button.dataset.index);
    const item = state.tdkResolution?.items[index];
    const url = item?.candidates[Number(button.dataset.candidate)]?.url;
    if (url) {
      if (state.tdkCandidateUrls.get(index) === url) state.tdkCandidateUrls.delete(index);
      else state.tdkCandidateUrls.set(index, url);
      setStatus("");
      render();
    }
    return;
  }

  if (action === "tdk-resolve-products") {
    if (!state.tdkSiteCode) {
      setStatus("请先选择目标站点。", "warn");
      document.getElementById("tdk-site").focus();
      return;
    }
    if (!state.tdkProductNames.trim()) {
      setStatus("请先输入至少一个产品名称，或上传产品 Excel。", "warn");
      document.getElementById("tdk-product-names").focus();
      return;
    }
    clearTimeout(timer);
    state.busy.add("tdk-resolve-products");
    setStatus("正在从所选站点自动获取产品 URL…");
    render();
    try {
      const res = await findProductLinks();
      setStatus(
        res.unmatchedCount
          ? `已匹配 ${res.matchedCount}/${res.total} 个产品。其余产品可从下方候选中补选。`
          : `已匹配 ${res.matchedCount} 个产品，可以开始生成 TDK。`,
        res.unmatchedCount ? "warn" : "ok"
      );
    } catch (error) {
      setStatus(error.message, "warn");
    } finally {
      state.busy.delete("tdk-resolve-products");
      render();
      poll();
    }
    return;
  }

  let key = action;
  let path;
  let data;
  let success;
  let index;
  let resolveBeforeRun = false;
  if (action === "tdk-run") {
    const hasNames = Boolean(state.tdkProductNames.trim());
    if (hasNames && !state.tdkSiteCode) {
      setStatus("请先选择产品所属的站点。", "warn");
      document.getElementById("tdk-site").focus();
      return;
    }
    const autoUrls = [...(state.tdkResolution?.resolvedUrls || []), ...state.tdkCandidateUrls.values()];
    const urls = mergeUrls(state.tdkUrls, [...state.tdkImportUrls, ...autoUrls]);
    if (!hasNames && !urls) {
      setStatus("请输入产品名称、导入 Excel 或粘贴产品链接。", "warn");
      document.getElementById("tdk-product-names").focus();
      return;
    }
    path = "/run";
    resolveBeforeRun = hasNames && !autoUrls.length;
    data = {
      urls,
      extraContext: state.tdkExtra,
      ...state.tdk.config,
      ...state.tdkConfigDraft
    };
    success = "已开始生成 TDK，完成后可下载 Excel。";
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
  if (action === "tdk-run") setStatus("正在准备产品 URL 并启动 TDK 生成任务…");
  render();
  try {
    if (resolveBeforeRun) {
      const resolution = await findProductLinks();
      data.urls = mergeUrls(data.urls, resolution.resolvedUrls);
      if (!data.urls) throw new Error("所选站点暂未匹配到产品。可以选用下方候选链接或修改产品名称。");
    }
    const body = await requestJson(path, data);
    if (action === "tdk-save-config") state.tdkConfigDraft = {};
    if (index !== undefined) state.reviewDrafts.delete(index);
    accept(body.tdk);
    if (action === "tdk-run" && pendingMatches()) {
      setStatus(`已开始为 ${body.job.total} 个链接生成 TDK，${pendingMatches()} 个未匹配的产品已跳过。`, "warn");
    } else {
      setStatus(success, "ok");
    }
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
