"use strict";

const { buildCampaignUrl } = require("./campaign-link-inspector");

function siteCampaign(body, site, config) {
  const name = typeof body.campaignName === "string" ? body.campaignName.trim() : "";
  if (!name || /[<>\r\n]/.test(name)) throw new Error("请填写纯文本活动名称");
  const home = new URL(site.url);
  function destination(raw, placement) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!/^(https?:\/\/|\/(?!\/))/i.test(value) || /[\\\s]/.test(value)) {
      throw new Error("请填写完整的 HTTP(S) 跳转链接或以 / 开头的站内路径");
    }
    let url;
    try { url = new URL(value, home); } catch { throw new Error("跳转链接无效"); }
    if (url.username || url.password) throw new Error("跳转链接不能包含账号或密码");
    const host = u => u.hostname.replace(/^www\./,"");
    const segment = url.pathname.split("/")[1].toLowerCase();
    const other = config.sites?.find(s => {
      if (!segment || s.siteCode === site.siteCode || !URL.canParse(s.url)) return false;
      const target = new URL(s.url);
      return host(target) === host(url) && target.pathname.split("/")[1].toLowerCase() === segment;
    });
    if (other) throw new Error("跳转链接属于 " + other.siteCode.toUpperCase() + " 站，请核对投放站点");
    return buildCampaignUrl(value.startsWith("/") ? url.href : value, {...site,placement,position:1}, config);
  }
  return {
    name,
    bannerUrl:body.mode === "popup" ? null : destination(body.destination,"banner"),
    popupUrl:body.mode === "banner" ? null : destination(body.popupDestination || body.destination,"popup")
  };
}

module.exports = { siteCampaign };
