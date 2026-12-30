(() => {
  const el = id => document.getElementById("dtc" + id);
  const output = el("Output");
  const status = el("Status");
  const select = el("Country");
  const controls = [...el("Fields").querySelectorAll("input,select"), el("Plan"), el("Inspect")];
  const preview = el("UtmPreview");
  const apply = el("UtmApply");
  const message = el("UtmStatus");
  const changes = el("UtmChanges");
  controls.push(preview);
  let utmPlan;
  function resetUtm() {
    utmPlan = null;
    apply.disabled = true;
    preview.disabled = select.value === "all";
    message.textContent = preview.disabled ? "修复前请先选择单个投放站点。" : "";
    changes.hidden = true;
  }
  select.addEventListener("change", resetUtm);
  resetUtm();

  async function utm(write) {
    const siteCode = select.value;
    if (siteCode === "all") return;
    if (write && (!utmPlan || !confirm("将修复 " + siteCode.toUpperCase() + " 站 " + utmPlan.changes.length +
        " 条链接并发布整个首页模板，包含其他未发布改动。确认继续？"))) return;
    const token = utmPlan?.token;
    resetUtm();
    controls.forEach(c => c.disabled = true);
    el("Publish").disabled = true;
    message.textContent = write ? "正在修复并回读…" : "正在核对后台与前台轮播…";
    try {
      const result = await request(write ? "utm-repair" : "utm-preview", {siteCode,token});
      const count = result.changes.length;
      if (!write) {
        message.textContent = siteCode.toUpperCase() + " 站前台共 " + result.count + " 张轮播，需修复 " + count + " 条链接。";
        if (count) utmPlan = result;
      } else {
        message.textContent = !result.published ? "无需修改，未发布。" : "已修复 " + count + " 条并发布，后台回读一致。" +
          (result.verified ? "前台已核对。" : "前台尚未确认更新，请稍后预览，勿重复发布。");
      }
      changes.textContent = result.changes.map(c => "第 " + c.position + " 张\n原链接  " + c.from + "\n新链接  " + c.to).join("\n\n");
      changes.hidden = !count;
    } catch (error) {
      message.textContent = error.message;
    } finally {
      controls.forEach(c => c.disabled = false);
      apply.disabled = !utmPlan;
      el("Publish").disabled = !ready.length;
    }
  }
  preview.onclick = () => utm(false);
  apply.onclick = () => utm(true);
  let ready = [];
  function reset() {
    ready = [];
    el("Publish").disabled = true;
    output.value = "";
    status.textContent = "请重新预检。";
  }
  el("Fields").addEventListener("input", reset);
  async function request(action, body) {
    const res = await fetch("/api/dtc/" + action, {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
    });
    const result = await res.json();
    if (!result.ok) throw new Error(result.error || "请求失败");
    return result;
  }
  async function run(action) {
    const codes = [...select.options].map(o => o.value).filter(c => c !== "all" && (select.value === "all" || select.value === c));
    const body = {assetRootPath:el("Root").value, onlineAtUtc:el("Start").value,
      offlineAtUtc:el("End").value, color:el("Color").value};
    const publish = action === "publish";
    const targets = publish ? ready : codes.map(siteCode => ({siteCode}));
    if (publish && (!ready.length || !confirm("将依次发布 " + ready.map(r => r.siteCode).join("、") +
      " 的整个首页模板，包含其他未发布改动。新轮播将插入首位，保留旧轮播。确认发布？"))) return;
    reset();
    resetUtm();
    controls.forEach(c => c.disabled = true);
    try {
      if (action === "plan") {
        status.textContent = "正在读取本地素材…";
        const {rows} = await request(action, body);
        for (const row of rows.filter(r => codes.includes(r.siteCode))) {
          const {siteCode, issues, slide, files} = row;
          output.value += siteCode.toUpperCase() + " · ";
          if (issues.length) {
            output.value += "跳过 " + issues.join("，") + "\n\n";
            continue;
          }
          ready.push(row);
          output.value += slide.model + "  " + slide.url + "\nPC  " + files.bannerPcImage.path +
            "\n移动端  " + (files.bannerMobileImage.fallbackFromPc ? "复用 PC 图" : files.bannerMobileImage.path) +
            "\nUTC  " + slide.timerOnline + " 至 " + slide.timerOffline + "\n\n";
        }
        status.textContent = "预检通过 " + ready.length + " 站，跳过 " + (codes.length - ready.length) + " 站。";
        return;
      }
      let success = 0;
      for (const {siteCode, token} of targets) {
        status.textContent = (publish ? "正在发布 " : "正在读取 ") + siteCode + "，请勿关闭页面。";
        try {
          const result = await request(action, { ...body, siteCode, token });
          output.value += siteCode + (publish ? " 已发布并回读 " : " 已读取 ") + result.template + "，共 " + result.count + " 张轮播\n";
          success++;
        } catch (error) {
          output.value += siteCode + " 未确认成功 " + error.message + "\n";
        }
      }
      status.textContent = "成功 " + success + " 站，未确认成功 " + (targets.length - success) + " 站。";
    } catch (error) {
      status.textContent = error.message;
      ready = [];
    } finally {
      controls.forEach(c => c.disabled = false);
      preview.disabled = select.value === "all";
      el("Publish").disabled = !ready.length;
    }
  }
  for (const id of ["Plan","Inspect","Publish"]) el(id).onclick = () => run(id.toLowerCase());
})();
