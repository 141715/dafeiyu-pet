/*
 * Offline harness for the DFY automatic screen-talk patch (v2) in sprite/menu.js.
 * Fake clock / Image / canvas / fetch verify:
 *   - 1 s local polling; a new static screen only triggers after it has been
 *     stable for a full 3 seconds (not at 1 s or 2 s);
 *   - her own 10 s bubble / static-suppression window does not re-trigger;
 *   - a later new static screen can trigger again after suppression;
 *   - a continuously changing game/video triggers every 3 s (never overlapping
 *     requests when a reply is slow);
 *   - direct interaction quiet gate, open-chat reset, busy guard, toggle off.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const menuPath = process.argv[2] || path.join(__dirname, 'runtime', 'electron-helper', 'sprite', 'menu.js');
const code = fs.readFileSync(menuPath, 'utf8');
let now = 1_800_000_000_000;
let frameGray = 40;
let mouseIdleMs = 10000;
const storage = new Map();
const intervals = [];
const timers = [];
const requests = [];
const logs = [];

class FakeImage {
  set src(value) { this._src = value; }
  async decode() { return undefined; }
}

const context = {
  console: { info: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')), log() {} },
  Date: class FakeDate extends Date { static now() { return now; } },
  PetSprite: function PetSprite() {},
  S: { pick: (pool, avoid) => pool.find((n) => n !== avoid) || pool[0], isEventAnim: () => false },
  BASE: 'http://127.0.0.1:1/mock',
  Image: FakeImage,
  AbortSignal,
  fetch: async (url, opts) => {
    requests.push({ url, body: JSON.parse(opts.body), at: now });
    return { ok: true, status: 200, async json() { return { ok: true, text: '主人正在忙呀，我陪你。' }; } };
  },
  window: {
    __dshPetDebug: {},
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    setInterval: (fn, ms) => { intervals.push({ fn, ms, cleared: false }); return intervals.length; },
    clearInterval: (id) => { const t = intervals[id - 1]; if (t) t.cleared = true; },
    petBridge: { async getPointerIdleMs() { return mouseIdleMs; } },
  },
  document: {
    addEventListener() {},
    createElement: (tag) => {
      if (tag !== 'canvas') return {};
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage() {},
          getImageData: (x, y, w, h) => {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < data.length; i += 4) {
              data[i] = frameGray;
              data[i + 1] = frameGray;
              data[i + 2] = frameGray;
              data[i + 3] = 255;
            }
            return { data };
          },
        }),
      };
    },
  },
};
vm.createContext(context);
context.PetSprite.prototype.playIdle = function baseIdle() { this.baseIdleCalls = (this.baseIdleCalls || 0) + 1; };
context.PetSprite.prototype.dispose = function baseDispose() { this.baseDisposed = true; };
vm.runInContext(code, context);

function makeSprite(id = 'main') {
  const s = Object.create(context.PetSprite.prototype);
  Object.assign(s, {
    pet: { id },
    anim: '悠闲哼歌',
    animations: {
      categories: [
        { id: '小动作', actions: ['悠闲哼歌'] },
        { id: '吃什么', actions: ['吃白饭'] },
        { id: '玩耍', actions: ['原地专心玩魔方', '原地蹲下玩玩具汽车', '玩游戏气急败坏', '下五子棋', '三球抛接', '踢毽子', '玩水枪', '抽陀螺'] },
      ],
      events: {},
      idle: ['悠闲哼歌'], turn: [], move: [], drag: [], clicks: [], impacts: [],
    },
    ac: { signal: { aborted: false } },
    dragState: { active: false, dragging: false },
    justDragged: false,
    menuOpen: false,
    menuPending: false,
    throwRef: null,
    playback: null,
    frozen: false,
    sleeping: false,
    played: [],
    whispers: [],
    stopMove() {},
    playOnce(name) { this.played.push(name); this.anim = name; },
    showWhisper(...args) { this.whispers.push(args); },
    async captureEncoded(fast) {
      this.captureCalls = this.captureCalls || [];
      this.captureCalls.push(!!fast);
      return { base64: 'AAAA', mediaType: 'image/jpeg', bytes: 12, width: fast ? 480 : 1920, height: fast ? 270 : 1080, previewUrl: 'data:image/jpeg;base64,AAAA' };
    },
  });
  return s;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
async function tick(s) {
  await context.window.__dshPetDebug.autoScreen.autoScreenTick(s);
  await flush();
}
function quiet(s) { s._idleLastAttention = now - 60000; }

(async () => {
  const cycle = context.window.__dshPetDebug.autoScreen;
  assert.ok(cycle, 'autoScreen debug API exposed');
  assert.equal(cycle.CHECK_MS, 1000);
  assert.equal(cycle.STABLE_MS, 3000);
  assert.equal(cycle.DYNAMIC_COOLDOWN_MS, 3000);
  assert.equal(cycle.STATIC_SUPPRESSION_MS, 25000);
  assert.equal(cycle.AFTER_REPLY_STATIC_HOLD_MS, 15000);
  assert.equal(cycle.QUIET_MS, 3000);
  assert.equal(cycle.MOUSE_IDLE_REQUIRED_MS, 800);
  assert.equal(cycle.CHANGE_THRESHOLD, 0.006);
  assert.equal(cycle.MOTION_THRESHOLD, 0.02);
  assert.equal(cycle.PROMPT_PREFIX, '【自动看屏触发】');
  assert.equal(cycle.screenChanged([40, 40, 40, 40], [40, 40, 40, 40]), false);
  assert.equal(cycle.screenChanged([40, 40, 40, 40], [40, 40, 200, 200]), true);
  assert.equal(cycle.screenChanged(null, [40, 40]), true);
  // The v2 key is kept for the toggle; default is enabled again now that
  // capture is gated on a stationary mouse.
  storage.set('dfy-auto-screen-enabled-v2', '1');
  // Typing a few characters changes only a small area: it counts as a changed
  // screen but not as game/video motion; a large-area change does.
  const oldFrame = new Array(64 * 36).fill(40);
  const typedFrame = new Array(64 * 36).fill(40);
  for (let i = 0; i < 20; i += 1) typedFrame[i] = 220; // 0.87% of cells
  assert.equal(cycle.screenChanged(oldFrame, typedFrame), true);
  assert.equal(cycle.motionChanged(oldFrame, typedFrame), false, 'small typing change is not dynamic mode');
  const motionFrame = new Array(64 * 36).fill(40);
  for (let i = 0; i < 120; i += 1) motionFrame[i] = 220; // 5.2% of cells
  assert.equal(cycle.motionChanged(oldFrame, motionFrame), true, 'large-area movement is dynamic mode');

  // ---------- Static new screen: must stay stable for 3 full seconds ----------
  const s = makeSprite();
  s.playIdle();
  assert.equal(s._autoScreenInit, true);
  assert.ok(intervals.some((it) => it.ms === 5000), 'idle interval registered');
  assert.ok(intervals.some((it) => it.ms === 1000), 'auto screen polls every second');
  assert.equal(s._autoScreenBaseline, null);
  // Moving mouse: getPointerIdleMs() < 800 -> no capture at all.
  quiet(s); frameGray = 40; mouseIdleMs = 100;
  await tick(s);
  assert.equal(s._autoScreenBaseline, null, 'no observation while mouse is moving');
  assert.equal(s.captureCalls, undefined, 'no screen capture at all while mouse is moving');
  // Mouse has now been still >= 800ms -> the next tick captures the baseline.
  mouseIdleMs = 10000;
  quiet(s); frameGray = 40;
  await tick(s);
  assert.equal(s._autoScreenBaseline.length, 64 * 36, '64x36 fingerprint stored');
  assert.equal(requests.length, 0, 'initial baseline never calls the model');
  assert.ok(s.captureCalls.at(-1) === true, 'local check requests fast preview');
  // A moving mouse again suppresses a changed-screen capture.
  const capturesBeforeGate = s.captureCalls.length;
  now += 1000; quiet(s); frameGray = 200; mouseIdleMs = 50;
  await tick(s);
  assert.equal(s.captureCalls.length, capturesBeforeGate, 'moving mouse suppresses preview capture');
  assert.equal(requests.length, 0);
  mouseIdleMs = 10000;

  // A new screen appears at t+1; it must not trigger yet.
  now += 1000; quiet(s); frameGray = 200; await tick(s);
  assert.equal(requests.length, 0, 'new screen does not trigger immediately');
  now += 1000; quiet(s); await tick(s);
  assert.equal(requests.length, 0, 'still stable but only 1s');
  now += 1000; quiet(s); await tick(s);
  assert.equal(requests.length, 0, 'still stable but only 2s');
  now += 1000; quiet(s); await tick(s);
  assert.equal(requests.length, 1, 'new static screen triggers after exactly 3 stable seconds');
  assert.match(requests[0].url, /\/chat\?pet=main&surface=desktop$/);
  assert.ok(requests[0].body.text.startsWith('【自动看屏触发】'));
  assert.equal(requests[0].body.attachment.mediaType, 'image/jpeg');
  assert.ok(s.captureCalls.includes(false), 'at trigger it also takes a full-resolution capture for the model');
  assert.ok(logs.some((l) => l.includes('新画面稳定 3 秒')));
  const triggerAt = now;

  // Simulate her 10-second reply bubble: screen differs from baseline for 10s.
  for (let i = 1; i <= 10; i += 1) {
    now += 1000; quiet(s); frameGray = 210; await tick(s);
  }
  assert.equal(requests.length, 1, 'her own bubble never re-triggers');
  // Bubble disappears at t+11..: back to the baseline.
  for (let i = 1; i <= 8; i += 1) {
    now += 1000; quiet(s); frameGray = 200; await tick(s);
  }
  assert.equal(requests.length, 1, 'same static screen is not repeated');

  // A real new static screen later (after the 25 s static suppression) triggers again.
  now = triggerAt + 26000; quiet(s); frameGray = 230; await tick(s);
  now += 1000; quiet(s); await tick(s);
  now += 1000; quiet(s); await tick(s);
  assert.equal(requests.length, 1, 'new static screen still waiting for its 3s stability');
  now += 1000; quiet(s); await tick(s);
  assert.equal(requests.length, 2, 'new static screen after suppression triggers again');
  assert.equal(requests[1].at, now);

  // ---------- Dynamic game / video: every 3 seconds ----------
  const v = makeSprite('video');
  v.playIdle();
  now += 100000; quiet(v); frameGray = 40;
  await tick(v); // initial baseline
  assert.equal(requests.length, 2, 'video baseline does not call');
  for (let i = 1; i <= 6; i += 1) {
    now += 1000; quiet(v); frameGray = 80 + (i % 4) * 40;
    await tick(v);
    if (i < 3) assert.equal(requests.length, 2, 'dynamic mode waits 3s before first trigger, i=' + i);
  }
  // Trigger at i=4 (3s after first changed frame) and i=7 (another 3s later).
  assert.equal(requests.length, 3, 'first dynamic (video) trigger at 3s');
  for (let i = 7; i <= 10; i += 1) {
    now += 1000; quiet(v); frameGray = 80 + (i % 4) * 40;
    await tick(v);
    if (i < 10) assert.equal(requests.length, 4, 'dynamic cooldown between 3s ticks, i=' + i);
  }
  assert.equal(requests.length, 5, 'dynamic mode triggers again 3 seconds later');
  assert.ok(logs.some((l) => l.includes('动态画面（视频/游戏）3 秒节拍')));
  assert.equal(v._autoScreenStaticSuppressUntil > now, true, 'after-reply static hold set');

  // Direct interaction quiet gate: recent input blocks one tick.
  const beforeQuiet = requests.length;
  now += 1000; v._idleLastAttention = now - 1500; frameGray = 240; await tick(v);
  assert.equal(requests.length, beforeQuiet, 'recent direct interaction blocks proactive call');

  // Open chat dialog: observations reset and no model call; after closing, first
  // tick becomes the new baseline rather than treating the old screen as new.
  quiet(v); v.chatMount = { el: {} }; await tick(v);
  assert.equal(v._autoScreenBaseline, null, 'open chat resets screen baseline');
  assert.equal(requests.length, beforeQuiet);
  v.chatMount = null; frameGray = 180; quiet(v); await tick(v);
  assert.equal(requests.length, beforeQuiet, 'first frame after chat close is baseline only');

  // Toggle off via the menu action stops all checks.
  cycle.toggleAutoScreen(v);
  assert.equal(storage.get('dfy-auto-screen-enabled-v2'), '0');
  assert.equal(cycle.enabled(v), false);
  assert.equal(v.whispers.length, 1);
  frameGray = 230; quiet(v); await tick(v);
  assert.equal(requests.length, beforeQuiet, 'toggle off stops proactive calls');
  cycle.toggleAutoScreen(v);
  assert.equal(storage.get('dfy-auto-screen-enabled-v2'), '1');
  assert.equal(v.whispers.length, 2);

  // Busy guards.
  for (const state of ['sleeping', 'frozen', 'menuOpen']) {
    const t = makeSprite('busy-' + state);
    t.playIdle();
    now += 5000; quiet(t);
    t[state] = true;
    frameGray = 230; await tick(t);
    assert.equal(requests.length, beforeQuiet, 'busy guard blocks auto screen: ' + state);
  }

  // Slow model reply: while one request is in flight, no second overlapping trigger.
  // A pending fetch is simulated by a manually controlled promise.
  const slow = makeSprite('slow');
  let release;
  context.fetch = async (url, opts) => {
    requests.push({ url, body: JSON.parse(opts.body), at: now });
    await new Promise((resolve) => { release = resolve; });
    return { ok: true, status: 200, async json() { return { ok: true, text: '慢慢说。' }; } };
  };
  slow.playIdle(); now += 10000; quiet(slow); frameGray = 40; await tick(slow);
  for (let i = 1; i <= 4; i += 1) { now += 1000; quiet(slow); frameGray = 30 + i * 30; await tick(slow); }
  const slowCount = requests.length;
  assert.equal(slow._autoScreenRequestInFlight, true, 'slow reply leaves one request in flight');
  const slowFrames = [180, 210, 70, 100];
  for (let i = 5; i <= 8; i += 1) { now += 1000; quiet(slow); frameGray = slowFrames[i - 5]; await tick(slow); }
  assert.equal(requests.length, slowCount, 'no overlapping request while previous reply is in flight');
  release();
  await flush();
  assert.equal(slow._autoScreenRequestInFlight, false);
  // Next tick after the reply should immediately re-trigger because the screen
  // has kept moving for >3s while the request was in flight.
  now += 1000; quiet(slow); frameGray = 250; await tick(slow);
  assert.equal(requests.length, slowCount + 1, 'after slow reply finishes, dynamic talk resumes immediately');

  console.log('auto-screen v2 harness: PASS (1s poll / 3s stable / dynamic 3s cadence / no overlap / no self-bubble loop / gates / toggle)');
})().catch((err) => { console.error(err); process.exit(1); });
