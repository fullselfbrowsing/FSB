'use strict';

/**
 * Whom voice input listens to, and the page Your voice (extension/ui/your-voice.js),
 * in the Control Panel's own HTML with its own scripts
 * (tests/helpers/settings-panel-harness.js). The worker, which learns the voice, is
 * played by the test: it holds the other end of the port.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openPanel } = loadHarness();
const { createDocument, makeEvent } = require('./helpers/mini-dom');

// The small DOM puts a node before another, and not after it.
Object.getPrototypeOf(createDocument().body).after = function after(node) {
  const { childNodes } = this.parentNode;
  this.parentNode.insertBefore(node, childNodes[childNodes.indexOf(this) + 1]);
};

const EXTENSION = path.join(__dirname, '..', 'extension');
const read = (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8');
const LOCALES = fs.readdirSync(path.join(EXTENSION, '_locales')).filter((name) => !name.includes('.'));
const catalog = (locale) => JSON.parse(read(`_locales/${locale}/messages.json`));

// The harness loads the scripts that every test of the panel needs. The page
// has two more before options.js, so here that file holds all three, and what
// stands in for the rest of the browser.
function loadHarness() {
  const from = path.join(__dirname, '..', 'extension');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-your-voice-'));
  process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ['utils', 'config', 'ai']) fs.symlinkSync(path.join(from, dir), path.join(root, dir), 'junction');
  fs.mkdirSync(path.join(root, 'ui'));
  for (const file of fs.readdirSync(path.join(from, 'ui'))) {
    if (/\.(?:js|html)$/.test(file) && file !== 'options.js') fs.copyFileSync(path.join(from, 'ui', file), path.join(root, 'ui', file));
  }
  const browser = `
    (() => {
      const { fetch } = globalThis;
      globalThis.world = chrome.voiceWorld = { model: indexedDB.model !== false, ports: [], tabs: [], safari: indexedDB.safari === true };
      globalThis.fetch = (url, init) => String(url).endsWith(FsbVoicePrints.MODEL) ? Promise.resolve({ ok: world.model, body: null }) : fetch(url, init);
      chrome.runtime.connect = ({ name }) => {
        const heard = [];
        const closed = [];
        const port = {
          name, sent: [], open: true,
          onMessage: { addListener: (listener) => heard.push(listener) },
          onDisconnect: { addListener: (listener) => closed.push(listener) },
          postMessage(message) { this.sent.push(message.type); },
          disconnect() { this.open = false; },
          say: (message) => heard.forEach((listener) => listener(message)),
          drop: () => closed.forEach((listener) => listener())
        };
        if (name === FSBYourVoice.PORT) world.ports.push(port);   // the panel has others
        return port;
      };
      chrome.tabs.create = async (tab) => { world.tabs.push(tab.url); return {}; };
      fsbUiLocale.fill = (node, key, english, subs) => {
        node.textContent = english.replace(/\\$([A-Z]+)\\$/g, (_all, name) => subs[name.toLowerCase()]);
        node.dataset.key = key;
      };
      globalThis.Event = function Event(type, init) {
        return Object.assign(this, { type, preventDefault() {}, stopPropagation() { this.propagationStopped = true; } }, init);
      };
      const hears = {};
      const { addEventListener } = globalThis;
      globalThis.addEventListener = (type, listener) => { (hears[type] ||= []).push(listener); addEventListener(type, listener); };
      globalThis.windowHears = (type) => hears[type] || [];
      if (world.safari) FsbPlatform.built = { ...FsbPlatform.built, micHost: 'native' };
    })();
  `;
  fs.writeFileSync(path.join(root, 'ui', 'options.js'), [
    fs.readFileSync(path.join(from, 'utils/voice-print-store.js'), 'utf8'), browser,
    fs.readFileSync(path.join(from, 'ui/your-voice.js'), 'utf8'), fs.readFileSync(path.join(from, 'ui/options.js'), 'utf8')
  ].join('\n'));
  const before = process.env.FSB_PANEL_ROOT;
  process.env.FSB_PANEL_ROOT = root;
  try { return require('./helpers/settings-panel-harness'); } finally {
    if (before === undefined) delete process.env.FSB_PANEL_ROOT; else process.env.FSB_PANEL_ROOT = before;
  }
}

const { IDBFactory } = require('fake-indexeddb');

/** The panel. `voice` saves one first, `browser` is what this browser is: { model, safari }. */
async function open(stored = {}, { voice = false, ...browser } = {}) {
  const panel = await openPanel(stored, { indexedDB: Object.assign(new IDBFactory(), browser) });
  const { document, run, idle } = panel;
  const world = run('world');
  const el = (id) => document.getElementById(id);
  Object.assign(panel, {
    world, el,
    port: () => world.ports.at(-1),
    shown: (id) => !!el(id) && el(id).offsetParent !== null,
    text: (id) => el(id).textContent,
    focused: () => document.activeElement.id,
    section: () => document.querySelectorAll('.content-section').filter((one) => one.classList.contains('active')).map((one) => one.id).filter((id) => id !== 'consent-audit').join(),
    async choose(value) { panel.set('voiceListenTo', value); await idle(); },
    async press(id) { assert.ok(panel.shown(id), `${id} is on the page to press`); el(id).click(); await idle(); },
    async say(message) { panel.port().say(message); await idle(); },
    // As the worker does it before it says that the voice is saved.
    async keep() { await run('FsbVoicePrints.save(new Float32Array(192).fill(0.07))'); await idle(); }
  });
  if (voice) { await panel.keep(); await run('fsbYourVoice.refresh()'); await idle(); }
  return panel;
}

