const crypto = require("node:crypto");
const path = require("node:path");

const ECADMIN_ROOT_URL = "https://ecadmin.ys7.com/";
const DOWNLOAD_CENTER_URL = "https://ecadmin.ys7.com/#/app-support/Support/SupportOvs/SupportDownloadCenter/SupportDownloadInfo/SupportDownloadInfoList?table%5Bpage%5D=1&table%5BpageSize%5D=20";
const DOWNLOAD_CREATE_URL = "https://ecadmin.ys7.com/#/app-support/Support/SupportOvs/SupportDownloadCenter/SupportDownloadInfo/SupportDownloadInfoCreate";
const DOWNLOAD_UPDATE_URL_PREFIX = "https://ecadmin.ys7.com/#/app-support/Support/SupportOvs/SupportDownloadCenter/SupportDownloadInfo/SupportDownloadInfoUpdate?downloadId=";
const DOWNLOAD_LIST_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/download_info/list";
const DOWNLOAD_GET_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/download_info/get";
const DOWNLOAD_CREATE_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/json/support/ecadmin/download_info/create";
const DOWNLOAD_UPDATE_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/json/support/ecadmin/download_info/update";
const DOWNLOAD_TYPES_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/download_type/gets";
const DOWNLOAD_LEVEL2_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/download_info/gets_for_level2";
const SUPPORT_PRODUCTS_API = "https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/product/gets";
const OVS_UPLOAD_API = "https://fs.ezvizlife.com/upload.php";

const ALLOWED_DATASHEET_EXTS = new Set([".pdf", ".zip", ".rar", ".exe", ".xls", ".xlsx"]);
const ALLOWED_COVER_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif"]);
const MAX_COVER_BYTES = 512 * 1024;
const MAX_DATASHEET_BYTES = 100 * 1024 * 1024;

const DEFAULT_DOWNLOAD_TYPES = [
  { downloadTypeId: "I0PQVbfGbpddO265wwVtm", pathname: "Product-Datasheet", title: "Product Datasheet" },
  { downloadTypeId: "umiEJbE-CGe5knO50_W6j", pathname: "Firmware-and-Software", title: "Firmware and Software" },
  { downloadTypeId: "ea7KvFouJY2rglG1Pq7PF", pathname: "Limited-Warranty", title: "Limited Warranty" },
  { downloadTypeId: "J_S19mi4--GOipXCVdQGQ", pathname: "test-report", title: "Test Report" },
  { downloadTypeId: "qtlMBKoWfWUXGPzQboTCT", pathname: "Other", title: "Other" }
];

const DEFAULT_DATASHEET_LEVEL2 = [
  { downloadId: "jSsTS1LyX712C5hpSJfBL", title: "Security Cameras", weight: 1 },
  { downloadId: "sE1vSD0fTCa5K7qT2YrTl", title: "Smart Home", weight: 2 },
  { downloadId: "5JJ4lGo3BGdPz3ZVXEvO_", title: "Alarm & Sensor", weight: 3 },
  { downloadId: "zVzX9oIVuB3Lvoa9hkAIL", title: "NVR", weight: 4 },
  { downloadId: "OlNfnQASWnHi_48uukdxa", title: "Network", weight: 5 },
  { downloadId: "iLrOVtSSNqGRAAhoQvOmR", title: "Action Camera", weight: 6 }
];

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizeDownloadTitle(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function isTruthyFlag(value) {
  return value === true || ["1", "true", "on", "yes"].includes(String(value ?? "").trim().toLowerCase());
}

function maskAccount(raw) {
  const value = normalizeText(raw);
  if (!value) return "";
  const atIndex = value.indexOf("@");
  if (atIndex > 0) {
    const local = value.slice(0, atIndex);
    const domain = value.slice(atIndex);
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***${domain}`;
  }
  if (value.length <= 2) return `${value[0]}*`;
  return `${value.slice(0, 2)}***${value.slice(-1)}`;
}

function slugifyPathname(title) {
  const text = String(title ?? "").normalize("NFKC").trim().toLowerCase();
  if (!text) return "";
  return text
    .replace(/&/g, "and")
    .replace(/\+/g, "plus")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function inferProductTitleFromFileName(fileName) {
  const base = path.basename(String(fileName || ""), path.extname(String(fileName || "")));
  return normalizeText(
    base
      .replace(/[\-_]+/g, " ")
      .replace(/\(\s*\d+\s*\)$/g, "")
      .replace(/\b\d{3,4}\s*x\s*\d{3,4}\b/gi, "")
      .replace(/\b(?:product\s+)?datasheet\b/gi, "")
      .replace(/\b(?:user\s+)?manual\b/gi, "")
      .replace(/\b(?:quick\s+start\s+guide|qsg)\b/gi, "")
      .replace(/\b(?:cover|icon|thumb|thumbnail|logo)\b/gi, "")
      .replace(/\bv\d+(?:\.\d+)*\b$/gi, "")
  );
}

function buildExtendUrl(downloadId, title) {
  if (!downloadId) return "";
  return `https://support.ezviz.com/backend/api/ecadmin_support_download_info_extend?download_id=${encodeURIComponent(String(downloadId))}&language_title=${encodeURIComponent(normalizeText(title))}`;
}

function extractListRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.data?.list)) return payload.data.list;
  if (Array.isArray(payload?.data?.rows)) return payload.data.rows;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function extractRecordDetail(payload) {
  if (payload && typeof payload === "object" && payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)) {
    return payload.data;
  }
  return payload && typeof payload === "object" ? payload : null;
}

function recordTypeLabel(row) {
  return normalizeText(
    row?.typeTitle
    || row?.downloadTypeName
    || row?.typeName
    || row?.downloadType?.name
    || row?.fileTypeName
    || row?.categoryName
    || ""
  );
}

function isDatasheetRow(row) {
  return /datasheet/i.test(recordTypeLabel(row)) || /datasheet/i.test(String(row?.typeCode || ""));
}

