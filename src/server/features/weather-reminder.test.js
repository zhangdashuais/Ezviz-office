const assert = require("node:assert/strict");
const test = require("node:test");
const { createWeatherReminder } = require("./weather-reminder");

const now = () => Date.parse("2026-12-29T18:20:00+08:00");
const forecast = `<input id="fc_3h_internal_update_time" value="2026-12-29 18:00">
<div id="7d"><ul class="t">
<li><h1>29日（今天）</h1><p class="wea">多云</p><p class="tem"><i>4℃</i></p></li>
<li><h1>30日（明天）</h1><p class="wea">晴转多云</p><p class="tem"><span>14℃</span>/<i>4℃</i></p></li>
</ul></div>`;

test("weather reminder grounds Gemini in fresh observations and shares cached results", async () => {
  let weatherRequests = 0;
  let geminiRequests = 0;
  const feature = createWeatherReminder({
    now,
    fetchImpl: async (url) => {
      weatherRequests += 1;
      return new Response(url.includes("sk_2d")
        ? 'var dataSK={"city":"101210101","weather":"晴","temp":"9","date":"12月29日(星期二)","time":"18:10"}'
        : forecast);
    },
    runAgy: async ({ prompt }) => {
      geminiRequests += 1;
      const input = JSON.parse(prompt.split("\n").at(-1));
      assert.equal(input.current.temperature, 9);
      assert.equal(input.forecast[0].high, null);
      assert.equal(input.forecast[1].high, 14);
      return JSON.stringify({
        status: "SUCCESS",
        structured_output: {
          reminder: "今晚偏冷，出门带外套。",
          healingTip: "天凉啦，记得喝口热茶暖暖手，慢慢做不着急。"
        }
      });
    }
  });
  const [first, second] = await Promise.all([feature.get(), feature.get()]);
  assert.equal(first, second);
  assert.equal(await feature.get(), first);
  assert.equal(first.reminder, "今晚偏冷，出门带外套。");
  assert.equal(first.healingTip, "天凉啦，记得喝口热茶暖暖手，慢慢做不着急。");
  assert.equal(weatherRequests, 2);
  assert.equal(geminiRequests, 1);
});

test("weather reminder keeps the verified forecast when the observation is stale and Gemini is unavailable", async () => {
  let promptWeather;
  const feature = createWeatherReminder({
    now,
    fetchImpl: async (url) => new Response(url.includes("sk_2d")
      ? 'var dataSK={"city":"101210101","weather":"雨","temp":"12","date":"12月28日(星期一)","time":"18:20"}'
      : forecast),
    runAgy: async ({ prompt }) => {
      promptWeather = JSON.parse(prompt.split("\n").at(-1));
      throw new Error("offline");
    }
  });
  const weather = await feature.get();
  assert.equal(promptWeather.current, null);
  assert.equal(weather.current, null);
  assert.equal(weather.forecast[0].condition, "多云");
  assert.equal(weather.reminder, "");
  assert.ok(weather.healingTip.length > 0);
});
