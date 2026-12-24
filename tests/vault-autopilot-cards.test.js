'use strict';

/**
 * Autopilot's saved-card tools, list_payment_methods and fill_payment_method
 * (extension/ai/tool-definitions.js AUTOPILOT_VAULT_TOOLS), run end to end:
 * the real tool executor (extension/ai/tool-executor.js) against the real
 * vault service and fill layer (tests/helpers/vault-fill-harness.js), with
 * the real side-panel card sheet (extension/ui/sidepanel.js) answering.
 *
 * Proves:
 *   1. The tools reach the autopilot model (getPublicTools) but stay out of
 *      TOOL_REGISTRY, which the MCP server registers wholesale
 *      (mcp/src/tools/manual.ts): no MCP surface lists them, the registry
 *      hash holds, and the server's byte copy matches.
 *   2. Enable Saved Payment Methods gates both tools: off, nothing is read
 *      and nobody is asked, and the chat says why.
 *   3. Cards fill on https pages only.
 *   4. The user approves each fill in the side panel, which names the card
 *      (brand, last 4) and the site, before the card is read. Fill card
 *      arms after 0.7 s.
 *   5. Declined, timed out or unanswered fills read nothing, with one chat
 *      row at most.
 *   6. A locked vault asks for its PIN in the side panel; the PIN goes over
 *      the vault's port only, and the worker believes the vault's status,
 *      not the message that says it opened.
 *   7. A run that stopped fills nothing, takes its prompt with it, and
 *      opens no new prompt.
 *   8. No card number, security code or PIN is in a tool result, a runtime
 *      message, a chat row or a log line.
 *   9. With no vault at all, the list is an empty success even while saved
 *      cards are off; a PIN asked only to list cards says so; a tab that
 *      moves after the approval, even while the card is read, gets nothing;
 *      every refusal reads as whole sentences.
 *  10. The fill reaches FSB's content script on a page autopilot has not
 *      read yet: it is injected first, and only the main frame is asked.
 *  11. The content script's fill, with FSB's own field classifier, puts
 *      each billing value in its own field, the city and region included,
 *      whether autocomplete tokens or field names say which is which.
 *
 * Run: node tests/vault-autopilot-cards.test.js
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument, makeEvent } = require('./helpers/mini-dom');
const { idle, makeHarness, plain, read } = require('./helpers/vault-fill-harness');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

const ROOT = path.join(__dirname, '..');
const PANEL = read('extension/ui/sidepanel.js');
const LOOP_SOURCE = read('extension/ai/agent-loop.js');
const EXECUTOR_SOURCE = read('extension/ai/tool-executor.js');
const EN = JSON.parse(read('extension/_locales/en/messages.json'));
const DE = JSON.parse(read('extension/_locales/de/messages.json'));

const SESSION = 'session_autopilot_cards';
const SHOP = 'https://shop.test/checkout';
const WRONG_PIN = '975310';
const CARD = {
  nickname: 'Travel card',
  cardholderName: 'Ann Lee',
  cardNumber: '4111111111111111',
  expiryMonth: '08',
  expiryYear: '2031',
  cvv: '737',
  addressLine1: '1 Main St',
  city: 'Chicago',
  postalCode: '60601',
  country: 'US',
};
const VAULT_TOOL_NAMES = ['list_payment_methods', 'fill_payment_method'];
const NEVER_IN_CHAT = 'Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text.';
// The non-trigger TOOL_REGISTRY hash pinned by tool-definitions-parity,
// capability-autopilot-parity, capability-mcp-surface and recipe-schema-lock.
// Rolled in 0.9.99: the drag, drag_variable_speed, client and task-outcome descriptions dropped CAPTCHA and retired visual-session wording.
// The site guide and memory descriptions now reflect the empty lookup.
// Rolled again after the Safari 1.0.0 device run: execute_js now leads with reading and says what a
// strict CSP does in Chrome and Safari, click says which text match it takes, and list_tabs, switch_tab,
// close_tab and trigger describe orphanTabs and tab_id resolution.
// Rolled for #223: read_page takes scope and says what it reads, and the text many tools share (tab
// ownership, tab_id, the visual-session fields) is a few words, with the rules in mcp/src/server.ts.
// Rolled again for #223: navigate and open_tab take wait_until (when to answer), and execute_js takes
// report (ask for the change report).
// Rolled again for #223: get_page_snapshot takes format (the outline) and what the outline can be
// asked: find, within, diff, max_items, links and scope.
const EXPECTED_NON_TRIGGER_REGISTRY_HASH = '454017f293c4935af1c16911dca6ffd0043b024dea2343ecff2b1feb47919b00';
const TRIGGER_TOOL_NAMES = ['trigger', 'stop_trigger', 'get_trigger_status', 'list_triggers'];

// A secret counts only where it stands on its own: random hex ids (request
// ids, entry ids) may contain a short run of the same digits.
function holdsNone(value, secrets) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return secrets.every((secret) => {
    const escaped = String(secret).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp('(^|[^0-9a-f])' + escaped + '($|[^0-9a-f])', 'i').test(text);
  });
}

async function until(condition, label, limitMs) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > (limitMs || 15000)) throw new Error('timed out waiting for ' + label);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

// ---- source extraction ------------------------------------------------------

function balanced(source, start, from) {
  const open = source.indexOf('{', from === undefined ? start : from);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced block at ' + start);
}

// The source of `function name(...) { ... }` (async or not).
function namedFunction(source, name) {
  const match = new RegExp('(?:^|\\n)((?:async )?function ' + name + '\\()').exec(source);
  if (!match) throw new Error('missing function ' + name);
  const start = match.index + match[0].indexOf(match[1]);
  let depth = 0;
  let i = source.indexOf('(', start);
  for (; i < source.length; i += 1) {
    if (source[i] === '(') depth += 1;
    if (source[i] === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return balanced(source, start, i);
}

function constLine(source, name) {
  const match = new RegExp('^const ' + name + ' = .*;$', 'm').exec(source);
  if (!match) throw new Error('missing const ' + name);
  return match[0];
}

function between(source, from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error('missing ' + from);
  return source.slice(start, end);
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, key) => {
      out[key] = stable(value[key]);
      return out;
    }, {});
  }
  return value;
}

const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
const copyKey = (english) => 'copy_' + crypto.createHash('sha256').update(english).digest('hex').slice(0, 10);

// ---- ports, as Chrome copies their messages ---------------------------------

function portPair(name, sender, log) {
  const make = () => {
    const listeners = { message: [], disconnect: [] };
    return {
      listeners,
      open: true,
      side: {
        name,
        onMessage: { addListener: (fn) => listeners.message.push(fn), removeListener() {} },
        onDisconnect: { addListener: (fn) => listeners.disconnect.push(fn), removeListener() {} },
      },
    };
  };
  const a = make();
  const b = make();
  const wire = (from, to, direction) => {
    from.side.postMessage = (message) => {
      if (!from.open) throw new Error('Attempting to use a disconnected port object');
      const copy = JSON.parse(JSON.stringify(message));
      if (log) log.push({ name, direction, message: copy });
      setImmediate(() => {
        if (to.open) to.listeners.message.slice().forEach((fn) => fn(copy));
      });
    };
    from.side.disconnect = () => {
      if (!from.open) return;
      from.open = false;
      setImmediate(() => {
        if (!to.open) return;
        to.open = false;
        to.listeners.disconnect.slice().forEach((fn) => fn());
      });
    };
  };
  wire(a, b, 'to-worker');
  wire(b, a, 'to-page');
  b.side.sender = sender;
  return { page: a.side, worker: b.side };
}

// A console that keeps every line, so tests can scan them.
function recordingConsole(lines) {
  const keep = (level) => (...args) => lines.push(level + ' ' + args.map((arg) => {
    try {
      return typeof arg === 'string' ? arg : JSON.stringify(arg);
    } catch (_error) {
      return String(arg);
    }
  }).join(' '));
  return { log: keep('log'), info: keep('info'), warn: keep('warn'), error: keep('error'), debug: keep('debug') };
}

// ---- the side panel ---------------------------------------------------------

const PANEL_FUNCTIONS = [
  'escapeHtml', 'escapeAttr', 'spExactKey', 'spSubsJson', 'spHtml', 'spAttr', 'spLine',
  'vpPortCall', 'vpVaultCall', 'vpSend', 'vpChip', 'vpChips', 'removeLoginPrompt', 'vaultRowSpec', 'addVaultRow',
  'closePaymentSheet', 'vpPaymentRunEnded', 'paymentSheetMarkup', 'paymentPinLength', 'paymentListing', 'paymentUnlockMarkup',
  'showPaymentFillConfirmation',
];
// The runtime cases the card prompt and its rows go through.
const PANEL_CASES = between(PANEL, "    case 'paymentFillConfirmation':", "    case 'sessionStateEvent':");
const VP_SVG_SOURCE = balanced(PANEL, PANEL.indexOf('const VP_SVG = ')) + ';';

// The side panel's own clock: timers and Date.now() move only on advance().
function panelClock() {
  const clock = { now: Date.UTC(2026, 10, 30, 12, 0, 0), timers: new Map(), id: 0 };
  const add = (fn, ms, every) => {
    clock.id += 1;
    clock.timers.set(clock.id, { fn, due: clock.now + Math.max(0, Number(ms) || 0), every });
    return clock.id;
  };
  clock.setTimeout = (fn, ms) => add(fn, ms, 0);
  clock.setInterval = (fn, ms) => add(fn, ms, Math.max(1, Number(ms) || 1));
  clock.clear = (id) => { clock.timers.delete(id); };
  clock.advance = (ms) => {
    const target = clock.now + ms;
    for (;;) {
      let next = null;
      for (const entry of clock.timers) if (entry[1].due <= target && (!next || entry[1].due < next[1].due)) next = entry;
      if (!next) break;
      const [id, timer] = next;
      clock.now = Math.max(clock.now, timer.due);
      if (timer.every) timer.due += timer.every;
      else clock.timers.delete(id);
      timer.fn();
    }
    clock.now = target;
  };
  return clock;
}

/** The side panel of world, wired to its worker (h). */
function startPanel(world, catalog) {
  const h = world.h;
  const document = createDocument('<div id="chatMessages"></div>');
  const clock = panelClock();
  const panel = { document, clock, sent: [], ports: [], opened: [], logs: [], keys: [] };
  const context = {
    document,
    console: recordingConsole(panel.logs),
    Date: { now: () => clock.now },
    JSON,
    Math,
    Number,
    String,
    Object,
    Array,
    Promise,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clear,
    setInterval: clock.setInterval,
    clearInterval: clock.clear,
    module: undefined,
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(read('extension/utils/ui-locale.js'), context, { filename: 'extension/utils/ui-locale.js' });
  vm.runInContext(read('extension/utils/copy-exact.js'), context, { filename: 'extension/utils/copy-exact.js' });
  // sidepanel.html loads pin-input.js, which draws the PIN digit boxes.
  vm.runInContext(read('extension/ui/pin-input.js'), context, { filename: 'extension/ui/pin-input.js' });
  vm.runInContext(read('extension/utils/panel-exact.js'), context, { filename: 'extension/utils/panel-exact.js' });
  context.fsbUiLocale.setCatalog('en', context.fsbUiLocale.parseMessages(EN));
  if (catalog === DE) {
    context.fsbUiLocale.setCatalog('de', context.fsbUiLocale.parseMessages(DE));
    context.fsbUiLocale.setOverride('de');
  }
  context.chrome = {
    runtime: {
      id: h.chrome.runtime.id,
      lastError: undefined,
      sendMessage(message) {
        const copy = plain(message);
        panel.sent.push(copy);
        setImmediate(() => h.deliver(copy, plain(h.SIDE_PANEL)));
        return Promise.resolve({ received: true });
      },
      connect({ name }) {
        const pair = portPair(name, plain(h.SIDE_PANEL), panel.ports);
        if (name !== 'fsb-vault') throw new Error('no port ' + name);
        h.service.servePort(pair.worker);
        return pair.page;
      },
      onMessage: { addListener() {} },
    },
  };
  context.__panel = panel;
  vm.runInContext(`
var currentSessionId = ${JSON.stringify(SESSION)};
var chatMessages = document.getElementById('chatMessages');
function scrollToBottom() {}
function openControlPanelSection(id) { __panel.opened.push(id); }
${VP_SVG_SOURCE}
${constLine(PANEL, 'VP_PORT_TIMEOUT_MS')}
let _vpPaymentSheet = null;
${constLine(PANEL, 'VP_PAYMENT_LIMIT_MS')}
${PANEL_FUNCTIONS.map((name) => namedFunction(PANEL, name)).join('\n\n')}
function __dispatch(request, sendResponse) {
  switch (request.action) {
${PANEL_CASES}
  }
}
`, context, { filename: 'extension/ui/sidepanel.js (cards)' });
  document.addEventListener('keydown', (event) => panel.keys.push(event.key));
  panel.context = context;
  panel.dispatch = (message, reply) => context.__dispatch(message, reply || (() => {}));
  panel.runEnded = (message) => context.vpPaymentRunEnded(message);
  panel.sheet = () => document.querySelector('.sp-sheet');
  panel.q = (selector) => {
    const sheet = panel.sheet();
    return sheet ? sheet.querySelector(selector) : null;
  };
  panel.text = (node) => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
  // Each chat row as "title | detail".
  panel.rows = () => document.querySelectorAll('.sp-row').map((row) => {
    const body = row.querySelector('.sp-row-t');
    return body ? body.children.filter((part) => part.tagName === 'B' || part.tagName === 'SPAN').map(panel.text).join(' | ') : '';
  });
  // The PIN step's digit boxes (pin-input.js) and the digits in them.
  panel.pinBoxes = () => {
    const holder = panel.q('[data-vp-pin]');
    return holder ? holder.querySelectorAll('input.pin-digit') : [];
  };
  panel.pinValue = () => panel.pinBoxes().map((box) => box.value).join('');
  // Starts over, then one character per box, as typing does when each
  // digit moves focus on; a non-digit is dropped where it lands.
  panel.typePin = (value) => {
    panel.pinBoxes().forEach((box) => { box.value = ''; box.classList.remove('filled'); });
    for (const ch of String(value)) {
      const box = panel.pinBoxes().find((one) => !one.value);
      if (!box) break;
      box.focus();
      box.value = ch;
      box.dispatchEvent(makeEvent('input'));
    }
  };
  panel.portMessages = () => panel.ports.filter((entry) => entry.direction === 'to-worker').map((entry) => entry.message);
  return panel;
}

// ---- the executor -------------------------------------------------------------

/** tool-definitions.js and tool-executor.js as the service worker loads them. */
function loadExecutor(world, vaultFill) {
  const h = world.h;
  const context = {
    console: recordingConsole(world.logs),
    setTimeout,
    clearTimeout,
    Promise,
    JSON,
    URL,
    chrome: {
      tabs: {
        sendMessage: (tabId, message) => h.send(tabId, message),
        get: (tabId) => h.chrome.tabs.get(tabId),
      },
      runtime: { sendMessage: (message) => h.chrome.runtime.sendMessage(message) },
    },
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(read('extension/ai/tool-definitions.js'), context, { filename: 'extension/ai/tool-definitions.js' });
  vm.runInContext(read('extension/ai/tool-executor.js'), context, { filename: 'extension/ai/tool-executor.js' });
  context.fsbVaultFill = vaultFill === undefined ? h.fill : vaultFill;
  return context;
}

/**
 * A worker (the real vault and fill layer), its side panel and the
 * executor. options: tabUrl, local (chrome.storage.local), panelOpen
 * (false: no side panel answers), catalog (the side panel's language),
 * vaultFill (replaces self.fsbVaultFill in the executor).
 */
function makeWorld(options) {
  const opts = options || {};
  const h = makeHarness({ local: opts.local || {}, tabUrl: opts.tabUrl || SHOP });
  const world = { h, workerSent: [], prompts: [], results: [], logs: [], running: true, panel: null };
  const harnessSend = h.chrome.runtime.sendMessage;
  h.chrome.runtime.sendMessage = (message) => {
    const copy = plain(message);
    world.workerSent.push(copy);
    if (copy.action === 'paymentFillConfirmation') {
      world.prompts.push(copy);
      if (!world.panel) return Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
      let reply;
      world.panel.dispatch(copy, (answer) => { reply = plain(answer); });
      return Promise.resolve(reply);
    }
    if (copy.action === 'vaultResultRow') {
      if (world.panel) world.panel.dispatch(copy);
      return Promise.resolve(undefined);
    }
    return harnessSend(message);
  };
  if (opts.panelOpen !== false) world.panel = startPanel(world, opts.catalog);
  world.exec = loadExecutor(world, opts.vaultFill);
  world.run = async (name, params, extra) => {
    const result = plain(await world.exec.executeTool(name, params || {}, h.TAB, Object.assign({
      sessionId: SESSION,
      stillRunning: () => world.running,
    }, extra || {})));
    world.results.push(result);
    return result;
  };
  return world;
}

async function cardWorld(options) {
  const world = makeWorld(options);
  await world.h.setupVault();
  const saved = await world.h.saveCard(CARD);
  // The first saved card turns Enable Saved Payment Methods on.
  const stored = await world.h.chrome.storage.local.get('enableSavedPayments');
  return { world, id: saved.id, autoOn: stored.enableSavedPayments === true };
}

// What a world let out, for the no-secrets checks.
function exposure(world) {
  return {
    results: world.results,
    workerSent: world.workerSent,
    workerLogs: world.logs,
    panelSent: world.panel ? world.panel.sent : [],
    panelLogs: world.panel ? world.panel.logs : [],
    chat: world.panel ? world.panel.document.getElementById('chatMessages').innerHTML : '',
    inputs: world.panel ? world.panel.document.querySelectorAll('input').map((input) => input.value) : [],
  };
}

const exposures = [];
const SECRETS = () => [CARD.cardNumber, CARD.cvv, '246810', WRONG_PIN];

// ---- the checks ------------------------------------------------------------------

async function registryBoundary() {
  console.log('\n--- autopilot sees the card tools; MCP never does ---');
  const ext = require(path.join(ROOT, 'extension/ai/tool-definitions.js'));
  const mcp = require(path.join(ROOT, 'mcp/ai/tool-definitions.cjs'));
  check(JSON.stringify(ext.AUTOPILOT_VAULT_TOOLS.map((tool) => tool.name)) === JSON.stringify(VAULT_TOOL_NAMES),
    'AUTOPILOT_VAULT_TOOLS holds exactly list_payment_methods and fill_payment_method');
  check(VAULT_TOOL_NAMES.every((name) => !ext.TOOL_REGISTRY.some((tool) => tool.name === name)
      && !mcp.TOOL_REGISTRY.some((tool) => tool.name === name) && ext.getToolByName(name) === null),
    'neither is in TOOL_REGISTRY, in the extension or the server copy');
  check(sha256('extension/ai/tool-definitions.js') === sha256('mcp/ai/tool-definitions.cjs'),
    'the server copy of tool-definitions is byte-identical');
  const nonTrigger = mcp.TOOL_REGISTRY.filter((tool) => TRIGGER_TOOL_NAMES.indexOf(tool.name) < 0);
  check(crypto.createHash('sha256').update(JSON.stringify(nonTrigger.map(stable))).digest('hex') === EXPECTED_NON_TRIGGER_REGISTRY_HASH,
    'the shared registry hash has not moved');
  check(!mcp.getReadOnlyTools().some((tool) => VAULT_TOOL_NAMES.includes(tool.name))
      && !mcp.getToolsByRoute('background').some((tool) => VAULT_TOOL_NAMES.includes(tool.name)),
    'the registry helpers the server uses never return them');

  const manual = read('mcp/src/tools/manual.ts');
  check(/const manualTools = TOOL_REGISTRY\.filter\(isManualTool\);/.test(manual) && !/AUTOPILOT_VAULT_TOOLS/.test(manual),
    'manual.ts registers TOOL_REGISTRY tools only');
  const serverFiles = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
      const child = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (/\.ts$/.test(entry.name)) serverFiles.push(child);
    }
  };
  walk('mcp/src');
  serverFiles.push('mcp/build/index.js');
  const naming = serverFiles.filter((rel) => /AUTOPILOT_VAULT_TOOLS|fill_payment_method/.test(read(rel)));
  check(naming.length === 0, 'no server source names the autopilot card tools' + (naming.length ? ': ' + naming.join(', ') : ''));
  check(/'use_payment_method'/.test(read('mcp/src/tools/vault.ts')), 'MCP keeps its own card tool in vault.ts');

  const loop = require(path.join(ROOT, 'extension/ai/agent-loop.js'));
  const publicTools = loop.getPublicTools();
  const tail = publicTools.slice(-2);
  check(publicTools.length === ext.TOOL_REGISTRY.length + 2
      && JSON.stringify(tail.map((tool) => tool.name)) === JSON.stringify(VAULT_TOOL_NAMES)
      && tail.every((tool) => JSON.stringify(Object.keys(tool)) === '["name","description","inputSchema"]'),
    'getPublicTools offers them after the registry, without routing fields');
  const [list, fill] = ext.AUTOPILOT_VAULT_TOOLS;
  check(JSON.stringify(list.inputSchema) === '{"type":"object","properties":{},"required":[]}' && list._readOnly === true,
    'list_payment_methods takes no arguments and only reads');
  check(JSON.stringify(Object.keys(fill.inputSchema.properties)) === '["paymentMethodId"]'
      && JSON.stringify(fill.inputSchema.required) === '["paymentMethodId"]' && fill._readOnly === false,
    'fill_payment_method takes one card id, and no visual-session or tab fields');
  check(/never included/.test(list.description) && /side panel/.test(list.description) && /payments_disabled/.test(list.description)
      && /approve/.test(fill.description) && /payment_not_approved/.test(fill.description) && /https/.test(fill.description)
      && /never submits the payment/.test(fill.description)
      && /vault_locked when FSB's side panel is not open/.test(list.description)
      && /side panel to be open: without it the call fails at once, with vault_locked if the vault is locked/.test(fill.description),
    'the descriptions say what stays hidden, who approves, and when it fails, a closed side panel included');
  const prompt = loop.buildSystemPrompt('buy the blue mug', SHOP);
  check(prompt.includes('list_payment_methods and fill_payment_method') && prompt.includes('approves every card fill')
      && prompt.includes('Never ask for a card number or security code'),
    'the system prompt says saved cards come only through these tools, approved each time');
  // Vault approvals use the same exact-session cancellation check as model responses.
  check(LOOP_SOURCE.includes('stillRunning: stillRunning,')
      && LOOP_SOURCE.includes("activeSessions.get(sessionId) === session && session.status === 'running'"),
    'the agent loop tells the tools whether the original run is still active');

  const world = makeWorld();
  check(world.exec.isReadOnly('list_payment_methods') === true && world.exec.isReadOnly('fill_payment_method') === false,
    'the executor knows the list only reads');
  check(EXECUTOR_SOURCE.indexOf('const vaultTool = autopilotVaultTool(name);') < EXECUTOR_SOURCE.indexOf('const tool = _te_getToolByName(name);')
      && !/case 'fill_payment_method'/.test(EXECUTOR_SOURCE),
    'the executor routes them before the registry lookup, in one place');
  check(PANEL.includes('chrome.runtime.onMessage.addListener(vpPaymentRunEnded);'), 'the side panel listens for the end of a run');
}

