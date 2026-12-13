const crypto = require("crypto");
const {
  generateLocalI18nDatasheet,
  generateTextTranslationWorkbook,
  readLocalI18nPathDefaults,
  saveLocalI18nPathDefaults
} = require("./local-i18n-datasheet");

const SITE_LANGUAGE_NEEDLES = {
  hq: ["english"], us: ["english"], uk: ["english"], eu: ["english"],
  ca: ["english"], au: ["english"], in: ["english"], my: ["english"], af: ["english"],
  cis: ["russian"], de: ["german", "deutsch"], fr: ["french", "france"],
  be: ["dutch", "nederlands", "belgie"], it: ["italian", "italiano"], es: ["spanish-", "espanol"],
  pl: ["polish", "polski"], cz: ["czech"], nl: ["dutch", "nederlands"],
  tr: ["turkish"], ro: ["romanian"], th: ["thai"], vn: ["vietnamese"],
  jp: ["japanese"], kr: ["korean"], id: ["indonesian", "indonesia"],
  br: ["brazilian portuguese", "portuguese - brazil"],
  la: ["spanish(latin)", "latin america"], arg: ["spanish(latin)", "latin america"],
  ar: ["arabic"], sa: ["arabic"], cn: ["chinese", "繁体中文", "简体中文"]
};

const LANGUAGE_HEADER_CODES = [
  ["english", "en"], ["russian", "ru"], ["hungarian", "hu"], ["german", "de"],
  ["italian", "it"], ["czech", "cs"], ["slovak", "sk"], ["french", "fr"],
  ["francais", "fr"], ["france", "fr"],
  ["polish", "pl"], ["dutch", "nl"], ["brazilian portuguese", "pt"],
  ["portuguese", "pt"], ["spanish", "es"], ["romanian", "ro"], ["korean", "ko"],
  ["thai", "th"], ["vietnamese", "vi"], ["japanese", "ja"], ["arabic", "ar"],
  ["indonesian", "id"], ["turkish", "tr"], ["finnish", "fi"], ["greek", "el"],
  ["繁体中文", "zh"], ["简体中文", "zh"], ["chinese", "zh"]
];

const LANGUAGE_ROW_NEEDLES = {
  en: ["english", "united states", "united kingdom"],
  ru: ["russian", "русский"], de: ["deutsch", "german"],
  fr: ["francais", "france", "belgique"], it: ["italian", "italiano"],
  es: ["espanol", "spanish"], pl: ["polska", "polish"], cs: ["cesko", "czech"],
  nl: ["nederlands", "belgie", "dutch"], pt: ["brasil", "portuguese"],
  tr: ["turkiye", "turkish"], ro: ["romania", "romanian"],
  ar: ["arabic", "العربية"], th: ["thai", "ประเทศไทย"],
  id: ["indonesia", "indonesian"], vi: ["viet nam", "vietnamese"],
  ja: ["japan", "japanese"], ko: ["korea", "korean"], zh: ["chinese", "中文"]
};

function normalizedLanguageText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function languageHeaderCode(header) {
  const normalized = normalizedLanguageText(header);
  return LANGUAGE_HEADER_CODES.find(([needle]) => normalized.includes(needle))?.[1] || "";
}

function languageRowScore(candidate, siteCode, languageHeader = "") {
  const code = String(siteCode || "").trim().toLowerCase();
  const langCode = String(candidate?.langCode || "").trim().toLowerCase();
  const actualLanguageCode = langCode.split("-")[0];
  const expectedLanguageCode = languageHeaderCode(languageHeader);
  const text = normalizedLanguageText(candidate?.rowText);
  const needles = (SITE_LANGUAGE_NEEDLES[code] || [code]).map(normalizedLanguageText);
  let score = needles.reduce((total, needle) => total + (needle && text.includes(needle) ? 20 : 0), 0);

  if (expectedLanguageCode && actualLanguageCode) {
    score += actualLanguageCode === expectedLanguageCode ? 300 : -300;
  }
  if (expectedLanguageCode) {
    const expectedNeedles = LANGUAGE_ROW_NEEDLES[expectedLanguageCode] || [];
    if (expectedNeedles.some((needle) => text.includes(normalizedLanguageText(needle)))) score += 200;
  }

  // The backend can expose two packages in the same account, e.g. fr-CA and
  // fr-FR. The locale region is the strongest signal for the target site.
  if (code && new RegExp(`-${code}$`, "i").test(langCode)) score += 100;
  if (code && text.includes(`-${code}store`)) score += 40;
  return score;
}

