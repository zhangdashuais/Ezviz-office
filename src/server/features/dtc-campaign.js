"use strict";

const fs = require("fs");
const path = require("path");

const DTC_SITE_CODES = ["de", "fr", "es", "it", "nl"];
const DTC_MODEL_BY_SITE = {
  de: "Angebote",
  fr: "Promotion",
  es: "Venta Especial",
  it: "Offerte top",
  nl: "Mega deal"
};
const DTC_HEADLINE = "&nbsp;";
const DTC_LINK_BY_SITE = Object.fromEntries(
  DTC_SITE_CODES.map((siteCode) => [siteCode, `https://www.ezviz.com/${siteCode}/store/topic/hot-sale`])
);
const DTC_SITE_DIRECTORY_ALIASES = {
  de: ["de", "germany", "deutschland", "德国"],
  fr: ["fr", "france", "法国"],
  es: ["es", "spain", "espana", "españa", "西班牙"],
  it: ["it", "italy", "italia", "意大利"],
  nl: ["nl", "netherlands", "nederland", "holland", "荷兰"]
};
const DTC_MAX_ASSET_BYTES = 10 * 1024 * 1024;
const DTC_ASSET_ROLES = ["bannerPcImage","bannerMobileImage","popupImage"];
const IMAGE_EXTENSION = /\.(?:jpe?g|png|gif|webp)$/i;

function normalizeToken(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "_").replace(/^_+|_+$/g, "");
}

function mimeTypeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return ({ ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp" })[extension]
    || "application/octet-stream";
}

function walkImageFiles(directory) {
  const results = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile() && IMAGE_EXTENSION.test(entry.name)) results.push(fullPath);
    }
  };
  visit(directory);
  return results.sort((left, right) => left.localeCompare(right, "en"));
}

function assetRole(relativePath) {
  const token = normalizeToken(relativePath);
  if (/(^|_)(popup|pop_up|弹窗)(_|$)/.test(token)) return "popupImage";
  if (/(^|_)banner(_|$)/.test(token) && /(^|_)(mobile|mob|mo)(_|$)/.test(token)) return "bannerMobileImage";
  if (/(^|_)banner(_|$)/.test(token) && /(^|_)(pc|desktop)(_|$)/.test(token)) return "bannerPcImage";
  return "";
}

function addAsset(files, issues, role, file, size) {
  if (role === "popupImage" && (!/\.(jpe?g|png|gif)$/i.test(file) || size >= 512 * 1024)) {
    issues.push("Popup 仅支持小于 512 KiB 的 JPG、PNG 或 GIF 图片");
  } else if (!IMAGE_EXTENSION.test(file)) {
    issues.push("Banner 仅支持 JPG、PNG、GIF 或 WebP 图片");
  }
  if (files[role]) issues.push("重复素材 " + file);
  if (!size || size > DTC_MAX_ASSET_BYTES) issues.push("文件为空或超过 10 MB " + file);
  files[role] = {path:file, size};
}

function inspectSingle(siteCode, mode, uploads) {
  const files = {}, issues = [];
  for (const role of DTC_ASSET_ROLES) {
    const file = uploads[role]?.[0];
    if (!file) continue;
    if (role === "popupImage" ? mode === "banner" : mode === "popup") {
      throw new Error("所选图片与投放类型不一致");
    }
    const name = Buffer.from(file.originalname, "latin1").toString("utf8");
    addAsset(files, issues, role, path.basename(name), file.buffer.length);
  }
  return [{siteCode, files, issues}];
}

