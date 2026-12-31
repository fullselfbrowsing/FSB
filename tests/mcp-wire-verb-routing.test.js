'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const definitions = require('../extension/ai/tool-definitions.js');
const { readWorkerSource } = require('./helpers/worker-source.js');
const bridgeSource = fs.readFileSync(path.join(__dirname, '../extension/ws/mcp-bridge-client.js'), 'utf8');
const start = bridgeSource.indexOf('  async _handleExecuteAction(payload) {');
const end = bridgeSource.indexOf('\n  /**\n   * Handle background-routed tools directly', start);
assert(start >= 0 && end > start);
const method = bridgeSource.slice(start, end);
const background = readWorkerSource();
const directStart = background.indexOf('async function executeCDPToolDirectUnlocked(');
assert(directStart >= 0);
const directEnd = background.indexOf('\n}', directStart) + 2;
assert(directEnd > directStart);
// Beside the refusal of extension pages, which stands apart from the handler
// because file uploads use it too.
const pageCheckStart = background.indexOf('function extensionPageInTab(');
assert(pageCheckStart >= 0);
const directHandler = background.slice(pageCheckStart, background.indexOf('\n}', pageCheckStart) + 2)
  + '\n' + background.slice(directStart, directEnd);
const { FsbPlatform } = require('../extension/utils/platform-adapter.js');
const executorSource = fs.readFileSync(path.join(__dirname, '../extension/ai/tool-executor.js'), 'utf8');
const emptyStart = executorSource.indexOf('function emptyPageAnswer(');
const emptyPageAnswer = executorSource.slice(emptyStart, executorSource.indexOf('\n}', emptyStart) + 2);
assert(emptyStart >= 0);

test('every manual wire verb resolves to its public registry definition', () => {
  for (const tool of definitions.TOOL_REGISTRY.filter((entry) => entry._readOnly === false)) {
    const verb = tool._contentVerb || tool._cdpVerb || tool.name;
    assert.equal(definitions.getToolByNameOrVerb(tool.name), tool, tool.name);
    assert.equal(definitions.getToolByNameOrVerb(verb), tool, `${tool.name} via ${verb}`);
  }
  assert.equal(definitions.getToolByNameOrVerb('cdpDoesNotExist'), null);
});

test('real bridge action method dispatches CDP verbs and rejects unknown verbs', async () => {
  const calls = [];
  const context = {
    getToolByNameOrVerb: definitions.getToolByNameOrVerb,
    MCP_DISPATCHER_SYNTHETIC_CHANGE_REPORT_TOOLS: new Set(),
    wrapWithChangeReport: async ({ execute }) => execute(),
    executeCDPToolDirect: async (request, tabId) => {
      calls.push({ request, tabId });
      return { success: true };
    },
    resolveAgentTabOrError: async () => ({ success: true, tabId: 42 }),
  };
  context.globalThis = context;
  const handler = vm.runInNewContext(`({${method}})._handleExecuteAction`, context);
  const client = {
    _recordVisualSessionTickIfPresent: async () => {},
    _resolveMcpSessionRecordTarget: async () => null,
    _recordMcpSessionAction() {},
    _clearVisualSessionIfFinal: async () => {},
    _sendToContentScript: async () => { throw new Error('CDP verb went to content script'); },
  };

  assert.equal((await handler.call(client, { tool: 'cdpInsertText', params: { text: 'hello' } })).success, true);
  assert.equal(calls[0].request.tool, 'cdpInsertText');
  assert.equal(calls[0].tabId, 42);
  assert.equal((await handler.call(client, { tool: 'cdpDoubleClickAt', params: { x: 1, y: 2 } })).success, true);
  assert.equal(calls[1].request.tool, 'cdpDoubleClickAt');
  const unknown = await handler.call(client, { tool: 'cdpDoesNotExist', params: {} });
  assert.equal(unknown.errorCode, 'mcp_route_unavailable');
  assert.equal(calls.length, 2);
});

test('Safari MCP input reaches DOM fallbacks through the real direct handler', async () => {
  const calls = [];
  let url = 'https://example.test/';
  let refused = false;
  let silent;
  const context = {
    FsbPlatform: { ...FsbPlatform, caps: { trustedInput: false } },
    getToolByNameOrVerb: definitions.getToolByNameOrVerb,
    MCP_DISPATCHER_SYNTHETIC_CHANGE_REPORT_TOOLS: new Set(),
    resolveAgentTabOrError: async () => refused
      ? { success: false, code: 'TAB_NOT_OWNED' } : { success: true, tabId: 42 },
    chrome: { tabs: { get: async () => ({ url }) } },
    sendMessageWithRetry: async (tabId, message) => {
      calls.push({ tabId, message });
      return silent ? silent.answer : { success: true, trusted: false, degraded: true };
    },
    FsbScreenshotCapture: { capture: async () => ({ success: true, image_data: 'png' }) },
  };
  context.globalThis = context;
  context.executeCDPToolDirect = vm.runInNewContext(
    `${emptyPageAnswer}\n${directHandler}\nexecuteCDPToolDirectUnlocked`, context);
  const handler = vm.runInNewContext(`({${method}})._handleExecuteAction`, context);
  const client = {
    _recordVisualSessionTickIfPresent: async () => {},
    _resolveMcpSessionRecordTarget: async () => null,
    _recordMcpSessionAction() {},
    _clearVisualSessionIfFinal: async () => {},
  };
  const params = { x: 10, y: 20, text: 'hello', holdMs: 15000 };
  for (const [verb, domVerb] of Object.entries(FsbPlatform.CDP_DOM_FALLBACKS)) {
    for (const tool of [verb, definitions.getToolByNameOrVerb(verb).name]) {
      const result = await handler.call(client, { tool, params });
      assert.equal(result.success, true, tool);
      assert.equal(result.trusted, false);
      assert.equal(result.degraded, true);
      assert.equal(calls.at(-1).tabId, 42);
      assert.equal(calls.at(-1).message.tool, domVerb);
      assert.equal(calls.at(-1).message.params, params);
    }
  }
  // Safari hands back nothing when the page did not run the message, or went
  // away first. The bridge spreads that into { success: true }.
  for (const answer of [undefined, null, '']) {
    silent = { answer };
    for (const tool of ['click_at', 'drag', 'scroll_at', 'insert_text']) {
      const result = await handler.call(client, { tool, params });
      assert.equal({ success: true, ...result }.success, false, tool);
      assert.equal(result.errorCode, 'PAGE_UNRESPONSIVE', tool);
      assert.equal(result.outcome, 'unknown', tool);
      assert.equal(result.mayHaveExecuted, true, tool);
    }
  }
  silent = null;
  const count = calls.length;
  const screenshot = await handler.call(client, { tool: 'capture_screenshot', params: {} });
  assert.equal(screenshot.image_data, 'png');
  refused = true;
  assert.equal((await handler.call(client, { tool: 'click_at', params })).code, 'TAB_NOT_OWNED');
  refused = false;
  context.fsbVaultFill = { sheetGuard: () => ({ success: false, errorCode: 'sheet_open' }) };
  assert.equal((await handler.call(client, { tool: 'click_at', params })).errorCode, 'sheet_open');
  delete context.fsbVaultFill;
  url = 'safari-web-extension://installation/ui/control_panel.html';
  assert.equal((await handler.call(client, { tool: 'click_at', params })).errorCode, 'restricted_active_tab');
  assert.equal(calls.length, count, 'guards and screenshots never dispatch DOM input');
});
