'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'extension/ui/control_panel.html'), 'utf8');
const optionsSource = fs.readFileSync(path.join(root, 'extension/ui/options.js'), 'utf8');
const controllerSource = fs.readFileSync(
  path.join(root, 'extension/ui/voice-input-settings.js'),
  'utf8'
);

function makePermissionStatus(initialState) {
  const listeners = new Set();
  return {
    state: initialState,
    addEventListener(type, handler) {
      if (type === 'change') listeners.add(handler);
    },
    removeEventListener(type, handler) {
      if (type === 'change') listeners.delete(handler);
    },
    setState(state) {
      this.state = state;
      for (const handler of [...listeners]) handler();
    }
  };
}

function makeButton() {
  const listeners = {};
  const label = { textContent: '' };
  return {
    hidden: true,
    textContent: '',
    label,
    addEventListener(type, handler) { listeners[type] = handler; },
    querySelector(selector) { return selector === 'span' ? label : null; },
    click() { return listeners.click?.(); }
  };
}

function makeHarness(permissionState = 'prompt', options = {}) {
  const status = makePermissionStatus(permissionState);
  const tabsOpened = [];
  const errors = [];
  const sandbox = {
    navigator: {},
    chrome: {},
    console,
    Promise
  };
  vm.createContext(sandbox);
  vm.runInContext(controllerSource, sandbox, { filename: 'voice-input-settings.js' });

  const statusElement = { textContent: '', dataset: {} };
  const detailElement = { textContent: '' };
  const permissionButton = makeButton();
  const settingsButton = makeButton();
  const permissions = options.permissionsUnsupported ? {} : {
    async query(descriptor) {
      assert.strictEqual(descriptor.name, 'microphone');
      return status;
    }
  };
  const mediaDevices = options.mediaDevicesUnsupported ? {} : {
    async getUserMedia() {}
  };
  const tabs = {
    async create(details) {
      tabsOpened.push(details);
      return { id: tabsOpened.length };
    }
  };
  const runtime = {
    getURL(relativePath) {
      return `chrome-extension://test-extension/${relativePath}`;
    }
  };

  const controller = new sandbox.FSBVoiceInputSettings.VoiceInputSettingsController({
    statusElement,
    detailElement,
    permissionButton,
    settingsButton,
    permissions,
    mediaDevices,
    tabs,
    runtime,
    onError(message) { errors.push(message); }
  });

  return {
    controller,
    status,
    statusElement,
    detailElement,
    permissionButton,
    settingsButton,
    tabsOpened,
    errors
  };
}

