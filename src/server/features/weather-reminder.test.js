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

test("manual notes ask Gemini for fresh text without fetching the weather again", async () => {
  let reads = 0;
  const prompts = [];
  const feature = createWeatherReminder({
    now,
    fetchImpl: async url => {
      reads += 1;
      return new Response(url.includes("sk_2d") ? "" : forecast);
    },
    runAgy: async ({ prompt }) => {
      prompts.push(prompt);
      return JSON.stringify({ status: "SUCCESS", structured_output: {
        reminder: "今晚出门添件外套。", healingTip: prompts.length === 1 ? "一杯热茶" : "趴在窗边的小狗"
      } });
    }
  });
  const first = await feature.get();
  assert.equal(first.noteSource, "gemini");
  const [a, b] = await Promise.all([feature.nextNote(), feature.nextNote()]);
  assert.deepEqual(a, b);
  assert.equal(a.healingTip, "趴在窗边的小狗");
  assert.match(prompts[1], /一杯热茶/);
  assert.match(prompts[1], /18:20/);
  assert.equal((await feature.get()).healingTip, a.healingTip);
  assert.equal(reads, 2);
  assert.equal(prompts.length, 2);
});

test("a note can be generated without weather data", async () => {
  const feature = createWeatherReminder({
    now,
    fetchImpl: async () => { throw new Error("offline"); },
    runAgy: async ({ prompt }) => {
      assert.match(prompt, /没有天气资料/);
      return JSON.stringify({ status: "SUCCESS", structured_output: { healingTip: "给自己留一会儿发呆的时间吧。" } });
    }
  });
  assert.equal((await feature.nextNote()).noteSource, "gemini");
});

test("weather refreshes independently and both consoles share each two-hour note", async () => {
  const minute = 60_000;
  let clock = now();
  let calls = 0;
  let reads = 0;
  const feature = createWeatherReminder({
    now: () => clock,
    fetchImpl: async url => {
      reads++;
      return new Response(url.includes("sk_2d") ? "" : forecast);
    },
    runAgy: async () => JSON.stringify({
      status: "SUCCESS", structured_output: { healingTip: "便签 " + ++calls, reminder: "注意保暖。" }
    })
  });
  const initial = await feature.get();
  assert.equal(initial.nextNoteAt, clock + 120 * minute);
  clock += 30 * minute;
  assert.equal((await feature.get()).healingTip, initial.healingTip);
  assert.equal(reads, 4);
  assert.equal(calls, 1);
  clock = initial.nextNoteAt;
  const [home, monitor] = await Promise.all([feature.get(), feature.get()]);
  assert.equal(home.healingTip, "便签 2");
  assert.equal(home, monitor);
  assert.equal(calls, 2);
  clock += 15 * minute;
  const manual = await feature.nextNote();
  assert.equal(manual.nextNoteAt, clock + 120 * minute);
  clock = home.nextNoteAt;
  assert.equal((await feature.get()).healingTip, manual.healingTip);
  assert.equal(calls, 3);
});

test("keep the last note when regeneration fails and share the retry delay", async () => {
  let clock = now();
  let calls = 0;
  const feature = createWeatherReminder({
    now: () => clock,
    fetchImpl: async () => { throw new Error("no weather"); },
    runAgy: async () => {
      if (++calls > 1) throw new Error("offline");
      return JSON.stringify({ status: "SUCCESS", structured_output: { healingTip: "给自己倒杯热茶吧。" } });
    }
  });
  const first = await feature.get();
  clock = first.nextNoteAt;
  const retry = await feature.get();
  assert.equal(retry.noteStale, true);
  assert.equal(retry.healingTip, first.healingTip);
  assert.equal((await feature.get()).nextNoteAt, clock + 10 * 60_000);
  assert.equal(calls, 2);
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
