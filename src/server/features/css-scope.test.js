const test = require("node:test");
const assert = require("node:assert/strict");

const {
  extractHtmlClassNames,
  mergeMobileBreakpoints,
  pruneInlineStyleTags,
  pruneUnusedCssClasses,
  replaceLogicalCssDeclarations,
  replaceLogicalCssProperties,
  scopeCss
} = require("../../../办公软件/111/src/css-scope.js");
const { appendRequiredCss } = require("../../../办公软件/111/src/inline-output.js");

test("prefixes normal selectors and selector lists", () => {
  const input = ".card, .button:hover { color: red; }";
  const result = scopeCss(input);

  assert.match(result, /\.page\.page-webflow \.card/);
  assert.match(result, /\.page\.page-webflow \.button:hover/);
});

test("moves root declarations onto the scope element", () => {
  const result = scopeCss(":root { --brand: #167be6; }");
  assert.equal(result, ".page.page-webflow{ --brand: #167be6; }");
});

test("prefixes rules inside grouping at-rules", () => {
  const input = "@media (max-width: 767px) { .card { width: 100%; } }";
  const result = scopeCss(input);

  assert.match(result, /@media \(max-width: 767px\)\s*\{\s*\.page\.page-webflow \.card/);
});

test("does not prefix keyframe steps or font-face declarations", () => {
  const input = [
    "@font-face { font-family: Demo; src: url(demo.woff2); }",
    "@keyframes fade { from { opacity: 0; } to { opacity: 1; } }",
    ".card { animation: fade 1s; }"
  ].join("\n");
  const result = scopeCss(input);

  assert.match(result, /@font-face\{ font-family: Demo;/);
  assert.match(result, /@keyframes fade\{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  assert.doesNotMatch(result, /\.page\.page-webflow from/);
  assert.match(result, /\.page\.page-webflow \.card/);
});

test("does not add the same scope twice", () => {
  const input = ".page.page-webflow .card { color: blue; }";
  const result = scopeCss(input);

  assert.equal((result.match(/\.page\.page-webflow/g) || []).length, 1);
  assert.doesNotMatch(result, /\.page\.page-webflow \.page\.page-webflow/);
});

test("extracts class names from html", () => {
  const classNames = extractHtmlClassNames('<section class="hero card"><div class="card active"></div></section>');

  assert.deepEqual([...classNames].sort(), ["active", "card", "hero"]);
});

test("prunes unused class selectors while keeping used selector list items", () => {
  const result = pruneUnusedCssClasses(
    ".card, .unused:hover { color: red; }\n#root { color: blue; }\n.unused-only { color: gray; }",
    '<div class="card"></div>'
  );

  assert.match(result.css, /\.card\{ color: red; \}/);
  assert.match(result.css, /#root\{ color: blue; \}/);
  assert.doesNotMatch(result.css, /unused/);
  assert.equal(result.removedSelectorCount, 2);
  assert.equal(result.removedRuleCount, 1);
});

test("pruning a Webflow-style stylesheet keeps root declarations and used rules", () => {
  const result = pruneUnusedCssClasses(
    ":root { --brand: #167be6; } .page .hero { color: var(--brand); } .missing { color: red; }",
    '<section class="page"><div class="hero"></div></section>'
  );

  assert.match(result.css, /:root\{ --brand: #167be6; \}/);
  assert.match(result.css, /\.page \.hero\{ color: var\(--brand\); \}/);
  assert.doesNotMatch(result.css, /missing/);
  assert.ok(result.css.trim().length > 0);
});

test("prunes unused class selectors inside grouping at-rules", () => {
  const result = pruneUnusedCssClasses(
    "@media (max-width: 767px) { .used { width: 100%; } .missing { width: 50%; } }",
    '<div class="used"></div>'
  );

  assert.match(result.css, /@media \(max-width: 767px\)\s*\{\s*\.used/);
  assert.doesNotMatch(result.css, /missing/);
});

test("inline packaging keeps only selected HTML classes before scoping", () => {
  const html = '<div class="page page-webflow"><section class="hero"></section></div>';
  const css = '.hero, .other { color: red; } @media (max-width: 767px) { .hero { width: 100%; } .other { width: 50%; } }';
  const result = scopeCss(appendRequiredCss(pruneUnusedCssClasses(css, html).css));

  assert.match(result, /\.page\.page-webflow \.hero/);
  assert.match(result, /@media[^{}]+\{\s*\.page\.page-webflow \.hero/);
  assert.match(result, /font-weight: 500 !important/);
  assert.doesNotMatch(result, /\.other/);
});

test("inline packaging uses PC above 767px and merges smaller breakpoints into one mobile override", () => {
  const css = [
    ".card { width: 900px; color: black; }",
    "@media screen and (max-width: 479px) { .card { width: 320px; } }",
    "@media screen and (max-width: 991px) { .card { width: 700px; } }",
    "@media screen and (max-width: 767px) { .card { width: 500px; color: blue; } }",
    "@media screen and (min-width: 480px) and (max-width: 767px) { .card { padding: 10px; } }",
    "@media screen and (min-width: 768px) and (max-width: 991px) { .card { display: none; } }",
    "@media (max-width: 476px) { .card { color: red; } }"
  ].join("\n");
  const result = scopeCss(mergeMobileBreakpoints(css));
  assert.equal((result.match(/@media/g) || []).length, 1);
  assert.match(result, /@media screen and \(max-width: 767px\)/);
  assert.ok(result.indexOf("width: 700px") < result.indexOf("width: 500px"));
  assert.ok(result.indexOf("width: 500px") < result.indexOf("width: 320px"));
  assert.ok(result.indexOf("color: blue") < result.indexOf("color: red"));
  assert.match(result, /padding: 10px/);
  assert.doesNotMatch(result, /display: none/);
  assert.match(result, /\.page\.page-webflow \.card\{ width: 900px; color: black; \}/);
});

test("keeps default webflow dynamic classes even when absent from html", () => {
  const result = pruneUnusedCssClasses(
    ".w-nav-button.w--open { color: white; }\n.custom-missing { color: red; }",
    "<nav></nav>"
  );

  assert.match(result.css, /\.w-nav-button\.w--open/);
  assert.doesNotMatch(result.css, /custom-missing/);
});

test("prunes unused class selectors from inline html style tags", () => {
  const result = pruneInlineStyleTags(
    '<html><head><style>.used { color: green; } .missing { color: red; }</style></head><body><div class="used"></div></body></html>'
  );

  assert.equal(result.styleBlockCount, 1);
  assert.match(result.html, /\.used\s*\{ color: green; \}/);
  assert.doesNotMatch(result.html, /missing/);
  assert.equal(result.removedRuleCount, 1);
});


test("replaces physical directional CSS properties and text-align with logical equivalents", () => {
  const input = [
    ".card {",
    "  padding-left: 16px;",
    "  padding-right: 24px;",
    "  margin-left: 8px;",
    "  margin-right: auto;",
    "  left: 10px;",
    "  right: 0;",
    "  text-align: left;",
    "}",
    ".badge { text-align: right !important; LEFT: 50% }",
    "@media screen and (max-width: 767px) {",
    "  .card { padding-left: 4px; text-align: LEFT; }",
    "}",
    "@keyframes slide {",
    "  from { left: 0; }",
    "  to { right: 10px; }",
    "}"
  ].join("\n");

  const result = replaceLogicalCssProperties(input);

  assert.equal(result.replacedCount, 13);
  assert.match(result.css, /padding-inline-start:\s*16px;/);
  assert.match(result.css, /padding-inline-end:\s*24px;/);
  assert.match(result.css, /margin-inline-start:\s*8px;/);
  assert.match(result.css, /margin-inline-end:\s*auto;/);
  assert.match(result.css, /inset-inline-start:\s*10px;/);
  assert.match(result.css, /inset-inline-end:\s*0;/);
  assert.match(result.css, /text-align:\s*start;/);
  assert.match(result.css, /text-align:\s*end !important;/);
  assert.match(result.css, /inset-inline-start:\s*50%/);
  assert.match(result.css, /@media screen and \(max-width: 767px\)[\s\S]*padding-inline-start:\s*4px;[\s\S]*text-align:\s*start;/);
  assert.match(result.css, /@keyframes slide[\s\S]*from\s*\{\s*inset-inline-start:\s*0;\s*\}[\s\S]*to\s*\{\s*inset-inline-end:\s*10px;\s*\}/);
});

test("preserves selectors, comments, strings, custom properties, and unrelated properties during logical CSS replacement", () => {
  const input = [
    "/* padding-left: 10px; text-align: left; */",
    ".text-left[data-pos=\"right\"] {",
    "  --left: 12px;",
    "  --margin-left: 20px;",
    "  border-left: 1px solid #ccc;",
    "  border-right: 1px solid #ccc;",
    "  background-position: left center;",
    "  float: right;",
    "  text-align: center;",
    "  content: \"margin-right: 5px; left: 0;\";",
    "  background-image: url(\"images/left-arrow.png\");",
    "}"
  ].join("\n");

  const result = replaceLogicalCssProperties(input);

  assert.equal(result.replacedCount, 0);
  assert.equal(result.css, input);
});

test("replaces logical CSS properties in inline style attribute declarations", () => {
  const result = replaceLogicalCssDeclarations("padding-left: 12px; margin-right: 6px; left: 0; text-align: right");
  assert.equal(result.replacedCount, 4);
  assert.equal(result.css, "padding-inline-start: 12px; margin-inline-end: 6px; inset-inline-start: 0; text-align: end");
});