// Safari's panel: NativeMicSettingsController over a stand-in for the worker's
// port (utils/native-mic.js servePort) and the few DOM calls it makes.
function makeNativeHarness(options = {}) {
  const sandbox = { navigator: {}, chrome: {}, console, Promise };
  vm.createContext(sandbox);
  vm.runInContext(controllerSource, sandbox, { filename: 'voice-input-settings.js' });
  const module = sandbox.FSBVoiceInputSettings;

  const made = [];
  const listeners = {};
  const document = {
    hidden: false,
    createElement(tag) {
      const node = { tag, className: '', hidden: false, attrs: {}, children: [], style: {},
        setAttribute(name, value) { node.attrs[name] = value; }, append(child) { node.children.push(child); } };
      made.push(node);
      return node;
    },
    addEventListener(type, handler) { listeners[type] = handler; }
  };
  const statusElement = { textContent: '', dataset: {} };
  const detailElement = { textContent: '', attrs: {}, next: null,
    setAttribute(name, value) { detailElement.attrs[name] = value; }, after(node) { detailElement.next = node; } };
  const testButton = makeButton();
  const chromeOnly = [{ hidden: false }, { hidden: false }];
  const ports = [];
  const connect = () => {
    if (options.connectThrows) throw new Error('Extension context invalidated.');
    const port = { sent: [], heard: {}, closed: {},
      onMessage: { addListener(fn) { port.heard.message = fn; } },
      onDisconnect: { addListener(fn) { port.closed.disconnect = fn; } },
      postMessage(message) { port.sent.push(message); },
      say(message) { port.heard.message(message); },
      close() { port.closed.disconnect(); } };
    ports.push(port);
    return port;
  };
  const written = [];
  const controller = new module.NativeMicSettingsController({
    statusElement, detailElement, testButton, hide: chromeOnly, document, connect,
    // options.js passes fsbUiSet, which writes the line in the user's language.
    write(node, english) { written.push(english); if (node) node.textContent = english; }
  });
  controller.init();
  const meter = made.find((node) => node.className === 'voice-mic-meter');
  const level = made.find((node) => node.className === 'voice-mic-level');
  return { module, controller, statusElement, detailElement, testButton, chromeOnly, ports, written, meter, level, document, listeners };
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test('Advanced Settings markup and options persistence use a default-off feature switch', () => {
  const privacyHeading = html.indexOf('Privacy &amp; Developer');
  const voiceCard = html.indexOf('id="voiceInputSettings"');
  const developerCard = html.indexOf('<!-- Developer Card -->');
  assert.ok(privacyHeading !== -1 && privacyHeading < voiceCard && voiceCard < developerCard);
  assert.match(html, /<input type="checkbox" id="voiceInputEnabled">/);
  assert.match(html, /for dictating tasks\. Default off\.<\/span>/);
  assert.match(html, /id="voiceInputPermissionStatus"/);
  assert.match(html, /id="voiceInputPermissionAction"/);
  assert.match(html, /id="voiceInputChromeSettings"/);
  assert.ok(
    html.indexOf('<script src="voice-input-settings.js"></script>') <
      html.indexOf('<script src="options.js"></script>')
  );

  // The transcription mode is a select in the Voice Input card, right after
  // the switch, with Automatic first.
  const providerSelect = html.indexOf('<select id="sttProvider" class="form-select"');
  const voiceSwitch = html.indexOf('id="voiceInputEnabled"');
  const permissionPanel = html.indexOf('class="voice-permission-panel"');
  assert.ok(voiceCard < voiceSwitch && voiceSwitch < providerSelect && providerSelect < permissionPanel,
    'the transcription select follows the voice switch in the Voice Input card');
  assert.strictEqual((html.match(/id="sttProvider"/g) || []).length, 1, 'one transcription control');
  const options = html.slice(providerSelect, html.indexOf('</select>', providerSelect));
  assert.deepStrictEqual([...options.matchAll(/<option value="([a-z]+)"/g)].map((m) => m[1]),
    ['auto', 'fsb', 'browser', 'whisper'], 'the select offers the schema values, Automatic first');
  assert.match(html, /id="sttQuotaLine" hidden/);
  const trialScript = html.indexOf('<script src="../utils/fsb-trial.js"></script>');
  assert.ok(trialScript > 0 && trialScript < html.indexOf('<script src="options.js"></script>'), 'the control panel loads the free trial\'s client');
  assert.ok(!html.includes('fsb-transcription.js'), 'and nothing of the free hour that came before it');
  assert.ok(html.indexOf('<script src="../utils/voice-models.js"></script>') <
    html.indexOf('<script src="options.js"></script>'), 'and the order of the engines');
  assert.match(html, /<div class="settings-card" id="voiceInputSettings" data-builtin-ai>/, 'the card is shown');
  assert.match(optionsSource, /sttProvider: normalizeSttProvider\(elements\.sttProvider\?\.value\)/);
  assert.match(optionsSource, /elements\.sttProvider\.addEventListener\('change'/);

  assert.match(optionsSource, /voiceInputEnabled\s*:\s*false/);
  assert.doesNotMatch(optionsSource, /voiceInputEnabled\s*:\s*true/);
  assert.match(optionsSource, /elements\.voiceInputEnabled\s*=\s*document\.getElementById\('voiceInputEnabled'\)/);
  assert.match(optionsSource, /elements\.voiceInputEnabled,[\s\S]{0,180}formInputs\.forEach/);
  assert.match(optionsSource, /const voiceInputEnabled = settings\.voiceInputEnabled === true;/);
  assert.match(optionsSource, /elements\.voiceInputEnabled\.checked\s*=\s*voiceInputEnabled/);
  assert.match(optionsSource, /voiceInputEnabled\s*:\s*elements\.voiceInputEnabled\?\.checked\s*\?\?\s*false/);
  assert.match(optionsSource, /voiceInputEnabled: \(value, deps\) => \{\s*const enabled = value === true;/);
  assert.match(optionsSource, /function discardChanges\(\)[\s\S]{0,100}loadSettings\(\)/);
  assert.match(optionsSource, /handleSavedChange\(\s*previousVoiceInputEnabled,\s*settings\.voiceInputEnabled/);
});

test('continuous voice mode is greyed out with a line that says why, until it can run', () => {
  const models = require(path.join(root, 'extension/utils/voice-models.js'));
  const exact = fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8');
  const sandbox = { chrome: {}, navigator: {} };
  vm.createContext(sandbox);
  vm.runInContext(controllerSource, sandbox, { filename: 'voice-input-settings.js' });
  const { renderContinuous, CONTINUOUS_LINES } = sandbox.FSBVoiceInputSettings;
  const NOW = 1e12;
  const KEY = 'sk-or-1';
  const state = (one) => ({ openrouter: Object.assign({ key: models.keyMark(KEY), checkedAt: NOW, speech: true, loop: true }, one) });
  const show = (voiceOn, stored, trial) => {
    const classes = new Set(['is-disabled']);
    const label = { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } };
    const toggle = { checked: true, disabled: true, closest: (selector) => (selector === '.modern-toggle' ? label : null) };
    const line = { hidden: true, textContent: '' };
    renderContinuous({ toggle, line, voiceOn, models, stored, now: NOW, trial, write: (el, english) => { el.textContent = english; } });
    assert.strictEqual(toggle.checked, true, 'what was chosen stays');
    assert.deepStrictEqual([classes.has('is-disabled'), line.hidden], [toggle.disabled, !toggle.disabled]);
    return toggle.disabled ? line.textContent : 'on';
  };
  const stored = (one) => ({ openrouterApiKey: KEY, [models.STORAGE_KEY]: state(one) });
  assert.strictEqual(show(true, stored()), 'on');
  assert.strictEqual(show(false, stored()), 'Turn on microphone voice input first.');
  assert.strictEqual(show(true, { openaiApiKey: 'sk-1' }), 'Needs an OpenRouter API key or Complimentary Credits. Add your key in API Configuration.');
  assert.match(show(true, stored({ speech: false })), /does not offer Whisper large v3 turbo/);
  assert.match(show(true, stored({ loop: false })), /does not offer Nemotron 3\.5 Lightning/);
  assert.match(show(true, stored({ refusedUntil: NOW + 1 })), /refused your API key/);
  assert.match(show(true, { openrouterApiKey: KEY }), /^Waiting for OpenRouter/);
  // The free trial stands in where no key can do it. A key nobody has asked about yet is asked first.
  for (const without of [{ openaiApiKey: 'sk-1' }, {}, stored({ speech: false }), stored({ loop: false }), stored({ refusedUntil: NOW + 1 })]) {
    assert.strictEqual(show(true, without, true), 'on', JSON.stringify(without));
  }
  assert.strictEqual(show(false, {}, true), 'Turn on microphone voice input first.');
  assert.match(show(true, { openrouterApiKey: KEY }, true), /^Waiting for OpenRouter/);
  for (const english of Object.values(CONTINUOUS_LINES)) assert.ok(exact.includes(JSON.stringify(english)), 'in the exact map: ' + english);
});

test('the switch of continuous voice mode: off by default, saved with the form, shown again when something changes', () => {
  assert.match(html, /<label class="modern-toggle enterprise-toggle is-disabled">\s*<input type="checkbox" id="voiceContinuous" aria-describedby="voiceContinuousWhy" disabled>/);
  assert.match(html, /id="voiceContinuousWhy" hidden/);
  const at = (id) => html.indexOf('id="' + id + '"');
  assert.ok(at('sttQuotaLine') < at('voiceContinuous') && at('voiceContinuous') < at('voiceInputPermissionStatus'));
  assert.match(optionsSource, /voiceContinuous: false,/);
  assert.match(optionsSource, /elements\.voiceContinuous,[\s\S]{0,180}formInputs\.forEach/);
  assert.match(optionsSource, /elements\.voiceContinuous\.checked = settings\.voiceContinuous === true;\s*\}\s*void renderVoiceMode\(\);/);
  assert.match(optionsSource, /voiceContinuous: elements\.voiceContinuous\?\.checked \?\? false,/);
  assert.match(optionsSource, /elements\.voiceInputEnabled\?\.addEventListener\('change', \(\) => \{\s*askForVoiceModels\(\);\s*void renderVoiceMode\(\);/);
  assert.match(optionsSource, /if \(changes\.voiceInputEnabled \|\| changes\.openrouterApiKey \|\| changes\[globalThis\.FsbVoiceModels\?\.STORAGE_KEY\] \|\| trialChanged\) \{\s*void renderVoiceMode\(\);/);
  assert.match(optionsSource, /const trialChanged = !!globalThis\.FsbTrial && !!changes\[FsbTrial\.KEYS\.state\];/, 'a trial that ends or comes back changes what voice mode can run on');
  assert.match(optionsSource, /if \(section === 'advanced'\) \{\s*askForVoiceModels\(\);\s*void renderVoiceMode\(\);/);
});

test('whom voice input listens to: a row of its own, hidden until it is known to work, and no part of Save', () => {
  const at = (id) => html.indexOf(`id="${id}"`);
  assert.ok(at('voiceContinuousWhy') < at('voiceWho') && at('voiceWho') < at('voiceInputPermissionStatus'));
  assert.match(html, /<div class="setting-item voice-who" id="voiceWho" hidden>/);
  assert.match(html, /<label for="voiceListenTo" data-i18n="panel_listen_to">Listen to<\/label>/);
  assert.ok(at('voiceInputSettings') < at('voiceWho') && at('your-voice') > html.indexOf('</section>', at('voiceWho')), 'the page Your voice is outside the card, which can be locked');
  // The choice and the voice are kept as they are made (utils/voice-print-store.js):
  // a Save of the form, which another panel can hold open for days, must not write them.
  const save = optionsSource.slice(optionsSource.indexOf('function saveSettings() {'), optionsSource.indexOf('function discardChanges() {'));
  assert.ok(save.length > 1000);
  for (const name of ['voiceListenTo', 'voicePrint']) assert.ok(!save.includes(name), name);
  assert.ok(!/elements\.voiceListenTo|voiceListenTo:/.test(optionsSource), 'nor does the form know the select');
  // The store and the page's own script are there before the panel starts them.
  const script = (src) => html.indexOf(`<script src="${src}"></script>`);
  assert.ok(script('../utils/voice-print-store.js') > 0);
  assert.ok(script('../utils/voice-print-store.js') < script('your-voice.js') && script('your-voice.js') < script('options.js'));
});

test('permission states expose the correct setup and recovery actions', async () => {
  const h = makeHarness('prompt');
  await h.controller.init();
  assert.strictEqual(h.statusElement.dataset.state, 'prompt');
  assert.ok(h.statusElement.textContent.includes('Setup required'));
  assert.strictEqual(h.permissionButton.hidden, false);
  assert.strictEqual(h.permissionButton.label.textContent, 'Enable microphone');
  assert.strictEqual(h.settingsButton.hidden, true);

  h.permissionButton.click();
  await Promise.resolve();
  assert.strictEqual(
    h.tabsOpened[0].url,
    'chrome-extension://test-extension/ui/microphone-permission.html'
  );

  h.status.setState('granted');
  assert.strictEqual(h.statusElement.dataset.state, 'granted');
  assert.ok(h.statusElement.textContent.includes('Allowed'));
  assert.strictEqual(h.permissionButton.hidden, true);
  assert.strictEqual(h.settingsButton.hidden, false);

  h.status.setState('denied');
  assert.strictEqual(h.statusElement.dataset.state, 'denied');
  assert.ok(h.statusElement.textContent.includes('Blocked'));
  assert.strictEqual(h.permissionButton.hidden, false);
  assert.strictEqual(h.permissionButton.label.textContent, 'Review microphone access');
  assert.strictEqual(h.settingsButton.hidden, false);

  h.settingsButton.click();
  await Promise.resolve();
  assert.strictEqual(h.tabsOpened.at(-1).url, 'chrome://settings/content/microphone');
});

test('unsupported microphone access is reported without unusable actions', async () => {
  const h = makeHarness('prompt', { mediaDevicesUnsupported: true });
  await h.controller.init();
  assert.strictEqual(h.statusElement.dataset.state, 'unavailable');
  assert.ok(h.statusElement.textContent.includes('Unavailable'));
  assert.ok(h.detailElement.textContent.includes('does not provide microphone access'));
  assert.strictEqual(h.permissionButton.hidden, true);
  assert.strictEqual(h.settingsButton.hidden, true);
});

test('only a saved off-to-on transition automatically opens permission setup', async () => {
  const h = makeHarness('prompt');
  await h.controller.init();
  assert.strictEqual(h.tabsOpened.length, 0);

  assert.strictEqual(await h.controller.handleSavedChange(true, true), false);
  assert.strictEqual(await h.controller.handleSavedChange(false, false), false);
  assert.strictEqual(h.tabsOpened.length, 0, 'unrelated saves must not open permission UI');

  assert.strictEqual(await h.controller.handleSavedChange(false, true), true);
  assert.strictEqual(h.tabsOpened.length, 1);

  const granted = makeHarness('granted');
  await granted.controller.init();
  assert.strictEqual(await granted.controller.handleSavedChange(false, true), false);
  assert.strictEqual(granted.tabsOpened.length, 0, 'an existing grant must not prompt again');
});

test('an update resets the old saved default to off once, then keeps the user\'s choice', async () => {
  const background = readWorkerSource();
  const start = background.indexOf("const VOICE_INPUT_DEFAULT_OFF_MARKER = 'voiceInputDefaultOffApplied';");
  const end = background.indexOf('\n}', background.indexOf('async function applyVoiceInputDefaultOff() {', start)) + 2;
  assert.ok(start !== -1 && end > start, 'applyVoiceInputDefaultOff is defined after its marker key');

  function run(store, { failGet = false } = {}) {
    const warnings = [];
    const ctx = vm.createContext({
      chrome: {
        storage: {
          local: {
            async get(key) {
              if (failGet) throw new Error('storage unavailable');
              return key in store ? { [key]: store[key] } : {};
            },
            async set(values) { Object.assign(store, values); }
          }
        }
      },
      console: { warn: (...args) => warnings.push(args.join(' ')) }
    });
    vm.runInContext(background.slice(start, end) + '\nthis.__apply = applyVoiceInputDefaultOff;', ctx);
    return ctx.__apply().then(() => warnings);
  }

  const updated = { voiceInputEnabled: true, sttProvider: 'browser' };
  await run(updated);
  assert.deepStrictEqual(updated,
    { voiceInputEnabled: false, sttProvider: 'browser', voiceInputDefaultOffApplied: true },
    'a saved true from the old default is reset to off');

  updated.voiceInputEnabled = true;
  await run(updated);
  assert.strictEqual(updated.voiceInputEnabled, true, 'a later choice to turn it on is kept');

  const fresh = {};
  await run(fresh);
  assert.deepStrictEqual(fresh, { voiceInputEnabled: false, voiceInputDefaultOffApplied: true });

  const broken = { voiceInputEnabled: true };
  const warnings = await run(broken, { failGet: true });
  assert.strictEqual(broken.voiceInputEnabled, true);
  assert.strictEqual(warnings.length, 1, 'a storage failure is logged, not thrown');

  const listenerStart = background.indexOf('chrome.runtime.onInstalled.addListener(async (details) => {');
  const listener = background.slice(listenerStart, background.indexOf('\n});', listenerStart));
  assert.match(listener, /await clearRetiredSiteMapData\(\);\s*await applyVoiceInputDefaultOff\(\);/,
    'onInstalled applies it on every install and update');
  assert.strictEqual((background.match(/await applyVoiceInputDefaultOff\(\);/g) || []).length, 1);
});

test('an update switches a saved browser transcription to FSB once, keeps Whisper, then keeps the user\'s choice', async () => {
  const background = readWorkerSource();
  const start = background.indexOf("const FSB_TRANSCRIPTION_DEFAULT_MARKER = 'fsbTranscriptionDefaultApplied';");
  const end = background.indexOf('\n}', background.indexOf('async function applyFsbTranscriptionDefault() {', start)) + 2;
  assert.ok(start !== -1 && end > start, 'applyFsbTranscriptionDefault is defined after its marker key');

  function run(store, { failGet = false } = {}) {
    const warnings = [];
    const ctx = vm.createContext({
      chrome: {
        storage: {
          local: {
            async get(keys) {
              if (failGet) throw new Error('storage unavailable');
              const out = {};
              for (const key of [].concat(keys)) if (key in store) out[key] = store[key];
              return out;
            },
            async set(values) { Object.assign(store, values); }
          }
        }
      },
      console: { warn: (...args) => warnings.push(args.join(' ')) }
    });
    vm.runInContext(background.slice(start, end) + '\nthis.__apply = applyFsbTranscriptionDefault;', ctx);
    return ctx.__apply().then(() => warnings);
  }

  const browser = { sttProvider: 'browser', voiceInputEnabled: true };
  await run(browser);
  assert.deepStrictEqual(browser,
    { sttProvider: 'fsb', voiceInputEnabled: true, fsbTranscriptionDefaultApplied: true },
    'a saved browser default becomes FSB transcription');
  browser.sttProvider = 'browser';
  await run(browser);
  assert.strictEqual(browser.sttProvider, 'browser', 'a later choice of the browser is kept');

  const whisper = { sttProvider: 'whisper' };
  await run(whisper);
  assert.deepStrictEqual(whisper, { sttProvider: 'whisper', fsbTranscriptionDefaultApplied: true },
    'Whisper, on the user\'s own key, is kept');

  const fresh = {};
  await run(fresh);
  assert.deepStrictEqual(fresh, { sttProvider: 'fsb', fsbTranscriptionDefaultApplied: true });

  const broken = { sttProvider: 'browser' };
  const warnings = await run(broken, { failGet: true });
  assert.strictEqual(broken.sttProvider, 'browser');
  assert.strictEqual(warnings.length, 1, 'a storage failure is logged, not thrown');

  const listenerStart = background.indexOf('chrome.runtime.onInstalled.addListener(async (details) => {');
  const listener = background.slice(listenerStart, background.indexOf('\n});', listenerStart));
  assert.match(listener, /await applyVoiceInputDefaultOff\(\);\s*await applyFsbTranscriptionDefault\(\);/,
    'onInstalled applies it on every install and update, after the voice input reset');
  assert.strictEqual((background.match(/await applyFsbTranscriptionDefault\(\);/g) || []).length, 1);
});

test('an update switches a saved FSB transcription to Automatic once, and keeps a chosen browser or key', async () => {
  const background = readWorkerSource();
  const start = background.indexOf("const VOICE_AUTO_DEFAULT_MARKER = 'voiceAutoDefaultApplied';");
  const end = background.indexOf('\n}', background.indexOf('async function applyVoiceAutoDefault() {', start)) + 2;
  assert.ok(start !== -1 && end > start, 'applyVoiceAutoDefault is defined after its marker key');

  async function run(store, { failGet = false } = {}) {
    const warnings = [];
    const ctx = vm.createContext({
      chrome: { storage: { local: {
        async get(keys) {
          if (failGet) throw new Error('storage unavailable');
          return Object.fromEntries([].concat(keys).filter((key) => key in store).map((key) => [key, store[key]]));
        },
        async set(values) { Object.assign(store, values); }
      } } },
      console: { warn: (...args) => warnings.push(args.join(' ')) }
    });
    vm.runInContext(background.slice(start, end) + '\nthis.__apply = applyVoiceAutoDefault;', ctx);
    await ctx.__apply();
    return warnings;
  }

  const old = { sttProvider: 'fsb', openaiApiKey: 'sk-x' };
  await run(old);
  assert.deepStrictEqual(old, { sttProvider: 'auto', openaiApiKey: 'sk-x', voiceAutoDefaultApplied: true });
  old.sttProvider = 'fsb';
  await run(old);
  assert.strictEqual(old.sttProvider, 'fsb', 'a later choice of FSB transcription is kept');

  for (const chosen of ['browser', 'whisper']) {
    const store = { sttProvider: chosen };
    await run(store);
    assert.deepStrictEqual(store, { sttProvider: chosen, voiceAutoDefaultApplied: true });
  }
  const fresh = {};
  await run(fresh);
  assert.deepStrictEqual(fresh, { sttProvider: 'auto', voiceAutoDefaultApplied: true });

  const broken = { sttProvider: 'fsb' };
  assert.strictEqual((await run(broken, { failGet: true })).length, 1, 'a storage failure is logged, not thrown');
  assert.strictEqual(broken.sttProvider, 'fsb');
  assert.match(background, /await applyFsbTranscriptionDefault\(\);\s*await applyVoiceAutoDefault\(\);/,
    'it runs after the older switch, which turns a saved browser default into fsb');
});

test('what the free trial has left shows while it does the mic\'s work, picked or by Automatic', async () => {
  const Trial = require(path.join(root, 'extension/utils/fsb-trial.js'));
  const models = require(path.join(root, 'extension/utils/voice-models.js'));
  const slice = (from) => {
    const start = optionsSource.indexOf(from);
    const end = optionsSource.indexOf('\n}', start) + 2;
    assert.ok(start !== -1 && end > start, from);
    return optionsSource.slice(start, end);
  };
  const active = { state: 'active', usedUsd: 0.071, limitUsd: 1 };
  const spent = { state: 'spent', usedUsd: 1, limitUsd: 1 };
  // What the card shows for a choice of engine and what is stored: null when the line is hidden.
  const shows = async (provider, store, platform) => {
    const line = { hidden: true, textContent: '' };
    const ctx = vm.createContext({
      elements: { sttProvider: { value: provider } },
      normalizeSttProvider: (value) => value,
      chrome: { storage: { local: { async get() { return store; } } } },
      document: { getElementById: (id) => (id === 'sttQuotaLine' ? line : null) },
      fsbUiSet: (node, english, subs) => { node.textContent = english.replace(/\$([A-Z]+)\$/g, (_all, name) => subs[name.toLowerCase()]); },
      fsbTrialPercent: (view) => view.leftPercent + '%',
      FsbTrial: Trial, FsbVoiceModels: models, FsbPlatform: platform, Date, Object, Math
    });
    ctx.globalThis = ctx;
    vm.runInContext([slice('async function fsbTrialForVoice() {'), slice('async function renderSttQuota() {')].join('\n')
      + '\nthis.__render = renderSttQuota;', ctx);
    await ctx.__render();
    return line.hidden ? null : line.textContent;
  };
  const fresh = 'The mic uses your Complimentary Credits now: 100% left.';
  assert.strictEqual(await shows('fsb', { openrouterApiKey: 'k' }), fresh, 'picked: the trial, also beside a key');
  assert.strictEqual(await shows('auto', {}), fresh, 'no key of the user');
  assert.strictEqual(await shows('auto', { fsbTrialState: active }),
    'The mic uses your Complimentary Credits now: 92% left.', 'rounded down, never more than is left');
  assert.strictEqual(await shows('auto', { openrouterApiKey: 'k' }), null, 'a key of the user comes first');
  assert.strictEqual(await shows('auto', { openaiApiKey: 'k' }), null);
  assert.strictEqual(await shows('browser', {}), null);
  assert.strictEqual(await shows('whisper', {}), null);
  assert.strictEqual(await shows('auto', { fsbTrialState: spent }), null, 'a trial that is over does none of the mic\'s work');
  assert.strictEqual(await shows('fsb', { fsbTrialState: spent }), null);
  // Safari's mic feeds the trial as it feeds a key.
  assert.strictEqual(await shows('auto', {}, { caps: { micHost: 'native' } }), fresh);
  // The line is in the catalogue, where the panel finds it by its English.
  const exact = fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8');
  assert.ok(exact.includes(JSON.stringify('The mic uses your Complimentary Credits now: $LEFT$ left.') + ':"panel_voice_trial_active"'));
  assert.ok(!optionsSource.includes('usesHostedVoice'), 'the free hour and its minutes are gone');
  assert.match(optionsSource, /if \(section === 'advanced'\) \{\s*askForVoiceModels\(\);/, 'the card asks which models are listed as it opens');
  // The line follows the trial and the keys as they change.
  assert.match(optionsSource, /if \(trialChanged \|\| changes\.openrouterApiKey \|\| changes\.openaiApiKey \|\| changes\[globalThis\.FsbVoiceModels\?\.STORAGE_KEY\]\) \{\s*void renderSttQuota\(\);/);
});

test('in Safari the panel shows what macOS says about the microphone of FSB\'s app', () => {
  const h = makeNativeHarness();
  const { NATIVE_STATES, NATIVE_LINES, NATIVE_PORT } = h.module;
  assert.strictEqual(NATIVE_PORT, 'fsb-mic-test');
  assert.strictEqual(h.ports.length, 1, 'the page opens one port, and the worker tells the state by itself');
  assert.strictEqual(JSON.stringify(h.ports[0].sent), '[]', 'so nothing is asked on a new port');
  assert.strictEqual(h.statusElement.dataset.state, 'checking');
  assert.strictEqual(h.statusElement.textContent, 'Checking microphone permission…');
  assert.ok(h.chromeOnly.every((node) => node.hidden === true), 'Chrome\'s settings button and its note are not shown');
  assert.strictEqual(h.testButton.label.textContent, 'Test microphone');
  assert.strictEqual(h.testButton.hidden, true, 'nothing to test before the state is known');
  assert.strictEqual(h.detailElement.next, h.meter, 'the level sits under the two lines');
  assert.deepStrictEqual([h.meter.hidden, h.meter.attrs['aria-hidden'], h.meter.children[0]], [true, 'true', h.level]);
  assert.strictEqual(h.detailElement.attrs['aria-live'], 'polite', 'a test\'s result is announced');

  const shows = (permission, ok = true) => {
    h.ports[0].say({ type: 'status', ok, permission, listening: false, host: 'helper' });
    return [h.statusElement.dataset.state, h.statusElement.textContent, h.detailElement.textContent, h.testButton.hidden];
  };
  assert.deepStrictEqual(shows('granted'),
    ['granted', 'Microphone: allowed', NATIVE_STATES.granted.detail, false]);
  assert.deepStrictEqual(shows('undetermined'),
    ['prompt', 'Microphone: not asked yet', 'macOS asks once when FSB first listens. Test the microphone to answer now.', false]);
  // macOS does not ask a second time, so a test could only fail.
  assert.deepStrictEqual(shows('denied'),
    ['denied', 'Microphone: off for FSB', NATIVE_STATES.denied.detail, true]);
  assert.deepStrictEqual(shows('restricted'), shows('denied'), 'a Mac that forbids the microphone reads as off');
  assert.deepStrictEqual(shows('granted', false),
    ['unavailable', "Microphone: FSB's app did not answer", 'Open the FSB app once, then reload this page.', true]);
  assert.deepStrictEqual(shows('something new'), shows('granted', false), 'an answer nobody knows reads as none');
  assert.match(NATIVE_STATES.denied.detail, /System Settings, under Privacy & Security, then Microphone/);

  // Coming back from System Settings asks again, on the port already open.
  h.listeners.visibilitychange();
  assert.strictEqual(JSON.stringify(h.ports[0].sent), '[{"type":"status"}]');
  h.document.hidden = true;
  h.listeners.visibilitychange();
  assert.strictEqual(h.ports[0].sent.length, 1, 'a hidden page does not ask');
  assert.ok(Object.values(NATIVE_LINES).concat(Object.values(NATIVE_STATES).flatMap((s) => [s.label, s.detail]))
    .every((line) => !/Chrome/.test(line)), 'no line of Safari\'s panel names Chrome');
});

test('a microphone test in Safari listens, shows the level and says what it heard', () => {
  const h = makeNativeHarness();
  const port = h.ports[0];
  port.say({ type: 'status', ok: true, permission: 'granted' });
  port.say({ type: 'level', level: 0.9 });
  assert.strictEqual(h.level.style.width, undefined, 'a level outside a test moves nothing');

  h.testButton.click();
  assert.strictEqual(JSON.stringify(port.sent), '[{"type":"start"}]');
  assert.strictEqual(h.testButton.disabled, true, 'one test at a time');
  h.testButton.click();
  assert.strictEqual(port.sent.length, 1);
  assert.strictEqual(h.meter.hidden, true, 'no level while macOS still asks');

  port.say({ type: 'listening', processing: 'voice', host: 'helper', ms: 10000 });
  assert.deepStrictEqual([h.detailElement.textContent, h.meter.hidden], ['Listening. Say something.', false]);
  port.say({ type: 'level', level: 0.42 });
  assert.strictEqual(h.level.style.width, '42%');
  port.say({ type: 'level', level: 7 });
  assert.strictEqual(h.level.style.width, '100%', 'a level is kept inside the bar');
  // The state arriving in the middle does not wipe the test's line.
  port.say({ type: 'status', ok: true, permission: 'granted' });
  assert.strictEqual(h.detailElement.textContent, 'Listening. Say something.');

  port.say({ type: 'done', heard: true });
  assert.deepStrictEqual([h.detailElement.textContent, h.meter.hidden, h.level.style.width, h.testButton.disabled],
    ['The microphone works.', true, '0%', false]);
  assert.strictEqual(h.statusElement.textContent, 'Microphone: allowed', 'the state stays above the result');

  h.testButton.click();
  port.say({ type: 'listening' });
  port.say({ type: 'done', heard: false });
  assert.strictEqual(h.detailElement.textContent, 'FSB heard nothing. Check the input in System Settings, under Sound.');

  // macOS said no at its own prompt: the state that follows says it better than a failed test.
  h.testButton.click();
  port.say({ type: 'failed', why: 'denied', permission: 'denied' });
  port.say({ type: 'status', ok: true, permission: 'denied' });
  assert.deepStrictEqual([h.statusElement.textContent, h.detailElement.textContent, h.testButton.hidden],
    ['Microphone: off for FSB', h.module.NATIVE_STATES.denied.detail, true]);
});

test('a test that cannot finish says so and leaves Safari\'s panel usable', () => {
  const unfinished = 'The microphone test did not finish.';
  for (const ending of [{ type: 'failed', why: 'start_failed' }, { type: 'ended', why: 'device_changed' }]) {
    const h = makeNativeHarness();
    h.ports[0].say({ type: 'status', ok: true, permission: 'granted' });
    h.testButton.click();
    h.ports[0].say({ type: 'listening' });
    h.ports[0].say(ending);
    assert.deepStrictEqual([h.detailElement.textContent, h.meter.hidden, h.testButton.disabled, h.testButton.hidden],
      [unfinished, true, false, false], ending.type);
  }
  {
    // Safari unloaded the worker in the middle: the port closes.
    const h = makeNativeHarness();
    h.ports[0].say({ type: 'status', ok: true, permission: 'granted' });
    h.testButton.click();
    h.ports[0].close();
    assert.deepStrictEqual([h.detailElement.textContent, h.testButton.disabled], [unfinished, false]);
    h.testButton.click();
    assert.strictEqual(h.ports.length, 2, 'the next test opens a new port');
    assert.strictEqual(JSON.stringify(h.ports[1].sent), '[{"type":"start"}]');
    h.ports[0].say({ type: 'done', heard: true });
    assert.deepStrictEqual([h.detailElement.textContent, h.testButton.disabled],
      [h.module.NATIVE_STATES.granted.detail, true], 'and an old port is not listened to: the new test goes on');
  }
  {
    // A worker that does not serve the port closes it before any state.
    const h = makeNativeHarness();
    h.ports[0].close();
    assert.deepStrictEqual([h.statusElement.dataset.state, h.statusElement.textContent, h.testButton.hidden],
      ['unavailable', "Microphone: FSB's app did not answer", true]);
  }
  {
    const h = makeNativeHarness({ connectThrows: true });
    assert.strictEqual(h.statusElement.textContent, "Microphone: FSB's app did not answer", 'a page that cannot reach the worker says so');
  }
});

test('the Control Panel picks Safari\'s panel by what the browser can do, and greys out what it cannot', () => {
  const start = optionsSource.indexOf('function initializeVoiceInputSettings() {');
  const body = optionsSource.slice(start, optionsSource.indexOf('\n}\n', start));
  assert.ok(start > 0);
  assert.match(body, /if \(caps\?\.voiceInput === false\) configureWithoutVoiceInput\(\);/);
  assert.match(body, /if \(caps\?\.micHost === 'native'\) \{[\s\S]*new module\.NativeMicSettingsController\(\{[\s\S]*write: fsbUiSet,\s*connect: \(\) => chrome\.runtime\.connect\(\{ name: module\.NATIVE_PORT \}\)[\s\S]*\}\)\.init\(\);\s*return;\s*\}/,
    'Safari gets the native panel, with lines in the user\'s language, and not Chrome\'s');
  assert.ok(body.indexOf("caps?.micHost === 'native'") < body.indexOf('new module.VoiceInputSettingsController('));
  assert.match(body, /testButton: elements\.voiceInputPermissionAction,\s*hide: \[elements\.voiceInputChromeSettings, document\.querySelector\('\.voice-permission-note'\)\]/);

  // The three settings of the card are greyed out the way a setting nothing reads is.
  const off = optionsSource.slice(optionsSource.indexOf('function configureWithoutVoiceInput() {'));
  const grey = off.slice(0, off.indexOf('\n}\n'));
  assert.match(grey, /querySelectorAll\('#voiceInputSettings \.settings-card-content > \.setting-item'\)/);
  assert.match(grey, /fieldset\.className = 'builtin-ai-off';\s*fieldset\.disabled = true;\s*item\.dataset\.idleSetting = '';/);
  const card = html.slice(html.indexOf('id="voiceInputSettings"'), html.indexOf('<!-- Developer Card -->'));
  const content = card.slice(card.indexOf('<div class="settings-card-content">'));
  assert.strictEqual((content.match(/^ {16}<div class="setting-item">/gm) || []).length, 3, 'the switch, the engine and voice mode');
  assert.ok(content.indexOf('<div class="voice-permission-panel">') > content.lastIndexOf('<div class="setting-item">'),
    'and the microphone row under them is not one of them');
  assert.match(optionsSource, /function askForVoiceModels\(\) \{\s*if \(globalThis\.FsbPlatform\?\.caps\?\.voiceInput === false \|\|/,
    'nothing asks which voice models are listed where voice input is off');
});

test('Safari offers the engines the Mac\'s microphone can feed, and the line under the choice says which', () => {
  const models = require(path.join(root, 'extension/utils/voice-models.js'));
  const start = optionsSource.indexOf('function configureNativeVoiceInput() {');
  assert.ok(start > 0);
  const fn = optionsSource.slice(start, optionsSource.indexOf('\n}\n', start) + 2);
  const options = ['auto', 'fsb', 'browser', 'whisper'].map((value) => ({ value, removed: false, remove() { this.removed = true; } }));
  const select = { querySelector: (selector) => options.find((one) => !one.removed && selector === 'option[value="' + one.value + '"]') || null };
  const hint = { id: 'sttStatusDesc' };
  const written = [];
  new Function('elements', 'document', 'fsbUiSet', 'globalThis', fn + '\nconfigureNativeVoiceInput();')(
    { sttProvider: select }, { getElementById: (id) => (id === hint.id ? hint : null) },
    (node, english) => { written.push([node, english]); }, { FsbVoiceModels: models });
  assert.deepStrictEqual(options.filter((one) => !one.removed).map((one) => one.value), ['auto', 'fsb', 'whisper'],
    'speech recognition needs a page, which is not there; the free trial takes the Mac\'s frames as a key does');
  assert.strictEqual(written.length, 1);
  assert.strictEqual(written[0][0], hint);
  const english = written[0][1];
  assert.match(english, /^In Safari, voice input uses Whisper large v3 turbo on your OpenRouter key, or OpenAI's speech model on your OpenAI key\. Without a key it uses your Complimentary Credits while they last\. /);
  // The line is in the catalogue, where the panel finds it by its English.
  const exact = fs.readFileSync(path.join(root, 'extension/utils/panel-exact.js'), 'utf8');
  assert.ok(exact.includes(JSON.stringify(english) + ':"panel_voice_safari_hint"'));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(root, 'extension/_locales/en/messages.json'), 'utf8')).panel_voice_safari_hint.message, english);
  // Every option the card has is one the engines know, so the list above is the whole of it.
  const card = html.slice(html.indexOf('<select id="sttProvider"'), html.indexOf('</select>', html.indexOf('<select id="sttProvider"')));
  assert.deepStrictEqual(Array.from(card.matchAll(/<option value="(\w+)"/g), (m) => m[1]), ['auto', 'fsb', 'browser', 'whisper']);

  // It runs only with the mic in Safari's bar, before the native panel is set up.
  const init = optionsSource.slice(optionsSource.indexOf('function initializeVoiceInputSettings() {'));
  assert.match(init, /if \(caps\?\.micHost === 'native'\) \{\s*if \(caps\.voiceInput !== false\) configureNativeVoiceInput\(\);/);
  // A stored choice the card no longer has shows as Automatic, which is how the worker reads it.
  assert.match(optionsSource, /elements\.sttProvider\.value = normalizeSttProvider\(settings\.sttProvider\);\s*if \(elements\.sttProvider\.selectedIndex < 0\) elements\.sttProvider\.value = 'auto';/);
  assert.deepStrictEqual(models.route({ provider: 'browser', keys: { openrouter: 'k' }, state: null, now: 1, trial: true, without: models.NATIVE_WITHOUT }).map((one) => one.engine), ['openrouter', 'fsb']);
  assert.deepStrictEqual(models.route({ provider: 'fsb', keys: { openrouter: 'k' }, state: null, now: 1, trial: true, without: models.NATIVE_WITHOUT }).map((one) => one.engine), ['fsb'], 'and the free trial can be the choice');
  // What the trial has left is told in Safari too: the same engines, less the browser's.
  const forVoice = optionsSource.slice(optionsSource.indexOf('async function fsbTrialForVoice() {'));
  assert.match(forVoice.slice(0, forVoice.indexOf('\n}\n')), /const without = globalThis\.FsbPlatform\?\.caps\?\.micHost === 'native' \? models\.NATIVE_WITHOUT : \[\];/);
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`PASS: ${name}`);
    } catch (error) {
      failures++;
      console.error(`FAIL: ${name}`);
      console.error(error.stack || error);
    }
  }

  if (failures) {
    console.error(`\n${failures} voice-input settings test(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll ${tests.length} voice-input settings tests passed.`);
  }
})();
