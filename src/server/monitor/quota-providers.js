const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");

const runFile = promisify(execFile);

const AGY_INSTALL_HINT = "未安装 Antigravity CLI（agy），请在 PowerShell 运行 irm https://antigravity.google/cli/install.ps1 | iex 安装后刷新";

function findExecutable(candidates = [], pathEnv = process.env.PATH || "") {
  const isWin = process.platform === "win32";
  const exts = isWin ? ["", ".exe", ".cmd", ".bat"] : [""];
  const checked = new Set();

  for (const candidate of candidates) {
    if (!candidate) continue;
    const isBare = !candidate.includes("/") && !candidate.includes("\\");
    if (isBare) {
      const dirs = String(pathEnv || "").split(path.delimiter).filter(Boolean);
      for (const dir of dirs) {
        for (const ext of exts) {
          const full = path.join(dir, candidate + ext);
          if (checked.has(full)) continue;
          checked.add(full);
          if (fs.existsSync(full)) {
            try {
              if (fs.statSync(full).isFile()) return full;
            } catch {
              // ignore stat failures
            }
          }
        }
      }
    } else {
      if (checked.has(candidate)) continue;
      checked.add(candidate);
      if (fs.existsSync(candidate)) {
        try {
          if (fs.statSync(candidate).isFile()) return candidate;
        } catch {
          // ignore stat failures
        }
      }
    }
  }
  return null;
}

function findCodexBinary({ env = process.env } = {}) {
  const local = env.LOCALAPPDATA || "";
  const roaming = env.APPDATA || "";
  return findExecutable(
    [
      env.CODEX_BIN,
      "codex",
      local ? path.join(local, "OpenAI", "Codex", "bin", "codex.exe") : "",
      roaming ? path.join(roaming, "npm", "codex.cmd") : "",
    ],
    env.PATH || "",
  );
}

function findAgyBinary({ env = process.env } = {}) {
  const local = env.LOCALAPPDATA || "";
  const profile = env.USERPROFILE || env.HOME || "";
  return findExecutable(
    [
      env.AGY_BIN,
      "agy",
      local ? path.join(local, "agy", "bin", "agy.exe") : "",
      profile ? path.join(profile, ".local", "bin", "agy") : "",
    ],
    env.PATH || "",
  );
}

function formatWindowLabel(windowDurationMins) {
  const mins = Number(windowDurationMins);
  if (!Number.isFinite(mins) || mins <= 0) return "额度";
  if (mins >= 240 && mins <= 360) return "5 小时";
  if (mins >= 9000) return "每周";
  if (mins >= 1440) return `${Math.round(mins / 1440)} 天`;
  if (mins >= 60) return `${Math.round(mins / 60)} 小时`;
  return `${Math.round(mins)} 分钟`;
}

function toIsoTimestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return date.getTime() > 0 ? date.toISOString() : null;
  }
  if (typeof value === "string") {
    const numeric = Number(value);
    if (value.trim() !== "" && Number.isFinite(numeric)) {
      return toIsoTimestamp(numeric);
    }
    const match = /^\/Date\((-?\d+)\)\/$/.exec(value);
    const date = new Date(match ? Number(match[1]) : value);
    return date.getTime() > 0 ? date.toISOString() : null;
  }
  const date = new Date(value);
  return date.getTime() > 0 ? date.toISOString() : null;
}

function clampPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, Number(num.toFixed(1))));
}

function parseCodexRateLimits(result, updatedIso = new Date().toISOString()) {
  const byId = result?.rateLimitsByLimitId || {};
  const limit = result?.rateLimits || byId.codex || Object.values(byId)[0];
  if (!limit || (!limit.primary && !limit.secondary)) {
    throw new Error("Codex 未返回有效的额度数据");
  }
  const metrics = [];
  for (const bucket of [limit.primary, limit.secondary]) {
    if (!bucket) continue;
    const used = Number(bucket.usedPercent);
    const percent = Number.isFinite(used) ? clampPercent(100 - used) : null;
    const windowLabel = formatWindowLabel(bucket.windowDurationMins);
    metrics.push({
      name: `Codex · ${windowLabel}`,
      percent,
      value: percent == null ? "—" : `${percent}%`,
      reset: toIsoTimestamp(bucket.resetsAt),
    });
  }
  if (limit.credits?.hasCredits && !limit.credits?.unlimited && limit.credits?.balance != null) {
    metrics.push({
      name: "Codex · 额外额度",
      percent: null,
      value: String(limit.credits.balance),
      reset: null,
    });
  }
  return {
    name: "Codex",
    error: null,
    updated: updatedIso,
    metrics,
  };
}