async function paymentsGate() {
  console.log('\n--- Enable Saved Payment Methods gates both tools ---');
  const { world, id, autoOn } = await cardWorld();
  check(autoOn, 'the first saved card turned the switch on');
  await world.h.chrome.storage.local.set({ enableSavedPayments: false });
  const before = world.h.vaultCalls.length;
  const listed = await world.run('list_payment_methods');
  const filled = await world.run('fill_payment_method', { paymentMethodId: id });
  check(listed.success === false && listed.result.errorCode === 'payments_disabled'
      && filled.success === false && filled.result.errorCode === 'payments_disabled'
      && /Enable Saved Payment Methods/.test(filled.error) && filled.hadEffect === false,
    'both fail with payments_disabled, naming the switch');
  check(world.h.vaultCalls.slice(before).every((call) => call === 'status') && world.prompts.length === 0 && world.h.fills.length === 0,
    'no card is read from the vault (only its state is checked) and nobody is asked');
  const rows = world.panel.rows();
  check(rows.length === 2 && rows.every((row) => row === 'Saved cards are off | Turn on Enable Saved Payment Methods on the Vault page.'),
  'the chat says saved cards are off, once per call');
  const action = world.panel.document.querySelector('[data-vp-action]');
  check(/height: 44px/.test(action.getAttribute('style') || ''), 'its button is 44px tall, as every new control is');
  action.click();
  check(JSON.stringify(world.panel.opened) === '["vault"]', 'its button opens the Vault page');
  check(listed.error === 'Saved cards are turned off in FSB (Enable Saved Payment Methods); nothing was read from the FSB vault. '
      + 'Do not retry. Tell the user they can turn on Enable Saved Payment Methods on FSB\'s Vault page, or enter the card themselves. '
      + NEVER_IN_CHAT, 'the model is told, in whole sentences, what to do instead: ' + listed.error);
  exposures.push(exposure(world));

  // A fresh install: no vault, and saved cards off as installed. There is
  // nothing for the switch to keep back, so the list is simply empty.
  const fresh = makeWorld({ local: {} });
  const freshList = await fresh.run('list_payment_methods');
  check(freshList.success === true && JSON.stringify(freshList.result.paymentMethods) === '[]' && fresh.prompts.length === 0
      && fresh.panel.rows().length === 0, 'with no vault, the list is empty even while saved cards are off, with no prompt and no row');
}

