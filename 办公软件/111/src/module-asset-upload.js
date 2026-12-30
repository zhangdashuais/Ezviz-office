(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const files = byId("assetUploadFiles");
  const folder = byId("assetUploadFolder");
  const pickFiles = byId("assetPickFiles");
  const pickFolder = byId("assetPickFolder");
  const run = byId("assetUploadRunBtn");
  const retry = byId("assetRetryBtn");
  const stop = byId("assetStopBtn");
  const copy = byId("assetUploadCopyBtn");
  const clear = byId("assetUploadClearBtn");
  const status = byId("assetUploadStatus");
  const progress = byId("assetProgress");
  const queue = byId("assetQueue");
  const totals = byId("assetTotals");
  const failedOnly = byId("assetFailedOnly");
  const list = byId("assetList");
  const report = byId("assetReport");
  const output = byId("assetUploadOutput");
  if (!queue) return;

  const { supportedImage, uploadImage } = window.EzvizAssetUpload;
  const initialMessage = status.textContent;
  const entries = new Map();
  let busy = false;
  let stopping = false;

  function setStatus(message, type = "") {
    status.textContent = message;
    status.className = ("status " + type).trim();
  }

  function sizeLabel(size) {
    if (size < 1024) return size + " B";
    if (size < 1024 ** 2) return (size / 1024).toFixed(1) + " KB";
    return (size / 1024 ** 2).toFixed(1) + " MB";
  }

  function updateRow(entry) {
    const { row, state, file, url, error } = entry;
    const labels = { waiting: "待上传", active: "上传中", success: "已完成", failed: "失败" };
    row.dataset.state = state;
    row.querySelector("small").textContent = url || error || sizeLabel(file.size);
    row.querySelector("span").textContent = labels[state];
    const action = row.querySelector("button");
    action.textContent = url ? "复制" : "移除";
    action.setAttribute("aria-label", action.textContent + " " + entry.name);
  }

  function refresh() {
    const all = [...entries.values()];
    const success = all.filter(item => item.state === "success");
    const failed = all.filter(item => item.state === "failed");
    const waiting = all.length - success.length - failed.length;
    const size = all.reduce((sum, item) => sum + item.file.size, 0);
    totals.textContent = [
      all.length + " 个文件 · " + sizeLabel(size),
      waiting && "待上传 " + waiting,
      success.length && "成功 " + success.length,
      failed.length && "失败 " + failed.length
    ].filter(Boolean).join("　");
    queue.hidden = !all.length;
    failedOnly.parentElement.hidden = !failed.length;
    if (!failed.length) failedOnly.checked = false;
    list.classList.toggle("asset-show-failed", failedOnly.checked);
    run.hidden = !waiting && all.length > 0;
    run.disabled = !waiting;
    run.textContent = waiting ? "上传 " + waiting + " 个文件" : "上传并生成地址";
    retry.hidden = !failed.length;
    retry.textContent = "重试失败项（" + failed.length + "）";
    copy.hidden = !success.length;
    copy.textContent = "复制全部地址（" + success.length + "）";
    clear.hidden = !all.length;
    output.value = all.filter(item => item.url || item.error).map(item =>
      item.name + "\n" + (item.url || "失败：" + item.error)
    ).join("\n\n");
    report.hidden = !output.value;
    if (report.hidden) report.open = false;
  }

  function appendFiles(input) {
    if (busy) return;
    let added = 0, invalid = 0, duplicates = 0;
    const rows = document.createDocumentFragment();
    for (const file of input.files) {
      if (!supportedImage.test(file.name) || !file.size) {
        invalid++;
        continue;
      }
      const name = file.webkitRelativePath || file.name;
      const key = [name, file.size, file.lastModified].join(":");
      if (entries.has(key)) {
        duplicates++;
        continue;
      }
      const row = document.createElement("li");
      row.innerHTML = '<div><strong></strong><small></small></div><span></span><button type="button"></button>';
      row.querySelector("strong").textContent = name;
      const entry = { name, file, row, state: "waiting" };
      entries.set(key, entry);
      row.querySelector("button").addEventListener("click", () => {
        if (busy) return;
        if (entry.url) return copyUrls([entry.url]);
        entries.delete(key);
        row.remove();
        refresh();
        setStatus(entries.size ? "已从清单移除 " + name : initialMessage);
      });
      updateRow(entry);
      rows.append(row);
      added++;
    }
    input.value = "";
    list.append(rows);
    failedOnly.checked = false;
    refresh();
    setStatus([
      "已添加 " + added + " 个文件",
      duplicates && "跳过 " + duplicates + " 个重复文件",
      invalid && "跳过 " + invalid + " 个空文件或不支持的格式"
    ].filter(Boolean).join("，") + "。", invalid ? "warn" : "");
  }

  function setBusy(active) {
    busy = active;
    if (active) stopping = false;
    for (const control of [pickFiles, pickFolder, run, retry, copy, clear]) {
      control.disabled = active;
    }
    failedOnly.parentElement.hidden = report.hidden = active;
    stop.hidden = progress.hidden = !active;
    stop.disabled = false;
    list.classList.toggle("asset-busy", active);
    list.classList.remove("asset-show-failed");
    failedOnly.checked = false;
  }

  async function upload(state) {
    if (busy) return;
    const batch = [...entries.values()].filter(item => item.state === state);
    if (!batch.length) return;
    setBusy(true);
    progress.max = batch.length;
    progress.value = 0;
    totals.textContent = "本次上传 " + batch.length + " 个文件";
    let successful = 0;
    for (const [index, entry] of batch.entries()) {
      if (stopping) break;
      stop.hidden = index === batch.length - 1;
      setStatus("正在上传 " + (index + 1) + "/" + batch.length + " · " + entry.name);
      entry.error = "";
      entry.state = "active";
      updateRow(entry);
      try {
        entry.url = await uploadImage(entry.file);
        entry.state = "success";
        successful++;
      } catch (error) {
        entry.state = "failed";
        entry.error = error?.message || String(error) || "上传失败";
      }
      updateRow(entry);
      progress.value = index + 1;
    }
    const failed = progress.value - successful;
    setBusy(false);
    refresh();
    setStatus([
      stopping ? "已停止" : "本次上传完成",
      "成功 " + successful + " 个",
      failed && "失败 " + failed + " 个，可单独重试",
      (batch.length - progress.value) && "未处理 " + (batch.length - progress.value) + " 个"
    ].filter(Boolean).join("，") + "。", failed || stopping ? "warn" : "ok");
  }

  async function copyUrls(urls) {
    if (!urls.length) return;
    const text = urls.join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.style.cssText = "position:fixed;left:-9999px;top:0";
      const previous = document.activeElement;
      document.body.append(helper);
      helper.select();
      try {
        if (!document.execCommand("copy")) throw new Error();
      } catch {
        report.open = true;
        setStatus("复制受限，请从完整上传结果中手动复制地址。", "warn");
        return;
      } finally {
        helper.remove();
        previous?.focus({ preventScroll: true });
      }
    }
    setStatus("已复制 " + urls.length + " 个地址。", "ok");
  }

  pickFiles.addEventListener("click", () => files.click());
  pickFolder.addEventListener("click", () => folder.click());
  for (const input of [files, folder]) input.addEventListener("change", () => appendFiles(input));
  run.addEventListener("click", () => upload("waiting"));
  retry.addEventListener("click", () => upload("failed"));
  failedOnly.addEventListener("change", () => list.classList.toggle("asset-show-failed", failedOnly.checked));
  stop.addEventListener("click", () => {
    stopping = true;
    stop.disabled = true;
    setStatus("正在等待当前文件上传结束，其余文件将保留在清单中。");
  });
  copy.addEventListener("click", () => copyUrls([...entries.values()].map(item => item.url).filter(Boolean)));
  clear.addEventListener("click", () => {
    entries.clear();
    list.replaceChildren();
    refresh();
    setStatus(initialMessage);
    pickFiles.focus();
  });
})();
