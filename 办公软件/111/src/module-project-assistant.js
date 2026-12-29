(() => {
  const byId = (id) => document.getElementById(id);
  const form = byId("projectAssistantForm");
  if (!form) return;
  const input = byId("projectAssistantQuestion");
  const sendButton = form.querySelector("button[type=submit]");
  const launcher = byId("projectAssistantLauncher");
  const panel = byId("projectAssistantPanel");
  const log = byId("projectAssistantLog");
  const history = [];
  let pending = false;
  let retryButton;

  function scrollToLatest() {
    log.scrollTop = log.scrollHeight;
  }

  function setOpen(open, moveFocus = true) {
    if (open) panel.dispatchEvent(new Event("workspace-panel-open", { bubbles: true }));
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    if (open) scrollToLatest();
    if (moveFocus) (open ? input : launcher).focus({ preventScroll: true });
  }

  function updateSendButton() {
    sendButton.disabled = pending || !input.value.trim();
  }

  function addMessage(author, text) {
    const message = document.createElement("div");
    message.className = author === "Neno" ? "assistant-message" : "assistant-message assistant-message-user";
    const label = document.createElement("span");
    label.className = "assistant-message-author";
    label.textContent = author;
    const bubble = document.createElement("div");
    bubble.className = "assistant-bubble";
    bubble.textContent = text;
    message.append(label, bubble);
    log.append(message);
    return bubble;
  }

  function formatAnswer(answer) {
    if (answer?.reply) return answer.reply;
    // A page opened during a server restart can still receive the structured response.
    const { location, preparation, steps, note } = answer || {};
    return [
      location && "你可以从这里进入：" + location,
      preparation?.length && "开始前请准备：" + preparation.join("、"),
      steps?.length && steps.map((step, index) => (index + 1) + ". " + step).join("\n"),
      note
    ].filter(Boolean).join("\n\n");
  }

  async function sendQuestion(question, retryBubble) {
    if (pending || !question) return;
    pending = true;
    updateSendButton();
    retryButton?.remove();
    retryButton = null;
    if (!retryBubble) addMessage("你", question);
    const bubble = retryBubble || addMessage("Neno", "");
    bubble.classList.remove("is-error");
    bubble.classList.add("is-pending");
    bubble.textContent = "我正在查找相关操作说明…";
    scrollToLatest();

    try {
      const response = await fetch("/api/project-assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "暂时无法获取回复，请稍后重试。");
      const reply = formatAnswer(data.answer);
      if (!reply.trim()) throw new Error("这次没有收到完整回复，可以再试一次。");
      const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 40;
      bubble.textContent = reply;
      history.push({ question, reply });
      if (history.length > 4) history.shift();
      if (follow) scrollToLatest();
    } catch (error) {
      const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 40;
      bubble.classList.add("is-error");
      bubble.textContent = error instanceof TypeError ? "暂时连不上工作台，请稍后重试。" : error.message;
      retryButton = document.createElement("button");
      retryButton.type = "button";
      retryButton.className = "assistant-retry";
      retryButton.textContent = "重试这条消息";
      retryButton.addEventListener("click", () => {
        if (pending) return;
        input.focus({ preventScroll: true });
        sendQuestion(question, bubble);
      });
      bubble.append(retryButton);
      if (follow) scrollToLatest();
    } finally {
      bubble.classList.remove("is-pending");
      pending = false;
      updateSendButton();
    }
  }

  launcher.addEventListener("click", () => setOpen(panel.hidden));
  document.addEventListener("workspace-panel-open", (event) => {
    if (event.target !== panel && !panel.hidden) setOpen(false, false);
  });
  byId("projectAssistantClose").addEventListener("click", () => setOpen(false));
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    setOpen(false);
  });

  for (const button of form.querySelectorAll("button[data-question]")) {
    button.addEventListener("click", () => {
      input.value = button.dataset.question;
      updateSendButton();
      input.focus();
    });
  }

  input.addEventListener("input", updateSendButton);
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!sendButton.disabled) form.requestSubmit();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (pending || !question) return;
    input.value = "";
    input.focus({ preventScroll: true });
    sendQuestion(question);
  });
})();