async function listing() {
  console.log('\n--- list_payment_methods ---');
  {
    const world = makeWorld({ local: { enableSavedPayments: true } });
    const empty = await world.run('list_payment_methods');
    check(empty.success === true && JSON.stringify(empty.result.paymentMethods) === '[]' && world.prompts.length === 0,
      'with no vault, an empty list and no prompt');
  }
  const { world, id } = await cardWorld();
  const listed = await world.run('list_payment_methods');
  const card = listed.result && listed.result.paymentMethods && listed.result.paymentMethods[0];
  check(listed.success === true && listed.hadEffect === false && listed.result.paymentMethods.length === 1
      && card.id === id && card.last4 === '1111' && card.cardBrand === 'visa' && card.title === 'Travel card'
      && card.expiryMonth === '08' && card.expiryYearLast2 === '31',
  'an open vault lists its cards as metadata, with no effect on the page');
  check(JSON.stringify(Object.keys(card).sort()) === '["cardBrand","cardholderName","expiryMonth","expiryYearLast2","id","last4","title"]'
      && holdsNone(listed, [CARD.cardNumber, CARD.cvv]), 'no number, security code or billing field');
  check(world.prompts.length === 0 && world.panel.rows().length === 0, 'listing asks nobody and adds no row');

  await world.h.service.lock();
  const pending = world.run('list_payment_methods');
  await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
  const prompt = world.prompts[0];
  check(prompt.mode === 'unlock' && prompt.merchantDomain === 'shop.test' && prompt.sessionId === SESSION
      && prompt.pinLength === 6 && prompt.paymentMethodId === '' && !('last4' in prompt) && !('cardBrand' in prompt),
  'a locked vault asks the side panel for its PIN first, naming the site only');
  const listSheet = world.panel.text(world.panel.sheet());
  check(prompt.purpose === 'list' && listSheet.includes('Unlock your FSB vault') && listSheet.includes('Enter your vault PIN to see your saved cards')
      && !listSheet.includes('Fill your card?') && world.panel.sheet().getAttribute('aria-label') === 'Unlock your FSB vault',
  'and says it is for listing the cards, not filling one');
  world.panel.typePin(world.h.PIN);
  world.panel.q('[data-vp-unlock]').click();
  const unlocked = await pending;
  check(unlocked.success === true && unlocked.result.paymentMethods.length === 1 && !world.panel.sheet(),
    'once unlocked there, the cards are listed and the sheet is gone');
  const pinMessages = world.panel.portMessages();
  check(pinMessages.length === 1 && pinMessages[0].op === 'unlock' && pinMessages[0].args.pin === world.h.PIN,
    'the PIN went to the vault on its port');
  check(world.panel.sent.some((m) => m.action === 'paymentVaultUnlocked' && m.requestId === prompt.requestId)
      && holdsNone(world.panel.sent, [world.h.PIN]) && holdsNone(world.workerSent, [world.h.PIN]),
  'the runtime messages only say the vault opened');

  // The MCP server's list keeps answering at once, as before.
  await world.h.service.lock();
  const mcpList = plain(await world.h.fill.listCards());
  check(mcpList.errorCode === 'vault_locked' && world.prompts.length === 1, 'without the autopilot option, a locked list answers vault_locked and asks nobody');
  exposures.push(exposure(world));

  // Declining the list's PIN step fills nothing, so no "declined the card
  // fill" row; a PIN step nobody answers leaves the vault locked, and the
  // row says that, not that a card fill timed out.
  {
    const declined = world.run('list_payment_methods');
    await until(() => world.panel.q('[data-vp-decline]'), 'the PIN step');
    world.panel.q('[data-vp-decline]').click();
    const result = await declined;
    check(result.success === false && result.result.errorCode === 'payment_not_approved' && world.panel.rows().length === 0,
      'declining the PIN for a list adds no row');
    const unanswered = world.run('list_payment_methods');
    await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
    await world.h.advance(120000);
    const timedOut = await unanswered;
    check(timedOut.result.reason === 'timeout'
        && JSON.stringify(world.panel.rows()) === '["Your vault is locked | Unlock it to sign in or fill cards."]',
    'a list PIN nobody typed ends with "Your vault is locked", not a card-fill timeout');
    world.panel.clock.advance(120000);
  }
}

