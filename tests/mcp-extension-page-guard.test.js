'use strict';

/**
 * MCP agents and FSB's own autopilot automate web pages, never an extension's
 * own pages. With FSB's Control Panel open in an agent tab, a click_at used to
 * toggle its controls, which would change settings (or grant capability
 * consent) around the rules of the settings tool. This suite pins the guards:
 *
 * 1. extension/ws/mcp-tool-dispatcher.js: navigate and open_tab refuse a URL
 *    that resolves to an extension page (relative URLs resolve against the
 *    extension's own origin, as chrome.tabs.update does), and switch_tab
 *    refuses to claim a tab that shows one.
 * 2. extension/background/cdp-tools.js executeCDPToolDirectUnlocked: native input,
 *    typing and capture refuse a tab whose page is an extension page, whoever
 *    asks (MCP or autopilot).
 * 3. Both hold beside the vault sheet guard (fsbVaultFill.sheetGuard). FSB's
 *    credential sheet is an extension frame inside a web tab, not an
 *    extension tab, so the sheet guard protects that tab and the
 *    extension-page guard still refuses extension pages while a sheet asks.
 * 4. extension/ai/tool-executor.js: the autopilot's navigate, open_tab and
 *    switch_tab refuse the same addresses by the same check and in the same
 *    words, and its go_back and go_forward say where they led. A task whose
 *    tab shows such a page can leave it.
 * 5. extension/background/cdp-tools.js executeUploadFile: no file goes into an
 *    extension page's file input, whoever asks, in Chrome and in Safari.
 *
 * Node 20-safe: fake chrome only; no ports, no global WebSocket.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed += 1; console.log('  PASS:', msg); } else { failed += 1; console.error('  FAIL:', msg); }
}

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const BASE = `chrome-extension://${EXTENSION_ID}/`;
const tabs = new Map();
const calls = { update: [], create: [], bind: [] };

global.chrome = {
  runtime: { id: EXTENSION_ID, getURL: (rel) => BASE + String(rel || '') },
  tabs: {
    async get(tabId) {
      if (!tabs.has(tabId)) throw new Error('No tab with id: ' + tabId);
      return { ...tabs.get(tabId) };
    },
    async update(tabId, props) {
      calls.update.push({ tabId, props });
      const tab = { ...(tabs.get(tabId) || { id: tabId }), ...props };
      tabs.set(tabId, tab);
      return { ...tab };
    },
    async create(props) {
      calls.create.push(props);
      const tab = { id: 500 + calls.create.length, url: props.url, active: !!props.active, windowId: 1 };
      tabs.set(tab.id, tab);
      return { ...tab };
    },
    async query() { return [...tabs.values()].filter((tab) => tab.active); },
    async remove() {}
  },
  storage: {
    local: { async get() { return {}; }, async set() {}, async remove() {} },
    session: { async get() { return {}; }, async set() {}, async remove() {} },
    onChanged: { addListener() {} }
  },
  webNavigation: { onCommitted: { addListener() {}, removeListener() {} } }
};
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
global.fsbAgentRegistryInstance = {
  hasAgent: () => true,
  getAgentTabs: () => [],
  getOwner: () => null,
  async bindTab(agentId, tabId) { calls.bind.push({ agentId, tabId }); return { agentId, tabId, ownershipToken: 'tok' }; },
  isOwnedBy: () => true,
  stampAgentNavigation() {}
};

const dispatcher = require(path.join(__dirname, '..', 'extension', 'ws', 'mcp-tool-dispatcher.js'));
const isTarget = dispatcher.isMcpExtensionPageTarget;

// The dispatcher, the autopilot's executor and the upload helper in one scope,
// in the order the worker loads them: that is how the executor reaches the
// dispatcher's check. The browser under them is a fake with these tabs, each
// { url, pendingUrl, history, at }.
const PANEL = `${BASE}ui/control_panel.html`;
const WEB = 'https://example.com/';
function worker(shown, globals = {}) {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', 'extension', rel), 'utf8');
  const open = new Map(Object.entries(shown).map(([id, tab]) => [Number(id), { id: Number(id), index: 0, windowId: 1, ...tab }]));
  const did = { update: [], create: [], focus: [], attach: 0, cdp: [], sent: [], audit: [] };
  const step = (by) => async (tabId) => {
    const tab = open.get(tabId);
    if (!tab.history || !tab.history[tab.at + by]) throw new Error('Cannot find a next page in history.');
    tab.at += by;
    tab.url = tab.history[tab.at];
  };
  const context = {
    console, URL,
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout,
    automationLogger: { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} },
    keyboardEmulator: null,
    FsbAuditLog: { append: (record) => { did.audit.push(record); } },
    chrome: {
      runtime: { id: EXTENSION_ID, getURL: (rel) => BASE + String(rel || ''), onMessage: { addListener() {} } },
      storage: { local: { async get() { return {}; } }, onChanged: { addListener() {} } },
      windows: { async update(id) { did.focus.push(id); } },
      tabs: {
        async get(tabId) {
          if (!open.has(tabId)) throw new Error('No tab with id: ' + tabId);
          return { ...open.get(tabId) };
        },
        async update(tabId, props) { did.update.push({ tabId, ...props }); Object.assign(open.get(tabId), props); return { ...open.get(tabId) }; },
        async create(props) { did.create.push({ ...props }); return { id: 900, ...props }; },
        async query() { return []; },
        async sendMessage(tabId, message) { did.sent.push({ tabId, message }); return { success: true }; },
        goBack: step(-1),
        goForward: step(1)
      },
      scripting: { async executeScript() { return [{ result: null }]; } },
      debugger: {
        async attach() { did.attach += 1; },
        async detach() {},
        async sendCommand(_target, method) {
          did.cdp.push(method);
          if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
          if (method === 'DOM.querySelector') return { nodeId: 2 };
          if (method === 'DOM.describeNode') return { node: { nodeName: 'INPUT', attributes: ['type', 'file'] } };
          return {};
        }
      }
    },
    ...globals
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  const source = readWorkerSource();
  const cut = (from, to) => {
    const at = source.indexOf(from);
    const until = source.indexOf(to, at);
    if (at < 0 || until <= at) throw new Error('not found in background.js: ' + from);
    return source.slice(at, until);
  };
  for (const rel of ['ai/tool-definitions.js', 'ws/mcp-tool-dispatcher.js', 'ai/tool-executor.js', 'utils/upload-path-denylist.js']) {
    vm.runInContext(read(rel), context, { filename: 'extension/' + rel });
  }
  vm.runInContext(cut('function isCdpDebuggerContention(', 'async function runLegacyCdpMessageWithLease(')
    + cut('async function executeUploadFile(', '/**\n * Direct CDP tool dispatcher'), context, { filename: 'cdp-tools-slice.js' });
  // Results of the other realm, as plain objects of this one.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  return {
    did,
    tab: (tabId) => open.get(tabId),
    autopilot: async (tool, params, tabId) => plain(await context.executeTool(tool, params, tabId)),
    mcp: async (tool, params) => plain(await context.dispatchMcpToolRoute({ tool, params: { agentId: 'legacy:popup', ...params }, payload: {} }))
  };
}

async function autopilotTabs() {
  console.log('\n--- the autopilot goes to no extension page either ---');
  const { error: words } = await dispatcher.dispatchMcpToolRoute({ tool: 'navigate', params: { url: PANEL, agentId: 'agent_guard', tabId: 7 }, payload: {} });
  const refused = (result) => result.success === false && result.hadEffect === false && result.error === words
    && result.result && result.result.errorCode === 'restricted_active_tab';
  for (const url of [PANEL, `${PANEL}#advanced`, 'ui/control_panel.html', '/ui/onboarding.html', 'example.com',
    'CHROME-EXTENSION://' + EXTENSION_ID + '/ui/control_panel.html', 'chrome-extension://otherextensionidotherextensionid/popup.html',
    'safari-web-extension://installation-uuid/ui/control_panel.html', '\u00a0https://x/../../../ui/control_panel.html']) {
    const { did, autopilot } = worker({ 1: { url: WEB } });
    const nav = await autopilot('navigate', { url }, 1);
    check(refused(nav) && did.update.length === 0, `the autopilot's navigate(${JSON.stringify(url)}) is refused in MCP's words, and the tab stays`);
    const opened = await autopilot('open_tab', { url, active: true }, 1);
    check(refused(opened) && did.create.length === 0, `the autopilot's open_tab(${JSON.stringify(url)}) is refused in MCP's words, and no tab opens`);
  }
  const web = worker({ 1: { url: WEB } });
  for (const url of ['https://example.org/a', 'http://localhost:3000/', 'file:///tmp/a.html', 'about:blank']) {
    web.did.update.length = 0; web.did.create.length = 0;
    const nav = await web.autopilot('navigate', { url }, 1);
    check(nav.success === true && web.did.update.length === 1 && web.did.update[0].url === url, `its navigate still opens ${url}`);
    const opened = await web.autopilot('open_tab', { url }, 1);
    check(opened.success === true && web.did.create.length === 1 && web.did.create[0].url === url, `and its open_tab opens ${url}`);
  }
  web.did.create.length = 0;
  const blank = await web.autopilot('open_tab', {}, 1);
  check(blank.success === true && web.did.create.length === 1 && web.did.create[0].url === 'about:blank', 'its open_tab without an address still opens about:blank');

  for (const [name, tab] of [['shows the Control Panel', { url: PANEL }], ['is on its way there', { url: WEB, pendingUrl: PANEL }], ['starts with it', { url: '', pendingUrl: PANEL }]]) {
    const { did, autopilot } = worker({ 1: { url: WEB }, 2: tab });
    const sw = await autopilot('switch_tab', { tabId: 2, active: true }, 1);
    check(refused(sw) && did.update.length === 0 && did.focus.length === 0, `its switch_tab to a tab that ${name} is refused, and nothing comes forward`);
  }
  const other = worker({ 1: { url: WEB }, 2: { url: 'https://example.org/' } });
  const sw = await other.autopilot('switch_tab', { tabId: 2, active: true }, 1);
  check(sw.success === true && sw.result.tabId === 2 && other.did.update.length === 1, 'its switch_tab to a web page still works');

  // The user had the Control Panel in this tab before or after the page.
  for (const [tool, history, at] of [['go_back', [PANEL, WEB], 1], ['go_forward', [WEB, PANEL], 0]]) {
    const { tab, autopilot } = worker({ 1: { url: WEB, history, at } });
    const step = await autopilot(tool, {}, 1);
    check(step.success === false && step.error === words && step.result.errorCode === 'restricted_active_tab' && step.hadEffect === true && tab(1).url === PANEL,
      `its ${tool} onto the Control Panel is no success, and says that the tab moved`);
  }
  const past = worker({ 1: { url: WEB, history: ['https://example.org/', WEB], at: 1 } });
  const back = await past.autopilot('go_back', {}, 1);
  check(back.success === true && back.result.direction === 'back' && past.tab(1).url === 'https://example.org/', 'its go_back between web pages still works');

  console.log('\n--- a task that begins on the Control Panel can leave it ---');
  const begin = () => worker({ 1: { url: PANEL, history: [WEB, PANEL, WEB], at: 1 }, 2: { url: WEB } });
  for (const [tool, params, left] of [
    ['navigate', { url: WEB }, (did) => did.update.length === 1 && did.update[0].tabId === 1 && did.update[0].url === WEB],
    ['open_tab', { url: WEB }, (did) => did.create.length === 1 && did.create[0].url === WEB],
    ['switch_tab', { tabId: 2, active: true }, (did) => did.update.length === 1 && did.update[0].tabId === 2],
    ['go_back', {}, (_did, tab) => tab(1).url === WEB],
    ['go_forward', {}, (_did, tab) => tab(1).url === WEB]
  ]) {
    const { did, tab, autopilot } = begin();
    const result = await autopilot(tool, params, 1);
    check(result.success === true && left(did, tab), `${tool} leaves it (got ${result.error})`);
  }
}

async function uploads() {
  console.log('\n--- no file goes into an extension page ---');
  const FILE = { selector: 'input[type=file]', file_path: '/tmp/report.pdf' };
  const untouched = (did) => did.attach === 0 && did.cdp.length === 0 && did.sent.length === 0;
  const tabs = { 1: { url: PANEL }, 2: { url: WEB, pendingUrl: PANEL }, 3: { url: WEB } };
  for (const [tabId, where] of [[1, 'on the Control Panel'], [2, 'in a tab on its way there']]) {
    const own = worker(tabs);
    const autopilot = await own.autopilot('upload_file', FILE, tabId);
    check(autopilot.success === false && autopilot.result && autopilot.result.errorCode === 'restricted_active_tab' && /settings tool/.test(autopilot.error) && untouched(own.did),
      `the autopilot's upload_file ${where} is refused before the debugger attaches (got ${autopilot.error})`);
    // The Control Panel lists the audited origins as sites.
    check(own.did.audit.length === 0, 'and FSB does not turn up in its own list of sites');
    const agent = worker(tabs);
    const mcp = await agent.mcp('upload_file', { ...FILE, tabId });
    check(mcp.success === false && mcp.errorCode === 'restricted_active_tab' && untouched(agent.did),
      `MCP's upload_file ${where} is refused with the same code (got ${mcp.errorCode})`);
  }
  for (const [who, call] of [['the autopilot', (w) => w.autopilot('upload_file', FILE, 3)], ['MCP', (w) => w.mcp('upload_file', { ...FILE, tabId: 3 })]]) {
    const w = worker(tabs);
    const result = await call(w);
    check(result.success === true && w.did.cdp.includes('DOM.setFileInputFiles') && w.did.audit.length === 1, `${who}'s upload_file on a web page still sets the file`);
  }

  // Safari has no debugger: the app reads the file and a content script sets it.
  let reads = 0;
  const safari = () => worker({ 1: { url: 'safari-web-extension://installation-uuid/ui/control_panel.html' }, 3: { url: WEB } }, {
    FsbPlatform: { id: 'safari', caps: { cdp: false, trustedInput: false } },
    FsbNativeFileReader: { async readFile() { reads += 1; return { ok: true, name: 'report.pdf', mime: 'application/pdf', size: 1, dataB64: 'QQ==' }; } },
    ensureContentScriptInjected: async () => true
  });
  const panel = safari();
  const refused = await panel.autopilot('upload_file', FILE, 1);
  check(refused.success === false && refused.result && refused.result.pageType === 'Safari extension page' && reads === 0 && untouched(panel.did),
    'in Safari the file is not even read for an extension page');
  const page = safari();
  const set = await page.autopilot('upload_file', FILE, 3);
  check(set.success === true && reads === 1 && page.did.sent.length === 1, 'and still reaches a web page');
}

async function run() {
  console.log('\n--- which targets count as extension pages ---');
  check(typeof isTarget === 'function', 'the dispatcher exports isMcpExtensionPageTarget for tests');
  for (const url of [
    `${BASE}ui/control_panel.html`,
    `${BASE}ui/control_panel.html#advanced`,
    'safari-web-extension://installation-uuid/ui/control_panel.html',
    'CHROME-EXTENSION://' + EXTENSION_ID + '/ui/options.html',
    '  chrome-extension://otherextensionidotherextensionid/popup.html',
    'ui/control_panel.html',
    '/ui/sidepanel.html',
    './ui/onboarding.html',
    'example.com',
    // trim() strips these Unicode spaces, the URL parser and Chrome do not:
    // with no scheme left, Chrome opens them against the extension's root.
    ' https://x/../../../ui/control_panel.html',
    '﻿https://x/../ui/control_panel.html',
    '　https://example.com/'
  ]) {
    check(isTarget(url) === true, `${JSON.stringify(url)} is an extension page target`);
  }
  // A blank URL names no page; resolved against the base it would read as
  // the extension's own root.
  for (const url of ['https://example.com', '  https://example.com/a  ', '\thttps://example.com/\n', 'http://localhost:3000/a', 'about:blank', 'file:///tmp/a.html', '', '   ', undefined, null, 42]) {
    check(isTarget(url) === false, `${JSON.stringify(url)} is not an extension page target`);
  }

  console.log('\n--- navigate and open_tab refuse an extension page ---');
  for (const url of [`${BASE}ui/control_panel.html#advanced`, 'ui/control_panel.html']) {
    calls.update.length = 0; calls.create.length = 0;
    const nav = await dispatcher.dispatchMcpToolRoute({ tool: 'navigate', params: { url, agentId: 'agent_guard', tabId: 7 }, payload: {} });
    check(nav && nav.success === false && nav.errorCode === 'restricted_active_tab' && nav.pageType === 'Chrome extension page',
      `navigate(${JSON.stringify(url)}) is refused as a restricted extension page (got ${nav && nav.errorCode})`);
    check(calls.update.length === 0 && calls.create.length === 0, `navigate(${JSON.stringify(url)}) touches no tab`);
    check(typeof nav.error === 'string' && nav.error.includes('settings tool'), 'the refusal points at the settings tool');
    const open = await dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { url, agentId: 'agent_guard' }, payload: {} });
    check(open && open.success === false && open.errorCode === 'restricted_active_tab',
      `open_tab(${JSON.stringify(url)}) is refused (got ${open && open.errorCode})`);
    check(calls.create.length === 0, `open_tab(${JSON.stringify(url)}) opens no tab`);
  }
  calls.create.length = 0;
  const web = await dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { url: 'https://example.com', agentId: 'agent_guard' }, payload: {} });
  check(calls.create.length === 1 && !(web && web.errorCode === 'restricted_active_tab'), 'open_tab of a web page still opens it');
  calls.create.length = 0;
  const blank = await dispatcher.dispatchMcpToolRoute({ tool: 'open_tab', params: { url: '', agentId: 'agent_guard' }, payload: {} });
  check(calls.create.length === 1 && calls.create[0].url === 'about:blank' && !(blank && blank.errorCode === 'restricted_active_tab'),
    'open_tab with an empty url still opens about:blank');

  console.log('\n--- switch_tab never claims a tab that shows an extension page ---');
  tabs.set(9, { id: 9, url: `${BASE}ui/control_panel.html`, active: false, windowId: 1 });
  tabs.set(10, { id: 10, url: 'https://example.com/a', pendingUrl: `${BASE}ui/options.html`, active: false, windowId: 1 });
  for (const tabId of [9, 10]) {
    calls.bind.length = 0;
    const sw = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId, agentId: 'agent_guard', active: true }, payload: {} });
    check(sw && sw.success === false && sw.errorCode === 'restricted_active_tab', `switch_tab(${tabId}) is refused (got ${sw && sw.errorCode})`);
    check(calls.bind.length === 0, `switch_tab(${tabId}) claims nothing`);
  }
  // Before its first commit a tab reports url '' beside its pendingUrl.
  tabs.set(11, { id: 11, url: '', pendingUrl: 'https://example.com/', active: false, windowId: 1 });
  calls.bind.length = 0;
  const loading = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: 11, agentId: 'agent_guard' }, payload: {} });
  check(!(loading && loading.errorCode === 'restricted_active_tab') && calls.bind.length === 1,
    `switch_tab to a web tab that has not committed yet claims it (got ${loading && loading.errorCode})`);
  tabs.set(12, { id: 12, url: '', pendingUrl: `${BASE}ui/control_panel.html`, active: false, windowId: 1 });
  calls.bind.length = 0;
  const loadingPanel = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: 12, agentId: 'agent_guard' }, payload: {} });
  check(loadingPanel && loadingPanel.errorCode === 'restricted_active_tab' && calls.bind.length === 0,
    'switch_tab to a tab still loading the Control Panel is refused');

  console.log('\n--- the CDP executor refuses an extension page for every caller ---');
  const background = readWorkerSource();
  const start = background.indexOf('async function executeCDPToolDirectUnlocked(');
  const end = background.indexOf('\nasync function handleMonacoEditorInsert', start);
  check(start !== -1 && end > start, 'executeCDPToolDirectUnlocked is found in background.js');
  let attached = 0;
  const shownUrl = new Map([[21, `${BASE}ui/control_panel.html`], [22, 'https://example.com/form'], [23, 'https://example.com/']]);
  const pendingUrl = new Map([[23, `chrome-extension://${EXTENSION_ID}/ui/options.html`]]);
  const context = {
    requireForegroundNativeInput: async () => {},
    attachFsbDebugger: async () => { attached += 1; throw new Error('attached'); },
    automationLogger: { logActionExecution() {}, debug() {} },
    cdpFailureResult: (error) => ({ success: false, error: error.message }),
    globalThis: {},
    chrome: {
      tabs: { get: async (tabId) => ({ id: tabId, url: shownUrl.get(tabId), pendingUrl: pendingUrl.get(tabId) }) },
      debugger: { detach: async () => {}, sendCommand: async () => {} }
    }
  };
  // The check stands apart from the handler: file uploads use it too.
  const pageCheck = background.indexOf('function extensionPageInTab(');
  check(pageCheck !== -1, 'extensionPageInTab is found in background.js');
  const execute = vm.runInNewContext(`${background.slice(pageCheck, background.indexOf('\n}', pageCheck) + 2)}\n`
    + `${background.slice(start, end)}\nexecuteCDPToolDirectUnlocked`, context);
  for (const [verb, params] of [['cdpClickAt', { x: 10, y: 10 }], ['cdpInsertText', { text: 'x' }], ['cdpScrollAt', { x: 1, y: 1, deltaY: 100 }]]) {
    attached = 0;
    const refused = await execute({ tool: verb, params }, 21);
    check(refused && refused.success === false && refused.errorCode === 'restricted_active_tab' && attached === 0,
      `${verb} on the Control Panel is refused before the debugger attaches`);
  }
  attached = 0;
  const pending = await execute({ tool: 'cdpClickAt', params: { x: 1, y: 1 } }, 23);
  check(pending && pending.errorCode === 'restricted_active_tab' && attached === 0, 'a tab navigating to an extension page is refused too');
  attached = 0;
  const allowed = await execute({ tool: 'cdpClickAt', params: { x: 1, y: 1 } }, 22);
  check(attached === 1 && !(allowed && allowed.errorCode === 'restricted_active_tab'), 'a click on a web page still reaches the debugger');

  console.log('\n--- the vault sheet guard and the extension-page guard both hold ---');
  // Tab 30 is a web page where FSB's credential sheet asks the user: refused
  // as vault-fill.js refuses while a sheet asks (tools that act, and
  // capture_screenshot). Every other tab is free.
  const SHEET_TAB = 30;
  tabs.set(SHEET_TAB, { id: SHEET_TAB, url: 'https://shop.example/login', active: false, windowId: 1 });
  shownUrl.set(SHEET_TAB, 'https://shop.example/login');
  const guarded = [];
  global.fsbVaultFill = {
    sheetGuard(tabId, tool, readOnly) {
      guarded.push({ tabId, tool });
      if (tabId !== SHEET_TAB || (readOnly === true && tool !== 'capture_screenshot')) return null;
      return { success: false, errorCode: 'vault_sheet_open', error: 'FSB is asking the user something on this tab (its vault sheet); ' + tool + ' waits until they answer' };
    }
  };
  global.FsbScreenshotCapture = { capture: async () => ({ success: true, dataUrl: 'data:image/png;base64,' }) };
  global.resolveAgentTabOrError = async (agentId, payload) => ({ success: true, tabId: payload.tabId, skipGate: true });
  const shot = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capture-screenshot', payload: { agentId: 'agent_guard', tabId: SHEET_TAB } });
  check(shot && shot.errorCode === 'vault_sheet_open', `capture_screenshot of the tab where the sheet asks is refused by the sheet guard (got ${shot && shot.errorCode})`);
  calls.update.length = 0;
  const navAway = await dispatcher.dispatchMcpToolRoute({ tool: 'navigate', params: { url: 'ui/control_panel.html', agentId: 'agent_guard', tabId: SHEET_TAB }, payload: {} });
  check(navAway && navAway.errorCode === 'restricted_active_tab' && calls.update.length === 0,
    'navigate from that tab to the Control Panel is still refused as an extension page');
  calls.bind.length = 0;
  const claim = await dispatcher.dispatchMcpToolRoute({ tool: 'switch_tab', params: { tabId: 9, agentId: 'agent_guard', active: true }, payload: {} });
  check(claim && claim.errorCode === 'restricted_active_tab' && calls.bind.length === 0,
    'switch_tab to the Control Panel is still refused while a sheet asks elsewhere');
  guarded.length = 0;
  const otherShot = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capture-screenshot', payload: { agentId: 'agent_guard', tabId: 22 } });
  check(otherShot && otherShot.errorCode !== 'vault_sheet_open' && guarded.some((entry) => entry.tabId === 22),
    'the sheet guard is asked about another web tab and leaves it alone');
  attached = 0;
  const underSheet = await execute({ tool: 'cdpClickAt', params: { x: 1, y: 1 } }, SHEET_TAB);
  check(attached === 1 && !(underSheet && underSheet.errorCode === 'restricted_active_tab'),
    'the CDP executor judges the tab by its web URL, not the sheet frame in it, so the sheet guard upstream is that tab\'s protection');
  delete global.fsbVaultFill;
  delete global.FsbScreenshotCapture;
  delete global.resolveAgentTabOrError;

  await autopilotTabs();
  await uploads();

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => { console.error(error); process.exit(1); });
