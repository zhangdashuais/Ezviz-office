const fs = require("fs");
const dns = require("dns").promises;
const net = require("net");
const path = require("path");
const {
  WEBFLOW_UPLOAD_API,
  createServiceUploadToken,
  createWebflowUploadToken,
  getPublicWebflowUploadConfig,
  getWebflowUploadSecret,
  normalizeWebflowAssetUrl,
  normalizeWebflowPlatform,
  uploadWebflowAssetBuffer,
  validateWebflowUploadTarget
} = require("../features/webflow-asset-upload");

const MAX_REMOTE_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_REMOTE_SCRIPT_BYTES = 10 * 1024 * 1024;
const IMAGE_MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};
const FS_UPLOAD_URL = "https://fs.ezvizlife.com/upload.php";
const SHOP_FS_TOKEN_URL = "https://sgpshop-api.ezvizlife.com/system/get-fs-token";
let cachedShopApiHeaders = null;

async function uploadBufferToFs(target, buffer, file, options = {}) {
  return uploadWebflowAssetBuffer(buffer, file, target, options);
}

async function uploadToFs(target, file, options = {}) {
  return uploadBufferToFs(target, fs.readFileSync(file.path), file, options);
}

function normalizeShopUploadCredentials(payload) {
  const token = String(payload?.data?.token || "").trim();
  const appid = String(payload?.data?.appid || "").trim();
  if (Number(payload?.code) !== 200 || !token || !appid) {
    throw new Error(payload?.msg || "商城后台未返回有效的图片上传令牌。");
  }
  return { token, appid };
}

function shopApiHeadersFromRequest(request) {
  const headers = request?.headers?.() || {};
  return {
    ...(headers["operator-from"] ? { "operator-from": headers["operator-from"] } : {}),
    ...(headers["operator-name"] ? { "operator-name": headers["operator-name"] } : {}),
    referer: "https://new-shop.ezvizlife.com/"
  };
}

async function captureShopApiHeaders(page) {
  let matchedRequest = null;
  const onRequest = (request) => {
    if (request.url().includes("sgpshop-api.ezvizlife.com/system/get-info")) matchedRequest = request;
  };
  page.on("request", onRequest);
  try {
    await page.goto("https://new-shop.ezvizlife.com/goods/index", {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });
    await page.waitForTimeout(2500);
  } finally {
    page.off("request", onRequest);
  }
  if (!matchedRequest) throw new Error("未能从新版商城后台读取图片上传认证信息。");
  return shopApiHeadersFromRequest(matchedRequest);
}

async function requestShopUploadCredentials(context, page) {
  if (!cachedShopApiHeaders) cachedShopApiHeaders = await captureShopApiHeaders(page);
  let response = await context.request.post(SHOP_FS_TOKEN_URL, { headers: cachedShopApiHeaders });
  let payload = await response.json().catch(() => null);
  if (response.status() === 401 || Number(payload?.code) === 401) {
    cachedShopApiHeaders = await captureShopApiHeaders(page);
    response = await context.request.post(SHOP_FS_TOKEN_URL, { headers: cachedShopApiHeaders });
    payload = await response.json().catch(() => null);
  }
  if (!response.ok()) throw new Error(`读取商城图片上传令牌失败：HTTP ${response.status()}`);
  return normalizeShopUploadCredentials(payload);
}

async function uploadImageWithShopToken(buffer, file, credentials) {
  const originalname = String(file.originalname || file.filename || "image.jpg");
  const mimetype = String(file.mimetype || "application/octet-stream");
  const form = new FormData();
  form.append("flag", "op_image");
  form.append("app", "mall");
  form.append("token", credentials.token);
  form.append("appid", credentials.appid);
  form.append("quality", "100");
  form.append("id", "WU_FILE_0");
  form.append("name", originalname);
  form.append("type", mimetype);
  form.append("size", String(buffer.length));
  form.append("lastModifiedDate", new Date(file.lastModified || Date.now()).toString());
  form.append("file", new Blob([buffer], { type: mimetype }), originalname);

  const response = await fetch(FS_UPLOAD_URL, {
    method: "POST",
    headers: {
      origin: "https://new-shop.ezvizlife.com",
      referer: "https://new-shop.ezvizlife.com/"
    },
    body: form
  });
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("图片服务返回格式异常：" + text.slice(0, 160));
  }
  if (!response.ok || payload.status === false) {
    throw new Error(payload.message || payload.msg || `图片上传失败（HTTP ${response.status}）`);
  }
  const url = normalizeWebflowAssetUrl(payload);
  if (!url) throw new Error("图片上传成功，但未返回文件地址。");
  return { url, payload };
}

