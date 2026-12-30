const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { createGa4Connection, createServiceAccountJwt, SCOPES } = require("./ga4-connection");

test("GA4 OAuth completes authorization and reads a report", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ga4-oauth-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json")
  };
  fs.writeFileSync(files.clientPath, JSON.stringify({
    installed: { client_id: "client-id", client_secret: "client-secret" }
  }));
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push([url, options]);
    if (url.includes("oauth2")) {
      return {
        ok: true,
        json: async () => ({ access_token: "token", refresh_token: "refresh", expires_in: 3600 })
      };
    }
    return {
      ok: true,
      json: async () => ({
        dimensionHeaders: [{ name: "date" }],
        metricHeaders: [{ name: "activeUsers" }],
        rows: [{ dimensionValues: [{ value: "20260808" }], metricValues: [{ value: "12" }] }]
      })
    };
  };
  let feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl
  });

  const started = feature.start({ propertyId: "properties/311294431" });
  const authParams = new URL(started.authUrl).searchParams;
  const state = authParams.get("state");
  feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl
  });
  const result = await feature.complete("authorization-code", state);

  for (const scope of SCOPES) assert.match(authParams.get("scope"), new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(result.propertyId, "311294431");
  assert.deepEqual(result.report.rows, [["20260808", "12"]]);
  assert.equal(requests.length, 2);
  assert.match(requests[1][0], /properties\/311294431:runReport$/);
  assert.deepEqual(feature.status(), {
    configured: true,
    connected: true,
    sheetsConnected: true,
    authMode: "oauth",
    serviceAccountConfigured: false,
    serviceAccountEmail: "",
    propertyId: "311294431"
  });
});

test("Search Console lists sites and queries search analytics", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gsc-oauth-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json")
  };
  fs.writeFileSync(files.clientPath, JSON.stringify({
    installed: { client_id: "client-id", client_secret: "client-secret" }
  }));
  fs.writeFileSync(files.configPath, JSON.stringify({ propertyId: "311294431" }));
  fs.writeFileSync(files.tokenPath, JSON.stringify({
    access_token: "token",
    refresh_token: "refresh",
    expires_at: Date.now() + 3600000
  }));
  const requests = [];
  const feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl: async (url, options = {}) => {
      requests.push([url, options]);
      if (url.endsWith("/sites")) {
        return {
          ok: true,
          json: async () => ({ siteEntry: [{ siteUrl: "https://www.ezviz.com/", permissionLevel: "siteOwner" }] })
        };
      }
      return {
        ok: true,
        json: async () => ({ rows: [{ keys: ["2026-08-08"], clicks: 3, impressions: 30, ctr: 0.1, position: 8.5 }] })
      };
    }
  });

  const sites = await feature.listSearchConsoleSites();
  const query = await feature.querySearchConsole({ siteUrl: "https://www.ezviz.com/" });

  assert.deepEqual(sites, [{ siteUrl: "https://www.ezviz.com/", permissionLevel: "siteOwner" }]);
  assert.equal(query.rows[0].clicks, 3);
  assert.match(requests[1][0], /\/sites\/https%3A%2F%2Fwww\.ezviz\.com%2F\/searchAnalytics\/query$/);
  assert.equal(JSON.parse(requests[1][1].body).dimensions[0], "date");
});

test("service center tracker copies the exemplar row, appends values, and verifies", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sheets-oauth-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json")
  };
  fs.writeFileSync(files.clientPath, JSON.stringify({ installed: { client_id: "id", client_secret: "secret" } }));
  fs.writeFileSync(files.tokenPath, JSON.stringify({ access_token: "token", refresh_token: "refresh", expires_at: Date.now() + 3600000 }));
  let appended = false;
  let batchBody;
  const feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost/callback",
    fetchImpl: async (url, options = {}) => {
      if (url.includes(":batchUpdate")) {
        appended = true;
        batchBody = JSON.parse(options.body);
        return { ok: true, json: async () => ({}) };
      }
      if (url.includes("/values/")) {
        const rows = [["Product", "Date", "Service", "Website"], ["A", "2026/9/7", "Live", "Live"], ["B", "2026/9/8", "Live", "Live"], ["Existing", "2026/9/9", "Live", "Live"]];
        if (appended) rows.push(["New Product", "2026/9/10", "Live", "Live"]);
        return { ok: true, json: async () => ({ values: rows }) };
      }
      return { ok: true, json: async () => ({ sheets: [{ properties: { sheetId: 0, title: "Product Status" } }] }) };
    }
  });

  const result = await feature.syncServiceCenterProduct("New Product");
  assert.equal(result.status, "appended");
  assert.equal(result.row, 5);
  assert.equal(batchBody.requests[0].copyPaste.pasteType, "PASTE_NORMAL");
  assert.equal(batchBody.requests[1].updateCells.rows[0].values[0].userEnteredValue.stringValue, "New Product");
  assert.equal(batchBody.requests[1].updateCells.rows[0].values[2].userEnteredValue.stringValue, "Live");
});

