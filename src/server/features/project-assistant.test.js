const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { createProjectAssistant } = require("./project-assistant");

const guidePath = path.join(__dirname, "../../../docs/project-feature-guide.md");

test("project assistant sends the current guide and question and reads the structured answer", async () => {
  const expected = { location: "全球站点修订 → 区域修订表", preparation: ["产品名"], steps: ["搜索站点并预览"], note: "上线站点写入 K 列。" };
  const assistant = createProjectAssistant({
    guidePath,
    async runAgy({ prompt, schema, flags }) {
      const { guide, question } = JSON.parse(prompt.split("\n").at(-1));
      assert.match(guide, /Ezviz Office 项目功能说明/);
      assert.equal(question, "怎么填区域修订表？");
      assert.deepEqual(schema.required, ["location", "preparation", "steps", "note"]);
      assert.ok(flags.includes("--no-server"));
      const { permissions } = JSON.parse(flags[flags.indexOf("--settings") + 1]);
      assert.ok(permissions.deny.includes("command(*)"));
      return JSON.stringify({ status: "SUCCESS", structured_output: expected });
    }
  });
  assert.deepEqual(await assistant.ask(" 怎么填区域修订表？ "), expected);
});

test("project assistant validates questions and keeps CLI diagnostics out of user-facing errors", async () => {
  const assistant = createProjectAssistant({
    guidePath,
    async runAgy() {
      throw Object.assign(new Error("private command line"), { stderr: "RESOURCE_EXHAUSTED" });
    }
  });
  await assert.rejects(() => assistant.ask(" "), { status: 400 });
  await assert.rejects(() => assistant.ask("如何用 TDK？"), { status: 429, message: "Gemini 额度暂不可用，请查看 AI 剩余额度。" });
});
