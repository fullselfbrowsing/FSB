'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { IDBFactory } = require('fake-indexeddb');

const ROOT = path.resolve(__dirname, '..');
const ONBOARDING_JS_PATH = path.join(ROOT, 'extension', 'ui', 'onboarding.js');
const ONBOARDING_HTML_PATH = path.join(ROOT, 'extension', 'ui', 'onboarding.html');
const ONBOARDING_CSS_PATH = path.join(ROOT, 'extension', 'ui', 'onboarding.css');
const ONBOARDING_SOURCE = fs.readFileSync(ONBOARDING_JS_PATH, 'utf8');
const ALL_CLIENT_IDS = [
  'claude-code',
  'claude-desktop',
  'cursor',
  'vscode',
  'antigravity',
  'codex',
  'opencode',
  'cline',
  'gemini'
];

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function extractFunction(source, functionName) {
  const anchor = 'function ' + functionName + '(';
  const start = source.indexOf(anchor);
  assert.notStrictEqual(start, -1, functionName + ' exists');
  const braceStart = source.indexOf('{', start);
  let depth = 1;
  let index = braceStart + 1;
  while (index < source.length && depth > 0) {
    if (source[index] === '{') depth++;
    else if (source[index] === '}') depth--;
    index++;
  }
  assert.strictEqual(depth, 0, functionName + ' has balanced braces');
  return source.slice(start, index);
}

function createHarness(initialStore, options) {
  const opts = options || {};
  const store = Object.assign({}, plain(initialStore || {}));
  const calls = { get: 0, set: 0 };
  const timers = [];
  let now = 1000;
  let nextTimerId = 1;

  const local = {
    get(keys) {
      calls.get++;
      if (opts.rejectGet) return Promise.reject(new Error('storage get failed'));
      const names = Array.isArray(keys) ? keys : [keys];
      const result = {};
      names.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(store, key)) result[key] = store[key];
      });
      return Promise.resolve(result);
    },
    set(patch) {
      calls.set++;
      if (opts.rejectSet) return Promise.reject(new Error('storage set failed'));
      Object.assign(store, patch);
      return Promise.resolve();
    }
  };

  const context = {
    chrome: {
      runtime: {
        getManifest: () => ({ version: '0.9.90' }),
        lastError: null
      },
      storage: { local }
    },
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    navigator: {},
    console,
    Date: opts.realDate ? Date : { now: () => now },
    setTimeout(fn, delay) {
      const timer = { id: nextTimerId++, fn, delay, cleared: false };
      timers.push(timer);
      return timer.id;
    },
    clearTimeout(id) {
      const timer = timers.find((entry) => entry.id === id);
      if (timer) timer.cleared = true;
    },
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {}
  };
  if (opts.sendMessage) context.chrome.runtime.sendMessage = opts.sendMessage;
  if (opts.platform) context.FsbPlatform = opts.platform;
  // The free trial's client, which onboarding.html loads ahead of the page script.
  if (opts.trial) {
    context.FsbTrial = require(path.join(ROOT, 'extension', 'utils', 'fsb-trial.js'));
    context.FSBModelDiscovery = require(path.join(ROOT, 'extension', 'ai', 'model-discovery.js'));
  }
  context.globalThis = context;
  // What encrypts the pasted key, which onboarding.html loads ahead of the page script too.
  Object.assign(context, { indexedDB: new IDBFactory(), crypto: crypto.webcrypto, btoa, atob, TextEncoder, TextDecoder });

  const testFooter = `
    globalThis.__ONBOARDING_AGENT_PROVIDER_TEST__ = {
      state,
      els,
      handlers,
      bindInteractions,
      renderStepper,
      copyCommand,
      copyPrompt,
      mcpHtml,
      persistCopyClick,
      flushCopyWrites: function () { return copyClickMutationTail; },
      STEPS,
      route,
      goNext,
      goTo,
      getSummary,
      finishOnboarding,
      loadInitialState,
      selectProvider,
      providerList,
      providerHtml,
      pathHtml,
      setRender: function (fn) { render = fn; },
      setWriteClipboard: function (fn) { writeClipboard = fn; }
    };
  `;
  const instrumented = ONBOARDING_SOURCE.replace(/\}\)\(\);\s*$/, testFooter + '\n})();\n');
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'extension', 'utils', 'provider-keys.js'), 'utf8'), context, { filename: 'provider-keys.js' });
  vm.runInContext(instrumented, context, { filename: ONBOARDING_JS_PATH });

  return {
    api: context.__ONBOARDING_AGENT_PROVIDER_TEST__,
    keys: context.FsbProviderKeys,
    calls,
    timers,
    store,
    setNow(value) { now = value; }
  };
}

