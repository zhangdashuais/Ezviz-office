"use strict";
const cheerio = require("cheerio");
const { createHash } = require("node:crypto");
const { validateCampaignUtm } = require("./campaign-link-inspector");
const { readBanner, saveBanner } = require("./dtc-homepage");

function visibleSlides(html) {
  const $ = cheerio.load(html);
  const wraps = $(".home-banner.js-widget-wrapper .swiper-container-home > .swiper-wrapper");
  if (wraps.length !== 1) throw new Error("无法定位唯一的前台首页轮播");
  const slides = wraps.children(".swiper-slide:not(.swiper-slide-duplicate)").toArray();
  if (!slides.length) throw new Error("前台暂无可识别的轮播");
  return slides.map(el => {
    const link = $(el).find("a[href]").first();
    const image = link.attr("style")?.match(/background-image:\s*url\(['"]?([^'")]+)/i)?.[1];
    return {href:link.attr("href") || "", image:(image || "").split("?")[0]};
  });
}

async function readLive(site) {
  const url = new URL(site.url);
  url.searchParams.set("_banner_utm_check", Date.now());
  const res = await fetch(url, {cache:"no-store", signal:AbortSignal.timeout(20000)});
  const final = new URL(res.url);
  if (!res.ok || final.origin !== url.origin || final.pathname.replace(/\/$/, "") !== url.pathname.replace(/\/$/, "")) {
    throw new Error("前台未返回目标站首页，请稍后重试");
  }
  return visibleSlides(await res.text());
}

function planUtm(slides, live, site, config) {
  const absolute = raw => raw ? new URL(raw, site.url).href : "";
  const imageKey = raw => String(raw || "").replace(/^(https?:)?\/\//i, "").split("?")[0];
  const used = new Set();
  const changes = [];
  live.forEach(({href, image}, offset) => {
    const position = offset + 1;
    if (!href || href.startsWith("#") || !/^https?:/.test(absolute(href))) return;
    const check = validateCampaignUtm(absolute(href), site, "banner", position, config);
    if (!check.required) return;
    const matches = slides.map((slide,index) => ({slide,index})).filter(({slide}) =>
      absolute(slide.url) === absolute(href) && (!image || !slide.pcImg || imageKey(slide.pcImg) === imageKey(image)));
    if (matches.length !== 1 || used.has(matches[0].index)) {
      throw new Error("第 " + position + " 张轮播与后台无法唯一匹配，请核对草稿或等待前台缓存更新");
    }
    const {slide,index} = matches[0];
    used.add(index);
    const from = slide.url;
    const [base, ...fragment] = from.split("#");
    const [path, ...query] = base.split("?");
    const params = query.join("?").split("&").filter(Boolean);
    const keys = Object.keys(check.expected);
    const other = params.filter(pair => !keys.includes(decodeURIComponent(pair.split("=")[0])));
    if (check.valid && params.length - other.length === keys.length) return;
    const utm = new URLSearchParams(check.expected).toString();
    const to = path + "?" + [...other,utm].join("&") + (fragment.length ? "#" + fragment.join("#") : "");
    changes.push({index,position,from,to});
  });
  return changes;
}

async function repairUtm({post,site,config,apply,token,read = readLive}) {
  const original = await readBanner(post);
  const live = await read(site);
  const slides = original.banner.componentData;
  const changes = planUtm(slides,live,site,config);
  const fingerprint = createHash("sha256").update(JSON.stringify([site.siteCode,original,live,changes])).digest("hex");
  if (!apply) return {changes,token:fingerprint,count:live.length};
  if (token !== fingerprint) throw new Error("轮播或规则已变化，请重新预览 UTM");
  if (!changes.length) return {changes, published:false};
  const updated = structuredClone(slides);
  for (const change of changes) updated[change.index].url = change.to;
  await saveBanner(post,original,updated);
  let verified = false;
  try {
    const latest = await read(site);
    verified = latest.length === live.length && changes.every(({position,to}) =>
      new URL(latest[position-1].href,site.url).href === new URL(to,site.url).href);
  } catch { /* 发布已完成，前台可能尚未刷新。 */ }
  return {changes, published:true, verified};
}

module.exports = { visibleSlides, planUtm, repairUtm, readLive };