function inspectDtcAssetRoot(assetRootPath, selected, mode) {
  const root = String(assetRootPath || "").trim();
  if (!path.isAbsolute(root)) throw new Error("请填写素材根目录的绝对路径");
  const directories = fs.readdirSync(root, { withFileTypes:true }).filter(entry => entry.isDirectory());
  return DTC_SITE_CODES.filter(code => !selected || selected === code).map(siteCode => {
    const files = {};
    const issues = [];
    const aliases = DTC_SITE_DIRECTORY_ALIASES[siteCode].map(normalizeToken);
    const matches = directories.filter(entry => aliases.includes(normalizeToken(entry.name)));
    if (matches.length !== 1) {
      issues.push(matches.length ? "存在多个同站目录" : "缺少国家目录 " + siteCode);
      return { siteCode, files, issues };
    }
    const directory = path.join(root, matches[0].name);
    try {
      for (const file of walkImageFiles(directory)) {
        const role = assetRole(path.relative(directory, file));
        if (!role || (role === "popupImage" ? mode === "banner" : mode === "popup")) continue;
        addAsset(files, issues, role, file, fs.statSync(file).size);
      }
    } catch (error) {
      issues.push(error.message);
    }
    return {siteCode, files, issues};
  });
}

const { createHash } = require("node:crypto");
const {preparePopup, submitPopup} = require("./dtc-popup");
const {siteCampaign} = require("./site-campaign");
const { readBanner, saveBanner } = require("./dtc-homepage");
const { uploadWebflowAssetBuffer } = require("./webflow-asset-upload");

function utc(value) {
  const date = new Date(value + "Z");
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(value) ||
      !Number.isFinite(date.getTime()) || date.toISOString().slice(0, value.length) !== value) {
    throw new Error("请填写有效的 UTC 上下线时间");
  }
  return date.toISOString().slice(0,19).replace("T"," ");
}

function plan(body, sites, {buffers, preview, uploads, siteConfig} = {}) {
  const timerOnline = utc(body.onlineAtUtc + "");
  const timerOffline = utc(body.offlineAtUtc + "");
  if (timerOnline >= timerOffline) throw new Error("下线时间须晚于上线时间");
  const mode = body.mode ?? "banner";
  if (!["banner","popup","both"].includes(mode)) throw new Error("投放类型无效");
  if (siteConfig && !uploads) throw new Error("通用投放请手动选择图片");
  const site = sites.find(s => s.enabled !== false && s.siteCode === body.siteCode);
  if (uploads && (!site || (!siteConfig && !DTC_SITE_CODES.includes(site.siteCode)))) {
    throw new Error("手动选图请选择单个已启用站点");
  }
  const campaign = siteConfig ? siteCampaign({...body,mode},site,siteConfig) : null;
  const rows = uploads ? inspectSingle(body.siteCode, mode, uploads)
    : inspectDtcAssetRoot(body.assetRootPath, body.siteCode, mode);
  return rows.map(({siteCode: code, files, issues}) => {
    if (!sites.some(s => s.siteCode === code)) issues.push("站点未启用");
    if (!issues.length) {
      if (mode !== "banner" && !files.popupImage) issues.push("缺少 Popup 弹窗图片");
      if (mode !== "popup") {
        if (!files.bannerPcImage) issues.push("缺少 PC Banner 图片");
        else files.bannerMobileImage ??= {...files.bannerPcImage, fallbackFromPc:true};
      }
    }
    if (issues.length) return {siteCode:code, issues};
    const slide = mode === "popup" ? null : {
      title:DTC_HEADLINE, subTitle:"", model:campaign?.name ?? DTC_MODEL_BY_SITE[code], info:"",
      url:campaign?.bannerUrl ?? DTC_LINK_BY_SITE[code] + "?utm_source=" + code + "_banner&utm_medium=banner1&utm_campaign=web_" + code + "_banner",
      color:body.color === "Black" ? "#2C2C2C" : "#fff", noMoreButton:1, target:1,
      timerOnline, timerOffline
    };
    const link = campaign ? campaign.popupUrl : DTC_LINK_BY_SITE[code] + "?utm_source=" + code + "_popup&utm_medium=popup&utm_campaign=web_" + code + "_popup";
    const popup = mode === "banner" ? null : {
      popupName:campaign?.name ?? DTC_MODEL_BY_SITE[code], popupType:"image", popupBrief:"1", popupFrequency:2,
      startTime:timerOnline, endTime:timerOffline, popupWebUrl:link, popupMobileUrl:link
    };
    const reuseExpired = !!popup && body.reuseExpired === true;
    const hash = createHash("sha256").update(JSON.stringify({scope:campaign ? "site" : "dtc",code,slide,popup,files,reuseExpired}));
    const previews = {};
    // Bind bytes to their role. Two hand-picked images can have identical names.
    for (const role of DTC_ASSET_ROLES) {
      const file = files[role];
      if (!file || file.fallbackFromPc) continue;
      let data;
      try { data = uploads ? uploads[role][0].buffer : fs.readFileSync(file.path); }
      catch (error) { return {siteCode:code, issues:[error.message]}; }
      if (!data.length || data.length > DTC_MAX_ASSET_BYTES) return {siteCode:code, issues:["图片为空或超过 10 MB"]};
      if (code === body.siteCode && buffers) buffers.set(file, data);
      if (preview && !uploads) previews[role] = preview(file.path, data, mimeTypeFor(file.path));
      hash.update(data);
    }
    if (previews.bannerPcImage && files.bannerMobileImage.fallbackFromPc) previews.bannerMobileImage = previews.bannerPcImage;
    return {siteCode:code, files, slide, popup, previews, reuseExpired, token:hash.digest("hex"), issues};
  });
}

