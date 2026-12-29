(() => {
  const byId = (id) => document.getElementById(id);
  const form = byId("projectAssistantForm");
  if (!form) return;
  const input = byId("projectAssistantQuestion");
  const askButton = form.querySelector("button[type=submit]");
  const status = byId("projectAssistantStatus");
  const answerCard = byId("projectAssistantAnswer");
  const launcher = byId("projectAssistantLauncher");
  const panel = byId("projectAssistantPanel");

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    (open ? input : launcher).focus({ preventScroll: true });
  }

  launcher.addEventListener("click", () => setOpen(panel.hidden));
  byId("projectAssistantClose").addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden || event.defaultPrevented) return;
    setOpen(false);
  });

  function setStatus(message, warning = false) {
    status.textContent = message;
    status.classList.toggle("warn", warning);
  }

  function fillList(id, items) {
    const list = byId(id);
    const entries = items.map((text) => {
      const entry = document.createElement("li");
      entry.textContent = text;
      return entry;
    });
    list.replaceChildren(...entries);
    byId(`${id}Section`).hidden = entries.length === 0;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (askButton.disabled) return;
    const question = input.value.trim();
    if (!question) {
      setStatus("请输入想了解的功能。", true);
      input.focus();
      return;
    }

    askButton.disabled = true;
    input.readOnly = true;
    answerCard.hidden = true;
    setStatus("Gemini 正在阅读项目功能说明…");
    try {
      const response = await fetch("/api/project-assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "暂时无法查询项目功能。");
      const { location, preparation, steps, note } = data.answer;
      byId("projectAssistantLocation").textContent = location;
      byId("projectAssistantLocationSection").hidden = !location;
      fillList("projectAssistantPreparation", preparation);
      fillList("projectAssistantSteps", steps);
      byId("projectAssistantNote").textContent = note;
      byId("projectAssistantNote").hidden = !note;
      answerCard.hidden = false;
      setStatus("");
    } catch (error) {
      setStatus(error.message || "暂时无法查询项目功能。", true);
    } finally {
      askButton.disabled = false;
      input.readOnly = false;
    }
  });
})();
