const crypto = require("crypto");
const WEBFLOW_UPLOAD_API = "https://fs.ezvizlife.com/upload.php";
const WEBFLOW_HOME_URL = "http://h5-v2.ezviz-mall.com:8800/module/home.html#/webflow";
const WEBFLOW_ORIGIN = new URL(WEBFLOW_HOME_URL).origin;
const DEFAULT_WEBFLOW_PLATFORMS = Object.freeze({
  ezviz: Object.freeze({ app: "mall", flag: "static", uriPrefix: "https://" }),
  bv: Object.freeze({ app: "beansview", flag: "files", uriPrefix: "https://mfs.beansview.com/" })
});

let webflowUploadConfig;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeWebflowPlatform(platform) {
  const normalized = String(platform || "ezviz").trim().toLowerCase() || "ezviz";
  if (normalized === "ezviz" || normalized === "bv") return normalized;
  throw new Error(`Unsupported Webflow upload platform: ${platform}`);
}

function ensureTrailingSlash(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return text.endsWith("/") ? text : `${text}/`;
}

function validateUriPrefix(value, fallback) {
  const candidate = String(value || "").trim();
  if (/^https:\/\/[^/\s]+\/?/i.test(candidate)) {
    return ensureTrailingSlash(candidate);
  }
  if (/^https:\/\/$/i.test(candidate)) {
    return "https://";
  }
  return fallback;
}

function resolvePlatformConfig(platformOrConfig = "ezviz") {
  if (platformOrConfig && typeof platformOrConfig === "object") {
    return {
      app: String(platformOrConfig.app || DEFAULT_WEBFLOW_PLATFORMS.ezviz.app),
      flag: String(platformOrConfig.flag || DEFAULT_WEBFLOW_PLATFORMS.ezviz.flag),
      uriPrefix: validateUriPrefix(platformOrConfig.uriPrefix, DEFAULT_WEBFLOW_PLATFORMS.ezviz.uriPrefix)
    };
  }
  const platform = normalizeWebflowPlatform(platformOrConfig);
  return { ...DEFAULT_WEBFLOW_PLATFORMS[platform] };
}

function normalizeWebflowAssetUrl(payload, platformOrConfig = "ezviz") {
  const uri = String(payload?.uri || "").replace(/^\/+/, "");
  if (!uri) return payload?.full_url;
  if (/^https?:\/\//i.test(uri)) return uri;

  const config = resolvePlatformConfig(platformOrConfig);
  const uriPrefix = config.uriPrefix || "https://";

  if (uriPrefix !== "https://") {
    const hostPrefix = uriPrefix.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (hostPrefix && uri.toLowerCase().startsWith(`${hostPrefix.toLowerCase()}/`)) {
      return `https://${uri}`;
    }
    return ensureTrailingSlash(uriPrefix) + uri;
  }

  return /^mfs\.ezvizlife\.com\//i.test(uri)
    ? `https://${uri}`
    : `https://mfs.ezvizlife.com/${uri}`;
}

function validateWebflowUploadTarget(rawTarget) {
  const target = String(rawTarget || WEBFLOW_UPLOAD_API).trim();
  const parsed = new URL(target);
  if (parsed.protocol !== "https:" || parsed.hostname !== "fs.ezvizlife.com" || parsed.pathname !== "/upload.php") {
    throw new Error("Upload API is restricted to https://fs.ezvizlife.com/upload.php.");
  }
  return target;
}

function parseWebflowBundleConfig(source) {
  const text = String(source || "");
  const secretMatch = text.match(/const r=n\(\d+\),i="mall",a="([^"]+)";function s\(e\)/);
  if (!secretMatch) {
    throw new Error("Webflow upload configuration was not found in the current script");
  }

  let uploadUrl = WEBFLOW_UPLOAD_API;
  const uploadUrlMatch = text.match(/UPLOAD_URL\s*:\s*["']([^"']+)["']/);
  if (uploadUrlMatch?.[1]) {
    try {
      uploadUrl = validateWebflowUploadTarget(uploadUrlMatch[1]);
    } catch {
      uploadUrl = WEBFLOW_UPLOAD_API;
    }
  }

  const ezvizMatch = text.match(/ezviz\s*:\s*\{\s*app\s*:\s*["']([^"']+)["']\s*,\s*flag\s*:\s*["']([^"']+)["']\s*,\s*uriPrefix\s*:\s*([^},]+)\}/);
  let ezvizUriPrefix = DEFAULT_WEBFLOW_PLATFORMS.ezviz.uriPrefix;
  if (ezvizMatch?.[3]) {
    const rawPrefix = ezvizMatch[3].trim();
    const quoted = rawPrefix.match(/^["']([^"']+)["']$/);
    if (quoted) ezvizUriPrefix = validateUriPrefix(quoted[1], DEFAULT_WEBFLOW_PLATFORMS.ezviz.uriPrefix);
  }
  const ezviz = {
    app: ezvizMatch?.[1] || DEFAULT_WEBFLOW_PLATFORMS.ezviz.app,
    flag: ezvizMatch?.[2] || DEFAULT_WEBFLOW_PLATFORMS.ezviz.flag,
    uriPrefix: ezvizUriPrefix
  };

  const bvMatch = text.match(/bv\s*:\s*\{\s*app\s*:\s*["']([^"']+)["']\s*,\s*flag\s*:\s*["']([^"']+)["']\s*,\s*uriPrefix\s*:\s*["']([^"']+)["']\s*\}/);
  const bv = {
    app: bvMatch?.[1] || DEFAULT_WEBFLOW_PLATFORMS.bv.app,
    flag: bvMatch?.[2] || DEFAULT_WEBFLOW_PLATFORMS.bv.flag,
    uriPrefix: validateUriPrefix(bvMatch?.[3], DEFAULT_WEBFLOW_PLATFORMS.bv.uriPrefix)
  };

  return {
    secret: secretMatch[1],
    uploadUrl,
    platforms: { ezviz, bv }
  };
}

