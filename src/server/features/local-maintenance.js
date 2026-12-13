const fs = require("node:fs/promises");
const path = require("node:path");

const day = 24 * 60 * 60 * 1000;

async function cleanExpiredFiles(root, now = Date.now()) {
  const cutoff = now - 7 * day;
  const uploads = path.join(root, "runtime_uploads");
  const folders = [root];
  try {
    if ((await fs.lstat(uploads)).isDirectory()) folders.push(uploads);
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("临时文件目录检查失败", error.code);
  }
  for (const folder of folders) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      try {
        if (folder === root) {
          if (entry.isFile() && /^server-.*\.log$/i.test(entry.name)
            && (await fs.lstat(file)).mtimeMs < cutoff) await fs.unlink(file);
          continue;
        }
        if (!entry.isDirectory() || !/^\d{13}$/.test(entry.name) || Number(entry.name) >= cutoff) continue;
        const info = await fs.lstat(file);
        if (!info.isDirectory() || info.mtimeMs >= cutoff) continue;
        const children = await fs.readdir(file, { withFileTypes: true });
        if (children.some(child => !child.isFile())) continue;
        for (const child of children) {
          const upload = path.join(file, child.name);
          const stat = await fs.lstat(upload);
          if (stat.isFile() && stat.mtimeMs < cutoff) await fs.unlink(upload);
        }
        if (!(await fs.readdir(file)).length) await fs.rmdir(file);
      } catch (error) {
        if (error.code !== "ENOENT") console.warn("临时文件清理失败", entry.name, error.code);
      }
    }
  }
}

function startCleanup(root) {
  const run = () => cleanExpiredFiles(root).catch(error => console.warn("清理失败", error.message));
  run();
  setInterval(run, day).unref();
}

module.exports = { cleanExpiredFiles, startCleanup };
