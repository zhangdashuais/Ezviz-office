import { createPackagerController } from "./module-inline.js";

function initInlinePackager(config) {
  const {
    platform,
    ids,
    defaultBaseUrl,
    cdnHostPattern,
    uploadApi = "https://fs.ezvizlife.com/upload.php"
  } = config;

  const isBv = platform === "bv";
  const runBtn = document.getElementById(ids.runBtn);
  const statusEl = document.getElementById(ids.status);
  const outputEl = document.getElementById(ids.output);
  const cssOutputEl = document.getElementById(ids.cssOutput);
  const cssDownloadBtn = document.getElementById(ids.cssDownloadBtn);
  const includeHeadCheckbox = document.getElementById(ids.includeHeadCheckbox);
  const includeBodyCheckbox = document.getElementById(ids.includeBodyCheckbox);
  const settings = document.getElementById(ids.settings);
  const htmlSelect = document.getElementById(ids.select);
  const imageModeSelect = document.getElementById(ids.mode);
  const imageBaseInput = document.getElementById(ids.imageBaseInput);

  if (!runBtn || !statusEl || !outputEl || !settings || !htmlSelect) return;

  const controller = createPackagerController(ids);
  const { resetResults, getFiles, showResults } = controller.setup(setStatus);

  function setStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = "status" + (type ? " " + type : "");
  }

  function downloadResult(content, fileName, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function normalizePath(path) {
    return path.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
  }

  function toText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("读取文件失败: " + file.name));
      reader.readAsText(file);
    });
  }

  function isRemote(url) {
    return /^(https?:)?\/\//i.test(url);
  }

  function isRelativeLocalUrl(url) {
    const lower = String(url || "").toLowerCase().trim();
    if (!lower) return false;
    if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("//")) return false;
    if (lower.startsWith("data:") || lower.startsWith("javascript:") || lower.startsWith("#")) return false;
    return true;
  }

  function dirname(path) {
    const normalized = path.replace(/\\/g, "/");
    const idx = normalized.lastIndexOf("/");
    return idx >= 0 ? normalized.slice(0, idx + 1) : "";
  }

  function resolveRelative(baseDir, ref) {
    const baseParts = baseDir.split("/").filter(Boolean);
    const refParts = ref.split("/");

    for (const part of refParts) {
      if (!part || part === ".") continue;
      if (part === "..") {
        baseParts.pop();
      } else {
        baseParts.push(part);
      }
    }

    return baseParts.join("/");
  }

  function findFileContent(fileMap, indexDir, refPath) {
    const raw = refPath.split("?")[0].split("#")[0];
    const normalizedRaw = normalizePath(raw);

    if (fileMap.has(normalizedRaw)) {
      return fileMap.get(normalizedRaw);
    }

    const resolved = normalizePath(resolveRelative(indexDir, raw));
    if (fileMap.has(resolved)) {
      return fileMap.get(resolved);
    }

    for (const [k, v] of fileMap.entries()) {
      if (k.endsWith("/" + normalizedRaw) || k.endsWith(normalizedRaw)) {
        return v;
      }
    }

    return null;
  }

  function normalizeBaseUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) return defaultBaseUrl;
    return raw.endsWith("/") ? raw : raw + "/";
  }

  function replaceImageBasePaths(content, baseUrl) {
    const targetBase = normalizeBaseUrl(baseUrl);
    let parentCount = 0;
    let localCount = 0;
    const contentWithBase = content.replace(/(^|[\s"'(=,])(\.\.\/|\.\/)?images\//g, (_, separator, prefix) => {
      if (prefix === "../") parentCount++;
      else localCount++;
      return separator + targetBase;
    });
    return { content: contentWithBase, parentCount, localCount };
  }

  function normalizeDotDotImagePaths(content) {
    const matches = content.match(/\.\.\/images\//g) || [];
    return {
      content: content.replace(/\.\.\/images\//g, "images/"),
      replaceCount: matches.length
    };
  }

  function splitUrlSuffix(url) {
    const q = url.indexOf("?");
    const h = url.indexOf("#");
    const idx = q === -1 ? h : (h === -1 ? q : Math.min(q, h));
    if (idx === -1) {
      return { pathPart: url, suffix: "" };
    }
    return { pathPart: url.slice(0, idx), suffix: url.slice(idx) };
  }

  function looksLikeImagePath(urlPath) {
    const clean = String(urlPath || "").toLowerCase();
    return /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/.test(clean);
  }

  function findFileBlob(fileBlobMap, indexDir, refPath) {
    const normalizedRaw = normalizePath(refPath);
    if (fileBlobMap.has(normalizedRaw)) {
      return fileBlobMap.get(normalizedRaw);
    }

    const resolved = normalizePath(resolveRelative(indexDir, refPath));
    if (fileBlobMap.has(resolved)) {
      return fileBlobMap.get(resolved);
    }

    const pathParts = normalizedRaw.split("/").filter(Boolean);
    const structuralTail = pathParts.length > 1 ? pathParts.slice(1).join("/") : normalizedRaw;
    const structuralMatches = [...fileBlobMap.entries()].filter(([key]) =>
      key === structuralTail || key.endsWith("/" + structuralTail)
    );
    if (structuralMatches.length === 1) {
      return structuralMatches[0][1];
    }

    const exactSuffixMatches = [...fileBlobMap.entries()].filter(([key]) =>
      key.endsWith("/" + normalizedRaw) || key.endsWith(normalizedRaw)
    );
    if (exactSuffixMatches.length === 1) {
      return exactSuffixMatches[0][1];
    }

    return null;
  }

  function collectImageCandidates(htmlText) {
    const attrPattern = /\b(?:src|href)=(["'])([^"']+)\1/gi;
    const srcsetPattern = /\bsrcset=(["'])(.*?)\1/gis;
    const cssUrlPattern = /url\(([^)]+)\)/gi;

    const items = [];
    let match;

    while ((match = attrPattern.exec(htmlText)) !== null) {
      items.push(match[2].trim());
    }

    while ((match = srcsetPattern.exec(htmlText)) !== null) {
      const srcsetValue = match[2];
      for (const item of srcsetValue.split(",")) {
        const part = item.trim();
        if (!part) continue;
        const urlPart = part.replace(/\s+\d+(?:\.\d+)?[wx]\s*$/i, "");
        items.push(urlPart);
      }
    }

    while ((match = cssUrlPattern.exec(htmlText)) !== null) {
      const raw = match[1].trim().replace(/^['"]|['"]$/g, "");
      items.push(raw);
    }

    const unique = [];
    const seen = new Set();
    for (const item of items) {
      if (!item || seen.has(item)) continue;
      seen.add(item);
      unique.push(item);
    }
    return unique;
  }

  async function uploadAsset(file) {
    const localForm = new FormData();
    localForm.append("file", file, file.name);
    localForm.append("uploadApi", uploadApi);
    localForm.append("platform", platform);
    const localResponse = await fetch("/api/assets/upload-image", { method: "POST", body: localForm });
    const localPayload = await localResponse.json().catch(() => ({}));
    if (localResponse.ok && localPayload.ok && localPayload.url) return localPayload.url;
    throw new Error(localPayload.error || `素材上传失败（HTTP ${localResponse.status}）`);
  }

  async function uploadRemoteScript(remoteUrl) {
    const response = await fetch("/api/assets/upload-remote-script", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: remoteUrl, platform, uploadApi })
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok && payload.ok && payload.url) return payload.url;
    throw new Error(payload.error || `远程脚本上传失败（HTTP ${response.status}）`);
  }

  function replaceAttrUrls(htmlText, mapping) {
    return htmlText.replace(/(\b(?:src|href)=(["']))([^"']+)(\2)/gi, (full, prefix, _q, oldUrl, suffix) => {
      const next = Object.prototype.hasOwnProperty.call(mapping, oldUrl) ? mapping[oldUrl] : oldUrl;
      return prefix + next + suffix;
    });
  }

  function replaceSrcsetUrls(htmlText, mapping) {
    return htmlText.replace(/(\bsrcset=(["']))(.*?)(\2)/gis, (full, prefix, _q, value, suffix) => {
      const nextItems = value.split(",").map((item) => {
        const trimmed = item.trim();
        if (!trimmed) return item;
        const descriptor = trimmed.match(/\s+(\d+(?:\.\d+)?[wx])\s*$/i)?.[1] || "";
        const oldUrl = descriptor ? trimmed.slice(0, trimmed.length - descriptor.length).trimEnd() : trimmed;
        const replaced = Object.prototype.hasOwnProperty.call(mapping, oldUrl) ? mapping[oldUrl] : oldUrl;
        return descriptor ? (replaced + " " + descriptor) : replaced;
      });
      return prefix + nextItems.join(", ") + suffix;
    });
  }

  function replaceCssUrl(htmlText, mapping) {
    return htmlText.replace(/url\(([^)]+)\)/gi, (full, raw) => {
      const stripped = raw.trim();
      const hasQuote = (stripped.startsWith('"') && stripped.endsWith('"')) || (stripped.startsWith("'") && stripped.endsWith("'"));
      const oldUrl = hasQuote ? stripped.slice(1, -1) : stripped;
      const replaced = Object.prototype.hasOwnProperty.call(mapping, oldUrl) ? mapping[oldUrl] : oldUrl;
      if (hasQuote) {
        const quote = stripped[0];
        return "url(" + quote + replaced + quote + ")";
      }
      return "url(" + replaced + ")";
    });
  }

  async function replaceHtmlImageUrlsByUpload(htmlText, fileBlobMap, indexDir, existingMapping, referenceMapping) {
    const candidates = collectImageCandidates(htmlText);
    const mapping = existingMapping || {};
    const warnings = [];
    const uploadTasks = [];

    for (const rawUrl of candidates) {
      if (Object.prototype.hasOwnProperty.call(mapping, rawUrl)) continue;
      if (!isRelativeLocalUrl(rawUrl)) continue;

      const split = splitUrlSuffix(rawUrl);
      if (!looksLikeImagePath(split.pathPart)) continue;

      const fileBlob = findFileBlob(fileBlobMap, indexDir, split.pathPart);
      if (!fileBlob) {
        warnings.push("Skip image(missing file): " + rawUrl);
        continue;
      }

      uploadTasks.push({ rawUrl, fileBlob, suffix: split.suffix });
    }

    const concurrency = 8;
    let cursor = 0;
    async function uploadNext() {
      while (cursor < uploadTasks.length) {
        const task = uploadTasks[cursor++];
        try {
          const uploaded = await uploadAsset(task.fileBlob);
          mapping[task.rawUrl] = uploaded + task.suffix;
        } catch (err) {
          const msg = err && err.message ? err.message : String(err);
          if (referenceMapping && referenceMapping[task.rawUrl]) {
            mapping[task.rawUrl] = referenceMapping[task.rawUrl];
            warnings.push("Image upload failed, using store.html reference: " + task.rawUrl + ", reason: " + msg);
          } else {
            warnings.push("Skip image(upload failed): " + task.rawUrl + ", reason: " + msg);
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, uploadTasks.length) }, uploadNext));
    let replaced = replaceAttrUrls(htmlText, mapping);
    replaced = replaceSrcsetUrls(replaced, mapping);
    replaced = replaceCssUrl(replaced, mapping);

    return {
      content: replaced,
      replaceCount: Object.keys(mapping).length,
      mapping,
      warnings
    };
  }

  function normalizeListItems(root) {
    if (!window.EzvizInlineOutput?.requiredListItemStyleValue) {
      throw new Error("Inline list-item rules are not loaded.");
    }
    const style = window.EzvizInlineOutput.requiredListItemStyleValue();
    const items = Array.from(root.querySelectorAll("li"));
    items.forEach((item) => {
      item.setAttribute("style", style);
    });
    return items.length;
  }

  function sanitizeGeneratedCss(cssText) {
    const arialMatches = cssText.match(/font-family\s*:\s*Arial\s*,\s*sans-serif\s*;?/gi) || [];
    let tempCss = cssText.replace(/font-family\s*:\s*Arial\s*,\s*sans-serif\s*;?/gi, "");

    const sansSerifMatches = tempCss.match(/font-family\s*:\s*sans-serif\s*;?/gi) || [];
    tempCss = tempCss.replace(/font-family\s*:\s*sans-serif\s*;?/gi, "");

    const ulOlRulePattern = /ul\s*,\s*ol\s*\{\s*margin-top\s*:\s*0px\s*;\s*margin-bottom\s*:\s*10px\s*;\s*padding-left\s*:\s*40px\s*;\s*\}/gi;
    const ulOlMatches = tempCss.match(ulOlRulePattern) || [];
    tempCss = tempCss.replace(ulOlRulePattern, "");

    return {
      css: tempCss,
      removedArialCount: arialMatches.length,
      removedSansSerifCount: sansSerifMatches.length,
      removedUlOlRuleCount: ulOlMatches.length
    };
  }

  function findStoreReferenceAssets(fileMap) {
    const storeEntry = [...fileMap.entries()].find(([key]) => key.endsWith("/store.html") || key === "store.html");
    const htmlText = storeEntry ? String(storeEntry[1] || "") : "";
    const cssUrl = htmlText.match(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["']/i)?.[1]
      || htmlText.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["']/i)?.[1]
      || "";
    const scriptUrls = [...htmlText.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>/gi)].map((match) => match[1]);
    const webflowJsUrl = scriptUrls.find((url) => cdnHostPattern.test(url) && /\.js(?:[?#].*)?$/i.test(url))
      || scriptUrls.find((url) => /webflow\.js(?:[?#].*)?$/i.test(url))
      || "";
    return { cssUrl, webflowJsUrl };
  }

  function buildStoreReferenceImageMapping(inputHtml, fileMap) {
    const storeEntry = [...fileMap.entries()].find(([key]) => key.endsWith("/store.html") || key === "store.html");
    if (!storeEntry) return {};

    const sourceUrls = collectImageCandidates(inputHtml)
      .filter((url) => isRelativeLocalUrl(url) && looksLikeImagePath(splitUrlSuffix(url).pathPart));
    const storeUrls = collectImageCandidates(String(storeEntry[1] || ""))
      .filter((url) => {
        const split = splitUrlSuffix(url);
        return /^https:\/\//i.test(url) && cdnHostPattern.test(url) && looksLikeImagePath(split.pathPart);
      });
    const mapping = {};
    sourceUrls.forEach((url, index) => {
      if (storeUrls[index]) mapping[url] = storeUrls[index];
    });
    return mapping;
  }

  function buildResult(inputHtml, fileMap, fileBlobMap, indexPath) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(inputHtml, "text/html");

    const indexDir = dirname(indexPath);
    const cssBlocks = [];
    let webflowScriptFile = null;
    let webflowScriptType = "";
    const thirdPartyScripts = [];
    const warnings = [];

    const head = doc.head;
    if (head) {
      const headStyles = head.querySelectorAll("style");
      headStyles.forEach((styleEl, i) => {
        cssBlocks.push(`/* inline-style-from-head-${i + 1} */\n${styleEl.textContent || ""}`);
      });

      const cssLinks = head.querySelectorAll("link[rel~='stylesheet'][href]");
      cssLinks.forEach((linkEl) => {
        const href = linkEl.getAttribute("href") || "";
        const cssFileName = href.split(/[?#]/, 1)[0].split("/").pop().toLowerCase();
        if (cssFileName === "normalize.css" || cssFileName === "webflow.css") {
          warnings.push("Skipped Webflow base CSS: " + href);
          return;
        }
        if (isRemote(href)) {
          warnings.push("跳过远程 CSS: " + href);
          return;
        }

        const cssText = findFileContent(fileMap, indexDir, href);
        if (cssText == null) {
          warnings.push("未找到 CSS 文件: " + href);
          return;
        }

        cssBlocks.push(`/* ${href} */\n${cssText}`);
      });
    }

    if (isBv) {
      if (!window.EzvizInlineOutput?.classifyBottomScript || !window.EzvizInlineOutput?.isNoConflictInlineScript) {
        throw new Error("Inline script rules are not loaded.");
      }
      const bodyScripts = Array.from(doc.body.querySelectorAll("script"));
      bodyScripts.forEach((scriptEl) => {
        const src = scriptEl.getAttribute("src");
        if (!src) {
          if (window.EzvizInlineOutput.isNoConflictInlineScript(scriptEl.textContent || "")) {
            scriptEl.remove();
          }
          return;
        }
        const kind = window.EzvizInlineOutput.classifyBottomScript(src);
        if (kind === "webflowjs") {
          if (!isRemote(src)) {
            const raw = src.split("?")[0].split("#")[0];
            const found = findFileBlob(fileBlobMap, indexDir, raw);
            if (found) {
              webflowScriptFile = found;
              webflowScriptType = scriptEl.getAttribute("type") || "text/javascript";
            } else {
              warnings.push("未找到 JS 文件: " + src);
            }
          } else {
            thirdPartyScripts.push({ src, isRemote: true });
          }
        } else if (kind === "thirdparty") {
          thirdPartyScripts.push({ src, isRemote: isRemote(src) });
        }
        scriptEl.remove();
      });
      if (!webflowScriptFile) {
        webflowScriptFile = findFileBlob(fileBlobMap, indexDir, "js/webflow.js")
          || findFileBlob(fileBlobMap, indexDir, "webflow.js");
      }
    } else {
      const allScripts = Array.from(doc.querySelectorAll("script[src]"));
      allScripts.forEach((scriptEl) => {
        const src = scriptEl.getAttribute("src") || "";
        const scriptFileName = src.split(/[?#]/, 1)[0].split("/").pop().toLowerCase();
        const isJquery = /^jquery(?:[-.].*)?\.js$/.test(scriptFileName);

        if (isJquery) {
          return;
        }

        if (scriptFileName !== "webflow.js") {
          warnings.push("Skipped non-webflow JS: " + src);
          return;
        }

        if (isRemote(src)) {
          webflowScriptFile = null;
          return;
        }

        const raw = src.split("?")[0].split("#")[0];
        webflowScriptFile = findFileBlob(fileBlobMap, indexDir, raw);
        if (!webflowScriptFile) {
          warnings.push("未找到 JS 文件: " + src);
          return;
        }

        webflowScriptType = scriptEl.getAttribute("type") || "text/javascript";
      });

      allScripts.forEach((node) => node.remove());
    }

    const normalizedListItemCount = isBv ? 0 : normalizeListItems(doc.body);
    if (!window.EzvizCssScope?.scopeCss || !window.EzvizCssScope?.pruneUnusedCssClasses
      || !window.EzvizCssScope?.replaceLogicalCssProperties
      || !window.EzvizCssScope?.replaceLogicalCssDeclarations) {
      throw new Error("CSS scope module is not loaded.");
    }
    let inlineLogicalReplacedCount = 0;
    doc.body.querySelectorAll("style").forEach((styleEl) => {
      const converted = window.EzvizCssScope.replaceLogicalCssProperties(styleEl.textContent || "");
      if (converted.replacedCount) {
        styleEl.textContent = converted.css;
        inlineLogicalReplacedCount += converted.replacedCount;
      }
    });
    doc.body.querySelectorAll("[style]").forEach((el) => {
      const styleAttr = el.getAttribute("style");
      if (!styleAttr) return;
      const converted = window.EzvizCssScope.replaceLogicalCssDeclarations(styleAttr);
      if (converted.replacedCount) {
        el.setAttribute("style", converted.css);
        inlineLogicalReplacedCount += converted.replacedCount;
      }
    });
    const rawStyleContent = cssBlocks.join("\n\n");
    if (!window.EzvizInlineOutput?.normalizeNumberedClasses) {
      throw new Error("Inline class normalization module is not loaded.");
    }
    const normalized = window.EzvizInlineOutput.normalizeNumberedClasses(doc.body.innerHTML.trim(), rawStyleContent);
    const includeHead = !!includeHeadCheckbox?.checked;
    const stylesheetLink = '<link rel="stylesheet" href="__EZVIZ_REMOTE_CSS__">';
    const bodyInner = `<div class="page page-webflow">${includeHead ? "" : stylesheetLink + "\n"}${normalized.html}`;
    const cssStats = sanitizeGeneratedCss(normalized.css);
    const prunedCss = window.EzvizCssScope.pruneUnusedCssClasses(cssStats.css, bodyInner);
    const mergedCss = window.EzvizCssScope.mergeMobileBreakpoints(prunedCss.css);
    const cssForLogical = isBv ? mergedCss : window.EzvizInlineOutput.appendRequiredCss(mergedCss);
    const logicalCss = window.EzvizCssScope.replaceLogicalCssProperties(cssForLogical);
    const cssContent = window.EzvizCssScope.scopeCss(logicalCss.css, ".page.page-webflow");
    const logicalCssReplacedCount = logicalCss.replacedCount + inlineLogicalReplacedCount;

    if (!window.EzvizInlineOutput?.buildScriptBlock) {
      throw new Error("Inline script builder is not loaded.");
    }
    const scriptPlaceholder = "__EZVIZ_SCRIPT_BLOCK__";

    if (!window.EzvizInlineOutput?.wrap) {
      throw new Error("Inline output module is not loaded.");
    }
    const resultRaw = window.EzvizInlineOutput.wrap(
      [bodyInner, scriptPlaceholder].join("\n"),
      stylesheetLink,
      { includeHead, includeBody: !!includeBodyCheckbox?.checked }
    );

    if (!webflowScriptFile) {
      warnings.push("Webflow JS upload pending: missing local js/webflow.js");
    }

    return {
      resultRaw,
      stylesheetLink,
      scriptPlaceholder,
      cssContent,
      webflowScriptFile,
      webflowScriptType,
      thirdPartyScripts,
      warnings,
      cssStats,
      prunedCss,
      logicalCssReplacedCount,
      normalizedListItemCount
    };
  }

  async function processBvThirdPartyScripts(thirdPartyScripts, fileMap, indexDir, isUploadMode) {
    const urls = [];
    const warnings = [];
    for (const item of thirdPartyScripts) {
      const src = item.src;
      if (!isUploadMode) {
        urls.push(src);
        continue;
      }
      if (window.EzvizInlineOutput.isTrustedDirectScriptHost(src)) {
        urls.push(src);
        continue;
      }
      if (item.isRemote) {
        try {
          const uploadedUrl = await uploadRemoteScript(src);
          urls.push(uploadedUrl);
        } catch (err) {
          warnings.push(`第三方脚本上传失败，保留原地址: ${src} - ${err?.message || String(err)}`);
          urls.push(src);
        }
        continue;
      }
      const cleanPath = src.split(/[?#]/, 1)[0];
      const scriptText = findFileContent(fileMap, indexDir, cleanPath);
      if (scriptText == null) {
        warnings.push("未找到本地第三方脚本: " + src);
        urls.push(src);
        continue;
      }
      try {
        let fileName = cleanPath.split("/").pop() || "script.js";
        if (!/\.js$/i.test(fileName)) fileName += ".js";
        const scriptFile = new File([scriptText], fileName, { type: "text/javascript" });
        const uploadedUrl = await uploadAsset(scriptFile);
        urls.push(uploadedUrl);
      } catch (err) {
        warnings.push(`本地脚本上传失败，保留原地址: ${src} - ${err?.message || String(err)}`);
        urls.push(src);
      }
    }
    return { urls, warnings };
  }

  async function run() {
    const files = getFiles();
    if (!files.length) {
      setStatus("请先选择项目文件夹", "warn");
      return;
    }

    settings.disabled = true;
    resetResults();
    setStatus(isBv ? "正在读取文件并通过 BV 接口打包，请稍候..." : "正在读取文件并处理，请稍候...");

    try {
      const fileMap = new Map();
      const fileBlobMap = new Map();

      for (const file of files) {
        const rel = normalizePath(file.webkitRelativePath || file.name);
        fileBlobMap.set(rel, file);

        const ext = (file.name.split(".").pop() || "").toLowerCase();
        if (!["html", "css", "js"].includes(ext)) {
          continue;
        }

        const text = await toText(file);
        fileMap.set(rel, text);
      }

      const indexEntry = normalizePath(htmlSelect.value);
      if (!indexEntry) {
        throw new Error("上传内容中没有找到可处理的 HTML 文件");
      }

      const indexHtml = fileMap.get(indexEntry) || "";
      const {
        resultRaw,
        stylesheetLink,
        scriptPlaceholder,
        cssContent,
        webflowScriptFile,
        webflowScriptType,
        thirdPartyScripts,
        warnings,
        cssStats,
        prunedCss,
        logicalCssReplacedCount,
        normalizedListItemCount
      } = buildResult(indexHtml, fileMap, fileBlobMap, indexEntry);

      const normalizedImagePathResult = normalizeDotDotImagePaths(resultRaw);
      const normalizedResultRaw = normalizedImagePathResult.content;
      const normalizedCssPathResult = normalizeDotDotImagePaths(cssContent);
      let normalizedCssContent = normalizedCssPathResult.content;

      const imageConfig = {
        mode: imageModeSelect ? imageModeSelect.value : "upload",
        baseUrl: imageBaseInput ? imageBaseInput.value.trim() : defaultBaseUrl
      };

      const indexDir = dirname(indexEntry);
      let result = normalizedResultRaw;
      let cssUrl = "";
      let webflowJsUrl = "";
      let thirdPartyScriptUrls = [];
      let replaceMessage = "";
      const imageWarnings = [];
      const referenceAssets = findStoreReferenceAssets(fileMap);
      const referenceImageMapping = buildStoreReferenceImageMapping(indexHtml, fileMap);

      if (imageConfig.mode === "upload") {
        const uploaded = await replaceHtmlImageUrlsByUpload(
          normalizedResultRaw,
          fileBlobMap,
          indexDir,
          {},
          referenceImageMapping
        );
        result = uploaded.content;
        imageWarnings.push(...uploaded.warnings);

        const uploadedCssImages = await replaceHtmlImageUrlsByUpload(
          normalizedCssContent,
          fileBlobMap,
          indexDir,
          uploaded.mapping,
          referenceImageMapping
        );
        normalizedCssContent = uploadedCssImages.content;
        imageWarnings.push(...uploadedCssImages.warnings);

        // The shared Webflow uploader relies on content sniffing. Keeping the
        // uploaded CSS on one line prevents it being rejected as text/plain.
        const uploadCssContent = window.EzvizInlineOutput.compactCssForUpload(normalizedCssContent);
        const cssFile = new File([uploadCssContent], "webflow.css", { type: "text/css" });
        try {
          cssUrl = await uploadAsset(cssFile);
        } catch (err) {
          cssUrl = referenceAssets.cssUrl || "";
          imageWarnings.push("CSS upload failed" + (cssUrl ? ", using store.html stylesheet reference: " : ", falling back to inline <style>: ") + (err?.message || String(err)));
        }

        if (webflowScriptFile) {
          try {
            webflowJsUrl = await uploadAsset(webflowScriptFile);
          } catch (err) {
            webflowJsUrl = referenceAssets.webflowJsUrl || "";
            imageWarnings.push("Webflow JS upload failed" + (webflowJsUrl ? ", using store.html script reference: " : ": ") + (err?.message || String(err)));
          }
        }

        if (isBv && thirdPartyScripts.length) {
          const thirdParty = await processBvThirdPartyScripts(thirdPartyScripts, fileMap, indexDir, true);
          thirdPartyScriptUrls = thirdParty.urls;
          imageWarnings.push(...thirdParty.warnings);
        }

        replaceMessage = [
          `Asset upload replacement completed (${isBv ? "BV · app=beansview · flag=files" : "EZVIZ · app=mall · flag=static"}):`,
          `Images replaced: ${Object.keys(uploaded.mapping).length}`,
          `CSS: ${cssUrl || (isBv ? "inline <style> fallback" : "not generated")}`,
          `Webflow JS: ${webflowJsUrl || "not generated"}`,
          ...(isBv ? [`Third-party JS: ${thirdPartyScriptUrls.length}`] : [])
        ].join("\n");
      } else {
        const replaced = replaceImageBasePaths(normalizedResultRaw, imageConfig.baseUrl);
        const replacedCss = replaceImageBasePaths(normalizedCssContent, imageConfig.baseUrl);
        result = replaced.content;
        normalizedCssContent = replacedCss.content;
        if (isBv && thirdPartyScripts.length) {
          thirdPartyScriptUrls = thirdPartyScripts.map((item) => item.src);
        }
        replaceMessage = [
          "Image prefix replacement completed:",
          `../images/ -> ${normalizeBaseUrl(imageConfig.baseUrl)} : ${replaced.parentCount}`,
          `images/ -> ${normalizeBaseUrl(imageConfig.baseUrl)} : ${replaced.localCount}`,
          `CSS images/ -> ${normalizeBaseUrl(imageConfig.baseUrl)} : ${replacedCss.localCount}`
        ].join("\n");
      }

      if (cssUrl) {
        result = result.replace("__EZVIZ_REMOTE_CSS__", cssUrl);
      } else if (isBv) {
        result = result.replace(stylesheetLink, `<style>${normalizedCssContent}</style>`);
      } else {
        result = result.replace(
          "__EZVIZ_REMOTE_CSS__",
          "data:text/css;charset=utf-8," + encodeURIComponent(normalizedCssContent)
        );
      }

      if (!webflowJsUrl && !isBv) {
        webflowJsUrl = "js/webflow.js";
      } else if (!webflowJsUrl && isBv && webflowScriptFile) {
        webflowJsUrl = "js/webflow.js";
      }

      const scriptBlock = window.EzvizInlineOutput.buildScriptBlock({
        platform,
        webflowJsUrl,
        webflowScriptType,
        thirdPartyScriptUrls
      });
      result = result.replace(scriptPlaceholder, scriptBlock);
      result = window.EzvizInlineOutput.restoreAmpersands(result);

      outputEl.value = result;

      if (cssOutputEl) cssOutputEl.value = normalizedCssContent;
      if (cssDownloadBtn) cssDownloadBtn.disabled = !normalizedCssContent;
      downloadResult(result, "store.html", "text/html;charset=utf-8");

      const summaryMessage = [
        `Platform: ${isBv ? "BV (h5-v2 / beansview / files / mfs.beansview.com)" : "EZVIZ (h5-v2 / mall / static / mfs.ezvizlife.com)"}`,
        `Normalized ../images/ -> images/: HTML ${normalizedImagePathResult.replaceCount}, CSS ${normalizedCssPathResult.replaceCount}`,
        replaceMessage,
        `Removed font-family Arial/sans-serif: ${cssStats.removedArialCount + cssStats.removedSansSerifCount}`,
        `Removed ul/ol default reset blocks: ${cssStats.removedUlOlRuleCount}`,
        `Removed unused CSS selectors: ${prunedCss.removedSelectorCount}`,
        `Replaced logical CSS properties: ${logicalCssReplacedCount}`,
        ...(isBv ? [] : [`Normalized list items: ${normalizedListItemCount}`])
      ].join("\n");

      showResults(result, normalizedCssContent, [summaryMessage, ...warnings, ...imageWarnings]);
      setStatus(isBv ? "已生成 BV 版 store.html，详情见下方结果。" : "已生成 store.html，详情见下方结果。", "ok");
    } catch (err) {
      setStatus("处理失败: " + (err && err.message ? err.message : String(err)), "warn");
    } finally {
      settings.disabled = false;
    }
  }

  runBtn.addEventListener("click", run);
  cssDownloadBtn?.addEventListener("click", () => {
    if (cssOutputEl.value) downloadResult(cssOutputEl.value, "webflow.scoped.css", "text/css;charset=utf-8");
  });
}

initInlinePackager({
  platform: "ezviz",
  defaultBaseUrl: "https://mfs.ezvizlife.com/",
  cdnHostPattern: /mfs\.ezvizlife\.com\//i,
  ids: {
    panel: "inlineEzvizPanel",
    settings: "packSettings",
    folder: "folderInput",
    folderName: "folderName",
    select: "htmlSelect",
    mode: "imageModeSelect",
    prefixField: "prefixField",
    imageBaseInput: "imageBaseInput",
    includeHeadCheckbox: "inlineIncludeHeadCheckbox",
    includeBodyCheckbox: "inlineIncludeBodyCheckbox",
    status: "status",
    runBtn: "runBtn",
    output: "output",
    cssOutput: "cssOutput",
    cssDownloadBtn: "cssDownloadBtn",
    reviewSummary: "reviewSummary",
    riskList: "riskList",
    riskCount: "riskCount",
    logResult: "logResult"
  }
});

initInlinePackager({
  platform: "bv",
  defaultBaseUrl: "https://mfs.beansview.com/",
  cdnHostPattern: /mfs\.beansview\.com\//i,
  ids: {
    panel: "inlineBvPanel",
    settings: "bvPackSettings",
    folder: "bvFolderInput",
    folderName: "bvFolderName",
    select: "bvHtmlSelect",
    mode: "bvImageModeSelect",
    prefixField: "bvPrefixField",
    imageBaseInput: "bvImageBaseInput",
    includeHeadCheckbox: "bvInlineIncludeHeadCheckbox",
    includeBodyCheckbox: "bvInlineIncludeBodyCheckbox",
    status: "bvStatus",
    runBtn: "bvRunBtn",
    output: "bvOutput",
    cssOutput: "bvCssOutput",
    cssDownloadBtn: "bvCssDownloadBtn",
    reviewSummary: "bvReviewSummary",
    riskList: "bvRiskList",
    riskCount: "bvRiskCount",
    logResult: "bvLogResult"
  }
});
