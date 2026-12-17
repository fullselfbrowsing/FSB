'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const speechSourcePath = path.join(__dirname, '..', 'extension', 'ui', 'speech-to-text.js');
const permissionSourcePath = path.join(__dirname, '..', 'extension', 'ui', 'microphone-permission.js');
const permissionHtmlPath = path.join(__dirname, '..', 'extension', 'ui', 'microphone-permission.html');
const transcriptionSourcePath = path.join(__dirname, '..', 'extension', 'utils', 'fsb-transcription.js');
const speechSource = fs.readFileSync(speechSourcePath, 'utf8');
const transcriptionSource = fs.readFileSync(transcriptionSourcePath, 'utf8');
const permissionSource = fs.readFileSync(permissionSourcePath, 'utf8');
const permissionHtml = fs.readFileSync(permissionHtmlPath, 'utf8');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function namedError(name, message = name) {
  const error = new Error(message);
  error.name = name;
  return error;
}

function makeClassList(initial = []) {
  const values = new Set(initial);
  return {
    add(...names) { names.forEach(name => values.add(name)); },
    remove(...names) { names.forEach(name => values.delete(name)); },
    contains(name) { return values.has(name); },
    toggle(name, force) {
      const next = force === undefined ? !values.has(name) : !!force;
      if (next) values.add(name);
      else values.delete(name);
      return next;
    }
  };
}

function makeElements(initialText = '') {
  const icon = { className: 'fa fa-microphone' };
  const listeners = {};
  const inputEvents = [];
  const targetInput = {
    textContent: initialText,
    dataset: { placeholder: 'Ask me to automate something...' },
    setAttribute(name, value) {
      if (name === 'data-placeholder') this.dataset.placeholder = value;
    },
    dispatchEvent(event) { inputEvents.push(event); }
  };
  const micBtn = {
    title: 'Voice input',
    hidden: false,
    attributes: {},
    classList: makeClassList(),
    querySelector(selector) { return selector === 'i' ? icon : null; },
    addEventListener(type, handler) { listeners[type] = handler; },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; }
  };
  const sendBtn = { classList: makeClassList() };
  return { targetInput, micBtn, sendBtn, icon, listeners, inputEvents };
}

function makeStream(events = []) {
  const track = {
    stopCalls: 0,
    stop() {
      this.stopCalls++;
      events.push('track-stop');
    }
  };
  return {
    track,
    stream: { getTracks: () => [track] }
  };
}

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

function makeHarness(options = {}) {
  const events = [];
  const elements = makeElements(options.initialText || '');
  const recognitionInstances = [];
  const permissionTabs = [];
  const removedTabListeners = new Set();
  const runtimeMessageListeners = new Set();
  const pendingTimers = new Map();
  let storageChangeHandler = null;
  const calls = {
    permissionQuery: 0,
    getUserMedia: 0,
    permissionTabsOpened: 0,
    permissionTabsFocused: 0,
    permissionTabsRemoved: 0,
    runtimeMessages: 0,
    tabQueries: 0,
    scriptInjections: 0
  };

  const permissionStatus = makePermissionStatus(options.permissionState || 'prompt');

  class MockSpeechRecognition {
    constructor() {
      this.startCalls = 0;
      this.stopCalls = 0;
      this.abortCalls = 0;
      recognitionInstances.push(this);
    }

    start() {
      this.startCalls++;
      events.push('recognition-start');
      if (options.recognitionStartError) throw options.recognitionStartError;
      if (options.autoRecognitionStart !== false && this.onstart) this.onstart();
    }

    stop() {
      this.stopCalls++;
      if (this.onend) this.onend();
    }

    abort() {
      this.abortCalls++;
      if (this.onerror) this.onerror({ error: 'aborted' });
      if (this.onend) this.onend();
    }

    emitResult(results) {
      this.onresult({
        resultIndex: 0,
        results: results.map(({ text, final }) => {
          const result = [{ transcript: text }];
          result.isFinal = final;
          return result;
        })
      });
    }

    emitError(error) {
      if (this.onerror) this.onerror({ error });
      if (this.onend) this.onend();
    }
  }

  const defaultStream = options.stream || makeStream(events);
  const getUserMedia = async constraints => {
    calls.getUserMedia++;
    events.push('get-user-media');
    if (options.getUserMedia) return options.getUserMedia(constraints);
    return defaultStream.stream;
  };

  // Voice input is off by default; most cases test a user who turned it on.
  const store = Object.assign({}, options.settings || { voiceInputEnabled: true });
  const storageWrites = [];
  const chrome = {
    storage: {
      local: {
        get: options.storageGet || (async () => Object.assign({}, store)),
        set: options.storageSetUnsupported ? undefined : async (items) => {
          storageWrites.push(JSON.parse(JSON.stringify(items)));
          events.push('storage-set:' + Object.keys(items).join(','));
          if (options.storageSetError) throw options.storageSetError;
          Object.assign(store, items);
        }
      },
      onChanged: { addListener(handler) { storageChangeHandler = handler; } }
    },
    runtime: {
      id: 'test-extension',
      getURL(relativePath) { return `chrome-extension://test-extension/${relativePath}`; },
      onMessage: {
        addListener(handler) { runtimeMessageListeners.add(handler); },
        removeListener(handler) { runtimeMessageListeners.delete(handler); }
      },
      async sendMessage() {
        calls.runtimeMessages++;
        throw new Error('STT must not use runtime relay messages');
      }
    },
    tabs: {
      onRemoved: {
        addListener(handler) { removedTabListeners.add(handler); },
        removeListener(handler) { removedTabListeners.delete(handler); }
      },
      async create(details) {
        calls.permissionTabsOpened++;
        events.push('permission-tab-open');
        if (options.permissionTabCreateError) throw options.permissionTabCreateError;
        const tab = { id: 70 + permissionTabs.length, ...details };
        permissionTabs.push(tab);
        return tab;
      },
      async update(tabId, details) {
        calls.permissionTabsFocused++;
        const tab = permissionTabs.find(item => item.id === tabId);
        if (!tab) throw new Error('No such tab');
        Object.assign(tab, details);
        return tab;
      },
      async remove(tabId) {
        calls.permissionTabsRemoved++;
        events.push('permission-tab-remove');
        for (const handler of [...removedTabListeners]) handler(tabId);
      },
      async query() {
        calls.tabQueries++;
        throw new Error('STT must not inspect the active tab');
      }
    },
    scripting: {
      async executeScript() {
        calls.scriptInjections++;
        throw new Error('STT must not inject a content script');
      }
    }
  };

  let timerId = 0;
  const sandbox = {
    chrome,
    navigator: {
      language: 'en-US',
      permissions: options.permissionsUnsupported ? undefined : {
        async query(descriptor) {
          calls.permissionQuery++;
          assert.strictEqual(descriptor.name, 'microphone');
          if (options.permissionQueryError) throw options.permissionQueryError;
          return permissionStatus;
        }
      },
      mediaDevices: options.mediaDevicesUnsupported ? undefined : { getUserMedia }
    },
    document: {
      createRange() {
        return { selectNodeContents() {}, collapse() {} };
      }
    },
    Event: class Event {
      constructor(type, init) {
        this.type = type;
        this.bubbles = !!init?.bubbles;
      }
    },
    Blob: options.Blob || class Blob {
      constructor(parts, init) {
        this.parts = parts;
        this.type = init?.type;
      }
    },
    FormData: options.FormData || class FormData {
      constructor() { this.entries = []; }
      append(...args) { this.entries.push(args); }
    },
    fetch: options.fetch || (async () => ({ ok: true, json: async () => ({ text: '' }) })),
    console: options.console || { warn() {}, error() {}, log() {} },
    setTimeout(handler, delay) {
      const id = ++timerId;
      pendingTimers.set(id, { handler, delay });
      return id;
    },
    clearTimeout(id) { pendingTimers.delete(id); },
    MediaRecorder: options.MediaRecorder,
    AbortController: options.AbortController === false ? undefined : AbortController,
    crypto: options.crypto,
    Promise,
    Error
  };

  sandbox.window = {
    SpeechRecognition: options.recognitionUnsupported
      ? undefined
      : (options.SpeechRecognition || MockSpeechRecognition),
    webkitSpeechRecognition: undefined,
    getSelection() {
      return { removeAllRanges() {}, addRange() {} };
    }
  };

  vm.createContext(sandbox);
  if (options.loadTranscription) {
    vm.runInContext(transcriptionSource, sandbox, { filename: transcriptionSourcePath });
  }
  vm.runInContext(
    speechSource + '\n;globalThis.FSBSpeechToText = FSBSpeechToText;',
    sandbox,
    { filename: speechSourcePath }
  );

  const stt = options.sttOptions
    ? new sandbox.FSBSpeechToText(
      elements.targetInput,
      elements.micBtn,
      elements.sendBtn,
      options.sttOptions
    )
    : new sandbox.FSBSpeechToText(
      elements.targetInput,
      elements.micBtn,
      elements.sendBtn
    );

  return {
    stt,
    calls,
    events,
    store,
    storageWrites,
    pendingTimers,
    elements,
    permissionStatus,
    permissionTabs,
    recognitionInstances,
    defaultStream,
    sandbox,
    emitStorageChange(changes) {
      storageChangeHandler?.(changes, 'local');
    },
    emitTabRemoved(tabId) {
      for (const handler of [...removedTabListeners]) handler(tabId);
    },
    emitRuntimeMessage(message, sender = {}) {
      for (const handler of [...runtimeMessageListeners]) {
        handler(message, sender);
      }
    },
    runtimeMessageListenerCount() {
      return runtimeMessageListeners.size;
    },
    runTimer(delay) {
      const match = [...pendingTimers.entries()].find(([, timer]) => timer.delay === delay);
      assert.ok(match, `expected a pending ${delay}ms timer`);
      pendingTimers.delete(match[0]);
      match[1].handler();
    }
  };
}

