'use strict';

/**
 * The page that asks Chrome for the microphone (ui/microphone-permission.*).
 * Chrome shows no such prompt for a frame on a page or an offscreen document,
 * so the first press of the mic opens this tab. It asks once, lets the probe go,
 * tells the worker (utils/voice-session.js) and closes itself.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const UI = path.join(__dirname, '../extension/ui');
const source = fs.readFileSync(path.join(UI, 'microphone-permission.js'), 'utf8');
const html = fs.readFileSync(path.join(UI, 'microphone-permission.html'), 'utf8');
const Voice = require('../extension/utils/voice-session.js');

const settle = () => new Promise((resolve) => setImmediate(resolve));

function button(classes = []) {
  const listeners = {};
  const names = new Set(classes);
  return {
    disabled: false,
    textContent: '',
    classList: {
      add: (name) => names.add(name),
      contains: (name) => names.has(name),
      toggle: (name, on) => { if (on) names.add(name); else names.delete(name); }
    },
    addEventListener(type, handler) { listeners[type] = handler; },
    click: () => listeners.click()
  };
}

async function open({ state = 'prompt', error = null } = {}) {
  const seen = { asked: 0, stopped: 0, sent: [], removed: [], created: [], timers: [] };
  const elements = { allowMicBtn: button(), openSettingsBtn: button(['hidden']), status: { textContent: '', className: '' } };
  const context = vm.createContext({
    document: { getElementById: (id) => elements[id] },
    navigator: {
      permissions: { query: async ({ name }) => { assert.equal(name, 'microphone'); return { state }; } },
      mediaDevices: {
        async getUserMedia(constraints) {
          seen.asked += 1;
          assert.equal(constraints.audio, true);
          if (error) throw Object.assign(new Error(error), { name: error });
          return { getTracks: () => [{ stop: () => { seen.stopped += 1; } }] };
        }
      }
    },
    chrome: {
      runtime: { sendMessage: async (message) => { seen.sent.push(message); } },
      tabs: {
        getCurrent: async () => ({ id: 91 }),
        remove: async (id) => { seen.removed.push(id); },
        create: async (details) => { seen.created.push(details.url); }
      }
    },
    window: { close() {} },
    console: { warn() {}, error() {}, log() {} },
    setTimeout: (handler, delay) => { seen.timers.push({ handler, delay }); }
  });
  vm.runInContext(source, context, { filename: 'microphone-permission.js' });
  await settle();
  return { seen, allow: elements.allowMicBtn, settings: elements.openSettingsBtn, status: elements.status };
}

test('it asks once, stops the probe at once, tells the worker and closes its tab', async () => {
  const page = await open();
  assert.equal(page.seen.asked, 1);
  assert.equal(page.seen.stopped, 1);
  assert.equal(page.seen.sent.length, 1);
  assert.equal(page.seen.sent[0].type, Voice.GRANTED, 'the message the worker waits for');
  assert.equal(page.status.className, 'success');
  assert.match(page.status.textContent, /Microphone enabled/);
  assert.equal(page.allow.disabled, true);
  assert.equal(page.seen.timers[0].delay, 700);
  page.seen.timers[0].handler();
  await settle();
  assert.deepEqual(page.seen.removed, [91]);
});

for (const { name, state, error, message, settings } of [
  { name: 'a denied permission', state: 'denied', error: 'NotAllowedError', message: /blocked for FSB/, settings: true },
  { name: 'a missing microphone', state: 'prompt', error: 'NotFoundError', message: /No microphone was found/, settings: false },
  { name: 'a busy microphone', state: 'prompt', error: 'NotReadableError', message: /busy or unavailable/, settings: false }
]) {
  test(`it explains ${name} and can be tried again`, async () => {
    const page = await open({ state, error });
    assert.equal(page.status.className, 'error');
    assert.match(page.status.textContent, message);
    assert.equal(page.seen.sent.length, 0);
    assert.equal(page.allow.disabled, false);
    assert.equal(page.allow.textContent, 'Try again');
    assert.equal(page.settings.classList.contains('hidden'), !settings);
    if (!settings) return;
    page.settings.click();
    await settle();
    assert.deepEqual(page.seen.created, ['chrome://settings/content/microphone']);
  });
}

test('the page is packaged with the extension, and the worker opens it', () => {
  assert.ok(html.includes('<script src="microphone-permission.js"></script>'));
  assert.ok(html.includes('Allow while visiting'));
  assert.equal(Voice.PERMISSION_PAGE, 'ui/microphone-permission.html');
});
