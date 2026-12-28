(function(root, factory) {
  const rules = factory();
  if (typeof module === "object" && module.exports) module.exports = rules;
  if (root) root.productPublishingInputRules = rules;
})(typeof window !== "undefined" ? window : globalThis, function() {
  const ENGLISH_SOURCE_HEADER = "English (Source)";

  function isEnglishPublishingHeader(header) {
    return /(^|[_\s(])(?:english|en-us)([\s)_-]|$)|英文/i
      .test(String(header || "").trim());
  }

  function publishingDatasheetHeaders(headers, includeSourceAsEnglish = false) {
    const values = Array.from(headers || [], (header) => String(header || "").trim())
      .filter(Boolean);
    return includeSourceAsEnglish && !values.some(isEnglishPublishingHeader)
      ? [ENGLISH_SOURCE_HEADER, ...values]
      : values;
  }

  function hasCombinedPublishingSheets(sheetNames) {
    const names = (sheetNames || []).map((name) => String(name || "").trim().toLowerCase());
    return names.some((name) => /^data\s*sheet$/.test(name))
      && names.some((name) => /^(spec|specification)s?$/.test(name));
  }

  function publishingSheetName(sheetNames, kind) {
    const pattern = kind === "datasheet" ? /^data\s*sheet$/i : /^(spec|specification)s?$/i;
    return (sheetNames || []).find((name) => pattern.test(String(name || "").trim()))
      || (sheetNames || [])[0];
  }

  function readyPublishingHeaders(headers, statuses) {
    const values = Array.from(headers || []);
    const state = Array.from(statuses || [], (value) => String(value || "").trim());
    return state.some((value) => /^ok$/i.test(value))
      ? values.filter((_header, index) => /^ok$/i.test(state[index] || ""))
      : values;
  }

  function preferredPublishingLanguageHeader(siteCode, headers) {
    const languageId = { es: "15", la: "42", arg: "42" }[siteCode];
    if (!languageId) return "";
    const matches = (headers || []).filter((header) =>
      String(header).trim().startsWith(`${languageId}_`));
    return matches.length === 1 ? matches[0] : "";
  }

  function productNameFromCombinedWorkbook(fileName) {
    return String(fileName || "").replace(/\.[^.]+$/, "")
      .replace(/(?:网站翻译表|website\s*translation(?:\s*table)?|translation\s*table)(?:\s*\(\d+\))?/ig, " ")
      .replace(/[\s_-]+website(?:\s*\(\d+\))?\s*$/i, "")
      .replace(/[\s_-]+$/g, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  }

  function productNameFromDatasheetKey(key) {
    const value = String(key || "").trim();
    const match = /^([\p{L}\p{N}]+(?:_[\p{L}\p{N}+⁺]+)*)_\d+$/u.exec(value);
    return match ? match[1].replace(/_/g, " ") : "";
  }

  function resolveCombinedPublishingProductName(fileName, firstKey) {
    const fromFile = productNameFromCombinedWorkbook(fileName);
    const fromKey = productNameFromDatasheetKey(firstKey);
    if (!fromKey) return fromFile;
    if (!fromFile) return fromKey;
    const fileTokens = publishingProductMatchKey(fromFile).split(" ").filter(Boolean);
    const keyTokens = publishingProductMatchKey(fromKey).split(" ").filter(Boolean);
    if (fileTokens.join(" ") === keyTokens.join(" ")) {
      const orderedFile = fromFile.normalize("NFKC").replace(/[_\s-]+/g, " ").toLowerCase();
      const orderedKey = fromKey.normalize("NFKC").replace(/[_\s-]+/g, " ").toLowerCase();
      return orderedFile === orderedKey ? fromFile : fromKey;
    }
    // A copied filename may carry a trailing Website/version suffix. Only trim it
    // when the complete key-derived model is still present at the start.
    const normalizedFile = fromFile.normalize("NFKC").replace(/[_\s-]+/g, " ").toLowerCase();
    const normalizedKey = fromKey.normalize("NFKC").replace(/[_\s-]+/g, " ").toLowerCase();
    if (normalizedFile.startsWith(`${normalizedKey} `)) {
      const remainder = normalizedFile.slice(normalizedKey.length).trim();
      if (/^(?:website|translation|copy|draft|final|v\d+|\(\d+\))(?:\s+(?:website|translation|copy|draft|final|v\d+|\(\d+\)))*$/i.test(remainder)) {
        return fromKey;
      }
    }
    // Older/newer variants can legitimately reuse a field prefix. Do not let a
    // shared i18n key silently redirect publishing to a different product.
    return fromFile;
  }

  function isOfficeTemporaryWorkbook(fileName) {
    const name = String(fileName || "").split(/[\\/]/).pop() || "";
    return name.startsWith("~$");
  }

  function publishingWorkbookInfo(fileName) {
    const name = String(fileName || "").split(/[\\/]/).pop() || "";
    if (isOfficeTemporaryWorkbook(name) || !/\.xlsx?$/i.test(name)) {
      return { kind: "", productName: "" };
    }
    const base = name.replace(/\.[^.]+$/, "");
    const marker = /datasheet/i.exec(base) || /spec(?:ification)?s?/i.exec(base);
    if (!marker) return { kind: "", productName: "" };
    return {
      kind: /^datasheet$/i.test(marker[0]) ? "datasheet" : "specification",
      productName: base.slice(0, marker.index).replace(/[\s_-]+$/g, "")
        .replace(/_/g, " ").replace(/\s+/g, " ").trim()
    };
  }

  function publishingProductMatchKey(productName) {
    return (String(productName || "")
      .normalize("NFKC")
      .replace(/[\u207a＋]/g, "+")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+|\+/gu) || [])
      .sort()
      .join(" ");
  }

  return {
    ENGLISH_SOURCE_HEADER,
    isEnglishPublishingHeader,
    publishingDatasheetHeaders,
    hasCombinedPublishingSheets,
    publishingSheetName,
    readyPublishingHeaders,
    preferredPublishingLanguageHeader,
    productNameFromCombinedWorkbook,
    productNameFromDatasheetKey,
    resolveCombinedPublishingProductName,
    isOfficeTemporaryWorkbook,
    publishingWorkbookInfo,
    publishingProductMatchKey
  };
});
