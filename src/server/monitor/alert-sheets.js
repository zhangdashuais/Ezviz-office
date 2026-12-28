const { randomUUID } = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const { utils } = require("xlsx");
const { planId } = require("../../../monitor/data.js");
const {
  detectLaunchingPlanColumns,
  isPageStatusLive,
  isTranslationReturnedChecked,
  normalizeCellText: norm,
  buildSpreadsheetUrl,
} = require("../features/launching-plan-monitor");
const TTL = 5 * 60 * 1000;
const stale = "原表与告警不一致，请重新监测后再试";
const quote = (title) => "'" + title.replaceAll("'", "''") + "'";

// Only monitor snapshots can supply spreadsheet IDs, rows and target values.
function resolveRows({ plan }, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw Error("请选择 1 至 500 条告警");
  const wanted = new Set(ids);
  const rows = new Map();
  const { spreadsheetId, lastResult } = plan.getState();
  if (spreadsheetId && lastResult?.spreadsheetId === spreadsheetId) {
    for (const item of lastResult.issues || []) {
      const id = planId(item);
      if (!wanted.delete(id)) continue;
      const { sheetId, sheetTitle, rowNumber } = item;
      if (!Number.isInteger(sheetId) || !Number.isInteger(rowNumber) || rowNumber < 2) throw Error(stale);
      const key = [spreadsheetId, sheetId, rowNumber].join(":");
      if (!rows.has(key)) {
        rows.set(key, { spreadsheetId, sheetId, sheetTitle, rowNumber, item, ids: [], labels: [] });
      }
      const row = rows.get(key);
      row.ids.push(id);
      row.labels.push("页面未上线");
    }
  }
  if (wanted.size) throw Error("告警已变化或不支持写入，请刷新监测中心");
  return [...rows.values()];
}

// FORMULA reads expose formulas and return dates as serial numbers.
function dateKey(value) {
  if (typeof value === "number") {
    return new Date((Math.floor(value) - 25569) * 86400000).toISOString().slice(0, 10);
  }
  const text = norm(value);
  const date = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  return date ? [date[1], date[2].padStart(2, "0"), date[3].padStart(2, "0")].join("-") : text;
}

function inspectRow(target, sheets) {
  const { sheetId, sheetTitle, rowNumber, item } = target;
  const sheet = sheets.find((s) => s.sheetId === sheetId && norm(s.title) === sheetTitle && !s.hidden);
  if (!sheet) throw Error("找不到原工作表，请重新监测");
  const { values, title } = sheet;
  const row = values[rowNumber - 1];
  const schema = detectLaunchingPlanColumns(values, title);
  if (!row || !schema || schema.headerRowIndex >= rowNumber - 1) throw Error(stale);
  const { productCol, launchTimeCol, translationCol, pageStatusCol } = schema;
  if (!item.product || norm(row[productCol]) !== item.product
    || dateKey(row[launchTimeCol]) !== dateKey(item.launchTime)
    || !isTranslationReturnedChecked(row[translationCol])) throw Error(stale);

  const cells = [];
  const before = row[pageStatusCol] ?? "";
  if (!isPageStatusLive(before)) {
    if (norm(before).startsWith("=")) throw Error("Page Status 包含公式，请在原表核对");
    if (norm(before) !== norm(item.pageStatus)) throw Error(stale);
    cells.push({ cell: utils.encode_col(pageStatusCol) + rowNumber, field: "Page Status", before, after: "Live" });
  }
  return { title, header: values[schema.headerRowIndex], row, cells };
}

async function readAuthenticated(google, id, targets) {
  const { sheets } = await google.readSpreadsheetSheetList(id);
  const selected = sheets.filter((s) => targets.some((t) => t.sheetId === s.sheetId));
  if (!selected.length) throw Error(stale);
  const ranges = selected.map((s) => {
    const last = Math.max(5, ...targets.filter((t) => t.sheetId === s.sheetId).map((t) => t.rowNumber));
    return (
      quote(s.title) + "!A1:" + utils.encode_col(Math.min(s.columnCount, 26) - 1) + Math.min(last, s.rowCount)
    );
  });
  const { valueRanges } = await google.readSpreadsheetValues(id, ranges, { valueRenderOption: "FORMULA" });
  return selected.map((s, i) => ({ ...s, values: valueRanges[i]?.values || [] }));
}

function describe(target) {
  const { spreadsheetId, sheetId, sheetTitle, rowNumber, item, labels, ids } = target;
  return {
    sheetTitle,
    rowNumber,
    labels,
    ids,
    name: item.product,
    url: buildSpreadsheetUrl(spreadsheetId, sheetId, "A" + rowNumber),
  };
}

