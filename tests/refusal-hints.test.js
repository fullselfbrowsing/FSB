'use strict';

// Refusals that tell the caller what to do. The extension writes the
// recovery hint; mcp/src/errors.ts shows it as the next action
// (tests/mcp-recovery-messaging.test.js covers that side).
//   - search_capabilities and invoke_capability: an origin that is not the
//     tab's own site, and every RECIPE_* refusal from the capability engine,
//     name the site to open or the consent to give.
//   - settings: a built-in AI setting in a build without the built-in AI says
//     it is read-only there, not "update the extension".

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..');
const TAB_SITE = 'https://the-internet.herokuapp.com';
const WIKI = 'https://en.wikipedia.org';

const routerCalls = [];
let routerAnswer = null;

global.chrome = {
  tabs: {
    async get(id) { return { id, url: `${TAB_SITE}/checkboxes`, title: 'The Internet', active: true, windowId: 1 }; },
    async query() { return [await global.chrome.tabs.get(9)]; },
  },
  runtime: { id: 'fixture' },
};
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
global.resolveAgentTabOrError = async () => ({ success: true, tabId: 9 });
global.FsbCapabilitySearch = { search: () => [] };
global.FsbCapabilityRouter = {
  async invoke(slug, params, ctx) {
    routerCalls.push({ slug, ctx });
    return typeof routerAnswer === 'function' ? routerAnswer(slug, ctx) : routerAnswer;
  },
};
const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');

const search = (payload) => dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capabilities-search', payload });
const invoke = (payload) => dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capabilities-invoke', payload });
const recipeError = (code, extra = {}) => ({ success: false, code, errorCode: code, error: code, ...extra });

test('search_capabilities names the tab\'s site when the origin passed is another one', async () => {
  const result = await search({ query: 'wikipedia page summary', origin: WIKI, tab_id: 9, agentId: 'agent-a' });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'RECIPE_CONSENT_REQUIRED', 'the code stays');
  assert.equal(result.error, 'RECIPE_CONSENT_REQUIRED');
  assert.equal(result.reason, 'supplied origin does not match the target tab origin', 'and so does the reason');
  assert.equal(result.recoveryHint,
    `The tab is on ${TAB_SITE}, not ${WIKI}. Leave origin out to search the tab's site, or open a tab on ${WIKI} with open_tab and pass its tab_id.`);
});

test('invoke_capability names both sites when the origin passed is not the tab\'s, before the router runs', async () => {
  routerCalls.length = 0;
  const result = await invoke({ slug: 'wikipedia.get_page_summary', params: {}, origin: WIKI, tab_id: 9, agentId: 'agent-a' });
  assert.equal(result.errorCode, 'RECIPE_CONSENT_REQUIRED');
  assert.equal(result.reason, 'supplied origin does not match the target tab origin');
  assert.match(result.recoveryHint, new RegExp(`^The tab is on ${TAB_SITE}, not ${WIKI}\\.`));
  assert.match(result.recoveryHint, /call invoke_capability with its tab_id\.$/);
  assert.equal(routerCalls.length, 0);
});

test('a capability for another site says which site to open', async () => {
  routerAnswer = recipeError('RECIPE_ORIGIN_MISMATCH', { url: `${WIKI}/api/rest_v1/page/summary/Ada`, origin: WIKI, tabOrigin: TAB_SITE });
  const result = await invoke({ slug: 'wikipedia.get_page_summary', params: { title: 'Ada Lovelace' }, tab_id: 9, agentId: 'agent-a' });
  assert.equal(result.code, 'RECIPE_ORIGIN_MISMATCH');
  assert.equal(result.error, 'RECIPE_ORIGIN_MISMATCH', 'the engine\'s fields stay as they were');
  assert.equal(result.recoveryHint,
    `This capability runs on ${WIKI}, and the tab is on ${TAB_SITE}. Open a tab on ${WIKI} with open_tab, then call invoke_capability with its tab_id.`);
});