function makePermissionPageHarness(options = {}) {
  const events = [];
  const timers = [];
  const stream = options.stream || makeStream(events);
  const calls = {
    getUserMedia: 0,
    permissionQuery: 0,
    currentTab: 0,
    tabsRemoved: 0,
    settingsTabsOpened: 0,
    windowClose: 0,
    runtimeMessages: 0
  };

  function makeButton(initialClasses = []) {
    const listeners = {};
    return {
      classList: makeClassList(initialClasses),
      disabled: false,
      textContent: '',
      addEventListener(type, handler) { listeners[type] = handler; },
      click() { return listeners.click?.(); }
    };
  }

  const elements = {
    allowMicBtn: makeButton(),
    openSettingsBtn: makeButton(['hidden']),
    status: { textContent: '', className: '' }
  };

  const sandbox = {
    document: {
      getElementById(id) { return elements[id]; }
    },
    navigator: {
      permissions: options.permissionsUnsupported ? undefined : {
        async query(descriptor) {
          calls.permissionQuery++;
          assert.strictEqual(descriptor.name, 'microphone');
          return { state: options.permissionState || 'prompt' };
        }
      },
      mediaDevices: options.mediaDevicesUnsupported ? undefined : {
        async getUserMedia(constraints) {
          calls.getUserMedia++;
          assert.strictEqual(constraints.audio, true);
          if (options.getUserMediaError) throw options.getUserMediaError;
          return stream.stream;
        }
      }
    },
    chrome: {
      runtime: {
        async sendMessage(message) {
          assert.strictEqual(message?.type, 'fsb:microphone-permission-granted');
          calls.runtimeMessages++;
        }
      },
      tabs: {
        async getCurrent() {
          calls.currentTab++;
          return { id: 91 };
        },
        async remove(tabId) {
          assert.strictEqual(tabId, 91);
          calls.tabsRemoved++;
        },
        async create(details) {
          assert.strictEqual(details.url, 'chrome://settings/content/microphone');
          calls.settingsTabsOpened++;
          return { id: 92 };
        }
      }
    },
    window: {
      close() { calls.windowClose++; }
    },
    console: { warn() {}, error() {}, log() {} },
    setTimeout(handler, delay) {
      timers.push({ handler, delay });
      return timers.length;
    },
    Promise,
    Error
  };

  vm.createContext(sandbox);
  vm.runInContext(permissionSource, sandbox, { filename: permissionSourcePath });

  return { sandbox, elements, calls, events, timers, stream };
}