/** The timers of the page that are set, in the order they were set in. */
function clock(p) {
  const timers = [];
  Object.assign(p.run('fsbYourVoice'), {
    setTimeout: (work, ms) => { const one = { work, ms }; timers.push(one); return one; },
    clearTimeout: (one) => { if (timers.includes(one)) timers.splice(timers.indexOf(one), 1); }
  });
  return timers;
}

const checks = [];
const check = (name, work) => checks.push([name, work]);

// ---- the choice ------------------------------------------------------------------------------

check('at first FSB listens to everyone: nothing is stored, and the row explains nothing', async () => {
  const p = await open();
  assert.ok(p.shown('voiceWho'));
  assert.strictEqual(p.el('voiceListenTo').value, 'everyone');
  assert.deepStrictEqual(p.el('voiceListenTo').options.map((option) => option.value), ['everyone', 'starter', 'me']);
  assert.ok(!p.shown('voiceListenToNote'));
  assert.strictEqual(p.text('yourVoiceOpenState'), 'Not saved');
  assert.ok(!('voiceListenTo' in p.stored) && !('voicePrint' in p.stored));
});

check('a choice is stored the moment it is made, and is no part of Save', async () => {
  const p = await open();
  await p.choose('starter');
  assert.strictEqual(p.stored.voiceListenTo, 'starter');
  assert.ok(!p.saveBarShown(), 'there is nothing left to save');
  assert.match(p.text('voiceListenToNote'), /^FSB learns the voice that starts/);
  await p.choose('everyone');
  assert.ok(!('voiceListenTo' in p.stored), 'everyone is what an absent key means');
  assert.ok(!p.shown('voiceListenToNote'));

  await p.choose('starter');
  p.flip('voiceInputEnabled');
  await p.save();
  assert.ok(p.writes.length >= 2 && p.writes.filter((values) => 'voiceInputEnabled' in values).every((values) => !('voiceListenTo' in values)), 'Save does not write it');
  p.flip('voiceInputEnabled');
  await p.discard();
  assert.strictEqual(p.el('voiceListenTo').value, 'starter', 'and Discard does not undo it');
});

check('"Only me" without a saved voice opens Your voice, and changes nothing until one is saved', async () => {
  const p = await open({ voiceListenTo: 'starter' });
  await p.choose('me');
  assert.strictEqual(p.section(), 'your-voice');
  assert.strictEqual(p.focused(), 'yourVoiceTitle');
  assert.strictEqual(p.stored.voiceListenTo, 'starter');
  assert.strictEqual(p.el('voiceListenTo').value, 'starter', 'the list shows what is in force');
  await p.press('yourVoiceBack');
  assert.strictEqual(p.section(), 'advanced');
  assert.strictEqual(p.focused(), 'yourVoiceOpen');
  assert.strictEqual(p.stored.voiceListenTo, 'starter');
});

