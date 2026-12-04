const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createServiceUploadToken,
  createWebflowUploadToken,
  normalizeWebflowAssetUrl,
  normalizeSvgBuffer,
  uploadWebflowAssetBuffer,
  validateWebflowUploadTarget
} = require("./webflow-asset-upload");

test("builds the Webflow upload token from the filename", () => {
  const token = createWebflowUploadToken("asset.png", "secret", 1_700_000_000_000);
  assert.equal(token, "67e017132901fb252308a0acef14a2c000000asset.png");
});

test("builds the service attachment upload token from the filename", () => {
  const token = createServiceUploadToken("datasheet.pdf", "secret", 1_700_000_000_000);
  assert.equal(token, "a88d779b99c34b91c7d2f7a3aadb682300000datasheet.pdf");
});

test("normalizes filesystem URIs to the CDN host", () => {
  assert.equal(
    normalizeWebflowAssetUrl({ uri: "mfs.ezvizlife.com/mall/static/file.svg" }),
    "https://mfs.ezvizlife.com/mall/static/file.svg"
  );
});

test("adds an XML declaration to SVGs rejected by the filesystem", () => {
  const normalized = normalizeSvgBuffer(Buffer.from("<svg viewBox=\"0 0 1 1\"/>"), {
    originalname: "icon.svg",
    mimetype: "image/svg+xml"
  });
  assert.match(normalized.toString("utf8"), /^<\?xml version="1.0" encoding="UTF-8"\?>/);
});

test("only allows the verified Webflow upload endpoint", () => {
  assert.equal(validateWebflowUploadTarget(), "https://fs.ezvizlife.com/upload.php");
  assert.throws(
    () => validateWebflowUploadTarget("https://example.com/upload.php"),
    /restricted/
  );
});

test("uploads Webflow images, CSS and JS through the repaired mall static protocol", async () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.FS_UPLOAD_SECRET;
  process.env.FS_UPLOAD_SECRET = "test-secret";
  global.fetch = async (url, options) => {
    assert.equal(url, "https://fs.ezvizlife.com/upload.php");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.origin, "http://h5-v2.ezviz-mall.com:8800");
    assert.equal(options.headers.referer, "http://h5-v2.ezviz-mall.com:8800/module/home.html#/webflow");
    assert.equal(options.body.get("app"), "mall");
    assert.equal(options.body.get("appid"), "mall");
    assert.equal(options.body.get("flag"), "static");
    assert.equal(options.body.get("is_org_name"), "0");
    assert.match(options.body.get("token"), /^[a-f0-9]{32}\d{5}webflow\.css$/);
    assert.equal(options.body.get("file").name, "webflow.css");
    return new Response(JSON.stringify({
      status: true,
      uri: "mfs.ezvizlife.com/mall/static/webflow.css"
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await uploadWebflowAssetBuffer(Buffer.from(".page{}"), {
      originalname: "webflow.css",
      mimetype: "text/css"
    });
    assert.equal(result.url, "https://mfs.ezvizlife.com/mall/static/webflow.css");
  } finally {
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.FS_UPLOAD_SECRET;
    else process.env.FS_UPLOAD_SECRET = originalSecret;
  }
});

test("uploads an SVG with the XML declaration required by the file service", async () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.FS_UPLOAD_SECRET;
  process.env.FS_UPLOAD_SECRET = "test-secret";
  global.fetch = async (_url, options) => {
    const file = options.body.get("file");
    assert.equal(file.name, "icon.svg");
    assert.equal(file.type, "image/svg+xml");
    assert.match(Buffer.from(await file.arrayBuffer()).toString("utf8"), /^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg/);
    return new Response(JSON.stringify({ status: true, uri: "mfs.ezvizlife.com/mall/static/icon.svg" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  try {
    const result = await uploadWebflowAssetBuffer(Buffer.from("<svg viewBox=\"0 0 1 1\"/>"), {
      originalname: "icon.svg",
      mimetype: "image/svg+xml"
    });
    assert.equal(result.url, "https://mfs.ezvizlife.com/mall/static/icon.svg");
  } finally {
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.FS_UPLOAD_SECRET;
    else process.env.FS_UPLOAD_SECRET = originalSecret;
  }
});

test("retries the repaired Webflow upload up to three times", async () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.FS_UPLOAD_SECRET;
  process.env.FS_UPLOAD_SECRET = "test-secret";
  let attempts = 0;
  global.fetch = async () => {
    attempts += 1;
    if (attempts < 3) return new Response("temporary failure", { status: 503 });
    return new Response(JSON.stringify({ status: true, uri: "mfs.ezvizlife.com/mall/static/retried.png" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  try {
    const result = await uploadWebflowAssetBuffer(Buffer.from("image"), {
      originalname: "retried.png",
      mimetype: "image/png"
    });
    assert.equal(attempts, 3);
    assert.equal(result.url, "https://mfs.ezvizlife.com/mall/static/retried.png");
  } finally {
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.FS_UPLOAD_SECRET;
    else process.env.FS_UPLOAD_SECRET = originalSecret;
  }
});