(async function run() {
  console.log('--- onboarding agent-provider click source contracts ---');

  const baseCalls = ONBOARDING_SOURCE.match(
    /copyCommand\(BASE_INSTALL_COMMAND \+ ' ' \+ current\.flag, 'current'\)/g
  ) || [];
  assert.strictEqual(baseCalls.length, 2, 'both base copy buttons pass literal current');
  assert(
    ONBOARDING_SOURCE.includes('if (client) copyCommand(client.cmd, client.id);'),
    'fan copy buttons pass each canonical client id'
  );

  const allIdsMatch = ONBOARDING_SOURCE.match(/const ALL_INSTALL_CLIENT_IDS = \[([\s\S]*?)\];/);
  assert(allIdsMatch, 'all-client expansion constant exists');
  const sourceAllIds = Array.from(allIdsMatch[1].matchAll(/'([^']+)'/g), (match) => match[1]);
  assert.deepStrictEqual(sourceAllIds, ALL_CLIENT_IDS, 'all expands to the exact nine flag-backed ids');
  assert(!sourceAllIds.includes('openclaw'), 'all expansion excludes openclaw');

  const copyCommandSource = extractFunction(ONBOARDING_SOURCE, 'copyCommand');
  const persistSource = extractFunction(ONBOARDING_SOURCE, 'persistCopyClick');
  const showToastSource = extractFunction(ONBOARDING_SOURCE, 'showToast');
  assert(!/\bawait\b/.test(copyCommandSource), 'copyCommand does not await storage');
  assert.strictEqual(
    (copyCommandSource.match(/\bpersistCopyClick\(/g) || []).length,
    1,
    'copyCommand starts persistence exactly once'
  );
  assert(copyCommandSource.indexOf('writeClipboard(text);') < copyCommandSource.indexOf('persistCopyClick(clientId, source)'),
    'clipboard write remains ahead of persistence');
  assert(copyCommandSource.includes('markCopied(key);') && extractFunction(ONBOARDING_SOURCE, 'markCopied').includes('}, 1600);'), 'copied state still uses the 1600 ms timer');
  assert(copyCommandSource.includes("showToast(ob('entry_toast_copied', 'Install command copied'))"), 'copy toast text remains exact');
  assert(showToastSource.includes('}, 2600);'), 'toast still uses the 2600 ms timer');
  assert(!/\brender(?:Toast)?\s*\(/.test(persistSource), 'persistence does not render or toast');

  // Rolled when onboarding.html began loading utils/platform-adapter.js ahead
  // of its other scripts, so onboarding.js can take the MCP-only route while
  // the built-in AI is off. No markup, copy or style changed.
  // Rolled again when the page began loading fsb-knowledge-data.js, the list of
  // tested sites, so the welcome step can show how many sites FSB is verified on.
  // Rolled again when it began loading utils/enterprise-mode.js, so a browser
  // whose policy holds the autopilot gets the MCP-only route (decision 0069).
  // Rolled again when the page began loading utils/fsb-trial.js, so the provider
  // step can offer the free trial with the model and the terms of its contract.
  // One script tag and its comment; no markup, copy or style changed.
  // Rolled again when the page began loading utils/provider-keys.js, so the key
  // pasted in the provider step is encrypted before it is saved (decision 0075).
  // One script tag; no markup, copy or style changed.
  assert.strictEqual(
    sha256(ONBOARDING_HTML_PATH),
    'bde990abb72dbc36866099510c01238c853c978399d2f85282131eb2b5fb56d9',
    'onboarding.html hash rolled: the page loads the module that encrypts a provider key'
  );
  // Rolled when onboarding's brand-orange transparencies moved to the four
  // steps (design-system/decisions/0018); every changed computed value was
  // traced to that decision. Rolled again when Space Mono was retired for
  // --font-mono and its @font-face rules were removed (decision 0012).
  // Rolled again for the right-to-left (Hebrew) pass (decision 0037): physical
  // left/right properties became their logical twins, which compute the same
  // in left-to-right pages, and [dir="rtl"] rules were appended.
  // Rolled again for Arabic (decision 0035): a local-only 'FSB Arabic' face for
  // Arabic code points leads --font-mono under :root:lang(ar); other languages
  // compute the same values.
  // The MCP setup video link adds a keyboard focus ring and a 48px target before stage scaling.
  // Rolled again for the prompt an agent installs FSB from (.ob3-ask), the setup video
  // beside the steps (.ob3-how) to make room for it, and the credits' card across both
  // columns of the provider step (.ob-prov-wide). .install-label went with the line it styled.
  // Rolled again for the "or" between the install command and that prompt (.ob3-or).
  assert.strictEqual(
    sha256(ONBOARDING_CSS_PATH),
    'bc2ec8479d97bca7e3008ea8b3e6ce566e39a83d214c08fdddc219db1deafc8d',
    'onboarding.css includes the prompt for an agent that installs FSB by itself'
  );

  console.log('--- durable count, timestamps, and sibling preservation ---');
  {
    const initialEnvelope = {
      clicked: {
        cursor: { count: 2, firstClickedAt: 111, lastClickedAt: 222, source: 'fan' },
        legacy: { count: 8, firstClickedAt: 10, lastClickedAt: 20, source: 'base' }
      },
      connected: { cursor: { name: 'Cursor', version: '1', lastSeenAt: 50 } },
      installed: { vscode: { detected: true, configPath: '/tmp/code', checkedAt: 60 } },
      futureSibling: { preserved: true }
    };
    const harness = createHarness({ fsbAgentProviders: initialEnvelope });
    harness.setNow(333);
    await harness.api.persistCopyClick('cursor', 'base');

    let envelope = plain(harness.store.fsbAgentProviders);
    assert.deepStrictEqual(envelope.clicked.cursor, {
      count: 3,
      firstClickedAt: 111,
      lastClickedAt: 333,
      source: 'base'
    }, 'repeat click increments count, preserves first timestamp, and replaces last timestamp/source');
    assert.deepStrictEqual(envelope.clicked.legacy, initialEnvelope.clicked.legacy, 'other clicked entries survive');
    assert.deepStrictEqual(envelope.connected, initialEnvelope.connected, 'connected sibling survives');
    assert.deepStrictEqual(envelope.installed, initialEnvelope.installed, 'installed sibling survives');
    assert.deepStrictEqual(envelope.futureSibling, initialEnvelope.futureSibling, 'unknown sibling survives');
    assert.deepStrictEqual(harness.calls, { get: 1, set: 1 }, 'one click performs one read/write mutation');

    harness.setNow(444);
    await harness.api.persistCopyClick('cursor', 'fan');
    envelope = plain(harness.store.fsbAgentProviders);
    assert.deepStrictEqual(envelope.clicked.cursor, {
      count: 4,
      firstClickedAt: 111,
      lastClickedAt: 444,
      source: 'fan'
    }, 'a later fan click keeps the original first timestamp');
  }

  console.log('--- exact all-client expansion ---');
  {
    const harness = createHarness({
      fsbAgentProviders: {
        clicked: {},
        connected: { agent: { name: 'agent', version: '', lastSeenAt: 1 } },
        installed: { cursor: { detected: true, configPath: null, checkedAt: 2 } },
        schemaVersion: 7
      }
    });
    harness.setNow(9000);
    let clipboardCount = 0;
    let renderCount = 0;
    harness.api.setWriteClipboard(() => { clipboardCount++; });
    harness.api.setRender(() => { renderCount++; });
    harness.api.copyCommand('install all', 'all');
    assert.strictEqual(clipboardCount, 1, 'all remains one clipboard action');
    assert.strictEqual(renderCount, 1, 'all remains one immediate render');
    assert.strictEqual(harness.api.state.toast, 'Install command copied', 'all remains one toast');
    await harness.api.flushCopyWrites();
    const envelope = plain(harness.store.fsbAgentProviders);
    assert.deepStrictEqual(Object.keys(envelope.clicked).sort(), ALL_CLIENT_IDS.slice().sort(),
      'all writes exactly nine clicked entries');
    ALL_CLIENT_IDS.forEach((id) => {
      assert.deepStrictEqual(envelope.clicked[id], {
        count: 1,
        firstClickedAt: 9000,
        lastClickedAt: 9000,
        source: 'all'
      }, id + ' receives one all-source click record');
    });
    assert.strictEqual(harness.calls.set, 1, 'all uses one storage mutation');
    assert.strictEqual(renderCount, 1, 'all persistence adds no render');
    assert.strictEqual(envelope.schemaVersion, 7, 'all preserves unknown siblings');
  }

  console.log('--- the prompt for an agent that installs FSB by itself ---');
  {
    const PROMPT = 'Browse full-selfbrowsing.com/llms.txt and install the latest fsb-mcp-server onto yourself!';
    const harness = createHarness({});
    const written = [];
    harness.api.setWriteClipboard((text) => { written.push(text); });
    harness.api.setRender(() => {});
    assert(harness.api.mcpHtml().includes('<span class="ob-claw-desc">' + PROMPT + '</span>'), 'the step shows the prompt it copies');
    assert(/id="obInstallWidget"[\s\S]*?<div class="ob3-or"[^>]*><span>or<\/span><\/div>\s*<button class="ob-claw ob3-ask"/.test(harness.api.mcpHtml()), 'an "or" stands between the command and the prompt');
    assert(harness.api.mcpHtml().includes('Run the command in your terminal, or paste the prompt to your agent.'), 'and the first step names both');
    harness.api.copyPrompt();
    await harness.api.flushCopyWrites();
    assert.deepStrictEqual([written, harness.api.state.copied, harness.api.state.toast], [[PROMPT], 'prompt', 'Prompt copied. Paste it to your agent.']);
    assert(/id="obCopyPrompt"[\s\S]*?<span class="install-copy copied"[\s\S]*?<div class="ob3-how">/.test(harness.api.mcpHtml()), 'and its button says it was copied');
    assert.deepStrictEqual([harness.store, harness.timers.map((timer) => timer.delay)], [{}, [1600, 2600]], 'no client is counted for it');
    // The page it sends an agent to is ours and says how to install that package, and
    // no translation can name another page or another package.
    assert(fs.readFileSync(path.join(ROOT, 'showcase', 'angular', 'public', 'llms.txt'), 'utf8').includes('npx -y fsb-mcp-server@latest install --claude-code'));
    const locales = path.join(ROOT, 'extension', '_locales');
    fs.readdirSync(locales, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).forEach((locale) => {
      const entry = JSON.parse(fs.readFileSync(path.join(locales, locale, 'messages.json'), 'utf8')).entry_prompt_text;
      assert(entry.message.split('$URL$').length === 2 && entry.message.split('$PACKAGE$').length === 2 && !/https?:|npm|npx/.test(entry.message), locale + ': the page and the package are filled in');
    });
  }

  console.log('--- copy path attribution and unchanged feedback ---');
  {
    const harness = createHarness({});
    const clipboardWrites = [];
    let renderCount = 0;
    harness.api.setWriteClipboard((text) => { clipboardWrites.push(text); });
    harness.api.setRender(() => { renderCount++; });
    harness.api.state.iconIndex = 4;

    const result = harness.api.copyCommand('install antigravity', 'current');
    assert.strictEqual(result, undefined, 'visual copy path remains synchronous');
    assert.deepStrictEqual(clipboardWrites, ['install antigravity'], 'clipboard action runs once immediately');
    assert.strictEqual(renderCount, 1, 'copy action renders once immediately');
    assert.strictEqual(harness.api.state.copied, 'current', 'base copied state remains current');
    assert.strictEqual(harness.api.state.toast, 'Install command copied', 'one existing toast is shown');
    assert.deepStrictEqual(harness.timers.map((timer) => timer.delay), [1600, 2600],
      'copy schedules only the unchanged copied/toast timers');

    await harness.api.flushCopyWrites();
    const clicked = plain(harness.store.fsbAgentProviders.clicked);
    assert.deepStrictEqual(clicked.antigravity, {
      count: 1,
      firstClickedAt: 1000,
      lastClickedAt: 1000,
      source: 'base'
    }, 'current resolves to the visible rolled client at invocation time');
    assert.strictEqual(harness.calls.set, 1, 'base copy performs one storage mutation');
    assert.strictEqual(renderCount, 1, 'storage completion causes no additional render');

    const copiedTimer = harness.timers.find((timer) => timer.delay === 1600);
    copiedTimer.fn();
    assert.strictEqual(harness.api.state.copied, null, '1600 ms callback still clears copied state');
    assert.strictEqual(renderCount, 2, 'only the existing copied-state callback adds a later render');
    const toastTimer = harness.timers.find((timer) => timer.delay === 2600);
    toastTimer.fn();
    assert.strictEqual(harness.api.state.toast, '', '2600 ms callback still clears the toast');
  }

  console.log('--- fan attribution, serialized repeats, and failure isolation ---');
  {
    const harness = createHarness({});
    harness.api.setWriteClipboard(() => {});
    harness.api.setRender(() => {});
    harness.api.copyCommand('install codex', 'codex');
    harness.api.copyCommand('install codex', 'codex');
    await harness.api.flushCopyWrites();
    assert.deepStrictEqual(plain(harness.store.fsbAgentProviders.clicked.codex), {
      count: 2,
      firstClickedAt: 1000,
      lastClickedAt: 1000,
      source: 'fan'
    }, 'rapid fan clicks serialize without losing a count');
    assert.strictEqual(harness.calls.set, 2, 'each repeated fan action performs one mutation');
  }
  {
    const harness = createHarness({}, { rejectGet: true });
    let clipboardCount = 0;
    let renderCount = 0;
    harness.api.setWriteClipboard(() => { clipboardCount++; });
    harness.api.setRender(() => { renderCount++; });
    assert.doesNotThrow(() => harness.api.copyCommand('install cursor', 'cursor'),
      'storage rejection cannot throw through copyCommand');
    assert.strictEqual(clipboardCount, 1, 'storage rejection leaves clipboard behavior intact');
    assert.strictEqual(renderCount, 1, 'storage rejection leaves immediate render intact');
    assert.strictEqual(harness.api.state.toast, 'Install command copied', 'storage rejection leaves toast intact');
    await harness.api.flushCopyWrites();
    assert.strictEqual(harness.calls.set, 0, 'failed read does not attempt a malformed write');
    assert.strictEqual(renderCount, 1, 'swallowed storage rejection adds no render');
  }

  // Safari puts an enabled extension in its toolbar, so it has no Pin step and
  // buildPlanes() makes no plane for one. The routes still named it, and
  // Continue from the step before went to a screen that does not exist.
  console.log('--- Safari walks each route without the Pin step ---');
  {
    const walk = (platform, path) => {
      const { api } = createHarness({}, { platform, realDate: true });
      api.setRender(() => {});
      Object.assign(api.state, { path, screen: 'welcome' });
      const seen = ['welcome'];
      while (api.state.screen !== 'done' && seen.length < 10) { api.goNext(); seen.push(api.state.screen); }
      const access = api.getSummary().some((row) => row.v === 'Granted on install');
      return { api, seen, access };
    };
    const chrome = { id: 'chrome', caps: { builtInAI: true } };
    const safari = { id: 'safari', caps: { builtInAI: true } };
    for (const [path, steps] of [['mcp', ['mcp']], ['byok', ['provider', 'apikey']]]) {
      const inSafari = walk(safari, path);
      assert.deepStrictEqual(inSafari.seen, ['welcome', 'path', ...steps, 'done'], path + ' reaches Done in Safari');
      assert(inSafari.seen.every((step) => inSafari.api.STEPS.includes(step)), path + ' only stops where there is a plane');
      assert.strictEqual(inSafari.access, false, path + ': Safari grants access per website, not on install');
      const inChrome = walk(chrome, path);
      assert.deepStrictEqual(inChrome.seen, ['welcome', 'path', ...steps, 'pin', 'done'], path + ' keeps Pin in Chrome');
      assert.strictEqual(inChrome.access, true, path + ': Chrome grants it on install');
    }
    assert.deepStrictEqual(plain(walk(safari, null).api.route()), ['welcome', 'path', 'setup', 'done'],
      'before a path is chosen the rail still counts the setup step');
  }

  // The free trial needs no key: it is the first provider and the choice of a
  // new install, the step says what it is, and its route has no key step.
  console.log('--- the free trial: first and chosen, described on the step, with no key step ---');
  {
    const Trial = require(path.join(ROOT, 'extension', 'utils', 'fsb-trial.js'));
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const chrome = { id: 'chrome', caps: { builtInAI: true } };
    const open = async (store) => {
      const harness = createHarness(store || {}, { platform: chrome, realDate: true, trial: true });
      harness.api.setRender(() => {});
      await harness.api.loadInitialState();
      return harness;
    };
    const ids = (api) => plain(api.providerList().map((provider) => provider.id));
    const KEYED = ['xai', 'anthropic', 'openai', 'gemini', 'openrouter', 'lmstudio'];

    const fresh = await open();
    const { api } = fresh;
    assert.deepStrictEqual([api.state.provider, ids(api)], ['fsb', ['fsb', ...KEYED]], 'a new install opens on the free trial, first in the list');
    Object.assign(api.state, { path: 'byok', screen: 'welcome' });
    assert.deepStrictEqual(plain(api.route()), ['welcome', 'path', 'provider', 'pin', 'done'], 'nothing asks for a key');

    // The step says what the trial is: its limits, with the contract's days and no amount, then where a task's content goes.
    const step = api.providerHtml();
    assert(step.includes('>In this browser</div>') && !step.includes('BYOK'), 'the line above the heading does not speak of a key');
    assert(/id="obProvider-fsb"[^>]*aria-pressed="true"/.test(step) && step.indexOf('obProvider-fsb') < step.indexOf('obProvider-xai'), 'the trial is the pressed card, ahead of the others');
    assert(step.includes('<div class="ob-prov-name">Complimentary Credits</div><div class="ob-prov-models" translate="no">DeepSeek V4.1 Flash</div>'), 'with the model it runs on, by its listed name');
    assert(step.includes('>No key needed</span>'), 'and a tag that says no key is needed');
    assert(step.includes('Complimentary Credits have limited usage and expire within ' + Trial.CONTRACT.DEFAULT_DAYS + ' days. '
      + 'With Complimentary Credits, your instructions, the page content a task needs and your voice recordings go through FSB&#39;s server to OpenRouter. '
      + 'FSB keeps none of it, only how much of your credits is used.'), 'the terms and the way of the data are on the step');
    assert(!step.includes('Once your key is set'), 'the note about a key is for a provider with one');
    const paths = api.pathHtml();
    assert(paths.includes('>Complimentary Credits</span>') && paths.includes('Start with Complimentary Credits and no key,'), 'the path card says the trial is the way in');

    // Moving on from the step is what chooses the trial: no key check comes after it.
    const seen = [];
    while (api.state.screen !== 'done' && seen.length < 10) { api.goNext(); seen.push(api.state.screen); }
    await flush();
    assert.deepStrictEqual(seen, ['path', 'provider', 'pin', 'done']);
    assert.deepStrictEqual([fresh.store.modelProvider, fresh.store.modelName], [Trial.PROVIDER, Trial.CONTRACT.CHAT_MODEL], 'the trial and its one model are stored together');
    assert.deepStrictEqual(plain(api.getSummary().map((row) => [row.k, row.v, row.ok === true])), [
      ['Setup', 'In this browser', false], ['Provider', 'Complimentary Credits', false], ['API Key', 'No key needed', true], ['Access', 'Granted on install', true]
    ]);

    // A rail press forward chooses it as Next does. Going back, or leaving for MCP, stores nothing.
    const rail = await open({ modelProvider: 'xai' });
    Object.assign(rail.api.state, { path: 'byok', provider: 'fsb', screen: 'provider' });
    rail.api.goTo('path');
    await flush();
    assert.strictEqual(rail.store.modelProvider, 'xai', 'going back keeps what was stored');
    rail.api.goTo('provider');
    rail.api.goTo('pin');
    await flush();
    assert.strictEqual(rail.store.modelProvider, 'fsb');

    // A provider with a key brings the key step back, and its own note.
    const keyed = await open();
    Object.assign(keyed.api.state, { path: 'byok', screen: 'provider' });
    keyed.api.selectProvider('xai');
    assert.deepStrictEqual(plain(keyed.api.route()), ['welcome', 'path', 'provider', 'apikey', 'pin', 'done']);
    assert(keyed.api.providerHtml().includes('Once your key is set') && !keyed.api.providerHtml().includes('have limited usage'));
    keyed.api.goNext();
    await flush();
    assert.deepStrictEqual([keyed.api.state.screen, keyed.store.modelProvider], ['apikey', undefined], 'a provider with a key is stored when its key is checked, as before');

    // The provider an install already uses stays the choice; the trial is offered beside it.
    const own = await open({ modelProvider: 'anthropic' });
    assert.deepStrictEqual([own.api.state.provider, ids(own.api)[0]], ['anthropic', 'fsb']);

    // The server's own terms are the ones shown, once it has given them.
    const told = await open({ fsbTrialState: { state: 'active', usedUsd: 0.2, limitUsd: 2, days: 14 } });
    assert(told.api.providerHtml().includes('Complimentary Credits have limited usage and expire within 14 days.'));

    // A trial that is used up or past its last day is not offered again.
    for (const state of ['spent', 'expired']) {
      const over = await open({ modelProvider: 'fsb', fsbTrialState: { state, usedUsd: 1, limitUsd: 1, days: 30 } });
      Object.assign(over.api.state, { path: 'byok' });
      assert.deepStrictEqual([over.api.state.provider, ids(over.api)], ['xai', KEYED], state);
      assert.deepStrictEqual(plain(over.api.route()), ['welcome', 'path', 'provider', 'apikey', 'pin', 'done'], state);
      assert(over.api.pathHtml().includes('>BYOK</span>') && !over.api.pathHtml().includes('Complimentary Credits'), state + ': the path card names keys only');
      assert(over.api.providerHtml().includes('>In-Browser / BYOK</div>'), state + ': and so does the line above the list');
    }

    // Whoever skips the setup is on the trial, and the last page says so. An
    // install on a provider of its own, or with a trial that is over, is told to
    // finish the setup, as before.
    const skipped = async (store) => {
      const { api } = await open(store);
      await api.finishOnboarding({ skipped: true, path: null });
      return plain(api.getSummary().map((row) => row.v));
    };
    const onTrial = ['In this browser', 'Complimentary Credits', 'No key needed', 'Granted on install'];
    const spentTrial = { state: 'spent', usedUsd: 1, limitUsd: 1, days: 30 };
    assert.deepStrictEqual(await skipped(), onTrial, 'before the worker has stored its default');
    assert.deepStrictEqual(await skipped({ modelProvider: 'fsb' }), onTrial);
    for (const [name, store] of Object.entries({
      'a provider with a key': { modelProvider: 'anthropic' },
      'a trial that is over': { modelProvider: 'fsb', fsbTrialState: spentTrial }
    })) {
      assert.deepStrictEqual((await skipped(store)).slice(0, 2), ['Not configured', 'Finish setup in Settings'], name);
    }

    // The page loads the trial's client ahead of its own script.
    const page = fs.readFileSync(ONBOARDING_HTML_PATH, 'utf8');
    const at = (name) => page.indexOf('<script src="' + name + '"></script>');
    assert(at('../utils/fsb-trial.js') > 0 && at('../utils/fsb-trial.js') < at('onboarding.js'));
  }

  console.log('--- rail ticks follow the live key state after an in-place reset ---');
  {
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    // Drives the real bound handlers; a render redraws only the rail, so its markup can be read back.
    function railHarness(options) {
      const harness = createHarness({}, Object.assign({ realDate: true }, options));
      const { api } = harness;
      const nodes = { innerHTML: '' };
      Object.assign(api.els, {
        nodes,
        stepLabel: { textContent: '' },
        trackFill: { style: {} },
        screen: { querySelector: () => null }
      });
      api.setRender(() => api.renderStepper());
      api.bindInteractions();
      const handler = (selector, eventName) => {
        const entry = api.handlers.find((item) => item.selector === selector && item.eventName === eventName);
        assert(entry, selector + ' ' + eventName + ' is bound');
        return entry.handler;
      };
      // The rail button for a step, as currently drawn.
      const tick = (step) => {
        const tag = (nodes.innerHTML.match(new RegExp('<button [^>]*data-step="' + step + '"[^>]*>')) || [])[0];
        assert(tag, step + ' has a rail tick');
        return {
          disabled: /\sdisabled(?=[\s>])/.test(tag),
          aria: (tag.match(/aria-label="([^"]*)"/) || [])[1],
          dataset: { step }
        };
      };
      return { harness, api, handler, tick, press: handler('.fsb-depth-go[data-step]', 'click') };
    }

    // BYOK: a validated key has moved on to Pin; the rail goes back to API Key and the key is edited.
    {
      const { harness, api, handler, tick, press } = railHarness();
      Object.assign(api.state, { path: 'byok', provider: 'xai', apiKey: 'xai-good', keyStatus: 'valid', screen: 'pin' });
      api.renderStepper();
      press({}, tick('apikey'));
      assert.strictEqual(api.state.screen, 'apikey', 'the back tick returns to API Key');
      const staleDone = tick('done');
      assert.strictEqual(staleDone.disabled, false, 'with a valid key the Done tick is open');

      handler('#obKeyInput', 'input')({ target: { value: 'xai-good1' } });
      assert.strictEqual(api.state.keyStatus, 'idle', 'one keystroke resets the key status in place');
      assert.strictEqual(tick('done').disabled, true, 'the in-place reset closes the Done tick');
      assert.strictEqual(tick('done').aria, 'Done, not reached yet', 'the Done tick says it is not reached');
      assert.strictEqual(tick('pin').disabled, true, 'the in-place reset closes the Pin tick');
      assert.strictEqual(tick('provider').disabled, false, 'the back tick to Provider stays open');
      assert.strictEqual(tick('provider').aria, 'Back to Provider', 'the back tick keeps its label');

      // A tick drawn before the edit still reads as enabled; the press must ask the live state.
      press({}, staleDone);
      await flush();
      assert.strictEqual(api.state.screen, 'apikey', 'a stale Done tick does not leave an unvalidated key');
      assert.strictEqual(harness.store.fsbOnboardingCompleted, undefined, 'a stale Done tick does not finish onboarding');
      assert.strictEqual(harness.calls.set, 0, 'a stale Done tick writes nothing');

      press({}, tick('provider'));
      assert.strictEqual(api.state.screen, 'provider', 'back ticks still go back');
      assert.strictEqual(tick('pin').disabled, true, 'a forward jump from Provider stops at the unanswered key');
      press({}, tick('apikey'));
      assert.strictEqual(api.state.screen, 'apikey', 'a forward tick reaches the step that needs an answer');

      api.state.keyStatus = 'valid';
      api.renderStepper();
      press({}, tick('done'));
      await flush();
      assert.strictEqual(api.state.screen, 'done', 'once the key validates again the Done tick finishes');
      assert.strictEqual(harness.store.fsbOnboardingCompleted, true, 'finishing records completion');
      assert.strictEqual(harness.store.fsbOnboardingSkipped, false, 'a rail finish is not a skip');
    }

    // LM Studio: choosing another model resets the status in place the same way.
    {
      const { harness, api, handler, tick, press } = railHarness();
      Object.assign(api.state, {
        path: 'byok',
        provider: 'lmstudio',
        lmstudioModel: 'model-a',
        lmstudioDiscoveryStatus: 'ready',
        lmstudioDiscoveryMessage: '2 chat models found — choose one',
        keyStatus: 'valid',
        keyMessage: 'LM Studio responded successfully',
        screen: 'apikey'
      });
      // The status area as drawn for model A after its check passed.
      const fieldClasses = new Set(['ob3-field', 'is-ok']);
      const field = { classList: { remove: (...names) => names.forEach((name) => fieldClasses.delete(name)) } };
      const icon = { innerHTML: '<i class="fa-solid fa-circle-check ok"></i>' };
      const msg = { className: 'ob-status-msg ok', textContent: 'LM Studio responded successfully' };
      const statusNodes = { '.ob3-field': field, '.ob-status': icon, '.ob-status-msg': msg };
      api.els.screen = { querySelector: (selector) => statusNodes[selector] || null };
      api.renderStepper();
      const staleDone = tick('done');
      assert.strictEqual(staleDone.disabled, false, 'a validated LM Studio model opens the Done tick');
      handler('#obLocalModelSelect', 'change')({ target: { value: 'model-b' } });
      assert.strictEqual(api.state.keyStatus, 'idle', 'a new model resets the check');
      assert.strictEqual(tick('done').disabled, true, 'a new model closes the Done tick');
      assert.strictEqual(fieldClasses.has('is-ok'), false, 'a new model drops the passed-check field state');
      assert.strictEqual(msg.textContent, '2 chat models found — choose one', 'a new model shows the discovery message, not the old success');
      assert.strictEqual(msg.className, 'ob-status-msg ok', 'the discovery message keeps the ready colour');
      assert.strictEqual(icon.innerHTML, '<i class="fa-solid fa-circle-check ok"></i>', 'the icon shows discovery is ready, as a full render does');
      press({}, staleDone);
      await flush();
      assert.strictEqual(api.state.screen, 'apikey', 'a stale Done tick does not skip the new model check');
      assert.strictEqual(harness.calls.set, 0, 'a stale Done tick writes nothing after a model change');
    }

    console.log('--- a connection test only counts for the key it checked ---');
    // Each connection test is held until the test answers it, the way a slow network would.
    function checkHarness() {
      const checks = [];
      const rail = railHarness({ sendMessage: (message, answer) => { checks.push({ message, answer }); } });
      Object.assign(rail.api.state, { path: 'byok', provider: 'xai', apiKey: 'xai-old-key-1234', screen: 'apikey' });
      rail.api.renderStepper();
      return Object.assign(rail, { checks, next: rail.handler('[data-nav="next"]', 'click') });
    }

    // Back to Provider while xAI is being checked, then Anthropic: the late answer is for xAI.
    {
      const { harness, api, handler, tick, checks, next } = checkHarness();
      next();
      assert.strictEqual(checks.length, 1, 'Continue sends one connection test');
      assert.strictEqual(api.state.validating, true, 'the test is in flight');
      handler('[data-nav="back"]', 'click')();
      assert.strictEqual(api.state.screen, 'provider', 'Back still works while the test runs');
      handler('[data-provider]', 'click')({}, { dataset: { provider: 'anthropic' } });
      checks[0].answer({ ok: true });
      await flush();
      await flush();
      assert.strictEqual(api.state.keyStatus, 'idle', 'an answer for another provider does not validate this one');
      assert.strictEqual(api.state.validating, false, 'the late answer still ends the busy state');
      assert.strictEqual(harness.calls.set, 0, 'the late answer stores nothing');
      assert.strictEqual(harness.store.modelProvider, undefined, 'storage keeps no xAI settings');
      assert.strictEqual(tick('pin').disabled, true, 'the Pin tick stays closed');
      assert.strictEqual(tick('done').disabled, true, 'the Done tick stays closed');

      next();
      assert.strictEqual(api.state.screen, 'apikey', 'Next reaches the Anthropic key step');
      next();
      await flush();
      assert.strictEqual(api.state.screen, 'apikey', 'an empty Anthropic key does not move on');
      assert.strictEqual(api.state.keyStatus, 'invalid', 'an empty Anthropic key is refused');
      assert.strictEqual(api.state.keyMessage, 'Anthropic API key is required', 'the refusal names the provider on screen');
      assert.strictEqual(checks.length, 1, 'no connection test is sent for an empty key');
    }

    // The key is edited while the old one is being checked.
    {
      const { harness, api, handler, checks, next } = checkHarness();
      next();
      handler('#obKeyInput', 'input')({ target: { value: 'xai-new-key-5678' } });
      checks[0].answer({ ok: true });
      await flush();
      await flush();
      assert.strictEqual(api.state.keyStatus, 'idle', 'an answer for the old key does not validate the edit');
      assert.strictEqual(api.state.validating, false, 'Continue is free again');
      assert.strictEqual(api.state.screen, 'apikey', 'the wizard stays on the key step');
      assert.strictEqual(harness.calls.set, 0, 'the old key is not stored');

      next();
      assert.strictEqual(checks.length, 2, 'Continue checks the edited key');
      assert.strictEqual(checks[1].message.config.apiKey, 'xai-new-key-5678', 'the new test carries the edited key');
      checks[1].answer({ ok: true });
      // The key is encrypted before it is stored, on another thread.
      for (let i = 0; i < 2000 && api.state.validating; i += 1) await new Promise((resolve) => setTimeout(resolve, 1));
      assert.strictEqual(api.state.keyStatus, 'valid', 'a key that did not change while it was checked validates');
      assert.strictEqual(harness.store.modelProvider, 'xai', 'the checked provider is stored');
      assert(harness.keys.isSealed(harness.store.apiKey) && !JSON.stringify(harness.store).includes('xai-new-key'), 'the checked key is stored encrypted');
      assert.strictEqual(await harness.keys.open('apiKey', harness.store.apiKey), 'xai-new-key-5678', 'and it is the checked one');
    }

    // A failure for the old provider must not mark the new one wrong.
    {
      const { api, handler, checks, next } = checkHarness();
      next();
      handler('[data-nav="back"]', 'click')();
      handler('[data-provider]', 'click')({}, { dataset: { provider: 'anthropic' } });
      checks[0].answer({ ok: false, error: 'Invalid xAI key' });
      await flush();
      await flush();
      assert.strictEqual(api.state.keyStatus, 'idle', 'a late failure leaves the new provider unchecked, not invalid');
      assert.strictEqual(api.state.keyMessage, '', 'a late failure shows no message');
      assert.strictEqual(api.state.validating, false, 'a late failure ends the busy state');
    }
  }

  console.log('PASS onboarding-agent-provider-clicks.test.js');
})().catch((error) => {
  console.error(error && error.stack || error);
  process.exit(1);
});