async function getWebflowUploadConfig({ forceRefresh = false } = {}) {
  if (webflowUploadConfig && !forceRefresh) return webflowUploadConfig;

  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const pageResponse = await fetch(WEBFLOW_HOME_URL, { signal: AbortSignal.timeout(15000) });
      if (!pageResponse.ok) throw new Error(`Webflow page HTTP ${pageResponse.status}`);
      const html = await pageResponse.text();
      const bundlePath = html.match(/<script\b[^>]*\bsrc=["'](\/static\/js\/module\/home\.[^"']+\.js)["']/i)?.[1];
      if (!bundlePath) throw new Error("Webflow page did not expose its current upload script");
      const bundleResponse = await fetch(new URL(bundlePath, WEBFLOW_ORIGIN), { signal: AbortSignal.timeout(15000) });
      if (!bundleResponse.ok) throw new Error(`Webflow upload script HTTP ${bundleResponse.status}`);
      const source = await bundleResponse.text();
      webflowUploadConfig = parseWebflowBundleConfig(source);
      return webflowUploadConfig;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await wait(300 * (attempt + 1));
    }
  }
  throw new Error("无法读取 Webflow 上传配置：" + (lastError?.cause?.message || lastError?.message || String(lastError)));
}

async function getPublicWebflowUploadConfig(options = {}) {
  const config = await getWebflowUploadConfig(options);
  return {
    sourceUrl: WEBFLOW_HOME_URL,
    uploadUrl: config.uploadUrl,
    platforms: {
      ezviz: { ...config.platforms.ezviz },
      bv: { ...config.platforms.bv }
    }
  };
}

async function getWebflowUploadSecret() {
  if (process.env.FS_UPLOAD_SECRET) return process.env.FS_UPLOAD_SECRET;
  const config = await getWebflowUploadConfig();
  return config.secret;
}

function createWebflowUploadToken(fileName, secret, now = Date.now(), appId = "mall") {
  const normalizedAppId = String(appId || "mall").trim() || "mall";
  const time = String(Math.floor(now / 1000)).slice(-5);
  const input = `${normalizedAppId}${secret}${time}${fileName}`;
  return crypto.createHash("md5").update(input, "utf8").digest("hex") + time + fileName;
}

