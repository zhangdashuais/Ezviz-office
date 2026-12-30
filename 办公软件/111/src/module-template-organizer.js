(() => {
  const form = document.getElementById("templateOrganizerForm");
  if (!form) return;

  const submit = document.getElementById("templateOrganizerSubmit");
  const status = document.getElementById("templateOrganizerStatus");
  const results = document.getElementById("templateOrganizerResults");
  const preview = document.getElementById("templateOrganizerPreview");
  const issues = document.getElementById("templateOrganizerIssues");
  const download = document.getElementById("templateOrganizerDownload");
  const dialog = document.getElementById("organizerDialog");
  const type = document.getElementById("templateOrganizerType");
  const apply = document.getElementById("organizerApply");
  const targets = {
    wtb: ["WTB 信息", "wtbExcelInput"],
    tdk: ["TDK 配置", "tdkExcelInput"],
    "tdk-products": ["TDK 产品清单", "tdk-product-excel"]
  };
  let result;
  let controller;

  function reset() {
    result = null;
    results.hidden = true;
    showStatus("");
  }

  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-organize]");
    if (!trigger) return;
    form.reset();
    reset();
    type.value = trigger.dataset.organize;
    document.getElementById("organizerTitle").textContent = "整理" + targets[type.value][0];
    dialog.showModal();
  });
  document.getElementById("organizerClose").onclick = () => dialog.close();
  dialog.addEventListener("close", () => controller?.abort());
  form.addEventListener("change", reset);

  function workbook() {
    const bytes = Uint8Array.from(atob(result.workbookBase64), character => character.charCodeAt(0));
    return new File([bytes], result.fileName, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  apply.onclick = () => {
    const input = document.getElementById(targets[type.value][1]);
    if (!input || input.disabled) return showStatus("当前表单正在处理任务，请稍后再试。", "warn");
    if (!result?.workbookBase64 || result.type !== type.value) return;
    const populated = input.files.length || (type.value === "tdk-products" && document.getElementById("tdk-product-names")?.value.trim());
    if (populated && !confirm("将替换当前文件或产品清单，确认使用整理结果？")) return;
    const transfer = new DataTransfer();
    transfer.items.add(workbook());
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    dialog.close();
  };

  function showStatus(text, kind) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle("ok", kind === "ok");
    status.classList.toggle("warn", kind === "warn");
  }

  function tableRow(cells, tag) {
    const row = document.createElement("tr");
    for (const value of cells) {
      const cell = document.createElement(tag);
      cell.textContent = value;
      if (tag === "th") cell.scope = "col";
      row.append(cell);
    }
    return row;
  }

  function render(data) {
    const { label, columns, rows, rowSources, issues: review, workbookBase64 } = data;
    preview.hidden = !rows.length;
    preview.querySelector("thead").replaceChildren(tableRow([...columns, "原文位置"], "th"));
    preview.querySelector("tbody").replaceChildren(...rows.map((row, index) => tableRow([...row, rowSources[index]], "td")));
    issues.hidden = !review.length;
    issues.querySelector("ul").replaceChildren(...review.map(({ source, message }) => {
      const item = document.createElement("li");
      item.textContent = `${source} · ${message}`;
      return item;
    }));
    apply.hidden = download.hidden = !workbookBase64;
    results.hidden = false;
    const summary = label ? `${label} · ${rows.length} 行可下载 · ${review.length} 项待核对` : "未能识别模板，请查看待核对项。";
    showStatus(summary, review.length ? "warn" : "ok");
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    controller = new AbortController();
    const data = new FormData(form);
    const inputs = [...form.elements];
    inputs.forEach((input) => { input.disabled = true; });
    results.hidden = true;
    result = null;
    showStatus("正在读取资料并整理，请稍候…");
    try {
      const response = await fetch("/api/template-organizer/organize", { method: "POST", body: data, signal: controller.signal });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "模板整理暂不可用，请重试。");
      result = payload.result;
      render(result);
    } catch (error) {
      showStatus(error.message, "warn");
    } finally {
      inputs.forEach((input) => { input.disabled = false; });
    }
  });

  download.addEventListener("click", () => {
    if (!result?.workbookBase64) return;
    const url = URL.createObjectURL(workbook());
    const link = document.createElement("a");
    link.href = url;
    link.download = result.fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  });
})();