test('consent refusals say how to give consent, and only when that is the reason', async () => {
  routerAnswer = recipeError('RECIPE_CONSENT_REQUIRED', { origin: TAB_SITE, slug: 'x.y' });
  const off = await invoke({ slug: 'x.y', params: {}, tab_id: 9, agentId: 'agent-a' });
  assert.match(off.recoveryHint, new RegExp(`^Capability calls on ${TAB_SITE} need the user's consent\\.`));
  assert.match(off.recoveryHint, /FSB Control Panel, under Advanced Settings, Consent & Audit/);

  routerAnswer = recipeError('RECIPE_CONSENT_REQUIRED', { origin: null, slug: 'x.y' });
  const noSite = await invoke({ slug: 'x.y', params: {}, tab_id: 9, agentId: 'agent-a' });
  assert.match(noSite.recoveryHint, /^Capabilities run only on a tab with a website open\./);

  routerAnswer = recipeError('RECIPE_CONSENT_REQUIRED', { origin: TAB_SITE, slug: 'x.y', reason: 'consent-store-unavailable' });
  const unchecked = await invoke({ slug: 'x.y', params: {}, tab_id: 9, agentId: 'agent-a' });
  assert.equal(unchecked.recoveryHint, dispatcher.RECIPE_RECOVERY_HINTS.RECIPE_CONSENT_REQUIRED);
  assert.doesNotMatch(unchecked.recoveryHint, /Consent & Audit/, 'a failed consent check is not the user\'s to fix');
});

test('the other RECIPE_ refusals get their own hint, and a hint the engine wrote is kept', async () => {
  const hints = dispatcher.RECIPE_RECOVERY_HINTS;
  for (const code of ['RECIPE_NOT_FOUND', 'RECIPE_CONSENT_MUTATING_REQUIRED', 'RECIPE_CONSENT_BLOCKED',
    'RECIPE_LEARN_PENDING', 'RECIPE_DOM_FALLBACK_PENDING', 'RECIPE_SCHEMA_INVALID']) {
    routerAnswer = recipeError(code, { slug: 'x.y' });
    const result = await invoke({ slug: 'x.y', params: {}, tab_id: 9, agentId: 'agent-a' });
    assert.equal(result.recoveryHint, hints[code], code);
  }
  routerAnswer = recipeError('RECIPE_OPCODE_INVALID');
  assert.equal((await invoke({ slug: 'x.y', tab_id: 9, agentId: 'agent-a' })).recoveryHint, hints.default, 'an unlisted code');

  // Both come from writes. The hint for unlisted codes would send the agent to do the write again on the page.
  for (const code of ['RECIPE_NOT_SENT', 'RECIPE_WRITE_REFUSED']) {
    routerAnswer = recipeError(code, { slug: 'x.y' });
    const result = await invoke({ slug: 'x.y', params: {}, tab_id: 9, agentId: 'agent-a' });
    assert.equal(result.recoveryHint, hints[code], code);
    assert.doesNotMatch(result.recoveryHint, /DOM tools/, code);
  }

  routerAnswer = recipeError('RECIPE_LEARN_PENDING', { reason: 'not-yet-learned', message: `Open ${WIKI} while signed in so FSB can learn this capability from your own traffic.` });
  const learn = await invoke({ slug: 'x.y', tab_id: 9, agentId: 'agent-a' });
  assert.match(learn.recoveryHint, new RegExp(`^Open ${WIKI} while signed in`), 'the router\'s own message leads');

  routerAnswer = recipeError('RECIPE_NOT_FOUND', { recoveryHint: 'Kept as written.' });
  assert.equal((await invoke({ slug: 'x.y', tab_id: 9, agentId: 'agent-a' })).recoveryHint, 'Kept as written.');

  const hit = { success: true, tier: 'T1a', data: { title: 'Ada Lovelace' } };
  routerAnswer = hit;
  assert.deepEqual(await invoke({ slug: 'x.y', tab_id: 9, agentId: 'agent-a' }), hit, 'a result passes through unchanged');
  assert.equal(dispatcher.withRecipeRecoveryHint(hit), hit);
  const other = { success: false, errorCode: 'vault_sheet_open', error: 'FSB is asking the user' };
  assert.equal(dispatcher.withRecipeRecoveryHint(other), other, 'a refusal from elsewhere is left alone');
});

