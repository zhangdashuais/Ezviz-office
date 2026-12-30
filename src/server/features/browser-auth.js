const { AsyncLocalStorage } = require("async_hooks");

function createShopBrowserLock() {
  const storage = new AsyncLocalStorage();
  let active = null;

  async function run(label, operation) {
    const currentToken = storage.getStore();
    if (currentToken && active?.token === currentToken) {
      return operation();
    }
    if (active) {
      const error = new Error(`商城后台浏览器正被「${active.label}」占用，请等待当前任务完成后再试。`);
      error.code = "SHOP_BROWSER_BUSY";
      error.status = 409;
      throw error;
    }
    const token = Symbol(label || "shop-task");
    active = { token, label: label || "后台任务", startedAt: Date.now() };
    try {
      return await storage.run(token, operation);
    } finally {
      if (active?.token === token) active = null;
    }
  }

  return {
    run,
    getActive: () => (active ? { label: active.label, startedAt: active.startedAt } : null)
  };
}

async function waitForAnySelector(page, selector, timeoutMs, fallbackMs) {
  if (typeof page?.waitForSelector === "function") {
    try {
      await page.waitForSelector(selector, { state: "visible", timeout: timeoutMs });
      return true;
    } catch {
      return false;
    }
  }
  if (fallbackMs && typeof page?.waitForTimeout === "function") {
    await page.waitForTimeout(fallbackMs);
  }
  return false;
}

const SHOP_AUTH_READY_SELECTOR = '#username, [class*="_username_"], .clearfix.login-bar, .login-bar, input[type="password"]';

function normalizeShopAccountText(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeShopSiteCode(value) {
  const normalized = normalizeShopAccountText(value);
  if (!normalized || normalized === "www" || normalized === "com") return "";
  if (normalized === "global" || normalized === "hq") return "global";
  return /^[a-z]{2,3}$/.test(normalized) ? normalized : "";
}

function shopAccountSiteCode(accountText) {
  const normalized = normalizeShopAccountText(accountText);
  const match = normalized.match(/^(global|[a-z]{2,3})\d{3,}/);
  return match ? match[1] : "";
}

function siteCodeFromCredentialDomain(rawDomain) {
  const value = String(rawDomain || "").trim();
  if (!value) return "";
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : "https://" + value);
    const segments = url.pathname.split("/").map(normalizeShopSiteCode).filter(Boolean);
    if (!segments.length && /(^|\.)ezviz\.com$/i.test(url.hostname)) return "global";
    return segments[0] || "";
  } catch {
    const match = value.match(/(?:^|\/)([a-z]{2,3})(?:\/|$)/i);
    return match ? normalizeShopSiteCode(match[1]) : "";
  }
}

function shopAccountLooksCompatible(accountText, expectedAccount, options = {}) {
  const normalizedExpected = normalizeShopAccountText(expectedAccount);
  const normalizedAccount = normalizeShopAccountText(accountText);
  if (!normalizedExpected) return false;
  if (normalizedAccount.includes(normalizedExpected)) return true;

  const expectedSiteCode = normalizeShopSiteCode(options.siteCode)
    || siteCodeFromCredentialDomain(options.credentialDomain)
    || shopAccountSiteCode(expectedAccount);
  const accountSiteCode = shopAccountSiteCode(accountText);
  return Boolean(expectedSiteCode && accountSiteCode && expectedSiteCode === accountSiteCode);
}

const SHOP_BACKEND_HOSTNAMES = new Set([
  "shop.ezvizlife.com",
  "new-shop.ezvizlife.com"
]);

function isShopBackendUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const hostname = url.hostname.toLowerCase();
    return url.protocol === "https:"
      && (SHOP_BACKEND_HOSTNAMES.has(hostname)
        || /^new-[a-z]{2,3}-shop\.ezvizlife\.com$/.test(hostname));
  } catch {
    return false;
  }
}

