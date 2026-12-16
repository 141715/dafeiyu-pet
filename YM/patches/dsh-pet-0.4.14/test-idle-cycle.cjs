/*
 * Offline harness for the DFY idle-attention patch in sprite/menu.js.
 * Loads the real desktop helper menu.js in a Node VM with tiny DOM/timer stubs
 * and checks the 15-minute 吃白饭 / 20-minute 自己玩游戏 thresholds, attention
 * reset, busy guards, persistence and cleanup.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const menuPath = process.argv[2] || path.join(__dirname, 'runtime', 'electron-helper', 'sprite', 'menu.js');
const code = fs.readFileSync(menuPath, 'utf8');
let now = 1_800_000_000_000;
const storage = new Map();
const listeners = new Map();
const timers = [];
const intervals = [];
const context = {
  console: { info() {}, warn() {}, error() {}, log() {} },
  Date: class FakeDate extends Date { static now() { return now; } },
  PetSprite: function PetSprite() {},
  S: {
    pick: (pool, avoid) => pool.find((n) => n !== avoid) || pool[0],
    isEventAnim: () => false,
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
  },
  document: {
    addEventListener: (type, fn) => { listeners.set(type, fn); },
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
        { id: '吃什么', actions: ['吃白饭', '吃Token'] },
        { id: '玩耍', actions: ['原地专心玩魔方', '原地蹲下玩玩具汽车', '玩游戏气急败坏', '下五子棋', '三球抛接', '踢毽子', '玩水枪', '抽陀螺'] },
      ],
      events: {},
      idle: ['悠闲哼歌'],
      turn: [],
      move: [],
      drag: [],
      clicks: [],
      impacts: [],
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
    stopMoveCalls: 0,
    stopMove() { this.stopMoveCalls += 1; },
    playOnce(name) { this.played.push(name); this.anim = name; },
  });
  return s;
}

const cycle = context.window.__dshPetDebug.idleCycle;
assert.ok(cycle, 'idle debug API exposed');
assert.equal(cycle.EAT_AFTER_MS, 15 * 60 * 1000);
assert.equal(cycle.GAME_AFTER_MS, 20 * 60 * 1000);
assert.equal(cycle.CHECK_MS, 5000);

const s = makeSprite();
s.playIdle();
assert.equal(s._idleCycleInit, true, 'playIdle initializes the idle cycle');
assert.equal(s.baseIdleCalls, 1, 'original playIdle still runs');
// playIdle now also initializes the auto-screen (1 s) and clock/weather (5 s)
// timers; use the sprite's own timer id to pick the idle-cycle interval.
const idleInterval = intervals[s._idleTimer - 1];
assert.ok(idleInterval && idleInterval.ms === cycle.CHECK_MS, 'idle interval registered');
assert.ok(timers.some((t) => t.ms === 2000), 'idle startup check scheduled');
assert.equal(s._idleStage, 'normal');

// 1 ms before 15 minutes: still normal.
now = s._idleLastAttention + cycle.EAT_AFTER_MS - 1;
cycle.checkIdle(s);
assert.equal(s.played.length, 0);
assert.equal(s._idleStage, 'normal');

// Exactly 15 minutes: eat white rice.
now = s._idleLastAttention + cycle.EAT_AFTER_MS;
idleInterval.fn();
assert.equal(s._idleStage, 'eat');
assert.deepEqual(s.played, ['吃白饭']);
assert.equal(s.stopMoveCalls, 1, 'stops roaming before idle action');

// While already playing it, no restart every tick.
idleInterval.fn();
assert.deepEqual(s.played, ['吃白饭']);

// After it ends and the normal chain picks another animation, eat again.
s.anim = '悠闲哼歌';
cycle.checkIdle(s);
assert.deepEqual(s.played, ['吃白饭', '吃白饭']);

// 20 minutes: switch to a solo game from the curated game pool.
now = s._idleLastAttention + cycle.GAME_AFTER_MS;
s.anim = '悠闲哼歌';
cycle.checkIdle(s);
assert.equal(s._idleStage, 'game');
assert.equal(s.played.length, 3);
assert.ok(cycle.GAME_ACTIONS.includes(s.played[2]), 'plays a game action at 20 min: ' + s.played[2]);
assert.ok(['原地专心玩魔方', '原地蹲下玩玩具汽车', '玩游戏气急败坏', '下五子棋', '三球抛接', '踢毽子', '玩水枪', '抽陀螺'].includes(s.played[2]));
const chosen = s.played[2];
cycle.checkIdle(s);
assert.equal(s.played.length, 3, 'does not restart the same current game animation');
s.anim = '悠闲哼歌';
cycle.checkIdle(s);
assert.equal(s.played.length, 4, 'repeats game phase while nobody interacts');
assert.ok(cycle.GAME_ACTIONS.includes(s.played[3]));

// Any direct input resets attention and ends the special phase.
now += 1000;
listeners.get('pointerdown')();
assert.equal(s._idleStage, 'normal');
assert.equal(s._idleLastAttention, now);
s.anim = '悠闲哼歌';
const before = s.played.length;
cycle.checkIdle(s);
assert.equal(s.played.length, before, 'no idle action after a fresh interaction');
now = s._idleLastAttention + cycle.EAT_AFTER_MS;
cycle.checkIdle(s);
assert.equal(s._idleStage, 'eat');
assert.equal(s.played.at(-1), '吃白饭', 'cycle can restart after attention');

// Busy guards: frozen/sleeping/drag/menu/third-party playback must not be interrupted.
for (const state of ['frozen', 'sleeping', 'menuOpen', 'justDragged', 'dragState.active', 'throwRef', 'playback']) {
  const t = makeSprite('busy-' + state);
  t.playIdle();
  t._idleLastAttention = now - cycle.GAME_AFTER_MS - 1;
  t.anim = '悠闲哼歌';
  t.played = [];
  if (state === 'dragState.active') t.dragState.active = true;
  else if (state === 'throwRef') t.throwRef = {};
  else if (state === 'playback') t.playback = 'p-1';
  else t[state] = true;
  cycle.checkIdle(t);
  assert.equal(t.played.length, 0, 'guard should block idle action: ' + state);
}

// Event animations (work status / balance) are left alone.
const eventSprite = makeSprite('event');
eventSprite.playIdle();
eventSprite._idleLastAttention = now - cycle.GAME_AFTER_MS - 1;
eventSprite.anim = '余额-钱袋满溢';
eventSprite.animations.events = { balance: ['余额-钱袋满溢'] };
context.S.isEventAnim = () => true;
cycle.checkIdle(eventSprite);
assert.equal(eventSprite.played.length, 0, 'event/work animation is not interrupted');
context.S.isEventAnim = () => false;

// Persisted last-attention time is respected across a helper restart.
const persisted = makeSprite('persisted');
now += 1_000_000;
storage.set('dfy-idle-attention:persisted', String(now - cycle.GAME_AFTER_MS - 5000));
const persistedIntervalStart = intervals.length;
persisted.playIdle();
assert.equal(persisted._idleStage, 'game', 'restart with stale last-attention starts in game stage');
cycle.checkIdle(persisted);
assert.equal(persisted.played.length, 1);
assert.ok(cycle.GAME_ACTIONS.includes(persisted.played[0]));

// dispose clears our interval and still runs the original dispose.
persisted.dispose();
assert.ok(intervals.slice(persistedIntervalStart).length >= 2, 'both idle and auto-screen intervals were registered');
for (const it of intervals.slice(persistedIntervalStart)) assert.equal(it.cleared, true, 'dispose clears every patch interval');
assert.equal(persisted.baseDisposed, true);

// The original action list contains these exact animation names.
const pkgConfig = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8') : '';
assert.ok(pkgConfig.includes('"吃白饭"'));
for (const game of cycle.GAME_ACTIONS) assert.ok(pkgConfig.includes('"' + game + '"'), 'missing animation in config: ' + game);

console.log('idle-cycle harness: PASS (15m 吃白饭 / 20m 自己玩游戏 / attention reset / busy guards / persistence / dispose)');