test('a built-in AI setting in a build without the built-in AI is read-only there, with no update advice', async () => {
  const before = { platform: global.FsbPlatform, schema: global.FsbSettingsSchema };
  // The adapter's unavailableSetting says why a key cannot be used: 'autopilot', 'agents', 'voice' or 'background'.
  const why = { apiKey: 'autopilot', agentProviderId: 'agents', voiceContinuous: 'voice' };
  global.FsbPlatform = { caps: { builtInAI: false }, unavailableSetting: (key) => why[key] || '' };
  const fn = () => {};
  global.FsbSettingsSchema = {
    keys: () => ['apiKey'], get: fn, safeKeyLabel: (key) => key, effectiveDefault: fn, projectAll: fn,
    describe: fn, planWrite: () => { throw new Error('planWrite must not run for an unavailable key'); },
    knownModelIds: fn, discoveredIdsFromCache: fn,
  };
  try {
    const reply = await dispatcher.handleSetSettingMessageRoute({
      client: { _isDelegationScopedInbound: () => false },
      payload: { agentId: 'direct', key: 'apiKey', value: 'FAKE-NOT-A-REAL-KEY' },
    });
    assert.equal(reply.errorCode, 'SETTING_UNSUPPORTED', 'the code stays');
    assert.equal(reply.error, "apiKey belongs to FSB's built-in AI, which this version runs without, so it is read-only.");
    assert.equal(reply.recoveryHint, dispatcher.SETTING_BUILT_IN_AI_OFF_HINT);
    assert.doesNotMatch(JSON.stringify(reply), /Update the FSB extension|FAKE-NOT-A-REAL-KEY/);

    // Safari with its autopilot on: a part it does not have is named, not "the built-in AI".
    global.FsbPlatform.id = 'safari';
    const write = (key, value) => dispatcher.handleSetSettingMessageRoute({
      client: { _isDelegationScopedInbound: () => false }, payload: { agentId: 'direct', key, value },
    });
    const agents = await write('agentProviderId', 'claude-code');
    assert.equal(agents.errorCode, 'SETTING_UNSUPPORTED');
    assert.equal(agents.error, 'agentProviderId chooses a coding agent to run the autopilot, which Safari cannot do, so it is read-only.');
    const voice = await write('voiceContinuous', true);
    assert.equal(voice.error, 'voiceContinuous belongs to voice input, which FSB does not have in Safari yet, so it is read-only.');
    assert.equal(voice.recoveryHint, dispatcher.SETTING_BUILT_IN_AI_OFF_HINT);
    assert.equal((await write('apiKey', 'FAKE-NOT-A-REAL-KEY')).error, 'Built-in AI settings are disabled in Safari.');
    // Enterprise mode holds the autopilot: the refusal names it, not the build.
    why.maxIterations = 'enterprise';
    const held = await write('maxIterations', '50');
    assert.deepEqual([held.errorCode, held.recoveryHint], ['SETTING_ENTERPRISE_MODE', 'Change Enterprise mode in Advanced settings.']);
  } finally {
    global.FsbPlatform = before.platform;
    global.FsbSettingsSchema = before.schema;
  }
});

test('the suite runs once in the npm test chain and the refinements command list', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const command = 'node tests/refusal-hints.test.js';
  assert.equal(pkg.scripts.test.split(' && ').filter((cmd) => cmd === command).length, 1);
  const contract = fs.readFileSync(path.join(repoRoot, 'tests/delegation-phase-contract.test.js'), 'utf8');
  assert.equal(contract.split(`'${command}',`).length - 1, 1);
});
