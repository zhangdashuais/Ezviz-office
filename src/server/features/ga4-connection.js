const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const SCOPES = [
  "https://www.googleapis.com/auth/analytics",
  "https://www.googleapis.com/auth/analytics.edit",
  "https://www.googleapis.com/auth/webmasters",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/devstorage.read_only"
];
const SERVICE_ACCOUNT_FULL_SCOPES = [
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/devstorage.read_only"
];
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const GSC_API = "https://www.googleapis.com/webmasters/v3";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const GCS_API = "https://storage.googleapis.com/storage/v1";
const IAM_CREDENTIALS_API = "https://iamcredentials.googleapis.com/v1";
const DEFAULT_PRODUCT_TRACKER = {
  spreadsheetId: "1WB-qHIK6_jjH56ubzytJyOerl_HsrYJ08zslkMg3Vig",
  sheetId: 0,
  sheetTitle: "Product Status",
  timeZone: "Asia/Shanghai"
};
const PROXY_URL = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY;

if (PROXY_URL) {
  const { ProxyAgent, setGlobalDispatcher } = require("undici");
  setGlobalDispatcher(new ProxyAgent(PROXY_URL));
}

function propertyId(value) {
  const id = String(value || "").trim().replace(/^properties\//, "");
  if (!/^\d+$/.test(id)) throw new Error("GA4 Property ID must be numeric.");
  return id;
}

function oauthClient(value) {
  const json = typeof value === "string" || Buffer.isBuffer(value) ? JSON.parse(value.toString("utf8")) : value;
  const client = json?.installed || json?.web;
  if (!client?.client_id || !client?.client_secret) throw new Error("Invalid Google OAuth client JSON.");
  return { client_id: client.client_id, client_secret: client.client_secret };
}

function serviceAccountCredentials(value) {
  const json = typeof value === "string" || Buffer.isBuffer(value) ? JSON.parse(value.toString("utf8")) : value;
  if (json?.type !== "service_account" || !json?.client_email || !json?.private_key) {
    throw new Error("Invalid Google service account JSON.");
  }
  return {
    client_email: String(json.client_email).trim(),
    private_key: String(json.private_key),
    token_uri: String(json.token_uri || TOKEN_URL).trim() || TOKEN_URL
  };
}

function createServiceAccountJwt(sa, scopes = [SCOPES[3]], nowSec = Math.floor(Date.now() / 1000)) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iss: sa.client_email,
    scope: scopes.join(" "),
    aud: sa.token_uri || TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600
  })).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key, "base64url");
  return `${signingInput}.${signature}`;
}

const isoDateDaysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

async function defaultGcloudAccessToken() {
  try {
    const cmd = process.platform === "win32" ? "cmd.exe" : "gcloud";
    const args = process.platform === "win32"
      ? ["/d", "/s", "/c", "gcloud.cmd", "auth", "print-access-token"]
      : ["auth", "print-access-token"];
    const { stdout } = await execFileAsync(cmd, args, {
      env: process.env,
      windowsHide: true,
      timeout: 30000
    });
    const token = String(stdout || "").trim();
    if (!token) throw new Error("empty");
    return token;
  } catch {
    throw new Error("无法通过 gcloud 获取访问令牌，请先确认已登录 gcloud。");
  }
}