async function approvalBeforeRead() {
  console.log('\n--- the side panel approves each fill before the card is read ---');
  const { world, id } = await cardWorld();
  const pending = world.run('fill_payment_method', { paymentMethodId: id });
  await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
  const prompt = world.prompts[0];
  check(prompt.mode === 'approve' && prompt.cardBrand === 'visa' && prompt.last4 === '1111' && prompt.title === 'Travel card'
      && prompt.merchantDomain === 'shop.test' && prompt.paymentMethodId === id && prompt.sessionId === SESSION
      && typeof prompt.requestId === 'string' && prompt.requestId.length >= 16,
  'the prompt names the card, the site and its run, with its own request id');
  check(world.h.vaultCalls.includes('describeCard') && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
    'only the card\'s metadata is read before the approval');
  const sheetText = world.panel.text(world.panel.sheet());
  check(sheetText.includes('Fill your card?') && sheetText.includes('shop.test') && sheetText.includes('Travel card')
      && sheetText.includes('•••• 1111 · 08/31'), 'the sheet shows the card, last 4 and expiry, and the site');
  check(world.panel.sheet().getAttribute('role') === 'dialog' && world.panel.sheet().getAttribute('aria-modal') === 'true'
      && world.panel.document.activeElement === world.panel.q('[data-vp-decline]'),
  'it is a modal dialog, with keyboard focus on Decline');
  const fillButton = world.panel.q('[data-vp-fill]');
  fillButton.click();
  await idle();
  check(fillButton.disabled === true && !world.panel.sent.some((m) => m.action === 'paymentFillApproved'),
    'Fill card takes no click before it arms');
  world.panel.clock.advance(699);
  check(fillButton.disabled === true, 'still not armed at 0.699 s');
  world.panel.clock.advance(1);
  check(fillButton.disabled === false, 'armed at 0.7 s');
  fillButton.click();
  const result = await pending;
  const fill = world.h.fills[0] && world.h.fills[0].message.params;
  check(result.success === true && result.hadEffect === true && result.result.paymentMethodId === id
      && result.result.last4 === '1111' && result.result.merchantDomain === 'shop.test'
      && JSON.stringify(result.result.filled) === '["cc-number","cc-csc","cc-exp","cc-name"]',
  'once approved, the card fills and the result names it by last 4');
  check(fill && fill.cardNumber === CARD.cardNumber && fill.cvv === CARD.cvv && fill.expectedOrigin === 'https://shop.test'
      && world.h.fills[0].message.tool === 'fillPaymentFields', 'the content script gets the card, pinned to the site\'s origin');
  // Every card fill notes the number and security code with the record of
  // filled values before it sends them, so FSB's tool results and
  // screenshots leave them out by value (vault/secret-registry.js,
  // tests/vault-read-guard.test.js). This pin followed the fill tool's own
  // dots until that node tracking was retired, and gained the site's origin
  // when the record began to send values only into pages of the origin they
  // were filled on.
  const fillSource = read('extension/vault/vault-fill.js');
  // Split card-number fields also need each fragment registered before dispatch.
  const noteAt = fillSource.indexOf('noteSecrets(tabId, secrets, site.origin);');
  check(fillSource.indexOf('const secrets = [details.cardNumber, details.cvv, details.pin];') < noteAt
      && fillSource.indexOf('secrets.push(details.cardNumber.slice(offset, offset + length));') < noteAt
      && noteAt > 0 && noteAt < fillSource.indexOf("tool: 'fillPaymentFields'", noteAt),
    'and the card fill notes the number, its split parts and security code before it sends them');
  check(world.h.vaultCalls.indexOf('resolveCard') > world.h.vaultCalls.indexOf('describeCard') && !world.panel.sheet(),
    'the card was read after the approval, and the sheet is gone');
  const rows = world.panel.rows();
  check(rows.length === 1 && rows[0] === 'Card filled on shop.test | Travel card · 1111. Review and pay.',
    'one row says where the card went, by name and last 4');
  check(holdsNone(result, [CARD.cardNumber, CARD.cvv]), 'the result has no number or security code');
  exposures.push(exposure(world));
}

