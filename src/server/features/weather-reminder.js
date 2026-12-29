const { load } = require("cheerio");
const { TEXT_ONLY_FLAGS, parseAgyStructuredOutput, runAgyPrint } = require("./agy-cli");

const FORECAST_URL = "https://www.weather.com.cn/weather/101210101.shtml";
const OBSERVATION_URL = "https://d1.weather.com.cn/sk_2d/101210101.html";
const CITY = "杭州";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const CACHE_TTL = 30 * 60 * 1000;
const RETRY_TTL = 10 * 60 * 1000;
const REMINDER_SCHEMA = {
  type: "object",
  properties: {
    reminder: { type: "string" },
    healingTip: { type: "string" }
  },
  required: ["reminder"]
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
  let cached;
  let pending;

  async function read(url) {
    const response = await fetchImpl(url, {
      headers: { Referer: FORECAST_URL },
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw new Error("中国天气网暂不可用。");
    return response.text();
  }

  async function loadReminder() {
    const [current, forecast] = await Promise.all([
      read(OBSERVATION_URL).then((body) => parseObservation(body, now())).catch(() => null),
      read(FORECAST_URL).then((body) => parseForecast(body, now())).catch(() => [])
    ]);
    if (!current && !forecast.length) throw new Error("暂时无法获取杭州天气，请稍后重试。");

    const weather = { city: CITY, current, forecast, sourceUrl: FORECAST_URL };
    const prompt = [
      "请根据下面中国天气网的杭州实况与预报，用简体中文返回 JSON：",
      "1. reminder：一条天气提醒，给出与数据一致的简短穿衣或出行建议。区分当前实况和未来预报，今晚只有最低温时按夜间预报表述，省略缺失值，不推测降雨概率、气象预警或天气事实。只写一到两句纯文本，总长不超过90字。",
      "2. healingTip：一句温暖治愈的上班陪伴小提示，结合当前杭州天气氛围关心对方（如提醒喝口温水、活动肩颈、下班注意保暖等），自然轻快不夸张，不超过45字纯文本，不编造额外天气事实。",
      JSON.stringify(weather)
    ].join("\n");

    let reminder = "";
    let healingTip = "";
    try {
      const raw = await runAgy({ prompt, schema: REMINDER_SCHEMA, flags: TEXT_ONLY_FLAGS, timeoutMs: 45_000, printTimeout: "35s" });
      const result = parseAgyStructuredOutput(raw);
      if (typeof result?.reminder === "string") reminder = result.reminder.trim();
      if (typeof result?.healingTip === "string") healingTip = result.healingTip.trim();
    } catch {
      // Publish the source data while the reminder is unavailable.
    }

    const result = { ...weather, reminder, healingTip: healingTip || fallbackHealingTip(weather) };
    cached = { result, expiresAt: now() + (reminder ? CACHE_TTL : RETRY_TTL) };
    return result;
  }

  function get() {
    if (cached && now() < cached.expiresAt) return Promise.resolve(cached.result);
    if (!pending) pending = loadReminder().finally(() => { pending = null; });
    return pending;
  }

  return { get };
}

module.exports = { createWeatherReminder };