function createGa4Connection(options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const { clientPath, configPath, tokenPath, redirectUri } = options;
  const serviceAccountPath = options.serviceAccountPath || "";
  const impersonateServiceAccount = String(options.impersonateServiceAccount || "").trim();
  const serviceAccountScopes = Array.isArray(options.serviceAccountScopes) && options.serviceAccountScopes.length
    ? options.serviceAccountScopes
    : [SCOPES[3]];
  const preferServiceAccount = Boolean(options.preferServiceAccount);
  const gcloudAccessToken = options.gcloudAccessToken || defaultGcloudAccessToken;
  const pendingPath = options.pendingPath || path.join(path.dirname(tokenPath), "ga4-oauth-pending.json");
  const pending = new Map();
  const productTracker = { ...DEFAULT_PRODUCT_TRACKER, ...(options.productTracker || {}) };
  let cachedToken = null;

  const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  const readPending = () => {
    try {
      return readJson(pendingPath);
    } catch {
      return {};
    }
  };
  const readClient = () => {
    if (!fs.existsSync(clientPath)) throw new Error(`Missing OAuth client JSON: ${clientPath}`);
    return oauthClient(readJson(clientPath));
  };
  const readServiceAccount = () => {
    if (!serviceAccountPath || !fs.existsSync(serviceAccountPath)) return null;
    return serviceAccountCredentials(readJson(serviceAccountPath));
  };
  const hasOAuthRefreshToken = () => {
    try {
      return Boolean(tokenPath && fs.existsSync(tokenPath) && readJson(tokenPath).refresh_token);
    } catch {
      return false;
    }
  };
  const activeServiceAccountEmail = () => {
    let sa = null;
    try { sa = readServiceAccount(); } catch { sa = null; }
    return sa?.client_email || impersonateServiceAccount || "";
  };
  const saveJson = (file, value, mode) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2), mode ? { mode } : undefined);
  };
  const savePending = (value) => saveJson(pendingPath, value, 0o600);
  const saveServiceAccount = (input, optionalPropertyId) => {
    if (!serviceAccountPath) throw new Error("Missing serviceAccountPath configuration.");
    const parsed = typeof input === "string" || Buffer.isBuffer(input) ? JSON.parse(input.toString("utf8")) : input;
    const sa = serviceAccountCredentials(parsed);
    saveJson(serviceAccountPath, parsed, 0o600);
    cachedToken = null;
    const nextProp = String(optionalPropertyId ?? "").trim();
    if (nextProp && configPath) {
      saveJson(configPath, { propertyId: propertyId(nextProp) });
    }
    return { serviceAccountConfigured: true, serviceAccountEmail: sa.client_email };
  };
  const savePropertyId = (rawId) => {
    if (!configPath) throw new Error("Missing configPath configuration.");
    const id = propertyId(rawId);
    saveJson(configPath, { propertyId: id });
    return { propertyId: id };
  };

  async function json(url, options = {}) {
    const response = await fetchImpl(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (String(url) === TOKEN_URL && data.error === "invalid_grant") {
        const error = new Error("Google 授权已失效，请重新授权。");
        error.code = "GOOGLE_AUTH_EXPIRED";
        throw error;
      }
      if (response.status === 403) {
        const saEmail = activeServiceAccountEmail();
        const usingSa = Boolean(saEmail && (preferServiceAccount || !hasOAuthRefreshToken()));
        if (String(url).startsWith(SHEETS_API)) {
          if (usingSa) {
            throw new Error(`Google Sheets 权限不足：请将目标表格共享给服务账号 ${saEmail}（权限选择「编辑者 / Editor」）。`);
          }
          throw new Error("Google Sheets 权限不足。请先在 Google Cloud 启用 Google Sheets API，再到 GA4 / Google 数据页面点击“登录 Google 并连接”重新授权。");
        }
        if (String(url).startsWith(DATA_API) && usingSa) {
          throw new Error(`GA4 权限不足：请在 GA4「管理 → 媒体资源访问权限管理」中将服务账号 ${saEmail} 添加为「查看者 / Viewer」。`);
        }
        if (String(url).startsWith(GSC_API) && usingSa) {
          throw new Error(`GSC 权限不足：请在 Search Console「设置 → 用户和权限」中将服务账号 ${saEmail} 添加为「受限用户 / Restricted」。`);
        }
        if (String(url).startsWith(GCS_API) && usingSa) {
          throw new Error(`Cloud Storage 权限不足：请给服务账号 ${saEmail} 授予结果桶的「Storage Object Viewer」只读权限。`);
        }
      }
      throw new Error(data.error_description || data.error?.message || data.error || `Google request failed (${response.status}).`);
    }
    return data;
  }

  async function tokenRequest(params, tokenUrl = TOKEN_URL) {
    const data = await json(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params)
    });
    if (!data.access_token) throw new Error("Google OAuth did not return an access token.");
    return data;
  }

  async function serviceAccountAccessToken(scopesOverride) {
    const scopes = Array.isArray(scopesOverride) && scopesOverride.length ? scopesOverride : serviceAccountScopes;
    const sa = readServiceAccount();
    if (sa) {
      const jwt = createServiceAccountJwt(sa, scopes);
      const data = await tokenRequest({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: jwt
      }, sa.token_uri || TOKEN_URL);
      cachedToken = { value: data.access_token, expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000 };
      return data.access_token;
    }
    if (impersonateServiceAccount) {
      const userToken = await gcloudAccessToken();
      const data = await json(
        `${IAM_CREDENTIALS_API}/projects/-/serviceAccounts/${encodeURIComponent(impersonateServiceAccount)}:generateAccessToken`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${userToken}`,
            "content-type": "application/json"
          },
          body: JSON.stringify({ scope: scopes, lifetime: "3600s" })
        }
      );
      if (!data?.accessToken) throw new Error("IAM Credentials API did not return an accessToken.");
      const parsedExp = data.expireTime ? Date.parse(data.expireTime) : NaN;
      cachedToken = {
        value: data.accessToken,
        expiresAt: Number.isFinite(parsedExp) ? parsedExp : Date.now() + 3000 * 1000
      };
      return data.accessToken;
    }
    return null;
  }

  async function accessToken() {
    if (cachedToken?.expiresAt > Date.now() + 60000) return cachedToken.value;
    if (preferServiceAccount && activeServiceAccountEmail()) {
      const saToken = await serviceAccountAccessToken();
      if (saToken) return saToken;
    }
    if (tokenPath && fs.existsSync(tokenPath)) {
      try {
        const token = readJson(tokenPath);
        if (token.access_token && token.expires_at > Date.now() + 60000) return token.access_token;
        if (!token.refresh_token) throw new Error("Google authorization expired. Reconnect first.");
        const refreshed = await tokenRequest({ ...readClient(), refresh_token: token.refresh_token, grant_type: "refresh_token" });
        const saved = { ...token, ...refreshed, refresh_token: token.refresh_token, expires_at: Date.now() + Number(refreshed.expires_in || 3600) * 1000 };
        saveJson(tokenPath, saved, 0o600);
        cachedToken = { value: saved.access_token, expiresAt: saved.expires_at };
        return saved.access_token;
      } catch (error) {
        if (activeServiceAccountEmail()) {
          const fallbackToken = await serviceAccountAccessToken();
          if (fallbackToken) return fallbackToken;
        }
        throw error;
      }
    }
    const saToken = await serviceAccountAccessToken();
    if (saToken) return saToken;
    throw new Error("Google authorization expired. Reconnect first.");
  }

  async function google(url, body, token) {
    return json(url, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${token || await accessToken()}`,
        ...(body ? { "content-type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  }

  async function runReport(id, token) {
    const data = await google(`${DATA_API}/properties/${propertyId(id)}:runReport`, {
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      dimensions: [{ name: "date" }],
      metrics: ["activeUsers", "sessions", "screenPageViews"].map((name) => ({ name })),
      orderBys: [{ dimension: { dimensionName: "date" }, desc: true }],
      limit: 7
    }, token);
    return {
      headers: [...(data.dimensionHeaders || []), ...(data.metricHeaders || [])].map((item) => item.name),
      rows: (data.rows || []).map((row) => [...(row.dimensionValues || []), ...(row.metricValues || [])].map((item) => item.value))
    };
  }

  function saveOAuthClient(input) {
    const client = oauthClient(input);
    const normalized = input?.installed || input?.web ? (typeof input === "string" || Buffer.isBuffer(input) ? JSON.parse(input.toString("utf8")) : input) : { installed: client };
    saveJson(clientPath, normalized, 0o600);
    return { configured: true, clientPath: path.basename(clientPath) };
  }

  function start(input) {
    const purpose = String(input?.purpose || "ga4").trim().toLowerCase();
    const rawPropertyId = String(input?.propertyId ?? "").trim();
    let id = "";
    if (purpose === "sheets") {
      if (rawPropertyId) id = propertyId(rawPropertyId);
      else if (fs.existsSync(configPath)) {
        try { id = propertyId(readJson(configPath).propertyId); } catch {}
      }
    } else {
      id = propertyId(rawPropertyId);
      saveJson(configPath, { propertyId: id });
    }
    const client = readClient();
    const state = crypto.randomBytes(24).toString("hex");
    const request = { propertyId: id, purpose, createdAt: Date.now() };
    pending.set(state, request);
    const saved = readPending();
    for (const [key, value] of Object.entries(saved)) {
      if (!value?.createdAt || Date.now() - value.createdAt > 600000) delete saved[key];
    }
    saved[state] = request;
    savePending(saved);
    return {
      propertyId: id,
      purpose,
      authUrl: `${AUTH_URL}?${new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: SCOPES.join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state
      })}`
    };
  }

  async function complete(code, state) {
    const key = String(state || "");
    const saved = readPending();
    const request = pending.get(key) || saved[key];
    if (!request || Date.now() - request.createdAt > 600000) throw new Error("OAuth request expired. Reconnect first.");
    const token = await tokenRequest({ ...readClient(), code: String(code || ""), redirect_uri: redirectUri, grant_type: "authorization_code" });
    if (!token.refresh_token) throw new Error("Google did not return a refresh token. Reconnect and approve again.");
    token.scope = token.scope || SCOPES.join(" ");
    token.expires_at = Date.now() + Number(token.expires_in || 3600) * 1000;
    saveJson(tokenPath, token, 0o600);
    pending.delete(key);
    delete saved[key];
    savePending(saved);
    cachedToken = { value: token.access_token, expiresAt: token.expires_at };
    if (request.purpose === "sheets" || !request.propertyId) {
      return {
        propertyId: request.propertyId || "",
        sheetsConnected: String(token.scope || "").split(/\s+/).includes(SCOPES[3]),
        report: null
      };
    }
    return { propertyId: request.propertyId, report: await runReport(request.propertyId, token.access_token) };
  }

  async function test() {
    const id = propertyId(readJson(configPath).propertyId);
    const st = status();
    return { propertyId: id, sheetsConnected: st.sheetsConnected, authMode: st.authMode, report: await runReport(id) };
  }

  async function listGcsObjects(bucketName, prefix = "") {
    const bucket = String(bucketName || "").trim();
    if (!bucket) throw new Error("缺少 GCS 存储桶名称。");
    const qs = new URLSearchParams();
    if (prefix) qs.set("prefix", String(prefix));
    const url = `${GCS_API}/b/${encodeURIComponent(bucket)}/o${qs.toString() ? `?${qs}` : ""}`;
    const data = await google(url);
    return Array.isArray(data?.items) ? data.items : [];
  }

  async function readGcsJsonObject(bucketName, objectName) {
    const bucket = String(bucketName || "").trim();
    const object = String(objectName || "").trim();
    if (!bucket || !object) throw new Error("缺少 GCS 存储桶或对象路径。");
    const url = `${GCS_API}/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(object)}?alt=media`;
    return google(url);
  }

  async function listSearchConsoleSites() {
    const data = await google(`${GSC_API}/sites`);
    return (data.siteEntry || []).map(({ siteUrl, permissionLevel }) => ({ siteUrl, permissionLevel }));
  }

  async function querySearchConsole(input = {}) {
    const siteUrl = String(input.siteUrl || "").trim();
    if (!siteUrl) throw new Error("Search Console siteUrl is required.");
    const data = await google(`${GSC_API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      startDate: input.startDate || isoDateDaysAgo(7),
      endDate: input.endDate || isoDateDaysAgo(1),
      dimensions: input.dimensions || ["date"],
      rowLimit: Number(input.rowLimit || 10)
    });
    return {
      siteUrl,
      rows: (data.rows || []).map(({ keys = [], clicks = 0, impressions = 0, ctr = 0, position = 0 }) => ({ keys, clicks, impressions, ctr, position }))
    };
  }

  function currentDateSerial() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: productTracker.timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric"
    }).formatToParts(new Date()).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000 + 25569;
  }

  const normalizedProductName = (value) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  const trackerRange = () => encodeURIComponent(`'${productTracker.sheetTitle.replace(/'/g, "''")}'!A:D`);

  async function inspectServiceCenterProduct(productName) {
    const name = String(productName || "").trim();
    if (!name) throw new Error("产品名称不能为空。");
    const base = `${SHEETS_API}/${productTracker.spreadsheetId}`;
    const metadata = await google(`${base}?fields=sheets(properties)`);
    const sheet = (metadata.sheets || []).find(({ properties }) => (
      Number(properties?.sheetId) === Number(productTracker.sheetId)
      && properties?.title === productTracker.sheetTitle
    ));
    if (!sheet) throw new Error(`Google Sheet 中未找到 ${productTracker.sheetTitle}（gid=${productTracker.sheetId}）。`);
    const data = await google(`${base}/values/${trackerRange()}?majorDimension=ROWS`);
    const rows = data.values || [];
    const matchIndex = rows.findIndex((row) => normalizedProductName(row[0]) === normalizedProductName(name));
    let lastRow = 0;
    rows.forEach((row, index) => {
      if (row.some((value) => String(value ?? "").trim())) lastRow = index + 1;
    });
    return {
      exists: matchIndex >= 0,
      row: matchIndex >= 0 ? matchIndex + 1 : null,
      values: matchIndex >= 0 ? rows[matchIndex].slice(0, 4) : null,
      lastRow,
      spreadsheetId: productTracker.spreadsheetId,
      sheetTitle: productTracker.sheetTitle
    };
  }

  async function syncServiceCenterProduct(productName) {
    const before = await inspectServiceCenterProduct(productName);
    if (before.exists) return { ...before, status: "exists" };
    if (before.lastRow < 4) throw new Error("Product Status 缺少可复制的示例数据行，已停止写入。");
    const destinationRow = before.lastRow + 1;
    const startRowIndex = destinationRow - 1;
    await google(`${SHEETS_API}/${productTracker.spreadsheetId}:batchUpdate`, {
      requests: [
        {
          copyPaste: {
            source: {
              sheetId: productTracker.sheetId,
              startRowIndex: before.lastRow - 1,
              endRowIndex: before.lastRow,
              startColumnIndex: 0,
              endColumnIndex: 4
            },
            destination: {
              sheetId: productTracker.sheetId,
              startRowIndex,
              endRowIndex: startRowIndex + 1,
              startColumnIndex: 0,
              endColumnIndex: 4
            },
            pasteType: "PASTE_NORMAL",
            pasteOrientation: "NORMAL"
          }
        },
        {
          updateCells: {
            range: {
              sheetId: productTracker.sheetId,
              startRowIndex,
              endRowIndex: startRowIndex + 1,
              startColumnIndex: 0,
              endColumnIndex: 4
            },
            rows: [{ values: [
              { userEnteredValue: { stringValue: String(productName).trim() } },
              { userEnteredValue: { numberValue: currentDateSerial() } },
              { userEnteredValue: { stringValue: "Live" } },
              { userEnteredValue: { stringValue: "Live" } }
            ] }],
            fields: "userEnteredValue"
          }
        }
      ]
    });
    const after = await inspectServiceCenterProduct(productName);
    if (!after.exists || after.row !== destinationRow || after.values?.[2] !== "Live" || after.values?.[3] !== "Live") {
      throw new Error("Google Sheet 写入后的回读验证失败，请人工检查目标表。");
    }
    return { ...after, status: "appended" };
  }

  async function readSpreadsheetSheets(spreadsheetId, options = {}) {
    const id = String(spreadsheetId || productTracker.spreadsheetId || "").trim();
    if (!id) throw new Error("Google Sheet spreadsheetId 不能为空。");
    const rangeSuffix = String(options.rangeSuffix || "A:H").trim() || "A:H";
    const base = `${SHEETS_API}/${encodeURIComponent(id)}`;
    const metadata = await google(`${base}?fields=properties.title,sheets(properties(sheetId,title,hidden,gridProperties))`);
    const allSheets = (metadata.sheets || []).map((item) => item.properties || {});
    const selectedSheets = typeof options.sheetFilter === "function"
      ? allSheets.filter(options.sheetFilter)
      : allSheets;
    const sheets = [];
    const chunkSize = 25;
    for (let index = 0; index < selectedSheets.length; index += chunkSize) {
      const chunk = selectedSheets.slice(index, index + chunkSize);
      const query = chunk
        .map((sheet) => `ranges=${encodeURIComponent(`'${String(sheet.title || "").replace(/'/g, "''")}'!${rangeSuffix}`)}`)
        .join("&");
      const batch = await google(`${base}/values:batchGet?${query}&majorDimension=ROWS`);
      const valueRanges = batch.valueRanges || [];
      chunk.forEach((sheet, offset) => {
        sheets.push({
          sheetId: Number(sheet.sheetId),
          title: String(sheet.title || ""),
          hidden: Boolean(sheet.hidden),
          values: valueRanges[offset]?.values || []
        });
      });
    }
    return {
      spreadsheetId: id,
      spreadsheetTitle: String(metadata.properties?.title || ""),
      sheets
    };
  }

  async function readSpreadsheetValues(spreadsheetId, ranges = [], options = {}) {
    const id = String(spreadsheetId || productTracker.spreadsheetId || "").trim();
    if (!id) throw new Error("Google Sheet spreadsheetId 不能为空。");
    const list = (Array.isArray(ranges) ? ranges : [ranges]).map((item) => String(item || "").trim()).filter(Boolean);
    if (!list.length) throw new Error("Google Sheet ranges 不能为空。");
    const valueRenderOption = String(options.valueRenderOption || "FORMATTED_VALUE").trim();
    const base = `${SHEETS_API}/${encodeURIComponent(id)}`;
    const valueRanges = [];
    const chunkSize = 25;
    for (let index = 0; index < list.length; index += chunkSize) {
      const chunk = list.slice(index, index + chunkSize);
      const query = chunk.map((range) => `ranges=${encodeURIComponent(range)}`).join("&");
      const batch = await google(
        `${base}/values:batchGet?${query}&majorDimension=ROWS&valueRenderOption=${encodeURIComponent(valueRenderOption)}`
      );
      valueRanges.push(...(batch.valueRanges || []));
    }
    return { spreadsheetId: id, valueRanges };
  }

  async function readSpreadsheetSheetList(spreadsheetId) {
    const id = String(spreadsheetId || productTracker.spreadsheetId || "").trim();
    if (!id) throw new Error("Google Sheet spreadsheetId 不能为空。");
    const base = `${SHEETS_API}/${encodeURIComponent(id)}`;
    const metadata = await google(`${base}?fields=properties.title,sheets(properties(sheetId,title,hidden,gridProperties))`);
    return {
      spreadsheetId: id,
      spreadsheetTitle: String(metadata.properties?.title || ""),
      sheets: (metadata.sheets || []).map((item) => {
        const props = item.properties || {};
        return {
          sheetId: Number(props.sheetId),
          title: String(props.title || ""),
          hidden: Boolean(props.hidden),
          rowCount: Number(props.gridProperties?.rowCount || 0),
          columnCount: Number(props.gridProperties?.columnCount || 0)
        };
      })
    };
  }

  async function batchUpdateSpreadsheetValues(spreadsheetId, data = [], options = {}) {
    const id = String(spreadsheetId || productTracker.spreadsheetId || "").trim();
    if (!id) throw new Error("Google Sheet spreadsheetId 不能为空。");
    const items = Array.isArray(data) ? data.filter((entry) => entry && entry.range && Array.isArray(entry.values)) : [];
    if (!items.length) return { spreadsheetId: id, totalUpdatedCells: 0, responses: [] };
    const valueInputOption = String(options.valueInputOption || "RAW").trim();
    const base = `${SHEETS_API}/${encodeURIComponent(id)}`;
    let totalUpdatedCells = 0;
    const responses = [];
    const chunkSize = 200;
    for (let index = 0; index < items.length; index += chunkSize) {
      const chunk = items.slice(index, index + chunkSize);
      const result = await google(`${base}/values:batchUpdate`, {
        valueInputOption,
        data: chunk
      });
      totalUpdatedCells += Number(result?.totalUpdatedCells || 0);
      responses.push(result);
    }
    return { spreadsheetId: id, totalUpdatedCells, responses };
  }

  async function batchUpdateSpreadsheet(spreadsheetId, requests) {
    return google(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, { requests });
  }

  function status() {
    let id = "";
    let sa = null;
    try { sa = readServiceAccount(); } catch { sa = null; }
    let hasClient = false;
    try {
      readClient();
      hasClient = true;
    } catch {
      hasClient = Boolean(clientPath && fs.existsSync(clientPath));
    }
    try { id = propertyId(readJson(configPath).propertyId); } catch {}
    let token = {};
    try { token = tokenPath && fs.existsSync(tokenPath) ? readJson(tokenPath) : {}; } catch {}
    const hasRefreshToken = Boolean(token.refresh_token);
    const oauthSheetsScope = String(token.scope || "").split(/\s+/).includes(SCOPES[3]);
    const saEmail = sa?.client_email || impersonateServiceAccount || "";
    const hasSa = Boolean(saEmail);
    return {
      configured: hasClient || hasSa,
      connected: hasRefreshToken || hasSa,
      sheetsConnected: oauthSheetsScope || hasSa,
      authMode: preferServiceAccount && hasSa ? "service-account" : (hasRefreshToken ? "oauth" : (hasSa ? "service-account" : "none")),
      serviceAccountConfigured: hasSa,
      serviceAccountEmail: saEmail,
      propertyId: id
    };
  }

  async function runCustomReport(id, body) {
    return google(DATA_API + "/properties/" + propertyId(id) + ":runReport", body);
  }

  async function inspectUrlIndex(siteUrl, inspectionUrl) {
    return google("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
      siteUrl: String(siteUrl || "").trim(),
      inspectionUrl: String(inspectionUrl || "").trim()
    });
  }

  return {
    start,
    complete,
    runCustomReport,
    inspectUrlIndex,
    saveOAuthClient,
    saveServiceAccount,
    savePropertyId,
    getAccessToken: accessToken,
    listGcsObjects,
    readGcsJsonObject,
    test,
    status,
    listSearchConsoleSites,
    querySearchConsole,
    inspectServiceCenterProduct,
    syncServiceCenterProduct,
    readSpreadsheetSheets,
    readSpreadsheetSheetList,
    readSpreadsheetValues,
    batchUpdateSpreadsheet,
    batchUpdateSpreadsheetValues
  };
}

module.exports = { propertyId, oauthClient, serviceAccountCredentials, createServiceAccountJwt, createGa4Connection, SCOPES, SERVICE_ACCOUNT_FULL_SCOPES, isoDateDaysAgo, DEFAULT_PRODUCT_TRACKER };
