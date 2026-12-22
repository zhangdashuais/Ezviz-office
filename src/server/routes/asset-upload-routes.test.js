const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildDocumentListHtml,
  createServiceUploadToken,
  createWebflowUploadToken,
  isPdfDocument,
  isPrivateAddress,
  normalizeShopUploadCredentials,
  shopApiHeadersFromRequest,
  uploadImageWithShopToken,
  uploadRemoteScriptToFs,
  validateRemoteImageUrl,
  validateRemoteScriptUrl
} = require("./asset-upload-routes");

test("Webflow upload token keeps the filename outside the digest", () => {
  const token = createWebflowUploadToken("asset.png", "secret", 1_700_000_000_000);
  assert.match(token, /^[a-f0-9]{32}\d{5}asset\.png$/);
});

test("DOC upload accepts PDF extensions and rejects other document types", () => {
  assert.equal(isPdfDocument({ originalname: "Datasheet.PDF", mimetype: "application/octet-stream" }), true);
  assert.equal(isPdfDocument({ originalname: "document.docx", mimetype: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), false);
});

test("new shop image upload credentials require token and appid", () => {
  assert.deepEqual(normalizeShopUploadCredentials({
    code: 200,
    data: { token: "temporary-token", appid: "shop-api" }
  }), { token: "temporary-token", appid: "shop-api" });
  assert.throws(() => normalizeShopUploadCredentials({ code: 401 }), /有效|令牌/);
});

test("new shop API headers retain operator identity without unrelated browser headers", () => {
  assert.deepEqual(shopApiHeadersFromRequest({ headers: () => ({
    "operator-from": "shop",
    "operator-name": "account",
    "sec-ch-ua": "ignored"
  }) }), {
    "operator-from": "shop",
    "operator-name": "account",
    referer: "https://new-shop.ezvizlife.com/"
  });
});

test("new shop image uploader sends dynamic credentials and the required source headers", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    assert.equal(url, "https://fs.ezvizlife.com/upload.php");
    assert.equal(options.headers.origin, "https://new-shop.ezvizlife.com");
    assert.equal(options.body.get("flag"), "op_image");
    assert.equal(options.body.get("appid"), "shop-api");
    assert.equal(options.body.get("token"), "temporary-token");
    assert.equal(options.body.get("id"), "WU_FILE_0");
    assert.equal(options.body.get("name"), "image.jpg");
    assert.equal(options.body.get("type"), "image/jpeg");
    assert.equal(options.body.get("size"), "5");
    assert.ok(options.body.get("lastModifiedDate"));
    return new Response(JSON.stringify({
      status: true,
      uri: "mfs.ezvizlife.com/mall/image.jpg"
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await uploadImageWithShopToken(Buffer.from("image"), {
      originalname: "image.jpg",
      mimetype: "image/jpeg"
    }, { token: "temporary-token", appid: "shop-api" });
    assert.equal(result.url, "https://mfs.ezvizlife.com/mall/image.jpg");
  } finally {
    global.fetch = originalFetch;
  }
});

test("DOC upload uses a service-scoped upload token", () => {
  const token = createServiceUploadToken("Datasheet.pdf", "secret", 1_700_000_000_000);
  assert.match(token, /^[a-f0-9]{32}\d{5}Datasheet\.pdf$/);
});

test("DOC upload formats successful PDFs as separate list items", () => {
  assert.equal(buildDocumentListHtml([
    { fileName: "Declaration A.pdf", ok: true, url: "https://mfs.ezvizlife.com/a.pdf?x=1&y=2" },
    { fileName: "Declaration <B>.PDF", ok: true, url: "https://mfs.ezvizlife.com/b.pdf" },
    { fileName: "failed.pdf", ok: false, error: "upload failed" }
  ]), [
    "<li>",
    "    <a target=\"_blank\" href=\"https://mfs.ezvizlife.com/a.pdf?x=1&amp;y=2\">Declaration A</a>",
    "</li>",
    "<li>",
    "    <a target=\"_blank\" href=\"https://mfs.ezvizlife.com/b.pdf\">Declaration &lt;B&gt;</a>",
    "</li>"
  ].join("\n"));
});

test("remote album image URL validation blocks unsafe network targets", () => {
  assert.equal(validateRemoteImageUrl("https://cdn.example.com/image?id=1").hostname, "cdn.example.com");
  assert.throws(() => validateRemoteImageUrl("http://cdn.example.com/image.jpg"), /HTTPS/);
  assert.throws(() => validateRemoteImageUrl("https://localhost/image.jpg"), /本机|内网/);
  assert.throws(() => validateRemoteImageUrl("https://127.0.0.1/image.jpg"), /本机|内网/);
  assert.equal(isPrivateAddress("10.0.0.1"), true);
  assert.equal(isPrivateAddress("192.168.1.1"), true);
  assert.equal(isPrivateAddress("8.8.8.8"), false);
});

test("remote script URL validation accepts HTTPS and protocol-relative URLs and blocks unsafe targets", () => {
  assert.equal(validateRemoteScriptUrl("https://cdn.example.com/lib/widget.js?v=1").href, "https://cdn.example.com/lib/widget.js?v=1");
  assert.equal(validateRemoteScriptUrl("//cdn.example.com/lib/widget.js").href, "https://cdn.example.com/lib/widget.js");
  assert.throws(() => validateRemoteScriptUrl("http://cdn.example.com/lib/widget.js"), /HTTPS/);
  assert.throws(() => validateRemoteScriptUrl("https://localhost/widget.js"), /本机|内网/);
  assert.throws(() => validateRemoteScriptUrl("https://10.0.0.1/widget.js"), /本机|内网/);
});

test("uploadRemoteScriptToFs downloads a remote JS file and re-uploads through BV protocol", async () => {
  const dns = require("dns").promises;
  const originalLookup = dns.lookup;
  const originalFetch = global.fetch;
  const originalSecret = process.env.FS_UPLOAD_SECRET;
  process.env.FS_UPLOAD_SECRET = "test-secret";
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  global.fetch = async (url, options) => {
    const href = typeof url === "string" ? url : url.href;
    if (href === "https://cdn.example.com/vendor/custom") {
      return new Response("window.bvLoaded = true;", {
        status: 200,
        headers: { "content-type": "application/javascript" }
      });
    }
    assert.equal(href, "https://fs.ezvizlife.com/upload.php");
    assert.equal(options.body.get("app"), "beansview");
    assert.equal(options.body.get("appid"), "beansview");
    assert.equal(options.body.get("flag"), "files");
    assert.equal(options.body.get("file").name, "custom.js");
    return new Response(JSON.stringify({ status: true, uri: "beansview/files/custom.js" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  try {
    const result = await uploadRemoteScriptToFs(
      "https://fs.ezvizlife.com/upload.php",
      "https://cdn.example.com/vendor/custom",
      { platform: "bv" }
    );
    assert.equal(result.url, "https://mfs.beansview.com/beansview/files/custom.js");
    assert.equal(result.fileName, "custom.js");
    assert.equal(result.platform, "bv");
  } finally {
    dns.lookup = originalLookup;
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.FS_UPLOAD_SECRET;
    else process.env.FS_UPLOAD_SECRET = originalSecret;
  }
});