async function flushMicrotasks() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test('first browser use grants in a top-level extension tab, then transcribes and stops cleanly', async () => {
  const h = makeHarness({ initialText: 'Draft', permissionState: 'prompt' });

  const startPromise = h.stt.start();
  await flushMicrotasks();

  assert.strictEqual(h.calls.permissionTabsOpened, 1);
  assert.strictEqual(
    h.permissionTabs[0].url,
    'chrome-extension://test-extension/ui/microphone-permission.html'
  );
  assert.strictEqual(h.calls.getUserMedia, 0, 'the embedded side panel must not request the initial grant');
  assert.strictEqual(h.recognitionInstances.length, 0);
  assert.strictEqual(h.stt.isStarting, true);

  h.permissionStatus.setState('granted');
  await startPromise;
  await flushMicrotasks();

  assert.strictEqual(h.recognitionInstances.length, 1);
  assert.strictEqual(h.stt.isRecording, true);
  assert.strictEqual(h.elements.micBtn.classList.contains('recording'), true);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), true);
  assert.strictEqual(h.calls.permissionTabsRemoved, 1);

  const firstRecognition = h.recognitionInstances[0];
  firstRecognition.emitResult([{ text: 'hello', final: false }]);
  assert.strictEqual(h.elements.targetInput.textContent, 'Draft hello');
  firstRecognition.emitResult([{ text: 'hello world', final: true }]);
  assert.strictEqual(h.elements.targetInput.textContent, 'Draft hello world');
  assert.ok(h.elements.inputEvents.length >= 2);

  h.stt.stop();
  assert.strictEqual(firstRecognition.stopCalls, 1);
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.micBtn.title, 'Voice input');
  assert.strictEqual(h.elements.icon.className, 'fa fa-microphone');
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);

  const permissionQueries = h.calls.permissionQuery;
  await h.stt.start();
  assert.strictEqual(h.calls.permissionTabsOpened, 1, 'the extension-origin grant should be cached');
  assert.strictEqual(h.calls.permissionQuery, permissionQueries, 'the panel-lifetime grant should skip another query');
  assert.strictEqual(h.recognitionInstances.length, 2);
  h.stt.stop();

  assert.strictEqual(h.calls.runtimeMessages, 0);
  assert.strictEqual(h.calls.tabQueries, 0);
  assert.strictEqual(h.calls.scriptInjections, 0);
});

test('the permission page requests once and immediately stops its probe stream', async () => {
  const h = makePermissionPageHarness();
  await flushMicrotasks();

  assert.strictEqual(h.calls.getUserMedia, 1);
  assert.strictEqual(h.stream.track.stopCalls, 1);
  assert.strictEqual(h.calls.runtimeMessages, 1);
  assert.strictEqual(h.elements.status.className, 'success');
  assert.ok(h.elements.status.textContent.includes('Microphone enabled'));
  assert.strictEqual(h.elements.allowMicBtn.disabled, true);
  assert.strictEqual(h.timers.length, 1);
  assert.strictEqual(h.timers[0].delay, 700);

  h.timers[0].handler();
  await flushMicrotasks();
  assert.strictEqual(h.calls.tabsRemoved, 1);
});

test('an existing extension-origin grant skips the permission tab and side-panel probe', async () => {
  const h = makeHarness({ permissionState: 'granted' });
  await h.stt.start();

  assert.strictEqual(h.calls.permissionQuery, 1);
  assert.strictEqual(h.calls.permissionTabsOpened, 0);
  assert.strictEqual(h.calls.getUserMedia, 0);
  assert.strictEqual(h.stt.isRecording, true);
  h.stt.stop();
});

for (const scenario of [
  { name: 'is unavailable', options: { permissionsUnsupported: true } },
  { name: 'throws', options: { permissionQueryError: namedError('NotSupportedError') } }
]) {
  test(`permission helper success starts recognition when the Permissions API ${scenario.name}`, async () => {
    const h = makeHarness(scenario.options);
    const startPromise = h.stt.start();
    await flushMicrotasks();

    const permissionTabId = h.permissionTabs[0].id;
    assert.strictEqual(h.runtimeMessageListenerCount(), 1);
    h.emitRuntimeMessage(
      { type: 'fsb:microphone-permission-granted' },
      { id: 'test-extension', tab: { id: permissionTabId } }
    );
    await startPromise;

    assert.strictEqual(h.recognitionInstances.length, 1);
    assert.strictEqual(h.stt.isRecording, true);
    assert.strictEqual(h.runtimeMessageListenerCount(), 0);
    h.stt.stop();
  });
}

test('permission helper ignores grant messages from any other tab', async () => {
  const h = makeHarness({ permissionsUnsupported: true });
  const startPromise = h.stt.start();
  await flushMicrotasks();

  const permissionTabId = h.permissionTabs[0].id;
  h.emitRuntimeMessage(
    { type: 'fsb:microphone-permission-granted' },
    { id: 'other-extension', tab: { id: permissionTabId } }
  );
  h.emitRuntimeMessage(
    { type: 'fsb:microphone-permission-granted' },
    { id: 'test-extension', tab: { id: permissionTabId + 1 } }
  );
  h.emitTabRemoved(permissionTabId);
  await startPromise;

  assert.strictEqual(h.recognitionInstances.length, 0);
  assert.strictEqual(h.runtimeMessageListenerCount(), 0);
});

test('permission helper timeout removes its runtime listener and returns to idle', async () => {
  const h = makeHarness({ permissionsUnsupported: true });
  const startPromise = h.stt.start();
  await flushMicrotasks();

  assert.strictEqual(h.runtimeMessageListenerCount(), 1);
  h.runTimer(120000);
  await startPromise;

  assert.strictEqual(h.runtimeMessageListenerCount(), 0);
  assert.strictEqual(h.stt.isStarting, false);
  assert.strictEqual(h.stt.isRecording, false);
  assert.ok(h.elements.micBtn.title.includes('Microphone permission was not enabled'));
});