function createAlertSheets(deps) {
  const { google, shared } = deps;
  const pending = new Map();
  let writing = false;
  async function preview(ids) {
    const targets = resolveRows(deps, ids);
    const { connected, sheetsConnected } = google.status();
    const authorized = Boolean(connected && sheetsConnected);
    const groups = Object.groupBy(targets, (t) => t.spreadsheetId);
    const results = await Promise.all(
      Object.entries(groups).map(async ([id, group]) => {
        let sheets;
        try {
          sheets = authorized
            ? await readAuthenticated(google, id, group)
            : (await shared.readSpreadsheetSheets(id)).sheets;
        } catch {
          return group.map((t) => ({
            ...describe(t),
            error: authorized ? "无法读取原表，请检查 Google 授权和表格权限" : "共享表格读取失败，请稍后重试",
          }));
        }
        return group.map((target) => {
          const info = describe(target);
          try {
            target.snapshot = inspectRow(target, sheets);
            return { ...info, cells: target.snapshot.cells };
          } catch (e) {
            return { ...info, error: e.message };
          }
        });
      }),
    );
    const ready = targets.filter((t) => t.snapshot);
    let token = null;
    if (authorized && ready.length) {
      for (const [key, p] of pending) if (p.expires <= Date.now()) pending.delete(key);
      if (pending.size >= 50) pending.delete(pending.keys().next().value);
      token = randomUUID();
      pending.set(token, { targets: ready, expires: Date.now() + TTL });
    }
    return { authorized, token, rows: results.flat() };
  }

  async function applyGroup(id, targets) {
    const failed = [];
    const synced = [];
    const fail = (t, error) => failed.push({ ...describe(t), error });
    let current;
    try {
      current = await readAuthenticated(google, id, targets);
    } catch {
      return { synced, failed: targets.map((t) => ({ ...describe(t), error: "无法核对原表，未写入" })) };
    }
    const valid = targets.filter((t) => {
      try {
        if (isDeepStrictEqual(inspectRow(t, current), t.snapshot)) return true;
      } catch {}
      fail(t, "预览后原表已变化，已跳过，请重新预览");
      return false;
    });
    const changes = valid.flatMap(({ snapshot }) =>
      snapshot.cells.map((c) => ({
        range: quote(snapshot.title) + "!" + c.cell,
        values: [[c.after]],
      })),
    );
    if (changes.length) {
      try {
        await google.batchUpdateSpreadsheetValues(id, changes, { valueInputOption: "RAW" });
      } catch {
        // A timeout may occur after Google has applied part or all of a batch.
      }
      try {
        current = await readAuthenticated(google, id, valid);
      } catch {
        for (const t of valid) fail(t, "写入后无法回读，请核对原表再重试");
        return { synced, failed };
      }
    }
    for (const t of valid) {
      try {
        const verified = inspectRow(t, current);
        if (
          !verified.cells.length &&
          t.snapshot.cells.every((c) => verified.row[utils.decode_cell(c.cell).c] === c.after)
        ) {
          synced.push(...t.ids);
          continue;
        }
      } catch {}
      fail(t, "未验证到目标值，请检查原表、编辑权限和受保护的单元格");
    }
    return { synced, failed };
  }

  async function confirm(token) {
    const entry = pending.get(token);
    pending.delete(token);
    if (!entry || entry.expires <= Date.now()) throw Error("预览已失效，请重新预览");
    if (writing) throw Error("另一批正在写入，请稍后重新预览");
    const { connected, sheetsConnected } = google.status();
    if (!connected || !sheetsConnected) throw Error("Google 写入授权已失效");
    const { targets } = entry;
    const latest = resolveRows(
      deps,
      targets.flatMap((t) => t.ids),
    );
    if (
      !isDeepStrictEqual(
        latest,
        targets.map(({ snapshot, ...rest }) => rest),
      )
    )
      throw Error(stale);
    writing = true;
    try {
      const groups = Object.entries(Object.groupBy(targets, (t) => t.spreadsheetId));
      const result = await Promise.all(groups.map(([id, rows]) => applyGroup(id, rows)));
      return { synced: result.flatMap((r) => r.synced), failed: result.flatMap((r) => r.failed) };
    } finally {
      writing = false;
    }
  }
  return { preview, confirm };
}

function registerAlertSheets(app, deps) {
  const sync = createAlertSheets(deps);
  for (const [name, key] of [
    ["preview", "ids"],
    ["confirm", "token"],
  ]) {
    app.post("/api/monitor/alert-sheets/" + name, async (req, res) => {
      try {
        res.json({ ok: true, ...(await sync[name](req.body?.[key])) });
      } catch (e) {
        res.status(400).json({ ok: false, error: e.message });
      }
    });
  }
}

module.exports = { createAlertSheets, registerAlertSheets };