function isPdfDocument(file) {
  return /\.pdf$/i.test(String(file?.originalname || ""))
    || String(file?.mimetype || "").toLowerCase() === "application/pdf";
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function buildDocumentListHtml(results) {
  return (results || [])
    .filter((item) => item?.ok && item.url)
    .map((item) => {
      const label = String(item.fileName || "").replace(/\.pdf$/i, "");
      return [
        "<li>",
        `    <a target="_blank" href="${escapeHtml(item.url)}">${escapeHtml(label)}</a>`,
        "</li>"
      ].join("\n");
    })
    .join("\n");
}

async function uploadDocumentToFs(file) {
  const originalname = String(file.originalname || "document.pdf");
  const secret = await getWebflowUploadSecret();
  const form = new FormData();
  form.append("app", "service");
  form.append("appid", "service");
  form.append("flag", "attach");
  form.append("quality", "100");
  form.append("ext", "pdf,zip,rar,exe,bin,dav,apk");
  form.append("size", "102400");
  form.append("path_rule", "custom");
  form.append("path", "");
  form.append("purge", "1");
  form.append("token", createServiceUploadToken(originalname, secret));
  form.append("file", new Blob([fs.readFileSync(file.path)], {
    type: file.mimetype || "application/pdf"
  }), originalname);

  const response = await fetch(FS_UPLOAD_URL, { method: "POST", body: form });
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("文件服务返回格式异常：" + text.slice(0, 160));
  }

  if (!response.ok || payload.status === false) {
    throw new Error(payload.message || payload.msg || "HTTP " + response.status);
  }

  const url = normalizeWebflowAssetUrl(payload);
  if (!url) throw new Error("上传成功，但未返回文件地址。");
  return { url, payload };
}

function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 0 || b === 168))
      || (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(address)) {
    const normalized = address.toLowerCase();
    const mapped = normalized.match(/^(?:::ffff:)(\d+\.\d+\.\d+\.\d+)$/);
    return normalized === "::" || normalized === "::1"
      || normalized.startsWith("fc") || normalized.startsWith("fd")
      || /^fe[89ab]/.test(normalized)
      || Boolean(mapped && isPrivateAddress(mapped[1]));
  }
  return true;
}

function validateRemoteImageUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || "").trim());
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("Product Album 图片地址必须是无账号信息的 HTTPS 地址。");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("Product Album 图片地址只允许使用 HTTPS 默认端口。");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")
    || (net.isIP(hostname) && isPrivateAddress(hostname))) {
    throw new Error("Product Album 图片地址不能指向本机或内网地址。");
  }
  return parsed;
}

function validateRemoteScriptUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  const normalized = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  const parsed = new URL(normalized);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("远程脚本地址必须是无账号信息的 HTTPS 地址。");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("远程脚本地址只允许使用 HTTPS 默认端口。");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")
    || (net.isIP(hostname) && isPrivateAddress(hostname))) {
    throw new Error("远程脚本地址不能指向本机或内网地址。");
  }
  return parsed;
}

async function assertPublicHost(parsed) {
  const addresses = await dns.lookup(parsed.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("Product Album 图片地址解析到了本机、内网或保留地址。");
  }
}

async function downloadRemoteImage(rawUrl) {
  let current = validateRemoteImageUrl(rawUrl);
  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    await assertPublicHost(current);
    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(30000)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirectCount === 5) throw new Error("Product Album 图片地址重定向次数过多。");
      current = validateRemoteImageUrl(new URL(location, current).href);
      continue;
    }
    if (!response.ok) throw new Error(`下载 Product Album 图片失败：HTTP ${response.status}`);

    const mime = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = IMAGE_MIME_TO_EXT[mime];
    if (!ext) throw new Error("Product Album 远程地址必须返回 jpg、png 或 webp 图片。");
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_REMOTE_IMAGE_BYTES) throw new Error("Product Album 图片不能超过 25 MB。");

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REMOTE_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error("Product Album 图片不能超过 25 MB。");
      }
      chunks.push(Buffer.from(value));
    }
    const originalBase = path.basename(current.pathname).replace(/[^a-zA-Z0-9._-]/g, "_");
    const originalname = /\.(?:jpe?g|png|webp)$/i.test(originalBase)
      ? originalBase
      : `product-album.${ext}`;
    return { buffer: Buffer.concat(chunks), file: { originalname, mimetype: mime } };
  }
  throw new Error("下载 Product Album 图片失败。");
}

