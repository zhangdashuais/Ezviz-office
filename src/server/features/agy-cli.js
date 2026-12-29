const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { AGY_INSTALL_HINT, findAgyBinary } = require("../monitor/quota-providers");

const execFileAsync = promisify(execFile);
const DEFAULT_MODEL = "gemini-4-neon-low";
const TEXT_ONLY_FLAGS = [
  "--no-server", "--mode", "plan", "--settings", JSON.stringify({
    permissions: { deny: ["read_file(*)", "write_file(*)", "command(*)", "mcp(*)"] }
  })
];

function parseAgyStructuredOutput(stdout) {
  const envelope = JSON.parse(stdout);
  if (envelope.status !== "SUCCESS") throw new Error("Gemini 未返回结果。");
  return envelope.structured_output ?? JSON.parse(envelope.response);
}

async function runAgyPrint({
  prompt, model = DEFAULT_MODEL, schema, binary, flags = [], allowShellLauncher = false,
  execFileImpl = execFileAsync, timeoutMs = 110_000, printTimeout = "90s"
}) {
  const bin = binary || findAgyBinary();
  if (!bin || (!allowShellLauncher && /\.(cmd|bat)$/i.test(bin))) {
    throw Object.assign(new Error(AGY_INSTALL_HINT), { code: "CLI_NOT_INSTALLED" });
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ezviz-agy-"));
  const schemaPath = path.join(tempDir, "response-schema.json");
  try {
    fs.writeFileSync(schemaPath, JSON.stringify(schema), "utf8");
    const args = [
      "--model", model || DEFAULT_MODEL, "--disable-slash-commands", "--output-format", "json",
      "--json-schema", schemaPath, "--print-timeout", printTimeout,
      ...flags, "--print", prompt
    ];
    const { stdout } = await execFileImpl(bin, args, {
      cwd: tempDir,
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      shell: allowShellLauncher && /\.(cmd|bat)$/i.test(bin)
    });
    return stdout;
  } finally {
    fs.rmSync(schemaPath, { force: true });
    try { fs.rmdirSync(tempDir); } catch { /* The CLI may have created its own files. */ }
  }
}

module.exports = { DEFAULT_MODEL, TEXT_ONLY_FLAGS, parseAgyStructuredOutput, runAgyPrint };
