"use strict";
const { isDeepStrictEqual } = require("node:util");
const { findShopNavigationItem } = require("./shop-navigation");

async function openHomepage(auth, domain, section = "homepage") {
  const popup = section === "popup";
  const pathname = popup ? new URL(findShopNavigationItem("popup").automationUrl).pathname
    : findShopNavigationItem("homepage").route;
  const prefix = popup ? "/shop-config/" : "/website-theme/";
  const listPath = prefix + (popup ? "list" : "get-list");
  const page = await auth.ensureShopLoggedIn(await auth.getOpenPage(await auth.getShopContext()), {
    credentialGroup: "Website", credentialDomain: domain, trustSubmittedShopCredentials: true
  }, []);
  const current = new URL(page.url());
  const account = () => page.locator("#username > a, .clearfix.login-bar, .login-bar").first().innerText({ timeout: 10000 });
  const identity = (await account()).trim();
  const host = /^new-(?:[a-z]{2,3}-)?shop\.ezvizlife\.com$/.test(current.hostname)
    ? current.origin : "https://new-shop.ezvizlife.com";
  const url = new URL(pathname, host);
  const response = page.waitForResponse(r => new URL(r.url()).pathname === listPath && r.request().method() === "POST",
    { timeout: 30000 }).catch(() => null);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  const list = await response;
  if (!list || !list.ok() || new URL(page.url()).origin !== url.origin || new URL(page.url()).pathname !== pathname ||
      !identity || (await account()).trim() !== identity || await page.locator("input[type=password]").first().isVisible()) {
    throw new Error("商城管理页未加载或账号已变化，请检查站点登录状态。");
  }
  const api = new URL(list.url()).origin;
  if (!/^https:\/\/[a-z]*shop-api\.ezvizlife\.com$/.test(api)) throw new Error("商城接口域名异常");
  return async (action, data) => {
    const res = await page.request.post(api + prefix + action, { data, maxRedirects: 0, headers:{"operator-from":"shop"} });
    const result = await res.json().catch(() => null);
    if (!res.ok() || result?.code !== 200) throw new Error(prefix + action + " 失败，HTTP " + res.status() + "，业务码 " + result?.code);
    return result.data;
  };
}

async function readBanner(post) {
  const themes = await post("get-list", { page: 1, pageSize: 100 });
  const active = themes.filter(t => t.status === 1);
  if (active.length !== 1 || !/^web\.index\.index\d+$/.test(active[0].template) || !active[0].themeNo) {
    throw new Error("无法唯一识别启用中的新版首页");
  }
  const { themeNo, template } = active[0];
  const theme = await post("get-detail", { themeNo });
  const matches = theme.regions.flatMap(region => region.components
    .filter(c => c.componentType === "swipeBanner")
    .map(({componentId, componentData}) => ({themeNo, regionId: region.regionId, componentId, componentData})));
  if (theme.themeNo !== themeNo || matches.length !== 1 || !Array.isArray(matches[0].componentData)
      || matches[0].regionId == null || matches[0].componentId == null) throw new Error("模板或轮播组件不唯一");
  return { template, banner: matches[0] };
}
async function saveBanner(post, original, componentData) {
  const {banner} = original;
  if (!isDeepStrictEqual(await readBanner(post), original)) throw new Error("首页模板或轮播已变化，未保存");
  const updated = {...banner, componentData};
  let stage = "保存结果未知";
  try {
    await post("modify", updated);
    stage = "已保存，未发布";
    if (!isDeepStrictEqual((await readBanner(post)).banner, updated)) throw new Error("轮播回读不一致");
    stage = "已保存，发布结果未知";
    await post("publish", {themeNo:banner.themeNo});
    return {template: original.template, count:updated.componentData.length, finalReadbackSkipped:true};
  } catch (error) {
    throw new Error(stage + "，请先检查后台再操作。 " + error.message);
  }
}
module.exports = { openHomepage, readBanner, saveBanner };