test("Sheets helpers list tabs, read formulas/values, and batch-update values", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sheets-batch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json")
  };
  fs.writeFileSync(files.clientPath, JSON.stringify({ installed: { client_id: "id", client_secret: "secret" } }));
  fs.writeFileSync(files.tokenPath, JSON.stringify({ access_token: "token", refresh_token: "refresh", expires_at: Date.now() + 3600000 }));
  const calls = [];
  const feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost/callback",
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.includes("/values:batchGet")) {
        return { ok: true, json: async () => ({ valueRanges: [{ values: [["=A1"]] }] }) };
      }
      if (url.includes("/values:batchUpdate")) {
        return { ok: true, json: async () => ({ totalUpdatedCells: 1 }) };
      }
      return {
        ok: true,
        json: async () => ({
          properties: { title: "Tracker" },
          sheets: [{ properties: { sheetId: 0, title: "Product Status", hidden: false, gridProperties: { rowCount: 100, columnCount: 64 } } }]
        })
      };
    }
  });

  const list = await feature.readSpreadsheetSheetList("sheet-1");
  assert.equal(list.sheets[0].title, "Product Status");

  const vals = await feature.readSpreadsheetValues("sheet-1", ["'Product Status'!D4"], { valueRenderOption: "FORMULA" });
  assert.equal(vals.valueRanges[0].values[0][0], "=A1");
  assert.match(calls[1].url, /valueRenderOption=FORMULA/);

  const updated = await feature.batchUpdateSpreadsheetValues("sheet-1", [{ range: "'DE'!H4", values: [["Live"]] }], { valueInputOption: "RAW" });
  assert.equal(updated.totalUpdatedCells, 1);
  assert.deepEqual(JSON.parse(calls[2].options.body), {
    valueInputOption: "RAW",
    data: [{ range: "'DE'!H4", values: [["Live"]] }]
  });
});

test("Sheets-only OAuth saves client JSON and completes without requiring GA4 propertyId", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sheets-oauth-only-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json")
  };
  const requests = [];
  const feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl: async (url) => {
      requests.push(url);
      return {
        ok: true,
        json: async () => ({
          access_token: "token",
          refresh_token: "refresh",
          expires_in: 3600,
          scope: SCOPES.join(" ")
        })
      };
    }
  });

  const saved = feature.saveOAuthClient({ installed: { client_id: "cid", client_secret: "csec" } });
  assert.equal(saved.configured, true);
  assert.equal(JSON.stringify(saved).includes("csec"), false);
  assert.equal(feature.status().configured, true);
  assert.equal(feature.status().connected, false);

  const started = feature.start({ purpose: "sheets" });
  const state = new URL(started.authUrl).searchParams.get("state");
  const done = await feature.complete("auth-code", state);
  assert.equal(done.sheetsConnected, true);
  assert.equal(done.report, null);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /oauth2\.googleapis\.com\/token/);
  assert.equal(feature.status().sheetsConnected, true);
});

test("static Service Account JWT authenticates Sheets API and reports 403 sharing guidance", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sheets-sa-jwt-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const saEmail = "bot@test-project.iam.gserviceaccount.com";
  const sa = {
    type: "service_account",
    client_email: saEmail,
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: "https://oauth2.googleapis.com/token"
  };

  const jwt = createServiceAccountJwt(sa, [SCOPES[3]], 1700000000);
  const parts = jwt.split(".");
  assert.equal(parts.length, 3);
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  assert.equal(verifier.verify(publicKey, parts[2], "base64url"), true);
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  assert.equal(payload.iss, saEmail);
  assert.equal(payload.scope, SCOPES[3]);

  const files = {
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json"),
    serviceAccountPath: path.join(root, "sa.json")
  };
  let return403 = false;
  const calls = [];
  const feature = createGa4Connection({
    ...files,
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.includes("oauth2.googleapis.com/token")) {
        return { ok: true, json: async () => ({ access_token: "sa-token", expires_in: 3600 }) };
      }
      if (return403) {
        return { ok: false, status: 403, json: async () => ({ error: { message: "Forbidden" } }) };
      }
      if (url.includes("/values:batchUpdate")) {
        return { ok: true, json: async () => ({ totalUpdatedCells: 1 }) };
      }
      return { ok: true, json: async () => ({ properties: { title: "Tracker" }, sheets: [] }) };
    }
  });

  const saved = feature.saveServiceAccount(sa);
  assert.deepEqual(saved, { serviceAccountConfigured: true, serviceAccountEmail: saEmail });
  assert.equal(JSON.stringify(feature.status()).includes("PRIVATE KEY"), false);
  assert.deepEqual(feature.status(), {
    configured: true,
    connected: true,
    sheetsConnected: true,
    authMode: "service-account",
    serviceAccountConfigured: true,
    serviceAccountEmail: saEmail,
    propertyId: ""
  });

  await feature.readSpreadsheetSheetList("sheet-1");
  await feature.batchUpdateSpreadsheetValues("sheet-1", [{ range: "'DE'!H4", values: [["Live"]] }]);
  assert.match(calls[0].options.body.toString(), /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
  assert.equal(calls[1].options.headers.authorization, "Bearer sa-token");

  return403 = true;
  await assert.rejects(
    () => feature.readSpreadsheetSheetList("sheet-1"),
    new RegExp(saEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  );
});

