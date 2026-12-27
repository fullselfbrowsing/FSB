'use strict';

/**
 * Autopilot's saved-card tools, list_payment_methods and fill_payment_method
 * (extension/ai/tool-definitions.js AUTOPILOT_VAULT_TOOLS), run end to end:
 * the real tool executor (extension/ai/tool-executor.js) against the real
 * vault service and fill layer (tests/helpers/vault-fill-harness.js). The user
 * answers in FSB's sheet on the page (ui/credential-sheet.html), here its
 * port; tests/vault-credential-sheet.test.js covers what the sheet shows.
 *
 * Proves:
 *   1. The tools reach the autopilot model but stay out of TOOL_REGISTRY,
 *      which the MCP server registers wholesale (mcp/src/tools/manual.ts): no
 *      MCP surface lists them, the registry hash holds, and the server's byte
 *      copy matches.
 *   2. Enable Saved Payment Methods gates both tools: off, nothing is read
 *      and nobody is asked, and the page says why.
 *   3. Cards fill on https pages only.
 *   4. The user approves each fill on the page, which names the card (brand,
 *      last 4) and the site, before the card is read. Fill card counts from
 *      0.7 s on.
 *   5. Declined, timed out or unanswered fills read nothing.
 *   6. A locked vault asks for its PIN in the same sheet, then for the card.
 *      Without a card id the user chooses one. The list asks nobody: locked,
 *      it says how to go on.
 *   7. A run that stopped fills nothing, closes its sheet at once, and opens
 *      no new one. The loop hears when a sheet opens and closes.
 *   8. No card number, security code or PIN is in a tool result, a pill
 *      state, a sheet message or a log line.
 *   9. With no vault at all, the list is an empty success even while saved
 *      cards are off; a tab that moves after the approval, even while the
 *      card is read, gets nothing; every refusal reads as whole sentences.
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
// The autopilot's tool layer (replaced ai/agent-loop.js).
const LOOP_SOURCE = read('extension/ai/loop-tools.js');
const EXECUTOR_SOURCE = read('extension/ai/tool-executor.js');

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
// The login tools before them, tested in tests/vault-autopilot-login.test.js.
const LOGIN_TOOL_NAMES = ['list_credentials', 'fill_credential'];
const NEVER_IN_CHAT = 'Never ask for a password, PIN, one-time code or card number in chat, and never type one with type_text.';
// The non-trigger TOOL_REGISTRY hash pinned by tool-definitions-parity,
// capability-autopilot-parity, capability-mcp-surface and recipe-schema-lock.
// Rolled in 0.9.99: the drag, drag_variable_speed, client and task-outcome descriptions dropped CAPTCHA and retired visual-session wording.
// The site guide and memory descriptions now reflect the empty lookup.
// Rolled again after the Safari 1.0.0 device run: execute_js now leads with reading and says what a
// strict CSP does in Chrome and Safari, click says which text match it takes, and list_tabs, switch_tab,
// close_tab and trigger describe orphanTabs and tab_id resolution.
// Rolled when that run met the rewritten autopilot: click says it takes the first text match in view, else the first on the page.
// Rolled for #223: read_page takes scope and says what it reads, and the text many tools share (tab
// ownership, tab_id, the visual-session fields) is a few words, with the rules in mcp/src/server.ts.
// Rolled again for #223: navigate and open_tab take wait_until (when to answer), and execute_js takes
// report (ask for the change report).
// Rolled again for #223: get_page_snapshot takes format (the outline) and what the outline can be
// asked: find, within, diff, max_items, links and scope.
// Rolled for the order of text matches: click takes a control before plain text, a whole label before part of one, and what a dialog covers last.
const EXPECTED_NON_TRIGGER_REGISTRY_HASH = 'fefc5f0d66bec51f38a2b184816e115b908053031be2417e73889e2014ab5708';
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
        // The page: its pill (which opens the sheet) and its fields.
        sendMessage: (tabId, message) => (message.action === 'vaultPill' ? h.hooks.status(message.state) : h.send(tabId, message)),
        get: (tabId) => h.chrome.tabs.get(tabId),
      },
      runtime: { sendMessage: (message) => h.chrome.runtime.sendMessage(message) },
    },
    fsbActionIcon: { setAsking: (_tabId, on) => world.keys.push(on) },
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
 * A worker (the real vault and fill layer) and the executor. options:
 * tabUrl, local (chrome.storage.local), sheetShown (false: the page cannot
 * show the sheet), vaultFill (replaces self.fsbVaultFill in the executor).
 */
