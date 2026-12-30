const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createShopBrowserLock,
  normalizeShopAccountText,
  shopAccountLooksCompatible,
  shopAccountLooksLikeConcreteLogin,
  isShopBackendUrl,
  recoverShopBackendPage,
  createShopAccountIdentityVerifier,
  createBrowserAuth
} = require("./browser-auth");

test("ecadmin refreshes the app when reopening an already loaded hash route", async () => {
  const targetUrl = "https://ecadmin.ys7.com/#/download-center";
  const calls = [];
  const auth = createBrowserAuth({});
  const page = {
    url: () => targetUrl,
    async reload() { calls.push("reload"); },
    async goto() { calls.push("goto"); },
    async waitForTimeout() {}
  };
  await auth.ensureLoggedIn(page, targetUrl, {}, []);
  assert.deepEqual(calls, ["reload"]);
});

test("shop login recovers from a legacy dashboard redirect to the public /cn page", async () => {
  const visited = [];
  const page = {
    currentUrl: "https://www.ezviz.com/cn/",
    url() { return this.currentUrl; },
    async goto(url) { visited.push(url); this.currentUrl = "https://new-eu-shop.ezvizlife.com/templates/list"; },
    async waitForTimeout() {}
  };
  await recoverShopBackendPage(page, "www.ezviz.com/de", [], () => {});
  assert.deepEqual(visited, ["https://new-shop.ezvizlife.com/templates/list"]);
  assert.equal(isShopBackendUrl(page.url()), true);
});

test("shop login keeps the Latin America regional fallback", async () => {
  const visited = [];
  const page = {
    url() { return "https://www.ezviz.com/cn/"; },
    async goto(url) { visited.push(url); },
    async waitForTimeout() {}
  };
  await recoverShopBackendPage(page, "www.ezviz.com/la", [], () => {});
  assert.deepEqual(visited, ["https://new-sa-shop.ezvizlife.com/templates/list"]);
});

test("shop backend URL accepts legacy, global, and regional production hosts only", () => {
  assert.equal(isShopBackendUrl("https://shop.ezvizlife.com/templates/index"), true);
  assert.equal(isShopBackendUrl("https://new-shop.ezvizlife.com/templates/list?pageNum=1"), true);
  assert.equal(isShopBackendUrl("https://new-sa-shop.ezvizlife.com/templates/list?pageNum=1"), true);
  assert.equal(isShopBackendUrl("https://new-eu-shop.ezvizlife.com/tdk/index"), true);
  assert.equal(isShopBackendUrl("https://usauth.ezvizlife.com/signIn"), false);
  assert.equal(isShopBackendUrl("https://new-shop.ezvizlife.com.example.com/templates/list"), false);
  assert.equal(isShopBackendUrl("https://new-south-america-shop.ezvizlife.com/templates/list"), false);
  assert.equal(isShopBackendUrl("http://new-sa-shop.ezvizlife.com/templates/list"), false);
  assert.equal(isShopBackendUrl("not-a-url"), false);
});

test("shop account comparison uses the full configured account instead of a site token", () => {
  assert.equal(
    shopAccountLooksCompatible("website-hq@example.com Exit", "website-vn@example.com"),
    false
  );
  assert.equal(
    shopAccountLooksCompatible("website-vn@example.com Exit", "website-vn@example.com"),
    true
  );
});

test("shop account comparison ignores display punctuation and casing", () => {
  assert.equal(
    normalizeShopAccountText(" Website.VN+Mall@Example.com "),
    "websitevnmallexamplecom"
  );
  assert.equal(
    shopAccountLooksCompatible("WEBSITE.VN+MALL@EXAMPLE.COM Logout", "website.vn+mall@example.com"),
    true
  );
});

test("shop account comparison accepts concrete login when target site code matches", () => {
  assert.equal(
    shopAccountLooksCompatible("tr114514 Exit", "website@example.com", {
      credentialDomain: "www.ezviz.com/tr"
    }),
    true
  );
  assert.equal(
    shopAccountLooksCompatible("tr114514 Exit", "website@example.com", {
      credentialDomain: "www.ezviz.com/nl"
    }),
    false
  );
});

test("shop account comparison accepts the global concrete login for root site", () => {
  assert.equal(
    shopAccountLooksCompatible("global114514 l", "website@example.com", {
      credentialDomain: "www.ezviz.com"
    }),
    true
  );
  assert.equal(
    shopAccountLooksCompatible("vn114514", "website@example.com", {
      credentialDomain: "www.ezviz.com"
    }),
    false
  );
});

test("shop account comparison rejects an empty expected account", () => {
  assert.equal(shopAccountLooksCompatible("website-vn@example.com", ""), false);
});

