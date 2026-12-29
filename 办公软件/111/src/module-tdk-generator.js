import { renderTdkGenerator } from "./tdk-generator-view.js";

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
  resolvedSignature: "",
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

function currentLookupSignature() {
  return `${state.tdkSiteCode}::${state.tdkProductNames.trim()}`;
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
  if (!state.tdkSiteCode && tdk.sites?.length) {
    state.tdkSiteCode = tdk.sites.some((s) => s.siteCode === "hq") ? "hq" : tdk.sites[0].siteCode;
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

async function handleExcelUpload(file) {
  if (!file || state.busy.size) return;
  clearTimeout(timer);
  state.busy.add("tdk-upload-products");
  setStatus(`正在读取 ${file.name} 并自动匹配站点产品 URL…`);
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
    if (productList.length) state.tdkProductNames = productList.join("\n");
    if (resolution) {
      state.tdkResolution = resolution;
      state.tdkUrls = mergeUrls(state.tdkUrls, [...directUrls, ...(resolution.resolvedUrls || [])]);
      state.resolvedSignature = currentLookupSignature();
      state.tdkUploadSummary = `已导入「${fileName}」（${parsed.totalRows} 项），成功匹配 ${resolution.matchedCount} 个产品 URL`;
      setStatus(
        resolution.unmatchedCount
          ? `Excel 导入完成：已自动获取 ${resolution.matchedCount} 个 URL，另有 ${resolution.unmatchedCount} 个未精确匹配（可在下方候选一键选用）。`
          : `Excel 导入完成：已全部自动获取 ${resolution.matchedCount} 个产品 URL，可直接开始生成 TDK（无需回读验证）。`,
        resolution.unmatchedCount ? "warn" : "ok"
      );
    } else {
      if (directUrls.length) state.tdkUrls = mergeUrls(state.tdkUrls, directUrls);
      state.tdkUploadSummary = `已导入「${fileName}」（${parsed.totalRows} 项）`;
      setStatus(`已导入 ${parsed.totalRows} 项产品信息，可点击「自动获取产品 URL」或直接开始生成。`, "ok");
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
  if (input.id === "tdk-site") {
    state.tdkSiteCode = input.value;
    state.resolvedSignature = "";
  }
  if (input.id === "tdk-product-names") {
    state.tdkProductNames = input.value;
    state.resolvedSignature = "";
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
    state.tdkResolution = null;
    state.tdkUploadSummary = "";
    state.resolvedSignature = "";
    setStatus("已清空产品名与 URL。");
    render();
    return;
  }

  if (action === "tdk-pick-candidate") {
    const url = button.dataset.url;
    if (url) {
      state.tdkUrls = mergeUrls(state.tdkUrls, [url]);
      setStatus(`已添加候选链接：${url}`, "ok");
      render();
    }
    return;
  }

  if (action === "tdk-resolve-products") {
    if (!state.tdkSiteCode) {
      setStatus("请先选择目标站点。", "warn");
      return;
    }
    if (!state.tdkProductNames.trim()) {
      setStatus("请先输入至少一个产品名称，或上传产品 Excel。", "warn");
      return;
    }
    clearTimeout(timer);
    state.busy.add("tdk-resolve-products");
    setStatus("正在从所选站点自动获取产品 URL…");
    render();
    try {
      const body = await requestJson("/resolve-products", {
        siteCode: state.tdkSiteCode,
        productNames: state.tdkProductNames
      });
      const res = body.resolution;
      state.tdkResolution = res;
      state.tdkUrls = mergeUrls(state.tdkUrls, res.resolvedUrls || []);
      state.resolvedSignature = currentLookupSignature();
      setStatus(
        res.unmatchedCount
          ? `已获取 ${res.matchedCount}/${res.total} 个产品 URL，${res.unmatchedCount} 个未精确匹配（可点候选按钮补充）。`
          : `已成功获取全部 ${res.matchedCount} 个产品 URL，点击「开始生成 TDK」即可生成（无需回读验证）。`,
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
  if (action === "tdk-run") {
    path = "/run";
    const needsAutoResolve = Boolean(state.tdkProductNames.trim() && state.tdkSiteCode && state.resolvedSignature !== currentLookupSignature());
    data = {
      urls: state.tdkUrls,
      ...(needsAutoResolve ? { productNames: state.tdkProductNames, siteCode: state.tdkSiteCode } : {}),
      extraContext: state.tdkExtra,
      ...state.tdk.config,
      ...state.tdkConfigDraft
    };
    success = "已启动 TDK 生成任务（完成后无需回读验证）。";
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
    const body = await requestJson(path, data);
    if (action === "tdk-save-config") state.tdkConfigDraft = {};
    if (index !== undefined) state.reviewDrafts.delete(index);
    if (body.resolution) {
      state.tdkResolution = body.resolution;
      state.tdkUrls = mergeUrls(state.tdkUrls, body.resolution.resolvedUrls || []);
      state.resolvedSignature = currentLookupSignature();
    }
    accept(body.tdk);
    setStatus(success, "ok");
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