// FSB injects its content script on demand, so a page autopilot has not
// read since it loaded has none, and a bare chrome.tabs.sendMessage failed
// there with "Receiving end does not exist". The fill goes through
// background.js sendMessageWithRetry, which injects it first, as MCP's
// fills do; without that helper it injects, then sends to the main frame.
async function contentScriptFirst() {
  console.log('\n--- a card fill makes sure FSB\'s content script is on the page ---');
  const approveAndFill = async (world, id) => {
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
    world.panel.clock.advance(700);
    world.panel.q('[data-vp-fill]').click();
    return pending;
  };
  {
    const { world, id } = await cardWorld();
    const viaRetry = [];
    let bare = 0;
    const tabsSend = world.exec.chrome.tabs.sendMessage;
    world.exec.chrome.tabs.sendMessage = (...args) => { bare += 1; return tabsSend(...args); };
    world.exec.sendMessageWithRetry = (tabId, message) => {
      viaRetry.push(tabId + ':' + message.tool);
      return world.h.send(tabId, message);
    };
    const result = await approveAndFill(world, id);
    check(result.success === true && viaRetry.join() === world.h.TAB + ':fillPaymentFields' && bare === 0,
      'the fill goes through sendMessageWithRetry, which injects the content script when it is missing');
  }
  {
    const { world, id } = await cardWorld();
    const order = [];
    world.exec.ensureContentScriptInjected = async (tabId) => { order.push('inject ' + tabId); return true; };
    world.exec.chrome.tabs.sendMessage = (tabId, message, options) => {
      order.push('send ' + message.tool + ' ' + JSON.stringify(options || null));
      return world.h.send(tabId, message);
    };
    const result = await approveAndFill(world, id);
    check(result.success === true && order.join(', ') === `inject ${world.h.TAB}, send fillPaymentFields {"frameId":0}`,
      'without it, the fill injects the content script first and sends to the main frame only: ' + order.join(', '));
  }
}

async function declineAndTimeout() {
  console.log('\n--- declined, timed out, unanswered ---');
  {
    const { world, id } = await cardWorld();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-decline]'), 'the card sheet');
    world.panel.q('[data-vp-decline]').click();
    const result = await pending;
    check(result.success === false && result.result.errorCode === 'payment_not_approved' && result.result.reason === 'user_declined'
        && result.result.declined === true && result.error.endsWith(NEVER_IN_CHAT),
    'Decline fails the call with payment_not_approved, and tells the model never to ask in chat');
    check(!world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0, 'a declined fill never reads the card');
    check(JSON.stringify(world.panel.rows()) === '["You declined the card fill | Nothing was read from your vault."]',
      'one row: the side panel\'s own');
    // Every open side panel shows a card prompt; the row for declining it
    // goes only to the conversation of the run that asked.
    world.panel.dispatch({ action: 'paymentFillConfirmation', mode: 'approve', requestId: 'r'.repeat(24), paymentMethodId: id,
      merchantDomain: 'shop.test', sessionId: 'another_session', cardBrand: 'visa', last4: '1111' });
    world.panel.q('[data-vp-decline]').click();
    await idle();
    check(world.panel.rows().length === 1 && !world.panel.sheet(), 'declining another run\'s prompt adds no row to this conversation');
    exposures.push(exposure(world));
  }
  {
    const { world, id } = await cardWorld();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-decline]'), 'the card sheet');
    world.panel.sheet().dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
    const result = await pending;
    check(result.result.reason === 'user_declined' && !world.panel.sheet() && world.panel.keys.length === 0,
      'Escape declines, and does not reach the panel\'s own Escape (stop the run)');
  }
  {
    const { world, id } = await cardWorld();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
    world.panel.clock.advance(700);
    await world.h.advance(120000);
    const result = await pending;
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'timeout'
        && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
    'nobody answering for 2 minutes fails the call and reads nothing');
    const sentBefore = world.panel.sent.length;
    world.panel.clock.advance(120000);
    check(!world.panel.sheet() && world.panel.sent.length === sentBefore, 'the sheet closes on its own clock, sending nothing');
    check(JSON.stringify(world.panel.rows()) === '["The card fill timed out | Nothing was read from your vault."]', 'one timeout row');
    world.panel.dispatch({ action: 'vaultResultRow', sessionId: 'another_session', row: { outcome: 'card_timeout' } });
    check(world.panel.rows().length === 1, 'a row for another run stays out of this conversation');
    exposures.push(exposure(world));
  }
  {
    const { world, id } = await cardWorld({ panelOpen: false });
    const result = await world.run('fill_payment_method', { paymentMethodId: id });
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'sidepanel_unavailable'
        && !world.h.vaultCalls.includes('resolveCard'), 'with the side panel closed, the call fails at once and reads nothing');
    await world.h.service.lock();
    const locked = await world.run('fill_payment_method', { paymentMethodId: id });
    check(locked.result.errorCode === 'vault_locked' && world.h.fills.length === 0,
      'and a locked vault, with nobody to ask, answers vault_locked');
    exposures.push(exposure(world));
  }
}

