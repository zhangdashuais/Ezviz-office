function registerCampaignRoutes(app, deps) {
  const {
    logLine, normalizeBool, readCampaignConfig, getCampaignSites,
    getShopContext, getOpenPage, ensureShopLoggedIn, runWithShopLock, credentialDomainForSite, isShopBackendUrl,
    product, wtbProbe
  } = deps;
  const withLock = runWithShopLock || ((_label, fn) => fn());
  const errorMessage = (error) => error && error.message ? error.message : String(error);
  const sendShopError = (res, logs, prefix, error) => {
    if (error?.code === "TASK_CANCELLED") {
      return res.status(499).json({ ok: false, cancelled: true, error: "任务已由用户停止。", logs });
    }
    if (error?.code === "SHOP_BROWSER_BUSY") {
      return res.status(409).json({ ok: false, busy: true, error: error.message, logs });
    }
    logLine(logs, prefix + errorMessage(error));
    return res.status(500).json({ ok: false, error: errorMessage(error), logs });
  };

  app.get("/api/health", (req, res) => res.json({ ok: true }));
  app.get("/api/campaign/sites", (req, res) => {
    try { res.json({ ok: true, sites: getCampaignSites(readCampaignConfig()) }); }
    catch (error) { res.status(500).json({ ok: false, error: errorMessage(error) }); }
  });

  app.post("/api/campaign/shop-login-check", async (req, res) => {
    const logs = [];
    try {
      const payload = await withLock("商城登录检查", async () => {
        const config = readCampaignConfig();
        const sites = getCampaignSites(config);
        const site = sites.find((item) => item.siteCode === String(req.body?.siteCode || "hq")) || sites[0];
        const page = await getOpenPage(await getShopContext());
        page.setDefaultTimeout(25000);
        const targetUrl = String(req.body?.targetUrl || "").trim();
        if (targetUrl && !isShopBackendUrl(targetUrl)) {
          throw new Error("登录检查目标地址必须是 shop/new-shop 后台地址。");
        }
        const backendPage = await ensureShopLoggedIn(page, {
          ...(req.body || {}), credentialDomain: credentialDomainForSite(site), credentialGroup: "Website"
        }, logs);
        if (targetUrl) {
          logLine(logs, "登录检查额外打开目标页：" + targetUrl);
          await backendPage.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
          await backendPage.waitForTimeout(4000);
        }
        if (normalizeBool(req.body?.openFirstProductEdit)) await product.openFirstEdit(backendPage, logs);
        if (normalizeBool(req.body?.openAdditionalInformation)) await product.openAdditionalInformation(backendPage, logs);
        const whereToBuyProbe = normalizeBool(req.body?.probeWhereToBuySettings)
          ? await wtbProbe(backendPage, logs, { clickComplete: req.body?.clickCompleteForProbe }) : null;
        const productKeywordSnapshot = normalizeBool(req.body?.productKeywordSnapshot) ? await product.keywordSnapshot(backendPage) : null;
        if (req.body?.intGoodsCategoryValue !== undefined && req.body?.intGoodsCategoryValue !== null
          && (normalizeBool(req.body?.inspectIntGoodsCopy) || normalizeBool(req.body?.copyIntGoodsProduct))) {
          await backendPage.locator("select").nth(1).selectOption(String(req.body.intGoodsCategoryValue));
          await backendPage.waitForTimeout(1500);
        }
        const intGoodsCopySnapshot = normalizeBool(req.body?.inspectIntGoodsCopy) ? await product.inspectCopyPage(backendPage) : null;
        const goodsListSnapshot = normalizeBool(req.body?.inspectGoodsList)
          ? await product.inspectCurrentSiteProducts(backendPage) : null;
        const intGoodsCopyResult = normalizeBool(req.body?.copyIntGoodsProduct)
          ? await product.copy(backendPage, req.body?.productName, logs) : null;
        const accountText = await backendPage.evaluate(() => document.querySelector("#username > a")?.textContent
          || document.querySelector(".clearfix.login-bar")?.innerText
          || document.querySelector(".login-bar")?.innerText || document.body.innerText.slice(0, 500)).catch(() => "");
        return { ok: true, site, logs, currentUrl: backendPage.url(), accountText,
          wtbProbe: whereToBuyProbe, productKeywordSnapshot, intGoodsCopySnapshot, goodsListSnapshot, intGoodsCopyResult };
      });
      res.json(payload);
    } catch (error) {
      sendShopError(res, logs, "商城登录检查失败：", error);
    }
  });
}

module.exports = { registerCampaignRoutes };