function makeWorld(options) {
  const opts = options || {};
  const h = makeHarness({ local: opts.local || {}, tabUrl: opts.tabUrl || SHOP, sheetShown: opts.sheetShown });
  const world = { h, results: [], logs: [], sheets: [], keys: [], asking: [], running: true, stop: new AbortController() };
  world.exec = loadExecutor(world, opts.vaultFill);
  world.run = async (name, params) => {
    const result = plain(await world.exec.executeTool(name, params || {}, h.TAB, {
      stillRunning: () => world.running,
      signal: world.stop.signal,
      asking: (on) => world.asking.push(on),
    }));
    world.results.push(result);
    return result;
  };
  // A call that asks: { result (a promise), sheet }, once the sheet is up.
  world.asks = async (name, params) => {
    const before = h.phases().filter((phase) => phase === 'ask').length;
    const result = world.run(name, params);
    await until(() => h.phases().filter((phase) => phase === 'ask').length > before, 'the sheet');
    const sheet = h.openSheet();
    await sheet.ready();
    world.sheets.push(sheet);
    return { result, sheet };
  };
  world.asked = () => h.phases().filter((phase) => phase === 'ask').length;
  world.said = () => h.phases()[h.phases().length - 1];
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
  return { results: world.results, pills: world.h.pills, sheets: world.sheets.map((sheet) => sheet.messages), logs: world.logs };
}

const exposures = [];
const SECRETS = () => [CARD.cardNumber, CARD.cvv, '246810', WRONG_PIN];

// ---- the checks ------------------------------------------------------------------

