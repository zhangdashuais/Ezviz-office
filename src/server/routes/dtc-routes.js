"use strict";
const {readFile} = require("node:fs/promises");
const {randomUUID, createHash} = require("node:crypto");
const multer = require("multer");
const { openHomepage, readBanner } = require("../features/dtc-homepage");
const { repairUtm } = require("../features/dtc-utm");
const { readPopup } = require("../features/dtc-popup");
const dtc = require("../features/dtc-campaign");

function registerDtcRoutes(app, {browserAuth, credentialDomainForSite, readCampaignConfig, getCampaignSites}) {
  const singleUpload = multer({
    storage:multer.memoryStorage(),
    limits:{files:3, fileSize:dtc.DTC_MAX_ASSET_BYTES + 1, fields:12, fieldSize:8192}
  }).fields(dtc.DTC_ASSET_ROLES.map(name => ({name,maxCount:1})));
  // Only serve files selected by a local plan, and only while their bytes match.
  const previews = new Map();
  function preview(file, bytes, type) {
    const id = randomUUID();
    if (previews.size >= 100) previews.delete(previews.keys().next().value);
    previews.set(id, {file, type, hash:createHash("sha256").update(bytes).digest("hex"), expires:Date.now()+1800000});
    return "/api/dtc/preview/" + id;
  }
  app.get("/api/dtc/preview/:id", async (req,res) => {
    const asset = previews.get(req.params.id);
    if (!asset || asset.expires <= Date.now()) return res.sendStatus(404);
    const bytes = await readFile(asset.file).catch(() => null);
    if (!bytes || createHash("sha256").update(bytes).digest("hex") !== asset.hash) return res.sendStatus(409);
    res.set({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'"});
    return res.type(asset.type).send(bytes);
  });
  // Scope comes from the route, never from client-supplied fields.
  app.post("/api/site-campaign/:action", (req,res) => handle(req,res,true));
  app.post("/api/dtc/:action", (req,res) => handle(req,res,false));
  async function handle(req,res,general) {
    try {
      let { action } = req.params;
      if (general && !["single","inspect","utm-preview","utm-repair"].includes(action)) {
        throw new Error("通用站点请使用单站选图入口");
      }
      let uploads;
      if (action === "single") {
        if (!req.is("multipart/form-data")) throw new Error("单站选图请使用 multipart/form-data");
        await new Promise((resolve,reject) => singleUpload(req,res,error => error ? reject(error) : resolve()));
        action = req.body.action;
        if (!["plan","publish"].includes(action)) throw new Error("单站选图仅支持预检或提交");
        uploads = req.files || {};
        req.body.reuseExpired = req.body.reuseExpired === "true";
      }
      const body = req.body;
      const config = readCampaignConfig();
      const siteConfig = general ? config : undefined;
      const sites = getCampaignSites(config).filter(s => s.enabled && (general || dtc.codes.includes(s.siteCode)));
      if (action === "plan") return res.json({ok:true, rows:dtc.plan(body, sites, {preview,uploads,siteConfig})});
      const site = sites.find(s => s.siteCode === body.siteCode);
      if (!site || !["inspect","publish","utm-preview","utm-repair"].includes(action)) throw new Error("请选择一个已启用的投放站点");
      const result = await browserAuth.runWithShopLock((general ? "Banner / Popup " : "DTC ") + site.siteCode, async () => {
        const submission = action === "publish" ? dtc.prepareSubmission(body,sites,uploads,siteConfig) : null;
        const domain = credentialDomainForSite(site);
        const mode = action.startsWith("utm-") ? "banner" : body.mode ?? "banner";
        if (!["banner","popup","both"].includes(mode)) throw new Error("投放类型无效");
        const post = mode !== "popup" ? await openHomepage(browserAuth, domain) : null;
        const popupPost = mode !== "banner" ? await openHomepage(browserAuth, domain, "popup") : null;
        if (action.startsWith("utm-")) {
          return repairUtm({post, site, config, apply:action === "utm-repair", token:body.token});
        }
        if (action === "inspect") {
          const {template, banner} = post ? await readBanner(post) : {};
          const popup = popupPost ? await readPopup(popupPost,site.siteCode) : null;
          return {template, count:banner?.componentData.length, fields:Object.keys(banner?.componentData[0] || {}),popup};
        }
        return dtc.submit(submission, post, popupPost);
      });
      return res.json({ok:true, ...result});
    } catch (error) {
      if (error instanceof multer.MulterError) {
        const message = error.code === "LIMIT_FILE_SIZE" ? "单张图片不可超过 10 MB" : "请检查表单，每个图片位置只能选择一个文件";
        return res.status(400).json({ok:false,error:message});
      }
      return res.status(error.status || 400).json({ok:false,error:error.message,bannerPublished:error.bannerPublished === true});
    }
  }
}
module.exports = { registerDtcRoutes };
