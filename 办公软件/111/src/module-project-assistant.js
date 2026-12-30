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
  let mode = "help";
  const drafts = { help: "", note: "" };
  const noteTip = byId("assistantNoteTip");
  const modes = form.querySelectorAll("[data-mode]");
  for (const button of modes) {
    button.addEventListener("click", () => {
      if (mode === button.dataset.mode) return;
      drafts[mode] = input.value;
      mode = button.dataset.mode;
      const note = mode === "note";
      for (const control of modes) control.setAttribute("aria-pressed", String(control === button));
      form.querySelector(".assistant-prompts").hidden = note;
      form.querySelector(".assistant-composer-meta span").textContent = note ? "Ctrl + Enter 总结" : "Enter 发送 · Shift + Enter 换行";
      input.removeAttribute("maxlength");
      if (!note) input.maxLength = 1500;
      input.rows = note ? 4 : 2;
      input.placeholder = note ? "粘贴异常说明、操作记录或长文…" : "发消息给张大帅…";
      input.value = drafts[mode];
      noteTip.hidden = !note;
      sendButton.textContent = note ? "总结" : "发送";
      updateSendButton();
      input.focus();
    });
  }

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
    const size = input.value.trim().length;
    if (mode === "note") {
      noteTip.textContent = size > 9000 ? "超出 " + (size - 9000) + " 字符，请分段总结。" :
        "仅发送本次内容给 Gemini，请删去敏感信息 · " + size + "/9000";
    }
    sendButton.disabled = pending || !size || (mode === "note" && size > 9000);
  }

  function addMessage(author, text) {
    const message = document.createElement("div");
    message.className = author === "张大帅" ? "assistant-message" : "assistant-message assistant-message-user";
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

  async function sendQuestion(question, retryBubble, source = mode) {
    const note = source === "note";
    if (pending || !question) return;
    pending = true;
    updateSendButton();
    retryButton?.remove();
    retryButton = null;
    if (!retryBubble) addMessage("你", note ? "总结长文 · " + question.length + " 字符\n" + question.slice(0, 80) + (question.length > 80 ? "…" : "") : question);
    const bubble = retryBubble || addMessage("张大帅", "");
    bubble.classList.remove("is-error");
    bubble.classList.add("is-pending");
    bubble.textContent = note ? "Gemini 正在梳理结论和待办…" : "我正在查找相关操作说明…";
    scrollToLatest();

    try {
      if (note) {
        const result = await window.operationBrief.request({ kind: "note", phase: "current", title: "长文说明", text: question });
        const text = window.operationBrief.format(result.summary);
        bubble.textContent = text;
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "assistant-retry";
        copy.textContent = "复制结论";
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(text);
            copy.textContent = "已复制";
          } catch {
            const range = document.createRange();
            range.selectNodeContents(bubble.firstChild);
            window.getSelection().removeAllRanges();
            window.getSelection().addRange(range);
            copy.textContent = "已选中，请手动复制";
          }
        };
        bubble.append(copy);
        scrollToLatest();
        return;
      }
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
        sendQuestion(question, bubble, source);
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
    if (mode === "note" && !event.ctrlKey && !event.metaKey) return;
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!sendButton.disabled) form.requestSubmit();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (pending || !question || sendButton.disabled) return;
    if (mode !== "note") input.value = "";
    input.focus({ preventScroll: true });
    sendQuestion(question);
  });
})();
