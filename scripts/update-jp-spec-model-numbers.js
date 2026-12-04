const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");

const API_ROOT = process.env.EZVIZ_OFFICE_API || "http://localhost:3217";
const workbookPath = process.argv[2];
const reportPath = process.argv[3]
  || path.join(process.cwd(), "outputs", `jp-spec-model-number-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);

function text(value) {
  return String(value ?? "").replace(/\u00a0/g, " ").trim();
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function rowsFromWorkbook(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: false });
  const sheetName = workbook.SheetNames.find((name) => name.includes("官网上新看这版")) || workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
  const mappings = [];
  for (let index = 2; index < rows.length; index += 1) {
    const productCell = text(rows[index][2]);
    const modelCell = text(rows[index][3]);
    if (!productCell || !modelCell) continue;
    const lines = modelCell.split(/\r?\n/).map(text).filter(Boolean);
    for (const line of lines) {
      const separator = line.search(/[：:]/);
      if (separator > 0 && !/^CS[-_]/i.test(line)) {
        mappings.push({
          row: index + 1,
          productName: text(line.slice(0, separator)),
          modelNumber: text(line.slice(separator + 1))
        });
      } else {
        mappings.push({ row: index + 1, productName: productCell, modelNumber: line });
      }
    }
  }
  return { sheetName, mappings };
}

function mappingsFromInput(filePath) {
  if (path.extname(filePath).toLowerCase() === ".json") {
    const mappings = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(mappings)) throw new Error("JSON 映射必须是数组。");
    return { sheetName: "manual-overrides", mappings };
  }
  return rowsFromWorkbook(filePath);
}

function rowParts(rowHtml) {
  const cells = [...rowHtml.matchAll(/<(th|td)\b[^>]*>[\s\S]*?<\/\1>/gi)];
  return cells.map((match) => ({ html: match[0], index: match.index, text: decodeHtml(match[0]) }));
}

function findRows(html) {
  return [...String(html || "").matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)]
    .map((match) => ({ html: match[0], index: match.index, cells: rowParts(match[0]) }));
}

function modelRowIndex(rows) {
  const japanese = rows.findIndex((row) => row.cells[0]?.text === "モデル");
  if (japanese >= 0) return japanese;
  const english = rows.findIndex((row) => /^model$/i.test(row.cells[0]?.text || ""));
  if (english >= 0) return english;
  return rows.findIndex((row) => /^CS[-_]/i.test(row.cells[1]?.text || ""));
}

function replaceCellText(cellHtml, value) {
  return cellHtml.replace(/^(<(?:th|td)\b[^>]*>)[\s\S]*?(<\/(?:th|td)>)$/i, `$1${escapeHtml(value)}$2`);
}

function desiredSpecification(html, modelNumber) {
  const rows = findRows(html);
  const modelIndex = modelRowIndex(rows);
  if (modelIndex < 0) throw new Error("Specification 中没有找到“モデル”或可确认的产品型号行。");
  const modelRow = rows[modelIndex];
  if (modelRow.cells.length < 2) throw new Error("“モデル”行不是两列表格结构。");
  const next = rows[modelIndex + 1];
  if (next?.cells[0]?.text === "型番") {
    if (next.cells.length < 2) throw new Error("现有“型番”行不是两列表格结构。");
    if (next.cells[1].text === modelNumber) return { html, action: "no-change" };
    const nextRow = next.html.replace(next.cells[1].html, replaceCellText(next.cells[1].html, modelNumber));
    return {
      html: html.slice(0, next.index) + nextRow + html.slice(next.index + next.html.length),
      action: "update"
    };
  }
  let newRow = modelRow.html;
  newRow = newRow.replace(modelRow.cells[0].html, replaceCellText(modelRow.cells[0].html, "型番"));
  newRow = newRow.replace(modelRow.cells[1].html, replaceCellText(modelRow.cells[1].html, modelNumber));
  const insertAt = modelRow.index + modelRow.html.length;
  return { html: html.slice(0, insertAt) + newRow + html.slice(insertAt), action: "insert" };
}

function verifySpecification(html, modelNumber) {
  const rows = findRows(html);
  const modelIndex = modelRowIndex(rows);
  return modelIndex >= 0
    && rows[modelIndex + 1]?.cells[0]?.text === "型番"
    && rows[modelIndex + 1]?.cells[1]?.text === modelNumber;
}

async function post(route, fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  const response = await fetch(`${API_ROOT}${route}`, { method: "POST", body: form });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

async function readCurrent(productName) {
  return post("/api/product-revision/preview", {
    siteCode: "jp",
    productName,
    revisionType: "specification",
    specificationFieldName: "仕様",
    includeHtml: "true"
  });
}

async function main() {
  if (!workbookPath || !fs.existsSync(workbookPath)) {
    throw new Error("请提供存在的日本官网产品更新 Excel 路径。");
  }
  const parsed = mappingsFromInput(workbookPath);
  const report = {
    workbookPath,
    sheetName: parsed.sheetName,
    startedAt: new Date().toISOString(),
    mappingCount: parsed.mappings.length,
    results: []
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });

  for (let index = 0; index < parsed.mappings.length; index += 1) {
    const mapping = parsed.mappings[index];
    const result = { ...mapping, status: "pending" };
    try {
      const current = await readCurrent(mapping.productName);
      const currentHtml = current.result.currentSpecificationHtml;
      const desired = desiredSpecification(currentHtml, mapping.modelNumber);
      result.goodsId = current.result.goodsId;
      result.action = desired.action;
      if (desired.action === "no-change") {
        result.status = "no-change";
      } else {
        const operation = [{ type: "replace", targetText: currentHtml, replacementText: desired.html }];
        const preview = await post("/api/product-revision/preview", {
          siteCode: "jp",
          productName: mapping.productName,
          revisionType: "specification",
          specificationOperations: operation
        });
        if (!preview.result.specificationChanged
          || preview.result.specificationOperations?.[0]?.matchCount !== 1) {
          throw new Error("写入预览未得到唯一且有效的 Specification 变更。");
        }
        await post("/api/product-revision/submit", {
          siteCode: "jp",
          productName: mapping.productName,
          revisionType: "specification",
          specificationOperations: operation,
          fingerprint: preview.result.fingerprint
        });
        const readback = await readCurrent(mapping.productName);
        if (!verifySpecification(readback.result.currentSpecificationHtml, mapping.modelNumber)) {
          throw new Error("提交后回读未发现紧邻“モデル”的正确“型番”行。");
        }
        result.status = "updated";
      }
    } catch (error) {
      result.status = "failed";
      result.error = error?.message || String(error);
    }
    report.results.push(result);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    process.stdout.write(`[${index + 1}/${parsed.mappings.length}] ${mapping.productName}: ${result.status}${result.error ? ` - ${result.error}` : ""}\n`);
  }
  report.finishedAt = new Date().toISOString();
  report.summary = report.results.reduce((summary, item) => {
    summary[item.status] = (summary[item.status] || 0) + 1;
    return summary;
  }, {});
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  process.stdout.write(`${JSON.stringify({ reportPath, summary: report.summary })}\n`);
  if (report.summary.failed) process.exitCode = 2;
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error?.stack || error}\n`);
    process.exitCode = 1;
  });
}

module.exports = { rowsFromWorkbook, mappingsFromInput, desiredSpecification, verifySpecification };