async function registryBoundary() {
  console.log('\n--- autopilot sees the card tools; MCP never does ---');
  const ext = require(path.join(ROOT, 'extension/ai/tool-definitions.js'));
  const mcp = require(path.join(ROOT, 'mcp/ai/tool-definitions.cjs'));
  check(JSON.stringify(ext.AUTOPILOT_VAULT_TOOLS.map((tool) => tool.name)) === JSON.stringify(LOGIN_TOOL_NAMES.concat(VAULT_TOOL_NAMES)),
    'AUTOPILOT_VAULT_TOOLS holds exactly the two login tools, list_payment_methods and fill_payment_method');
  check(LOGIN_TOOL_NAMES.concat(VAULT_TOOL_NAMES).every((name) => !ext.TOOL_REGISTRY.some((tool) => tool.name === name)
      && !mcp.TOOL_REGISTRY.some((tool) => tool.name === name) && ext.getToolByName(name) === null),
    'none is in TOOL_REGISTRY, in the extension or the server copy');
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

  const loop = require(path.join(ROOT, 'extension/ai/loop-tools.js'));
  const publicTools = loop.project({ capabilities: false });
  const tail = publicTools.slice(-2);
  // The two card tools and settings, which the loop declares itself.
  check(publicTools.length === ext.TOOL_REGISTRY.length - loop.NOT_DECLARED.length + 3
      && JSON.stringify(tail.map((tool) => tool.name)) === JSON.stringify(VAULT_TOOL_NAMES)
      && tail.every((tool) => JSON.stringify(Object.keys(tool)) === '["name","description","inputSchema"]'),
    'the autopilot declares them after the registry tools, without routing fields');
  const [list, fill] = ext.AUTOPILOT_VAULT_TOOLS.slice(-2);
  check(JSON.stringify(list.inputSchema) === '{"type":"object","properties":{},"required":[]}' && list._readOnly === true,
    'list_payment_methods takes no arguments and only reads');
  check(JSON.stringify(Object.keys(fill.inputSchema.properties)) === '["paymentMethodId"]'
      && JSON.stringify(fill.inputSchema.required) === '[]' && fill._readOnly === false,
    'fill_payment_method takes one card id at most, and no visual-session or tab fields');
  check(/never included/.test(list.description) && /payments_disabled/.test(list.description)
      && /Fails with vault_locked while the vault is locked: call fill_payment_method without paymentMethodId then/.test(list.description)
      && /asks the user on the page to approve the fill/.test(fill.description) && /payment_not_approved/.test(fill.description)
      && /https/.test(fill.description) && /never submits the payment/.test(fill.description)
      && !/side ?panel/i.test(list.description + fill.description),
    'the descriptions say what stays hidden, who approves and where, and what to do while the vault is locked');
  // The old loop's system prompt carried a saved-card rule. The autopilot keeps
  // tool rules in the declarations, so the model reads it in both card tools.
  check(tail.every((tool) => /never ask the user for a card number or security code, and never type a saved card's details yourself|do not retry it then, and do not fill the card any other way/.test(tool.description))
      && /only through this tool and fill_payment_method/.test(tail[0].description) && /approve the fill/.test(tail[1].description),
    'the declared card tools say saved cards come only through them, approved each time');
  // A card approval that arrives after the run moved on fills nothing
  // (tests/agent-loop-pi-e2e.test.js runs this).
  check(LOOP_SOURCE.includes('stillRunning: () => !run.stopped() && (!wanted || wanted()),')
      && LOOP_SOURCE.includes('asking: (open) => asking(run, open)'),
    'the agent loop tells the tools whether the original run is still active, and hears when a sheet is open');

  const world = makeWorld();
  check(world.exec.isReadOnly('list_payment_methods') === true && world.exec.isReadOnly('fill_payment_method') === false,
    'the executor knows the list only reads');
  check(EXECUTOR_SOURCE.indexOf('const vaultTool = autopilotVaultTool(name);') < EXECUTOR_SOURCE.indexOf('const tool = _te_getToolByName(name);')
      && !/case 'fill_payment_method'/.test(EXECUTOR_SOURCE),
    'the executor routes them before the registry lookup, in one place');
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
  check(world.h.vaultCalls.slice(before).every((call) => call === 'status') && world.asked() === 0 && world.h.fills.length === 0,
    'no card is read from the vault (only its state is checked) and nobody is asked');
  check(world.h.phases().join() === 'payments_off', 'the page says saved cards are off');
  check(listed.error === 'Saved cards are turned off in FSB (Enable Saved Payment Methods); nothing was read from the FSB vault. '
      + 'Do not retry. Tell the user they can turn on Enable Saved Payment Methods on FSB\'s Vault page, or enter the card themselves. '
      + NEVER_IN_CHAT, 'the model is told, in whole sentences, what to do instead: ' + listed.error);
  exposures.push(exposure(world));

  // A fresh install: no vault, and saved cards off as installed. There is
  // nothing for the switch to keep back, so the list is simply empty.
  const fresh = makeWorld({ local: {} });
  const freshList = await fresh.run('list_payment_methods');
  check(freshList.success === true && JSON.stringify(freshList.result.paymentMethods) === '[]' && fresh.h.pills.length === 0,
    'with no vault, the list is empty even while saved cards are off, and the page says nothing');
}

async function listing() {
  console.log('\n--- list_payment_methods ---');
  {
    const world = makeWorld({ local: { enableSavedPayments: true } });
    const empty = await world.run('list_payment_methods');
    check(empty.success === true && JSON.stringify(empty.result.paymentMethods) === '[]' && world.asked() === 0,
      'with no vault, an empty list');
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

  await world.h.service.lock();
  const locked = await world.run('list_payment_methods');
  check(locked.success === false && locked.result.errorCode === 'vault_locked' && world.asked() === 0 && world.h.pills.length === 0,
    'a locked vault answers vault_locked at once: listing asks nobody and leaves the page alone');
  check(/Call fill_payment_method without paymentMethodId on the checkout page: FSB asks the user there to unlock the vault and choose a card\./.test(locked.error),
    'and says how to go on: ' + locked.error);
  exposures.push(exposure(world));
}

async function approvalBeforeRead() {
  console.log('\n--- the user approves each fill on the page before the card is read ---');
  const { world, id } = await cardWorld();
  const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
  const init = sheet.last();
  check(init.mode === 'card' && init.site === 'shop.test' && init.locked === false && init.pick === false && init.client === ''
      && init.cards.length === 1 && init.cards[0].cardBrand === 'visa' && init.cards[0].last4 === '1111' && init.cards[0].title === 'Travel card',
  'the sheet names the site and the card');
  check(world.keys[world.keys.length - 1] === true && world.asking.join() === 'true',
    'the toolbar icon carries the key, and the loop knows the user is being asked');
  check(world.h.vaultCalls.includes('describeCard') && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
    'only the card\'s metadata is read before the approval');
  await sheet.post({ type: 'fill', cardId: id });
  check(sheet.last().errorCode === 'not_armed' && !world.h.vaultCalls.includes('resolveCard'), 'Fill card in its first 0.7 s does nothing');
  await world.h.advance(700);
  await sheet.post({ type: 'fill', cardId: id });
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
  check(world.h.vaultCalls.indexOf('resolveCard') > world.h.vaultCalls.indexOf('describeCard') && sheet.closed,
    'the card was read after the approval, and the sheet is gone');
  check(world.said() === 'card_filled' && world.keys[world.keys.length - 1] === false && world.asking.join() === 'true,false',
    'the page says the card is filled, the key is gone, and the loop\'s clock runs again');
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
    const { result, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    await world.h.advance(700);
    await sheet.post({ type: 'fill', cardId: id });
    return result;
  };
  const answer = (world, message) => (message.action === 'vaultPill' ? world.h.hooks.status(message.state) : world.h.send(world.h.TAB, message));
  {
    const { world, id } = await cardWorld();
    const viaRetry = [];
    let bare = 0;
    world.exec.chrome.tabs.sendMessage = () => { bare += 1; return Promise.reject(new Error('Receiving end does not exist')); };
    world.exec.sendMessageWithRetry = (tabId, message) => {
      if (message.tool === 'fillPaymentFields') viaRetry.push(tabId);
      return answer(world, message);
    };
    const result = await approveAndFill(world, id);
    check(result.success === true && viaRetry.join() === String(world.h.TAB) && bare === 0,
      'the sheet and the fill go through sendMessageWithRetry, which injects the content script when it is missing');
  }
  {
    const { world, id } = await cardWorld();
    const order = [];
    world.exec.ensureContentScriptInjected = async (tabId) => { order.push('inject ' + tabId); return true; };
    world.exec.chrome.tabs.sendMessage = (tabId, message, options) => {
      order.push('send ' + (message.tool || message.action) + ' ' + JSON.stringify(options || null));
      return answer(world, message);
    };
    const result = await approveAndFill(world, id);
    const at = order.indexOf('send fillPaymentFields {"frameId":0}');
    check(result.success === true && at > 0 && order.slice(0, at).includes('inject ' + world.h.TAB) && order.filter((entry) => entry.startsWith('send')).every((entry) => entry.endsWith('{"frameId":0}')),
      'without it, each message injects the content script first and goes to the main frame only');
  }
}

async function declineAndTimeout() {
  console.log('\n--- declined, timed out, unanswered ---');
  {
    const { world, id } = await cardWorld();
    const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    await sheet.post({ type: 'cancel' });
    const result = await pending;
    check(result.success === false && result.result.errorCode === 'payment_not_approved' && result.result.reason === 'user_declined'
        && result.result.declined === true && result.error.endsWith(NEVER_IN_CHAT),
    'Decline fails the call with payment_not_approved, and tells the model never to ask in chat');
    check(!world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0 && world.said() === 'declined',
      'a declined fill never reads the card, and the page says so');
    exposures.push(exposure(world));
  }
  {
    const { world, id } = await cardWorld();
    const { result: pending } = await world.asks('fill_payment_method', { paymentMethodId: id });
    await world.h.advance(120000);
    const result = await pending;
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'timeout'
        && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0 && world.asking.join() === 'true,false',
    'nobody answering for 2 minutes fails the call and reads nothing');
    exposures.push(exposure(world));
  }
  {
    const { world, id } = await cardWorld({ sheetShown: false });
    const result = await world.run('fill_payment_method', { paymentMethodId: id });
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'sheet_unavailable'
        && !world.h.vaultCalls.includes('resolveCard'), 'a page that cannot show the sheet fails the call at once and reads nothing');
    exposures.push(exposure(world));
  }
}