check('"Only me" with a saved voice is a choice like the others', async () => {
  const p = await open({}, { voice: true });
  await p.choose('everyone');
  await p.choose('me');
  assert.strictEqual(p.section(), 'dashboard', 'no page opens');
  assert.strictEqual(p.stored.voiceListenTo, 'me');
  assert.match(p.text('voiceListenToNote'), /^FSB listens only to the voice you saved/);
  assert.ok(!p.el('voiceListenToNote').classList.contains('is-wrong'));
});

check('under "Only me" the row says why nobody is heard', async () => {
  const lost = await open({ voiceListenTo: 'me' });
  assert.strictEqual(lost.el('voiceListenToNote').dataset.key, 'lang_voice_no_voice');
  assert.ok(lost.el('voiceListenToNote').classList.contains('is-wrong'));

  // As the worker decides it for a press of the mic (tests/voice-session.test.js, "only me" leaves out ...).
  const p = await open({ sttProvider: 'browser' }, { voice: true });
  const heard = (why) => {
    const wrong = p.el('voiceListenToNote').classList.contains('is-wrong');
    assert.strictEqual(p.el('voiceListenToNote').dataset.key, wrong ? 'lang_voice_no_engine_me' : 'panel_listen_me_note', why);
    return !wrong;
  };
  const SPENT = { fsbTrialState: { state: 'spent', usedUsd: 1, limitUsd: 1 } };
  assert.ok(!heard(), 'the browser was picked');
  await p.writeOutside({ voiceContinuous: true });
  assert.ok(heard(), 'continuous mode runs on the credits');
  await p.writeOutside({ voiceContinuous: false, sttProvider: 'auto' });
  assert.ok(heard(), 'the credits');
  await p.writeOutside({ sttProvider: 'whisper' });
  assert.ok(!heard(), 'only a key of the user\'s, and there is none');
  await p.writeOutside({ openaiApiKey: 'sk-made-up' });
  assert.ok(heard(), 'there it is');
  await p.writeOutside({ sttProvider: 'browser' });
  assert.ok(!heard(), 'a key does not stand in for the browser');
  await p.writeOutside({ sttProvider: 'auto', openaiApiKey: '', ...SPENT });
  assert.ok(!heard(), 'nothing is left');
  await p.writeOutside({ voiceContinuous: true });
  assert.ok(!heard(), 'nor for continuous mode');
});

check('what somebody else stores shows at once', async () => {
  const p = await open();
  await p.writeOutside({ voiceListenTo: 'starter' });
  assert.strictEqual(p.el('voiceListenTo').value, 'starter');
  assert.strictEqual(p.document.querySelector('#voiceWho .fsb-select__label').textContent, 'Whoever starts', 'in the list drawn over the select too');
});

// ---- a build that cannot tell voices apart --------------------------------------------------

check('a build without the model shows no row, and its page leads back', async () => {
  const p = await open({}, { model: false });
  assert.ok(!p.shown('voiceWho'));
  p.run('switchSection("your-voice")');
  await p.idle();
  assert.strictEqual(p.section(), 'advanced');
  const broken = await open({ voiceListenTo: 'starter' }, { model: false });
  assert.ok(!broken.shown('voiceWho'), 'whoever starts is everyone here');
});

