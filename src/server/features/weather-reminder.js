const { load } = require("cheerio");
const { TEXT_ONLY_FLAGS, parseAgyStructuredOutput, runAgyPrint } = require("./agy-cli");

const FORECAST_URL = "https://www.weather.com.cn/weather/101210101.shtml";
const OBSERVATION_URL = "https://d1.weather.com.cn/sk_2d/101210101.html";
const CITY = "杭州";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WEATHER_TTL = 30 * 60 * 1000;
const NOTE_TTL = 2 * HOUR;
const RETRY_TTL = 10 * 60 * 1000;
const REMINDER_SCHEMA = {
  type: "object",
  properties: {
    reminder: { type: "string" },
    healingTip: { type: "string" }
  },
  required: ["reminder", "healingTip"]
};
const NOTE_SCHEMA = {
  type: "object",
  properties: { healingTip: { type: "string" } },
  required: ["healingTip"]
};

function fallbackHealingTip(weather) {
  const condition = weather.current?.condition || weather.forecast?.[0]?.condition || "";
  const temp = weather.current?.temperature ?? weather.forecast?.[0]?.low ?? null;
  if (/雨|雪/.test(condition)) return "窗外有点湿冷，室内安安心心慢慢来，出门记得带好雨具呀。";
  if (temp !== null && temp <= 10) return "天气微凉，记得泡杯热饮暖暖手，忙完这一小步也夸夸自己吧。";
  if (/晴/.test(condition)) return "今天光线不错，忙里偷闲抬头看看窗外，让眼睛和心情一起晒晒太阳吧。";
  return "工作再忙也要记得喝口温水、活动一下肩颈，今天也在稳稳发光呀。";
}

function localDate(now) {
  return new Date(now + 8 * HOUR).toISOString().slice(0, 10);
}

function temperature(value) {
  const match = String(value ?? "").trim().match(/^(-?\d+(?:\.\d+)?)\s*℃?$/);
  return match ? Number(match[1]) : null;
}

function parseObservation(body, now) {
  const match = body.match(/^\s*var dataSK\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!match) return null;
  const record = JSON.parse(match[1]);
  const date = String(record.date).match(/^(\d+)月(\d+)日/);
  const degrees = temperature(record.temp);
  if (record.city !== "101210101" || !date || degrees === null || !record.weather || !/^\d{2}:\d{2}$/.test(record.time)) return null;
  const monthDay = `${date[1].padStart(2, "0")}-${date[2].padStart(2, "0")}`;
  const day = [localDate(now), localDate(now - DAY)].find((item) => item.endsWith(monthDay));
  const recordedAt = Date.parse(`${day}T${record.time}:00+08:00`);
  if (!Number.isFinite(recordedAt) || recordedAt > now + 10 * 60_000 || now - recordedAt > 3 * HOUR) return null;
  return { condition: record.weather, temperature: degrees, date: day, time: record.time };
}

function parseForecast(body, now) {
  const $ = load(body);
  const updateTime = String($("#fc_3h_internal_update_time").first().val() || "");
  const updatedAt = Date.parse(`${updateTime.replace(" ", "T")}:00+08:00`);
  if (!Number.isFinite(updatedAt) || updatedAt > now + HOUR || now - updatedAt > DAY) return [];

  return $("#7d ul.t > li").slice(0, 2).toArray().flatMap((element) => {
    const item = $(element);
    const heading = item.find("h1").text().trim();
    const dayOffset = heading.includes("明天") ? DAY : 0;
    const date = localDate(now + dayOffset);
    const label = dayOffset ? "明天" : "今天";
    const condition = item.find(".wea").text().trim();
    const high = temperature(item.find(".tem span").text());
    const low = temperature(item.find(".tem i").text());
    if (!heading.startsWith(`${Number(date.slice(-2))}日`) || !heading.includes(label)
      || !condition || (high === null && low === null)) return [];
    return [{ label, date, condition, high, low }];
  });
}