function chooseLanguageRowCandidate(candidates, siteCode, languageHeader = "") {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  return candidates
    .map((candidate, index) => ({
      candidate,
      index,
      score: languageRowScore(candidate, siteCode, languageHeader)
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)[0].candidate;
}

function assertLanguagePackageMatchesHeader(fileInfo, languageHeader, site) {
  const expected = languageHeaderCode(languageHeader);
  const actual = String(fileInfo?.langCode || "").trim().toLowerCase().split("-")[0];
  if (expected && actual && expected !== actual) {
    throw new Error(
      `${site?.name || site?.siteCode || "站点"} 语种校验失败：Datasheet 列为 ${languageHeader}`
      + `，但后台语言包为 ${fileInfo.langCode}（${fileInfo.languageRow || "未知语言行"}）。已停止上传。`
    );
  }
}

function chooseLanguageTemplateCandidate(actions, languageHeader) {
  const expected = languageHeaderCode(languageHeader);
  if (!expected) return null;
  return actions.map((item, index) => {
    const match = String(item?.href || "").match(/[?&]lang_code=([^&#]+)/i);
    const langCode = match ? decodeURIComponent(match[1]) : "";
    return { item, index, langCode };
  }).find(({ item, langCode }) =>
    /download\s+language\s+template/i.test(String(item?.text || ""))
    && langCode.toLowerCase().split("-")[0] === expected
  ) || null;
}

function languageDownloadUrl(pageUrl, endpoint, langCode) {
  const pageOrigin = new URL(pageUrl).origin;
  const resolved = new URL(endpoint || "/language/down", pageUrl);
  if (pageOrigin !== "https://shop.ezvizlife.com"
    || resolved.origin !== pageOrigin
    || resolved.pathname !== "/language/down"
    || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i.test(langCode)) return "";
  return `${resolved.origin}${resolved.pathname}?lang_code=${encodeURIComponent(langCode)}`;
}

function createLanguagePackageFeature(deps) {
  const { fs, path, logLine } = deps;

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function safeDownloadName(value) {
  const name = path.basename(String(value || "language-package.xlsx"));
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");
}

async function findLanguageRow(page, siteCode, languageHeader = "") {
  const rows = page.locator("tr");
  const rowCount = await rows.count();
  const rowCandidates = [];
  for (let index = 0; index < rowCount; index += 1) {
    const row = rows.nth(index);
    const actions = row.locator("a,button,[ng-click]");
    const labels = await actions.evaluateAll((elements) => elements.map((element) => [
      element.innerText || element.textContent || "",
      element.getAttribute("title") || "",
      element.getAttribute("aria-label") || "",
      element.getAttribute("ng-click") || "",
      element.getAttribute("href") || ""
    ].join(" ").replace(/\s+/g, " ").trim())).catch(() => []);
    const downloadIndex = labels.findIndex((label) => /download/i.test(label));
    const editIndex = labels.findIndex((label) => /edit/i.test(label));
    if (downloadIndex >= 0 && editIndex >= 0) {
      const langCode = await actions.nth(downloadIndex).evaluate((element) => {
        try {
          const scope = window.angular?.element(element).scope();
          return String(scope?.lang?.lang_code || scope?.langCode || "");
        } catch {
          return "";
        }
      }).catch(() => "");
      rowCandidates.push({
        row,
        rowText: (await row.innerText().catch(() => "")).replace(/\s+/g, " ").trim(),
        langCode,
        downloadAction: actions.nth(downloadIndex),
        editAction: actions.nth(editIndex)
      });
    }
  }
  if (rowCandidates.length) return chooseLanguageRowCandidate(rowCandidates, siteCode, languageHeader);
  const globalActions = page.locator("a:visible,button:visible,[ng-click]:visible");
  const globalMetadata = await globalActions.evaluateAll((elements) => elements.map((element) => ({
    text: (element.innerText || element.textContent || "").replace(/\s+/g, " ").trim(),
    ngClick: element.getAttribute("ng-click") || "",
    title: element.getAttribute("title") || "",
    href: element.getAttribute("href") || "",
    langCode: (() => {
      try {
        const scope = window.angular?.element(element).scope();
        return String(scope?.lang?.lang_code || scope?.langCode || "");
      } catch {
        return "";
      }
    })(),
    rowText: (() => {
      let current = element.parentElement;
      for (let depth = 0; current && depth < 8; depth += 1, current = current.parentElement) {
        const text = (current.innerText || current.textContent || "")
          .replace(/\s+/g, " ").trim();
        if (/download/i.test(text) && /edit/i.test(text) && text.length < 500) return text;
      }
      return "";
    })()
  }))).catch(() => []);
  const downloadIndexes = globalMetadata
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => /^download$/i.test(item.text) || /^download\s*\(/i.test(item.ngClick));
  const selectedCandidate = chooseLanguageRowCandidate(
    downloadIndexes.map(({ item, index }) => ({
      rowText: item.rowText || item.text || item.ngClick,
      langCode: item.langCode,
      actionIndex: index,
      metadata: item
    })),
    siteCode,
    languageHeader
  );
  const matchedDownload = selectedCandidate
    ? { item: selectedCandidate.metadata, index: selectedCandidate.actionIndex }
    : downloadIndexes[0];
  const downloadIndex = matchedDownload?.index ?? -1;
  const selectedDownload = matchedDownload?.item;
  const editIndex = globalMetadata.findIndex((item) => {
    const isEdit = /^edit$/i.test(item.text) || /^edit\s*\(/i.test(item.ngClick);
    if (!isEdit) return false;
    if (selectedDownload?.langCode) return item.langCode === selectedDownload.langCode;
    return item.rowText && item.rowText === selectedDownload?.rowText;
  });
  if (downloadIndex >= 0 && editIndex >= 0) {
    const downloadAction = globalActions.nth(downloadIndex);
    return {
      row: null,
      rowText: selectedDownload?.rowText
        || selectedDownload?.langCode
        || "当前语言包",
      langCode: selectedDownload?.langCode || "",
      downloadAction,
      editAction: globalActions.nth(editIndex)
    };
  }
  const template = chooseLanguageTemplateCandidate(globalMetadata, languageHeader);
  if (template) {
    return {
      row: null,
      rowText: template.item.text,
      langCode: template.langCode,
      downloadAction: globalActions.nth(template.index),
      editAction: null
    };
  }
  const diagnostics = await page.evaluate(() => [...document.querySelectorAll(
    "a,button,[ng-click],[title],[aria-label]"
  )].filter((element) => {
    const visible = !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
    const label = [
      element.innerText || element.textContent || "",
      element.getAttribute("title") || "",
      element.getAttribute("aria-label") || "",
      element.getAttribute("ng-click") || "",
      element.getAttribute("href") || ""
    ].join(" ");
    return visible && /download|edit|language/i.test(label);
  }).slice(0, 40).map((element) => ({
    tag: element.tagName,
    text: (element.innerText || element.textContent || "").replace(/\s+/g, " ").trim(),
    title: element.getAttribute("title") || "",
    ariaLabel: element.getAttribute("aria-label") || "",
    ngClick: element.getAttribute("ng-click") || "",
    href: element.getAttribute("href") || "",
    rowText: (element.closest("tr")?.innerText || "").replace(/\s+/g, " ").trim()
  }))).catch(() => []);
  const visibleText = await page.locator("body").innerText().catch(() => "");
  throw new Error(
    "Language Management 中没有找到同时包含 Download 和 Edit 的语言行。"
    + `候选控件：${JSON.stringify(diagnostics)}；页面文本：${visibleText.slice(0, 1200)}`
  );
}

async function downloadLanguagePackage(page, rowInfo, logs) {
  const href = await rowInfo.downloadAction.getAttribute("href").catch(() => "");
  const ngClick = await rowInfo.downloadAction.getAttribute("ng-click").catch(() => "");
  const scopedLangCode = await rowInfo.downloadAction.evaluate((element) => {
    try {
      const scope = window.angular?.element(element).scope();
      return String(scope?.lang?.lang_code || scope?.langCode || "");
    } catch {
      return "";
    }
  }).catch(() => "");
  const langCode = String(rowInfo.langCode || scopedLangCode || "").trim();
  const directEndpoint = await page.evaluate(() => window.MALL_AJAX_URL?.download || "").catch(() => "");
  const directUrl = languageDownloadUrl(page.url(), directEndpoint, langCode);
  let download = null;
  if (!directUrl) {
    const downloadPromise = page.waitForEvent("download", { timeout: 30000 }).catch(() => null);
    await rowInfo.downloadAction.click();
    download = await downloadPromise;
  }
  const outputDir = path.resolve("runtime", "language-package-roundtrip");
  fs.mkdirSync(outputDir, { recursive: true });
  let fileName;
  let filePath;
  let sourceUrl = "";
  if (download) {
    fileName = safeDownloadName(download.suggestedFilename());
    filePath = path.join(outputDir, `${Date.now()}-${fileName}`);
    await download.saveAs(filePath);
    sourceUrl = download.url();
  } else if (directUrl || (href && !/^javascript:/i.test(href))) {
    const resolvedUrl = directUrl || new URL(href, page.url()).href;
    const response = await page.request.get(resolvedUrl, { timeout: 60000 });
    if (!response.ok()) {
      throw new Error(`语言包下载失败（HTTP ${response.status()}）。`);
    }
    const disposition = response.headers()["content-disposition"];
    const named = disposition?.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1];
    fileName = safeDownloadName(named ? decodeURIComponent(named) : "language-package.xlsx");
    filePath = path.join(outputDir, `${Date.now()}-${fileName}`);
    fs.writeFileSync(filePath, await response.body());
    sourceUrl = resolvedUrl;
  } else {
    throw new Error(
      "语言包下载失败：按钮未提供可用链接或浏览器下载。"
      + `语言代码=${langCode || "未识别"}，按钮动作=${ngClick || "无"}，当前页面=${page.url()}。`
    );
  }
  const stat = fs.statSync(filePath);
  const result = {
    fileName,
    filePath,
    sourceUrl,
    size: stat.size,
    sha256: sha256File(filePath)
  };
  logLine(logs, `语言包已下载：${fileName} / ${stat.size} bytes / SHA-256 ${result.sha256}`);
  return result;
}

async function downloadCurrentLanguagePackageForPage(page, site, logs, languageHeader = "") {
  await page.goto("https://shop.ezvizlife.com/language/index", {
    waitUntil: "domcontentloaded",
    timeout: 60000
  }).catch(() => {});
  await page.waitForTimeout(2500);
  const rowInfo = await findLanguageRow(page, site?.siteCode, languageHeader);
  logLine(logs, `选中 ${site?.name || site?.siteCode || "当前站点"} 语言行：${rowInfo.rowText}`);
  const downloaded = await downloadLanguagePackage(page, rowInfo, logs);
  const langCode = String(rowInfo.langCode || "").trim()
    || inferLangCodeFromFile({ originalname: downloaded.fileName });
  if (!langCode) {
    throw new Error("无法从语言行或下载文件名识别 lang_code。");
  }
  const result = {
    ...downloaded,
    langCode,
    languageRow: rowInfo.rowText
  };
  assertLanguagePackageMatchesHeader(result, languageHeader, site);
  return result;
}

async function uploadLanguagePackageForPage(page, fileInfo, logs) {
  if (!fileInfo?.filePath || !fs.existsSync(fileInfo.filePath)) {
    throw new Error("待上传的语言包文件不存在。");
  }
  const langCode = String(fileInfo.langCode || "").trim()
    || inferLangCodeFromFile({ originalname: fileInfo.fileName });
  if (!langCode) throw new Error("待上传语言包缺少 lang_code。");
  const fileName = safeDownloadName(
    fileInfo.fileName || path.basename(fileInfo.filePath)
  );
  const response = await page.request.post(
    "https://shop.ezvizlife.com/language/upload",
    {
      multipart: {
        lang_code: langCode,
        file: {
          name: fileName,
          mimeType: /\.xlsx$/i.test(fileName)
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "application/vnd.ms-excel",
          buffer: fs.readFileSync(fileInfo.filePath)
        }
      },
      timeout: 60000
    }
  );
  const responseText = await response.text().catch(() => "");
  let responseJson = null;
  try {
    responseJson = JSON.parse(responseText);
  } catch {}
  const backendRejected = responseJson && (
    responseJson.status === false
    || Number(responseJson.code || 200) >= 400
  );
  if (!response.ok() || backendRejected) {
    throw new Error(
      responseJson?.msg
      || responseJson?.message
      || `语言包上传失败（HTTP ${response.status()}）：${responseText.slice(0, 300)}`
    );
  }
  logLine(logs, `语言包直接上传完成：${fileName} / lang_code=${langCode} / HTTP ${response.status()}`);
  return {
    uploadUrl: "https://shop.ezvizlife.com/language/upload",
    langCode,
    fileName,
    status: response.status(),
    response: responseJson || responseText.slice(0, 1000)
  };
}

function inferLangCodeFromFile(file) {
  const name = path.basename(file?.originalname || file?.filename || "");
  const match = name.match(/^([a-z]{2}(?:-[A-Z]{2})?)/);
  return match ? match[1] : "";
}

  return {
    downloadCurrentLanguagePackageForPage,
    uploadLanguagePackageForPage,
    generateLocalI18nDatasheet: (body) => generateLocalI18nDatasheet(body || {}),
    generateTextTranslationWorkbook: (body) => generateTextTranslationWorkbook(body || {}),
    readLocalI18nPathDefaults,
    saveLocalI18nPathDefaults
  };
}

module.exports = {
  createLanguagePackageFeature,
  chooseLanguageRowCandidate,
  languageRowScore,
  languageHeaderCode,
  assertLanguagePackageMatchesHeader,
  chooseLanguageTemplateCandidate,
  languageDownloadUrl
};