function queryCodexQuota({ binary, spawnImpl = spawn, timeoutMs = 25_000 } = {}) {
  const bin = binary || findCodexBinary();
  if (!bin) {
    return Promise.reject(
      Object.assign(new Error("未检测到本机 Codex CLI，请先安装并登录 codex"), {
        code: "CLI_NOT_INSTALLED",
      }),
    );
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = "";
    let stderr = "";
    const isScript = /\.cmd$|\.bat$/i.test(bin);
    const child = spawnImpl(bin, ["app-server", "--stdio"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: isScript,
    });

    const timer = setTimeout(() => {
      finish(() => reject(new Error("Codex CLI 查询超时")));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      try {
        if (!child.killed) child.kill();
      } catch {
        // ignore kill errors
      }
    }

    function finish(fn) {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    }

    function send(payload) {
      try {
        child.stdin.write(JSON.stringify(payload) + "\n");
      } catch (err) {
        finish(() => reject(new Error(`无法写入 Codex CLI：${err.message}`)));
      }
    }

    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let msg;
        try {
          msg = JSON.parse(trimmed);
        } catch {
          continue;
        }
        if (msg.id === 1) {
          if (msg.error) {
            finish(() => reject(new Error(msg.error.message || "Codex 初始化失败")));
            return;
          }
          send({ jsonrpc: "2.0", method: "initialized" });
          send({ jsonrpc: "2.0", id: 2, method: "account/rateLimits/read", params: {} });
        } else if (msg.id === 2) {
          if (msg.error) {
            finish(() => reject(new Error(msg.error.message || "Codex 额度接口返回错误")));
            return;
          }
          try {
            const parsed = parseCodexRateLimits(msg.result);
            finish(() => resolve(parsed));
          } catch (err) {
            finish(() => reject(err));
          }
          return;
        }
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 1000) stderr = stderr.slice(-1000);
    });

    child.once("error", (err) => {
      finish(() => reject(new Error(`无法启动 Codex CLI：${err.message}`)));
    });

    child.once("close", (code) => {
      if (!settled) {
        const hint = stderr.trim() ? `（${stderr.trim().slice(0, 120)}）` : "";
        finish(() => reject(new Error(`Codex CLI 提前退出（code ${code ?? "unknown"}）${hint}`)));
      }
    });

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "ezviz-monitor", version: "1.0.0" } },
    });
  });
}

function normalizeAntigravityGroupName(rawName) {
  const name = String(rawName || "").trim();
  if (!name) return "Antigravity";
  if (/claude|gpt/i.test(name)) return "Claude / GPT";
  if (/gemini/i.test(name)) return "Gemini";
  return name;
}

function normalizeAntigravityWindowLabel(rawWindow) {
  if (rawWindow === null || rawWindow === undefined || rawWindow === "") return "额度";
  if (typeof rawWindow === "number") return formatWindowLabel(rawWindow);
  const text = String(rawWindow).trim();
  if (!text) return "额度";
  if (/5\s*h|5\s*hour|five[_\s-]*hour|5\s*小时/i.test(text)) return "5 小时";
  if (/week|weekly|7\s*d|每周/i.test(text)) return "每周";
  return text;
}

function extractPercentFromItem(item) {
  const remCandidates = [item.remainingPercent, item.remaining_percent, item.percentRemaining, item.percent];
  for (const val of remCandidates) {
    if (val !== null && val !== undefined && val !== "" && Number.isFinite(Number(val))) {
      return clampPercent(val);
    }
  }
  const fracCandidates = [item.remainingFraction, item.remaining_fraction];
  for (const val of fracCandidates) {
    if (val !== null && val !== undefined && val !== "" && Number.isFinite(Number(val))) {
      return clampPercent(Number(val) * 100);
    }
  }
  const usedCandidates = [item.usedPercent, item.used_percent];
  for (const val of usedCandidates) {
    if (val !== null && val !== undefined && val !== "" && Number.isFinite(Number(val))) {
      return clampPercent(100 - Number(val));
    }
  }
  return null;
}

