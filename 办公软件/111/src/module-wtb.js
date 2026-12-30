(function () {
  const serviceBase = location.origin && location.origin !== "null" ? location.origin : "http://localhost:3217";
  const el = {
    wtbSiteSelect: document.getElementById("wtbSiteSelect"),
    wtbStatus: document.getElementById("wtbStatus"),
    wtbOutput: document.getElementById("wtbOutput"),
    wtbShopUsername: document.getElementById("wtbShopUsernameInput"),
    wtbShopPassword: document.getElementById("wtbShopPasswordInput"),
    wtbProductName: document.getElementById("wtbProductNameInput"),
    wtbPlatform: document.getElementById("wtbPlatformInput"),
    wtbUrl: document.getElementById("wtbUrlInput"),
    wtbExcel: document.getElementById("wtbExcelInput"),
    wtbBuildPlan: document.getElementById("wtbBuildPlanBtn"),
    wtbSubmit: document.getElementById("wtbSubmitBtn")
  };

  if (!el.wtbSiteSelect || !el.wtbOutput || !el.wtbBuildPlan || !el.wtbSubmit) return;

  let sites = [];

  function setWtbStatus(message, type) {
    if (!el.wtbStatus) return;
    el.wtbStatus.textContent = message;
    el.wtbStatus.className = "status" + (type ? " " + type : "");
  }

  function writeWtbOutput(value) {
    el.wtbOutput.value = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    el.wtbOutput.scrollTop = 0;
  }

  function revealWtbOutput() {
    if (el.wtbStatus) el.wtbStatus.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function selectedWtbSiteCode() {
    return el.wtbSiteSelect ? el.wtbSiteSelect.value : "";
  }

  function renderWtbSites() {
    if (!sites.length) {
      el.wtbSiteSelect.innerHTML = '<option value="">没有读取到站点</option>';
      return;
    }
    const enabledSites = sites.filter((site) => site.enabled !== false);
    el.wtbSiteSelect.innerHTML = "";
    enabledSites.forEach((site) => {
      const option = document.createElement("option");
      option.value = site.siteCode;
      option.textContent = site.name + " (" + site.siteCode + ")";
      el.wtbSiteSelect.appendChild(option);
    });
    if (enabledSites.some((site) => site.siteCode === "hq")) el.wtbSiteSelect.value = "hq";
  }

  async function loadSites() {
    setWtbStatus("正在加载站点配置...");
    try {
      const response = await fetch(serviceBase + "/api/campaign/sites");
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "站点加载失败");
      sites = payload.sites || [];
      renderWtbSites();
      const prefill = window.__ezvizWorkbenchPrefill;
      if (prefill && prefill.tool === "wtb" && !prefill.appliedWtb) {
        prefill.appliedWtb = true;
        if (prefill.site && [...el.wtbSiteSelect.options].some((o) => o.value === prefill.site)) {
          el.wtbSiteSelect.value = prefill.site;
        }
        if (prefill.product && el.wtbProductName) {
          el.wtbProductName.value = prefill.product;
        }
        setWtbStatus(
          `已从监测告警自动预填：${el.wtbSiteSelect.selectedOptions?.[0]?.textContent || prefill.site || ""}${prefill.product ? ` · ${prefill.product}` : ""}，请核对并补充购买链接后生成清单或提交。`,
          "ok"
        );
      } else {
        setWtbStatus("站点已加载：" + sites.length + " 个。", "ok");
      }
    } catch (error) {
      setWtbStatus("站点加载失败：" + (error.message || error), "warn");
    }
  }

  function appendFile(formData, key, input) {
    const file = input && input.files && input.files[0];
    if (file) formData.append(key, file, file.name);
  }

  function wtbFormData() {
    const siteCode = selectedWtbSiteCode();
    if (!siteCode) throw new Error("请选择一个国家站点。");
    const formData = new FormData();
    formData.append("sites", JSON.stringify([siteCode]));
    formData.append("shopUsername", el.wtbShopUsername ? el.wtbShopUsername.value.trim() : "");
    formData.append("shopPassword", el.wtbShopPassword ? el.wtbShopPassword.value : "");
    formData.append("productName", el.wtbProductName ? el.wtbProductName.value.trim() : "");
    formData.append("platform", el.wtbPlatform ? el.wtbPlatform.value.trim() : "");
    formData.append("url", el.wtbUrl ? el.wtbUrl.value.trim() : "");
    appendFile(formData, "excel", el.wtbExcel);
    return formData;
  }

  async function postForm(url, formData) {
    let response;
    try {
      response = await fetch(serviceBase + url, {
        method: "POST",
        body: formData
      });
    } catch (error) {
      throw new Error("无法连接本地服务 " + serviceBase + "，请确认项目已启动并用 http://localhost:3217/inline-packager.html 打开页面。原始错误：" + (error.message || error));
    }
    const payload = await response.json().catch(() => null);
    if (!payload) throw new Error("接口没有返回 JSON，HTTP " + response.status);
    if (!response.ok || payload.ok === false) throw new Error(payload.error || "接口执行失败");
    return payload;
  }

  function renderWtbSubmitResult(payload) {
    const result = payload && payload.result ? payload.result : {};
    const logs = payload && payload.logs ? payload.logs : [];
    const lines = [];
    lines.push("WTB 产品购买链接配置结果");
    lines.push("");
    if (result.site) lines.push("站点：" + result.site.name + " (" + result.site.siteCode + ")");
    lines.push("产品数：" + (result.productCount || 0));
    lines.push("前台完整验证成功：" + (result.successCount || 0));
    lines.push("后台已配置但前台未通过：" + (result.verificationFailedCount || 0));
    lines.push("配置失败：" + (result.failedCount || 0));
    lines.push("输入/产品问题已跳过：" + (result.skippedCount || 0));
    lines.push("链接数：" + (result.linkCount || 0));
    if (result.report && result.report.reportUrl) lines.push("执行报告：" + location.origin + result.report.reportUrl);
    lines.push("");
    (result.results || []).forEach((item, index) => {
      lines.push((index + 1) + ". " + item.productName);
      const statusLabels = {
        completed: "成功（Buy、零售商弹窗和平台跳转均通过）",
        configured_unverified: "后台已配置，前台验证未通过",
        skipped: "已跳过",
        failed: "配置失败"
      };
      lines.push("   状态：" + (statusLabels[item.status] || item.status || "未知"));
      if (item.phase) lines.push("   停止阶段：" + item.phase);
      if (item.errorCode) lines.push("   错误分类：" + item.errorCode);
      if (item.error) lines.push("   错误：" + item.error);
      if (item.editUrl) lines.push("   后台编辑页：" + item.editUrl);
      (item.links || []).forEach((link) => lines.push("   " + link.platform + "：" + link.url));
      if (item.save) {
        lines.push("   保存接口：" + item.save.requestUrl);
        lines.push("   保存状态：" + (item.save.responseStatus || "已发送"));
      }
      if (item.frontendCheck) {
        const check = item.frontendCheck;
        const label = check.status === "passed" ? "通过" : check.status === "failed" ? "未通过" : "未执行";
        lines.push("   前台复查：" + label);
        lines.push("   Buy 按钮：" + (check.buyButtonFound ? "已出现" : "未确认"));
        lines.push("   零售商弹窗：" + (check.modalFound ? "已打开" : "未确认"));
        if (check.checkedPlatformCount != null) {
          lines.push("   已验证平台数：" + check.checkedPlatformCount);
        }
        if (check.stage) lines.push("   验证停止阶段：" + check.stage);
        if (check.productUrl) lines.push("   前台页面：" + check.productUrl);
        if (check.reason) lines.push("   复查说明：" + check.reason);
        (check.checkedUrls || []).slice(0, 3).forEach((checked) => {
          lines.push("   已检查：" + checked.url + (checked.status ? " / " + checked.status : ""));
          if (checked.missing && checked.missing.length) {
            lines.push("   缺失：" + checked.missing.map((link) => link.platform).join(", "));
          }
          (checked.retailers || []).forEach((retailer) => {
            const click = retailer.click;
            lines.push("   平台卡片 " + retailer.platform + "："
              + (retailer.found ? "已找到" : "未找到"));
            if (click) {
              lines.push("   点击跳转：" + (click.targetMatched ? "通过" : "不匹配")
                + " / " + (click.targetUrl || click.declaredUrl || "无目标地址"));
            }
          });
        });
      }
      lines.push("");
    });
    lines.push("关键日志：");
    logs.slice(-16).forEach((line) => lines.push("- " + line));
    return lines.join("\n");
  }

  async function buildWtbPlan() {
    el.wtbBuildPlan.disabled = true;
    setWtbStatus("正在生成 WTB 清单，不会提交后台...");
    revealWtbOutput();
    try {
      const payload = await postForm("/api/campaign/wtb-plan", wtbFormData());
      writeWtbOutput(payload.plan);
      setWtbStatus("WTB 清单已生成：产品 " + payload.plan.productCount + " 个，链接 " + payload.plan.linkCount + " 条。", "ok");
      revealWtbOutput();
    } catch (error) {
      setWtbStatus("WTB 清单生成失败：" + (error.message || error), "warn");
      writeWtbOutput("WTB 清单生成失败：\n" + (error.message || error));
      revealWtbOutput();
    } finally {
      el.wtbBuildPlan.disabled = false;
    }
  }

  async function submitWtb() {
    el.wtbSubmit.disabled = true;
    setWtbStatus("正在执行 WTB 后台配置。保存后会返回所选站点验证 Buy 按钮、零售商弹窗和平台跳转...");
    writeWtbOutput("WTB 后台配置执行中。每个产品会依次完成后台保存与回读、前台 Buy 按钮检查、零售商弹窗检查、平台点击跳转检查；单个产品异常会记录后跳过，不会阻塞后续产品。");
    revealWtbOutput();
    try {
      const payload = await postForm("/api/campaign/wtb-submit", wtbFormData());
      writeWtbOutput(renderWtbSubmitResult(payload));
      const result = (payload || {}).result || {};
      if (result.report?.reportUrl) {
        const link = document.createElement("a");
        link.href = result.report.reportUrl;
        link.download = result.report.filename || "WTB执行报告.xlsx";
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      if ((result.failedCount || 0) > 0
        || (result.skippedCount || 0) > 0
        || (result.verificationFailedCount || 0) > 0) {
        setWtbStatus(
          `WTB 批量完成：完整成功 ${result.successCount || 0}，`
          + `前台未通过 ${result.verificationFailedCount || 0}，`
          + `失败 ${result.failedCount || 0}，跳过 ${result.skippedCount || 0}；`
          + "请查看报告。",
          "warn"
        );
      } else {
        setWtbStatus("WTB 配置完成，Buy 按钮、零售商弹窗和平台点击跳转均验证通过。", "ok");
      }
      revealWtbOutput();
    } catch (error) {
      setWtbStatus("WTB 后台配置失败：" + (error.message || error), "warn");
      writeWtbOutput("WTB 后台配置失败：\n" + (error.message || error));
      revealWtbOutput();
    } finally {
      el.wtbSubmit.disabled = false;
    }
  }

  el.wtbSiteSelect.addEventListener("change", () => {
    const label = el.wtbSiteSelect.selectedOptions?.[0]?.textContent || "";
    setWtbStatus(label ? "已选择目标站点：" + label : "请选择一个国家站点。", label ? "ok" : "warn");
  });
  el.wtbBuildPlan.addEventListener("click", buildWtbPlan);
  el.wtbSubmit.addEventListener("click", submitWtb);

  loadSites();
})();