function pickDownloadRecord(rows, productName, downloadId = "", preferredTypeTitle = "") {
  const list = Array.isArray(rows) ? rows : [];
  const targetId = normalizeText(downloadId);
  if (targetId) {
    const exactId = list.find((row) => String(row?.downloadId ?? row?.id ?? "") === targetId);
    return {
      record: exactId || null,
      candidates: list.slice(0, 10),
      ambiguous: false,
      reason: exactId ? "" : `未在 UMP 下载中心找到 downloadId=${targetId} 的记录。`
    };
  }

  const normalizedProduct = normalizeDownloadTitle(productName);
  if (!normalizedProduct) {
    return { record: null, candidates: [], ambiguous: false, reason: "请填写产品名称以匹配 UMP 下载中心记录。" };
  }

  const exactTitle = list.filter((row) => normalizeDownloadTitle(row?.title) === normalizedProduct);
  const typeNeedle = normalizeDownloadTitle(preferredTypeTitle);
  const typeMatches = typeNeedle
    ? exactTitle.filter((row) => normalizeDownloadTitle(recordTypeLabel(row)) === typeNeedle)
    : exactTitle.filter(isDatasheetRow);
  const preferred = typeMatches.length ? typeMatches : exactTitle;

  if (preferred.length === 1) {
    return { record: preferred[0], candidates: preferred, ambiguous: false, reason: "" };
  }
  if (preferred.length > 1) {
    return {
      record: null,
      candidates: preferred.slice(0, 10),
      ambiguous: true,
      reason: `UMP 下载中心存在 ${preferred.length} 条同名「${normalizeText(productName)}」记录，请指定 downloadId 后重试，避免误覆盖。`
    };
  }
  return {
    record: null,
    candidates: list.slice(0, 10),
    ambiguous: false,
    reason: `未在 UMP 下载中心找到标题精确匹配「${normalizeText(productName)}」的记录。`
  };
}

function matchSupportProduct(products, query) {
  const list = Array.isArray(products) ? products : [];
  const needle = normalizeDownloadTitle(query);
  if (!needle) return { product: null, ambiguous: false, candidates: [] };
  const exact = list.filter((item) => normalizeDownloadTitle(item?.productTitle) === needle);
  if (exact.length === 1) return { product: exact[0], ambiguous: false, candidates: exact };
  if (exact.length > 1) return { product: null, ambiguous: true, candidates: exact.slice(0, 10) };
  const byIdentity = list.filter((item) => String(item?.productIdentity ?? "") === normalizeText(query));
  if (byIdentity.length === 1) return { product: byIdentity[0], ambiguous: false, candidates: byIdentity };
  return { product: null, ambiguous: false, candidates: [] };
}

function downloadRecordFingerprint(record) {
  const material = JSON.stringify({
    downloadId: String(record?.downloadId ?? ""),
    title: normalizeText(record?.title),
    direct: String(record?.direct ?? ""),
    cover: String(record?.cover ?? ""),
    uploadType: record?.uploadType ?? null
  });
  return crypto.createHash("sha256").update(material).digest("hex");
}

function validateUploadFiles({ datasheetFile, coverFile, requireDatasheet = false, requireCover = false }) {
  if (requireDatasheet && !datasheetFile) {
    throw new Error("请上传资料文件（支持 .pdf/.zip/.rar/.exe/.xls/.xlsx）。");
  }
  if (requireCover && !coverFile) {
    throw new Error("在 UMP 新增记录时必须上传图标文件（支持 .jpg/.jpeg/.png/.gif，≤ 500 KB）。");
  }
  if (datasheetFile) {
    const ext = path.extname(datasheetFile.originalname || datasheetFile.path || "").toLowerCase();
    if (!ALLOWED_DATASHEET_EXTS.has(ext)) {
      throw new Error(`UMP 资料文件仅支持 ${[...ALLOWED_DATASHEET_EXTS].join(" / ")} 格式。`);
    }
    if (Number(datasheetFile.size || 0) > MAX_DATASHEET_BYTES) {
      throw new Error("UMP 资料文件大小不得超过 100 MB。");
    }
  }
  if (coverFile) {
    const ext = path.extname(coverFile.originalname || coverFile.path || "").toLowerCase();
    if (!ALLOWED_COVER_EXTS.has(ext)) {
      throw new Error("UMP 图标仅支持 jpg、jpeg、png 或 gif 格式。");
    }
    if (Number(coverFile.size || 0) > MAX_COVER_BYTES) {
      throw new Error("UMP 图标大小不得超过 500 KB。");
    }
  }
}