function createWeatherReminder({ fetchImpl = fetch, runAgy = runAgyPrint, now = Date.now } = {}) {
  // Share one note across tabs and both consoles, independently of weather updates.
  let cached = { city: CITY, sourceUrl: FORECAST_URL, current: null, forecast: [], nextWeatherAt: 0, nextNoteAt: 0 };
  let pending;
  let pendingNote;
  let previousNote = "";

  async function writeNote(weather, withReminder = false) {
    const localTime = new Date(now() + 8 * HOUR).toISOString().slice(0, 16).replace("T", " ");
    const prompt = [
      "你是工作台里陪伴上班的柯基 Neno。用简体中文返回 JSON。只写便签内容，不要称呼、署名、表情、引号或 Markdown。",
      `现在是杭州时间 ${localTime}。healingTip 是写给坐在电脑前的朋友的一张小便签，18 至 45 字，像熟悉的同事随手写下的一两句轻声问候。`,
      "可以从杯子、窗边的光、小狗打盹、休息时的小期待等日常细节里选一个。语气温暖自然，偶尔俏皮。不要催促工作，不要说教或堆砌励志口号，不假定对方的经历和心情。夜间不鼓励熬夜。",
      weather ? "可轻轻带到当前天气，区分实况与预报，不重复报温度和穿衣建议。" : "没有天气资料，不推断天气或气温。",
      previousNote && `换一个意象和说法，不要重复上一张便签 ${JSON.stringify(previousNote)}。`,
      withReminder && "另写 reminder 作为独立的天气提醒，依据下面中国天气网的杭州数据给出简短出行建议，区别实况和预报。今晚只有最低温时按夜间预报表述，不推测降雨概率或气象预警。纯文本，不超过 70 字。",
      weather && JSON.stringify(weather)
    ].filter(Boolean).join("\n");
    const raw = await runAgy({
      prompt, schema: withReminder ? REMINDER_SCHEMA : NOTE_SCHEMA,
      flags: TEXT_ONLY_FLAGS, timeoutMs: 45_000, printTimeout: "35s"
    });
    const result = parseAgyStructuredOutput(raw);
    const text = typeof result?.healingTip === "string" ? result.healingTip.replace(/\s+/g, " ").trim() : "";
    if (!text || text.length > 90 || text === previousNote) throw new Error("未生成新的便签。");
    previousNote = text;
    return {
      healingTip: text, noteSource: "gemini",
      reminder: typeof result?.reminder === "string" ? result.reminder.trim() : ""
    };
  }

  async function generateNote() {
    const { current, forecast, nextWeatherAt } = cached;
    const context = now() < nextWeatherAt && (current || forecast.length)
      ? { city: CITY, current, forecast, sourceUrl: FORECAST_URL }
      : null;
    const { healingTip, noteSource, reminder } = await writeNote(context, Boolean(context));
    const noteGeneratedAt = now();
    const note = { healingTip, noteSource, noteGeneratedAt, nextNoteAt: noteGeneratedAt + NOTE_TTL, noteStale: false };
    cached = { ...cached, ...note, reminder: context && cached.nextWeatherAt === nextWeatherAt ? reminder : "" };
    return note;
  }

  function nextNote() {
    if (!pendingNote) pendingNote = generateNote().finally(() => { pendingNote = null; });
    return pendingNote;
  }

  async function read(url) {
    const response = await fetchImpl(url, {
      headers: { Referer: FORECAST_URL },
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw new Error("中国天气网暂不可用。");
    return response.text();
  }

  async function loadWeather() {
    const [current, forecast] = await Promise.all([
      read(OBSERVATION_URL).then((body) => parseObservation(body, now())).catch(() => null),
      read(FORECAST_URL).then((body) => parseForecast(body, now())).catch(() => [])
    ]);
    const unchanged = current?.condition === cached.current?.condition &&
      current?.temperature === cached.current?.temperature &&
      JSON.stringify(forecast) === JSON.stringify(cached.forecast);
    cached = {
      ...cached, current, forecast,
      reminder: unchanged ? cached.reminder || "" : "",
      nextWeatherAt: now() + (current || forecast.length ? WEATHER_TTL : RETRY_TTL)
    };
  }

  async function loadReminder() {
    if (now() >= cached.nextWeatherAt) await loadWeather();
    if (now() >= cached.nextNoteAt) {
      try {
        await nextNote();
      } catch {
        const keep = cached.noteSource === "gemini";
        cached = {
          ...cached,
          healingTip: keep ? cached.healingTip : fallbackHealingTip(cached),
          noteSource: keep ? "gemini" : "local",
          noteStale: true, nextNoteAt: now() + RETRY_TTL
        };
      }
    }
    return cached;
  }

  function get() {
    if (now() < cached.nextWeatherAt && now() < cached.nextNoteAt) return Promise.resolve(cached);
    if (!pending) pending = loadReminder().finally(() => { pending = null; });
    return pending;
  }

  return { get, nextNote };
}

module.exports = { createWeatherReminder };