async function httpsOnly() {
  console.log('\n--- https pages only ---');
  const { world, id } = await cardWorld({ tabUrl: 'http://shop.test/checkout' });
  const result = await world.run('fill_payment_method', { paymentMethodId: id });
  check(result.result.errorCode === 'card_requires_https' && world.prompts.length === 0
      && !world.h.vaultCalls.includes('describeCard') && world.h.fills.length === 0,
  'an http checkout is refused before the vault is read or anyone is asked');
  check(JSON.stringify(world.panel.rows()) === '["Not filled on http://shop.test | The page isn\'t https."]', 'one row says why');
  exposures.push(exposure(world));
}

async function lockedVault() {
  console.log('\n--- a locked vault unlocks in the side panel ---');
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    const before = world.h.vaultCalls.length;
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
    const prompt = world.prompts[0];
    check(prompt.mode === 'unlock' && prompt.purpose === 'fill' && prompt.paymentMethodId === id && prompt.merchantDomain === 'shop.test'
        && prompt.legacy === false && !('last4' in prompt) && !world.h.vaultCalls.slice(before).includes('describeCard'),
    'the PIN comes first; nothing about the card is read or shown yet');
    const boxes = world.panel.pinBoxes();
    const pin = boxes[0];
    const unlock = world.panel.q('[data-vp-unlock]');
    check(boxes.length === 6 && boxes.every((box) => box.type === 'password' && box.inputMode === 'numeric' && box.maxLength === 1
        && box.autocomplete === 'off' && box.getAttribute('aria-describedby') === 'paymentSheetPinError')
        && world.panel.document.activeElement === pin, 'one masked box per digit, the first focused');
    check(world.panel.text(world.panel.sheet()).includes('Enter your vault PIN to fill it') && unlock.disabled === true,
      'it says why, and Unlock waits for every digit');
    world.panel.typePin('97x5');
    check(world.panel.pinValue() === '975' && unlock.disabled === true, 'only digits are kept');
    world.panel.typePin(WRONG_PIN);
    unlock.click();
    await until(() => world.panel.text(world.panel.q('[data-vp-pin-error]')).length > 0, 'the wrong-PIN line');
    check(world.panel.text(world.panel.q('[data-vp-pin-error]')) === 'Wrong PIN · tries left: 4' && world.panel.pinValue() === ''
        && world.panel.q('[data-vp-pin-error]').style.display === '' && world.prompts.length === 1,
    'a wrong PIN says how many tries are left, and the step stays');
    world.panel.typePin(world.h.PIN);
    pin.dispatchEvent(makeEvent('keydown', { key: 'Enter' }));
    await until(() => world.prompts.length === 2 && world.panel.q('[data-vp-fill]'), 'the approval');
    const approval = world.prompts[1];
    check(approval.mode === 'approve' && approval.requestId !== prompt.requestId && approval.last4 === '1111',
      'once the vault opened, the card is named in a new prompt');
    check(!world.h.vaultCalls.includes('resolveCard'), 'and still not read');
    world.panel.clock.advance(700);
    world.panel.q('[data-vp-fill]').click();
    const result = await pending;
    check(result.success === true && world.h.fills.length === 1, 'then it fills');
    check(world.panel.portMessages().length === 2 && holdsNone(world.panel.sent, [world.h.PIN, WRONG_PIN])
        && holdsNone(world.workerSent, [world.h.PIN, WRONG_PIN]), 'both PINs went over the vault\'s port only');
    exposures.push(exposure(world));
  }
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
    const prompt = world.prompts[0];
    const vaultPage = { id: world.h.chrome.runtime.id, url: world.h.origin + '/ui/control_panel.html', origin: world.h.origin, tab: { id: 7 }, frameId: 0 };
    const page = { id: world.h.chrome.runtime.id, url: SHOP, tab: { id: world.h.TAB }, frameId: 0 };
    const said = { action: 'paymentVaultUnlocked', requestId: prompt.requestId, paymentMethodId: prompt.paymentMethodId };
    const ignored = [vaultPage, page].map((sender) => world.h.deliver(said, sender));
    await idle();
    check(ignored.every((replies) => replies.length === 0) && world.prompts.length === 1,
      'only the side panel can say the vault opened');
    world.h.deliver(said);
    const result = await pending;
    check(result.result.errorCode === 'vault_locked' && world.prompts.length === 1
        && !world.h.vaultCalls.includes('describeCard') && world.h.fills.length === 0,
    'even then, a vault that is still locked fills nothing: the vault\'s status decides');
  }
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
    world.h.tab.url = 'https://elsewhere.test/pay';
    world.panel.typePin(world.h.PIN);
    world.panel.q('[data-vp-unlock]').click();
    const result = await pending;
    check(result.result.errorCode === 'merchant_changed' && world.prompts.length === 1 && !world.h.vaultCalls.includes('describeCard'),
      'a tab that moved while the user typed the PIN is refused before any card is named');
    check(JSON.stringify(world.panel.rows()) === '["Page changed, nothing filled | The tab moved to another site."]', 'one row says so');
  }
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-decline]'), 'the PIN step');
    world.panel.typePin('12');
    const fieldBoxes = world.panel.pinBoxes();
    world.panel.q('[data-vp-decline]').click();
    const result = await pending;
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'user_declined'
        && /did not unlock/.test(result.error) && world.panel.document.querySelectorAll('input').length === 0
        && fieldBoxes.length === 6 && fieldBoxes.every((box) => box.value === ''),
    'declining the PIN step fails the call, and the half-typed PIN leaves with the sheet');
  }
  {
    // Five wrong PINs elsewhere: the step opens with the pause counting down.
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    for (let i = 0; i < 5; i += 1) await world.h.service.unlock(WRONG_PIN);
    const status = plain(await world.h.service.status());
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
    check(status.state === 'blocked' && world.prompts[0].retryAfterMs > 0 && world.panel.pinBoxes().every((box) => box.disabled === true)
        && /^Too many tries · wait \d+ s$/.test(world.panel.text(world.panel.q('[data-vp-pin-error]'))),
    'a paused vault shows the wait, with the boxes off');
    world.panel.clock.advance(world.prompts[0].retryAfterMs + 1000);
    check(world.panel.pinBoxes().every((box) => box.disabled === false) && world.panel.text(world.panel.q('[data-vp-pin-error]')) === '',
      'the boxes come back when the pause ends');
    world.panel.q('[data-vp-decline]').click();
    await pending;
  }
}

async function runStops() {
  console.log('\n--- a stopped run fills nothing ---');
  {
    const { world, id } = await cardWorld();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
    world.running = false;
    world.panel.clock.advance(700);
    world.panel.q('[data-vp-fill]').click();
    const result = await pending;
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'cancelled'
        && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
    'an approval that comes after the run stopped reads and fills nothing');
  }
  {
    const { world, id } = await cardWorld();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
    world.panel.runEnded({ action: 'automationComplete', sessionId: 'another_session' });
    check(!!world.panel.sheet(), 'another run ending leaves the prompt');
    world.panel.runEnded({ action: 'automationComplete', sessionId: SESSION, outcome: 'stopped' });
    const result = await pending;
    check(!world.panel.sheet() && result.result.errorCode === 'payment_not_approved'
        && world.panel.sent.some((m) => m.action === 'paymentFillDenied') && world.panel.rows().length === 0
        && world.h.fills.length === 0,
    'its own run ending takes the prompt away and tells the worker no, with no "declined" row');
  }
  {
    const { world } = await cardWorld();
    await world.h.service.lock();
    const pending = world.run('list_payment_methods');
    await until(() => world.panel.q('[data-vp-pin]'), 'the PIN step');
    world.running = false;
    world.panel.typePin(world.h.PIN);
    world.panel.q('[data-vp-unlock]').click();
    const result = await pending;
    check(result.success === false && result.result.reason === 'cancelled' && !result.result.paymentMethods,
      'a list whose run stopped while the PIN was typed lists nothing');
  }
  // A run that has already stopped when the tool starts asks for nothing.
  // A prompt that shows anyway is declined here, so the call still ends.
  {
    const { world, id } = await cardWorld();
    const shown = [];
    const ask = async (name, params) => {
      const pending = world.run(name, params);
      await idle();
      if (world.panel.sheet()) {
        shown.push(name);
        world.panel.q('[data-vp-decline]').click();
      }
      return pending;
    };
    await world.h.service.lock();
    world.running = false;
    const listed = await ask('list_payment_methods');
    const locked = await ask('fill_payment_method', { paymentMethodId: id });
    await world.h.service.unlock(world.h.PIN);
    const open = await ask('fill_payment_method', { paymentMethodId: id });
    check([listed, locked, open].every((result) => result.success === false && result.result.reason === 'cancelled')
        && shown.length === 0 && world.prompts.length === 0,
    'a list, a locked fill and an open fill for a stopped run show no PIN step and no approval' + (shown.length ? ': ' + shown.join(', ') : ''));
    check(!world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0 && world.panel.rows().length === 0,
      'and read, fill and say nothing');
  }
}

