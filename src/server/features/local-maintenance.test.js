const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { cleanExpiredFiles } = require("./local-maintenance");

test("cleanExpiredFiles cleans expired root server logs even when runtime_uploads does not exist", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ezviz-maint-"));
  try {
    const now = Date.now();
    const oldTime = new Date(now - 10 * 24 * 60 * 60 * 1000);
    const oldLog = path.join(root, "server-old.log");
    const freshLog = path.join(root, "server-new.log");
    await fs.writeFile(oldLog, "old");
    await fs.writeFile(freshLog, "new");
    await fs.utimes(oldLog, oldTime, oldTime);

    await cleanExpiredFiles(root, now);

    await assert.rejects(fs.access(oldLog));
    await fs.access(freshLog);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("cleanExpiredFiles removes expired 13-digit upload dirs and preserves recent ones", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ezviz-maint-uploads-"));
  try {
    const now = Date.now();
    const oldTs = now - 9 * 24 * 60 * 60 * 1000;
    const oldTime = new Date(oldTs);
    const uploads = path.join(root, "runtime_uploads");
    const oldDir = path.join(uploads, String(oldTs));
    const freshDir = path.join(uploads, String(now - 1000));
    await fs.mkdir(oldDir, { recursive: true });
    await fs.mkdir(freshDir, { recursive: true });
    const oldFile = path.join(oldDir, "temp.xlsx");
    const freshFile = path.join(freshDir, "keep.xlsx");
    await fs.writeFile(oldFile, "old");
    await fs.writeFile(freshFile, "keep");
    await fs.utimes(oldFile, oldTime, oldTime);
    await fs.utimes(oldDir, oldTime, oldTime);

    await cleanExpiredFiles(root, now);

    await assert.rejects(fs.access(oldDir));
    await fs.access(freshFile);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