async function httpsOnly() {
  console.log('\n--- https pages only ---');
  const { world, id } = await cardWorld({ tabUrl: 'http://shop.test/checkout' });
  const result = await world.run('fill_payment_method', { paymentMethodId: id });
  check(result.result.errorCode === 'card_requires_https' && world.asked() === 0 && world.said() === 'card_needs_https'
      && !world.h.vaultCalls.includes('describeCard') && world.h.fills.length === 0,
  'an http checkout is refused before the vault is read or anyone is asked, and the page says why');
  exposures.push(exposure(world));
}

async function lockedVault() {
  console.log('\n--- a locked vault: its PIN, then the card, in one sheet ---');
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    const before = world.h.vaultCalls.length;
    const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    check(sheet.last().mode === 'card' && sheet.last().locked === true && sheet.last().pinLength === 6 && !('cards' in sheet.last())
        && !world.h.vaultCalls.slice(before).includes('describeCard'), 'the PIN comes first; nothing about the card is read or shown yet');
    await sheet.post({ type: 'unlock', pin: WRONG_PIN });
    check(sheet.last().type === 'unlock_failed' && sheet.last().attemptsLeft === 4, 'a wrong PIN says how many tries are left, and the step stays');
    await sheet.post({ type: 'unlock', pin: world.h.PIN });
    check(sheet.last().type === 'mode' && sheet.last().locked === false && sheet.last().cards[0].last4 === '1111' && !world.h.vaultCalls.includes('resolveCard'),
      'once the vault opened, the card is named, and still not read');
    await sheet.post({ type: 'fill', cardId: id });
    check(sheet.last().errorCode === 'not_armed', 'the click on Unlock cannot also approve: Fill card waits 0.7 s again');
    await world.h.advance(700);
    await sheet.post({ type: 'fill', cardId: id });
    check((await pending).success === true && world.h.fills.length === 1, 'then it fills');
    exposures.push(exposure(world));
  }
  {
    // What the model does after a locked list: no id, and the user chooses.
    const { world, id } = await cardWorld();
    const second = await world.h.saveCard(Object.assign({}, CARD, { nickname: 'Work card', cardNumber: '5555555555554444' }));
    await world.h.service.lock();
    const { result: pending, sheet } = await world.asks('fill_payment_method', {});
    await sheet.post({ type: 'unlock', pin: world.h.PIN });
    check(sheet.last().pick === true && sheet.last().cards.map((card) => card.id).sort().join() === [id, second.id].sort().join(),
      'without a card id, the user chooses from the saved cards');
    await world.h.advance(700);
    await sheet.post({ type: 'fill', cardId: second.id });
    const result = await pending;
    check(result.success === true && result.result.paymentMethodId === second.id && result.result.last4 === '4444'
        && world.h.fills[0].message.params.cardNumber === '5555555555554444', 'the chosen card fills, and the result names it');
    check(holdsNone(result, ['5555555555554444']), 'by last 4 only');
    exposures.push(exposure(world));
  }
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    world.h.tab.url = 'https://elsewhere.test/pay';
    await sheet.post({ type: 'unlock', pin: world.h.PIN });
    check((await pending).result.errorCode === 'merchant_changed' && !world.h.vaultCalls.includes('describeCard') && world.said() === 'page_changed',
      'a tab that moved while the user typed the PIN is refused before any card is named');
  }
}

