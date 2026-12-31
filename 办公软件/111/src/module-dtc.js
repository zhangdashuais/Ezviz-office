(() => {
  // Share the editor layout, but keep files, previews, confirmations and retry state per tab.
  const generalTab = document.getElementById("tab-banner");
  const layout = document.getElementById("tab-dtc").cloneNode(true);
  layout.querySelector(".dtc-source").remove();
  layout.querySelector("#dtcRoot").closest("label").remove();
  layout.querySelector("#dtcCountry").replaceChildren(new Option("请选择投放站点",""));
  for (const node of layout.querySelectorAll("[id]")) node.id = node.id.replace(/^dtc/,"siteCampaign");
  layout.querySelector("dialog").setAttribute("aria-labelledby","siteCampaignImageTitle");
  layout.querySelector("#siteCampaignFiles").before(document.getElementById("siteCampaignLinks"));
  generalTab.replaceChildren(...layout.children);
  initCampaign(false);
  initCampaign(true);
})();

function initCampaign(general) {
  const el = id => document.getElementById((general ? "siteCampaign" : "dtc") + id);
  const endpoint = general ? "/api/site-campaign/" : "/api/dtc/";
  const output = el("Output"), status = el("Status"), select = el("Country"), mode = el("Mode");
  const preview = el("UtmPreview"), apply = el("UtmApply"), message = el("UtmStatus"), changes = el("UtmChanges");
  const dialog = el("ImageDialog");
  const fileInputs = Array.from(el("Files").querySelectorAll("input[type=file]"));
  const single = () => general || el("Single").checked;
  const objectUrls = new Set();
  const names = general ? Object.create(null) : { de:"德国", fr:"法国", es:"西班牙", it:"意大利", nl:"荷兰" };
  let rows = [], busy = false, utmPlan;
  let fileSite = select.value;

  function clearPreviews() {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls.clear();
  }

  function clearFiles() {
    for (const input of fileInputs) input.value = "";
  }

  function add(parent, tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  }

  function settings() {
    return {
      mode:mode.value, reuseExpired:el("Reuse").checked, siteCode:select.value === "all" ? undefined : select.value,
      ...(general ? {
        campaignName:el("Name").value.trim(), destination:el("Destination").value.trim(),
        popupDestination:mode.value === "both" ? el("PopupDestination").value.trim() : ""
      } : {assetRootPath:el("Root").value.trim()}),
      onlineAtUtc:el("Start").value,
      offlineAtUtc:el("End").value, color:el("Color").value
    };
  }

  function selected() {
    return rows.filter(r => r.token && r.checked && !r.finished && !r.error);
  }

  function updateControls() {
    el("Fields").querySelectorAll("input,select,button").forEach(node => node.disabled = busy);
    el("Inspect").disabled = busy || !select.value;
    el("Plan").disabled = busy || !select.value;
    output.querySelectorAll(".dtc-check,.dtc-retry").forEach(node => node.disabled = busy);
    const targets = selected();
    const loading = targets.some(row => row.node.querySelector(".dtc-thumb img:not([data-ready])"));
    el("Publish").disabled = busy || !targets.length || loading;
    el("Publish").textContent = loading ? "正在加载预览…" :
      targets.length ? "提交所选 " + targets.length + " 站" : "提交所选站点";
    preview.disabled = busy || !names[select.value];
    apply.disabled = busy || !utmPlan;
  }

  function resetUtm() {
    utmPlan = null;
    message.textContent = !names[select.value] ? "修复前请先选择单个投放站点。" : "";
    changes.hidden = true;
  }

  function reset() {
    clearPreviews();
    rows = [];
    output.replaceChildren();
    el("Inspection").hidden = true;
    status.textContent = "预检后可查看图片和跳转链接。";
    const banner = mode.value !== "popup", popup = mode.value !== "banner";
    const manual = single();
    if (general) {
      el("DestinationLabel").textContent = mode.value === "both" ? "Banner 跳转链接" : "跳转链接";
      el("PopupDestination").closest("label").hidden = mode.value !== "both";
    } else {
      select.querySelector('[value="all"]').disabled = manual;
      if (manual && select.value === "all") select.value = "";
      if (!manual && !select.value) select.value = "all";
      el("Root").closest("label").hidden = manual;
    }
    if (fileSite !== select.value) {
      clearFiles();
      if (general) {
        el("Name").value = el("Destination").value = el("PopupDestination").value = "";
        el("Reuse").checked = false;
      }
    }
    fileSite = select.value;
    el("Files").hidden = !manual;
    el("Pc").closest("label").hidden = !banner;
    el("Mobile").closest("label").hidden = !banner;
    el("Popup").closest("label").hidden = !popup;
    el("Color").closest("label").hidden = !banner;
    el("Reuse").closest("label").hidden = !popup;
    if (!popup) el("Reuse").checked = false;
    el("Help").textContent = [
      general && "站内链接按站点和投放位置补齐 UTM，外链保持原样。",
      manual ? "可从不同文件夹选图，文件名不限。切换站点会清空选图。" : "根目录下按国家分文件夹。",
      banner && (manual ? "Banner" : "PC_banner、mo_banner") + " 单图不超过 10 MB。缺少移动图时复用 PC 图。",
      popup && (manual ? "弹窗" : "弹窗文件名包含 popup 或「弹窗」，") + "仅支持小于 512 KiB 的 JPG、PNG、GIF。"
    ].filter(Boolean).join(" ");
    el("Notice").textContent = [
      banner && "Banner 插入首位并发布整个首页模板。",
      popup && "Popup 全站每日一次，自动启用。",
      "以提交响应为准，不做最终回读。"
    ].filter(Boolean).join(" ");
    resetUtm();
    updateControls();
  }

  async function request(action, body) {
    const manual = single() && (action === "plan" || action === "publish");
    const files = {};
    let options;
    if (manual) {
      const form = new FormData();
      form.set("action",action);
      for (const key of ["siteCode","mode","color","onlineAtUtc","offlineAtUtc","reuseExpired","token","campaignName","destination","popupDestination"]) {
        if (body[key] != null) form.set(key,body[key]);
      }
      for (const input of fileInputs) {
        if (input.name === "popupImage" ? body.mode === "banner" : body.mode === "popup") continue;
        const file = input.files[0];
        if (!file) continue;
        files[input.name] = file;
        form.set(input.name,file);
      }
      options = {method:"POST",body:form};
    } else {
      options = {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
    }
    const response = await fetch(endpoint + (manual ? "single" : action),options);
    const result = await response.json();
    if (!response.ok || !result.ok) {
      const error = new Error(result.error || "请求失败");
      error.bannerPublished = result.bannerPublished;
      throw error;
    }
    if (manual && action === "plan") {
      clearPreviews();
      const row = result.rows[0];
      if (row.token) {
        for (const [role,file] of Object.entries(files)) {
          row.previews[role] = URL.createObjectURL(file);
          objectUrls.add(row.previews[role]);
        }
        if (row.files.bannerMobileImage?.fallbackFromPc) row.previews.bannerMobileImage = row.previews.bannerPcImage;
      }
    }
    return result;
  }

  function thumbnail(container, row, role, label) {
    const file = row.files[role];
    if (!file) return;
    const button = add(container,"button","","dtc-thumb");
    button.type = "button";
    button.title = file.path;
    const img = add(button,"img");
    img.alt = names[row.siteCode] + label;
    const caption = add(button,"span",file.fallbackFromPc ? "复用 PC 图" : label, file.fallbackFromPc ? "dtc-warn" : "");
    img.onload = () => {
      if (!button.isConnected) return;
      button.title = file.path + " · " + img.naturalWidth + " × " + img.naturalHeight;
      img.dataset.ready = "true";
      updateControls();
    };
    img.onerror = () => {
      if (!button.isConnected || row.finished || row.sending) return;
      caption.textContent = "图片无法显示";
      row.error = "图片无法显示或已变化，请重新预检。";
      renderRow(row);
      status.textContent = names[row.siteCode] + "站图片无法加载，已从提交清单中排除。";
      updateControls();
    };
    img.src = row.previews[role];
    button.onclick = () => {
      el("ImageTitle").textContent = names[row.siteCode] + " · " + label + " · " + img.naturalWidth + " × " + img.naturalHeight;
      dialog.querySelector("img").src = img.src;
      dialog.showModal();
    };
  }

  function renderRow(row) {
    const node = row.node;
    node.replaceChildren();
    const info = add(node,"div");
    const label = add(info,"label");
    if (row.token && !row.finished && !row.error) {
      const box = add(label,"input","","dtc-check");
      box.type = "checkbox";
      box.checked = row.checked;
      box.onchange = () => { row.checked = box.checked; updateControls(); };
    }
    label.append(names[row.siteCode] + " · " + row.siteCode.toUpperCase());
    add(info,"small",row.mode === "both" ? "Banner + Popup" : row.mode === "popup" ? "Popup" : "Banner");
    const images = add(node,"div","","dtc-images");
    if (row.token && !row.error) {
      thumbnail(images,row,"bannerPcImage","PC");
      thumbnail(images,row,"bannerMobileImage","移动端");
      thumbnail(images,row,"popupImage","弹窗");
    }
    const summary = add(node,"div","","dtc-summary");
    const problem = row.error || row.issues.join("，");
    if (problem) {
      add(summary,"strong",problem,"dtc-warn");
      const retry = add(summary,"button",row.bannerPublished ? "只预检 Popup" : "重新预检本站","dtc-retry dtc-secondary");
      retry.type = "button";
      retry.onclick = () => plan(row);
      return;
    }
    add(summary,"strong",row.finished || (row.sending ? "正在提交…" : row.bannerPublished ? "Banner 已提交，仅重试 Popup" : "预检通过"));
    add(summary,"div",row.slide?.model || row.popup.popupName);
    if (row.popup) add(summary,"div","全站 · 每天一次 · Brief " + row.popup.popupBrief);
    const links = add(summary,"details");
    add(links,"summary",single() ? "查看链接与文件名" : "查看链接与素材路径");
    for (const [name,url] of [["Banner",row.slide?.url],["Popup 双端",row.popup?.popupWebUrl]]) {
      if (!url) continue;
      const link = add(links,"a",name + " · " + url);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    for (const file of Object.values(row.files)) add(links,"div",file.path);
  }

  async function plan(retry) {
    if (busy) return;
    const body = settings();
    if (general && (!body.campaignName || !body.destination)) {
      status.textContent = "请填写活动名称和跳转链接。";
      return;
    }
    if ((!single() && !body.assetRootPath) || !body.onlineAtUtc || !body.offlineAtUtc) {
      status.textContent = single() ? "请填写上线时间和下线时间。" : "请填写素材根目录、上线时间和下线时间。";
      return;
    }
    if (retry) {
      body.siteCode = retry.siteCode;
      body.mode = retry.bannerPublished ? "popup" : retry.mode;
    } else {
      rows = [];
      output.replaceChildren();
    }
    busy = true;
    updateControls();
    status.textContent = single() ? "正在预检所选图片…" : "正在匹配本地素材…";
    try {
      const result = await request("plan",body);
      for (const data of result.rows) {
        const row = { ...data, mode:body.mode, checked:true, bannerPublished:retry?.bannerPublished,
          node:retry?.node || add(output,"div","","dtc-site") };
        if (retry) rows[rows.indexOf(retry)] = row;
        else rows.push(row);
        renderRow(row);
      }
      status.textContent = retry ? (retry.siteCode.toUpperCase() + " 已重新预检，请核对清单。") :
        "通过 " + selected().length + " 站，跳过 " + (rows.length - selected().length) + " 站。点击图片可放大。";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      updateControls();
    }
  }

  async function publish() {
    const targets = selected(), body = settings();
    if (busy || !targets.length) return;
    const lines = targets.map(r => names[r.siteCode] + " · " + (r.mode === "both" ? "Banner + Popup" : r.mode));
    lines.push(body.onlineAtUtc + " 至 " + body.offlineAtUtc + " UTC");
    if (targets.some(r=>r.slide)) lines.push("Banner 将插入首位并发布整个首页，包括其他草稿。");
    if (targets.some(r=>r.popup)) lines.push("Popup 将新建或更新同名同档期的全站图片弹窗并启用。");
    if (targets.some(r=>r.reuseExpired)) lines.push("允许更新已过期的同名弹窗。");
    if (!confirm(lines.join("\n") + "\n确认提交？")) return;
    resetUtm();
    el("Inspection").hidden = true;
    busy = true;
    updateControls();
    let success = 0;
    for (const [index,row] of targets.entries()) {
      if (row.error) continue;
      status.textContent = "正在提交 " + names[row.siteCode] + "（" + (index+1) + "/" + targets.length + "）";
      row.sending = true;
      renderRow(row);
      updateControls();
      try {
        const result = await request("publish",{...body,mode:row.mode,siteCode:row.siteCode,token:row.token});
        row.finished = [result.template || row.bannerPublished ? "Banner 已提交" : "",
          result.popup && ("Popup " + result.popup.action + "，已启用")].filter(Boolean).join(" · ");
        success++;
      } catch (error) {
        row.error = error.message;
        row.bannerPublished ||= error.bannerPublished;
      } finally {
        row.sending = false;
        renderRow(row);
        updateControls();
      }
    }
    busy = false;
    status.textContent = "提交成功 " + success + " 站，未确认成功 " + (targets.length-success) + " 站。";
    updateControls();
  }

  async function inspect() {
    if (busy) return;
    const panel = el("Inspection");
    const codes = select.value === "all" ? Object.keys(names) : [select.value];
    busy = true;
    updateControls();
    panel.hidden = false;
    panel.textContent = "";
    try {
      for (const siteCode of codes) {
        panel.textContent += names[siteCode] + " · ";
        try {
          const result = await request("inspect",{siteCode,mode:mode.value});
          if (result.template) panel.textContent += result.template + "，共 " + result.count + " 张轮播\n";
          if (mode.value !== "banner") {
            const item = result.popup;
            if (!item) panel.textContent += "暂无 Popup\n";
            else {
              const c = item.content;
              panel.textContent += "Popup " + c.popupName + (item.isValid ? " · 已启用" : " · 已停用") +
                "\n" + c.startTime + " 至 " + c.endTime + "\nWeb  " + c.popupWebUrl + "\nMobile  " + c.popupMobileUrl +
                "\n图片  " + c.popupImage + "\n";
            }
          }
        } catch (error) { panel.textContent += error.message + "\n"; }
      }
    } finally { busy = false; updateControls(); }
  }

  async function utm(write) {
    const siteCode = select.value;
    if (busy || !names[siteCode]) return;
    if (write && (!utmPlan || !confirm("将修复 " + siteCode.toUpperCase() + " 站 " + utmPlan.changes.length +
        " 条链接并发布整个首页模板，包含其他未发布改动。确认继续？"))) return;
    const token = utmPlan?.token;
    resetUtm();
    busy = true;
    updateControls();
    message.textContent = write ? "正在修复…" : "正在核对后台与前台轮播…";
    try {
      const result = await request(write ? "utm-repair" : "utm-preview", {siteCode,token});
      const count = result.changes.length;
      if (!write) {
        message.textContent = names[siteCode] + "站前台共 " + result.count + " 张轮播，需修复 " + count + " 条链接。";
        if (count) utmPlan = result;
      } else {
        message.textContent = !result.published ? "无需修改，未发布。" : "已提交 " + count + " 条修复，发布接口返回成功。";
        el("Inspection").hidden = true;
      }
      changes.textContent = result.changes.map(c => "第 " + c.position + " 张\n原链接  " + c.from + "\n新链接  " + c.to).join("\n\n");
      changes.hidden = !count;
    } catch (error) {
      message.textContent = error.message;
    } finally { busy = false; updateControls(); }
  }

  el("Fields").addEventListener("input",reset);
  el("Fields").addEventListener("change",reset);
  el("ClearFiles").onclick = () => { clearFiles(); reset(); };
  el("Plan").onclick = () => plan();
  el("Inspect").onclick = inspect;
  el("Publish").onclick = publish;
  el("CloseImage").onclick = () => dialog.close();
  preview.onclick = () => utm(false);
  apply.onclick = () => utm(true);
  reset();
  if (general) loadSites();

  async function loadSites() {
    busy = true;
    updateControls();
    status.textContent = "正在加载站点…";
    try {
      const response = await fetch("/api/campaign/sites");
      const data = await response.json();
      if (!data.ok) throw new Error(data.error || "站点加载失败");
      for (const site of data.sites.filter(s => s.enabled && s.siteCode)) {
        names[site.siteCode] = site.name || site.siteCode;
        select.add(new Option(names[site.siteCode] + " · " + site.siteCode.toUpperCase(),site.siteCode));
      }
      if (!Object.keys(names).length) throw new Error("暂无启用站点");
      const prefill = window.__ezvizWorkbenchPrefill;
      if (prefill?.tool === "banner" && names[prefill.site]) select.value = prefill.site;
      reset();
    } catch (error) {
      status.textContent = error.message + "，请刷新后重试。";
    } finally { busy = false; updateControls(); }
  }
}