test('voice input defaults off, shows the mic once turned on, and a disabled setting blocks startup', async () => {
  const unset = makeHarness({ permissionState: 'granted', settings: {} });
  assert.strictEqual(unset.elements.micBtn.hidden, true, 'the mic stays hidden while settings load');
  await unset.stt._settingsReady;
  assert.strictEqual(unset.stt.voiceInputEnabled, false);
  assert.strictEqual(unset.elements.micBtn.hidden, true);
  await unset.stt.start();
  assert.strictEqual(unset.recognitionInstances.length, 0);
  assert.strictEqual(unset.calls.permissionQuery, 0);

  const enabled = makeHarness({ permissionState: 'granted', settings: { voiceInputEnabled: true } });
  await enabled.stt._settingsReady;
  assert.strictEqual(enabled.stt.voiceInputEnabled, true);
  assert.strictEqual(enabled.elements.micBtn.hidden, false);
  assert.strictEqual(enabled.elements.micBtn.classList.contains('hidden'), false);

  const disabled = makeHarness({
    permissionState: 'granted',
    settings: { voiceInputEnabled: false }
  });
  await disabled.stt._settingsReady;
  assert.strictEqual(disabled.stt.voiceInputEnabled, false);
  assert.strictEqual(disabled.elements.micBtn.hidden, true);
  assert.strictEqual(disabled.elements.micBtn.attributes['aria-hidden'], 'true');

  await disabled.stt.start();
  assert.strictEqual(disabled.recognitionInstances.length, 0);
  assert.strictEqual(disabled.calls.permissionQuery, 0);
  assert.strictEqual(disabled.calls.permissionTabsOpened, 0);
  assert.strictEqual(disabled.elements.sendBtn.classList.contains('hidden'), false);
});

test('a live disable aborts browser recognition, hides the mic, and re-enable reuses the grant', async () => {
  const h = makeHarness({ permissionState: 'granted' });
  await h.stt.start();
  const recognition = h.recognitionInstances[0];
  assert.strictEqual(h.stt.isRecording, true);

  h.emitStorageChange({ voiceInputEnabled: { oldValue: true, newValue: false } });
  await flushMicrotasks();
  assert.strictEqual(recognition.abortCalls, 1);
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.micBtn.hidden, true);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);

  h.emitStorageChange({ voiceInputEnabled: { oldValue: false, newValue: true } });
  assert.strictEqual(h.elements.micBtn.hidden, false);
  assert.strictEqual(h.elements.micBtn.attributes['aria-hidden'], undefined);

  const permissionQueries = h.calls.permissionQuery;
  await h.stt.start();
  assert.strictEqual(h.recognitionInstances.length, 2);
  assert.strictEqual(h.calls.permissionQuery, permissionQueries);
  h.stt.stop();
});

test('disabling while permission is pending cancels the wait and closes the helper tab', async () => {
  const h = makeHarness({ permissionState: 'prompt' });
  const startPromise = h.stt.start();
  await flushMicrotasks();
  assert.strictEqual(h.calls.permissionTabsOpened, 1);
  assert.strictEqual(h.stt.isStarting, true);

  h.emitStorageChange({ voiceInputEnabled: { oldValue: true, newValue: false } });
  await startPromise;
  await flushMicrotasks();

  assert.strictEqual(h.calls.permissionTabsRemoved, 1);
  assert.strictEqual(h.recognitionInstances.length, 0);
  assert.strictEqual(h.runtimeMessageListenerCount(), 0);
  assert.strictEqual(h.stt.isStarting, false);
  assert.strictEqual(h.elements.micBtn.hidden, true);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
});

test('duplicate starts are ignored while the permission tab is open', async () => {
  const h = makeHarness({ permissionState: 'prompt' });

  const firstStart = h.stt.start();
  const duplicateStart = h.stt.start();
  await flushMicrotasks();
  assert.strictEqual(h.calls.permissionTabsOpened, 1);
  assert.strictEqual(h.stt.isStarting, true);

  h.permissionStatus.setState('granted');
  await Promise.all([firstStart, duplicateStart]);

  assert.strictEqual(h.recognitionInstances.length, 1);
  assert.strictEqual(h.stt.isRecording, true);
  h.stt.stop();
});

for (const scenario of [
  {
    name: 'denied permission',
    permissionState: 'denied',
    error: namedError('NotAllowedError', 'Permission denied'),
    message: 'Microphone access is blocked for FSB',
    settingsVisible: true
  },
  {
    name: 'missing microphone',
    permissionState: 'prompt',
    error: namedError('NotFoundError'),
    message: 'No microphone was found',
    settingsVisible: false
  },
  {
    name: 'busy microphone',
    permissionState: 'prompt',
    error: namedError('NotReadableError'),
    message: 'microphone is busy or unavailable',
    settingsVisible: false
  }
]) {
  test(`permission page explains ${scenario.name} and remains retryable`, async () => {
    const h = makePermissionPageHarness({
      permissionState: scenario.permissionState,
      getUserMediaError: scenario.error
    });
    await flushMicrotasks();

    assert.strictEqual(h.elements.status.className, 'error');
    assert.ok(h.elements.status.textContent.includes(scenario.message));
    assert.strictEqual(h.elements.allowMicBtn.disabled, false);
    assert.strictEqual(h.elements.allowMicBtn.textContent, 'Try again');
    assert.strictEqual(
      h.elements.openSettingsBtn.classList.contains('hidden'),
      !scenario.settingsVisible
    );
  });
}

test('a persisted denial opens the extension-owned recovery page and returns the side panel to idle', async () => {
  const h = makeHarness({ permissionState: 'denied' });
  await h.stt.start();

  assert.strictEqual(h.calls.permissionTabsOpened, 1);
  assert.strictEqual(h.calls.getUserMedia, 0);
  assert.strictEqual(h.recognitionInstances.length, 0);
  assert.strictEqual(h.stt.isStarting, false);
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
  assert.ok(h.elements.micBtn.title.includes('follow the instructions in the permission tab'));
});

test('closing the permission tab without granting returns the side panel to idle', async () => {
  const h = makeHarness({ permissionState: 'prompt' });
  const startPromise = h.stt.start();
  await flushMicrotasks();

  h.emitTabRemoved(h.permissionTabs[0].id);
  await startPromise;

  assert.strictEqual(h.stt.isStarting, false);
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
  assert.ok(h.elements.micBtn.title.includes('Microphone permission was not enabled'));
});

test('unsupported browser speech recognition fails locally without opening permission UI', async () => {
  const h = makeHarness({ recognitionUnsupported: true });
  await h.stt.start();

  assert.strictEqual(h.calls.permissionTabsOpened, 0);
  assert.strictEqual(h.calls.getUserMedia, 0);
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
  assert.strictEqual(
    h.elements.micBtn.title,
    'Speech recognition is not supported in this browser'
  );
});

test('browser recognition capture errors return to idle with a useful message', async () => {
  const h = makeHarness({ permissionState: 'granted' });
  await h.stt.start();
  h.recognitionInstances[0].emitError('audio-capture');

  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
  assert.ok(h.elements.micBtn.title.includes('No microphone was found'));
});

