const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { createProjectAssistant } = require("./project-assistant");

const guidePath = path.join(__dirname, "../../../docs/project-feature-guide.md");

test("project assistant sends the current guide and question and reads the structured answer", async () => {
  const expected = {
    reply: "你可以在「全球站点修订 → 区域修订表」填写。带上产品名，搜索站点并预览，上线站点会写入 K 列。",
    location: "全球站点修订 → 区域修订表",
    preparation: ["产品名"],
    steps: ["搜索站点并预览"],
    note: "上线站点写入 K 列。"
  };
  const assistant = createProjectAssistant({
    guidePath,
    async runAgy({ prompt, schema, flags }) {
      const { guide, question, history } = JSON.parse(prompt.split("\n").at(-1));
      assert.match(guide, /Ezviz Office 项目功能说明/);
      assert.equal(question, "怎么填区域修订表？");
      assert.deepEqual(history, []);
      assert.deepEqual(schema.required, ["reply", "location", "preparation", "steps", "note"]);
      assert.ok(flags.includes("--no-server"));
      const { permissions } = JSON.parse(flags[flags.indexOf("--settings") + 1]);
      assert.ok(permissions.deny.includes("command(*)"));
      return JSON.stringify({ status: "SUCCESS", structured_output: expected });
    }
  });
  assert.deepEqual(await assistant.ask(" 怎么填区域修订表？ "), expected);
});

test("Neno uses recent completed turns to answer a follow-up", async () => {
  const history = [
    { question: "较早的提问", reply: "较早的回答" },
    { question: "  如何做 TDK？ ", reply: " 从 TDK 配置进入。 " },
    { question: "可以上传 Excel 吗？", reply: "可以上传产品清单。".repeat(300) },
    { question: "还没答复的问题" },
    { question: "怎么选站点？", reply: "在目标站点下拉框里选。" }
  ];
  const expected = { reply: "可以用逗号分隔，也可以每行写一个产品名。", location: "", preparation: [], steps: [], note: "" };
  const assistant = createProjectAssistant({
    guidePath,
    async runAgy({ prompt }) {
      const input = JSON.parse(prompt.split("\n").at(-1));
      assert.equal(input.question, "那可以用逗号分隔吗？");
      assert.deepEqual(input.history.map((turn) => turn.question), ["如何做 TDK？", "可以上传 Excel 吗？", "怎么选站点？"]);
      assert.equal(input.history[0].reply, "从 TDK 配置进入。");
      assert.equal(input.history[1].reply.length, 2000);
      return JSON.stringify({ status: "SUCCESS", structured_output: expected });
    }
  });
  assert.deepEqual(await assistant.ask("那可以用逗号分隔吗？", history), expected);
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