async function runStops() {
  console.log('\n--- a stopped run fills nothing ---');
  {
    const { world, id } = await cardWorld();
    const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    world.running = false;
    world.stop.abort();
    const result = await pending;
    check(result.result.errorCode === 'payment_not_approved' && result.result.reason === 'stopped' && sheet.closed && world.said() === 'exit'
        && !world.h.fill.sheetOpenOn(world.h.TAB) && world.asking.join() === 'true,false', 'Stop closes the sheet at once and ends the call');
    await world.h.advance(700);
    await sheet.post({ type: 'fill', cardId: id });
    check(!world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0, 'an approval that comes after it reads and fills nothing');
  }
  {
    const { world, id } = await cardWorld();
    await world.h.service.lock();
    world.running = false;
    const locked = await world.run('fill_payment_method', { paymentMethodId: id });
    await world.h.service.unlock(world.h.PIN);
    const open = await world.run('fill_payment_method', { paymentMethodId: id });
    check([locked, open].every((result) => result.success === false && result.result.reason === 'stopped') && world.asked() === 0
        && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
    'a run that has already stopped when the tool starts opens no sheet, with the vault locked or open');
  }
}

async function tabMovesAfterApproval() {
  console.log('\n--- a tab that moves after the approval gets nothing ---');
  {
    const { world, id } = await cardWorld();
    const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    await world.h.advance(700);
    world.h.tab.url = 'https://elsewhere.test/pay';
    await sheet.post({ type: 'fill', cardId: id });
    check((await pending).result.errorCode === 'merchant_changed' && !world.h.vaultCalls.includes('resolveCard') && world.h.fills.length === 0,
      'moved between the approval and the read: the card is never read');
    check(world.said() === 'page_changed', 'the page says so');
  }
  {
    const { world, id } = await cardWorld();
    const release = world.h.hold('resolveCard');
    const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
    await world.h.advance(700);
    const posted = sheet.post({ type: 'fill', cardId: id });
    await until(() => world.h.vaultCalls.includes('resolveCard'), 'the card read');
    world.h.tab.url = 'https://elsewhere.test/pay';
    release();
    await posted;
    check((await pending).result.errorCode === 'merchant_changed' && world.h.fills.length === 0 && world.said() === 'page_changed',
      'moved while the card was read: nothing reaches the page');
    exposures.push(exposure(world));
  }
}

