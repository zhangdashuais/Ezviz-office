const get = id => document.getElementById(id);

const DEFAULT_IDS = {
  panel: "inlineEzvizPanel",
  settings: "packSettings",
  folder: "folderInput",
  folderName: "folderName",
  select: "htmlSelect",
  mode: "imageModeSelect",
  prefixField: "prefixField",
  runBtn: "runBtn",
  output: "output",
  cssOutput: "cssOutput",
  cssDownloadBtn: "cssDownloadBtn",
  reviewSummary: "reviewSummary",
  riskList: "riskList",
  riskCount: "riskCount",
  logResult: "logResult"
};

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
    for (const { name, value } of el.attributes) {
      const source = tag + " [" + name + "]";
      if (/^on[a-z]+$/.test(name)) issues.add(source + " 含内联事件 · " + value.slice(0, 80));
      if (/^(src|href|action|formaction|poster|xlink:href|data)$/.test(name)) checkUrl(value, source);
      if (name === "style") checkCss(value);
    }
  }
  checkCss(css);
  return [...issues];
}

export function createPackagerController(customIds = {}) {
  const ids = { ...DEFAULT_IDS, ...customIds };
  const panelEl = get(ids.panel);
  const tabs = panelEl ? [...panelEl.querySelectorAll(".result-tabs [role=tab]")] : [];

  function activate(current) {
    tabs.forEach(tab => {
      const active = current === tab;
      tab.setAttribute("aria-selected", active);
      tab.tabIndex = active ? 0 : -1;
      const targetPanel = get(tab.getAttribute("aria-controls"));
      if (targetPanel) targetPanel.hidden = !active;
    });
  }

  function resetResults() {
    if (get(ids.output)) get(ids.output).value = "";
    if (get(ids.cssOutput)) get(ids.cssOutput).value = "";
    if (get(ids.cssDownloadBtn)) get(ids.cssDownloadBtn).disabled = true;
    if (get(ids.reviewSummary)) get(ids.reviewSummary).textContent = "打包后将检查输出中的脚本、事件属性和不安全的资源地址。";
    if (get(ids.riskList)) get(ids.riskList).replaceChildren();
    if (get(ids.riskCount)) get(ids.riskCount).textContent = "0";
    if (get(ids.logResult)) get(ids.logResult).textContent = "暂无处理记录";
    if (tabs[0]) activate(tabs[0]);
  }

  function showResults(html, css, logs) {
    if (get(ids.logResult)) get(ids.logResult).textContent = logs.join("\n");
    try {
      const issues = inspect(html, css);
      if (get(ids.riskCount)) get(ids.riskCount).textContent = issues.length;
      if (get(ids.reviewSummary)) {
        get(ids.reviewSummary).textContent = issues.length ? "以下项目建议在发布前复核，已合并重复提示。" : "本次检查未发现需要复核的项目。";
      }
      if (get(ids.riskList)) {
        get(ids.riskList).replaceChildren();
        for (const issue of issues) {
          const row = document.createElement("li");
          row.textContent = issue;
          get(ids.riskList).append(row);
        }
      }
    } catch (error) {
      if (get(ids.riskCount)) get(ids.riskCount).textContent = "!";
      if (get(ids.reviewSummary)) {
        get(ids.reviewSummary).textContent = "检查未完成，打包结果仍可使用。" + error.message;
      }
    }
  }

  function setup(setStatus) {
    tabs.forEach((tab, index) => {
      tab.id = tab.getAttribute("aria-controls") + "Tab";
      const targetPanel = get(tab.getAttribute("aria-controls"));
      if (targetPanel) targetPanel.setAttribute("aria-labelledby", tab.id);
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
    const select = get(ids.select);
    const mode = get(ids.mode);
    const folder = get(ids.folder);
    const runBtn = get(ids.runBtn);
    const folderName = get(ids.folderName);
    const settings = get(ids.settings);
    const prefixField = get(ids.prefixField);
    let files = [];
    if (folder) {
      folder.onchange = () => {
        files = [...folder.files];
        folder.value = ""; // Allow reselecting the same directory after edits.
        const paths = files.filter(file => /\.html$/i.test(file.name)).map(file => file.webkitRelativePath || file.name);
        if (select) {
          select.replaceChildren(...paths.map(path => new Option(path, path)));
          const index = paths.find(path => /^(?:[^/]+\/)?index\.html$/i.test(path));
          if (index) select.value = index;
          if (!paths.length) select.add(new Option("未找到 HTML 文件", ""));
          select.disabled = !paths.length;
        }
        if (runBtn) runBtn.disabled = !paths.length;
        if (folderName) {
          folderName.textContent = files.length
            ? (files[0].webkitRelativePath || files[0].name).split("/")[0] + " · " + files.length + " 个文件"
            : "选择项目文件夹";
        }
      };
    }
    if (settings) {
      settings.addEventListener("change", () => {
        if (prefixField && mode) prefixField.hidden = mode.value !== "prefix";
        resetResults();
        const noHtml = select ? select.disabled : !files.length;
        setStatus(
          !files.length ? "等待选择文件夹" : noHtml ? "请选择包含 HTML 的文件夹" : "准备就绪",
          noHtml && files.length ? "warn" : ""
        );
      });
    }
    return { resetResults, getFiles: () => files, showResults };
  }

  return { setup, resetResults, showResults };
}

const defaultController = createPackagerController(DEFAULT_IDS);

export function setupPackager(setStatus) {
  return defaultController.setup(setStatus);
}

export function showResults(html, css, logs) {
  return defaultController.showResults(html, css, logs);
}