test('settings are awaited and a Whisper failure restores idle UI', async () => {
  const settingsGate = deferred();
  const recorderInstances = [];
  const stream = makeStream();

  class MockMediaRecorder {
    constructor(inputStream, options) {
      this.stream = inputStream;
      this.options = options;
      this.state = 'inactive';
      recorderInstances.push(this);
    }

    start(timeslice) {
      this.timeslice = timeslice;
      this.state = 'recording';
    }

    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: { size: 4 } });
      this.stopPromise = this.onstop();
    }
  }

  const h = makeHarness({
    permissionState: 'granted',
    storageGet: () => settingsGate.promise,
    stream,
    MediaRecorder: MockMediaRecorder,
    fetch: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'bad API key' } })
    })
  });

  const startPromise = h.stt.start();
  await flushMicrotasks();
  assert.strictEqual(recorderInstances.length, 0, 'provider selection must wait for settings');
  assert.strictEqual(h.recognitionInstances.length, 0, 'browser STT must not win the settings race');

  settingsGate.resolve({ sttProvider: 'whisper', openaiApiKey: 'test-key', voiceInputEnabled: true });
  await startPromise;
  assert.strictEqual(recorderInstances.length, 1);
  assert.strictEqual(h.calls.permissionTabsOpened, 0);
  assert.strictEqual(h.stt.isRecording, true);

  h.stt.stop();
  await recorderInstances[0].stopPromise;

  assert.strictEqual(stream.track.stopCalls, 1);
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.stt.isTranscribing, false);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
  assert.ok(h.elements.micBtn.title.includes('Whisper failed: bad API key'));
});

test('disabling an active Whisper recording stops tracks and discards captured audio', async () => {
  const recorderInstances = [];
  const stream = makeStream();
  let fetchCalls = 0;

  class MockMediaRecorder {
    constructor() {
      this.state = 'inactive';
      this.stopCalls = 0;
      recorderInstances.push(this);
    }

    start() {
      this.state = 'recording';
    }

    stop() {
      this.stopCalls++;
      this.state = 'inactive';
      this.ondataavailable?.({ data: { size: 4 } });
      this.stopPromise = this.onstop?.();
    }
  }

  const h = makeHarness({
    permissionState: 'granted',
    settings: {
      voiceInputEnabled: true,
      sttProvider: 'whisper',
      openaiApiKey: 'test-key'
    },
    stream,
    MediaRecorder: MockMediaRecorder,
    fetch: async () => {
      fetchCalls++;
      return { ok: true, json: async () => ({ text: 'should not appear' }) };
    }
  });

  await h.stt.start();
  assert.strictEqual(h.stt.isRecording, true);
  h.emitStorageChange({ voiceInputEnabled: { oldValue: true, newValue: false } });
  await recorderInstances[0].stopPromise;

  assert.strictEqual(recorderInstances[0].stopCalls, 1);
  assert.strictEqual(stream.track.stopCalls, 1);
  assert.strictEqual(fetchCalls, 0);
  assert.strictEqual(h.elements.targetInput.textContent, '');
  assert.strictEqual(h.stt.isRecording, false);
  assert.strictEqual(h.elements.micBtn.hidden, true);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);
});

test('disabling an in-flight Whisper transcription aborts it and ignores a late response', async () => {
  const responseGate = deferred();
  const recorderInstances = [];
  const stream = makeStream();
  let requestSignal = null;

  class MockMediaRecorder {
    constructor() {
      this.state = 'inactive';
      recorderInstances.push(this);
    }

    start() {
      this.state = 'recording';
    }

    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: { size: 4 } });
      this.stopPromise = this.onstop();
    }
  }

  const h = makeHarness({
    permissionState: 'granted',
    settings: {
      voiceInputEnabled: true,
      sttProvider: 'whisper',
      openaiApiKey: 'test-key'
    },
    stream,
    MediaRecorder: MockMediaRecorder,
    fetch: async (_url, request) => {
      requestSignal = request.signal;
      return responseGate.promise;
    }
  });

  await h.stt.start();
  h.stt.stop();
  await flushMicrotasks();
  assert.strictEqual(h.stt.isTranscribing, true);
  assert.ok(requestSignal);
  assert.strictEqual(requestSignal.aborted, false);

  h.emitStorageChange({ voiceInputEnabled: { oldValue: true, newValue: false } });
  assert.strictEqual(requestSignal.aborted, true);
  assert.strictEqual(h.stt.isTranscribing, false);
  assert.strictEqual(h.elements.micBtn.hidden, true);
  assert.strictEqual(h.elements.sendBtn.classList.contains('hidden'), false);

  responseGate.resolve({ ok: true, json: async () => ({ text: 'late transcript' }) });
  await recorderInstances[0].stopPromise;
  assert.strictEqual(h.elements.targetInput.textContent, '');
  assert.strictEqual(h.elements.micBtn.classList.contains('error'), false);
});

// ── FSB transcription (utils/fsb-transcription.js, loaded as in sidepanel.html) ──

const FSB_VOICE_ID = '3f2a8c1e-5b7d-4e9f-a1c2-d3e4f5a6b7c8';
const FSB_NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const FSB_RESETS_AT = '2027-01-01T00:00:00.000Z';
const FSB_TRANSCRIBE_URL = 'https://full-selfbrowsing.com/api/stt/transcribe';