check('with "Only me" stored such a build says that it hears nobody, and lets everyone in again', async () => {
  const p = await open({ voiceListenTo: 'me' }, { model: false });
  assert.ok(p.shown('voiceWho') && p.shown('voiceListenChoice'));
  assert.match(p.text('voiceListenToNote'), /can't tell voices apart, so it hears nobody\. Choose Everyone/);
  assert.deepStrictEqual(p.el('voiceListenTo').options.map((option) => option.value), ['everyone', 'me'], 'without a choice it cannot follow');
  await p.choose('everyone');
  assert.ok(!('voiceListenTo' in p.stored));
  assert.ok(!p.shown('voiceWho'));
});

check('a voice that is still saved can be deleted there', async () => {
  const p = await open({}, { voice: true, model: false });
  await p.choose('everyone');
  assert.ok(p.shown('yourVoiceOpen') && !p.shown('voiceListenChoice'));
  await p.press('yourVoiceOpen');
  assert.strictEqual(p.section(), 'your-voice');
  assert.ok(!p.shown('yourVoiceRecord'));
  await p.press('yourVoiceDelete');
  assert.ok(!('voicePrint' in p.stored));
});

// ---- recording --------------------------------------------------------------------------------

check('a recording from the first word to the saved voice', async () => {
  const p = await open();
  await p.press('yourVoiceOpen');
  assert.strictEqual(p.text('yourVoiceState'), 'Not saved');
  assert.strictEqual(p.text('yourVoiceRecord'), 'Record my voice');
  assert.ok(!p.shown('yourVoiceDelete') && !p.shown('yourVoiceEveryone') && !p.shown('yourVoiceReading'));

  await p.press('yourVoiceRecord');
  assert.strictEqual(p.port().name, 'fsb-voice-setup');
  assert.deepStrictEqual([...p.port().sent], ['start']);
  assert.ok(p.shown('yourVoiceReading') && !p.shown('yourVoiceIdle'));
  assert.strictEqual(p.focused(), 'yourVoiceReadTitle');
  assert.strictEqual(p.text('yourVoiceReadTitle'), 'Turning on the microphone…', 'nobody hears the sentences yet');
  assert.ok(p.el('yourVoiceSentences').classList.contains('is-waiting'));
  assert.strictEqual(p.el('yourVoiceSentences').querySelectorAll('li').length, 8);

  await p.say({ type: 'reading', ms: 0, of: 20000 });
  assert.strictEqual(p.text('yourVoiceReadTitle'), 'Read this aloud');
  assert.ok(!p.el('yourVoiceSentences').classList.contains('is-waiting'));
  await p.say({ type: 'reading', ms: 8500, of: 20000 });
  assert.strictEqual(p.text('yourVoiceShare'), '42% done');
  assert.strictEqual(p.el('yourVoiceLevel').style.width, '42%');

  await p.keep();
  await p.say({ type: 'saved' });
  assert.ok(!p.port().open, 'the port is closed');
  assert.ok(p.shown('yourVoiceIdle') && !p.shown('yourVoiceReading'));
  assert.strictEqual(p.text('yourVoiceTold'), 'FSB knows your voice now and listens only to you.');
  assert.strictEqual(p.el('yourVoiceTold').dataset.state, 'good');
  assert.strictEqual(p.text('yourVoiceState'), 'Saved');
  assert.strictEqual(p.text('yourVoiceRecord'), 'Record again');
  assert.strictEqual(p.focused(), 'yourVoiceRecord');
  assert.ok(p.shown('yourVoiceDelete'));
  await p.press('yourVoiceBack');
  assert.strictEqual(p.el('voiceListenTo').value, 'me');
  assert.strictEqual(p.text('yourVoiceOpenState'), 'Saved');
});

check('the progress bar has a name and values, and tells them in quarters', async () => {
  const p = await open();
  const meter = p.el('yourVoiceMeter');
  assert.strictEqual(meter.getAttribute('role'), 'progressbar');
  assert.ok(p.text(meter.getAttribute('aria-labelledby')));
  assert.deepStrictEqual([meter.getAttribute('aria-valuemin'), meter.getAttribute('aria-valuemax')], ['0', '100']);
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceRecord');
  const told = [];
  for (const ms of [0, 4000, 5000, 9999, 10000, 19000, 25000]) {
    await p.say({ type: 'reading', ms, of: 20000 });
    told.push(Number(meter.getAttribute('aria-valuenow')));
  }
  assert.deepStrictEqual(told, [0, 0, 25, 25, 50, 75, 100]);
  assert.strictEqual(p.text('yourVoiceShare'), '100% done', 'and never more than all of it');
  assert.strictEqual(p.el('yourVoiceTold').getAttribute('role'), 'status');
});

check('each way a recording can fail says what to do, and leaves things as they were', async () => {
  const says = {
    denied: /Allow it in the tab FSB opened/, no_mic: /No microphone was found/, busy: /microphone is busy/, mic_lost: /was disconnected/,
    mixed: /alone and in a quieter room/, broken: /couldn't start telling voices apart/, not_kept: /couldn't save your voice/, off: /Enterprise mode is on/, news: /couldn't start telling voices apart/
  };
  const p = await open({ voiceListenTo: 'starter' });
  await p.press('yourVoiceOpen');
  for (const [why, line] of Object.entries(says)) {
    await p.press('yourVoiceRecord');
    assert.strictEqual(p.text('yourVoiceTold'), '', 'what was said about the last try is gone');
    await p.say({ type: 'failed', why });
    assert.match(p.text('yourVoiceTold'), line, why);
    assert.strictEqual(p.el('yourVoiceTold').dataset.state, 'bad');
    assert.ok(p.shown('yourVoiceRecord') && !p.port().open, why);
    assert.strictEqual(p.focused(), 'yourVoiceRecord');
  }
  assert.strictEqual(p.world.tabs.length, 1, 'only a refusal opens the page that asks for the microphone');
  assert.match(p.world.tabs[0], /microphone-permission/);
  assert.strictEqual(p.stored.voiceListenTo, 'starter');
  assert.ok(!('voicePrint' in p.stored));
});

check('a worker that goes away ends the recording', async () => {
  const p = await open();
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceRecord');
  p.port().drop();
  await p.idle();
  assert.match(p.text('yourVoiceTold'), /couldn't start/);
  assert.ok(p.shown('yourVoiceRecord'));
});

check('a recording nothing is heard of for long is over', async () => {
  const p = await open();
  const timers = clock(p);
  const waits = () => timers.map((one) => one.ms);
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceRecord');
  assert.deepStrictEqual(waits(), [15000], 'from the start');
  await p.say({ type: 'reading', ms: 0, of: 20000 });
  const [before] = timers;
  await p.say({ type: 'reading', ms: 4000, of: 20000 });
  assert.deepStrictEqual(waits(), [15000]);
  assert.notStrictEqual(timers[0], before, 'and anew with each word of it');
  timers[0].work();
  await p.idle();
  assert.match(p.text('yourVoiceTold'), /couldn't start/);
  assert.ok(p.shown('yourVoiceRecord') && !p.port().open);
  assert.deepStrictEqual(waits(), []);
  await p.press('yourVoiceRecord');
  await p.press('yourVoiceCancel');
  assert.deepStrictEqual(waits(), [], 'nor after Cancel');
});

check('Cancel, another section and a page long out of sight end a recording, and a late answer is not heard', async () => {
  const p = await open({}, {});
  const timers = clock(p);
  await p.press('yourVoiceOpen');

  await p.press('yourVoiceRecord');
  await p.press('yourVoiceCancel');
  assert.ok(!p.port().open && p.shown('yourVoiceRecord'));
  assert.strictEqual(p.focused(), 'yourVoiceRecord');
  await p.say({ type: 'saved' });
  assert.strictEqual(p.text('yourVoiceTold'), '');

  await p.press('yourVoiceRecord');
  p.run('switchSection("dashboard")');
  await p.idle();
  assert.ok(!p.port().open);

  await p.run('fsbYourVoice.open()');
  await p.press('yourVoiceRecord');
  p.document.hidden = true;
  p.document.dispatchEvent(makeEvent('visibilitychange'));
  assert.ok(p.port().open, 'a look at another tab ends nothing');
  const [, leaving] = timers;   // after the one of the recording itself
  assert.ok(leaving.ms >= 5000 && leaving.ms <= 30000);
  leaving.work();
  assert.ok(!p.port().open);
  p.document.hidden = false;
  p.document.dispatchEvent(makeEvent('visibilitychange'));
  await p.idle();
  assert.ok(p.shown('yourVoiceRecord'));
});

check('one recording at a time', async () => {
  const p = await open();
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceRecord');
  p.run('fsbYourVoice.record()');
  assert.strictEqual(p.world.ports.length, 1);
});

// ---- deleting, and what cannot be read ------------------------------------------------------

check('a deleted voice is gone, and with it "Only me"', async () => {
  const p = await open({}, { voice: true });
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceDelete');
  assert.ok(!('voicePrint' in p.stored) && !('voiceListenTo' in p.stored));
  assert.strictEqual(p.text('yourVoiceTold'), 'Your voice is deleted. FSB listens to everyone now.');
  assert.strictEqual(p.text('yourVoiceState'), 'Not saved');
  assert.strictEqual(p.focused(), 'yourVoiceRecord');

  const kept = await open({}, { voice: true });
  await kept.choose('starter');
  await kept.press('yourVoiceOpen');
  await kept.press('yourVoiceDelete');
  assert.strictEqual(kept.stored.voiceListenTo, 'starter');
  assert.strictEqual(kept.text('yourVoiceTold'), '', 'it still listens to whoever starts');
});

check('a voice that cannot be opened says so, and can be recorded again, deleted or left', async () => {
  const p = await open({ voicePrint: 'fsb-voice/1:AAAA', voiceListenTo: 'me' });
  await p.press('yourVoiceOpen');
  assert.match(p.text('yourVoiceStanding'), /can't read your saved voice/);
  assert.ok(p.shown('yourVoiceRecord') && p.shown('yourVoiceDelete'));
  await p.press('yourVoiceEveryone');
  assert.ok(!('voiceListenTo' in p.stored));
  assert.strictEqual(p.section(), 'advanced');
});

// ---- Enterprise mode, and voice input that is off -------------------------------------------

check('under Enterprise mode "Only me" can be left and the voice deleted, and nothing is recorded', async () => {
  const p = await open({}, { voice: true });
  await p.writeOutside({ fsbEnterpriseMode: true });
  assert.ok(p.el('voiceInputSettings').closest('fieldset').disabled, 'the card itself is locked');
  assert.ok(!p.el('voiceWho').closest('fieldset'), 'the rows are not');
  await p.press('yourVoiceOpen');
  assert.ok(!p.shown('yourVoiceRecord') && !p.shown('yourVoiceHow'));
  assert.match(p.text('yourVoiceStanding'), /Enterprise mode is on/);
  p.run('fsbYourVoice.record()');
  assert.strictEqual(p.world.ports.length, 0);
  await p.press('yourVoiceDelete');
  assert.ok(!('voicePrint' in p.stored) && !('voiceListenTo' in p.stored));
  assert.strictEqual(p.focused(), 'yourVoiceTitle', 'the button is gone, so its place is the title');

  await p.writeOutside({ fsbEnterpriseMode: false });
  assert.strictEqual(p.document.querySelectorAll('.voice-who-outside').length, 0);
  const card = p.el('voiceInputSettings');
  assert.ok(card.contains(p.el('voiceWho')) && !card.closest('fieldset'), 'the rows are back in the card');
  const rows = p.el('voiceWho').parentElement.children;
  assert.ok(rows[rows.indexOf(p.el('voiceWho')) + 1].classList.contains('voice-permission-panel'), 'where they were');

  const chosen = await open({ fsbEnterpriseMode: true, voiceListenTo: 'me' });
  await chosen.choose('everyone');
  assert.ok(!('voiceListenTo' in chosen.stored));
});

check('Enterprise mode ends a recording that is on', async () => {
  const p = await open();
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceRecord');
  await p.say({ type: 'reading', ms: 100, of: 20000 });
  await p.writeOutside({ fsbEnterpriseMode: true });
  assert.ok(!p.port().open && !p.shown('yourVoiceReading'));
  assert.match(p.text('yourVoiceStanding'), /Enterprise mode is on/);
  assert.strictEqual(p.focused(), 'yourVoiceTitle');
});

check('with nothing chosen and nothing saved the locked card stays whole', async () => {
  const p = await open({ fsbEnterpriseMode: true });
  assert.ok(p.el('voiceWho').closest('fieldset').disabled);
});

check('with voice input off both work as ever', async () => {
  const p = await open({ voiceInputEnabled: false }, { voice: true });
  await p.press('yourVoiceOpen');
  await p.press('yourVoiceDelete');
  assert.ok(!('voicePrint' in p.stored) && !('voiceListenTo' in p.stored));
});

// ---- where it is not, and how to get there --------------------------------------------------

check('Safari shows none of it', async () => {
  const p = await open({ voiceListenTo: 'me' }, { safari: true });
  assert.ok(!p.el('voiceWho') && !p.el('your-voice'));
  p.run('switchSection("your-voice")');
  assert.notStrictEqual(p.section(), 'your-voice');
  assert.notStrictEqual(p.section(), '', 'a link to it still leads somewhere');
});

check('the hash opens the page, in a panel that is open already too, with Advanced Settings lit', async () => {
  const p = await open();
  p.run('window.location.hash = "#your-voice"');
  for (const listener of p.run('windowHears("hashchange")')) listener();
  await p.idle();
  assert.strictEqual(p.section(), 'your-voice');
  assert.strictEqual(p.focused(), 'yourVoiceTitle', 'as from the row');
  assert.deepStrictEqual(p.document.querySelectorAll('.nav-item').filter((item) => item.classList.contains('active')).map((item) => item.dataset.section), ['advanced']);
  p.run('window.location.hash = "#nothing-here"');
  for (const listener of p.run('windowHears("hashchange")')) listener();
  assert.strictEqual(p.section(), 'your-voice', 'an unknown hash leads nowhere');
});

check('the list can be worked with the keyboard, and has the name of its label', async () => {
  const p = await open();
  const button = p.document.querySelector('#voiceWho .fsb-select__btn');
  const menu = p.document.querySelector('#voiceWho .fsb-select__menu');
  const key = (node, name) => node.dispatchEvent(makeEvent('keydown', { key: name }));
  assert.deepStrictEqual(button.getAttribute('aria-labelledby').split(' ').map((id) => p.text(id)), ['Listen to', 'Everyone']);
  assert.strictEqual(button.getAttribute('aria-describedby'), 'voiceListenToNote');
  key(button, 'ArrowDown');
  assert.strictEqual(button.getAttribute('aria-expanded'), 'true');
  assert.ok(p.document.activeElement === menu);
  key(menu, 'ArrowDown');
  assert.strictEqual(p.text(menu.getAttribute('aria-activedescendant')), 'Whoever starts');
  key(menu, 'Enter');
  await p.idle();
  assert.strictEqual(p.stored.voiceListenTo, 'starter');
  assert.ok(p.document.activeElement === button);
  assert.strictEqual(button.getAttribute('aria-expanded'), 'false');
  key(button, 'ArrowDown');
  key(menu, 'End');
  // Further up, Escape discards what is not saved.
  const passed = [];
  p.document.addEventListener('keydown', (event) => { passed.push(event.key); });
  key(menu, 'Escape');
  assert.deepStrictEqual(passed, []);
  key(button, 'Escape');
  assert.deepStrictEqual(passed, ['Escape'], 'with the list closed it is the page\'s again');
  await p.idle();
  assert.ok(menu.hidden && p.document.activeElement === button);
  assert.strictEqual(p.stored.voiceListenTo, 'starter', 'Escape picks nothing');
});

// ---- the texts ---------------------------------------------------------------------------------

check('every line of the page is in every language, and the English is the same', async () => {
  const p = await open();
  const { LINES: english, WHY } = p.run('FSBYourVoice');
  const html = read('ui/control_panel.html');
  const marked = [...html.slice(html.indexOf('id="voiceWho"'), html.indexOf('class="voice-permission-panel"')).matchAll(/data-i18n="([^"]+)"/g),
    ...html.slice(html.indexOf('id="your-voice"'), html.indexOf('<section class="content-section" id="vault">')).matchAll(/data-i18n="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(marked.length > 20);
  for (const key of Object.values(WHY)) assert.ok(english[key], key);
  const bar = ['lang_voice_unlocked', 'lang_voice_everyone', 'lang_voice_no_engine_me', 'lang_voice_no_voice'];
  const en = catalog('en');
  for (const [key, text] of Object.entries(english)) assert.strictEqual(en[key].message, text, key);
  for (const locale of LOCALES) {
    const messages = catalog(locale);
    for (const key of new Set([...Object.keys(english), ...marked, ...bar])) {
      assert.ok(messages[key]?.message.trim(), `${locale} has ${key}`);
      if (key.startsWith('panel_voice_') && locale !== 'en') assert.notStrictEqual(messages[key].message, en[key].message, `${locale} ${key} is translated`);
    }
    assert.strictEqual(messages.panel_voice_learned.placeholders.share.content, '$1', locale);
    assert.ok(messages.panel_voice_learned.message.includes('$SHARE$'), locale);
  }
});

check('the texts promise a filter and no proof', async () => {
  const { panel_listen_me_note: me, panel_listen_starter_note: starter } = catalog('en');
  assert.match(me.message, /It's a filter, not a lock/);
  assert.match(me.message, /a recording of your voice can pass/);
  assert.match(me.message, /Anyone can still stop a task/);
  assert.match(starter.message, /where it can tell them apart/);
});

(async () => {
  let failed = 0;
  for (const [name, work] of checks) {
    try {
      await work();
      console.log(`  PASS: ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`  FAIL: ${name}\n    ${error.stack.split('\n').slice(0, 12).join('\n    ')}`);
    }
  }
  console.log(`\n=== Results: ${checks.length - failed} passed, ${failed} failed ===`);
  process.exit(failed ? 1 : 0);
})();