test("shop account identity distinguishes a site alias from a concrete login", () => {
  assert.equal(shopAccountLooksLikeConcreteLogin("Japan"), false);
  assert.equal(shopAccountLooksLikeConcreteLogin("nl114514 Exit"), true);
  assert.equal(shopAccountLooksLikeConcreteLogin("website-nl@example.com"), true);
});

test("shop account verifier remembers a display alias only after authentication", () => {
  const verifier = createShopAccountIdentityVerifier();
  assert.equal(verifier.matches("global-display", "website@example.com"), false);
  assert.equal(verifier.remember("global-display", "website@example.com"), true);
  assert.equal(verifier.matches("global-display", "website@example.com"), true);
});

test("shop account verifier prevents one display alias from identifying two site accounts", () => {
  const verifier = createShopAccountIdentityVerifier();
  verifier.remember("global-display", "website@example.com");
  assert.throws(
    () => verifier.remember("global-display", "website-vn@example.com"),
    /另一个站点账号/
  );
});

test("shop account verifier rejects a different concrete site login as an alias", () => {
  const verifier = createShopAccountIdentityVerifier();
  assert.throws(
    () => verifier.remember("nl114514", "jp114514"),
    /不一致的登录账号/
  );
  assert.equal(verifier.matches("nl114514", "jp114514"), false);
});

test("shop account verifier accepts a concrete login for the credential domain site", () => {
  const verifier = createShopAccountIdentityVerifier();
  const options = { credentialDomain: "https://www.ezviz.com/tr" };
  assert.equal(verifier.remember("tr114514", "website@example.com", options), true);
  assert.equal(verifier.matches("tr114514 Exit", "website@example.com", options), true);
  assert.equal(
    verifier.matches("nl114514", "website@example.com", { credentialDomain: "https://www.ezviz.com/tr" }),
    false
  );
});

test("shop account verifier ignores a previously poisoned concrete-login alias", () => {
  const verifier = createShopAccountIdentityVerifier();
  assert.throws(() => verifier.remember("nl114514", "jp114514"));
  assert.equal(verifier.matches("nl114514", "jp114514"), false);
});

test("shop login reuse keeps the authenticated backend page", async () => {
  const visited = [];
  const page = {
    currentUrl: "https://shop.ezvizlife.com/templates/index",
    isClosed() {
      return false;
    },
    url() {
      return this.currentUrl;
    },
    locator() {
      return {
        first() {
          return {
            async isVisible() {
              return false;
            }
          };
        }
      };
    },
    async evaluate() {
      return "website-tr@example.com";
    },
    async goto(url) {
      visited.push(url);
      this.currentUrl = url;
    },
    async waitForTimeout() {}
  };
  const auth = createBrowserAuth({
    chromium: {},
    PROFILE_DIR: "",
    SHOP_PROFILE_DIR: "",
    SHOP_DASHBOARD_URL: "https://shop.ezvizlife.com/templates/index",
    SHOP_LOGIN_URL: "https://usauth.ezvizlife.com/signIn",
    SHOP_LOGOUT_URL: "",
    shopCredentials: { read() { throw new Error("should not read credentials"); } },
    logLine() {},
    normalizeBool: Boolean
  });

  const result = await auth.ensureShopLoggedIn(page, { username: "website-tr@example.com", password: "ok" }, []);

  assert.equal(result, page);
  assert.deepEqual(visited, []);
  assert.equal(page.url(), "https://shop.ezvizlife.com/templates/index");
});

test("shop account check keeps an authenticated new-shop session", async () => {
  const visited = [];
  const page = {
    currentUrl: "https://new-shop.ezvizlife.com/templates/list?pageNum=1&pageSize=20",
    isClosed() {
      return false;
    },
    url() {
      return this.currentUrl;
    },
    locator() {
      return {
        first() {
          return {
            async isVisible() {
              return false;
            }
          };
        }
      };
    },
    async evaluate() {
      return this.currentUrl.startsWith("https://shop.ezvizlife.com/")
        ? "website@example.com"
        : "new-shop-display";
    },
    async goto(url) {
      visited.push(url);
      this.currentUrl = url;
    },
    async waitForTimeout() {}
  };
  const auth = createBrowserAuth({
    chromium: {},
    PROFILE_DIR: "",
    SHOP_PROFILE_DIR: "",
    SHOP_DASHBOARD_URL: "https://shop.ezvizlife.com/templates/index",
    SHOP_LOGIN_URL: "https://usauth.ezvizlife.com/signIn",
    SHOP_LOGOUT_URL: "",
    shopCredentials: { read() { throw new Error("should not read credentials"); } },
    logLine() {},
    normalizeBool: Boolean
  });

  const result = await auth.ensureShopLoggedIn(page, { username: "new-shop-display", password: "ok" }, []);

  assert.equal(result, page);
  assert.deepEqual(visited, []);
  assert.equal(page.url(), "https://new-shop.ezvizlife.com/templates/list?pageNum=1&pageSize=20");
});