function fsbReply(body, status = 200) {
  return { status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}

function fsbOk(overrides = {}) {
  return fsbReply(Object.assign({
    ok: true,
    text: 'hello from fsb',
    secondsUsed: 5,
    secondsLeft: 3595,
    secondsPerMonth: 3600,
    resetsAt: FSB_RESETS_AT,
    maxClipSeconds: 120
  }, overrides));
}

function fsbRefusal(reason, status, extra = {}) {
  return fsbReply(Object.assign({
    ok: false, reason, httpStatus: status, resetsAt: null, retryAfterMs: null
  }, extra), status);
}

class SizedBlob {
  constructor(parts, init) {
    this.parts = parts;
    this.type = init?.type || '';
    this.size = parts.reduce((total, part) => total + (part.size || 0), 0);
  }
}

// Plain copies, so values from the vm realm compare with deepStrictEqual.
const plain = value => JSON.parse(JSON.stringify(value));

function makeFsbHarness(options = {}) {
  const clock = { now: options.now ?? FSB_NOW };
  const notices = [];
  const requests = [];
  const replies = [...(options.replies || [])];
  const recorders = [];

  class MockMediaRecorder {
    constructor(stream, recorderOptions) {
      this.options = recorderOptions;
      this.state = 'inactive';
      this.stopCalls = 0;
      recorders.push(this);
    }

    static isTypeSupported(type) {
      return (options.supportedTypes || ['audio/webm', 'audio/ogg', 'audio/mp4']).includes(type);
    }

    start(timeslice) {
      this.timeslice = timeslice;
      this.state = 'recording';
    }

    stop() {
      this.stopCalls++;
      this.state = 'inactive';
      this.ondataavailable?.({ data: { size: 4000 } });
      this.stopPromise = this.onstop?.();
    }
  }

  let h = null;
  const sttOptions = { now: () => clock.now };
  if (!options.noNoticeHandler) {
    sttOptions.onNotice = (code, detail) => {
      notices.push({ code, recordingLost: detail.recordingLost });
    };
  }

  h = makeHarness({
    permissionState: 'granted',
    loadTranscription: options.loadTranscription !== false,
    settings: Object.assign({ voiceInputEnabled: true, sttProvider: 'fsb' }, options.settings),
    MediaRecorder: options.noMediaRecorder ? undefined : MockMediaRecorder,
    Blob: SizedBlob,
    crypto: { randomUUID: () => FSB_VOICE_ID.toUpperCase() },
    storageSetError: options.storageSetError,
    sttOptions,
    fetch: async (url, init) => {
      requests.push({ url, init });
      h.events.push('fetch');
      const next = replies.length ? replies.shift() : fsbOk();
      return typeof next === 'function' ? next(url, init) : next;
    }
  });

  return Object.assign(h, {
    clock,
    notices,
    requests,
    recorders,
    replies,
    async recordClip(seconds = 5) {
      await h.stt.start();
      assert.strictEqual(h.stt.isRecording, true, 'an FSB clip is recording');
      const recorder = recorders[recorders.length - 1];
      clock.now += seconds * 1000;
      h.stt.stop();
      await recorder.stopPromise;
      return recorder;
    },
    async pressMicExpectingBrowser(message) {
      const recognitions = h.recognitionInstances.length;
      const recorderCount = recorders.length;
      await h.stt.start();
      assert.strictEqual(h.recognitionInstances.length, recognitions + 1, message);
      assert.strictEqual(recorders.length, recorderCount, message + ' (no recorder)');
      h.stt.stop();
    },
    voiceState() {
      return plain(h.store.fsbVoiceState || null);
    }
  });
}

test('FSB transcription: the first recording shows the notice once, stores a voice ID before the upload, and inserts the text', async () => {
  const h = makeFsbHarness();

  const recorder = await h.recordClip();
  assert.deepStrictEqual(h.notices, [{ code: 'first_use', recordingLost: false }]);
  assert.strictEqual(recorder.options.mimeType, 'audio/webm');
  assert.strictEqual(recorder.options.audioBitsPerSecond, 32000,
    'FSB clips record at the bit rate the server meters by');

  assert.strictEqual(h.requests.length, 1);
  const { url, init } = h.requests[0];
  assert.strictEqual(url, FSB_TRANSCRIBE_URL);
  assert.strictEqual(init.method, 'POST');
  assert.strictEqual(init.headers['X-FSB-Voice-Id'], FSB_VOICE_ID, 'the voice ID is sent lower-cased');
  assert.strictEqual(init.headers['Content-Type'], 'audio/webm');
  assert.strictEqual(init.credentials, 'omit');
  assert.strictEqual(init.redirect, 'error');
  assert.strictEqual(init.body.size, 4000);
  assert.ok(h.events.indexOf('storage-set:fsbVoiceId') !== -1 &&
    h.events.indexOf('storage-set:fsbVoiceId') < h.events.indexOf('fetch'),
    'the voice ID is stored before the clip leaves');

  assert.strictEqual(h.store.fsbVoiceId, FSB_VOICE_ID);
  assert.strictEqual(h.elements.targetInput.textContent, 'hello from fsb');
  const state = h.voiceState();
  assert.strictEqual(state.noticeShown, true);
  assert.strictEqual(state.secondsLeft, 3595);
  assert.strictEqual(state.month, '2026-12');
  assert.strictEqual(h.stt.isRecording || h.stt.isTranscribing, false);
  assert.strictEqual(h.elements.micBtn.classList.contains('error'), false);

  h.elements.targetInput.textContent = '';
  await h.recordClip();
  assert.strictEqual(h.notices.length, 1, 'the first-use notice appears once');
  assert.strictEqual(h.requests.length, 2);
  assert.strictEqual(h.requests[1].init.headers['X-FSB-Voice-Id'], FSB_VOICE_ID);
  assert.strictEqual(h.storageWrites.filter(write => 'fsbVoiceId' in write).length, 1,
    'one voice ID per install');
});

test('FSB transcription: with no saved mode, the mic uses FSB transcription', async () => {
  const h = makeFsbHarness({ settings: { sttProvider: undefined, fsbVoiceState: { noticeShown: true } } });
  await h.recordClip();
  assert.strictEqual(h.requests.length, 1, 'a missing sttProvider reads as fsb');
  assert.strictEqual(h.recognitionInstances.length, 0);
});

test('FSB transcription: no clip reaches the server while nobody can show the first-use notice', async () => {
  const h = makeFsbHarness({ noNoticeHandler: true });
  await h.pressMicExpectingBrowser('an undelivered notice routes to the browser');
  assert.strictEqual(h.requests.length, 0);
  assert.strictEqual(h.store.fsbVoiceId, undefined);
  assert.strictEqual(h.voiceState(), null, 'the notice stays due');
});

test('FSB transcription: a stored voice ID is reused and a new one is made once, even when asked twice', async () => {
  const stored = makeFsbHarness({
    settings: { fsbVoiceId: FSB_VOICE_ID.toUpperCase(), fsbVoiceState: { noticeShown: true } }
  });
  await stored.recordClip();
  assert.strictEqual(stored.requests[0].init.headers['X-FSB-Voice-Id'], FSB_VOICE_ID);
  assert.strictEqual(stored.storageWrites.filter(write => 'fsbVoiceId' in write).length, 0);

  const fresh = makeFsbHarness();
  await fresh.stt._settingsReady;
  const [first, second] = await Promise.all([
    fresh.stt._getOrCreateVoiceId(),
    fresh.stt._getOrCreateVoiceId()
  ]);
  assert.strictEqual(first, FSB_VOICE_ID);
  assert.strictEqual(second, FSB_VOICE_ID);
  assert.strictEqual(fresh.storageWrites.filter(write => 'fsbVoiceId' in write).length, 1);
});

test('FSB transcription: a voice ID that cannot be stored is never sent', async () => {
  const h = makeFsbHarness({
    settings: { fsbVoiceState: { noticeShown: true } },
    storageSetError: new Error('quota')
  });
  await h.recordClip();
  assert.strictEqual(h.requests.length, 0);
  assert.deepStrictEqual(h.notices, [{ code: 'unavailable', recordingLost: true }]);
});

test('FSB transcription: a recording stops on its own at the clip cap or the seconds left', async () => {
  const capped = makeFsbHarness({
    settings: {
      fsbVoiceState: {
        month: '2026-12', secondsLeft: 30, secondsPerMonth: 3600,
        maxClipSeconds: 120, resetsAt: FSB_RESETS_AT, noticeShown: true
      }
    }
  });
  await capped.stt.start();
  assert.strictEqual(capped.stt.isRecording, true);
  capped.clock.now += 30000;
  capped.runTimer(30000);
  await capped.recorders[0].stopPromise;
  assert.strictEqual(capped.recorders[0].stopCalls, 1, 'the auto-stop ended the clip');
  assert.strictEqual(capped.requests.length, 1, 'and sent it');

  const manual = makeFsbHarness({
    settings: { fsbVoiceState: { maxClipSeconds: 45, noticeShown: true } }
  });
  await manual.stt.start();
  assert.ok([...manual.pendingTimers.values()].some(timer => timer.delay === 45000));
  manual.clock.now += 2000;
  manual.stt.stop();
  await manual.recorders[0].stopPromise;
  assert.strictEqual([...manual.pendingTimers.values()].some(timer => timer.delay === 45000), false,
    'stopping by hand clears the auto-stop');

  const cancelled = makeFsbHarness({
    settings: { fsbVoiceState: { maxClipSeconds: 45, noticeShown: true } }
  });
  await cancelled.stt.start();
  cancelled.emitStorageChange({ voiceInputEnabled: { oldValue: true, newValue: false } });
  await cancelled.recorders[0].stopPromise;
  assert.strictEqual([...cancelled.pendingTimers.values()].some(timer => timer.delay === 45000), false,
    'turning voice input off clears the auto-stop');
  assert.strictEqual(cancelled.requests.length, 0);
});

test('FSB transcription: a tap shorter than the minimum clip is dropped', async () => {
  const h = makeFsbHarness({ settings: { fsbVoiceState: { noticeShown: true } } });
  await h.recordClip(0.3);
  assert.strictEqual(h.requests.length, 0);
  assert.strictEqual(h.stt.isRecording || h.stt.isTranscribing, false);
  assert.strictEqual(h.elements.micBtn.classList.contains('error'), false);
});

test('FSB transcription: a month block or too few seconds left uses the browser recognition', async () => {
  const blocked = makeFsbHarness({
    settings: {
      fsbVoiceState: {
        blockedUntil: FSB_NOW + 60000, blockedReason: 'quota_exhausted', noticeShown: true
      }
    }
  });
  await blocked.pressMicExpectingBrowser('an active block routes to the browser');
  assert.strictEqual(blocked.requests.length, 0);

  const nearlyGone = makeFsbHarness({
    settings: {
      fsbVoiceState: {
        month: '2026-12', secondsLeft: 4, secondsPerMonth: 3600, resetsAt: FSB_RESETS_AT, noticeShown: true
      }
    }
  });
  await nearlyGone.pressMicExpectingBrowser('fewer than five seconds left routes to the browser');

  const nextMonth = makeFsbHarness({
    now: Date.UTC(2027, 0, 1, 0, 0, 1),
    settings: {
      fsbVoiceState: {
        month: '2026-12', secondsLeft: 0, secondsPerMonth: 3600, resetsAt: FSB_RESETS_AT,
        blockedUntil: Date.parse(FSB_RESETS_AT), blockedReason: 'quota_exhausted', noticeShown: true
      }
    }
  });
  await nextMonth.recordClip();
  assert.strictEqual(nextMonth.requests.length, 1, 'a new month records with FSB again');
});

test('FSB transcription: refusals show their notice and send the next press to the browser', async () => {
  const cases = [
    { reply: fsbRefusal('quota_exhausted', 429, { resetsAt: FSB_RESETS_AT }), notice: 'used_up', until: Date.parse(FSB_RESETS_AT) },
    { reply: fsbRefusal('spend_cap_reached', 503, { resetsAt: FSB_RESETS_AT }), notice: 'paused', until: Date.parse(FSB_RESETS_AT) },
    { reply: fsbRefusal('new_id_limit', 429), notice: 'network_limit', until: Date.UTC(2026, 11, 17) },
    { reply: fsbRefusal('not_configured', 503), notice: 'unavailable', until: 'cool-down' },
    { reply: fsbRefusal('upstream_auth', 502), notice: 'unavailable', until: 'cool-down' },
    { reply: fsbReply('<!doctype html><title>Not found</title>', 404), notice: 'unavailable', until: 'cool-down' }
  ];
  for (const { reply, notice, until } of cases) {
    const h = makeFsbHarness({ settings: { fsbVoiceState: { noticeShown: true } }, replies: [reply] });
    await h.recordClip();
    assert.deepStrictEqual(h.notices, [{ code: notice, recordingLost: true }], notice);
    assert.strictEqual(h.elements.targetInput.textContent, '', notice + ' inserts no text');
    assert.strictEqual(h.elements.micBtn.classList.contains('error'), false, notice + ' is a notice, not a mic error');
    // A cool-down runs from the reply, which comes after the clip.
    const expectedUntil = until === 'cool-down' ? h.clock.now + 6 * 3600 * 1000 : until;
    assert.strictEqual(h.voiceState().blockedUntil, expectedUntil, notice + ' blocks until the right time');
    await h.pressMicExpectingBrowser(notice + ' routes the next press to the browser');
    assert.strictEqual(h.requests.length, 1);
  }
});

test('FSB transcription: retryable failures show a short mic error, and three in a row start a cool-down', async () => {
  const h = makeFsbHarness({
    settings: { fsbVoiceState: { noticeShown: true } },
    replies: [
      fsbRefusal('busy', 503, { retryAfterMs: 2000 }),
      fsbRefusal('payload_too_large', 413),
      () => { throw new TypeError('Failed to fetch'); }
    ]
  });

  await h.recordClip();
  assert.strictEqual(h.elements.micBtn.title, 'FSB transcription is busy. Try again in a moment.');
  assert.strictEqual(h.notices.length, 0);

  await h.recordClip();
  assert.strictEqual(h.elements.micBtn.title, 'FSB could not read that recording. Try again.');

  await h.recordClip();
  assert.deepStrictEqual(h.notices, [{ code: 'unavailable', recordingLost: true }],
    'the third failure in a row becomes a cool-down notice');
  assert.strictEqual(h.elements.micBtn.classList.contains('error'), false);
  await h.pressMicExpectingBrowser('the cool-down routes to the browser');

  h.clock.now += 15 * 60 * 1000 + 1;
  await h.recordClip();
  assert.strictEqual(h.requests.length, 4, 'FSB is tried again after the cool-down');
  assert.strictEqual(h.elements.targetInput.textContent, 'hello from fsb');
});

test('FSB transcription: a success between failures resets the count, and each retry reason has its words', async () => {
  const h = makeFsbHarness({
    settings: { fsbVoiceState: { noticeShown: true } },
    replies: [
      fsbRefusal('rate_limited', 429, { retryAfterMs: 60000 }),
      fsbRefusal('timeout', 504),
      fsbOk({ text: '' }),
      fsbRefusal('upstream_unavailable', 502),
      fsbRefusal('busy', 503)
    ]
  });
  await h.recordClip();
  assert.strictEqual(h.elements.micBtn.title, 'Too many recordings. Wait a minute, then try again.');
  await h.recordClip();
  assert.strictEqual(h.elements.micBtn.title, 'Transcription failed. Try again.');
  await h.recordClip();
  assert.strictEqual(h.voiceState().failures, 0);
  await h.recordClip();
  await h.recordClip();
  assert.strictEqual(h.notices.length, 0, 'two failures after a success are not a cool-down');
  assert.strictEqual(h.voiceState().failures, 2);
});

test('FSB transcription: disabling voice input aborts the upload and ignores its late reply', async () => {
  const gate = deferred();
  let signal = null;
  const h = makeFsbHarness({
    settings: { fsbVoiceState: { noticeShown: true } },
    replies: [(_url, init) => {
      signal = init.signal;
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(namedError('AbortError')));
        gate.promise.then(resolve);
      });
    }]
  });

  await h.stt.start();
  h.clock.now += 5000;
  h.stt.stop();
  await flushMicrotasks();
  assert.strictEqual(h.stt.isTranscribing, true);
  assert.ok(signal && signal.aborted === false);
  const writesBefore = h.storageWrites.length;

  h.emitStorageChange({ voiceInputEnabled: { oldValue: true, newValue: false } });
  assert.strictEqual(signal.aborted, true);
  gate.resolve(fsbOk({ text: 'late transcript' }));
  await h.recorders[0].stopPromise;

  assert.strictEqual(h.elements.targetInput.textContent, '');
  assert.strictEqual(h.notices.length, 0);
  assert.strictEqual(h.elements.micBtn.classList.contains('error'), false);
  assert.strictEqual(h.storageWrites.length, writesBefore, 'an aborted upload changes no state');
});