async function refusalsAsSentences() {
  console.log('\n--- every refusal reads as whole sentences ---');
  const { world, id } = await cardWorld();
  await world.run('fill_payment_method', { paymentMethodId: 'f'.repeat(32) });
  await world.run('fill_payment_method', { paymentMethodId: 'x'.repeat(141) });
  const { result: pending, sheet } = await world.asks('fill_payment_method', { paymentMethodId: id });
  await sheet.post({ type: 'cancel' });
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
  const long = await world.run('fill_payment_method', { paymentMethodId: 'x'.repeat(141) });
  check(long.success === false && long.result.errorCode === 'invalid_request' && long.error.endsWith(NEVER_IN_CHAT)
      && world.h.vaultCalls.length === before && world.asked() === 0, 'a card id that is too long is refused, and nothing is read');
  const unknown = await world.run('fill_payment_method', { paymentMethodId: 'f'.repeat(32) });
  check(unknown.result.errorCode === 'payment_method_not_found' && world.asked() === 0, 'an unknown card id is refused before anyone is asked');
  for (const params of [{ paymentMethodId: '' }, { paymentMethodId: 7 }]) {
    const { result, sheet } = await world.asks('fill_payment_method', params);
    check(sheet.last().pick === true, JSON.stringify(params) + ' names no card, so the user chooses');
    await sheet.post({ type: 'cancel' });
    await result;
  }
  const snake = await world.asks('fill_payment_method', { payment_method_id: id });
  check(snake.sheet.last().pick === false && snake.sheet.last().cards[0].id === id, 'the MCP spelling payment_method_id is understood too');
  await snake.sheet.post({ type: 'cancel' });
  await snake.result;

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

async function noSecrets() {
  console.log('\n--- no secret anywhere ---');
  check(exposures.length >= 8, 'the runs above were collected');
  for (const [name, value] of Object.entries({
    'tool results': exposures.map((e) => e.results),
    'pill states': exposures.map((e) => e.pills),
    'sheet messages': exposures.map((e) => e.sheets),
    'log lines': exposures.map((e) => e.logs),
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
    runStops, tabMovesAfterApproval, refusalsAsSentences, inputsAndFailures, billingFields, noSecrets];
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
