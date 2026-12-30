(() => {
  const form = document.getElementById("templateOrganizerForm");
  if (!form) return;

  const submit = document.getElementById("templateOrganizerSubmit");
  const status = document.getElementById("templateOrganizerStatus");
  const results = document.getElementById("templateOrganizerResults");
  const preview = document.getElementById("templateOrganizerPreview");
  const issues = document.getElementById("templateOrganizerIssues");
  const download = document.getElementById("templateOrganizerDownload");
  let result;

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
    download.hidden = !workbookBase64;
    results.hidden = false;
    const summary = label ? `${label} · ${rows.length} 行可下载 · ${review.length} 项待核对` : "未能识别模板，请查看待核对项。";
    showStatus(summary, review.length ? "warn" : "ok");
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const data = new FormData(form);
    const inputs = [...form.elements];
    inputs.forEach((input) => { input.disabled = true; });
    results.hidden = true;
    result = null;
    showStatus("正在读取资料并整理，请稍候…");
    try {
      const response = await fetch("/api/template-organizer/organize", { method: "POST", body: data });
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
    const bytes = Uint8Array.from(atob(result.workbookBase64), (character) => character.charCodeAt(0));
    const workbook = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(workbook);
    const link = document.createElement("a");
    link.href = url;
    link.download = result.fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  });
})();
