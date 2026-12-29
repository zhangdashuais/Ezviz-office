const fs = require("node:fs/promises");
const path = require("node:path");
const { spreadsheetId } = require("./regional-revision-sheet");

function createRegionalRevisionAppsScript({ configPath, sheets, fetchImpl = fetch }) {
  async function readConfig() {
    try {
      return JSON.parse(await fs.readFile(configPath, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  async function call(config, action, payload = {}) {
    const response = await fetchImpl(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, action, secret: config.secret }),
      signal: AbortSignal.timeout(45000)
    });
    const data = await response.json().catch(() => null);
    if (!data) throw new Error("Apps Script 未返回 JSON，请核对 /exec 地址和 Web 应用的访问设置。");
    if (!response.ok || !data.ok) throw new Error(data.error || `Apps Script 请求失败（HTTP ${response.status}）。`);
    if (data.spreadsheetId !== spreadsheetId) throw new Error("此 Apps Script 未绑定指定的区域修订表。");
    return data.result;
  }

  async function configure({ url, secret }) {
    let parsed;
    try { parsed = new URL(String(url || "").trim()); } catch {}
    if (parsed?.origin !== "https://script.google.com" || parsed.username || parsed.password
      || !/^\/(?:a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(parsed.pathname) || parsed.search || parsed.hash) {
      throw new Error("请填写 Google Apps Script 部署后以 /exec 结尾的 Web 应用地址。");
    }
    const config = { url: parsed.href, secret: String(secret || "").trim() };
    if (config.secret.length < 24) throw new Error("请填写与脚本属性 REGIONAL_REVISION_SECRET 一致的至少 24 位密钥。");
    await call(config, "metadata");
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
    return { configured: true };
  }

  return {
    configure,
    async status() { return { configured: Boolean(await readConfig()) }; },
    async readSpreadsheetSheetList(id) {
      const config = await readConfig();
      return config ? call(config, "metadata") : sheets.readSpreadsheetSheetList(id);
    },
    async readSpreadsheetValues(id, ranges, options) {
      const config = await readConfig();
      return config ? call(config, "values", { ranges, valueRenderOption: options.valueRenderOption })
        : sheets.readSpreadsheetValues(id, ranges, options);
    },
    async batchUpdateSpreadsheet(id, requests, target) {
      const config = await readConfig();
      return config ? call(config, "update", { requests, ...target }) : sheets.batchUpdateSpreadsheet(id, requests);
    }
  };
}

module.exports = { createRegionalRevisionAppsScript };
