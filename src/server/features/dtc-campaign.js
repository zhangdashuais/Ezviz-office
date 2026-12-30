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
  if (/(^|_)popup(_|$)/.test(token)) return "";
  if (/(^|_)banner(_|$)/.test(token) && /(^|_)(mobile|mob)(_|$)/.test(token)) return "bannerMobileImage";
  if (/(^|_)banner(_|$)/.test(token) && /(^|_)(pc|desktop)(_|$)/.test(token)) return "bannerPcImage";
  return "";
}

function inspectDtcAssetRoot(assetRootPath, selected) {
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
        if (!role) continue;
        if (files[role]) issues.push("重复素材 " + file);
        const size = fs.statSync(file).size;
        if (!size || size > DTC_MAX_ASSET_BYTES) issues.push("文件为空或超过 10 MB " + file);
        files[role] = {path:file, size};
      }
      if (!files.bannerPcImage) issues.push("缺少 banner-pc");
      else files.bannerMobileImage ??= {...files.bannerPcImage, fallbackFromPc:true};
    } catch (error) {
      issues.push(error.message);
    }
    return {siteCode, files, issues};
  });
}

const { createHash } = require("node:crypto");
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

function plan(body, sites, buffers = new Map()) {
  const timerOnline = utc(body.onlineAtUtc + "");
  const timerOffline = utc(body.offlineAtUtc + "");
  if (timerOnline >= timerOffline) throw new Error("下线时间须晚于上线时间");
  const rows = inspectDtcAssetRoot(body.assetRootPath, body.siteCode);
  return rows.map(({siteCode: code, files, issues}) => {
    if (!sites.some(s => s.siteCode === code)) issues.push("站点未启用");
    if (issues.length) return {siteCode:code, issues};
    const slide = {
      title:DTC_HEADLINE, subTitle:"", model:DTC_MODEL_BY_SITE[code], info:"",
      url:DTC_LINK_BY_SITE[code] + "?utm_source=" + code + "_banner&utm_medium=banner1&utm_campaign=web_" + code + "_banner",
      color:body.color === "Black" ? "#2C2C2C" : "#fff", noMoreButton:1, target:1,
      timerOnline, timerOffline
    };
    const hash = createHash("sha256").update(JSON.stringify({slide,files}));
    for (const file of new Set(Object.values(files).map(f => f.path))) {
      let data;
      try { data = fs.readFileSync(file); }
      catch (error) { return {siteCode:code, issues:[error.message]}; }
      if (!data.length || data.length > DTC_MAX_ASSET_BYTES) return {siteCode:code, issues:["图片为空或超过 10 MB"]};
      if (code === body.siteCode) buffers.set(file, data);
      hash.update(data);
    }
    return {siteCode:code, files, slide, token:hash.digest("hex"), issues};
  });
}

async function publish(body, sites, post, upload = uploadWebflowAssetBuffer) {
  const buffers = new Map();
  const row = plan(body, sites, buffers).find(r => r.siteCode === body.siteCode);
  if (!row?.token || row.token !== body.token) throw new Error("素材或参数有变化，请重新预检");
  const {slide, files} = row;
  const original = await readBanner(post);
  const {banner} = original;
  if (banner.componentData.some(s => s.url?.split("?")[0] === slide.url.split("?")[0] &&
      s.timerOnline === slide.timerOnline && s.timerOffline === slide.timerOffline)) {
    throw new Error("相同档期已有 Hot Sale 轮播，请检查是否已保存或发布");
  }
  if (banner.componentData.some(s => Object.hasOwn(s, "isVideo"))) slide.isVideo = 0;
  async function image(file) {
    const {url} = await upload(buffers.get(file.path), {originalname:path.basename(file.path), mimetype:mimeTypeFor(file.path)});
    if (!/^https?:\/\//.test(url)) throw new Error("图片上传地址异常");
    return url.replace(/^https?:\/\//, "");
  }
  slide.pcImg = await image(files.bannerPcImage);
  slide.mobileImg = files.bannerMobileImage.fallbackFromPc ? slide.pcImg : await image(files.bannerMobileImage);
  return saveBanner(post, original, [slide, ...banner.componentData]);
}
module.exports = { codes:DTC_SITE_CODES, plan, publish };
