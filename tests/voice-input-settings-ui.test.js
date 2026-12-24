'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
  assert.ok(html.indexOf('<script src="../utils/fsb-transcription.js"></script>') <
    html.indexOf('<script src="options.js"></script>'), 'the control panel loads the transcription client');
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
  const show = (voiceOn, stored) => {
    const classes = new Set(['is-disabled']);
    const label = { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } };
    const toggle = { checked: true, disabled: true, closest: (selector) => (selector === '.modern-toggle' ? label : null) };
    const line = { hidden: true, textContent: '' };
    renderContinuous({ toggle, line, voiceOn, models, stored, now: NOW, write: (el, english) => { el.textContent = english; } });
    assert.strictEqual(toggle.checked, true, 'what was chosen stays');
    assert.deepStrictEqual([classes.has('is-disabled'), line.hidden], [toggle.disabled, !toggle.disabled]);
    return toggle.disabled ? line.textContent : 'on';
  };
  const stored = (one) => ({ openrouterApiKey: KEY, [models.STORAGE_KEY]: state(one) });
  assert.strictEqual(show(true, stored()), 'on');
  assert.strictEqual(show(false, stored()), 'Turn on microphone voice input first.');
  assert.strictEqual(show(true, { openaiApiKey: 'sk-1' }), 'Needs an OpenRouter API key. Add yours in API Configuration.');
  assert.match(show(true, stored({ speech: false })), /does not offer Whisper large v3 turbo/);
  assert.match(show(true, stored({ loop: false })), /does not offer Nemotron 3\.5 Lightning/);
  assert.match(show(true, stored({ refusedUntil: NOW + 1 })), /refused your API key/);
  assert.match(show(true, { openrouterApiKey: KEY }), /^Waiting for OpenRouter/);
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
  assert.match(optionsSource, /if \(changes\.voiceInputEnabled \|\| changes\.openrouterApiKey \|\| changes\[globalThis\.FsbVoiceModels\?\.STORAGE_KEY\]\) \{\s*void renderVoiceMode\(\);/);
  assert.match(optionsSource, /if \(section === 'advanced'\) \{\s*askForVoiceModels\(\);\s*void renderVoiceMode\(\);/);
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
  const background = fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8');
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
  const background = fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8');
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
  const background = fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8');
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

test('the free minutes show while FSB transcription does the work, picked or by Automatic', async () => {
  const start = optionsSource.indexOf('async function usesHostedVoice() {');
  const end = optionsSource.indexOf('\n}', start) + 2;
  assert.ok(start !== -1 && end > start);
  const uses = async (provider, store) => {
    const ctx = vm.createContext({
      elements: { sttProvider: { value: provider } },
      normalizeSttProvider: (value) => value,
      chrome: { storage: { local: { async get() { return store; } } } },
      Date, Object
    });
    ctx.globalThis = ctx;
    vm.runInContext(fs.readFileSync(path.join(root, 'extension/utils/voice-models.js'), 'utf8'), ctx);
    vm.runInContext(optionsSource.slice(start, end) + '\nthis.__uses = usesHostedVoice;', ctx);
    return ctx.__uses();
  };
  assert.strictEqual(await uses('fsb', { openrouterApiKey: 'k' }), true);
  assert.strictEqual(await uses('browser', {}), false);
  assert.strictEqual(await uses('whisper', {}), false);
  assert.strictEqual(await uses('auto', {}), true, 'no key of the user');
  assert.strictEqual(await uses('auto', { openrouterApiKey: 'k' }), false);
  assert.strictEqual(await uses('auto', { openaiApiKey: 'k' }), false);
  assert.match(optionsSource, /if \(section === 'advanced'\) \{\s*askForVoiceModels\(\);/, 'the card asks which models are listed as it opens');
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
