(function initCssScope(globalObject, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (globalObject) {
    globalObject.EzvizCssScope = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createCssScope() {
  const DEFAULT_SCOPE = ".page.page-webflow";
  const LOGICAL_PROPERTY_MAP = new Map([
    ["padding-left", "padding-inline-start"],
    ["padding-right", "padding-inline-end"],
    ["margin-left", "margin-inline-start"],
    ["margin-right", "margin-inline-end"],
    ["left", "inset-inline-start"],
    ["right", "inset-inline-end"]
  ]);
  const LOGICAL_TEXT_ALIGN_MAP = new Map([
    ["left", "start"],
    ["right", "end"]
  ]);
  const GROUPING_AT_RULES = new Set([
    "container",
    "document",
    "layer",
    "media",
    "scope",
    "starting-style",
    "supports"
  ]);

  function readComment(css, start) {
    const end = css.indexOf("*/", start + 2);
    return end === -1 ? css.length : end + 2;
  }

  function findPreludeEnd(css, start) {
    let quote = "";
    let escaped = false;
    let parentheses = 0;
    let brackets = 0;

    for (let index = start; index < css.length; index += 1) {
      const char = css[index];
      const next = css[index + 1];

      if (!quote && char === "/" && next === "*") {
        index = readComment(css, index) - 1;
        continue;
      }

      if (quote) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === quote) quote = "";
        continue;
      }

      if (char === "\"" || char === "'") quote = char;
      else if (char === "(") parentheses += 1;
      else if (char === ")") parentheses = Math.max(0, parentheses - 1);
      else if (char === "[") brackets += 1;
      else if (char === "]") brackets = Math.max(0, brackets - 1);
      else if (!parentheses && !brackets && (char === "{" || char === ";")) {
        return { index, delimiter: char };
      }
    }

    return { index: css.length, delimiter: "" };
  }

  function findBlockEnd(css, openIndex) {
    let depth = 1;
    let quote = "";
    let escaped = false;

    for (let index = openIndex + 1; index < css.length; index += 1) {
      const char = css[index];
      const next = css[index + 1];

      if (!quote && char === "/" && next === "*") {
        index = readComment(css, index) - 1;
        continue;
      }

      if (quote) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === quote) quote = "";
        continue;
      }

      if (char === "\"" || char === "'") quote = char;
      else if (char === "{") depth += 1;
      else if (char === "}") {
        depth -= 1;
        if (depth === 0) return index;
      }
    }

    throw new Error("Invalid CSS: missing closing brace.");
  }

  function splitSelectorList(selectorText) {
    const selectors = [];
    let start = 0;
    let quote = "";
    let escaped = false;
    let parentheses = 0;
    let brackets = 0;

    for (let index = 0; index < selectorText.length; index += 1) {
      const char = selectorText[index];

      if (quote) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === quote) quote = "";
        continue;
      }

      if (char === "\"" || char === "'") quote = char;
      else if (char === "(") parentheses += 1;
      else if (char === ")") parentheses = Math.max(0, parentheses - 1);
      else if (char === "[") brackets += 1;
      else if (char === "]") brackets = Math.max(0, brackets - 1);
      else if (char === "," && !parentheses && !brackets) {
        selectors.push(selectorText.slice(start, index));
        start = index + 1;
      }
    }

    selectors.push(selectorText.slice(start));
    return selectors;
  }

  function scopeSelector(selector, scope) {
    const value = selector.trim();
    if (!value) return value;
    if (value === scope || value.startsWith(scope + " ") || value.startsWith(scope + ">")) {
      return value;
    }

    if (value === ":root" || value === "html" || value === "body") return scope;
    if (value.startsWith(":root ")) return scope + value.slice(5);
    if (value.startsWith("html ")) return scope + value.slice(4);
    if (value.startsWith("body ")) return scope + value.slice(4);

    return `${scope} ${value}`;
  }

  function scopeSelectorList(selectorText, scope) {
    return splitSelectorList(selectorText)
      .map((selector) => scopeSelector(selector, scope))
      .join(", ");
  }

  function processRules(css, scope) {
    let output = "";
    let cursor = 0;

    while (cursor < css.length) {
      if (/\s/.test(css[cursor])) {
        output += css[cursor];
        cursor += 1;
        continue;
      }

      if (css[cursor] === "/" && css[cursor + 1] === "*") {
        const commentEnd = readComment(css, cursor);
        output += css.slice(cursor, commentEnd);
        cursor = commentEnd;
        continue;
      }

      const preludeEnd = findPreludeEnd(css, cursor);
      const prelude = css.slice(cursor, preludeEnd.index).trim();

      if (!preludeEnd.delimiter) {
        output += css.slice(cursor);
        break;
      }

      if (preludeEnd.delimiter === ";") {
        output += css.slice(cursor, preludeEnd.index + 1);
        cursor = preludeEnd.index + 1;
        continue;
      }

      const closeIndex = findBlockEnd(css, preludeEnd.index);
      const body = css.slice(preludeEnd.index + 1, closeIndex);

      if (prelude.startsWith("@")) {
        const name = prelude.slice(1).match(/^[\w-]+/)?.[0]?.toLowerCase() || "";
        const isKeyframes = name === "keyframes" || name.endsWith("keyframes");
        const nextBody = GROUPING_AT_RULES.has(name) && !isKeyframes
          ? processRules(body, scope)
          : body;
        output += `${prelude}{${nextBody}}`;
      } else {
        output += `${scopeSelectorList(prelude, scope)}{${body}}`;
      }

      cursor = closeIndex + 1;
    }

    return output;
  }

  function replaceFirstOutsideComments(text, pattern, replacement) {
    let output = "";
    let cursor = 0;
    let replaced = false;

    while (cursor < text.length) {
      if (text[cursor] === "/" && text[cursor + 1] === "*") {
        const end = readComment(text, cursor);
        output += text.slice(cursor, end);
        cursor = end;
        continue;
      }

      const nextComment = text.indexOf("/*", cursor);
      const chunkEnd = nextComment === -1 ? text.length : nextComment;
      const chunk = text.slice(cursor, chunkEnd);
      if (!replaced && pattern.test(chunk)) {
        output += chunk.replace(pattern, replacement);
        replaced = true;
      } else {
        output += chunk;
      }
      cursor = chunkEnd;
    }

    return { text: output, replaced };
  }

  function replaceLogicalCssDeclarations(declarationsText) {
    const text = String(declarationsText || "");
    let output = "";
    let cursor = 0;
    let replacedCount = 0;

    while (cursor < text.length) {
      if (/\s/.test(text[cursor])) {
        output += text[cursor];
        cursor += 1;
        continue;
      }

      if (text[cursor] === "/" && text[cursor + 1] === "*") {
        const commentEnd = readComment(text, cursor);
        output += text.slice(cursor, commentEnd);
        cursor = commentEnd;
        continue;
      }

      if (text[cursor] === ";") {
        output += ";";
        cursor += 1;
        continue;
      }

      const stmtStart = cursor;
      let quote = "";
      let escaped = false;
      let parentheses = 0;
      let brackets = 0;
      let colonIndex = -1;
      let delimiter = "";
      let index = cursor;

      for (; index < text.length; index += 1) {
        const char = text[index];
        const next = text[index + 1];

        if (!quote && char === "/" && next === "*") {
          index = readComment(text, index) - 1;
          continue;
        }

        if (quote) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === quote) quote = "";
          continue;
        }

        if (char === "\"" || char === "'") quote = char;
        else if (char === "(") parentheses += 1;
        else if (char === ")") parentheses = Math.max(0, parentheses - 1);
        else if (char === "[") brackets += 1;
        else if (char === "]") brackets = Math.max(0, brackets - 1);
        else if (!parentheses && !brackets) {
          if (char === ":" && colonIndex === -1) {
            colonIndex = index;
          } else if (char === ";" || char === "{") {
            delimiter = char;
            break;
          }
        }
      }

      if (delimiter === "{") {
        const closeIndex = findBlockEnd(text, index);
        const body = text.slice(index + 1, closeIndex);
        const nested = replaceLogicalCssDeclarations(body);
        replacedCount += nested.replacedCount;
        output += `${text.slice(stmtStart, index)}{${nested.css}}`;
        cursor = closeIndex + 1;
        continue;
      }

      const stmtEnd = delimiter === ";" ? index : text.length;
      if (colonIndex !== -1 && colonIndex < stmtEnd) {
        const rawName = text.slice(stmtStart, colonIndex);
        const rawValue = text.slice(colonIndex + 1, stmtEnd);
        const cleanName = rawName.replace(/\/\*[\s\S]*?\*\//g, "").trim().toLowerCase();

        if (LOGICAL_PROPERTY_MAP.has(cleanName)) {
          const nextName = replaceFirstOutsideComments(
            rawName,
            new RegExp(cleanName, "i"),
            LOGICAL_PROPERTY_MAP.get(cleanName)
          );
          if (nextName.replaced) replacedCount += 1;
          output += `${nextName.text}:${rawValue}`;
        } else if (cleanName === "text-align") {
          const strippedValue = rawValue.replace(/\/\*[\s\S]*?\*\//g, "").trim();
          const match = strippedValue.match(/^(left|right)(\s*!\s*important)?$/i);
          if (match) {
            const keyword = match[1].toLowerCase();
            const nextValue = replaceFirstOutsideComments(
              rawValue,
              new RegExp(`\\b${keyword}\\b`, "i"),
              LOGICAL_TEXT_ALIGN_MAP.get(keyword)
            );
            if (nextValue.replaced) replacedCount += 1;
            output += `${rawName}:${nextValue.text}`;
          } else {
            output += `${rawName}:${rawValue}`;
          }
        } else {
          output += `${rawName}:${rawValue}`;
        }
      } else {
        output += text.slice(stmtStart, stmtEnd);
      }

      if (delimiter === ";") {
        output += ";";
        cursor = index + 1;
      } else {
        cursor = stmtEnd;
      }
    }

    return { css: output, replacedCount };
  }

  function replaceLogicalCssProperties(cssText) {
    const css = String(cssText || "");
    let output = "";
    let cursor = 0;
    let replacedCount = 0;

    while (cursor < css.length) {
      if (/\s/.test(css[cursor])) {
        output += css[cursor];
        cursor += 1;
        continue;
      }

      if (css[cursor] === "/" && css[cursor + 1] === "*") {
        const commentEnd = readComment(css, cursor);
        output += css.slice(cursor, commentEnd);
        cursor = commentEnd;
        continue;
      }

      const preludeEnd = findPreludeEnd(css, cursor);
      const preludeRaw = css.slice(cursor, preludeEnd.index);
      const prelude = preludeRaw.trim();

      if (!preludeEnd.delimiter) {
        output += css.slice(cursor);
        break;
      }

      if (preludeEnd.delimiter === ";") {
        output += css.slice(cursor, preludeEnd.index + 1);
        cursor = preludeEnd.index + 1;
        continue;
      }

      const closeIndex = findBlockEnd(css, preludeEnd.index);
      const body = css.slice(preludeEnd.index + 1, closeIndex);

      if (prelude.startsWith("@")) {
        const name = prelude.slice(1).match(/^[\w-]+/)?.[0]?.toLowerCase() || "";
        const isKeyframes = name === "keyframes" || name.endsWith("keyframes");
        const next = (GROUPING_AT_RULES.has(name) || isKeyframes)
          ? replaceLogicalCssProperties(body)
          : replaceLogicalCssDeclarations(body);
        replacedCount += next.replacedCount;
        output += `${preludeRaw}{${next.css}}`;
      } else {
        const next = replaceLogicalCssDeclarations(body);
        replacedCount += next.replacedCount;
        output += `${preludeRaw}{${next.css}}`;
      }

      cursor = closeIndex + 1;
    }

    return { css: output, replacedCount };
  }

  function scopeCss(cssText, scope = DEFAULT_SCOPE) {
    const css = String(cssText || "");
    const normalizedScope = String(scope || "").trim();
    if (!normalizedScope) throw new Error("CSS scope selector is required.");
    return processRules(css, normalizedScope);
  }

  function hasLegacyMobileBreakpoints(cssText) {
    const css = String(cssText || "");
    return /@media\s+(?:(?:only\s+)?screen\s+and\s+)?\(\s*max-width\s*:\s*(?:991|479|476)px\s*\)/i.test(css)
      || /@media\s+(?:(?:only\s+)?screen\s+and\s+)?\(\s*min-width\s*:\s*(?:480|768)px\s*\)\s+and\s+\(\s*max-width\s*:\s*(?:767|991)px\s*\)/i.test(css);
  }

  function mergeMobileBreakpoints(cssText) {
    const css = String(cssText || "");
    if (!hasLegacyMobileBreakpoints(css)) return css;
    const mobileRules = [[], [], []];
    let output = "";
    let cursor = 0;
    while (cursor < css.length) {
      if (css[cursor] === "/" && css[cursor + 1] === "*") {
        const end = readComment(css, cursor);
        output += css.slice(cursor, end);
        cursor = end;
        continue;
      }
      const preludeEnd = findPreludeEnd(css, cursor);
      if (preludeEnd.delimiter !== "{") {
        const end = preludeEnd.delimiter ? preludeEnd.index + 1 : css.length;
        output += css.slice(cursor, end);
        cursor = end;
        continue;
      }
      const closeIndex = findBlockEnd(css, preludeEnd.index);
      const prelude = css.slice(cursor, preludeEnd.index).trim();
      const match = prelude.match(/^@media\s+(?:(?:only\s+)?screen\s+and\s+)?\(\s*max-width\s*:\s*(991|767|479|476)px\s*\)$/i);
      const tabletOnly = /^@media\s+(?:(?:only\s+)?screen\s+and\s+)?\(\s*min-width\s*:\s*768px\s*\)\s+and\s+\(\s*max-width\s*:\s*991px\s*\)$/i.test(prelude);
      const mobileLandscape = /^@media\s+(?:(?:only\s+)?screen\s+and\s+)?\(\s*min-width\s*:\s*480px\s*\)\s+and\s+\(\s*max-width\s*:\s*767px\s*\)$/i.test(prelude);
      if (match || mobileLandscape) {
        const width = mobileLandscape ? 767 : Number(match[1]);
        mobileRules[width === 991 ? 0 : width === 767 ? 1 : 2].push(css.slice(preludeEnd.index + 1, closeIndex));
      } else if (!tabletOnly) {
        output += css.slice(cursor, closeIndex + 1);
      }
      cursor = closeIndex + 1;
    }
    const mobileCss = mobileRules.flat().join("\n").trim();
    return mobileCss ? `${output.trimEnd()}\n@media screen and (max-width: 767px){${mobileCss}}` : output;
  }

  function mergeMobileBreakpointsInStyleTags(htmlText) {
    let styleBlockCount = 0;
    let changedStyleBlockCount = 0;
    const html = String(htmlText || "");
    const nextHtml = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (match, openTag, css, closeTag) => {
      styleBlockCount += 1;
      const mergedCss = mergeMobileBreakpoints(css);
      if (mergedCss === css) return match;
      changedStyleBlockCount += 1;
      return `${openTag}${mergedCss}${closeTag}`;
    });
    return { html: nextHtml, styleBlockCount, changedStyleBlockCount };
  }

  function hasUnmergedMobileBreakpointsInStyleTags(htmlText) {
    const html = String(htmlText || "");
    const stylePattern = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
    let match;
    while ((match = stylePattern.exec(html))) {
      if (hasLegacyMobileBreakpoints(match[1])) return true;
    }
    return false;
  }

  function extractHtmlClassNames(htmlText) {
    const html = String(htmlText || "");
    const classNames = new Set();

    if (typeof DOMParser === "function") {
      const doc = new DOMParser().parseFromString(html, "text/html");
      doc.querySelectorAll("[class]").forEach((element) => {
        String(element.getAttribute("class") || "")
          .split(/\s+/)
          .map((item) => item.trim())
          .filter(Boolean)
          .forEach((item) => classNames.add(item));
      });
    }

    for (const match of html.matchAll(/\bclass\s*=\s*(["'])(.*?)\1/gis)) {
      String(match[2] || "")
        .split(/\s+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .forEach((item) => classNames.add(item));
    }

    return classNames;
  }

  function defaultKeepClassName(className) {
    return /^(?:w-|w--|w-mod-|w-condition-|w-dyn-|w-current$)/.test(className);
  }

  function collectSelectorClasses(selector) {
    const cleaned = String(selector || "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, "");
    const classes = [];
    for (const match of cleaned.matchAll(/(^|[^\\])\.(-?[_a-zA-Z][\w-]*)/g)) {
      classes.push(match[2]);
    }
    return classes;
  }

  function selectorUsesKnownClasses(selector, usedClassNames, keepClassName) {
    const classes = collectSelectorClasses(selector);
    if (!classes.length) return true;

    const uniqueClasses = [...new Set(classes)];
    const isFunctionalSelector = /:(?:is|where|has|not)\s*\(/i.test(selector);
    if (isFunctionalSelector) {
      return uniqueClasses.some((className) =>
        usedClassNames.has(className) || keepClassName(className));
    }

    return uniqueClasses.every((className) =>
      usedClassNames.has(className) || keepClassName(className));
  }

  function pruneSelectorList(selectorText, usedClassNames, keepClassName) {
    return splitSelectorList(selectorText)
      .map((selector) => selector.trim())
      .filter(Boolean)
      .filter((selector) => selectorUsesKnownClasses(selector, usedClassNames, keepClassName))
      .join(", ");
  }

  function pruneCssRules(css, usedClassNames, keepClassName) {
    let output = "";
    let cursor = 0;
    let removedRuleCount = 0;
    let removedSelectorCount = 0;

    while (cursor < css.length) {
      if (/\s/.test(css[cursor])) {
        output += css[cursor];
        cursor += 1;
        continue;
      }

      if (css[cursor] === "/" && css[cursor + 1] === "*") {
        const commentEnd = readComment(css, cursor);
        output += css.slice(cursor, commentEnd);
        cursor = commentEnd;
        continue;
      }

      const preludeEnd = findPreludeEnd(css, cursor);
      const prelude = css.slice(cursor, preludeEnd.index).trim();

      if (!preludeEnd.delimiter) {
        output += css.slice(cursor);
        break;
      }

      if (preludeEnd.delimiter === ";") {
        output += css.slice(cursor, preludeEnd.index + 1);
        cursor = preludeEnd.index + 1;
        continue;
      }

      const closeIndex = findBlockEnd(css, preludeEnd.index);
      const body = css.slice(preludeEnd.index + 1, closeIndex);

      if (prelude.startsWith("@")) {
        const name = prelude.slice(1).match(/^[\w-]+/)?.[0]?.toLowerCase() || "";
        const isKeyframes = name === "keyframes" || name.endsWith("keyframes");
        if (GROUPING_AT_RULES.has(name) && !isKeyframes) {
          const nested = pruneCssRules(body, usedClassNames, keepClassName);
          removedRuleCount += nested.removedRuleCount;
          removedSelectorCount += nested.removedSelectorCount;
          if (nested.css.trim()) output += `${prelude}{${nested.css}}`;
        } else {
          output += `${prelude}{${body}}`;
        }
      } else {
        const selectors = splitSelectorList(prelude).map((selector) => selector.trim()).filter(Boolean);
        const nextPrelude = pruneSelectorList(prelude, usedClassNames, keepClassName);
        const keptCount = nextPrelude ? splitSelectorList(nextPrelude).filter((selector) => selector.trim()).length : 0;
        removedSelectorCount += Math.max(0, selectors.length - keptCount);
        if (nextPrelude) {
          output += `${nextPrelude}{${body}}`;
        } else {
          removedRuleCount += 1;
        }
      }

      cursor = closeIndex + 1;
    }

    return { css: output, removedRuleCount, removedSelectorCount };
  }

  function buildKeepClassName(options) {
    const safelist = options?.safelist instanceof Set
      ? options.safelist
      : new Set(options?.safelist || []);
    const safelistPatterns = (options?.safelistPatterns || [])
      .map((pattern) => pattern instanceof RegExp ? pattern : new RegExp(String(pattern)))
      .filter(Boolean);
    const keepDefaultDynamicClasses = options?.keepDefaultDynamicClasses !== false;

    return (className) => {
      if (safelist.has(className)) return true;
      if (keepDefaultDynamicClasses && defaultKeepClassName(className)) return true;
      return safelistPatterns.some((pattern) => pattern.test(className));
    };
  }

  function pruneUnusedCssClasses(cssText, htmlText, options = {}) {
    const css = String(cssText || "");
    const usedClassNames = options.usedClassNames instanceof Set
      ? new Set(options.usedClassNames)
      : extractHtmlClassNames(htmlText);
    const keepClassName = buildKeepClassName(options);
    const result = pruneCssRules(css, usedClassNames, keepClassName);
    return {
      ...result,
      usedClassNames,
      usedClassCount: usedClassNames.size
    };
  }

  function pruneInlineStyleTags(htmlText, options = {}) {
    const html = String(htmlText || "");
    const usedClassNames = options.usedClassNames instanceof Set
      ? new Set(options.usedClassNames)
      : extractHtmlClassNames(html);
    let styleBlockCount = 0;
    let removedRuleCount = 0;
    let removedSelectorCount = 0;

    const nextHtml = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (full, openTag, cssText, closeTag) => {
      styleBlockCount += 1;
      const result = pruneUnusedCssClasses(cssText, html, {
        ...options,
        usedClassNames
      });
      removedRuleCount += result.removedRuleCount;
      removedSelectorCount += result.removedSelectorCount;
      return `${openTag}${result.css}${closeTag}`;
    });

    return {
      html: nextHtml,
      styleBlockCount,
      removedRuleCount,
      removedSelectorCount,
      usedClassNames,
      usedClassCount: usedClassNames.size
    };
  }

  return {
    DEFAULT_SCOPE,
    collectSelectorClasses,
    extractHtmlClassNames,
    hasUnmergedMobileBreakpointsInStyleTags,
    mergeMobileBreakpoints,
    mergeMobileBreakpointsInStyleTags,
    pruneInlineStyleTags,
    pruneUnusedCssClasses,
    replaceLogicalCssDeclarations,
    replaceLogicalCssProperties,
    scopeCss,
    scopeSelectorList
  };
});