test("keyless Service Account impersonation exchanges gcloud token via IAM Credentials API", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sheets-sa-imp-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const saEmail = "ezviz-ga4-reader@windy-city-494410-v3.iam.gserviceaccount.com";
  const calls = [];
  let return403 = false;
  const feature = createGa4Connection({
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json"),
    impersonateServiceAccount: saEmail,
    gcloudAccessToken: async () => "gcloud-user-token",
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.includes(":generateAccessToken")) {
        return {
          ok: true,
          json: async () => ({
            accessToken: "impersonated-sheets-token",
            expireTime: new Date(Date.now() + 3600 * 1000).toISOString()
          })
        };
      }
      if (return403) {
        return { ok: false, status: 403, json: async () => ({ error: { message: "Forbidden" } }) };
      }
      return {
        ok: true,
        json: async () => ({
          properties: { title: "Website Plan" },
          sheets: [{ properties: { sheetId: 0, title: "Product Status", hidden: false } }]
        })
      };
    }
  });

  assert.deepEqual(feature.status(), {
    configured: true,
    connected: true,
    sheetsConnected: true,
    authMode: "service-account",
    serviceAccountConfigured: true,
    serviceAccountEmail: saEmail,
    propertyId: ""
  });

  const meta = await feature.readSpreadsheetSheetList("sheet-1");
  assert.equal(meta.spreadsheetTitle, "Website Plan");
  assert.match(calls[0].url, /iamcredentials\.googleapis\.com\/v1\/projects\/-\/serviceAccounts\/ezviz-ga4-reader%40windy-city-494410-v3\.iam\.gserviceaccount\.com:generateAccessToken$/);
  assert.equal(calls[0].options.headers.authorization, "Bearer gcloud-user-token");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    scope: ["https://www.googleapis.com/auth/spreadsheets"],
    lifetime: "3600s"
  });
  assert.equal(calls[1].options.headers.authorization, "Bearer impersonated-sheets-token");

  return403 = true;
  await assert.rejects(
    () => feature.readSpreadsheetSheetList("sheet-1"),
    new RegExp(saEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  );
});

test("Service Account supports GA4, GSC, and GCS with preferServiceAccount and helpful 403 errors", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ga4-sa-full-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const saEmail = "ezviz-monitor-sheets@windy-city-494410-v3.iam.gserviceaccount.com";
  const sa = {
    type: "service_account",
    client_email: saEmail,
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: "https://oauth2.googleapis.com/token"
  };

  let failGa4With403 = false;
  const feature = createGa4Connection({
    clientPath: path.join(root, "client.json"),
    configPath: path.join(root, "config.json"),
    tokenPath: path.join(root, "token.json"),
    serviceAccountPath: path.join(root, "sa.json"),
    serviceAccountScopes: [
      "https://www.googleapis.com/auth/analytics.readonly",
      "https://www.googleapis.com/auth/webmasters.readonly",
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/devstorage.read_only"
    ],
    preferServiceAccount: true,
    redirectUri: "http://localhost:3217/api/ga4/oauth/callback",
    fetchImpl: async (url) => {
      if (url.includes("oauth2.googleapis.com/token")) {
        return { ok: true, json: async () => ({ access_token: "full-sa-token", expires_in: 3600 }) };
      }
      if (url.includes(":runReport")) {
        if (failGa4With403) return { ok: false, status: 403, json: async () => ({ error: { message: "Forbidden" } }) };
        return {
          ok: true,
          json: async () => ({
            dimensionHeaders: [{ name: "date" }],
            metricHeaders: [{ name: "sessions" }],
            rows: [{ dimensionValues: [{ value: "20261229" }], metricValues: [{ value: "42" }] }]
          })
        };
      }
      if (url.includes("/storage/v1/b/")) {
        if (url.includes("alt=media")) return { ok: true, json: async () => ({ status: "completed" }) };
        return { ok: true, json: async () => ({ items: [{ name: "plan/runs/2026-12-29.json" }] }) };
      }
      return { ok: true, json: async () => ({ siteEntry: [{ siteUrl: "sc-domain:ezviz.com", permissionLevel: "siteRestrictedUser" }] }) };
    }
  });

  feature.saveServiceAccount(sa, "311294431");
  assert.equal(feature.status().authMode, "service-account");
  assert.equal(feature.status().propertyId, "311294431");

  const report = await feature.test();
  assert.equal(report.propertyId, "311294431");
  assert.deepEqual(report.report.rows, [["20261229", "42"]]);

  const gscSites = await feature.listSearchConsoleSites();
  assert.equal(gscSites[0].siteUrl, "sc-domain:ezviz.com");

  const objs = await feature.listGcsObjects("my-bucket", "plan/runs/");
  assert.equal(objs[0].name, "plan/runs/2026-12-29.json");
  const payload = await feature.readGcsJsonObject("my-bucket", "plan/runs/2026-12-29.json");
  assert.equal(payload.status, "completed");

  failGa4With403 = true;
  await assert.rejects(() => feature.test(), /GA4 权限不足/);
});