test('FSB transcription: a missing client module or recorder falls back to the browser', async () => {
  const noModule = makeFsbHarness({ loadTranscription: false });
  await noModule.pressMicExpectingBrowser('no FsbTranscription routes to the browser');
  assert.strictEqual(noModule.requests.length, 0);

  const noRecorder = makeFsbHarness({ noMediaRecorder: true });
  await noRecorder.pressMicExpectingBrowser('no MediaRecorder routes to the browser');
  assert.strictEqual(noRecorder.notices.length, 0, 'no first-use notice for a browser recording');
});

test('FSB transcription: a block written by another window applies to the next press', async () => {
  const h = makeFsbHarness({ settings: { fsbVoiceState: { noticeShown: true } } });
  await h.stt._settingsReady;
  h.emitStorageChange({
    fsbVoiceState: {
      newValue: { blockedUntil: FSB_NOW + 60000, blockedReason: 'spend_cap_reached', noticeShown: true }
    }
  });
  await h.pressMicExpectingBrowser('the shared block routes to the browser');
});

test('FSB transcription: the recorder picks a type the server accepts', async () => {
  const h = makeFsbHarness({
    settings: { fsbVoiceState: { noticeShown: true } },
    supportedTypes: ['audio/mp4']
  });
  const recorder = await h.recordClip();
  assert.strictEqual(recorder.options.mimeType, 'audio/mp4');
  assert.strictEqual(h.requests[0].init.headers['Content-Type'], 'audio/mp4');
});

