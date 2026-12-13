const get = id => document.getElementById(id);
const tabs = [...document.querySelectorAll(".result-tabs [role=tab]")];

function activate(current) {
  tabs.forEach(tab => {
    const active = current === tab;
    tab.setAttribute("aria-selected", active);
    tab.tabIndex = active ? 0 : -1;
    get(tab.getAttribute("aria-controls")).hidden = !active;
  });
}

function resetResults() {
  get("output").value = get("cssOutput").value = "";
  get("cssDownloadBtn").disabled = true;
  get("reviewSummary").textContent = "打包后将检查输出中的脚本、事件属性和不安全的资源地址。";
  get("riskList").replaceChildren();
  get("riskCount").textContent = "0";
  get("logResult").textContent = "暂无处理记录";
  activate(tabs[0]);
}

export function setupPackager(setStatus) {
  tabs.forEach((tab, index) => {
    tab.id = tab.getAttribute("aria-controls") + "Tab";
    get(tab.getAttribute("aria-controls")).setAttribute("aria-labelledby", tab.id);
    tab.onclick = () => activate(tab);
    tab.onkeydown = event => {
      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = tabs[(next + tabs.length) % tabs.length];
      activate(target);
      target.focus();
    };
  });
  resetResults();
  const select = get("htmlSelect");
  const mode = get("imageModeSelect");
  const folder = get("folderInput");
  let files = [];
  folder.onchange = () => {
    files = [...folder.files];
    folder.value = ""; // Allow reselecting the same directory after edits.
    const paths = files.filter(file => /\.html$/i.test(file.name)).map(file => file.webkitRelativePath || file.name);
    select.replaceChildren(...paths.map(path => new Option(path, path)));
    const index = paths.find(path => /^(?:[^/]+\/)?index\.html$/i.test(path));
    if (index) select.value = index;
    if (!paths.length) select.add(new Option("未找到 HTML 文件", ""));
    select.disabled = get("runBtn").disabled = !paths.length;
    get("folderName").textContent = files.length ? (files[0].webkitRelativePath || files[0].name).split("/")[0] + " · " + files.length + " 个文件" : "选择项目文件夹";
  };
  get("packSettings").addEventListener("change", () => {
    get("prefixField").hidden = mode.value !== "prefix";
    resetResults();
    setStatus(!files.length ? "等待选择文件夹" : select.disabled ? "请选择包含 HTML 的文件夹" : "准备就绪", select.disabled && files.length ? "warn" : "");
  });
  return { resetResults, getFiles: () => files };
}

// Parse in an inert template. Never attach submitted markup to the live document.
function inspect(html, css) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const issues = new Set();
  function checkUrl(value, source) {
    const url = value.trim().replace(/[\n\r\t]/g, "");
    if (/^(?:javascript:|vbscript:|data:text\/html)/i.test(url))
      issues.add(source + " 含可执行地址");
    if (/^http:\/\//i.test(url)) issues.add(source + " 使用未加密 HTTP · " + url.split(/[?#]/)[0].slice(0, 140));
  }
  function checkCss(text) {
    for (const match of text.matchAll(/(?:url\(\s*|@import\s+)["']?([^"')\s]+)/gi)) checkUrl(match[1], "CSS");
  }
  for (const el of template.content.querySelectorAll("*")) {
    const tag = el.localName;
    if (tag === "script" && !el.hasAttribute("src") && !/json/i.test(el.type)) {
      const script = el.textContent.trim();
      if (script && !["var jq_1 = $.noConflict(true);window.$ = window.jQuery = jq_1;", "var jq_3 = $.noConflict(true);window.$ = window.jQuery = jq_3;", "window.$ = window.jQuery = jq_1;"].includes(script))
        issues.add("请核对内联脚本 · " + script.slice(0, 80));
    }
    if (tag === "style") checkCss(el.textContent);
    if (tag === "iframe" && !el.hasAttribute("sandbox")) issues.add("iframe 未设置 sandbox · " + (el.getAttribute("src") || "内嵌内容").slice(0, 100));
    for (const {name, value} of el.attributes) {
      const source = tag + " [" + name + "]";
      if (/^on[a-z]+$/.test(name)) issues.add(source + " 含内联事件 · " + value.slice(0, 80));
      if (/^(src|href|action|formaction|poster|xlink:href|data)$/.test(name)) checkUrl(value, source);
      if (name === "style") checkCss(value);
    }
  }
  checkCss(css);
  return [...issues];
}

export function showResults(html, css, logs) {
  get("logResult").textContent = logs.join("\n");
  try {
    const issues = inspect(html, css);
    get("riskCount").textContent = issues.length;
    get("reviewSummary").textContent = issues.length ? "以下项目建议在发布前复核，已合并重复提示。" : "本次检查未发现需要复核的项目。";
    for (const issue of issues) {
      const row = document.createElement("li");
      row.textContent = issue;
      get("riskList").append(row);
    }
  } catch (error) {
    get("riskCount").textContent = "!";
    get("reviewSummary").textContent = "检查未完成，打包结果仍可使用。" + error.message;
  }
}
