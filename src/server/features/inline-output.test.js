const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeNumberedClasses,
  appendRequiredCss,
  requiredListItemStyleValue,
  ensureMarker,
  restoreAmpersands,
  compactCssForUpload,
  wrap
} = require("../../../办公软件/111/src/inline-output.js");

test("always appends the required 500 emphasis rule with important", () => {
  assert.equal(
    appendRequiredCss(".title { color: red; }"),
    ".title { color: red; }\n\nb, strong {\n  font-weight: 500 !important;\n}"
  );
});

test("uses the required decimal list-item style", () => {
  assert.equal(requiredListItemStyleValue(), "list-style: decimal;");
});

test("restores ampersands in the final inline HTML without changing other entities", () => {
  assert.equal(
    restoreAmpersands('<a href="/page?a=1&amp;b=2">A &amp; B &lt; C</a>'),
    '<a href="/page?a=1&b=2">A & B &lt; C</a>'
  );
});

test("compacts only the CSS upload copy to avoid text/plain content sniffing", () => {
  const css = ".hero {\n  color: red;\n}\n@media (max-width: 767px) {\n  .hero { display: none; }\n}";
  assert.equal(
    compactCssForUpload(css),
    ".hero { color: red; } @media (max-width: 767px) { .hero { display: none; } }"
  );
});

test("wraps inline output with optional head and body tags", () => {
  const fragment = '<div class="page page-webflow">Detail</div>';
  const link = '<link rel="stylesheet" href="webflow.css">';

  assert.equal(wrap(fragment, link), `<!-- product detail webflow -->\n${fragment}`);
  assert.equal(
    wrap(fragment, link, { includeHead: true, includeBody: true }),
    `<!-- product detail webflow -->\n<head>\n${link}\n</head>\n<body>\n${fragment}\n</body>`
  );
});

test("keeps one detail marker at the very start of converted HTML", () => {
  const link = '<link rel="stylesheet" href="webflow.css">';
  const fragment = `${link}\n<section>Detail</section>`;
  assert.equal(ensureMarker(fragment), `<!-- product detail webflow -->\n${fragment}`);
  assert.equal(ensureMarker(ensureMarker(fragment)), `<!-- product detail webflow -->\n${fragment}`);
  assert.equal(
    ensureMarker(`<!DOCTYPE html>\n<html><body>${fragment}</body></html>`),
    `<!-- product detail webflow -->\n<!DOCTYPE html>\n<html><body>${fragment}</body></html>`
  );
});

test("merges numbered classes only when their selector and declaration signatures match", () => {
  const result = normalizeNumberedClasses(
    '<div class="normal-7 u-text-left"></div><div class="normal u-text-left"></div>',
    '.normal-7.u-text-left { color: red; } .normal.u-text-left { color: red; }'
  );

  assert.equal(result.html, '<div class="normal u-text-left"></div><div class="normal u-text-left"></div>');
  assert.equal(result.css, '.normal.u-text-left { color: red; } .normal.u-text-left { color: red; }');
  assert.deepEqual(result.replacements, { "normal-7": "normal" });
});

test("preserves numbered classes when combinations have different styles", () => {
  const result = normalizeNumberedClasses(
    '<div class="normal-7 u-text-left"></div><div class="normal u-text-left"></div>',
    '.normal-7.u-text-left { color: red; } .normal.u-text-left { color: blue; }'
  );

  assert.equal(result.html, '<div class="normal-7 u-text-left"></div><div class="normal u-text-left"></div>');
  assert.equal(result.css, '.normal-7.u-text-left { color: red; } .normal.u-text-left { color: blue; }');
  assert.deepEqual(result.replacements, {});
});

test("preserves numbered classes when breakpoint rules differ", () => {
  const result = normalizeNumberedClasses(
    '<div class="normal-7"></div><div class="normal"></div>',
    '.normal-7 { color: red; } .normal { color: red; } @media (max-width: 767px) { .normal-7 { color: blue; } }'
  );

  assert.deepEqual(result.replacements, {});
});