async function tabMovesAfterApproval() {
  console.log('\n--- a tab that moves after the approval gets nothing ---');
  {
    const { world, id } = await cardWorld();
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
    world.panel.clock.advance(700);
    world.h.tab.url = 'https://elsewhere.test/pay';
    world.panel.q('[data-vp-fill]').click();
    const result = await pending;
    check(result.result.errorCode === 'merchant_changed' && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
      'moved between the approval and the read: the card is never read');
    check(JSON.stringify(world.panel.rows()) === '["Page changed, nothing filled | The tab moved to another site."]', 'one row says so');
  }
  {
    const { world, id } = await cardWorld();
    const release = world.h.hold('resolveCard');
    const pending = world.run('fill_payment_method', { paymentMethodId: id });
    await until(() => world.panel.q('[data-vp-fill]'), 'the card sheet');
    world.panel.clock.advance(700);
    world.panel.q('[data-vp-fill]').click();
    await until(() => world.h.vaultCalls.includes('resolveCard'), 'the card read');
    world.h.tab.url = 'https://elsewhere.test/pay';
    release();
    const result = await pending;
    check(result.result.errorCode === 'merchant_changed' && world.h.fills.length === 0,
      'moved while the card was read: nothing reaches the page');
    check(JSON.stringify(world.panel.rows()) === '["Page changed, nothing filled | The tab moved to another site."]', 'one row says so');
    exposures.push(exposure(world));
  }
}

async function refusalsAsSentences() {
  console.log('\n--- every refusal reads as whole sentences ---');
  const { world, id } = await cardWorld();
  await world.run('fill_payment_method', { paymentMethodId: 'f'.repeat(32) });
  await world.run('fill_payment_method', {});
  const pending = world.run('fill_payment_method', { paymentMethodId: id });
  await until(() => world.panel.q('[data-vp-decline]'), 'the card sheet');
  world.panel.q('[data-vp-decline]').click();
  await pending;
  await world.h.chrome.storage.local.set({ enableSavedPayments: false });
  await world.run('list_payment_methods');
  const errors = world.results.filter((result) => result.success === false).map((result) => result.error);
  check(errors.length === 4 && errors.every((text) => text.endsWith(' ' + NEVER_IN_CHAT)
      && /[.!?]$/.test(text.slice(0, -NEVER_IN_CHAT.length - 1)) && !/\.\./.test(text)),
  'each ends its own text with a stop before the never-in-chat line: ' + JSON.stringify(errors.map((text) => text.slice(0, 60))));
}

async function inputsAndFailures() {
  console.log('\n--- what the model sends, and refusals ---');
  const { world, id } = await cardWorld();
  const before = world.h.vaultCalls.length;
  for (const params of [{}, { paymentMethodId: '' }, { paymentMethodId: 7 }, { paymentMethodId: 'x'.repeat(141) }]) {
    const result = await world.run('fill_payment_method', params);
    check(result.success === false && result.result.errorCode === 'invalid_request' && result.error.endsWith(NEVER_IN_CHAT),
      'fill_payment_method refuses ' + JSON.stringify(params).slice(0, 40) + ' without a card id');
  }
  check(world.h.vaultCalls.length === before && world.prompts.length === 0, 'and reads nothing, asks nobody');
  const unknown = await world.run('fill_payment_method', { paymentMethodId: 'f'.repeat(32) });
  check(unknown.result.errorCode === 'payment_method_not_found' && world.prompts.length === 0, 'an unknown card id is refused before any prompt');
  const snake = world.run('fill_payment_method', { payment_method_id: id });
  await until(() => world.panel.q('[data-vp-decline]'), 'the card sheet');
  world.panel.q('[data-vp-decline]').click();
  check((await snake).result.reason === 'user_declined', 'the MCP spelling payment_method_id is understood too');

  const noVault = makeWorld({ vaultFill: null });
  const gone = await noVault.run('list_payment_methods');
  check(gone.success === false && gone.result.errorCode === 'vault_unavailable' && gone.error.endsWith(NEVER_IN_CHAT),
    'without the vault layer, vault_unavailable');
  const throwing = makeWorld({ vaultFill: { async fillCardInTab() { throw new Error('secret 4111111111111111'); }, async listCards() { return null; } } });
  const thrown = await throwing.run('fill_payment_method', { paymentMethodId: id });
  const empty = await throwing.run('list_payment_methods');
  check(thrown.result.errorCode === 'vault_unavailable' && !/4111/.test(JSON.stringify(thrown)) && empty.result.errorCode === 'vault_unavailable',
    'a vault layer that throws or answers nothing gives vault_unavailable, never its message');
  exposures.push(exposure(world));
}

async function translated() {
  console.log('\n--- the new side-panel copy is translated ---');
  const { world } = await cardWorld({ catalog: DE });
  await world.h.chrome.storage.local.set({ enableSavedPayments: false });
  const markup = world.panel.context.paymentUnlockMarkup({ merchantDomain: 'shop.example', pinLength: 4 });
  check(markup.includes(DE[copyKey('Enter your vault PIN to fill it')].message) && markup.includes(DE[copyKey('Fill your card?')].message)
      && markup.includes(DE.entry_unlock.message) && markup.includes('<span>shop.example</span>')
      && world.panel.context.paymentPinLength({ pinLength: 4 }) === 4,
  'the PIN step renders in German, with the PIN length asked for');
  const legacy = world.panel.context.paymentUnlockMarkup({ legacy: true });
  check(legacy.includes(DE.panel_f3e9d9876a.message) && legacy.includes(DE[copyKey('this page')].message),
    'FSB 0.9.95\'s PIN line and the this-page fallback too');
  check(!world.panel.context.paymentUnlockMarkup({ merchantDomain: '<img src=x>' }).includes('<img'), 'the site is escaped');
  const listMarkup = world.panel.context.paymentUnlockMarkup({ mode: 'unlock', purpose: 'list', merchantDomain: 'shop.example' });
  check(listMarkup.includes(DE[copyKey('Enter your vault PIN to see your saved cards')].message)
      && listMarkup.includes(DE.entry_vault_sheet_unlock_title.message) && !listMarkup.includes(DE[copyKey('Fill your card?')].message),
  'the PIN step for a list renders in German too');
  await world.run('list_payment_methods');
  const row = world.panel.rows()[0] || '';
  check(row === DE[copyKey('Saved cards are off')].message + ' | ' + DE[copyKey('Turn on Enable Saved Payment Methods on the Vault page.')].message,
    'the saved-cards-off row too');
  for (const english of ['Saved cards are off', 'Turn on Enable Saved Payment Methods on the Vault page.', 'Enter your vault PIN to fill it',
    'Enter your vault PIN to see your saved cards']) {
    const key = copyKey(english);
    const locales = ['en', 'es', 'de', 'fr', 'pt_BR', 'id', 'vi', 'ru', 'he', 'ar', 'ja', 'ko', 'zh_CN', 'zh_TW'];
    const messages = locales.map((locale) => JSON.parse(read('extension/_locales/' + locale + '/messages.json'))[key]);
    check(messages.every(Boolean) && EN[key].message === english && new Set(messages.map((m) => m.message)).size === locales.length,
      english + ': in all 8 catalogs, translated');
  }
}