async function downloadRemoteScript(rawUrl) {
  let current = validateRemoteScriptUrl(rawUrl);
  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    await assertPublicHost(current);
    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(30000)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirectCount === 5) throw new Error("远程脚本地址重定向次数过多。");
      current = validateRemoteScriptUrl(new URL(location, current).href);
      continue;
    }
    if (!response.ok) throw new Error(`下载远程脚本失败：HTTP ${response.status}`);

    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_REMOTE_SCRIPT_BYTES) throw new Error("远程脚本不能超过 10 MB。");

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REMOTE_SCRIPT_BYTES) {
        await reader.cancel();
        throw new Error("远程脚本不能超过 10 MB。");
      }
      chunks.push(Buffer.from(value));
    }
    let fileName = path.basename(current.pathname).replace(/[^a-zA-Z0-9._-]/g, "_") || "script.js";
    if (!/\.js$/i.test(fileName)) fileName += ".js";
    return {
      buffer: Buffer.concat(chunks),
      file: { originalname: fileName, mimetype: "text/javascript" }
    };
  }
  throw new Error("下载远程脚本失败。");
}

async function uploadUrlToFs(target, rawUrl) {
  const downloaded = await downloadRemoteImage(rawUrl);
  return uploadBufferToFs(target, downloaded.buffer, downloaded.file);
}

async function uploadRemoteScriptToFs(target, rawUrl, options = {}) {
  const downloaded = await downloadRemoteScript(rawUrl);
  const result = await uploadBufferToFs(target, downloaded.buffer, downloaded.file, options);
  return { ...result, fileName: downloaded.file.originalname };
}

function registerAssetUploadRoutes(app, {
  upload,
  getShopContext,
  getOpenPage,
  ensureShopLoggedIn,
  credentialDomainForSite,
  readCampaignConfig,
  getCampaignSites
}) {
  app.get("/api/assets/webflow-config", async (_req, res) => {
    try {
      const config = await getPublicWebflowUploadConfig();
      res.json({ ok: true, ...config });
    } catch (error) {
      res.status(502).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post("/api/assets/upload-image", upload.single("file"), async (req, res) => {
    try {
      if (!req.file?.path || !fs.existsSync(req.file.path)) {
        throw new Error("No file received for upload.");
      }
      const platform = normalizeWebflowPlatform(req.body?.platform);
      const target = validateWebflowUploadTarget(req.body?.uploadApi || WEBFLOW_UPLOAD_API);
      const result = await uploadToFs(target, req.file, { platform });
      res.json({ ok: true, url: result.url, payload: result.payload, platform: result.platform });
    } catch (error) {
      res.status(400).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post("/api/assets/upload-remote-script", async (req, res) => {
    try {
      const rawUrl = req.body?.url;
      if (!rawUrl) throw new Error("请提供远程脚本地址。");
      const platform = normalizeWebflowPlatform(req.body?.platform || "bv");
      const target = validateWebflowUploadTarget(req.body?.uploadApi || WEBFLOW_UPLOAD_API);
      const result = await uploadRemoteScriptToFs(target, rawUrl, { platform });
      res.json({ ok: true, url: result.url, fileName: result.fileName, platform: result.platform });
    } catch (error) {
      res.status(400).json({ ok: false, error: error?.message || String(error) });
    }
  });

  app.post("/api/doc-upload", upload.array("files", 50), async (req, res) => {
    const files = Array.isArray(req.files) ? req.files : [];
    if (!files.length) {
      return res.status(400).json({ ok: false, error: "请至少选择一个 PDF 文件。" });
    }

    const results = [];
    for (const file of files) {
      if (!isPdfDocument(file)) {
        results.push({ fileName: file.originalname, ok: false, error: "仅支持 PDF 文件。" });
        continue;
      }
      try {
        const result = await uploadDocumentToFs(file);
        results.push({ fileName: file.originalname, ok: true, url: result.url });
      } catch (error) {
        results.push({ fileName: file.originalname, ok: false, error: error?.message || String(error) });
      }
    }
    res.json({
      ok: results.some((item) => item.ok),
      results,
      html: buildDocumentListHtml(results)
    });
  });
}

module.exports = {
  registerAssetUploadRoutes,
  uploadToFs,
  uploadUrlToFs,
  uploadRemoteScriptToFs,
  uploadDocumentToFs,
  isPdfDocument,
  buildDocumentListHtml,
  createServiceUploadToken,
  createWebflowUploadToken,
  normalizeShopUploadCredentials,
  requestShopUploadCredentials,
  shopApiHeadersFromRequest,
  uploadImageWithShopToken,
  validateRemoteImageUrl,
  validateRemoteScriptUrl,
  isPrivateAddress
};
