(function () {
  const form = document.getElementById("revisionDatasheetPanel");
  if (!form) return;
  const fileInput = document.getElementById("revisionDatasheetFile");
  const button = document.getElementById("revisionDatasheetUpload");
  const status = document.getElementById("revisionDatasheetStatus");
  const instructions = status.textContent;
  let uploadId;

  function showStatus(message, type) {
    status.textContent = message;
    status.className = "status" + (type ? " " + type : "");
  }

  function resetUpload() {
    uploadId = null;
    button.textContent = "上传并登录下载中心";
  }

  fileInput.addEventListener("change", () => {
    resetUpload();
    button.disabled = !fileInput.files.length;
    showStatus(instructions);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = fileInput.files[0];
    if (button.disabled || !file) return;
    if (!/\.(pdf|xls|xlsx)$/i.test(file.name) || !file.size || file.size > 25 * 1024 * 1024) {
      showStatus("请选择一份非空的 PDF、XLS 或 XLSX，最大 25 MiB。", "warn");
      return;
    }

    button.disabled = fileInput.disabled = true;
    try {
      if (!uploadId) {
        showStatus("正在上传 Datasheet…");
        const body = new FormData();
        body.append("file", file);
        const response = await fetch("/api/product-revision/datasheet-upload", { method: "POST", body });
        const data = await response.json();
        if (!response.ok || !data.result?.uploadId) throw new Error(data.error || "上传失败。");
        uploadId = data.result.uploadId;
      }

      showStatus("文件已暂存，正在登录下载中心…");
      const response = await fetch("/api/product-revision/datasheet-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        if (response.status === 404) resetUpload();
        throw new Error(data.error || "打开下载中心失败。");
      }
      button.textContent = "再次打开下载中心";
      showStatus(`已暂存 ${file.name}，并在专用浏览器打开下载中心。`, "ok");
    } catch (error) {
      if (uploadId) button.textContent = "重试登录下载中心";
      showStatus((uploadId ? "文件已暂存。" : "") + (error.message || "操作失败。"), "warn");
    } finally {
      button.disabled = fileInput.disabled = false;
    }
  });
})();
