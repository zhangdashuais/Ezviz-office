const crypto = require("crypto");
const WEBFLOW_UPLOAD_API = "https://fs.ezvizlife.com/upload.php";
const WEBFLOW_HOME_URL = "http://h5-v2.ezviz-mall.com:8800/module/home.html#/webflow";
const WEBFLOW_ORIGIN = new URL(WEBFLOW_HOME_URL).origin;
let webflowUploadSecret;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeWebflowAssetUrl(payload) {
  const uri = String(payload.uri || "").replace(/^\/+/, "");
  return uri
    ? (/^https?:\/\//i.test(uri)
      ? uri
      : /^mfs\.ezvizlife\.com\//i.test(uri)
        ? "https://" + uri
        : "https://mfs.ezvizlife.com/" + uri)
    : payload.full_url;
}

function validateWebflowUploadTarget(rawTarget) {
  const target = String(rawTarget || WEBFLOW_UPLOAD_API).trim();
  const parsed = new URL(target);
  if (parsed.protocol !== "https:" || parsed.hostname !== "fs.ezvizlife.com" || parsed.pathname !== "/upload.php") {
    throw new Error("Upload API is restricted to https://fs.ezvizlife.com/upload.php.");
  }
  return target;
}

async function getWebflowUploadSecret() {
  if (process.env.FS_UPLOAD_SECRET) return process.env.FS_UPLOAD_SECRET;
  if (webflowUploadSecret) return webflowUploadSecret;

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
      const match = source.match(/const r=n\(\d+\),i="mall",a="([^"]+)";function s\(e\)/);
      if (!match) throw new Error("Webflow upload configuration was not found in the current script");
      webflowUploadSecret = match[1];
      return webflowUploadSecret;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await wait(300 * (attempt + 1));
    }
  }
  throw new Error("无法读取 Webflow 上传配置：" + (lastError?.cause?.message || lastError?.message || String(lastError)));
}

function createWebflowUploadToken(fileName, secret, now = Date.now()) {
  const time = String(Math.floor(now / 1000)).slice(-5);
  const input = `mall${secret}${time}${fileName}`;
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
    gif: "image/gif"
  }[ext] || "application/octet-stream");
}

function normalizeSvgBuffer(buffer, file) {
  const isSvg = inferAssetMimeType(file) === "image/svg+xml" || /\.svg$/i.test(file.originalname || file.filename || "");
  if (!isSvg) return buffer;

  const source = Buffer.from(buffer).toString("utf8").replace(/^\uFEFF/, "");
  if (/^\s*<\?xml\b/i.test(source)) return buffer;
  return Buffer.from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" + source, "utf8");
}

async function uploadWebflowAssetBuffer(buffer, file, rawTarget = WEBFLOW_UPLOAD_API) {
  const target = validateWebflowUploadTarget(rawTarget);
  const originalname = String(file.originalname || file.filename || "asset");
  const secret = await getWebflowUploadSecret();
  const normalizedBuffer = normalizeSvgBuffer(buffer, file);
  let lastError;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const form = new FormData();
    form.append("app", "mall");
    form.append("appid", "mall");
    form.append("flag", "static");
    form.append("is_org_name", "0");
    form.append("token", createWebflowUploadToken(originalname, secret));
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
      return { url: normalizeWebflowAssetUrl(payload), payload };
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
  WEBFLOW_UPLOAD_API,
  createServiceUploadToken,
  createWebflowUploadToken,
  getWebflowUploadSecret,
  normalizeWebflowAssetUrl,
  normalizeSvgBuffer,
  uploadWebflowAssetBuffer,
  validateWebflowUploadTarget
};
