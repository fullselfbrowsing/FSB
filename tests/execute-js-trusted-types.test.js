/**
 * execute_js on pages that enforce Trusted Types.
 *
 * execute_js runs the caller's code with new Function(code) in the page's MAIN
 * world. Under require-trusted-types-for 'script' (YouTube, among others) a
 * plain string is refused: "Refused to evaluate a string as JavaScript because
 * this document requires a 'Trusted Type' assignment." The page function now
 * routes the code through a Trusted Types policy it creates once per page.
 *
 * Real enforcement only exists in a browser; this was run in WebKit (Safari
 * 26.5's engine) with a YouTube-style header and with trusted-types 'none'.
 * Here the same function, fsbRunGuardedPageScript from
 * extension/ai/tool-executor.js, is run in a VM with a fake trustedTypes and
 * stand-ins for the page's own classes, to lock the wiring:
 *   1. without trustedTypes the plain path is unchanged;
 *   2. the policy is named fsb-execute-js, created once, and handed the code;
 *   3. a policy the page refuses falls back to the plain string;
 *   4. a Trusted Types refusal carries a hint saying why;
 *   5. only a compile the page's policy refused is marked blockedByPolicy,
 *      never code that already ran;
 *   6. Chrome's debugger path (background.js) keeps the page function's
 *      results, limits the run to 10 s and hands the session back;
 *   7. only an agent's own non-incognito Chrome tab takes that path; Safari
 *      and other tabs get EXECUTE_JS_BLOCKED_BY_CSP with the tools to use;
 *   8. what the code tried on a disabled control is reported on both paths;
 *   9. a failure names its kind in errorCode (the script's own error, a page
 *      that cannot run one, a restricted page, no result) and the text the
 *      agent reads stays as it was.
 *
 * Run: node tests/execute-js-trusted-types.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function passAssertEqual(a, b, msg) { passAssert(a === b, msg + ' (got ' + JSON.stringify(a) + ')'); }

const { fsbRunGuardedPageScript, blockedPageScriptResult } = require('../extension/ai/tool-executor.js');
const FN_SOURCE = String(fsbRunGuardedPageScript);
const src = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');

// The classes the page function patches while the code runs (see
// tests/autopilot-page-guards.test.mjs for the real ones in Chrome).
const PAGE_CLASSES = `
  class EventTarget { dispatchEvent() { return true; } }
  class Element extends EventTarget {
    constructor(attrs) { super(); this.nodeType = 1; this.attrs = attrs || {}; this.tagName = 'BUTTON'; this.parentNode = null; this.id = 'send'; this.innerText = 'Send'; }
    matches() { return 'disabled' in this.attrs; }
    hasAttribute(name) { return name in this.attrs; }
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    removeAttribute(name) { delete this.attrs[name]; }
  }
  class HTMLElement extends Element { click() { this.clicked = true; } focus() {} blur() {} }
  class HTMLFormElement extends HTMLElement { submit() {} requestSubmit() {} reset() {} }
  class Document { execCommand() {} }
  class NamedNodeMap { removeNamedItem() {} }
  class HTMLButtonElement extends HTMLElement {} class HTMLInputElement extends HTMLElement {}
  class HTMLSelectElement extends HTMLElement {} class HTMLTextAreaElement extends HTMLElement {}
  class HTMLFieldSetElement extends HTMLElement {} class HTMLOptGroupElement extends HTMLElement {}
  class HTMLOptionElement extends HTMLElement {}
  const button = new HTMLButtonElement({ disabled: '' });
`;

function pageContext(globals) {
  const context = vm.createContext(Object.assign({}, globals));
  vm.runInContext(PAGE_CLASSES, context);
  return context;
}

function pageFunction(globals) {
  const run = vm.runInContext(`(${FN_SOURCE})`, pageContext(globals));
  return (code) => run(code, 'function');
}

passAssert(/func: fsbRunGuardedPageScript,\s*args: \[code, 'function'\],/.test(src), 'execute_js hands the page function to the page, in its function mode');

console.log('\n=== 1. no Trusted Types API: unchanged ===');
{
  const run = pageFunction({});
  passAssertEqual(run('return 6 * 7').value, '42', 'returns the value');
  passAssertEqual(run('return { a: 1 }').value, '{"a":1}', 'objects are JSON');
  passAssertEqual(run('throw new Error("boom")').error, 'boom', 'errors are reported');
}

console.log('\n=== 2. the code goes through one cached policy ===');
{
  const created = [];
  const scripts = [];
  const trustedTypes = {
    createPolicy(name, rules) {
      created.push(name);
      return {
        createScript(code) {
          scripts.push(code);
          const value = rules.createScript(code);
          return { toString() { return value; } };
        }
      };
    }
  };
  const run = pageFunction({ trustedTypes });
  passAssertEqual(run('return 6 * 7').value, '42', 'a TrustedScript body runs');
  passAssertEqual(run('return 1 + 1').value, '2', 'and again');
  passAssertEqual(created.length, 1, 'the policy is created once per page');
  passAssertEqual(created[0], 'fsb-execute-js', 'under the fsb-execute-js name');
  passAssertEqual(scripts[0], 'return 6 * 7', 'createScript receives the caller\'s code unchanged');
}

console.log('\n=== 3. a refused policy falls back to the plain string ===');
{
  const trustedTypes = { createPolicy() { throw new TypeError('Policy "fsb-execute-js" disallowed.'); } };
  const run = pageFunction({ trustedTypes });
  passAssertEqual(run('return 6 * 7').value, '42', 'still runs where strings are allowed');
}

console.log('\n=== 4. a Trusted Types refusal says why ===');
{
  const run = pageFunction({});
  const res = run('throw new EvalError("Refused to evaluate a string as JavaScript because this document requires a \'Trusted Type\' assignment.")');
  passAssert(/did not allow FSB to create a policy/.test(res.error || ''), 'the refusal carries the hint');
  passAssert(/Refused to evaluate/.test(res.error || ''), 'and keeps the browser\'s own message');
}

console.log('\n=== 5. only a compile the page refused is marked blockedByPolicy ===');
{
  // GitHub-style CSP: script-src without 'unsafe-eval' refuses new Function.
  const context = pageContext({});
  vm.runInContext('globalThis.Function = function () { throw new EvalError("Refused to evaluate a string as JavaScript because \'unsafe-eval\' is not an allowed source of script in the following Content Security Policy directive: \\"script-src \'self\'\\"."); };', context);
  const refused = vm.runInContext(`(${FN_SOURCE})`, context)('return document.title', 'function');
  passAssertEqual(refused.blockedByPolicy, true, 'a CSP refusal to compile is marked');
  passAssert(/unsafe-eval/.test(refused.error || ''), 'and keeps the browser\'s message');

  const run = pageFunction({});
  const syntax = run('return 1 +');
  passAssert(!!syntax.error && syntax.blockedByPolicy === undefined, 'a syntax error is not a policy refusal');
  const thrown = run('throw new EvalError("Refused to evaluate a string as JavaScript")');
  passAssert(!!thrown.error && thrown.blockedByPolicy === undefined, 'code that already ran is never marked for another run');
}

// ---- the debugger path (extension/background.js) ---------------------------

const bg = readWorkerSource();
const helperStart = bg.indexOf('const EXECUTE_JS_DEBUGGER_TIMEOUT_MS');
const helperFn = bg.indexOf('async function evaluateExecuteJsWithDebugger(', helperStart);
const helperEnd = helperFn >= 0 ? bg.indexOf('\n}\n', helperFn) + 3 : -1;
const HELPER_SOURCE = helperStart >= 0 && helperEnd > helperFn ? bg.slice(helperStart, helperEnd) : null;
passAssert(!!HELPER_SOURCE, 'evaluateExecuteJsWithDebugger found in background.js');

function loadHelper({ sendCommand, attach = async () => {}, instantTimeout = false }) {
  const calls = { sent: [], detached: 0, leases: [] };
  const context = vm.createContext({
    chrome: { debugger: {
      sendCommand: (target, method, params) => { calls.sent.push({ target, method, params }); return sendCommand(params); },
      detach: async () => {}
    } },
    FsbCdpLease: { run: async (tabId, operation, options) => { calls.leases.push({ tabId, options }); return operation(); } },
    FsbDebuggerSessions: { detach: async () => { calls.detached += 1; } },
    attachFsbDebugger: attach, fsbRunGuardedPageScript, blockedPageScriptResult,
    setTimeout: instantTimeout ? (fn) => { Promise.resolve().then(fn); return 1; } : setTimeout,
    clearTimeout,
  });
  context.globalThis = context;
  vm.runInContext(`${HELPER_SOURCE}\nthis.__evaluate = evaluateExecuteJsWithDebugger;`, context);
  return { evaluate: context.__evaluate, calls };
}

async function debuggerCases() {
  console.log('\n=== 6. the debugger runs the code where the page refused it ===');
  {
    const { evaluate, calls } = loadHelper({ sendCommand: async () => ({ result: { value: { value: '42' } } }) });
    const res = await evaluate(7, 'return 6 * 7');
    passAssertEqual(res.success, true, 'a value comes back as success');
    passAssertEqual(res.result, '42', 'with the page function\'s serialization');
    const sent = calls.sent[0];
    passAssertEqual(sent && sent.method, 'Runtime.evaluate', 'through Runtime.evaluate');
    passAssert(sent && sent.params.returnByValue === true && sent.params.awaitPromise === false, 'by value, without awaiting promises');
    passAssertEqual(sent && sent.params.timeout, 10000, 'with a 10 s limit');
    passAssertEqual(calls.leases.length, 1, 'under the tab\'s CDP lease');
    passAssertEqual(calls.detached, 1, 'and hands the session back afterwards');

    // The wrapper itself, evaluated as Runtime.evaluate would.
    const wrap = (code) => { const { calls: c, evaluate: e } = loadHelper({ sendCommand: async () => ({}) }); return e(1, code).then(() => c.sent[0].params.expression); };
    passAssertEqual(vm.runInContext(await wrap('return 6 * 7'), pageContext({})).value, '42', 'the wrapper returns values');
    passAssertEqual(vm.runInContext(await wrap('return { a: 1 }'), pageContext({})).value, '{"a":1}', 'objects as JSON');
    passAssertEqual(vm.runInContext(await wrap('throw new Error("x")'), pageContext({})).error, 'x', 'and a thrown error by its message');
  }
  {
    const { evaluate, calls } = loadHelper({ sendCommand: async () => ({ exceptionDetails: { text: 'Uncaught', exception: { description: 'SyntaxError: Unexpected end of input\n    at <anonymous>:1:1' } } }) });
    const res = await evaluate(7, 'return 1 +');
    passAssertEqual(res.success, false, 'a compile error fails');
    passAssertEqual(res.error, 'SyntaxError: Unexpected end of input', 'with the first line of the exception');
    passAssertEqual(calls.detached, 1, 'and the session is handed back');
  }
  {
    const { evaluate } = loadHelper({ sendCommand: async () => ({ result: { value: { error: 'boom' } } }) });
    const res = await evaluate(7, 'throw new Error("boom")');
    passAssert(res.success === false && res.error === 'boom', 'a runtime error comes back by its message');
  }
  {
    const { evaluate, calls } = loadHelper({ sendCommand: () => new Promise(() => {}), instantTimeout: true });
    const res = await evaluate(7, 'while (true) {}');
    passAssert(res.success === false && res.outcome === 'unknown' && res.mayHaveExecuted === true, 'a run that does not finish has an unknown outcome');
    passAssertEqual(calls.detached, 1, 'and the session is still handed back');
  }
  {
    const { evaluate } = loadHelper({ sendCommand: async () => { throw new Error('Debugger is not attached to the tab'); } });
    const res = await evaluate(7, 'return 1');
    passAssert(res.success === false && res.mayHaveExecuted === true, 'a lost session mid-call may have run the code');
  }
  {
    const { evaluate, calls } = loadHelper({ sendCommand: async () => ({}), attach: async () => { throw new Error('busy'); } });
    let threw = false;
    try { await evaluate(7, 'return 1'); } catch (_error) { threw = true; }
    passAssert(threw && calls.sent.length === 0, 'no debugger: it throws before anything ran');
  }
}

// ---- which calls take the debugger path (extension/ws/mcp-bridge-client.js) -

// executeScript stands in for chrome.scripting.executeScript when a case needs
// it to reject or to answer with something other than pageResult; tabUrl is
// what chrome.tabs.get reports; globals are added to the worker's scope.
function loadBridgeClient({ cdp, owner = 'agent_a', incognito = false, pageResult, helper, executeScript, tabUrl, globals }) {
  const noop = () => {};
  const helperCalls = [];
  const context = {
    console, Date, Math, EventTarget, CustomEvent, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: noop,
    WebSocket: class { constructor() { this.readyState = 0; } send() {} close() {} },
    chrome: {
      runtime: { id: 'execute-js-test', onMessage: { addListener: noop }, sendMessage: noop },
      storage: { local: { get: async () => ({}), set: async () => {} }, session: { get: async () => ({}), set: async () => {} } },
      alarms: { create: async () => {}, clear: async () => true, getAll: async () => [] },
      scripting: { executeScript: executeScript || (async () => [{ result: pageResult }]) },
      ...(tabUrl ? { tabs: { get: async (id) => ({ id, url: tabUrl }) } } : {})
    },
    FsbPlatform: { id: cdp ? 'chrome' : 'safari', caps: { cdp } },
    fsbAgentRegistryInstance: {
      isOwnedBy: (tabId, agentId) => owner === agentId,
      getTabMetadata: () => ({ incognito })
    },
    fsbRunGuardedPageScript, blockedPageScriptResult,
    evaluateExecuteJsWithDebugger: async (tabId, code) => { helperCalls.push({ tabId, code }); return helper(); },
    ...(globals || {})
  };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ws', 'mcp-bridge-client.js'), 'utf8');
  vm.runInNewContext(`${source}\nthis.__bridge = { MCPBridgeClient };`, context, { filename: 'ws/mcp-bridge-client.js' });
  const client = new context.__bridge.MCPBridgeClient({ inboundAuthorityReady: false, delegationAuthorityReady: false });
  return { client, helperCalls, context };
}

async function routingCases() {
  console.log('\n=== 7. Chrome takes the debugger path on the agent\'s own tab; Safari explains ===');
  const blocked = { error: "Refused to evaluate a string as JavaScript because 'unsafe-eval' is not an allowed source of script", blockedByPolicy: true };
  const tab = { id: 7, incognito: false };
  const route = { agentId: 'agent_a' };
  {
    const { client, helperCalls } = loadBridgeClient({ cdp: true, pageResult: blocked, helper: async () => ({ success: true, result: 'GitHub', tool: 'execute_js' }) });
    const res = await client._handleExecuteJS(tab, { code: 'return document.title' }, route);
    passAssertEqual(res.result, 'GitHub', 'Chrome: the agent\'s own tab runs the code through the debugger');
    passAssert(helperCalls.length === 1 && helperCalls[0].tabId === 7 && helperCalls[0].code === 'return document.title', 'with the same tab and code');
  }
  for (const [label, options] of [
    ['a tab another agent owns', { cdp: true, owner: 'agent_b' }],
    ['an incognito tab', { cdp: true, incognito: true }],
    ['Safari', { cdp: false }]
  ]) {
    const { client, helperCalls } = loadBridgeClient({ ...options, pageResult: blocked, helper: async () => ({ success: true }) });
    const res = await client._handleExecuteJS(tab, { code: 'return 1' }, route);
    passAssertEqual(res.errorCode, 'EXECUTE_JS_BLOCKED_BY_CSP', `${label}: fails with the policy code`);
    passAssert(/unsafe-eval/.test(res.error || '') && /read_page/.test(res.recoveryHint || '') && /type_text/.test(res.recoveryHint || ''),
      `${label}: keeps the browser's sentence and names the tools that need no page code`);
    passAssertEqual(helperCalls.length, 0, `${label}: no debugger`);
  }
  {
    const { client, helperCalls } = loadBridgeClient({ cdp: true, pageResult: { error: 'boom' }, helper: async () => ({ success: true }) });
    const res = await client._handleExecuteJS(tab, { code: 'throw new Error("boom")' }, route);
    passAssert(res.success === false && res.error === 'boom' && helperCalls.length === 0, 'an ordinary error is never run a second time');
  }
}

async function disabledControlCases() {
  console.log('\n=== 8. a click on a disabled control is dropped and reported on both paths ===');
  const code = 'button.click(); return button.clicked === true';
  const inPage = pageFunction({})(code);
  passAssert(inPage.value === 'false' && inPage.blocked.length === 1, 'in the page the click does not land');
  const { client, helperCalls } = loadBridgeClient({ cdp: true, pageResult: inPage, helper: async () => ({ success: true }) });
  const res = await client._handleExecuteJS({ id: 7, incognito: false }, { code }, { agentId: 'agent_a' });
  passAssert(res.success === false && res.errorCode === 'TARGET_DISABLED' && /button#send "Send"/.test(res.error || ''), 'and MCP is told which control');
  passAssert(/^Do what the page asks for first/.test(res.recoveryHint || ''), 'and what to do next');
  passAssertEqual(helperCalls.length, 0, 'with no second run');
  const { evaluate } = loadHelper({ sendCommand: async (params) => ({ result: { value: vm.runInContext(params.expression, pageContext({})) } }) });
  const debugged = await evaluate(7, code);
  passAssert(debugged.success === false && debugged.errorCode === 'TARGET_DISABLED', 'the debugger path checks for disabled controls too');
}

async function failureCodeCases() {
  console.log('\n=== 9. a failed execute_js names its kind in errorCode ===');
  const tab = { id: 7, incognito: false };
  const route = { agentId: 'agent_a' };
  const run = (options) => loadBridgeClient({ cdp: true, helper: async () => ({ success: true }), ...options })
    .client._handleExecuteJS(tab, { code: 'return 1' }, route);
  const rejects = (message) => async () => { throw new Error(message); };
  const SCRIPT = 'EXECUTE_JS_SCRIPT_ERROR';
  const PAGE = 'EXECUTE_JS_PAGE_UNAVAILABLE';
  const NONE = 'EXECUTE_JS_NO_RESULT';
  const RESTRICTED = 'restricted_active_tab';
  const mayHaveRun = (result) => /^Read the page with read_page before you run it again/.test(result.recoveryHint || '');

  // The script's own error, as the real page function reports it.
  {
    const thrown = await run({ pageResult: pageFunction({})('throw new Error("boom")') });
    passAssert(thrown.success === false && thrown.errorCode === SCRIPT, 'a script that throws is a script error');
    passAssertEqual(thrown.error, 'boom', 'and the agent still reads the script\'s own message');
    const syntax = await run({ pageResult: pageFunction({})('return 1 +') });
    passAssert(syntax.errorCode === SCRIPT && !!syntax.error, 'a script that does not compile is one too');
    // A script may throw the browser's words; where the error came from decides.
    const lookalike = await run({ pageResult: { error: 'Frame with ID 0 was removed.' } });
    passAssertEqual(lookalike.errorCode, SCRIPT, 'a script error is never read as a page fault by its words');

    const compile = await loadHelper({ sendCommand: async () => ({ exceptionDetails: { text: 'Uncaught', exception: { description: 'SyntaxError: Unexpected end of input\n    at <anonymous>:1:1' } } }) }).evaluate(7, 'return 1 +');
    passAssert(compile.errorCode === SCRIPT && compile.error === 'SyntaxError: Unexpected end of input', 'through the debugger a compile error is a script error, with the same text');
    const runtime = await loadHelper({ sendCommand: async () => ({ result: { value: { error: 'boom' } } }) }).evaluate(7, 'throw new Error("boom")');
    passAssert(runtime.errorCode === SCRIPT && runtime.error === 'boom', 'and so is a thrown one');
  }

  // A message that is no text is made one, so the debugger path, which looks
  // for text, does not take a script that threw for one that worked.
  {
    const code = 'throw { message: { status: 500 } }';
    const inPage = await run({ pageResult: pageFunction({})(code) });
    const { evaluate } = loadHelper({ sendCommand: async (params) => ({ result: { value: vm.runInContext(params.expression, pageContext({})) } }) });
    const debugged = await evaluate(7, code);
    passAssert([inPage, debugged].every((res) => res.success === false && res.errorCode === SCRIPT && res.error === '[object Object]'),
      'a script that throws an object with no text in it is a script error on both paths');
    for (const silent of ["throw ''", 'throw { message: [] }']) {
      const empty = await run({ pageResult: pageFunction({})(silent) });
      passAssert(empty.success === false && empty.errorCode === SCRIPT && empty.error === 'The script threw an error without a message.', `so is one that throws nothing readable (${silent})`);
    }
  }

  // The browser did not inject: Chrome's own sentences for a page that cannot run a script now.
  for (const message of [
    'Frame with ID 0 is showing error page',
    'Frame with ID 0 is not ready',
    'No frame with ID: 0',
    'No tab with id: 7.'
  ]) {
    const res = await run({ executeScript: rejects(message) });
    passAssert(res.success === false && res.errorCode === PAGE, `"${message}" is a page that cannot run a script`);
    passAssertEqual(res.error, `execute_js failed: ${message}`, 'with the text it had before');
    passAssert(!mayHaveRun(res) && /run it again/.test(res.recoveryHint), 'and the script never ran, so it may simply be run again');
  }

  // Chrome says these of a page that went away with the script in it, too: a
  // script that sends a form and stays busy. Running it again could send twice.
  for (const message of ['Frame with ID 0 was removed.', 'Tab containing frame with ID 0 was removed.']) {
    const res = await run({ executeScript: rejects(message) });
    passAssert(res.success === false && res.errorCode === NONE && res.error === `execute_js failed: ${message}`, `"${message}" does not say whether the script ran`);
    passAssert(mayHaveRun(res), 'so the agent is told to look at the page before it runs the script again');
  }

  // Safari does not reject. It answers with the reason beside an empty result
  // (WebKit: toInjectionResultParameters), which is no script that worked.
  {
    const answers = (error) => async () => [{ result: null, frameId: 0, documentId: 'd', ...(error ? { error } : {}) }];
    const safari = (error) => run({ cdp: false, executeScript: answers(error), tabUrl: 'https://shop.example/' });
    const noPage = await safari('Failed to execute script.');
    passAssert(noPage.success === false && noPage.errorCode === PAGE && noPage.error === 'execute_js failed: Failed to execute script.',
      'Safari: a tab without a page to run it in');
    const kept = await safari('Failed to execute script. Extension does not have access to this frame.');
    passAssert(kept.success === false && kept.errorCode === RESTRICTED && kept.currentUrl === 'https://shop.example/', 'Safari: a page FSB may not script');
    const other = await safari('The WebContent process crashed');
    passAssert(other.success === false && other.errorCode === NONE && mayHaveRun(other), 'Safari: any other reason leaves open whether it ran');
    const silent = await safari();
    passAssert(silent.success === false && silent.errorCode === NONE && mayHaveRun(silent), 'an empty result without a reason is no success either');
    for (const [reason, code] of [['This extension does not have access to this tab.', RESTRICTED], ['Tab not found.', PAGE], ['Could not execute script on this tab.', PAGE]]) {
      const refused = await run({ cdp: false, executeScript: rejects('Invalid call to scripting.executeScript(). ' + reason), tabUrl: 'https://shop.example/' });
      passAssert(refused.success === false && refused.errorCode === code && !mayHaveRun(refused), `Safari: "${reason}" was said before the script was sent`);
    }
    const nothing = await run({ cdp: false, pageResult: pageFunction({})('') });
    passAssert(nothing.success === true && nothing.result === 'undefined', 'a script that returns nothing still worked');
  }

  // A page no extension may script keeps the code restricted pages already have.
  {
    const describe = (url) => (url.startsWith('chrome://') ? 'Chrome internal page' : 'Restricted page');
    const internal = await run({ executeScript: rejects('Cannot access a chrome:// URL'), tabUrl: 'chrome://settings/', globals: { getPageTypeDescriptionForMcp: describe } });
    passAssertEqual(internal.errorCode, RESTRICTED, 'a chrome:// page is a restricted page');
    passAssertEqual(internal.error, 'execute_js failed: Cannot access a chrome:// URL', 'with the text it had before');
    passAssert(internal.currentUrl === 'chrome://settings/' && internal.pageType === 'Chrome internal page', 'and the page such a result names');
    const store = await run({ executeScript: rejects('The extensions gallery cannot be scripted.') });
    passAssert(store.errorCode === RESTRICTED && store.currentUrl === '' && store.pageType === 'Restricted page', 'the Web Store is one too, even when the tab cannot be read');
  }

  // No answer, and neither the script nor the page is known to be at fault.
  {
    const empty = await run({ executeScript: async () => [] });
    passAssert(empty.success === false && empty.errorCode === NONE && /^No result from script execution\. /.test(empty.error), 'no injection result is no result');
    const unknown = await run({ executeScript: rejects('Something Chrome has not said before') });
    passAssert(unknown.errorCode === NONE && unknown.error === 'execute_js failed: Something Chrome has not said before', 'an injection failure FSB does not know is no result');
    const noRunner = await run({ globals: { fsbRunGuardedPageScript: undefined } });
    passAssert(noRunner.success === false && noRunner.errorCode === NONE, 'a page function that did not load is no result');
  }

  // The helper itself: the start of Chrome's sentence decides, and the code is
  // always one of three fixed strings.
  {
    const code = loadBridgeClient({ cdp: true, helper: async () => ({}) }).context.executeJsInjectionFailureCode;
    passAssertEqual(code('Frame with ID 12 is showing error page'), PAGE, 'helper: any frame id');
    passAssertEqual(code('Error: Frame with ID 0 was removed.'), NONE, 'helper: only the start of the sentence counts');
    passAssertEqual(code('Cannot access contents of url "https://example.com/". Extension manifest must request permission to access this host.'), RESTRICTED, 'helper: a site the extension may not access');
    passAssertEqual(code('Cannot access contents of the page. Extension manifest must request permission to access the respective host.'), RESTRICTED, 'helper: the same without a URL');
    passAssertEqual(code('The New Tab Page cannot be scripted.'), RESTRICTED, 'helper: the New Tab Page');
    passAssertEqual(code('This page cannot be scripted due to an ExtensionsSettings policy.'), RESTRICTED, 'helper: a page a policy keeps extensions off');
    passAssertEqual(code(undefined), NONE, 'helper: no message at all');
    const fixed = [PAGE, RESTRICTED, NONE];
    passAssert(['No tab with id: 7. secret', 'Cannot access https://example.com/?token=secret', 'secret'].every((message) => fixed.includes(code(message))),
      'helper: nothing from the message enters the code');
  }

  // An unknown outcome has no code (see evaluateExecuteJsWithDebugger).
  {
    const lost = await loadHelper({ sendCommand: async () => { throw new Error('Debugger is not attached to the tab'); } }).evaluate(7, 'return 1');
    const slow = await loadHelper({ sendCommand: () => new Promise(() => {}), instantTimeout: true }).evaluate(7, 'while (true) {}');
    passAssert(lost.outcome === 'unknown' && lost.errorCode === undefined && slow.outcome === 'unknown' && slow.errorCode === undefined,
      'a run whose outcome is unknown carries no code');
  }
}

debuggerCases()
  .then(routingCases)
  .then(disabledControlCases)
  .then(failureCodeCases)
  .catch((error) => { failed++; console.error('  FAIL: harness error', error); })
  .finally(() => {
    console.log('\n---');
    console.log('passed:', passed, 'failed:', failed);
    if (failed > 0) process.exit(1);
  });