test('FSB transcription: every mic error code has its own words', () => {
  const h = makeFsbHarness({ loadTranscription: true });
  const codes = Object.values(h.sandbox.FsbTranscription.ERRORS);
  const messages = codes.map(code => h.stt._fsbErrorMessage(code));
  assert.strictEqual(new Set(messages).size, codes.length);
  for (const message of messages) {
    assert.ok(speechSource.includes(`'${message}'`), message);
    assert.ok(!message.includes(' — '));
  }
});

test('permission assets are packaged locally and browser STT has no website relay path', () => {
  assert.ok(permissionHtml.includes('<script src="microphone-permission.js"></script>'));
  assert.ok(permissionHtml.includes('Allow while visiting'));
  assert.ok(speechSource.includes("chrome.runtime.getURL('ui/microphone-permission.html')"));
  assert.ok(permissionSource.includes('navigator.mediaDevices.getUserMedia({ audio: true })'));

  for (const forbidden of [
    'stt-' + 'start',
    'stt-' + 'stop',
    'content-' + 'stt',
    'chrome.runtime.sendMessage',
    'chrome.tabs.query',
    'chrome.scripting.executeScript'
  ]) {
    assert.strictEqual(speechSource.includes(forbidden), false, `unexpected relay token: ${forbidden}`);
  }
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
    console.error(`\n${failures} speech-to-text test(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll ${tests.length} speech-to-text tests passed.`);
  }
})();
