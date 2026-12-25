const test = require("node:test");
const assert = require("node:assert/strict");
const {
  chooseLanguageRowCandidate,
  chooseLanguageTemplateCandidate,
  languageDownloadUrl,
} = require("./language-package");

test("English-only sites can use the explicit en-US language template download", () => {
  const selected = chooseLanguageTemplateCandidate([{
    text: "Download Language Template",
    href: "https://shop.ezvizlife.com/language/down?lang_code=en-US"
  }], "English (Source)");

  assert.equal(selected.langCode, "en-US");
  assert.equal(chooseLanguageTemplateCandidate([{
    text: "Download Language Template",
    href: "https://shop.ezvizlife.com/language/down?lang_code=en-US"
  }], "Français (France-法语)"), null);
});

test("Romania downloads the language file when Download is a JavaScript-only button", () => {
  const pageUrl = "https://shop.ezvizlife.com/language/index";
  assert.equal(
    languageDownloadUrl(pageUrl, "https://shop.ezvizlife.com/language/down", "ro-RO"),
    "https://shop.ezvizlife.com/language/down?lang_code=ro-RO"
  );
  assert.equal(
    languageDownloadUrl(pageUrl, "", "ro-RO"),
    "https://shop.ezvizlife.com/language/down?lang_code=ro-RO"
  );
  assert.equal(languageDownloadUrl(pageUrl, "https://other.example/language/down", "ro-RO"), "");
});

test("France selects fr-FR instead of the preceding fr-CA package", () => {
  const selected = chooseLanguageRowCandidate([
    { rowText: "Canada (Français)-FRSTORE Delete Edit Download Phrase Missing", langCode: "fr-CA" },
    { rowText: "Français-FRSTORE Delete Edit Download Phrase Missing", langCode: "fr-FR" }
  ], "fr");

  assert.equal(selected.langCode, "fr-FR");
});

test("Canada prefers its English package when both Canadian locales exist", () => {
  const selected = chooseLanguageRowCandidate([
    { rowText: "Canada (Français)-CASTORE Delete Edit Download", langCode: "fr-CA" },
    { rowText: "Canada (English)-CASTORE Delete Edit Download", langCode: "en-CA" }
  ], "ca");

  assert.equal(selected.langCode, "en-CA");
});

test("global action fallback also selects the France locale by lang_code", () => {
  const selected = chooseLanguageRowCandidate([
    { rowText: "Canada (Français)-FRSTORE", langCode: "fr-CA", actionIndex: 3 },
    { rowText: "Français-FRSTORE", langCode: "fr-FR", actionIndex: 7 }
  ], "fr");

  assert.equal(selected.actionIndex, 7);
});

test("Belgium selects its editable Dutch package for the Dutch Datasheet column", () => {
  const selected = chooseLanguageRowCandidate([
    { rowText: "België-BESTORE Delete Edit Download", langCode: "" },
    { rowText: "Belgique-BEFRSTORE Delete Edit Download", langCode: "" }
  ], "be", "13_Nederlands (Dutch-荷兰语)");

  assert.match(selected.rowText, /^België/);
});

test("Czech Datasheet selection recognizes the localized Cesko language row", () => {
  const selected = chooseLanguageRowCandidate([
    { rowText: "English-ENSTORE Delete Edit Download", langCode: "" },
    { rowText: "Česko-CZSTORE Delete Edit Download", langCode: "" }
  ], "cz", "9_Český (Czech-捷克语)");

  assert.match(selected.rowText, /^Česko/);
});

test("Malaysia, Indonesia, and India prefer English language rows over Malay or Indonesian rows", () => {
  assert.equal(chooseLanguageRowCandidate([
    { rowText: "Bahasa Melayu-MYSTORE Delete Edit Download", langCode: "ms-MY" },
    { rowText: "English-MYSTORE Delete Edit Download", langCode: "en-MY" }
  ], "my").langCode, "en-MY");
  assert.equal(chooseLanguageRowCandidate([
    { rowText: "Indonesia-IDSTORE Delete Edit Download", langCode: "id-ID" },
    { rowText: "English-IDSTORE Delete Edit Download", langCode: "en-ID" }
  ], "id").langCode, "en-ID");
  assert.equal(chooseLanguageRowCandidate([
    { rowText: "Indonesia-IDSTORE Delete Edit Download", langCode: "id-ID" },
    { rowText: "English-IDSTORE Delete Edit Download", langCode: "en-ID" }
  ], "id", "1_English (English-英文)").langCode, "en-ID");
  assert.equal(chooseLanguageRowCandidate([
    { rowText: "English-INSTORE Delete Edit Download", langCode: "en-IN" }
  ], "in", "English (Source)").langCode, "en-IN");
});
