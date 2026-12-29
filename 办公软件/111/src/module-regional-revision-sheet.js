(() => {
  const form = document.getElementById("regionalRevisionForm");
  if (!form) return;
  const previewButton = form.querySelector('button[type="submit"]');
  const saveButton = document.getElementById("regionalRevisionSave");
  const authorizeButton = document.getElementById("regionalRevisionAuthorize");
  const status = document.getElementById("regionalRevisionStatus");
  const details = document.getElementById("regionalRevisionPreview");
  const target = document.getElementById("regionalRevisionTarget");
  const sites = document.getElementById("regionalRevisionSites");
  const failedSites = document.getElementById("regionalRevisionFailedSites");
  const sheetLink = document.getElementById("regionalRevisionSheetLink");
  const appsScriptPanel = document.getElementById("regionalRevisionAppsScriptPanel");
  const appsScriptForm = document.getElementById("regionalRevisionAppsScriptForm");
  const appsScriptStatus = document.getElementById("regionalRevisionAppsScriptStatus");
  const defaultLink = sheetLink.href;
  let token = null;

  function setStatus(message, type = "") {
    status.textContent = message;
    status.className = "status" + (type ? ` ${type}` : "");
  }

  function clearPreview() {
    token = null;
    saveButton.disabled = true;
    details.hidden = true;
    sheetLink.href = defaultLink;
  }

  async function request(action, body) {
    const response = await fetch(`/api/regional-revision-sheet/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      authorizeButton.hidden = false;
      appsScriptPanel.open = true;
    }
    if (!response.ok || !data.ok) throw new Error(data.error || "区域修订表操作失败。");
    return data.result;
  }

  function setBusy(busy) {
    form.querySelectorAll("input").forEach((input) => { input.disabled = busy; });
    previewButton.disabled = busy;
    saveButton.disabled = busy || !token;
  }

  form.addEventListener("input", () => {
    clearPreview();
    setStatus("可填写日期，也可留空后在表格中填写。");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (previewButton.disabled) return;
    const fields = Object.fromEntries(new FormData(form));
    clearPreview();
    setBusy(true);
    setStatus("正在搜索官网并读取区域修订表…");
    try {
      const plan = await request("preview", fields);
      token = plan.token;
      authorizeButton.hidden = true;
      details.hidden = false;
      target.textContent = `${plan.exists ? "更新" : "新增"} ${plan.productName}，目标为 Total 第 ${plan.row} 行。`;
      sites.textContent = `K 列上线站点：${plan.sites || "无命中"}`;
      failedSites.hidden = !plan.failedSites.length;
      failedSites.textContent = `搜索失败站点：${plan.failedSites.join(", ")}。已有的失败站点会保留。`;
      sheetLink.href = plan.url;
      setStatus("预览已生成，请核对后写入。", plan.failedSites.length ? "warn" : "ok");
    } catch (error) {
      setStatus(error.message, "warn");
    } finally {
      setBusy(false);
    }
  });

  saveButton.addEventListener("click", async () => {
    if (!token || saveButton.disabled) return;
    setBusy(true);
    setStatus("正在写入并核对 Google 表格…");
    try {
      const saved = await request("submit", { token });
      token = null;
      sheetLink.href = saved.url;
      setStatus(`已写入并核对 Total 第 ${saved.row} 行。`, "ok");
    } catch (error) {
      clearPreview();
      setStatus(error.message, "warn");
    } finally {
      setBusy(false);
    }
  });

  authorizeButton.addEventListener("click", async () => {
    const popup = window.open("", "googleOAuth", "width=620,height=760");
    if (!popup) {
      setStatus("请允许此页面弹出 Google 授权窗口。", "warn");
      return;
    }
    authorizeButton.disabled = true;
    try {
      const response = await fetch("/api/ga4/oauth/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "sheets" })
      });
      const data = await response.json();
      if (!response.ok || !data.result?.authUrl) throw new Error(data.error || "无法打开 Google 授权窗口。");
      popup.location = data.result.authUrl;
      setStatus("请在弹出的窗口中完成 Google 授权，再重新预览。");
    } catch (error) {
      popup.close();
      setStatus(error.message, "warn");
    } finally {
      authorizeButton.disabled = false;
    }
  });

  appsScriptPanel.addEventListener("toggle", async () => {
    if (!appsScriptPanel.open || appsScriptStatus.textContent) return;
    try {
      const response = await fetch("/api/regional-revision-sheet/apps-script-status");
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "无法读取连接状态。");
      appsScriptStatus.textContent = data.result.configured ? "已配置 Apps Script 连接。" : "尚未配置 Apps Script 连接。";
    } catch (error) {
      appsScriptStatus.textContent = error.message;
    }
  });

  appsScriptForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = appsScriptForm.querySelector('button[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    appsScriptStatus.textContent = "正在验证 Apps Script 连接…";
    try {
      await request("apps-script", Object.fromEntries(new FormData(appsScriptForm)));
      appsScriptForm.reset();
      clearPreview();
      authorizeButton.hidden = true;
      appsScriptStatus.textContent = "Apps Script 已验证并保存。";
      setStatus("Apps Script 已连接，可以搜索站点并预览。", "ok");
    } catch (error) {
      appsScriptStatus.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
})();
