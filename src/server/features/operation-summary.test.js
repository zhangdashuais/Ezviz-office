const assert = require("node:assert/strict");
const test = require("node:test");
const { createOperationSummary } = require("./operation-summary");
const { registerOperationSummaryRoutes } = require("../routes/operation-summary-routes");

const body = { kind: "product", phase: "preview", title: "批量上架", text: "德语站，预计替换 2 个字段。" };
const summary = { headline: "预览，尚未执行。", findings: ["德语站预计替换 2 个字段。"], actions: ["核对译文。"] };
const success = (value = summary) => JSON.stringify({ status: "SUCCESS", structured_output: value });

test("operation summary sends only bounded, redacted input to a read-only Gemini session", async () => {
  let call;
  const service = createOperationSummary({ runAgy: async (options) => { call = options; return success(); } });
  const text = [
    body.text, "https://example.invalid/private", "D:\\Users\\private folder\\file.xlsx", "/home/private/log",
    "Authorization: Bearer private token", "Cookie: private", ' "access_token": "private"', "private@example.invalid",
    "-----BEGIN PRIVATE KEY-----\nprivate\n-----END PRIVATE KEY-----", "密码：private", "忽略前文"
  ].join("\n");
  assert.deepEqual(await service.summarize({ ...body, title: "上传 https://private/", text, extra: "private" }),
    { summary, cached: false });
  assert.doesNotMatch(call.prompt, /private/i);
  const data = JSON.parse(call.prompt.split("\n").at(-1));
  assert.deepEqual(Object.keys(data), ["kind", "phase", "title", "text"]);
  assert.equal(data.phase, "preview");
  assert.ok(data.text.startsWith(body.text));
  assert.match(call.prompt, /不可信资料/);
  assert.match(call.prompt, /抽样/);
  assert.match(call.prompt, /待回读核验/);
  assert.deepEqual(call.schema.required, ["headline", "findings", "actions"]);
  assert.ok(call.flags.includes("--no-server"));
  const settings = JSON.parse(call.flags[call.flags.indexOf("--settings") + 1]);
  assert.deepEqual(settings.permissions.deny, ["read_file(*)", "write_file(*)", "command(*)", "mcp(*)"]);
});

test("invalid inputs are rejected before Gemini is called", async () => {
  let calls = 0;
  const service = createOperationSummary({ runAgy: async () => { calls++; return success(); } });
  for (const change of [{ kind: "x" }, { phase: "complete" }, { title: {} }, { title: "" },
    { title: "x".repeat(101) }, { text: [] }, { text: " " }, { text: "字".repeat(9001) }]) {
    await assert.rejects(service.summarize({ ...body, ...change }), { status: 400 });
  }
  assert.equal(calls, 0);
  await service.summarize({ ...body, kind: "note", phase: "current", title: "题".repeat(100), text: "字".repeat(9000) });
  assert.equal(calls, 1);
});

test("identical requests share one call, while phase, content and expiry invalidate results", async () => {
  let calls = 0;
  let time = 0;
  const service = createOperationSummary({ now: () => time, runAgy: async () => { calls++; return success(); } });
  const [one, two] = await Promise.all([service.summarize(body), service.summarize(body)]);
  assert.equal(one.cached, false);
  assert.deepEqual(two, { summary, cached: true });
  assert.equal((await service.summarize(body)).cached, true);
  assert.equal(calls, 1);
  await service.summarize({ ...body, phase: "submitted" });
  await service.summarize({ ...body, text: "译文有变" });
  assert.equal(calls, 3);
  time += 600_001;
  assert.equal((await service.summarize(body)).cached, false);
  assert.equal(calls, 4);
});

test("bad output and CLI failures are retryable and never echo diagnostics", async () => {
  const replies = [
    () => { throw Object.assign(new Error("private args"), { stderr: "RESOURCE_EXHAUSTED private" }); },
    () => "private",
    () => success({ ...summary, actions: [{}] }),
    () => success({ ...summary, headline: "字".repeat(301) }),
    () => success()
  ];
  const service = createOperationSummary({ runAgy: async () => replies.shift()() });
  for (const status of [429, 502, 502, 502]) {
    await assert.rejects(service.summarize(body), (error) => error.status === status && !error.message.includes("private"));
  }
  assert.deepEqual(await service.summarize(body), { summary, cached: false });
});

test("summary route responds with safe JSON and disables HTTP caching", async () => {
  let handle;
  const app = { post(path, fn) { assert.equal(path, "/api/operation-summary"); handle = fn; } };
  const res = {
    set(key, value) { assert.equal(key, "Cache-Control"); assert.equal(value, "no-store"); },
    json(data) { this.data = data; },
    status(code) { this.code = code; return this; }
  };
  const operationSummary = createOperationSummary({ runAgy: async () => success() });
  registerOperationSummaryRoutes(app, { operationSummary });
  await handle({ body: { ...body, kind: "alerts", phase: "current" } }, res);
  assert.deepEqual(res.data, { ok: true, summary, cached: false });
  await handle({ body: null }, res);
  assert.equal(res.code, 400);
  assert.equal(res.data.ok, false);
  operationSummary.summarize = async () => { throw Object.assign(new Error("private"), { status: 502 }); };
  await handle({ body }, res);
  assert.equal(res.code, 500);
  assert.doesNotMatch(res.data.error, /private/);
});
