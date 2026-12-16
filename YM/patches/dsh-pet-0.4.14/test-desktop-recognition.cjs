/*
 * Offline harness for the tiny dsh-pet "识别桌面" menu patch.
 * Loads the real runtime/electron-helper/sprite/menu.js in a Node VM with
 * minimal browser stubs and checks the capture -> chat -> auto-send wiring.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const menuPath = process.argv[2] || path.join(__dirname, 'runtime', 'electron-helper', 'sprite', 'menu.js');
const code = fs.readFileSync(menuPath, 'utf8');

class FakeEvent {
  constructor(type, init) {
    this.type = type;
    this.bubbles = !!(init && init.bubbles);
    this.key = init && init.key;
    this.code = init && init.code;
    this.keyCode = init && init.keyCode;
    this.which = init && init.which;
    this.defaultPrevented = false;
  }
  preventDefault() { this.defaultPrevented = true; }
}
class FakeInput {
  constructor() { this.value = ''; this.events = []; }
  dispatchEvent(ev) { this.events.push(ev); return !ev.defaultPrevented; }
}
class FakeMount {
  constructor(input, label) { this.label = label; this.input = input; this.el = { querySelector: (sel) => sel.includes('textarea') ? input : null }; this.closed = false; this.flashed = []; this.refreshed = 0; this.el.querySelector = () => input; }
  close() { this.closed = true; }
  flash(text) { this.flashed.push(text); }
  refreshLayout() { this.refreshed += 1; }
}

const windows = [];
const context = {
  console,
  PetSprite: function PetSprite() {},
  S: {},
  Event: FakeEvent,
  KeyboardEvent: FakeEvent,
  window: {
    setTimeout: (fn) => { fn(); return 1; },
    __dshPetDebug: {},
  },
  document: {},
};
vm.createContext(context);
vm.runInContext(code, context);

(async () => {
  const pet = Object.create(context.PetSprite.prototype);
  let captured = 0;
  pet.captureEncoded = async () => {
    captured += 1;
    return { base64: 'AAAA', mediaType: 'image/jpeg', bytes: 42, width: 1280, height: 720, previewUrl: 'data:image/jpeg;base64,AAAA' };
  };
  const oldMount = new FakeMount(new FakeInput(), 'old');
  pet.chatMount = oldMount;
  let opened = null;
  pet.showChatFromMenu = function (image, encoded) {
    const input = new FakeInput();
    const mount = new FakeMount(input, 'new');
    mount.encoded = encoded;
    mount.image = image;
    opened = mount;
    this.chatMount = mount;
  };
  await pet.recognizeDesktop();
  assert.equal(captured, 1, 'captures exactly one frame');
  assert.equal(oldMount.closed, true, 'closes stale chat instead of polluting typed text');
  assert.ok(opened, 'opens a fresh chat');
  assert.equal(opened.image, undefined, 'new chat opened without a File');
  assert.equal(opened.encoded.mediaType, 'image/jpeg', 'screenshot passed as initialEncoded');
  assert.equal(opened.encoded.base64, 'AAAA');
  assert.match(opened.input.value, /看看我的桌面/);
  assert.match(opened.input.value, /简要|简短/);
  assert.deepEqual(opened.input.events.map((e) => e.type + (e.key ? ':' + e.key : '')), ['input', 'keydown:Enter']);
  assert.equal(opened.input.events[1].bubbles, true);
  assert.equal(opened.input.events[1].defaultPrevented, false); // listener itself calls preventDefault
  assert.equal(opened.refreshed, 1, 'layout refreshed after prefilling');

  // capture failure path: no stale chat -> opens a dialog and flashes the reason
  const pet2 = Object.create(context.PetSprite.prototype);
  pet2.chatMount = null;
  pet2.captureEncoded = async () => { throw new Error('模拟截屏失败'); };
  let opened2 = null;
  pet2.showChatFromMenu = function () { const m = new FakeMount(new FakeInput(), 'err'); opened2 = m; this.chatMount = m; };
  await pet2.recognizeDesktop();
  assert.ok(opened2, 'failure still opens dialog');
  assert.equal(opened2.flashed.length, 1);
  assert.match(opened2.flashed[0], /截屏失败：模拟截屏失败/);

  // Persistent-chat companion behaviour: choosing 对话 again focuses the
  // existing dialog and never toggles it closed behind the user's back.
  const pet3 = Object.create(context.PetSprite.prototype);
  const focusTarget = { focusCalls: 0, focus() { this.focusCalls += 1; } };
  pet3.chatMount = {
    closed: false,
    close() { this.closed = true; },
    el: { querySelector: () => focusTarget },
  };
  pet3.showChatFromMenu();
  assert.equal(pet3.chatMount.closed, false, 'existing chat stays open');
  assert.equal(focusTarget.focusCalls, 1, 'existing chat input is focused');

  // sleeping/data safety: only one screenshot per invocation; no continuous timer created by patch.
  assert.equal(captured, 1);
  console.log('desktop-recognition harness: PASS (capture -> fresh chat -> prefilled prompt -> Enter send; failure path)');
})().catch((err) => { console.error(err); process.exit(1); });
