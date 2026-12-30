"use strict";
const { openHomepage, readBanner } = require("../features/dtc-homepage");
const { repairUtm } = require("../features/dtc-utm");
const dtc = require("../features/dtc-campaign");

function registerDtcRoutes(app, {browserAuth, credentialDomainForSite, readCampaignConfig, getCampaignSites}) {
  app.post("/api/dtc/:action", async (req, res) => {
    try {
      const { action } = req.params;
      const body = req.body;
      const config = readCampaignConfig();
      const sites = getCampaignSites(config).filter(s => s.enabled && dtc.codes.includes(s.siteCode));
      if (action === "plan") return res.json({ok:true, rows:dtc.plan(body, sites)});
      const site = sites.find(s => s.siteCode === body.siteCode);
      if (!site || !["inspect","publish","utm-preview","utm-repair"].includes(action)) throw new Error("请选择一个已启用的 DTC 国家站");
      const result = await browserAuth.runWithShopLock("DTC Banner " + site.siteCode, async () => {
        const post = await openHomepage(browserAuth, credentialDomainForSite(site));
        if (action.startsWith("utm-")) {
          return repairUtm({post, site, config, apply:action === "utm-repair", token:body.token});
        }
        if (action === "inspect") {
          const {template, banner} = await readBanner(post);
          return {template, count:banner.componentData.length, fields:Object.keys(banner.componentData[0] || {})};
        }
        return dtc.publish(body, sites, post);
      });
      res.json({ok:true, ...result});
    } catch (error) {
      res.status(400).json({ok:false,error:error.message});
    }
  });
}
module.exports = { registerDtcRoutes };