function createEcadminDownloadCenter({ getContext, ensureLoggedIn, profileDir, logLine }) {
  const emitLog = (logs, message) => {
    if (typeof logLine === "function") logLine(logs, message);
    else if (Array.isArray(logs)) logs.push(String(message ?? ""));
  };
  let opening;
  let busyLabel = "";
  let catalogCache = null;

  async function runExclusive(label, fn) {
    if (busyLabel) {
      const error = new Error(`UMP 浏览器正被「${busyLabel}」占用，请等待当前任务完成后再试。`);
      error.code = "UMP_BROWSER_BUSY";
      error.status = 409;
      throw error;
    }
    busyLabel = label || "UMP 任务";
    try {
      return await fn();
    } finally {
      busyLabel = "";
    }
  }

  async function waitForListResponse(page, timeout = 30000) {
    const response = await page.waitForResponse(async (res) => {
      if (!res.ok() || res.url() !== DOWNLOAD_LIST_API || res.request().method() !== "POST") return false;
      const data = await res.json().catch(() => null);
      return Array.isArray(data?.data?.data) || Array.isArray(data?.data) || Array.isArray(data);
    }, { timeout }).catch(() => null);
    if (!response) return null;
    return response.json().catch(() => null);
  }

  async function waitForDetailResponse(page, timeout = 30000) {
    const response = await page.waitForResponse(async (res) => {
      if (!res.ok() || res.url() !== DOWNLOAD_GET_API || res.request().method() !== "POST") return false;
      const data = await res.json().catch(() => null);
      return Boolean(extractRecordDetail(data)?.downloadId);
    }, { timeout }).catch(() => null);
    if (!response) return null;
    return extractRecordDetail(await response.json().catch(() => null));
  }

  async function ensureDomesticRegion(page, logs = []) {
    const pageText = await page.evaluate(() => document.body.innerText.slice(0, 1200)).catch(() => "");
    if (!page.url().includes("#/error/404") && !/没有权限或者页面不存在/.test(pageText) && /服务中心/.test(pageText)) {
      return false;
    }
    const euTrigger = page.getByText("欧洲", { exact: true }).first();
    if (!(await euTrigger.count())) return false;
    emitLog(logs, "检测到 UMP 当前区域为「欧洲」，正在切换回「国内」以访问海外支持下载中心…");
    await euTrigger.hover().catch(() => {});
    await euTrigger.click().catch(() => {});
    await page.waitForTimeout(800);
    const cnOption = page.getByText("国内", { exact: true }).first();
    if (await cnOption.isVisible().catch(() => false)) {
      await cnOption.click().catch(() => {});
      await page.waitForTimeout(3500);
      return true;
    }
    return false;
  }

  async function openListPage(logs = []) {
    const context = await getContext(profileDir);
    const page = context.pages().find((p) => !p.isClosed()) || await context.newPage();
    await page.bringToFront();

    let listPayloadPromise = waitForListResponse(page, 60000);
    await ensureLoggedIn(page, DOWNLOAD_CENTER_URL, {}, logs);
    let listPayload = await listPayloadPromise;

    if (!listPayload || page.url().includes("#/error/404") || page.url().split("?")[0] !== DOWNLOAD_CENTER_URL.split("?")[0]) {
      const switched = await ensureDomesticRegion(page, logs);
      if (!switched) {
        emitLog(logs, "UMP 下载中心首次跳转未就绪，重新加载海外支持下载中心列表…");
        await page.goto(ECADMIN_ROOT_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
        await page.waitForTimeout(2500);
        await ensureDomesticRegion(page, logs);
      }
      listPayloadPromise = waitForListResponse(page, 45000);
      await page.goto(DOWNLOAD_CENTER_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      if (page.url().includes("#/error/404")) {
        await page.evaluate((url) => { window.location.href = url; }, DOWNLOAD_CENTER_URL).catch(() => {});
        await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      }
      listPayload = await listPayloadPromise;
    }

    if (!listPayload || page.url().split("?")[0] !== DOWNLOAD_CENTER_URL.split("?")[0]) {
      throw new Error("下载中心列表未加载，请在打开的窗口核对登录状态、顶部区域（需选「国内」）和访问权限。");
    }
    return { page, initialRows: extractListRows(listPayload) };
  }

  async function open() {
    return runExclusive("打开下载中心", async () => {
      const { page } = await openListPage([]);
      return { url: page.url() };
    });
  }

  async function searchListByTitle(page, productName, logs = []) {
    if (page.url().split("?")[0] !== DOWNLOAD_CENTER_URL.split("?")[0]) {
      const initPromise = waitForListResponse(page, 30000);
      await page.goto(DOWNLOAD_CENTER_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      await initPromise;
    }
    const titleInput = page.locator('input[placeholder="标题"]').first();
    if (!(await titleInput.count())) {
      throw new Error("未在 UMP 下载中心列表页找到「标题」搜索输入框。");
    }
    let searchPromise = waitForListResponse(page, 20000);
    await titleInput.fill(productName);
    await titleInput.press("Enter");
    let payload = await searchPromise;
    if (!payload) {
      const searchButton = page.getByRole("button", { name: /搜索|查询/ }).first();
      if (await searchButton.count()) {
        searchPromise = waitForListResponse(page, 20000);
        await searchButton.click();
        payload = await searchPromise;
      }
    }
    if (!payload) {
      throw new Error(`在 UMP 下载中心搜索「${productName}」超时。`);
    }
    const rows = extractListRows(payload);
    emitLog(logs, `UMP 下载中心搜索「${productName}」返回 ${rows.length} 条记录。`);
    return rows;
  }

  async function openEditRecord(page, downloadId) {
    const targetUrl = `${DOWNLOAD_UPDATE_URL_PREFIX}${encodeURIComponent(String(downloadId))}`;
    const detailPromise = waitForDetailResponse(page, 30000);
    const nav = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => null);
    if (nav === null) {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    }
    const detail = await detailPromise;
    if (!detail?.downloadId) {
      throw new Error(`未能读取 UMP 记录详情（downloadId=${downloadId}）。`);
    }
    await page.getByText("上传类型", { exact: true }).waitFor({ timeout: 15000 }).catch(() => {});
    return detail;
  }

  async function openCreatePageWithCatalog(page) {
    let typesPayload = null;
    let productsPayload = null;
    const onResponse = async (res) => {
      if (!res.ok() || res.request().method() !== "POST") return;
      if (res.url() === DOWNLOAD_TYPES_API) {
        typesPayload = await res.json().catch(() => null);
      } else if (res.url() === SUPPORT_PRODUCTS_API) {
        productsPayload = await res.json().catch(() => null);
      }
    };
    page.on("response", onResponse);
    try {
      const nav = await page.goto(DOWNLOAD_CREATE_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => null);
      if (nav === null) {
        await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      }
      await page.getByText("快捷转换", { exact: true }).waitFor({ timeout: 20000 });
      await page.waitForTimeout(800);
    } finally {
      page.off("response", onResponse);
    }
    const downloadTypes = Array.isArray(typesPayload?.data) && typesPayload.data.length
      ? typesPayload.data
      : DEFAULT_DOWNLOAD_TYPES;
    const products = Array.isArray(productsPayload?.data) ? productsPayload.data : [];
    return { downloadTypes, products };
  }

  async function selectDropdownOption(page, formItemLocator, optionText, timeout = 12000) {
    const input = formItemLocator.locator("input").first();
    if (!(await input.count())) {
      throw new Error(`未找到下拉选择控件（目标项：${optionText}）。`);
    }
    await input.click();
    await page.waitForTimeout(300);
    const exactOption = page.locator(".el-select-dropdown:visible .el-select-dropdown__item")
      .filter({ hasText: new RegExp(`^\\s*${optionText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") })
      .first();
    if (await exactOption.count()) {
      await exactOption.click({ timeout });
      await page.waitForTimeout(300);
      return true;
    }
    const partialOption = page.locator(".el-select-dropdown:visible .el-select-dropdown__item")
      .filter({ hasText: optionText })
      .first();
    if (await partialOption.count()) {
      await partialOption.click({ timeout });
      await page.waitForTimeout(300);
      return true;
    }
    await page.keyboard.press("Escape").catch(() => {});
    return false;
  }

  async function uploadOnEditPage(page, inputSelector, filePath, label, logs) {
    const fileInput = page.locator(inputSelector).first();
    if (!(await fileInput.count())) {
      throw new Error(`UMP 表单未找到「${label}」上传控件（${inputSelector}）。`);
    }
    const uploadPromise = page.waitForResponse(
      (res) => res.request().method() === "POST" && res.url() === OVS_UPLOAD_API,
      { timeout: 120000 }
    );
    await fileInput.setInputFiles(filePath);
    const response = await uploadPromise;
    const payload = await response.json().catch(() => null);
    if (!response.ok() || payload?.status !== true || !payload?.uri) {
      throw new Error(`UMP「${label}」上传失败：${payload?.msg || payload?.message || `HTTP ${response.status()}`}`);
    }
    emitLog(logs, `UMP「${label}」上传成功：${payload.uri}`);
    return { uri: String(payload.uri), fullUrl: String(payload.full_url || "") };
  }

  async function fetchCatalogOnPage(page, logs = [], forceRefresh = false) {
    if (!forceRefresh && catalogCache && Date.now() - catalogCache.fetchedAt < 10 * 60 * 1000) {
      return catalogCache;
    }
    const { downloadTypes, products } = await openCreatePageWithCatalog(page);
    let level2List = DEFAULT_DATASHEET_LEVEL2;
    const level2Promise = page.waitForResponse(
      (res) => res.ok() && res.request().method() === "POST" && res.url() === DOWNLOAD_LEVEL2_API,
      { timeout: 10000 }
    ).catch(() => null);
    const fileTypeFormItem = page.locator(".el-form-item").filter({ hasText: "文件类型" }).first();
    await selectDropdownOption(page, fileTypeFormItem, "Product Datasheet").catch(() => false);
    const level2Res = await level2Promise;
    if (level2Res) {
      const json = await level2Res.json().catch(() => null);
      if (Array.isArray(json?.data) && json.data.length) level2List = json.data;
    }
    catalogCache = {
      fetchedAt: Date.now(),
      downloadTypes,
      level2ByType: { "Product Datasheet": level2List },
      products
    };
    emitLog(logs, `已读取 UMP 目录：文件类型 ${downloadTypes.length} 个、Datasheet 二级分类 ${level2List.length} 个、关联产品 ${products.length} 个。`);
    return catalogCache;
  }

  async function getCatalog({ refresh = false } = {}, logs = []) {
    return runExclusive("读取 UMP 目录", async () => {
      const { page } = await openListPage(logs);
      const catalog = await fetchCatalogOnPage(page, logs, Boolean(refresh));
      return {
        downloadTypes: catalog.downloadTypes,
        level2ByType: catalog.level2ByType,
        productCount: catalog.products.length,
        products: catalog.products.slice(0, 500)
      };
    });
  }

  async function searchRecords({ query = "" } = {}, logs = []) {
    return runExclusive("搜索 UMP 记录", async () => {
      const { page, initialRows } = await openListPage(logs);
      const keyword = normalizeText(query);
      const rows = keyword ? await searchListByTitle(page, keyword, logs) : initialRows;
      return {
        query: keyword,
        total: rows.length,
        records: rows.slice(0, 50).map((row) => ({
          downloadId: String(row.downloadId || ""),
          title: normalizeText(row.title),
          typeTitle: recordTypeLabel(row),
          pathname: String(row.pathname || ""),
          cover: String(row.cover || ""),
          state: row.state,
          weight: row.weight ?? 0,
          updatedAt: String(row.updatedAt || row.createdAt || "")
        }))
      };
    });
  }

  async function previewReplaceOnPage(page, { productName, datasheetFile, coverFile, downloadId = "", downloadTypeTitle = "" }, logs = []) {
    const name = normalizeText(productName);
    if (!datasheetFile && !coverFile) {
      const reason = "未上传 UMP Datasheet 或图标文件，已自动跳过。";
      emitLog(logs, reason);
      return {
        mode: "ump-datasheet-preview",
        action: "replace",
        productName: name,
        skipped: true,
        readyCount: 0,
        skippedCount: 1,
        failedCount: 0,
        reason,
        results: [{ status: "skipped", action: "replace", title: `UMP Datasheet · ${name || "未命名"}`, productName: name, reason }]
      };
    }
    validateUploadFiles({ datasheetFile, coverFile });
    if (!name && !normalizeText(downloadId)) {
      throw new Error("请填写产品名称或 Download ID 以匹配 UMP 下载中心记录。");
    }

    const rows = normalizeText(downloadId)
      ? [{ downloadId: normalizeText(downloadId), title: name }]
      : await searchListByTitle(page, name, logs);
    const picked = pickDownloadRecord(rows, name, downloadId, downloadTypeTitle);
    if (!picked.record) {
      const candidateText = picked.candidates
        .map((r) => `${r.title || ""} (${recordTypeLabel(r) || "未知类型"}, downloadId=${r.downloadId || ""})`)
        .join("；");
      return {
        mode: "ump-datasheet-preview",
        action: "replace",
        productName: name,
        readyCount: 0,
        skippedCount: 0,
        failedCount: 1,
        candidates: picked.candidates,
        results: [{
          status: "failed",
          action: "replace",
          title: `UMP 替换 · ${name}`,
          productName: name,
          error: picked.reason + (candidateText ? ` 候选：${candidateText}` : "")
        }]
      };
    }

    const detail = await openEditRecord(page, picked.record.downloadId);
    const fingerprint = downloadRecordFingerprint(detail);
    const recordSummary = {
      downloadId: String(detail.downloadId),
      title: normalizeText(detail.title),
      typeName: recordTypeLabel(picked.record) || recordTypeLabel(detail),
      pathname: String(detail.pathname || ""),
      direct: String(detail.direct || ""),
      cover: String(detail.cover || ""),
      uploadType: detail.uploadType ?? null
    };

    return {
      mode: "ump-datasheet-preview",
      action: "replace",
      productName: name || recordSummary.title,
      readyCount: 1,
      skippedCount: 0,
      failedCount: 0,
      record: recordSummary,
      fingerprint,
      datasheetFileName: datasheetFile?.originalname || (datasheetFile?.path ? path.basename(datasheetFile.path) : ""),
      coverFileName: coverFile?.originalname || (coverFile?.path ? path.basename(coverFile.path) : ""),
      results: [{
        status: "ready",
        action: "replace",
        title: `UMP 替换 · ${recordSummary.title} (ID ${recordSummary.downloadId})`,
        productName: name || recordSummary.title,
        downloadId: recordSummary.downloadId,
        typeTitle: recordSummary.typeName,
        currentDirect: recordSummary.direct,
        currentCover: recordSummary.cover,
        datasheetFileName: datasheetFile?.originalname || "",
        coverFileName: coverFile?.originalname || "",
        fingerprint
      }]
    };
  }

  async function submitReplaceOnPage(page, {
    productName,
    datasheetFile,
    coverFile,
    downloadId = "",
    downloadTypeTitle = "",
    expectedFingerprint = "",
    skipReadbackVerification = false
  }, logs = []) {
    const name = normalizeText(productName);
    const skipReadback = isTruthyFlag(skipReadbackVerification);
    if (!datasheetFile && !coverFile) {
      const reason = "未上传 UMP Datasheet 或图标文件，已自动跳过。";
      emitLog(logs, reason);
      return {
        mode: "ump-datasheet-submit",
        action: "replace",
        productName: name,
        skipped: true,
        completedCount: 0,
        skippedCount: 1,
        failedCount: 0,
        reason,
        results: [{ status: "skipped", action: "replace", title: `UMP 替换 · ${name || "未命名"}`, productName: name, reason }]
      };
    }
    validateUploadFiles({ datasheetFile, coverFile });

    let targetId = normalizeText(downloadId);
    if (!targetId) {
      const rows = await searchListByTitle(page, name, logs);
      const picked = pickDownloadRecord(rows, name, "", downloadTypeTitle);
      if (!picked.record) throw new Error(picked.reason);
      targetId = String(picked.record.downloadId);
    }

    const before = await openEditRecord(page, targetId);
    const currentFp = downloadRecordFingerprint(before);
    if (expectedFingerprint && currentFp !== expectedFingerprint) {
      throw new Error("UMP 下载中心记录在预览后发生变化，请重新预览后再提交。");
    }

    let uploadedDirect = null;
    let uploadedCover = null;
    if (datasheetFile?.path) {
      uploadedDirect = await uploadOnEditPage(page, 'input[type="file"][accept*=".pdf"]', datasheetFile.path, "资料文件", logs);
    }
    if (coverFile?.path) {
      uploadedCover = await uploadOnEditPage(page, 'input[type="file"][accept*=".jpg"]', coverFile.path, "图标文件", logs);
    }

    const updatePromise = page.waitForResponse(
      (res) => res.request().method() === "POST" && res.url() === DOWNLOAD_UPDATE_API,
      { timeout: 60000 }
    );
    const submitBtn = page.getByRole("button", { name: "提交" }).first();
    if (!(await submitBtn.count())) {
      throw new Error("UMP 编辑页未找到「提交」按钮。");
    }
    await submitBtn.click();
    const updateRes = await updatePromise;
    const updateJson = await updateRes.json().catch(() => null);
    const code = Number(updateJson?.code);
    if (!updateRes.ok() || ![0, 200].includes(code)) {
      throw new Error(`UMP 下载记录保存失败：${updateJson?.msg || updateJson?.message || `HTTP ${updateRes.status()}`}`);
    }
    emitLog(logs, `UMP 记录（downloadId=${targetId}）保存接口返回成功。`);

    let afterDirect = uploadedDirect ? uploadedDirect.uri : String(before.direct || "");
    let afterCover = uploadedCover ? uploadedCover.uri : String(before.cover || "");
    if (!skipReadback) {
      const after = await openEditRecord(page, targetId);
      afterDirect = String(after.direct || "");
      afterCover = String(after.cover || "");
      if ((uploadedDirect && afterDirect !== uploadedDirect.uri) || (uploadedCover && afterCover !== uploadedCover.uri)) {
        throw new Error(`UMP 保存后回读不一致：direct=${afterDirect}，cover=${afterCover}`);
      }
      emitLog(logs, `UMP 记录（downloadId=${targetId}）回读核验通过。`);
    } else {
      emitLog(logs, `UMP 记录（downloadId=${targetId}）已按选项跳过保存后回读核验。`);
    }

    const title = normalizeText(before.title) || name;
    return {
      mode: "ump-datasheet-submit",
      action: "replace",
      productName: title,
      skipReadbackVerification: skipReadback,
      completedCount: 1,
      skippedCount: 0,
      failedCount: 0,
      record: {
        downloadId: targetId,
        title,
        beforeDirect: String(before.direct || ""),
        afterDirect,
        beforeCover: String(before.cover || ""),
        afterCover,
        extendUrl: buildExtendUrl(targetId, title)
      },
      results: [{
        status: "completed",
        action: "replace",
        readbackSkipped: skipReadback,
        title: `UMP 替换 · ${title} (ID ${targetId})`,
        productName: title,
        downloadId: targetId,
        beforeDirect: String(before.direct || ""),
        afterDirect,
        beforeCover: String(before.cover || ""),
        afterCover,
        extendUrl: buildExtendUrl(targetId, title)
      }]
    };
  }

  async function previewCreateOnPage(page, item, catalog, logs = []) {
    const title = normalizeText(item.productName || item.title);
    const downloadTypeTitle = normalizeText(item.downloadTypeTitle || "Product Datasheet");
    const level2Title = normalizeText(item.level2Title || "");
    const customPathname = normalizeText(item.pathname || "");
    const computedPathname = customPathname || slugifyPathname(title);
    const productQuery = normalizeText(item.productQuery || (item.autoLinkProduct !== false ? title : ""));

    if (!title) throw new Error("新增 UMP 记录时必须填写产品标题。");
    validateUploadFiles({
      datasheetFile: item.datasheetFile,
      coverFile: item.coverFile,
      requireDatasheet: true,
      requireCover: true
    });

    const rows = await searchListByTitle(page, title, logs);
    const exactSame = rows.filter(
      (row) => normalizeDownloadTitle(row.title) === normalizeDownloadTitle(title)
        && (!downloadTypeTitle || normalizeDownloadTitle(recordTypeLabel(row)) === normalizeDownloadTitle(downloadTypeTitle))
    );
    if (exactSame.length) {
      return {
        status: "failed",
        action: "create",
        title: `UMP 新增 · ${title}`,
        productName: title,
        error: `下载中心已存在同名「${title}」（${downloadTypeTitle}，ID ${exactSame[0].downloadId}），为避免重复创建已阻止新增；如需更新请切换为「替换」或「自动判断」模式。`
      };
    }

    const linked = productQuery ? matchSupportProduct(catalog?.products || [], productQuery) : { product: null, ambiguous: false, candidates: [] };
    const warnings = [];
    if (productQuery && !linked.product) {
      warnings.push({
        message: linked.ambiguous
          ? `Support 关联产品存在 ${linked.candidates.length} 个同名「${productQuery}」，新增时将暂不自动关联产品。`
          : `未在 Support 产品库精确匹配到「${productQuery}」，新增时将不填写关联产品（可在后台补充）。`
      });
    }

    return {
      status: "ready",
      action: "create",
      title: `UMP 新增 · ${title} (${downloadTypeTitle}${level2Title ? ` / ${level2Title}` : ""})`,
      productName: title,
      pathname: computedPathname,
      downloadTypeTitle,
      level2Title,
      linkedProduct: linked.product
        ? {
            productId: linked.product.productId,
            productIdentity: linked.product.productIdentity,
            productTitle: linked.product.productTitle
          }
        : null,
      datasheetFileName: item.datasheetFile?.originalname || "",
      coverFileName: item.coverFile?.originalname || "",
      warnings,
      note: `将新建「${downloadTypeTitle}${level2Title ? ` - ${level2Title}` : ""}」记录，路径 ${computedPathname || "（快捷转换）"}${linked.product ? `，关联产品 ${linked.product.productTitle} | ${linked.product.productIdentity}` : ""}。`
    };
  }

  async function submitCreateOnPage(page, item, logs = []) {
    const title = normalizeText(item.productName || item.title);
    const downloadTypeTitle = normalizeText(item.downloadTypeTitle || "Product Datasheet");
    const level2Title = normalizeText(item.level2Title || "");
    const customPathname = normalizeText(item.pathname || "");
    const weight = Number.isFinite(Number(item.weight)) ? String(Number(item.weight)) : "0";
    const skipReadback = isTruthyFlag(item.skipReadbackVerification);
    const linkedProduct = item.linkedProduct || null;

    validateUploadFiles({
      datasheetFile: item.datasheetFile,
      coverFile: item.coverFile,
      requireDatasheet: true,
      requireCover: true
    });

    // Guard against duplicate creation right before submitting
    const existingRows = await searchListByTitle(page, title, logs);
    const duplicate = existingRows.find(
      (row) => normalizeDownloadTitle(row.title) === normalizeDownloadTitle(title)
        && normalizeDownloadTitle(recordTypeLabel(row)) === normalizeDownloadTitle(downloadTypeTitle)
    );
    if (duplicate) {
      throw new Error(`下载中心已存在同名「${title}」（ID ${duplicate.downloadId}），已阻止重复新增。`);
    }

    await openCreatePageWithCatalog(page);

    // 1. Title
    const titleFormItem = page.locator(".el-form-item").filter({ hasText: /^标题/ }).first();
    await titleFormItem.locator("input").first().fill(title);

    // 2. Pathname
    const pathFormItem = page.locator(".el-form-item").filter({ hasText: /^路径/ }).first();
    if (customPathname) {
      await pathFormItem.locator("input").first().fill(customPathname);
    } else {
      const convertBtn = pathFormItem.getByRole("button", { name: "快捷转换" }).first();
      if (await convertBtn.count()) {
        await convertBtn.click();
        await page.waitForTimeout(300);
      }
      const generated = await pathFormItem.locator("input").first().inputValue().catch(() => "");
      if (!normalizeText(generated)) {
        await pathFormItem.locator("input").first().fill(slugifyPathname(title));
      }
    }
    const finalPathname = await pathFormItem.locator("input").first().inputValue().catch(() => customPathname || slugifyPathname(title));

    // 3. Linked product (optional)
    if (linkedProduct?.productTitle) {
      const productFormItem = page.locator(".el-form-item").filter({ hasText: /^关联产品/ }).first();
      const prodInput = productFormItem.locator("input").first();
      if (await prodInput.count()) {
        await prodInput.click();
        await prodInput.fill(linkedProduct.productTitle).catch(() => {});
        await page.waitForTimeout(500);
        const label = linkedProduct.productIdentity
          ? `${linkedProduct.productTitle} | ${linkedProduct.productIdentity}`
          : linkedProduct.productTitle;
        const selected = await selectDropdownOption(page, productFormItem, label).catch(() => false);
        if (!selected) {
          await selectDropdownOption(page, productFormItem, linkedProduct.productTitle).catch(() => false);
        }
      }
    }

    // 4. File type (Level 1 + optional Level 2)
    const level2Promise = page.waitForResponse(
      (res) => res.ok() && res.request().method() === "POST" && res.url() === DOWNLOAD_LEVEL2_API,
      { timeout: 10000 }
    ).catch(() => null);
    const fileTypeFormItem = page.locator(".el-form-item").filter({ hasText: /^文件类型/ }).first();
    const typeSelects = fileTypeFormItem.locator(".el-select");
    const typeOk = await selectDropdownOption(page, typeSelects.first(), downloadTypeTitle);
    if (!typeOk) {
      throw new Error(`未在 UMP 新建表单中找到文件类型「${downloadTypeTitle}」。`);
    }
    await level2Promise;
    await page.waitForTimeout(400);

    if (level2Title && (await typeSelects.count()) > 1) {
      const level2Ok = await selectDropdownOption(page, typeSelects.nth(1), level2Title);
      if (!level2Ok) {
        emitLog(logs, `警告：文件类型「${downloadTypeTitle}」下未找到二级分类「${level2Title}」，继续按一级类型提交。`);
      }
    }

    // 5. Upload type -> 上传文件
    const uploadTypeFormItem = page.locator(".el-form-item").filter({ hasText: /^上传类型/ }).first();
    const uploadTypeOk = await selectDropdownOption(page, uploadTypeFormItem, "上传文件");
    if (!uploadTypeOk) {
      throw new Error("未能在 UMP 新建表单中选择上传类型「上传文件」。");
    }
    await page.locator('input[type="file"][accept*=".pdf"]').first().waitFor({ state: "attached", timeout: 10000 });

    // 6. Upload Datasheet file & Cover image
    const uploadedDirect = await uploadOnEditPage(page, 'input[type="file"][accept*=".pdf"]', item.datasheetFile.path, "资料文件", logs);
    const uploadedCover = await uploadOnEditPage(page, 'input[type="file"][accept*=".jpg"]', item.coverFile.path, "图标文件", logs);

    // 7. Weight
    if (weight !== "0") {
      const weightFormItem = page.locator(".el-form-item").filter({ hasText: /^权重/ }).first();
      await weightFormItem.locator("input").first().fill(weight).catch(() => {});
    }

    // 8. Submit -> intercept download_info/create
    const createPromise = page.waitForResponse(
      (res) => res.request().method() === "POST" && res.url() === DOWNLOAD_CREATE_API,
      { timeout: 60000 }
    );
    const submitBtn = page.getByRole("button", { name: "提交" }).first();
    if (!(await submitBtn.count())) {
      throw new Error("UMP 新建页未找到「提交」按钮。");
    }
    await submitBtn.click();
    const createRes = await createPromise;
    const createJson = await createRes.json().catch(() => null);
    const code = Number(createJson?.code);
    if (!createRes.ok() || ![0, 200].includes(code)) {
      throw new Error(`UMP 新增下载记录失败：${createJson?.msg || createJson?.message || `HTTP ${createRes.status()}`}`);
    }

    let createdId = String(createJson?.data?.downloadId || createJson?.data?.id || "");
    emitLog(logs, `UMP 新增记录「${title}」接口返回成功${createdId ? `（downloadId=${createdId}）` : ""}。`);

    let afterDirect = uploadedDirect.uri;
    let afterCover = uploadedCover.uri;
    if (!skipReadback) {
      if (!createdId) {
        const afterRows = await searchListByTitle(page, title, logs);
        const found = pickDownloadRecord(afterRows, title, "", downloadTypeTitle);
        createdId = String(found.record?.downloadId || "");
      }
      if (createdId) {
        const detail = await openEditRecord(page, createdId);
        afterDirect = String(detail.direct || "");
        afterCover = String(detail.cover || "");
        if (afterDirect !== uploadedDirect.uri || afterCover !== uploadedCover.uri) {
          throw new Error(`UMP 新增后回读不一致：direct=${afterDirect}，cover=${afterCover}`);
        }
        emitLog(logs, `UMP 新增记录（downloadId=${createdId}）回读核验通过。`);
      }
    } else {
      emitLog(logs, `UMP 新增记录「${title}」已按选项跳过保存后回读核验。`);
    }

    return {
      status: "completed",
      action: "create",
      readbackSkipped: skipReadback,
      title: `UMP 新增 · ${title}${createdId ? ` (ID ${createdId})` : ""}`,
      productName: title,
      downloadId: createdId,
      pathname: finalPathname,
      downloadTypeTitle,
      level2Title,
      afterDirect,
      afterCover,
      extendUrl: buildExtendUrl(createdId, title)
    };
  }

  async function previewBatchItems(items, options = {}, logs = []) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) throw new Error("请至少添加一条 UMP 上传记录。");
    if (list.length > 50) throw new Error("单次批量上传最多支持 50 条记录，请分批执行。");

    return runExclusive("UMP 批量预览", async () => {
      const { page } = await openListPage(logs);
      const needsCatalog = list.some((item) => {
        const mode = String(item.mode || options.mode || "auto").toLowerCase();
        return mode === "create" || mode === "auto";
      });
      const catalog = needsCatalog ? await fetchCatalogOnPage(page, logs, false) : null;
      const results = [];

      for (let i = 0; i < list.length; i += 1) {
        const item = list[i] || {};
        const itemKey = String(item.itemKey || `row-${i + 1}`);
        const mode = String(item.mode || options.mode || "auto").toLowerCase();
        const productName = normalizeText(item.productName || item.title);
        const downloadId = normalizeText(item.downloadId || "");
        const downloadTypeTitle = normalizeText(item.downloadTypeTitle || options.defaultDownloadType || "Product Datasheet");
        const level2Title = normalizeText(item.level2Title ?? options.defaultLevel2 ?? "");

        try {
          let resolvedMode = mode;
          if (mode === "auto") {
            if (downloadId) {
              resolvedMode = "replace";
            } else {
              const rows = await searchListByTitle(page, productName, logs);
              const picked = pickDownloadRecord(rows, productName, "", downloadTypeTitle);
              if (picked.ambiguous) {
                results.push({
                  itemKey,
                  status: "failed",
                  action: "auto",
                  title: `UMP 自动判断 · ${productName}`,
                  productName,
                  error: picked.reason
                });
                continue;
              }
              resolvedMode = picked.record ? "replace" : "create";
            }
          }

          if (resolvedMode === "replace") {
            const rep = await previewReplaceOnPage(page, {
              productName,
              downloadId,
              downloadTypeTitle,
              datasheetFile: item.datasheetFile || null,
              coverFile: item.coverFile || null
            }, logs);
            const entry = rep.results?.[0] || { status: "failed", error: "替换预览未返回结果" };
            results.push({
              ...entry,
              itemKey,
              action: "replace",
              fingerprint: rep.fingerprint || entry.fingerprint || "",
              downloadId: rep.record?.downloadId || entry.downloadId || downloadId
            });
          } else {
            const created = await previewCreateOnPage(page, {
              ...item,
              productName,
              downloadTypeTitle,
              level2Title,
              coverFile: item.coverFile || options.defaultCoverFile || null,
              autoLinkProduct: item.autoLinkProduct ?? options.autoLinkProduct ?? true
            }, catalog, logs);
            results.push({ ...created, itemKey });
          }
        } catch (error) {
          results.push({
            itemKey,
            status: "failed",
            action: mode,
            title: `UMP · ${productName || `第 ${i + 1} 项`}`,
            productName,
            error: error?.message || String(error)
          });
        }
      }

      return {
        mode: "ump-upload-preview",
        itemCount: results.length,
        readyCount: results.filter((r) => r.status === "ready").length,
        skippedCount: results.filter((r) => r.status === "skipped").length,
        failedCount: results.filter((r) => r.status === "failed").length,
        results
      };
    });
  }

  async function submitBatchItems(items, options = {}, logs = []) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) throw new Error("请至少添加一条 UMP 上传记录。");
    const expectedPlans = options.expectedPlans && typeof options.expectedPlans === "object"
      ? options.expectedPlans
      : {};
    const skipReadbackVerification = isTruthyFlag(options.skipReadbackVerification);

    return runExclusive("UMP 批量上传", async () => {
      const { page } = await openListPage(logs);
      const results = [];

      for (let i = 0; i < list.length; i += 1) {
        const item = list[i] || {};
        const itemKey = String(item.itemKey || `row-${i + 1}`);
        const plan = expectedPlans[itemKey];
        const productName = normalizeText(item.productName || item.title);
        if (!plan || !["create", "replace"].includes(plan.action)) {
          results.push({
            itemKey,
            status: "skipped",
            title: `UMP · ${productName || `第 ${i + 1} 项`}`,
            productName,
            reason: "该项未通过预览或无需执行，已跳过。"
          });
          continue;
        }

        try {
          if (plan.action === "replace") {
            const rep = await submitReplaceOnPage(page, {
              productName,
              downloadId: plan.downloadId || item.downloadId || "",
              downloadTypeTitle: item.downloadTypeTitle || options.defaultDownloadType || "Product Datasheet",
              datasheetFile: item.datasheetFile || null,
              coverFile: item.coverFile || null,
              expectedFingerprint: plan.fingerprint || "",
              skipReadbackVerification
            }, logs);
            results.push({ ...(rep.results?.[0] || {}), itemKey, action: "replace" });
          } else {
            const created = await submitCreateOnPage(page, {
              ...item,
              productName,
              pathname: plan.pathname || item.pathname || "",
              downloadTypeTitle: plan.downloadTypeTitle || item.downloadTypeTitle || options.defaultDownloadType || "Product Datasheet",
              level2Title: plan.level2Title ?? item.level2Title ?? options.defaultLevel2 ?? "",
              coverFile: item.coverFile || options.defaultCoverFile || null,
              linkedProduct: plan.linkedProduct || null,
              skipReadbackVerification
            }, logs);
            results.push({ ...created, itemKey, action: "create" });
          }
        } catch (error) {
          results.push({
            itemKey,
            status: "failed",
            action: plan.action,
            title: `UMP ${plan.action === "create" ? "新增" : "替换"} · ${productName || `第 ${i + 1} 项`}`,
            productName,
            error: error?.message || String(error)
          });
        }
      }

      return {
        mode: "ump-upload-submit",
        skipReadbackVerification,
        itemCount: results.length,
        completedCount: results.filter((r) => r.status === "completed").length,
        skippedCount: results.filter((r) => r.status === "skipped").length,
        failedCount: results.filter((r) => r.status === "failed").length,
        results
      };
    });
  }

  async function previewDatasheetReplacement(params, logs = []) {
    if (!params?.datasheetFile && !params?.coverFile) {
      const name = normalizeText(params?.productName);
      const reason = "未上传 UMP Datasheet 或图标文件，已自动跳过。";
      emitLog(logs, reason);
      return {
        mode: "ump-datasheet-preview",
        productName: name,
        skipped: true,
        readyCount: 0,
        skippedCount: 1,
        failedCount: 0,
        reason,
        results: [{ status: "skipped", title: `UMP Datasheet · ${name || "未命名"}`, productName: name, reason }]
      };
    }
    return runExclusive("预览 UMP Datasheet 替换", async () => {
      const { page } = await openListPage(logs);
      return previewReplaceOnPage(page, params, logs);
    });
  }

  async function submitDatasheetReplacement(params, logs = []) {
    if (!params?.datasheetFile && !params?.coverFile) {
      const name = normalizeText(params?.productName);
      const reason = "未上传 UMP Datasheet 或图标文件，已自动跳过。";
      emitLog(logs, reason);
      return {
        mode: "ump-datasheet-submit",
        productName: name,
        skipped: true,
        completedCount: 0,
        skippedCount: 1,
        failedCount: 0,
        reason,
        results: [{ status: "skipped", title: `UMP Datasheet · ${name || "未命名"}`, productName: name, reason }]
      };
    }
    return runExclusive("执行 UMP Datasheet 替换", async () => {
      const { page } = await openListPage(logs);
      return submitReplaceOnPage(page, params, logs);
    });
  }

  function openDownloadCenter() {
    if (!opening) opening = open().finally(() => { opening = null; });
    return opening;
  }

  openDownloadCenter.open = openDownloadCenter;
  openDownloadCenter.getCatalog = getCatalog;
  openDownloadCenter.searchRecords = searchRecords;
  openDownloadCenter.previewDatasheetReplacement = previewDatasheetReplacement;
  openDownloadCenter.submitDatasheetReplacement = submitDatasheetReplacement;
  openDownloadCenter.previewBatchItems = previewBatchItems;
  openDownloadCenter.submitBatchItems = submitBatchItems;
  return openDownloadCenter;
}

module.exports = {
  DOWNLOAD_CENTER_URL,
  DOWNLOAD_CREATE_URL,
  DOWNLOAD_LIST_API,
  DOWNLOAD_GET_API,
  DOWNLOAD_CREATE_API,
  DOWNLOAD_UPDATE_API,
  DOWNLOAD_TYPES_API,
  DOWNLOAD_LEVEL2_API,
  SUPPORT_PRODUCTS_API,
  OVS_UPLOAD_API,
  DEFAULT_DOWNLOAD_TYPES,
  DEFAULT_DATASHEET_LEVEL2,
  MAX_COVER_BYTES,
  MAX_DATASHEET_BYTES,
  maskAccount,
  slugifyPathname,
  inferProductTitleFromFileName,
  buildExtendUrl,
  normalizeDownloadTitle,
  extractListRows,
  extractRecordDetail,
  recordTypeLabel,
  pickDownloadRecord,
  matchSupportProduct,
  downloadRecordFingerprint,
  validateUploadFiles,
  createEcadminDownloadCenter
};