function prepareSubmission(body, sites, uploads, siteConfig) {
  const buffers = new Map();
  const row = plan(body, sites, {buffers,uploads,siteConfig}).find(r => r.siteCode === body.siteCode);
  if (!row?.token || row.token !== body.token) throw new Error("素材或参数有变化，请重新预检");
  return {row, buffers};
}

async function submit({row,buffers}, post, popupPost, upload = uploadWebflowAssetBuffer) {
  const {slide, files, popup} = row;
  async function image(file) {
    const {url} = await upload(buffers.get(file), {originalname:path.basename(file.path), mimetype:mimeTypeFor(file.path)});
    if (!/^https?:\/\//.test(url)) throw new Error("图片上传地址异常");
    return url.replace(/^https?:\/\//, "");
  }
  const existing = popup ? await preparePopup(popupPost, row) : null;
  const result = slide ? await publishBanner(post, slide, files, image) : {};
  if (popup) {
    try {
      result.popup = await submitPopup(popupPost, row, existing, image);
    } catch (error) {
      const failure = new Error((slide ? "Banner 发布接口已成功。 " : "") + "Popup 操作未确认完成，请检查后台。 " + error.message);
      if (slide) failure.bannerPublished = true;
      throw failure;
    }
  }
  return result;
}

async function publishBanner(post, slide, files, image) {
  const original = await readBanner(post);
  const {banner} = original;
  if (banner.componentData.some(s => s.url?.split("?")[0] === slide.url.split("?")[0] &&
      s.timerOnline === slide.timerOnline && s.timerOffline === slide.timerOffline)) {
    throw new Error("相同档期已有该目标页面的轮播，请检查是否已保存或发布");
  }
  if (banner.componentData.some(s => Object.hasOwn(s, "isVideo"))) slide.isVideo = 0;
  slide.pcImg = await image(files.bannerPcImage);
  slide.mobileImg = files.bannerMobileImage.fallbackFromPc ? slide.pcImg : await image(files.bannerMobileImage);
  return saveBanner(post, original, [slide, ...banner.componentData]);
}
async function publish(body, sites, post, upload, popupPost) {
  return submit(prepareSubmission(body, sites), post, popupPost, upload);
}

module.exports = { codes:DTC_SITE_CODES, DTC_MAX_ASSET_BYTES, DTC_ASSET_ROLES, plan, prepareSubmission, submit, publish };
