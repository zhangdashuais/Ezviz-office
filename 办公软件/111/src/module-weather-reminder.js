(() => {
  const byId = (id) => document.getElementById(id);
  const weatherButton = byId("navbarWeather");
  const weatherPanel = byId("navbarWeatherPanel");
  if (!weatherButton || !weatherPanel) return;
  const mainContainer = weatherPanel.parentElement;
  const status = byId("navbarWeatherStatus");
  const current = byId("navbarWeatherCurrent");
  const forecast = byId("navbarWeatherForecast");

  const cozyBar = byId("cozyHealingBar");
  const cozyGreeting = byId("cozyGreetingTitle");
  const cozyWeatherChip = byId("cozyWeatherChip");
  const cozyWeatherLabel = byId("cozyWeatherLabel");
  const cozyHealingTip = byId("cozyHealingTip");
  const cozyWeatherBrief = byId("cozyWeatherBrief");
  const cozyNextQuoteBtn = byId("cozyNextQuoteBtn");
  const noteSource = byId("cozyNoteSource");
  const cozyToggleBtn = byId("cozyToggleBtn");
  const cozyDetails = byId("cozyHealingDetails");

  const monitorPage = document.body.classList.contains("monitor-layout");
  const COLLAPSE_KEY = monitorPage ? "ezviz.monitorBarCollapsed" : "ezviz.cozyBarCollapsed";
  const NOTE_CHANGED_KEY = "ezviz.cozyNoteChangedAt";
  const RETRY_MS = 10 * 60_000;
  let loading = false;
  let nextWeatherAt = 0;
  let nextNoteAt = 0;
  let refreshTimer;
  let syncPending = false;
  let hasGeminiNote = false;
  let weatherOpener = weatherButton;

  function timeGreeting() {
    const hour = new Date().getHours();
    if (hour < 6) return "夜深啦，歇一歇吧";
    if (hour < 12) return "早上好，慢慢开始";
    if (hour < 14) return "午安，记得好好吃饭";
    if (hour < 18) return "下午好，歇口气再继续";
    if (hour < 21) return "傍晚好，今天辛苦啦";
    return "晚上好，给自己留点休息时间";
  }

  function forecastTemperature({ high, low }) {
    if (high === null) return `最低 ${low}℃`;
    if (low === null) return `最高 ${high}℃`;
    return `${low}–${high}℃`;
  }

  function weatherSymbol(condition) {
    if (/雪/.test(condition)) return "❄";
    if (/雨/.test(condition)) return "☂";
    if (/云|阴|雾/.test(condition)) return "☁";
    return /晴/.test(condition) ? "☀" : "☁";
  }

  function weatherAdvice(weather) {
    if (weather.reminder) return weather.reminder;
    if (/雨|雪/.test(weather.current?.condition || "")) return `当前${weather.current.condition}，出门可备上雨具。`;
    const wetDay = weather.forecast.find((day) => /雨|雪/.test(day.condition));
    if (wetDay) return `${wetDay.label === "今天" && wetDay.high === null ? "今晚" : wetDay.label}预报${wetDay.condition}，出门可备上雨具。`;
    const todayLow = weather.forecast.find((day) => day.label === "今天")?.low;
    if ((todayLow ?? weather.current?.temperature ?? Infinity) <= 10) return "出门可以多带一件外套。";
    return "出门前可以看看今天和明天的预报。";
  }

  function applyCollapsed(collapsed) {
    if (!cozyBar || !cozyToggleBtn) return;
    if (collapsed && weatherOpener === cozyWeatherChip) closeWeather();
    cozyBar.classList.toggle("is-collapsed", collapsed);
    cozyDetails.hidden = collapsed;
    cozyToggleBtn.textContent = collapsed ? "展开问候" : "收起问候";
    cozyToggleBtn.setAttribute("aria-expanded", String(!collapsed));
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {}
  }

  function updateGreeting() {
    if (cozyGreeting) cozyGreeting.textContent = timeGreeting();
  }

  function setWriting(active) {
    loading = active;
    cozyNextQuoteBtn.disabled = active;
    cozyNextQuoteBtn.setAttribute("aria-busy", String(active));
    if (active) {
      noteSource.textContent = "Gemini 正在写便签…";
      noteSource.removeAttribute("title");
    }
  }

  function displayNote(note) {
    nextNoteAt = note.nextNoteAt || Date.now() + RETRY_MS;
    if (note.noteSource === "gemini" && note.healingTip) {
      cozyHealingTip.textContent = note.healingTip;
      noteSource.textContent = note.noteStale ? "上次的 Gemini 便签 · 稍后重试" : "Gemini 便签 · 每 2 小时更新";
      const time = new Date(nextNoteAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
      noteSource.title = note.noteStale ? `预计 ${time} 重试` : `下次更新约在 ${time}`;
      hasGeminiNote = true;
    } else if (!hasGeminiNote) {
      if (note.healingTip) cozyHealingTip.textContent = note.healingTip;
      noteSource.textContent = "本地便签 · Gemini 暂不可用";
    } else {
      noteSource.textContent = "上次的 Gemini 便签";
    }
  }

  async function requestNote() {
    try {
      const response = await fetch("/api/weather-reminder/note", { method: "POST" });
      const data = await response.json();
      if (!response.ok || !data.ok || !data.note?.healingTip) throw new Error();
      displayNote(data.note);
      try { localStorage.setItem(NOTE_CHANGED_KEY, String(data.note.noteGeneratedAt)); } catch {}
    } catch {
      noteSource.textContent = "Gemini 暂时没写好，稍后再试";
    }
  }

  function showWeather(weather) {
    const observation = weather.current;
    const firstDay = weather.forecast[0];
    const conditionText = observation?.condition ?? firstDay?.condition ?? "";
    const condition = byId("navbarWeatherCondition");
    condition.textContent = conditionText;
    condition.hidden = !condition.textContent;
    byId("navbarWeatherIcon").textContent = weatherSymbol(conditionText);
    byId("cozyWeatherIcon").textContent = weatherSymbol(conditionText);
    byId("navbarWeatherTemperature").textContent = observation ? `${observation.temperature}℃` : "预报";
    current.textContent = observation ? `${observation.date.slice(5)} ${observation.time} 实况 · ${observation.condition} ${observation.temperature}℃` : "";
    current.hidden = !observation;

    forecast.replaceChildren(...weather.forecast.map((day) => {
      const row = document.createElement("li");
      const label = day.label === "今天" && day.high === null ? "今晚" : day.label;
      const dayLabel = document.createElement("strong");
      dayLabel.textContent = label;
      const temperatures = document.createElement("span");
      temperatures.textContent = forecastTemperature(day);
      row.append(dayLabel, day.condition, temperatures);
      return row;
    }));
    forecast.hidden = !weather.forecast.length;
    status.hidden = true;

    if (observation) {
      cozyWeatherLabel.textContent = `杭州 · ${conditionText} ${observation.temperature}℃`;
    } else if (firstDay) {
      const label = firstDay.label === "今天" && firstDay.high === null ? "今晚" : firstDay.label;
      cozyWeatherLabel.textContent = `杭州 · ${label} ${conditionText} ${forecastTemperature(firstDay)}`;
    }
    weatherButton.setAttribute("aria-label", `${cozyWeatherLabel.textContent}，天气详情`);
    cozyWeatherBrief.textContent = weatherAdvice(weather);
    cozyWeatherBrief.hidden = false;
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    if (syncPending) {
      syncPending = false;
      nextNoteAt = 0;
    }
    if (document.hidden) return;
    const delay = Math.min(nextWeatherAt, nextNoteAt) - Date.now();
    refreshTimer = setTimeout(refresh, Math.max(250, delay));
  }

  function weatherUnavailable() {
    status.hidden = false;
    status.textContent = current.hidden && forecast.hidden ? "暂时无法获取杭州天气，可查看中国天气网预报。" : "天气更新暂不可用，以下为上次获取的信息。";
    cozyWeatherLabel.textContent = "杭州天气待更新";
    weatherButton.setAttribute("aria-label", "杭州天气待更新，查看天气提醒");
    byId("navbarWeatherCondition").hidden = true;
    byId("navbarWeatherTemperature").textContent = "待更新";
    cozyWeatherBrief.hidden = true;
  }

  async function refresh() {
    if (loading || document.hidden || Date.now() < Math.min(nextWeatherAt, nextNoteAt)) return;
    const writing = Date.now() >= nextNoteAt;
    if (writing) setWriting(true);
    else loading = true;
    try {
      const response = await fetch("/api/weather-reminder");
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error();
      const weather = data.weather;
      nextWeatherAt = weather.nextWeatherAt || Date.now() + 30 * 60_000;
      displayNote(weather);
      if (weather.current || weather.forecast?.length) showWeather(weather);
      else weatherUnavailable();
    } catch {
      nextWeatherAt = Date.now() + RETRY_MS;
      weatherUnavailable();
      if (writing) {
        nextNoteAt = Date.now() + RETRY_MS;
        noteSource.textContent = hasGeminiNote ? "上次的 Gemini 便签" : "本地便签 · 稍后重试";
      }
    } finally {
      setWriting(false);
      scheduleRefresh();
    }
  }

  cozyNextQuoteBtn?.addEventListener("click", async () => {
    if (loading) return;
    setWriting(true);
    try {
      await requestNote();
    } finally {
      setWriting(false);
      scheduleRefresh();
    }
  });

  cozyToggleBtn?.addEventListener("click", () => {
    applyCollapsed(!cozyBar.classList.contains("is-collapsed"));
  });

  function closeWeather() {
    if (weatherPanel.hidden) return;
    weatherPanel.hidden = true;
    weatherButton.setAttribute("aria-expanded", "false");
    cozyWeatherChip.setAttribute("aria-expanded", "false");
    if (weatherPanel.contains(cozyWeatherBrief)) cozyDetails.append(cozyWeatherBrief);
  }

  function toggleWeather(opener) {
    if (!weatherPanel.hidden) {
      closeWeather();
      return;
    }
    weatherOpener = opener;
    if (opener === cozyWeatherChip) {
      cozyWeatherBrief.before(weatherPanel);
    } else {
      mainContainer.prepend(weatherPanel);
      weatherPanel.append(cozyWeatherBrief);
    }
    weatherPanel.dispatchEvent(new Event("workspace-panel-open", { bubbles: true }));
    weatherPanel.hidden = false;
    weatherButton.setAttribute("aria-expanded", "true");
    cozyWeatherChip.setAttribute("aria-expanded", "true");
    refresh();
  }

  weatherButton.addEventListener("click", () => toggleWeather(weatherButton));
  cozyWeatherChip.addEventListener("click", () => toggleWeather(cozyWeatherChip));
  byId("navbarWeatherClose").addEventListener("click", () => {
    closeWeather();
    weatherOpener.focus({ preventScroll: true });
  });
  document.addEventListener("workspace-panel-open", (event) => {
    if (event.target !== weatherPanel) closeWeather();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || weatherPanel.hidden || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    closeWeather();
    weatherOpener.focus({ preventScroll: true });
  });
  document.addEventListener("click", (event) => {
    if (weatherPanel.hidden || weatherPanel.contains(event.target)) return;
    if (!weatherButton.contains(event.target) && !cozyWeatherChip.contains(event.target)) closeWeather();
  });

  updateGreeting();
  try {
    applyCollapsed((localStorage.getItem(COLLAPSE_KEY) ?? (monitorPage ? "1" : "0")) === "1");
  } catch {}
  refresh();
  function resume() {
    if (document.hidden) return clearTimeout(refreshTimer);
    updateGreeting();
    if (!loading) scheduleRefresh();
  }
  window.addEventListener("storage", event => {
    if (event.key !== NOTE_CHANGED_KEY) return;
    if (loading) syncPending = true;
    else {
      nextNoteAt = 0;
      resume();
    }
  });
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", event => { if (event.persisted) resume(); });
  setInterval(updateGreeting, 10 * 60_000);
})();