test("shop browser lock rejects concurrent tasks, allows re-entrant calls, and releases on finish", async () => {
  const lock = createShopBrowserLock();
  let releaseFirst;
  const firstStarted = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let finishFirst;
  const firstHold = new Promise((resolve) => {
    finishFirst = resolve;
  });

  const task1 = lock.run("Banner 配置", async () => {
    releaseFirst();
    const nested = await lock.run("内部子步骤", async () => "nested-ok");
    assert.equal(nested, "nested-ok");
    assert.equal(lock.getActive().label, "Banner 配置");
    await firstHold;
    return "task1-ok";
  });

  await firstStarted;
  await assert.rejects(
    lock.run("产品同步", async () => "should-not-run"),
    (error) => error.code === "SHOP_BROWSER_BUSY" && error.status === 409 && /Banner 配置/.test(error.message)
  );

  finishFirst();
  assert.equal(await task1, "task1-ok");
  assert.equal(lock.getActive(), null);
  assert.equal(await lock.run("产品同步", async () => "task2-ok"), "task2-ok");
});

test("browser launcher falls back to bundled chromium and ecadmin context recovers after close", async () => {
  const launchCalls = [];
  let closeHandler = null;
  let closed = false;
  const auth = createBrowserAuth({
    chromium: {
      async launchPersistentContext(_dir, options) {
        launchCalls.push(options);
        if (options.channel === "chrome") {
          throw new Error("Chromium distribution 'chrome' is not found");
        }
        closed = false;
        return {
          pages() {
            if (closed) throw new Error("Target page, context or browser has been closed");
            return [];
          },
          on(event, handler) {
            if (event === "close") closeHandler = handler;
          }
        };
      }
    },
    PROFILE_DIR: "ecadmin-profile",
    SHOP_PROFILE_DIR: "shop-profile",
    SHOP_DASHBOARD_URL: "https://shop.ezvizlife.com/templates/index",
    SHOP_LOGIN_URL: "https://usauth.ezvizlife.com/signIn",
    SHOP_LOGOUT_URL: "",
    shopCredentials: { read() { throw new Error("unused"); } },
    logLine() {},
    normalizeBool: Boolean
  });

  global.__ecadminContext = null;
  const first = await auth.getContext();
  assert.equal(await auth.getContext(), first);
  assert.equal(launchCalls.length, 2);
  assert.equal(launchCalls[0].channel, "chrome");
  assert.equal(launchCalls[1].channel, undefined);

  closed = true;
  closeHandler?.();
  const second = await auth.getContext();
  assert.notEqual(second, first);
  assert.equal(launchCalls.length, 4);
  global.__ecadminContext = null;
});

test("shop login retries reading account once via dashboard URL when first account check is blank", async () => {
  let evalCount = 0;
  const visited = [];
  const backendPage = {
    currentUrl: "https://shop.ezvizlife.com/templates/index",
    setDefaultTimeout() {},
    isClosed() { return false; },
    url() { return this.currentUrl; },
    locator() {
      return { first: () => ({ isVisible: async () => false }) };
    },
    async evaluate() {
      evalCount += 1;
      return evalCount === 1 ? "" : "br114514 Exit";
    },
    async goto(url) {
      visited.push(url);
      this.currentUrl = url;
    },
    async waitForTimeout() {}
  };
  const startPage = {
    currentUrl: "https://usauth.ezvizlife.com/signIn",
    isClosed() { return false; },
    url() { return this.currentUrl; },
    locator() {
      return { first: () => ({ isVisible: async () => false }) };
    },
    async evaluate(_fn, arg) { return arg ? true : ""; },
    async waitForNavigation() {},
    keyboard: { async press() {} },
    context() {
      return {
        async clearCookies() {},
        async newPage() { return backendPage; }
      };
    },
    async goto(url) { this.currentUrl = url; },
    async waitForTimeout() {},
    async close() {}
  };
  const auth = createBrowserAuth({
    chromium: {},
    PROFILE_DIR: "",
    SHOP_PROFILE_DIR: "",
    SHOP_DASHBOARD_URL: "https://shop.ezvizlife.com/templates/index",
    SHOP_LOGIN_URL: "https://usauth.ezvizlife.com/signIn",
    SHOP_LOGOUT_URL: "",
    shopCredentials: { read() { throw new Error("unused"); } },
    logLine() {},
    normalizeBool: Boolean
  });

  const result = await auth.ensureShopLoggedIn(startPage, {
    username: "website@example.com",
    password: "ok",
    credentialDomain: "www.ezviz.com/br"
  }, []);
  assert.equal(result, backendPage);
  assert.equal(evalCount, 2);
  assert.deepEqual(visited, [
    "https://shop.ezvizlife.com/templates/index",
    "https://shop.ezvizlife.com/templates/index"
  ]);
});