function collectAntigravityMetrics(node, inheritedGroup = "", out = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectAntigravityMetrics(item, inheritedGroup, out);
    return out;
  }
  if (typeof node !== "object") return out;

  const listKeys = ["quotas", "limits", "models", "groups", "buckets", "rows", "items", "data", "windows"];
  const hasChildList = listKeys.some((key) => Array.isArray(node[key]));
  const hasNestedObject =
    (node.command && typeof node.command === "object") ||
    (node.data && typeof node.data === "object" && !Array.isArray(node.data));

  const currentGroup = node.group || node.modelGroup || node.model || node.category || "";
  const containerGroup = hasChildList ? node.name || node.label || currentGroup : currentGroup;
  const effectiveGroup = containerGroup || inheritedGroup;

  const hasDirectMetric =
    !hasChildList &&
    ("remainingPercent" in node ||
      "remaining_percent" in node ||
      "percentRemaining" in node ||
      "percent" in node ||
      "remainingFraction" in node ||
      "remaining_fraction" in node ||
      "usedPercent" in node ||
      "used_percent" in node ||
      "remainingCount" in node ||
      "remaining_count" in node ||
      (typeof node.value === "string" && node.value.trim() !== "") ||
      (typeof node.remaining === "string" && node.remaining.trim() !== ""));

  if (hasDirectMetric) {
    const rawGroup = currentGroup || inheritedGroup || node.name || node.label;
    const rawWindow =
      node.window ??
      node.period ??
      node.bucket ??
      node.limitType ??
      node.duration ??
      node.windowDurationMins ??
      node.name ??
      "";
    const groupName = normalizeAntigravityGroupName(rawGroup);
    const windowLabel = normalizeAntigravityWindowLabel(rawWindow);
    const percent = extractPercentFromItem(node);
    const rawCount = node.remainingCount ?? node.remaining_count;
    const explicit =
      typeof node.value === "string" && node.value.trim()
        ? node.value.trim()
        : typeof node.remaining === "string" && node.remaining.trim()
          ? node.remaining.trim()
          : typeof node.display === "string" && node.display.trim()
            ? node.display.trim()
            : rawCount !== null && rawCount !== undefined && rawCount !== "" && Number.isFinite(Number(rawCount))
              ? `${rawCount} 次`
              : null;
    const value = explicit || (percent != null ? `${percent}%` : "—");
    const reset = toIsoTimestamp(node.reset ?? node.resetAt ?? node.resetsAt ?? node.reset_time ?? node.resetTime);
    out.push({
      name: `${groupName} · ${windowLabel}`,
      percent,
      value,
      reset,
    });
    return out;
  }

  if (node.command && typeof node.command === "object") {
    collectAntigravityMetrics(node.command, effectiveGroup, out);
  }
  if (node.data && typeof node.data === "object" && !Array.isArray(node.data)) {
    collectAntigravityMetrics(node.data, effectiveGroup, out);
  }
  if (hasChildList || !hasNestedObject) {
    for (const key of listKeys) {
      if (Array.isArray(node[key])) {
        collectAntigravityMetrics(node[key], effectiveGroup, out);
      }
    }
  }
  return out;
}

function parseAntigravityUsageOutput(rawOutput, updatedIso = new Date().toISOString()) {
  const text = String(rawOutput || "").trim();
  if (!text) throw new Error("Antigravity CLI 未返回额度输出");

  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      if (lines[i].startsWith("{") || lines[i].startsWith("[")) {
        try {
          parsed = JSON.parse(lines[i]);
          break;
        } catch {
          // try earlier line
        }
      }
    }
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.error) {
    throw new Error(String(parsed.error.message || parsed.error));
  }

  let metrics = [];
  if (parsed !== null) {
    metrics = collectAntigravityMetrics(parsed);
  } else {
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/(gemini|claude|gpt)[^\n%]*?\b(\d+(?:\.\d+)?)\s*%/i);
      if (!m) continue;
      const groupName = normalizeAntigravityGroupName(m[1]);
      const windowLabel = normalizeAntigravityWindowLabel(line);
      const percent = clampPercent(m[2]);
      metrics.push({
        name: `${groupName} · ${windowLabel}`,
        percent,
        value: `${percent}%`,
        reset: null,
      });
    }
  }

  if (!metrics.length) {
    throw new Error("未能从 Antigravity CLI 输出解析到额度信息");
  }

  return {
    name: "Antigravity",
    error: null,
    updated: updatedIso,
    metrics,
  };
}

async function queryAntigravityQuota({ binary, execFileImpl = runFile, timeoutMs = 35_000 } = {}) {
  const bin = binary || findAgyBinary();
  if (!bin) {
    throw Object.assign(new Error(AGY_INSTALL_HINT), { code: "CLI_NOT_INSTALLED" });
  }
  const { stdout } = await execFileImpl(bin, ["usage", "--json"], {
    windowsHide: true,
    timeout: timeoutMs,
    shell: /\.cmd$|\.bat$/i.test(bin),
  });
  return parseAntigravityUsageOutput(stdout);
}

function detectQuotaCapabilities(root, { env = process.env, executablePath } = {}) {
  const codexCli = Boolean(findCodexBinary({ env }));
  const agyCli = Boolean(findAgyBinary({ env }));
  const desktopExe = Boolean(executablePath || root) && fs.existsSync(executablePath || path.join(root, "QuotaMonitor.exe"));
  return { codexCli, agyCli, desktopExe };
}

module.exports = {
  AGY_INSTALL_HINT,
  findExecutable,
  findCodexBinary,
  findAgyBinary,
  formatWindowLabel,
  toIsoTimestamp,
  parseCodexRateLimits,
  queryCodexQuota,
  normalizeAntigravityGroupName,
  normalizeAntigravityWindowLabel,
  parseAntigravityUsageOutput,
  queryAntigravityQuota,
  detectQuotaCapabilities,
};
