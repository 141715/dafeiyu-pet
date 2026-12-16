/*
 * Offline harness for the DFY clock + weather patch in sprite/menu.js.
 * Fake local clock / localStorage / showWhisper / weather bridge verify:
 *   - :00 and :30 time bubbles, no repeats inside the same half-hour slot
 *   - morning 08:00 / noon 12:00 / evening 20:00 scheduled weather reports
 *   - a late start within the first 30 minutes still reports that slot once
 *   - new official warnings + derived risks alert once, never re-alert for the
 *     same key, but a new alert title/publish-time alerts again
 *   - reports/alerts work without relying on model tokens
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const menuPath = process.argv[2] || path.join(__dirname, 'runtime', 'electron-helper', 'sprite', 'menu.js');
const code = fs.readFileSync(menuPath, 'utf8');
const storage = new Map();
let now = new Date(2026, 11, 17, 7, 55, 0).getTime(); // local 07:55 on 2026-12-17
const intervals = [];
const timers = [];
const fetchCalls = { n: 0 };
let brief = {
  ok: true,
  location: { city: '兰州市', district: '永登县', province: '甘肃省' },
  current: { summary: '霾', temperatureC: -10, apparentC: -17, humidityPercent: 82, windPower: '4-5', windDirection: '西北风', visibilityKm: 4.3, aqi: 111, aqiCategory: '轻度污染' },
  alerts: [
    { title: '道路结冰黄色预警', type: '道路结冰', level: '黄色', publishTime: '2026-12-17 06:30:00', publisher: '永登县气象台' },
    { title: '大雾黄色预警', type: '大雾', level: '黄色', publishTime: '2026-12-17 06:40:00', publisher: '永登县气象台' },
  ],
  forecast: { todayHigh: 1, todayLow: -8.4, tomorrowHigh: -2.8, tomorrowLow: -8, dayAfterHigh: -5.7, dayAfterLow: -12.7 },
  risks: [{ code: 'temperature-drop', level: 1, title: '降温提醒', detail: '后天最高气温将从今天约 1℃ 降低到 -5.7℃（变化约 6.7℃），注意及时调整衣物。' }],
};

class FakeDate extends Date {
  constructor(...args) { if (args.length === 0) super(now); else super(...args); }
  static now() { return now; }
}

const context = {
  console: { info() {}, warn() {}, error() {}, log() {} },
  Date: FakeDate,
  PetSprite: function PetSprite() {},
  S: { pick: (pool, avoid) => pool.find((n) => n !== avoid) || pool[0], isEventAnim: () => false },
  window: {
    __dshPetDebug: {},
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    setInterval: (fn, ms) => { intervals.push({ fn, ms, cleared: false }); return intervals.length; },
    clearInterval: (id) => { const t = intervals[id - 1]; if (t) t.cleared = true; },
    petBridge: {
      async getWeatherBrief() {
        fetchCalls.n += 1;
        return JSON.parse(JSON.stringify(brief));
      },
    },
  },
  document: {
    addEventListener() {},
    createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) }),
  },
};
vm.createContext(context);
context.PetSprite.prototype.playIdle = function baseIdle() {};
context.PetSprite.prototype.dispose = function baseDispose() {};
vm.runInContext(code, context);

const cycle = context.window.__dshPetDebug.timeWeather;
const s = Object.create(context.PetSprite.prototype);
Object.assign(s, {
  pet: { id: 'main' }, anim: '悠闲哼歌',
  animations: { categories: [{ id: '小动作', actions: ['悠闲哼歌'] }, { id: '吃什么', actions: ['吃白饭'] }], events: {}, idle: ['悠闲哼歌'], turn: [], move: [], drag: [], clicks: [], impacts: [] },
  ac: { signal: { aborted: false } }, dragState: { active: false, dragging: false }, justDragged: false, menuOpen: false, menuPending: false, throwRef: null, playback: null, frozen: false, sleeping: false,
  whispers: [], showWhisper(text, image, url, duration, anim) { this.whispers.push({ text, duration, anim, at: now }); },
  stopMove() {}, playOnce() {},
});
s.playIdle();

function setTime(h, m, second = 0, day = 17) {
  now = new Date(2026, 11, day, h, m, second, 0).getTime();
}
function lastText() { return s.whispers.at(-1).text; }
async function tick() { await cycle.twTick(s); }

(async () => {
  assert.ok(cycle, 'timeWeather debug API exposed');
  assert.equal(cycle.TICK_MS, 5000);
  assert.equal(cycle.WEATHER_CACHE_MS, 10 * 60 * 1000);
  assert.equal(cycle.ALERT_CHECK_MS, 10 * 60 * 1000);
  assert.equal(cycle.REPORT_WINDOW_MIN, 30);
  assert.equal(JSON.stringify(cycle.REPORT_HOURS), JSON.stringify({ 8: 'morning', 12: 'noon', 20: 'evening' }));
  assert.equal(cycle.weatherSlotAt(new Date(2026, 11, 17, 8, 0, 0)), 'morning');
  assert.equal(cycle.weatherSlotAt(new Date(2026, 11, 17, 8, 29, 0)), 'morning');
  assert.equal(cycle.weatherSlotAt(new Date(2026, 11, 17, 8, 30, 0)), null);
  assert.equal(cycle.weatherSlotAt(new Date(2026, 11, 17, 13, 0, 0)), null);

  // Initial tick at 07:55: fetches weather for the alert watcher and immediately
  // announces the active official warnings + the forecast-derived cooling risk.
  await tick();
  assert.equal(fetchCalls.n, 1);
  assert.equal(s.whispers.length, 1, 'initial alert bubble');
  let text = lastText();
  assert.match(text, /气象预警：道路结冰黄色预警、大雾黄色预警/);
  assert.match(text, /降温提醒：后天最高气温/);
  assert.match(text, /注意防滑/);
  assert.ok(s.whispers[0].duration >= 10000, 'long alert stays visible longer');
  assert.equal(s.whispers[0].anim, false, 'does not interrupt animation / does not require whisper pool');
  await tick();
  assert.equal(s.whispers.length, 1, 'same alerts do not repeat on next 5s tick');
  assert.equal(fetchCalls.n, 1, 'cached brief is reused inside cache window');

  // Morning report at exactly 08:00 combines the half-hour time with the weather.
  setTime(8, 0, 0);
  await tick();
  assert.equal(s.whispers.length, 2, 'morning report');
  text = lastText();
  assert.match(text, /^现在是 08:00。/);
  assert.match(text, /早上好/);
  assert.match(text, /兰州市现在霾/);
  assert.match(text, /今天 -8\.4～1℃/);
  assert.match(text, /明天 -8～-2\.8℃/);
  assert.match(text, /当前气象预警：道路结冰黄色预警、大雾黄色预警/);
  assert.match(text, /后天最高气温.*降低到 -5\.7℃/);
  assert.equal(storage.get('dfy-weather-reported:2026-12-17:morning'), '1');

  // Same half-hour / same report slot: no duplicates.
  setTime(8, 0, 5); await tick();
  setTime(8, 0, 10); await tick();
  setTime(8, 29, 59); await tick();
  assert.equal(s.whispers.length, 2, 'morning report is not repeated');

  // 08:30 is a pure time report (no weather window at minute 30).
  setTime(8, 30, 0); await tick();
  assert.equal(s.whispers.length, 3);
  assert.equal(lastText(), '现在是 08:30。');
  setTime(8, 30, 5); await tick();
  assert.equal(s.whispers.length, 3, 'time not repeated inside slot');

  // Noon and evening reports.
  setTime(12, 0, 0); await tick();
  assert.equal(s.whispers.length, 4);
  assert.match(lastText(), /^现在是 12:00。/);
  assert.match(lastText(), /中午好/);
  setTime(12, 30, 0); await tick();
  assert.equal(lastText(), '现在是 12:30。');
  setTime(20, 0, 0); await tick();
  assert.equal(s.whispers.length, 6);
  assert.match(lastText(), /^现在是 20:00。/);
  assert.match(lastText(), /晚上好/);

  // Regular half-hour time at a non-weather hour.
  setTime(20, 30, 0); await tick();
  assert.equal(lastText(), '现在是 20:30。');
  setTime(21, 0, 0); await tick();
  assert.equal(lastText(), '现在是 21:00。');
  const countAfterClock = s.whispers.length;

  // Next day morning: daily report again, while unchanged official alerts do not
  // produce a second immediate alert bubble (the report itself mentions them).
  setTime(8, 0, 0, 18); await tick();
  assert.equal(s.whispers.length, countAfterClock + 1);
  assert.match(lastText(), /^现在是 08:00。/);
  assert.match(lastText(), /早上好/);

  // A new alert publish time/title during the day triggers one immediate bubble;
  // a repeat tick does not re-alert it.
  setTime(13, 10, 0, 18);
  brief = {
    ...brief,
    alerts: [
      ...brief.alerts,
      { title: '暴雨橙色预警', type: '暴雨', level: '橙色', publishTime: '2026-12-18 13:00:00', publisher: '测试气象台' },
    ],
  };
  s._twBriefAt = 0; // force fresh bridge data
  await tick();
  assert.ok(s.whispers.slice(-2).some((w) => /暴雨橙色预警/.test(w.text)), 'new official alert is announced immediately');
  const afterNewAlert = s.whispers.length;
  await tick();
  assert.equal(s.whispers.length, afterNewAlert, 'new alert is announced only once');

  // Late boot within a report window: a fresh sprite on a new date has no
  // reported key for that date+slot and catches up the morning weather.
  const s2 = Object.create(context.PetSprite.prototype);
  Object.assign(s2, s, { whispers: [], _twInit: false, _twTimer: null, _twBusy: false, _twBrief: null, _twBriefAt: 0, _twWeatherPromise: null, _twClockSlot: null, _twAlertCheckedAt: 0 });
  s2.showWhisper = function showWhisper(text, image, url, duration, anim) { this.whispers.push({ text, duration, anim, at: now }); };
  now = new Date(2026, 11, 19, 8, 12, 0).getTime();
  s2.playIdle();
  assert.equal(s2._twClockSlot, Math.floor(now / 1800000));
  await cycle.twTick(s2);
  assert.ok(s2.whispers.some((w) => /早上好/.test(w.text) && !/^现在是/.test(w.text)), 'late morning report is caught up without a fresh clock edge');

  // dispose clears the time/weather interval alongside the other patches.
  const prevTimerId = s2._twTimer;
  s2.dispose();
  assert.equal(intervals[prevTimerId - 1].cleared, true, 'dispose clears clock/weather interval');

  console.log('clock-weather harness: PASS (half-hour time / 08-12-20 reports / alerts once / weather cache / late catch-up / dispose)');
})().catch((err) => { console.error(err); process.exit(1); });
