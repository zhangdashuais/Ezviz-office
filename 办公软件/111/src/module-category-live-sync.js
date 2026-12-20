(function () {
  const $ = (id) => document.getElementById(id);
  const previewBtn = $("categoryLiveSyncPreviewBtn");
  const planBtn = $("launchingPlanRunBtn");
  let planRunning = false;
  const downloadBtn = $("categoryLiveSyncDownloadBtn");
  const authBtn = $("categoryLiveSyncAuthBtn");
  const clientFileInput = $("categoryLiveSyncClientFile");
  const authHintEl = $("categoryLiveSyncAuthHint");
  const copyScriptBtn = $("categoryLiveSyncCopyScriptBtn");
  const genSecretBtn = $("categoryLiveSyncGenSecretBtn");
  const webhookUrlInput = $("categoryLiveSyncWebhookUrl");
  const webhookSecretInput = $("categoryLiveSyncWebhookSecret");
  const saveWebhookBtn = $("categoryLiveSyncSaveWebhookBtn");
  const statusEl = $("categoryLiveSyncStatus");
  const summaryEl = $("categoryLiveSyncSummary");
  const tableWrap = $("categoryLiveSyncTableWrap");
  const sitesWrap = $("categoryLiveSyncSitesWrap");
  if (!previewBtn || !planBtn || !statusEl || !summaryEl || !tableWrap) return;

  let currentSync = null;
  let pollTimer = null;
  let authPollTimer = null;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(iso) {
    if (!iso) return "尚未执行";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso);
    return date.toLocaleString();
  }

  function actionLabel(action) {
    const map = {
      "written-verified": "已写入 Live（已回读）",
      "write-verify-failed": "写入待复核",
      "pending-live": "待写入 Live",
      "missing-in-tab": "分表缺失该产品行",
      "skipped-formula": "跳过（含公式）",
      "skipped-existing": "跳过（已有非空值）"
    };
    return map[action] || action || "";
  }

  function showAuthHint(html) {
    if (!authHintEl) return;
    authHintEl.innerHTML = html;
    authHintEl.hidden = !html;
  }

  function updateAuthButton(sync) {
    if (!authBtn) return;
    if (sync?.writeChannel === "service-account" || (sync?.serviceAccountConfigured && !sync?.webhookConfigured && sync?.authMode === "service-account")) {
      authBtn.textContent = "服务账号已就绪（或切换 OAuth）";
    } else if (sync?.sheetsConnected) {
      authBtn.textContent = "已连接 Google（重新授权）";
    } else if (sync?.oauthConfigured) {
      authBtn.textContent = "连接 Google 授权";
    } else {
      authBtn.textContent = "连接 Google 授权（先选 JSON）";
    }
  }

  function renderSummary(sync) {
    const result = sync?.lastResult;
    const stats = result?.stats || {};
    const authText = sync?.webhookConfigured
      ? "Apps Script Web App 已连接（免 OAuth，自动写入 Live）"
      : (sync?.writeChannel === "service-account"
        ? `Google 服务账号已连接（${sync.serviceAccountEmail || ""}，免登录自动写入）`
        : (sync?.sheetsConnected
          ? "Google OAuth Sheets API 已授权（自动写入 Live）"
          : (sync?.oauthConfigured
            ? "未连接（已配置 OAuth 客户端，或改用 Apps Script 免 OAuth）"
            : "未配置写入通道（只读预览可用；写入可配 Apps Script 或 OAuth）")));
    const chips = [
      `写入通道：${authText}`,
      `调度周期：每 ${sync?.intervalDays || 7} 天`,
      sync?.enabled ? `下次巡查：${formatTime(sync.nextRunAt)}` : "Live 联动已关闭",
      result ? `产品数：${stats.productCount || 0}` : "",
      result ? `待写入 Live：${stats.pendingWriteCount || 0}` : "",
      result ? `已写入并核验：${stats.writtenVerifiedCount || 0}` : "",
      result ? `原已 Live：${stats.alreadyLiveCount || 0}` : "",
      result ? `跳过（非空/公式）：${(stats.skippedExistingCount || 0) + (stats.skippedFormulaCount || 0)}` : "",
      result ? `分表缺失行：${stats.missingInTabCount || 0}` : ""
    ].filter(Boolean);
    summaryEl.innerHTML = chips.map((item) => `<span class="diff-chip">${escapeHtml(item)}</span>`).join("");
  }

  function renderActions(result) {
    const actions = result?.actions || [];
    if (!result) {
      tableWrap.innerHTML = "";
      return;
    }
    if (!actions.length) {
      tableWrap.innerHTML = `<div class="monitor-placeholder">本次巡查没有待写入 Live、跳过或分表缺失的记录。</div>`;
      return;
    }
    const rows = actions.map((item) => {
      const linkHtml = item.productUrl
        ? `<a href="${escapeHtml(item.productUrl)}" target="_blank" rel="noopener noreferrer">查看产品 ↗</a>`
        : "-";
      return `<tr>
        <td>${escapeHtml((item.siteCode || "").toUpperCase())}</td>
        <td>${escapeHtml(item.sheetTitle || "")}</td>
        <td><code>${escapeHtml(item.cell || "-")}</code></td>
        <td>${escapeHtml(item.productName || "")}</td>
        <td>${escapeHtml(item.matchedName || "")}</td>
        <td>${escapeHtml(actionLabel(item.action))}</td>
        <td>${escapeHtml(item.reason || "")}</td>
        <td>${linkHtml}</td>
      </tr>`;
    }).join("");
    const truncated = (result.totalActions || actions.length) > actions.length
      ? `<p class="desc" style="margin-top: 8px;">页面仅显示前 ${actions.length} 条（共 ${result.totalActions} 条），完整明细请下载 Excel 报告。</p>`
      : "";
    tableWrap.innerHTML = `
      <div class="table-wrap" style="margin-top: 12px;">
        <table class="data-table">
          <thead>
            <tr>
              <th>站点</th>
              <th>工作表</th>
              <th>单元格</th>
              <th>产品名称</th>
              <th>分类页命中名</th>
              <th>动作状态</th>
              <th>说明</th>
              <th>链接</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>${truncated}`;
  }

  function renderSites(result) {
    if (!sitesWrap) return;
    const list = result?.siteResults || [];
    if (!list.length) {
      sitesWrap.innerHTML = "";
      return;
    }
    const failed = list.filter((item) => item.status !== "ok");
    if (!failed.length) {
      sitesWrap.innerHTML = `<p class="desc" style="margin-top: 10px;">本次共巡查 ${list.length} 个站点，全部抓取正常。</p>`;
      return;
    }
    const rows = failed.map((item) => `<tr>
      <td>${escapeHtml((item.site?.siteCode || "").toUpperCase())}</td>
      <td>${escapeHtml(item.site?.name || "")}</td>
      <td>${escapeHtml(item.status)}</td>
      <td>${escapeHtml(item.error || "")}</td>
    </tr>`).join("");
    sitesWrap.innerHTML = `
      <p class="desc" style="margin-top: 10px;">以下 ${failed.length}/${list.length} 个站点抓取异常，已跳过避免误标：</p>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>站点</th><th>名称</th><th>状态</th><th>原因</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  function render(sync) {
    currentSync = sync;
    const busy = Boolean(sync?.running);
    previewBtn.disabled = busy || planRunning;
    planBtn.disabled = busy || planRunning;
    if (downloadBtn) downloadBtn.disabled = !sync?.lastReportPath;
    if (webhookUrlInput && sync?.webhookUrl && !webhookUrlInput.value) {
      webhookUrlInput.value = sync.webhookUrl;
    }
    updateAuthButton(sync);

    if (sync?.sheetsConnected && authPollTimer) {
      stopAuthPolling();
      showAuthHint("");
    }

    if (busy) {
      statusEl.textContent = "正在巡查 EZVIZ 各站点分类页并比对 Product Status 表格...";
      startPolling();
    } else {
      stopPolling();
      if (sync?.lastStatus === "failed") {
        statusEl.textContent = `最近一次巡查失败（${formatTime(sync.lastFinishedAt)}）：${sync.lastError || "未知错误"}`;
      } else if (sync?.lastResult) {
        statusEl.textContent = `最近一次巡查完成（${formatTime(sync.lastFinishedAt)}）：${sync.lastWriteNote || ""}`;
      } else if (sync?.webhookConfigured) {
        statusEl.textContent = `已连接 Google Apps Script Web App（免 OAuth），等待首次巡查（下次自动执行：${formatTime(sync.nextRunAt)}）。`;
      } else if (sync?.writeChannel === "service-account") {
        statusEl.textContent = `已通过 Google 服务账号（${sync.serviceAccountEmail || ""}）自动鉴权（免登录、不过期），下次自动巡查：${formatTime(sync.nextRunAt)}。如写表报 403，请将该邮箱添加为表格「编辑者」。`;
      } else if (sync?.sheetsConnected) {
        statusEl.textContent = `已连接 Google Sheets OAuth 授权，等待首次巡查（下次自动执行：${formatTime(sync.nextRunAt)}）。`;
      } else if (sync?.oauthConfigured) {
        statusEl.textContent = "已配置 Google OAuth 客户端。可点击“连接 Google 授权”，或展开下方配置 Apps Script Web App（免 OAuth）。";
      } else {
        statusEl.textContent = "当前未配置写入通道（“仅巡查预览”无需任何授权）。推荐展开下方配置 Apps Script Web App 免 OAuth 自动写表，或点击“连接 Google 授权”。";
      }
    }

    renderSummary(sync);
    renderActions(sync?.lastResult);
    renderSites(sync?.lastResult);
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(() => {
      loadStatus().catch(() => {});
    }, 5000);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startAuthPolling() {
    stopAuthPolling();
    let tries = 0;
    authPollTimer = setInterval(() => {
      tries += 1;
      loadStatus().catch(() => {});
      if (tries >= 90) stopAuthPolling();
    }, 2000);
  }

  function stopAuthPolling() {
    if (authPollTimer) {
      clearInterval(authPollTimer);
      authPollTimer = null;
    }
  }

  async function loadStatus() {
    const response = await fetch("/api/monitor/category-live-sync/status");
    const data = await response.json();
    if (data?.ok && data.sync) render(data.sync);
  }

  async function startGoogleAuth(existingPopup) {
    if (authBtn) authBtn.disabled = true;
    statusEl.textContent = "正在生成 Google 授权链接...";
    try {
      const response = await fetch("/api/ga4/oauth/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose: "sheets" })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok || !data?.result?.authUrl) {
        if (existingPopup && !existingPopup.closed) existingPopup.close();
        throw new Error(data?.error || `HTTP ${response.status}`);
      }
      const authUrl = data.result.authUrl;
      if (existingPopup && !existingPopup.closed) {
        existingPopup.location = authUrl;
        showAuthHint(`请在弹出的 Google 窗口完成授权。如窗口未出现，<a href="${escapeHtml(authUrl)}" target="_blank" rel="noopener noreferrer">点此打开 Google 授权页面 ↗</a>。`);
      } else {
        const opened = window.open(authUrl, "googleOAuth", "width=620,height=760");
        if (opened) {
          showAuthHint(`请在弹出的 Google 窗口完成授权。如窗口被拦截，<a href="${escapeHtml(authUrl)}" target="_blank" rel="noopener noreferrer">点此打开 Google 授权页面 ↗</a>。`);
        } else {
          showAuthHint(`浏览器拦截了弹窗，请 <a href="${escapeHtml(authUrl)}" target="_blank" rel="noopener noreferrer">点此打开 Google 授权页面 ↗</a> 完成授权。`);
        }
      }
      statusEl.textContent = "等待你在 Google 窗口中完成授权...";
      startAuthPolling();
    } catch (error) {
      statusEl.textContent = `发起 Google 授权失败：${error?.message || error}`;
    } finally {
      if (authBtn) authBtn.disabled = false;
    }
  }

  async function handleClientJsonSelected(file) {
    if (!file) return;
    statusEl.textContent = "正在保存本机 Google OAuth 客户端 JSON...";
    try {
      const text = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error("所选文件不是合法的 JSON。");
      }
      const response = await fetch("/api/ga4/oauth/client", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client: parsed })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || `保存失败（HTTP ${response.status}）`);
      }
      await loadStatus().catch(() => {});
      await startGoogleAuth(null);
    } catch (error) {
      statusEl.textContent = `保存 OAuth JSON 失败：${error?.message || error}`;
      showAuthHint(`请选择从 Google Cloud Console 下载的 OAuth <strong>桌面应用</strong>客户端 JSON（含 <code>installed.client_id</code> 和 <code>client_secret</code>）。`);
    } finally {
      if (clientFileInput) clientFileInput.value = "";
    }
  }

  async function trigger(endpoint, buttonLabel) {
    previewBtn.disabled = true;
    planBtn.disabled = true;
    statusEl.textContent = `${buttonLabel}已启动，正在读取表格并抓取各站点分类页...`;
    try {
      const response = await fetch(endpoint, { method: "POST" });
      const data = await response.json();
      if (data?.sync) render(data.sync);
      if (!response.ok || !data?.ok) {
        statusEl.textContent = `执行失败：${data?.error || `HTTP ${response.status}`}`;
      }
    } catch (error) {
      statusEl.textContent = `请求失败：${error?.message || error}`;
      previewBtn.disabled = planRunning;
      planBtn.disabled = planRunning;
    }
  }

  previewBtn.addEventListener("click", () => trigger("/api/monitor/category-live-sync/preview", "只读预览"));
  window.addEventListener("launching-plan-progress", (event) => {
    planRunning = event.detail.running;
    previewBtn.disabled = planRunning || Boolean(currentSync?.running);
    if (planRunning) {
      planBtn.disabled = true;
    } else {
      loadStatus().catch(() => {});
    }
  });
  if (downloadBtn) {
    downloadBtn.addEventListener("click", () => {
      if (!currentSync?.lastReportPath) return;
      window.location.href = "/api/monitor/category-live-sync/report";
    });
  }
  if (authBtn) {
    authBtn.addEventListener("click", () => {
      if (currentSync?.oauthConfigured) {
        const popup = window.open("about:blank", "googleOAuth", "width=620,height=760");
        startGoogleAuth(popup);
      } else if (clientFileInput) {
        showAuthHint("首次使用需选择本机 Google OAuth <strong>桌面应用</strong>客户端 JSON（仅保存在 <code>credentials/ga4-oauth-client.json</code>，不会提交 Git），选完即自动打开 Google 授权页。");
        clientFileInput.click();
      } else {
        showAuthHint(`请将 Google OAuth 桌面客户端 JSON 放入 <code>credentials/ga4-oauth-client.json</code> 后再点击授权，或前往 <a href="google-data.html">GA4 / GSC 页面 ↗</a>。`);
      }
    });
  }
  if (clientFileInput) {
    clientFileInput.addEventListener("change", () => {
      const file = clientFileInput.files?.[0];
      if (file) handleClientJsonSelected(file);
    });
  }
  if (copyScriptBtn) {
    copyScriptBtn.addEventListener("click", async () => {
      try {
        const response = await fetch("/api/monitor/category-live-sync/script");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const code = await response.text();
        await navigator.clipboard.writeText(code);
        statusEl.textContent = "已复制 Apps Script 代码到剪贴板，请粘贴到 Google 表格 → 扩展程序 → Apps Script 的 Code.gs。";
      } catch (error) {
        statusEl.textContent = `复制失败：${error?.message || error}（可直接查看 scripts/google-apps-script-live-sync.gs）`;
      }
    });
  }
  if (genSecretBtn && webhookSecretInput) {
    genSecretBtn.addEventListener("click", () => {
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      webhookSecretInput.type = "text";
      webhookSecretInput.value = token;
      navigator.clipboard?.writeText(token).catch(() => {});
      statusEl.textContent = "已生成随机密钥并填入输入框（已尝试复制）。请同步填入 Apps Script 的脚本属性 LIVE_SYNC_SECRET。";
    });
  }
  if (saveWebhookBtn && webhookUrlInput && webhookSecretInput) {
    saveWebhookBtn.addEventListener("click", async () => {
      saveWebhookBtn.disabled = true;
      statusEl.textContent = "正在验证并保存 Apps Script Web App 连接...";
      try {
        const response = await fetch("/api/monitor/category-live-sync/webhook", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            webhookUrl: webhookUrlInput.value.trim(),
            webhookSecret: webhookSecretInput.value.trim()
          })
        });
        const data = await response.json().catch(() => ({}));
        if (data?.sync) render(data.sync);
        if (!response.ok || !data?.ok) {
          throw new Error(data?.error || `HTTP ${response.status}`);
        }
        webhookSecretInput.type = "password";
        statusEl.textContent = data.configured
          ? `Apps Script Web App 连接成功（表格：${data.ping?.title || "已验证"}），之后每周将免 OAuth 自动标记 Live。`
          : "已清除 Apps Script Web App 配置。";
      } catch (error) {
        statusEl.textContent = `Apps Script 连接失败：${error?.message || error}`;
      } finally {
        saveWebhookBtn.disabled = false;
      }
    });
  }

  window.addEventListener("message", (event) => {
    if (event.origin === location.origin && event.data?.type === "ga4-connected") {
      stopAuthPolling();
      showAuthHint("");
      loadStatus().catch(() => {});
    }
  });

  loadStatus().catch((error) => {
    statusEl.textContent = `读取分类页 Live 巡查状态失败：${error?.message || error}`;
  });
})();
