const REGION_CODE_MAP = {
  global: "hq", inter: "hq", international: "hq", 国际站: "hq", 全球: "hq",
  us: "us", usa: "us", 美国: "us",
  uk: "uk", gb: "uk", 英国: "uk",
  eu: "eu", europe: "eu", 欧洲: "eu",
  de: "de", germany: "de", 德国: "de",
  fr: "fr", france: "fr", 法国: "fr",
  it: "it", italy: "it", 意大利: "it",
  es: "es", spain: "es", 西班牙: "es",
  nl: "nl", netherlands: "nl", 荷兰: "nl",
  be: "be", belgium: "be", 比利时: "be",
  pl: "pl", poland: "pl", 波兰: "pl",
  cz: "cz", czech: "cz", 捷克: "cz",
  ro: "ro", romania: "ro", 罗马尼亚: "ro",
  hu: "hu", hungary: "hu", 匈牙利: "hu",
  gr: "gr", greece: "gr", 希腊: "gr",
  tr: "tr", turkey: "tr", 土耳其: "tr",
  cis: "cis", ru: "cis", russia: "cis", 俄区: "cis",
  au: "au", australia: "au", 澳洲: "au", 澳大利亚: "au",
  ca: "ca", canada: "ca", 加拿大: "ca",
  la: "la", latam: "la", 拉美: "la",
  arg: "arg", argentina: "arg", 阿根廷: "arg",
  mx: "mx", mexico: "mx", 墨西哥: "mx",
  br: "br", brazil: "br", 巴西: "br",
  th: "th", thailand: "th", 泰国: "th",
  vn: "vn", vietnam: "vn", 越南: "vn",
  my: "my", malaysia: "my", 马来西亚: "my",
  id: "id", indonesia: "id", 印尼: "id",
  in: "in", india: "in", 印度: "in",
  jp: "jp", japan: "jp", 日本: "jp",
  kr: "kr", korea: "kr", 韩国: "kr",
  ar: "ar", mea: "ar", 中东: "ar",
  sa: "sa", 沙特: "sa",
  af: "af", africa: "af", 非洲: "af",
  sas: "sas", 南亚: "sas",
};

export function inferSiteCode(siteText = "", url = "") {
  if (url) {
    try {
      const parsed = new URL(url);
      if (/ezviz\.com$/i.test(parsed.hostname)) {
        const seg = parsed.pathname.split("/").filter(Boolean)[0]?.toLowerCase() || "";
        if (!seg || seg === "inter" || seg === "product") return "hq";
        if (REGION_CODE_MAP[seg]) return REGION_CODE_MAP[seg];
        if (/^[a-z]{2,3}$/.test(seg)) return seg;
      }
    } catch {}
  }
  const tokens = String(siteText || "")
    .split(/[\s·,|/()（）-]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const token of tokens) {
    if (REGION_CODE_MAP[token]) return REGION_CODE_MAP[token];
  }
  return "";
}

export function workbenchHref(tool, params = {}) {
  const qs = new URLSearchParams();
  qs.set("tool", tool);
  for (const [k, v] of Object.entries(params)) {
    const clean = String(v ?? "").trim();
    if (clean) qs.set(k, clean);
  }
  return `/inline-packager.html?${qs.toString()}`;
}

export function buildTdkFixAction({ siteCode = "", siteName = "", productName = "", url = "", from = "monitor-tdk" } = {}) {
  const resolvedSite = siteCode || inferSiteCode(siteName, url);
  return {
    tool: "tdk",
    label: "去改 TDK",
    href: workbenchHref("tdk", { site: resolvedSite, product: productName, url, from }),
  };
}

export function buildWtbFixAction({ siteCode = "", siteName = "", productName = "", url = "", from = "monitor-wtb" } = {}) {
  const resolvedSite = siteCode || inferSiteCode(siteName, url);
  return {
    tool: "wtb",
    label: "去修 WTB",
    href: workbenchHref("wtb", { site: resolvedSite, product: productName, from }),
  };
}

export function buildUmpFixAction({ productName = "", mode = "replace", from = "monitor-ump" } = {}) {
  return {
    tool: "ump",
    label: "去传 UMP",
    href: workbenchHref("ump", { mode, product: productName, from }),
  };
}

export function buildPublishFixAction({ siteCode = "", siteName = "", productName = "", from = "monitor-plan" } = {}) {
  const resolvedSite = siteCode || inferSiteCode(siteName);
  return {
    tool: "publish",
    label: "去上架产品",
    href: workbenchHref("publish", { site: resolvedSite, product: productName, from }),
  };
}

export function buildRevisionFixAction({ siteCode = "", siteName = "", productName = "", from = "monitor-site" } = {}) {
  const resolvedSite = siteCode || inferSiteCode(siteName);
  return {
    tool: "revision",
    label: "去修订站点",
    href: workbenchHref("revision", { site: resolvedSite, product: productName, from }),
  };
}

export function buildLocalFixAction(category, item = {}) {
  if (category === "plan") {
    return buildPublishFixAction({
      siteName: item.sheetTitle || item.tag,
      productName: item.product || item.productName,
      from: "monitor-plan",
    });
  }
  if (category === "products" || item.category === "product-tdk" || item.category === "seo") {
    return buildTdkFixAction({
      siteCode: item.siteCode,
      siteName: item.siteName,
      productName: item.name || item.productName || "",
      url: item.url || "",
      from: "monitor-tdk",
    });
  }
  if (category === "analytics") {
    if (item.type === "ga4-outbound-drop") {
      return buildWtbFixAction({
        siteCode: inferSiteCode(item.scope, item.url),
        from: "monitor-analytics",
      });
    }
    if (item.url || item.source === "gsc") {
      return buildTdkFixAction({
        siteCode: inferSiteCode(item.scope, item.url),
        url: item.url || "",
        from: "monitor-analytics",
      });
    }
    return null;
  }
  if (category === "health") {
    if (item.category === "seo" || item.category === "product-tdk") {
      return buildTdkFixAction({
        siteCode: item.siteCode,
        siteName: item.siteName,
        url: item.url || "",
        from: "monitor-health",
      });
    }
    return null;
  }
  return null;
}