function createServiceUploadToken(fileName, secret, now = Date.now()) {
  const time = String(Math.floor(now / 1000)).slice(-5);
  const input = `service${secret}${time}${fileName}`;
  return crypto.createHash("md5").update(input, "utf8").digest("hex") + time + fileName;
}

function inferAssetMimeType(file) {
  const ext = String(file.originalname || file.filename || "").split(".").pop().toLowerCase();
  return file.mimetype || ({
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    svg: "image/svg+xml",
    gif: "image/gif",
    avif: "image/avif",
    bmp: "image/bmp",
    css: "text/css",
    js: "text/javascript",
    mjs: "text/javascript"
  }[ext] || "application/octet-stream");
}

function normalizeSvgBuffer(buffer, file) {
  const isSvg = inferAssetMimeType(file) === "image/svg+xml" || /\.svg$/i.test(file.originalname || file.filename || "");
  if (!isSvg) return buffer;

  const source = Buffer.from(buffer).toString("utf8").replace(/^\uFEFF/, "");
  if (/^\s*<\?xml\b/i.test(source)) return buffer;
  return Buffer.from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" + source, "utf8");
}

async function uploadWebflowAssetBuffer(buffer, file, rawTarget = WEBFLOW_UPLOAD_API, options = {}) {
  const platform = normalizeWebflowPlatform(options?.platform);
  const target = validateWebflowUploadTarget(rawTarget);
  const originalname = String(file.originalname || file.filename || "asset");
  const config = process.env.FS_UPLOAD_SECRET
    ? {
        secret: process.env.FS_UPLOAD_SECRET,
        uploadUrl: WEBFLOW_UPLOAD_API,
        platforms: DEFAULT_WEBFLOW_PLATFORMS
      }
    : await getWebflowUploadConfig();
  const platformConfig = config.platforms[platform] || DEFAULT_WEBFLOW_PLATFORMS[platform];
  const normalizedBuffer = normalizeSvgBuffer(buffer, file);
  let lastError;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const form = new FormData();
    form.append("app", platformConfig.app);
    form.append("appid", platformConfig.app);
    form.append("flag", platformConfig.flag);
    form.append("is_org_name", "0");
    form.append("token", createWebflowUploadToken(originalname, config.secret, Date.now(), platformConfig.app));
    form.append("file", new Blob([normalizedBuffer], { type: inferAssetMimeType(file) }), originalname);

    try {
      const response = await fetch(target, {
        method: "POST",
        headers: { origin: WEBFLOW_ORIGIN, referer: WEBFLOW_HOME_URL },
        body: form,
        signal: AbortSignal.timeout(120000)
      });
      const text = await response.text();
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        if (response.status >= 500 && attempt < 2) continue;
        throw new Error("Asset upload failed: " + text.slice(0, 200));
      }
      if (!response.ok || !(payload.full_url || payload.uri)) {
        if (response.status >= 500 && attempt < 2) continue;
        throw new Error("Asset upload failed: " + (payload.msg || payload.message || text.slice(0, 200)));
      }
      return { url: normalizeWebflowAssetUrl(payload, platformConfig), payload, platform };
    } catch (error) {
      lastError = error;
      if (attempt < 2 && /fetch failed|timeout|terminated/i.test(error?.message || "")) {
        await wait(300 * (attempt + 1));
        continue;
      }
      break;
    }
  }

  throw new Error("上传 Webflow 素材失败：" + (lastError?.cause?.message || lastError?.message || String(lastError)));
}

module.exports = {
  DEFAULT_WEBFLOW_PLATFORMS,
  WEBFLOW_HOME_URL,
  WEBFLOW_UPLOAD_API,
  createServiceUploadToken,
  createWebflowUploadToken,
  getPublicWebflowUploadConfig,
  getWebflowUploadConfig,
  getWebflowUploadSecret,
  normalizeWebflowAssetUrl,
  normalizeWebflowPlatform,
  normalizeSvgBuffer,
  parseWebflowBundleConfig,
  uploadWebflowAssetBuffer,
  validateWebflowUploadTarget
};
