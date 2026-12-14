(function () {
  const $ = (id) => document.getElementById(id);
  const runBtn = $("launchingPlanRunBtn");
  const downloadBtn = $("launchingPlanDownloadBtn");
  const sheetFilter = $("launchingPlanSheetFilter");
  const statusEl = $("launchingPlanStatus");
  const summaryEl = $("launchingPlanSummary");
  const tableWrap = $("launchingPlanTableWrap");
  const sheetsWrap = $("launchingPlanSheetsWrap");
  const sheetLink = $("launchingPlanSheetLink");
  const alertBadge = $("monitorAlertBadge");
  if (!runBtn || !statusEl || !summaryEl || !tableWrap) return;

  let currentMonitor = null;
  let pollTimer = null;
  let statusLoading = false;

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

  function setStatus(message, type) {
    statusEl.textContent = message;
    statusEl.classList.remove("ok", "warn");
    if (type) statusEl.classList.add(type);
  }

  function updateBadge(issueCount) {
    if (!alertBadge) return;
    const count = Number(issueCount) || 0;
    alertBadge.hidden = count <= 0;
    alertBadge.textContent = String(count);
    alertBadge.title = count > 0 ? `上线计划表发现 ${count} 条待上线异常` : "";
  }

  function renderFilterOptions(result) {
    if (!sheetFilter) return;
    const prev = sheetFilter.value || "all";
    const affected = result?.affectedSheets || [];
    const options = [
      `<option value="all">全部异常（${result?.issueCount || 0}）</option>`,
      ...affected.map((name) => {
        const count = (result.issues || []).filter((item) => item.sheetTitle === name).length;
        return `<option value="${escapeHtml(name)}">${escapeHtml(name)}（${count}）</option>`;
      })
    ];
    sheetFilter.innerHTML = options.join("");
    sheetFilter.value = [...sheetFilter.options].some((opt) => opt.value === prev) ? prev : "all";
    sheetFilter.disabled = !affected.length;
  }

  function renderIssuesTable(result) {
    if (!result) {
      tableWrap.innerHTML = '<div class="monitor-placeholder">尚未执行监测，点击“立即监测”读取表格并检查异常。</div>';
      return;
    }
    const filterValue = sheetFilter?.value || "all";
    const allIssues = result.issues || [];
    const filtered = filterValue === "all"
      ? allIssues
      : allIssues.filter((item) => item.sheetTitle === filterValue);

    if (!allIssues.length) {
      tableWrap.innerHTML = '<div class="monitor-ok-box">本次监测未发现异常：所有已返还翻译且计划上市的产品均已上线。</div>';
      return;
    }
    if (!filtered.length) {
      tableWrap.innerHTML = '<div class="monitor-placeholder">当前筛选条件下无异常记录。</div>';
      return;
    }

    const rowsHtml = filtered.map((item) => `
      <tr>
        <td><span class="diff-badge is-error">${escapeHtml(item.sheetTitle)}</span></td>
        <td>${escapeHtml(item.rowNumber)}</td>
        <td><strong>${escapeHtml(item.product)}</strong></td>
        <td>${item.launchTimeBlank ? '<span class="monitor-muted">（未填写）</span>' : escapeHtml(item.launchTime)}</td>
        <td><span class="diff-badge is-ok">${escapeHtml(item.translationReturned)}</span></td>
        <td><span class="diff-badge is-warn">${escapeHtml(item.pageStatusDisplay || item.pageStatus || "未上线")}</span></td>
        <td><a class="monitor-row-link" href="${escapeHtml(item.sheetUrl)}" target="_blank" rel="noopener noreferrer">定位该行 ↗</a></td>
      </tr>
    `).join("");

    tableWrap.innerHTML = `
      <div class="monitor-table-scroll">
        <table class="monitor-table">
          <thead>
            <tr>
              <th>区域</th>
              <th>行号</th>
              <th>产品名称</th>
              <th>Launch / Delivery time</th>
              <th>Translation Returned</th>
              <th>Page Status</th>
              <th>定位</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderScannedSheets(result) {
    if (!sheetsWrap) return;
    const sheets = result?.scannedSheets || [];
    if (!sheets.length) {
      sheetsWrap.innerHTML = "";
      return;
    }
    const items = sheets.map((sheet) => {
      const cls = sheet.issueCount > 0 ? "is-error" : "is-muted";
      return `<a class="diff-chip ${cls} monitor-sheet-chip" href="${escapeHtml(sheet.sheetUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(sheet.sheetTitle)}：${sheet.issueCount > 0 ? `${sheet.issueCount} 异常` : "正常"}（${sheet.rowCount}行）</a>`;
    }).join("");
    sheetsWrap.innerHTML = `
      <details class="monitor-sheets-details">
        <summary>查看已扫描的 ${sheets.length} 个区域工作表明细</summary>
        <div class="monitor-sheets-grid">${items}</div>
      </details>
    `;
  }

  function renderMonitor(monitor) {
    currentMonitor = monitor;
    if (!monitor) return;
    if (sheetLink && monitor.spreadsheetUrl) sheetLink.href = monitor.spreadsheetUrl;
    if (downloadBtn) downloadBtn.disabled = !monitor.lastReportPath;

    const result = monitor.lastResult;
    const issueCount = result ? Number(result.issueCount || 0) : 0;
    updateBadge(issueCount);

    const sourceLabel = monitor.lastSource === "schedule"
      ? "每周定时自动"
      : monitor.lastSource === "manual"
        ? "手动触发"
        : "";
    const chips = [
      `<span class="diff-chip is-muted">周期：每 ${escapeHtml(monitor.intervalDays || 7)} 天自动监测</span>`,
      `<span class="diff-chip is-muted">上次更新：${escapeHtml(formatTime(monitor.lastFinishedAt))}${sourceLabel ? `（${sourceLabel}）` : ""}</span>`,
      `<span class="diff-chip is-muted">下次自动监测：${escapeHtml(formatTime(monitor.nextRunAt))}</span>`
    ];
    if (result) {
      chips.push(`<span class="diff-chip is-muted">已扫描区域：${escapeHtml(result.totalSheets)} 个</span>`);
      chips.push(`<span class="diff-chip ${issueCount > 0 ? "is-error" : "is-ok"}">异常数：${escapeHtml(issueCount)} 条</span>`);
    }
    summaryEl.innerHTML = chips.join("");

    if (!monitor.googleConnected || !monitor.sheetsConnected) {
      setStatus("Google Sheets 尚未授权连接，请先前往“GA4 / GSC 数据连接”完成 Google OAuth 授权。", "warn");
    } else if (monitor.running) {
      setStatus("正在读取 Google 表格并监测各区域上线状态...");
    } else if (monitor.lastStatus === "failed") {
      setStatus(`上次监测失败：${monitor.lastError || "未知错误"}`, "warn");
    } else if (result) {
      if (issueCount > 0) {
        setStatus(`监测完成：发现 ${issueCount} 条异常记录（涉及区域：${(result.affectedSheets || []).join("、")}）。`, "warn");
      } else {
        setStatus(`监测完成：已扫描 ${result.totalSheets} 个区域共 ${result.totalRowsChecked} 行，未发现异常。`, "ok");
      }
    } else {
      setStatus("定时监测已启用（每周一次），可点击“立即监测”马上检查当前表格状态。");
    }

    renderFilterOptions(result);
    renderIssuesTable(result);
    renderScannedSheets(result);
  }

  function scheduleNextPoll(monitor) {
    if (pollTimer) window.clearTimeout(pollTimer);
    const delayMs = monitor?.running ? 3000 : 60000;
    pollTimer = window.setTimeout(() => {
      if (!document.hidden) loadStatus({ silent: true });
      else scheduleNextPoll(currentMonitor);
    }, delayMs);
  }

  async function loadStatus(options = {}) {
    if (statusLoading) return;
    statusLoading = true;
    try {
      const response = await fetch("/api/monitor/launching-plan/status", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "读取监测状态失败");
      renderMonitor(payload.monitor);
      scheduleNextPoll(payload.monitor);
    } catch (error) {
      if (!options.silent) {
        setStatus(`读取上线计划表监测状态失败：${error?.message || String(error)}`, "warn");
      }
      scheduleNextPoll(currentMonitor);
    } finally {
      statusLoading = false;
    }
  }

  runBtn.addEventListener("click", async () => {
    runBtn.disabled = true;
    setStatus("正在读取 Google 表格全部区域工作表，请稍候...");
    try {
      const response = await fetch("/api/monitor/launching-plan/run", { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (payload.monitor) renderMonitor(payload.monitor);
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || `监测请求失败 (${response.status})`);
      }
    } catch (error) {
      setStatus(`监测失败：${error?.message || String(error)}`, "warn");
    } finally {
      runBtn.disabled = false;
    }
  });

  if (downloadBtn) {
    downloadBtn.addEventListener("click", () => {
      if (!currentMonitor?.lastReportPath) return;
      window.location.href = "/api/monitor/launching-plan/report";
    });
  }

  if (sheetFilter) {
    sheetFilter.addEventListener("change", () => {
      renderIssuesTable(currentMonitor?.lastResult || null);
    });
  }

  document.getElementById("monitor")?.addEventListener("click", () => {
    loadStatus();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadStatus({ silent: true });
  });

  loadStatus();
})();
