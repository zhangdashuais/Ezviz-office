(() => {
  const byId = (id) => document.getElementById(id);
  const widget = byId("navbarWeather");
  if (!widget) return;
  const status = byId("navbarWeatherStatus");
  const current = byId("navbarWeatherCurrent");
  const forecast = byId("navbarWeatherForecast");
  const reminder = byId("navbarWeatherGemini");
  const healingBox = byId("navbarWeatherHealingBox");
  const healingText = byId("navbarWeatherHealing");

  const cozyBar = byId("cozyHealingBar");
  const cozyGreeting = byId("cozyGreetingTitle");
  const cozyWeatherChip = byId("cozyWeatherChip");
  const cozyHealingTip = byId("cozyHealingTip");
  const cozyWeatherBrief = byId("cozyWeatherBrief");
  const cozyNextQuoteBtn = byId("cozyNextQuoteBtn");
  const cozyToggleBtn = byId("cozyToggleBtn");
  const cozyFooterNote = byId("cozyFooterNote");

  const COLLAPSE_KEY = "ezviz.cozyBarCollapsed";
  const COZY_QUOTES = [
    "工作再忙，也要记得喝口温水、放松一下肩颈呀。",
    "每完成一个小步骤都很棒，今天也在稳稳发光呢。",
    "抬头看看远处 20 秒，让眼睛和心情一起喘口气吧。",
    "事情一件一件来，不用着急，小助手一直陪着你。",
    "泡杯热茶或热咖啡，暖暖手再继续，效率会更高喔。",
    "辛苦啦！记得按时吃饭，照顾好自己才是最重要的事。"
  ];

  let loading = false;
  let nextUpdate = 0;
  let quoteIndex = new Date().getMinutes() % COZY_QUOTES.length;
  let latestWeather = null;
  let showingCustomQuote = false;

  function timeGreeting() {
    const hour = new Date().getHours();
    if (hour < 6) return "夜深啦，注意休息喔 🌙";
    if (hour < 9) return "早安呀，元气满满开启今天 ☀️";
    if (hour < 12) return "上午好，慢慢来不着急 🌤️";
    if (hour < 14) return "午安，记得好好吃午饭歇一会 🍱";
    if (hour < 18) return "午后好，来杯暖饮提提神吧 ☕";
    if (hour < 21) return "傍晚辛苦啦，收尾顺利早点回家 🌇";
    return "晚上好，辛苦一天记得早点放松呀 🌙";
  }

  function forecastTemperature({ high, low }) {
    if (high === null) return `最低 ${low}℃`;
    if (low === null) return `最高 ${high}℃`;
    return `${low}–${high}℃`;
  }

  function applyCollapsed(collapsed) {
    if (!cozyBar || !cozyToggleBtn) return;
    cozyBar.classList.toggle("is-collapsed", collapsed);
    cozyToggleBtn.textContent = collapsed ? "展开暖心提示" : "收起";
    cozyToggleBtn.setAttribute("aria-expanded", String(!collapsed));
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {}
  }

  function updateGreeting() {
    if (cozyGreeting) cozyGreeting.textContent = timeGreeting();
  }

  function showWeather(weather) {
    latestWeather = weather;
    const observation = weather.current;
    const condition = byId("navbarWeatherCondition");
    condition.textContent = observation?.condition ?? weather.forecast[0]?.condition ?? "";
    condition.hidden = !condition.textContent;
    byId("navbarWeatherTemperature").textContent = observation ? `${observation.temperature}℃` : "预报";
    current.textContent = observation ? `${observation.date.slice(5)} ${observation.time} 实况 · ${observation.condition} ${observation.temperature}℃` : "";
    current.hidden = !observation;

    forecast.replaceChildren(...weather.forecast.map((day) => {
      const row = document.createElement("li");
      const label = day.label === "今天" && day.high === null ? "今晚" : day.label;
      row.textContent = `${label}预报 · ${day.condition} · ${forecastTemperature(day)}`;
      return row;
    }));
    forecast.hidden = !weather.forecast.length;
    byId("navbarWeatherReminder").textContent = weather.reminder;
    reminder.hidden = !weather.reminder;
    if (healingBox && healingText) {
      healingText.textContent = weather.healingTip || "";
      healingBox.hidden = !weather.healingTip;
    }
    status.hidden = Boolean(weather.reminder);
    status.textContent = weather.reminder ? "" : "Gemini 提醒暂未生成。";

    if (cozyWeatherChip) {
      const firstDay = weather.forecast[0];
      const tempPart = observation ? `${observation.condition} ${observation.temperature}℃` : (firstDay ? `${firstDay.condition} ${forecastTemperature(firstDay)}` : "天气已更新");
      const lowHint = firstDay && firstDay.low !== null ? ` · 最低 ${firstDay.low}℃` : "";
      cozyWeatherChip.textContent = `杭州 · ${tempPart}${lowHint}`;
    }
    if (cozyHealingTip && !showingCustomQuote) {
      cozyHealingTip.textContent = weather.healingTip || COZY_QUOTES[quoteIndex];
    }
    if (cozyWeatherBrief) {
      cozyWeatherBrief.textContent = weather.reminder ? `天气小贴士：${weather.reminder}` : "";
      cozyWeatherBrief.hidden = !weather.reminder;
    }
    if (cozyFooterNote && weather.healingTip) {
      cozyFooterNote.textContent = weather.healingTip;
    }
  }

  async function refresh() {
    if (loading || Date.now() < nextUpdate) return;
    loading = true;
    try {
      const response = await fetch("/api/weather-reminder");
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error();
      showWeather(data.weather);
      nextUpdate = Date.now() + (data.weather.reminder ? 30 : 10) * 60_000;
    } catch {
      status.hidden = false;
      status.textContent = "暂时无法获取杭州天气，可查看中国天气网预报。";
      if (cozyWeatherChip) cozyWeatherChip.textContent = "杭州天气待重试";
      if (cozyHealingTip && !showingCustomQuote) cozyHealingTip.textContent = COZY_QUOTES[quoteIndex];
    } finally {
      loading = false;
    }
  }

  cozyNextQuoteBtn?.addEventListener("click", () => {
    const pool = latestWeather?.healingTip
      ? [latestWeather.healingTip, ...COZY_QUOTES]
      : COZY_QUOTES;
    quoteIndex = (quoteIndex + 1) % pool.length;
    showingCustomQuote = true;
    if (cozyHealingTip) cozyHealingTip.textContent = pool[quoteIndex];
  });

  cozyToggleBtn?.addEventListener("click", () => {
    applyCollapsed(!cozyBar.classList.contains("is-collapsed"));
  });

  widget.addEventListener("toggle", () => { if (widget.open) refresh(); });
  widget.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !widget.open) return;
    widget.open = false;
    widget.querySelector("summary").focus();
  });
  document.addEventListener("click", (event) => {
    if (widget.open && !widget.contains(event.target)) {
      widget.open = false;
    }
  });

  updateGreeting();
  try {
    applyCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
  } catch {}
  refresh();
  setInterval(() => {
    updateGreeting();
    if (!document.hidden) refresh();
  }, 10 * 60_000);
})();