function shopAccountLooksLikeConcreteLogin(accountText) {
  const value = String(accountText || "").trim();
  return /@|\d/.test(value);
}

const LEGACY_SHOP_ROOT_URL = "https://shop.ezvizlife.com/";

async function recoverShopBackendPage(page, credentialDomain, logs, logLine) {
  if (isShopBackendUrl(page.url())) return page;
  const fallbackUrl = /\/la(?:\/|$)/i.test(credentialDomain || "")
    ? "https://new-sa-shop.ezvizlife.com/templates/list"
    : "https://new-shop.ezvizlife.com/templates/list";
  logLine(logs, "旧版商城入口跳转到了 " + page.url() + "，尝试新版后台：" + fallbackUrl);
  await page.goto(fallbackUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  await waitForAnySelector(page, SHOP_AUTH_READY_SELECTOR, 5000, 5000);
  return page;
}

function createShopAccountIdentityVerifier() {
  const aliasesByAccount = new Map();

  function matches(accountText, expectedAccount, options = {}) {
    if (shopAccountLooksCompatible(accountText, expectedAccount, options)) return true;
    // The new shop may show a human-readable site alias (for example "Japan")
    // instead of the submitted login. A different account-like value such as
    // "nl114514" is not an alias and must never be accepted through the alias map.
    if (shopAccountLooksLikeConcreteLogin(accountText)) return false;
    const expectedKey = normalizeShopAccountText(expectedAccount);
    const accountAlias = normalizeShopAccountText(accountText);
    return Boolean(expectedKey && accountAlias && aliasesByAccount.get(expectedKey) === accountAlias);
  }

  function remember(accountText, expectedAccount, options = {}) {
    const expectedKey = normalizeShopAccountText(expectedAccount);
    const accountAlias = normalizeShopAccountText(accountText);
    if (!expectedKey || !accountAlias) return false;
    if (shopAccountLooksLikeConcreteLogin(accountText)
      && !shopAccountLooksCompatible(accountText, expectedAccount, options)) {
      throw new Error("商城后台返回了与目标站点不一致的登录账号，已阻止将该账号记录为站点别名。");
    }
    for (const [knownAccount, knownAlias] of aliasesByAccount.entries()) {
      if (knownAccount !== expectedKey && knownAlias === accountAlias) {
        throw new Error("商城后台显示账号已绑定到另一个站点账号，已阻止复用当前登录态。");
      }
    }
    aliasesByAccount.set(expectedKey, accountAlias);
    return true;
  }

  return { matches, remember };
}

function createBrowserAuth(deps) {
  const { chromium, PROFILE_DIR, SHOP_PROFILE_DIR, SHOP_DASHBOARD_URL, SHOP_LOGIN_URL,
    SHOP_LOGOUT_URL, shopCredentials, logLine, normalizeBool } = deps;
  const browserProxy = process.env.EZVIZ_BROWSER_PROXY?.trim();
  const browserProxyBypass = process.env.EZVIZ_BROWSER_PROXY_BYPASS?.trim();
  const proxyOptions = browserProxy
    ? { proxy: { server: browserProxy, ...(browserProxyBypass ? { bypass: browserProxyBypass } : {}) } }
    : {};
  const shopAccountVerifier = createShopAccountIdentityVerifier();
  const shopBrowserLock = createShopBrowserLock();
  const ecadminContexts = new Map();

  async function launchPersistentBrowser(profileDir, options) {
    try {
      return await chromium.launchPersistentContext(profileDir, {
        ...options,
        channel: "chrome"
      });
    } catch (error) {
      const message = String(error?.message || error || "");
      const missingChrome = /channel|chrome|executable doesn't exist|not found|enoent|cannot find/i.test(message);
      if (!missingChrome) throw error;
      return chromium.launchPersistentContext(profileDir, options);
    }
  }

  async function visibleText(page, limit = 1200) {
    return page.evaluate((max) => document.body.innerText.slice(0, max), limit).catch(() => "");
  }

  async function dispatchInput(page, selector, value) {
    const locator = page.locator(selector).first();
    await locator.fill(value);
  }

  async function ensureLoggedIn(page, targetUrl, options, logs) {
    const ecadminOrigin = "https://ecadmin.ys7.com";
    const ssoOrigin = "https://sso.hikvision.com";
    const navigation = { waitUntil: "domcontentloaded", timeout: 60000 };
    if (new URL(targetUrl).origin !== ecadminOrigin) throw new Error("无效的统一管理平台地址。");
    async function openTarget() {
      try {
        if (page.url() === targetUrl) {
          await page.reload(navigation);
        } else if (await page.goto(targetUrl, navigation) === null) {
          // A same-document hash change can keep the old list loaded.
          await page.reload(navigation);
        }
      } catch {
        throw new Error("无法打开统一管理平台，请检查网络后重试。");
      }
    }
    await openTarget();
    await page.waitForTimeout(4000);

    if (new URL(page.url()).origin === ssoOrigin) {
      const username = options.username || process.env.ECADMIN_USER;
      const password = options.password || process.env.ECADMIN_PASSWORD;
      if (!username || !password) {
        throw new Error("请配置本机统一管理平台账号，或在打开的后台窗口完成登录。");
      }

      logLine(logs, "检测到登录页，正在登录。");
      try {
        // Keep credential entry tied to the verified SSO document, even if the page navigates.
        const loginForm = page.locator("form").filter({ has: page.locator("#username") });
        const loginDocument = await loginForm.elementHandle({ timeout: 10000 });
        if (new URL(page.url()).origin !== ssoOrigin) throw new Error();
        await (await loginDocument.$("#username")).fill(username, { timeout: 10000 });
        await (await loginDocument.$("#password")).fill(password, { timeout: 10000 });
        await (await loginDocument.$('button[type="submit"]')).click({ timeout: 10000 });
        await page.waitForURL((url) => url.origin === ecadminOrigin, navigation);
      } catch {
        throw new Error("自动登录未完成，请检查打开的 HikLink 登录窗口。");
      }
      if (page.url() !== targetUrl) await openTarget();
    }

    if (new URL(page.url()).origin !== ecadminOrigin) {
      throw new Error("未能进入统一管理平台。");
    }
  }

  function getContext(profileDir = PROFILE_DIR) {
    if (!ecadminContexts.has(profileDir)) {
      const opening = launchPersistentBrowser(profileDir, {
        headless: false,
        ...proxyOptions,
        viewport: { width: 1440, height: 900 },
        args: ["--start-maximized"]
      }).then((context) => {
        context.on("close", () => ecadminContexts.delete(profileDir));
        return context;
      }, (error) => {
        ecadminContexts.delete(profileDir);
        throw error;
      });
      ecadminContexts.set(profileDir, opening);
    }
    return ecadminContexts.get(profileDir);
  }

  function isBrowserContextUsable(context) {
    if (!context) return false;
    try {
      context.pages();
      return true;
    } catch {
      return false;
    }
  }

  async function getShopContext() {
    if (isBrowserContextUsable(global.__shopContext)) return global.__shopContext;
    global.__shopContext = null;
    global.__shopContext = await launchPersistentBrowser(SHOP_PROFILE_DIR, {
      headless: false,
      ...proxyOptions,
      locale: "en-US",
      viewport: { width: 1440, height: 900 },
      args: ["--start-maximized", "--lang=en-US"]
    });
    global.__shopContext.on?.("close", () => {
      global.__shopContext = null;
    });
    return global.__shopContext;
  }

  async function getOpenPage(context) {
    const pages = context.pages().filter((page) => !page.isClosed());
    const backendPage = pages.find((page) => isShopBackendUrl(page.url()));
    return backendPage || pages[0] || await context.newPage();
  }

  async function logoutShopByUi(page, logs) {
    logLine(logs, "进入商城后台首页，准备从右上角用户名退出当前账号。");
    await page.goto(SHOP_DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(5000);

    const loginBar = page.locator('.clearfix.login-bar, .login-bar, #username, [class*="_username_"]').first();
    if (!(await loginBar.count())) {
      logLine(logs, "未找到右上角用户名区域，可能当前没有后台登录态。");
      return false;
    }

    const accountText = await loginBar.innerText().catch(() => "");
    logLine(logs, "当前后台账号区域：" + accountText.replace(/\s+/g, " ").trim());
    await loginBar.hover();
    await page.waitForTimeout(1000);

    const exitClicked = await page.evaluate(() => {
      const explicit = document.querySelector("#user-exit a");
      if (explicit) {
        explicit.click();
        return true;
      }
      const candidates = [...document.querySelectorAll("a, button, span, li")].filter((el) => {
        const text = (el.innerText || el.textContent || "").trim();
        const visible = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        return visible && /^(Exit|Logout|Log out|退出)$/i.test(text);
      });
      if (!candidates.length) return false;
      candidates[0].click();
      return true;
    });
    if (!exitClicked) {
      logLine(logs, "右上角菜单已展开，但没有找到 Exit 按钮。");
      return false;
    }

    logLine(logs, "已点击右上角 Exit，等待退出完成。");
    await page.waitForTimeout(4000);
    return true;
  }

  async function currentShopBackendAccount(page, logs) {
    const currentIsBackend = isShopBackendUrl(page.url());
    if (!currentIsBackend) {
      await page.goto(SHOP_DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      await waitForAnySelector(page, SHOP_AUTH_READY_SELECTOR, 2500, 1800);
    }
    const hasPassword = await page.locator('input[type="password"]').first().isVisible().catch(() => false);
    if (/usauth\.ezvizlife\.com|signin|login/i.test(page.url()) || hasPassword) return null;
    const accountText = await page.evaluate(() =>
      document.querySelector("#username > a")?.textContent
      || document.querySelector('[class*="_username_"]')?.textContent
      || document.querySelector(".clearfix.login-bar")?.innerText
      || document.querySelector(".login-bar")?.innerText
      || ""
    ).catch(() => "");
    if (!accountText.trim()) return null;
    return accountText.replace(/\s+/g, " ").trim();
  }

  async function jumpToLegacyShopRoot(page, logs) {
    if (!page || page.isClosed()) return page;
    if (page.url() === LEGACY_SHOP_ROOT_URL) return page;
    logLine(logs, "后台登录态已建立，跳转一次旧版商城根地址以恢复旧后台读取逻辑：" + LEGACY_SHOP_ROOT_URL);
    await page.goto(LEGACY_SHOP_ROOT_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1800);
    return page;
  }

  async function ensureShopLoggedIn(page, payload, logs) {
    async function isShopLoginPage() {
      const currentUrl = page.url();
      const hasPassword = await page.locator('input[type="password"]').first().isVisible().catch(() => false);
      return /usauth\.ezvizlife\.com|signin|login/i.test(currentUrl) || hasPassword;
    }

    let username = payload.shopUsername || payload.username || process.env.EZVIZ_SHOP_USER;
    let password = payload.shopPassword || payload.password || process.env.EZVIZ_SHOP_PASSWORD;
    if ((!username || !password) && payload.credentialDomain) {
      const credential = shopCredentials.read(payload.credentialGroup || "Website", payload.credentialDomain);
      username = credential.account;
      password = credential.password;
      logLine(logs, "已从网站账号密码表读取目标站点账号：" + payload.credentialDomain);
    }

    const identityOptions = { credentialDomain: payload.credentialDomain };
    const forceShopRelogin = normalizeBool(payload.forceShopRelogin);
    const trustSubmittedShopCredentials = normalizeBool(payload.trustSubmittedShopCredentials);
    const currentAccount = forceShopRelogin
      ? null
      : await currentShopBackendAccount(page, logs);
    if (currentAccount && shopAccountVerifier.matches(currentAccount, username, identityOptions)) {
      logLine(logs, "检测到商城后台已登录，复用当前账号：" + currentAccount);
      return page;
    }
    if (currentAccount) {
      logLine(logs, "当前后台账号与目标站点不匹配，需要切换账号。当前账号：" + currentAccount);
    }

    if (!username || !password) {
      logLine(logs, "商城后台需要登录，但没有找到账号密码。");
      throw new Error("商城后台未登录，且未找到可用账号密码。");
    }

    if (forceShopRelogin
      || (currentAccount && !shopAccountVerifier.matches(currentAccount, username, identityOptions))) {
      logLine(logs, "清理商城专用浏览器的旧账号会话，直接登录目标站点。");
      await page.context().clearCookies();
    }

    const loginUrl = /\/la(?:\/|$)/i.test(payload.credentialDomain || "")
      ? "https://saauth.ezvizlife.com/signIn?from=ezviz_mall_global_gateway&r="
        + Date.now() + "&returnUrl="
        + encodeURIComponent("https://new-sa-shop.ezvizlife.com/templates/list")
      : SHOP_LOGIN_URL;
    logLine(logs, "打开商城登录入口：" + loginUrl);
    await page.goto(loginUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    await waitForAnySelector(page, SHOP_AUTH_READY_SELECTOR, 3500, 2500);

    let submittedCredentials = false;
    if (await isShopLoginPage()) {
      logLine(logs, "检测到商城后台登录页，正在自动登录。");
      const filled = await page.evaluate(({ username, password }) => {
        const inputs = [...document.querySelectorAll("input")];
        const visibleInputs = inputs.filter((input) => {
          const type = (input.getAttribute("type") || "text").toLowerCase();
          const visible = !!(input.offsetWidth || input.offsetHeight || input.getClientRects().length);
          return visible && !input.disabled && type !== "hidden";
        });
        const userInputs = inputs.filter((input) => {
          const text = [input.name, input.id, input.placeholder, input.getAttribute("aria-label")].join(" ").toLowerCase();
          const type = (input.getAttribute("type") || "text").toLowerCase();
          return !input.disabled && type !== "hidden" && type !== "password" && /account|email|user|账号|邮箱/.test(text);
        });
        const passwordInputs = inputs.filter((input) => {
          const text = [input.name, input.id, input.placeholder, input.getAttribute("aria-label")].join(" ").toLowerCase();
          const type = (input.getAttribute("type") || "text").toLowerCase();
          return !input.disabled && (type === "password" || /password|密码/.test(text));
        });
        const fallbackUser = visibleInputs.find((input) => !["password", "checkbox", "radio"].includes((input.getAttribute("type") || "text").toLowerCase()));
        if (!userInputs.length && fallbackUser) userInputs.push(fallbackUser);
        if (!userInputs.length || !passwordInputs.length) return false;
        for (const input of userInputs) {
          input.focus();
          input.value = username;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        for (const input of passwordInputs) {
          input.focus();
          input.value = password;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        for (const checkbox of visibleInputs.filter((input) => (input.getAttribute("type") || "").toLowerCase() === "checkbox")) {
          if (!checkbox.checked) {
            checkbox.click();
            checkbox.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }
        return true;
      }, { username, password });
      if (!filled) throw new Error("没有在商城登录页找到账号或密码输入框。");
      submittedCredentials = true;
      await Promise.allSettled([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 45000 }),
        page.evaluate(() => {
          const candidates = [...document.querySelectorAll("button, input[type='submit'], a")].filter((el) => {
            const text = (el.innerText || el.value || el.textContent || "").trim();
            const visible = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
            return visible && (/login|sign|登录|登 录/i.test(text) || el.getAttribute("type") === "submit");
          });
          if (!candidates.length) return false;
          candidates[0].click();
          return true;
        }).then((clicked) => clicked || page.keyboard.press("Enter"))
      ]);
      if (typeof page.waitForFunction === "function") {
        await page.waitForFunction(
          () => !/usauth\.ezvizlife\.com|saauth\.ezvizlife\.com|signin|login/i.test(location.href),
          null,
          { timeout: 6000 }
        ).catch(() => {});
      } else {
        await page.waitForTimeout(6000);
      }
    }

    logLine(logs, "登录跳转后新开后台页：" + SHOP_DASHBOARD_URL);
    let backendPage;
    try {
      backendPage = await page.context().newPage();
    } catch (error) {
      global.__shopContext = null;
      throw new Error("商城浏览器会话已关闭，请重新点击执行后台配置。原始错误：" + (error && error.message ? error.message : String(error)));
    }
    backendPage.setDefaultTimeout(25000);
    await backendPage.goto(SHOP_DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    await waitForAnySelector(backendPage, SHOP_AUTH_READY_SELECTOR, 5000, 5000);

    await recoverShopBackendPage(backendPage, payload.credentialDomain, logs, logLine);

    const backendHasPassword = await backendPage.locator('input[type="password"]').first().isVisible().catch(() => false);
    if (/usauth\.ezvizlife\.com|signin|login/i.test(backendPage.url()) || backendHasPassword) {
      throw new Error("商城后台登录态未生效，未能进入 " + SHOP_DASHBOARD_URL);
    }
    if (!isShopBackendUrl(backendPage.url())) {
      throw new Error("商城后台跳转到了非后台页面：" + backendPage.url());
    }

    let authenticatedAccount = await currentShopBackendAccount(backendPage, logs);
    if (!authenticatedAccount && isShopBackendUrl(backendPage.url())) {
      logLine(logs, "后台账号栏暂未识别，返回商城后台首页重试读取登录态：" + SHOP_DASHBOARD_URL);
      await backendPage.goto(SHOP_DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      await waitForAnySelector(backendPage, SHOP_AUTH_READY_SELECTOR, 5000, 3000);
      await recoverShopBackendPage(backendPage, payload.credentialDomain, logs, logLine);
      authenticatedAccount = await currentShopBackendAccount(backendPage, logs);
    }
    const trustAuthenticatedSubmittedCredentials = trustSubmittedShopCredentials && submittedCredentials;
    if (!shopAccountVerifier.matches(authenticatedAccount, username, identityOptions) && submittedCredentials) {
      if (trustSubmittedShopCredentials) {
        logLine(logs, "已使用目标站点账号密码完成登录；本次 WTB 不再因新版后台显示账号格式差异中断。");
      } else {
        shopAccountVerifier.remember(authenticatedAccount, username, identityOptions);
        logLine(logs, "新版后台显示账号与登录账号格式不同，已验证并记录本次会话身份映射。");
      }
    }
    if (!trustAuthenticatedSubmittedCredentials
      && !shopAccountVerifier.matches(authenticatedAccount, username, identityOptions)) {
      throw new Error(
        "商城后台登录账号与目标站点账号不一致。目标凭据："
        + (payload.credentialDomain || "页面输入账号")
        + "；当前账号：" + (authenticatedAccount || "未识别")
      );
    }

    logLine(logs, "已进入商城后台首页：" + backendPage.url());
    if (page !== backendPage && !page.isClosed()) await page.close().catch(() => {});
    return backendPage;
  }

  return {
    visibleText, dispatchInput, ensureLoggedIn, getContext, getShopContext, getOpenPage,
    ensureShopLoggedIn,
    runWithShopLock: shopBrowserLock.run,
    getActiveShopLock: shopBrowserLock.getActive
  };
}

module.exports = {
  createShopBrowserLock,
  normalizeShopAccountText,
  shopAccountLooksCompatible,
  shopAccountLooksLikeConcreteLogin,
  isShopBackendUrl,
  recoverShopBackendPage,
  createShopAccountIdentityVerifier,
  createBrowserAuth
};