async function noSecrets() {
  console.log('\n--- no secret anywhere ---');
  check(exposures.length >= 8, 'the runs above were collected');
  for (const [name, value] of Object.entries({
    'tool results': exposures.map((e) => e.results),
    'worker runtime messages': exposures.map((e) => e.workerSent),
    'side panel runtime messages': exposures.map((e) => e.panelSent),
    'chat rows': exposures.map((e) => e.chat),
    'log lines': exposures.map((e) => [e.workerLogs, e.panelLogs]),
    'fields left in the side panel': exposures.map((e) => e.inputs),
  })) {
    check(holdsNone(value, SECRETS()), name + ': no card number, security code or PIN');
  }
  const tools = require(path.join(ROOT, 'extension/ai/tool-definitions.js')).AUTOPILOT_VAULT_TOOLS;
  check(holdsNone(tools, SECRETS()), 'nor in the tool definitions');
}

// The content script's card fill (extension/content/actions.js
// fillPaymentFields), where every card fill ends, with FSB's own field
// classifier (extension/content/dom-analysis.js inferElementPurpose).
async function billingFields() {
  console.log('\n--- each billing value reaches its own field ---');
  const domAnalysis = read('extension/content/dom-analysis.js');
  const start = domAnalysis.indexOf('  function inferElementPurpose(element) {');
  const classifierSource = domAnalysis.slice(start, domAnalysis.indexOf('\n  }\n', start) + 4);
  const classify = vm.runInNewContext(`(function () {
    const getClassName = (element) => String(element.className || '');
    ${classifierSource}
    return inferElementPurpose;
  })()`, {});
  const field = (attrs) => ({
    tagName: 'INPUT', type: 'text', name: attrs.name || '', id: attrs.id || '', placeholder: '', className: '',
    textContent: '', dataset: {}, offsetParent: {}, value: '',
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    focus() {}, dispatchEvent() { return true; },
  });
  const fillInto = async (fields) => {
    const context = {
      tools: {},
      window: { location: { origin: 'https://shop.test' } },
      document: { querySelectorAll: () => Object.values(fields) },
      Event: class Event { constructor(type) { this.type = type; } },
      FSB: { inferElementPurpose: classify },
    };
    vm.runInNewContext(between(read('extension/content/actions.js'), '  const OTP_FIELD_PATTERN', '  FSB.clickAtCoordinates = clickAtCoordinates;'), context);
    return plain(await context.tools.fillPaymentFields({
      expectedOrigin: 'https://shop.test', cardNumber: CARD.cardNumber, cvv: CARD.cvv, expiryMonth: '8', expiryYear: '2031',
      cardholderName: 'Ann Lee',
      billingAddress: { line1: '1 Main St', line2: 'Flat 2', city: 'Chicago', region: 'IL', postalCode: '60601', country: 'US' },
    }));
  };
  const values = (fields) => Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
  const expected = { line1: '1 Main St', line2: 'Flat 2', city: 'Chicago', region: 'IL', postal: '60601', country: 'US' };

  // Named by autocomplete tokens alone: the city's and the region's say
  // "address" too, and once both went into line 1 while the city stayed
  // empty.
  const byToken = {
    number: field({ autocomplete: 'cc-number', name: 'f1' }),
    line1: field({ autocomplete: 'billing address-line1', name: 'f2' }),
    line2: field({ autocomplete: 'billing address-line2', name: 'f3' }),
    city: field({ autocomplete: 'billing address-level2', name: 'f4' }),
    region: field({ autocomplete: 'billing address-level1', name: 'f5' }),
    postal: field({ autocomplete: 'billing postal-code', name: 'f6' }),
    country: field({ autocomplete: 'billing country', name: 'f7' }),
  };
  check(['line1', 'line2', 'city', 'region', 'postal', 'country'].map((key) => classify(byToken[key]).intent).join() ===
      'billing-address-line1,billing-address-line2,billing-city,billing-region,billing-postal-code,billing-country',
    'autocomplete tokens name each billing field, the city (address-level2) and region (address-level1) included');
  const tokenFill = await fillInto(byToken);
  const tokenValues = values(byToken);
  check(tokenFill.success === true && tokenValues.number === CARD.cardNumber
      && Object.entries(expected).every(([key, value]) => tokenValues[key] === value),
    'the fill puts each billing value in its own field: ' + JSON.stringify(tokenValues));

  // Named by their names alone.
  const byName = {
    number: field({ name: 'cc-number' }),
    line1: field({ name: 'billing_address_line1' }),
    city: field({ name: 'billing_address_city' }),
    region: field({ name: 'billing_address_state' }),
  };
  await fillInto(byName);
  const nameValues = values(byName);
  check(nameValues.line1 === '1 Main St' && nameValues.city === 'Chicago' && nameValues.region === 'IL',
    'so does a form whose field names alone say billing address city and state: ' + JSON.stringify(nameValues));

  const payment = {
    number: field({ autocomplete: 'cc-number' }),
    expiry: field({ autocomplete: 'cc-exp', placeholder: 'MM/YYYY', maxlength: '5' }),
  };
  const rejected = await fillInto(payment);
  check(rejected.success === false && rejected.filled.join() === 'cc-number' && rejected.unfilled.join() === 'cc-exp'
      && payment.expiry.value === '', 'an expiry incompatible with the control is left blank and reported as unfilled');

  // Checkouts that format as they are typed (Cleave.js, IMask, React number
  // inputs) regroup the value in their input handler. That is no refusal.
  const formatting = (attrs, format) => Object.assign(field(attrs), {
    dispatchEvent(event) { if (event.type === 'input') this.value = format(this.value); return true; },
  });
  const formatted = {
    number: formatting({ autocomplete: 'cc-number' }, (v) => v.replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ')),
    expiry: formatting({ autocomplete: 'cc-exp', placeholder: 'MM / YY' }, (v) => v.replace(/\D/g, '').replace(/^(\d{2})(\d{2})$/, '$1 / $2')),
  };
  const kept = await fillInto(formatted);
  check(kept.success === true && kept.filled.slice().sort().join() === 'cc-exp,cc-number'
      && formatted.number.value === '4111 1111 1111 1111' && formatted.expiry.value === '08 / 31',
    'a card number and expiry the page regroups as they are typed still count as filled: ' + JSON.stringify(values(formatted)));
  const cleared = { number: formatting({ autocomplete: 'cc-number' }, () => '') };
  const clearedFill = await fillInto(cleared);
  check(clearedFill.success === false && clearedFill.unfilled.join() === 'cc-number' && cleared.number.value === '',
    'a value the page empties in its input handler is still reported unfilled');
  const cut = { number: formatting({ autocomplete: 'cc-number' }, (v) => v.slice(0, 12)) };
  const cutFill = await fillInto(cut);
  check(cutFill.success === false && cutFill.unfilled.join() === 'cc-number' && cut.number.value === '',
    'so is a card number the page shortens');
}

// A call that waits forever (a prompt nobody answers) would let Node exit
// with code 0 before the summary: that counts as a failure.
let finished = false;
process.on('exit', () => {
  if (!finished) {
    console.error('  FAIL: vault-autopilot-cards stopped before its last check (a call never settled)');
    process.exitCode = 1;
  }
});

(async () => {
  const sections = [registryBoundary, paymentsGate, listing, approvalBeforeRead, contentScriptFirst, declineAndTimeout, httpsOnly, lockedVault,
    runStops, tabMovesAfterApproval, refusalsAsSentences, inputsAndFailures, translated, billingFields, noSecrets];
  for (const section of sections) {
    try {
      await section();
    } catch (error) {
      failed += 1;
      console.error('  FAIL:', section.name, 'threw:', error && error.stack ? error.stack : error);
    }
  }
  finished = true;
  console.log(`\nvault-autopilot-cards: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
