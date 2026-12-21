'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const backgroundSource = fs.readFileSync(
  path.join(__dirname, '..', 'extension', 'background.js'),
  'utf8'
);

function sliceFunction(startMarker, endMarker) {
  const start = backgroundSource.indexOf(startMarker);
  const end = backgroundSource.indexOf(endMarker, start + startMarker.length);
  assert(start >= 0 && end > start, 'function markers exist for ' + startMarker);
  return backgroundSource.slice(start, end);
}

function makePreflightHarness(result) {
  const storageWrites = [];
  let discoveryCalls = 0;
  const context = {
    console,
    chrome: {
      storage: {
        local: {
          set: async (patch) => { storageWrites.push(patch); }
        }
      }
    },
    automationLogger: { info: () => {} }
  };
  context.globalThis = context;
  context.FSBModelDiscovery = {
    discoverModels: async (provider, credential, options) => {
      discoveryCalls++;
      assert.strictEqual(provider, 'lmstudio');
      assert.strictEqual(credential, '');
      assert.strictEqual(options.baseUrl, 'http://localhost:1234');
      return result;
    }
  };
  vm.runInNewContext(
    sliceFunction(
      'async function fsbResolveLmStudioModelForStart(providerConfig) {',
      'async function fsbReadAuthoritativeProviderEvidence'
    ),
    context
  );
  return {
    resolve: context.fsbResolveLmStudioModelForStart,
    storageWrites,
    get discoveryCalls() { return discoveryCalls; }
  };
}

(async function run() {
  const baseConfig = {
    providerKind: 'api',
    modelProvider: 'lmstudio',
    modelName: '',
    lmstudioBaseUrl: 'http://localhost:1234'
  };

  const one = makePreflightHarness({
    ok: true,
    models: [{ id: 'qwen/qwen3.6-27b' }]
  });
  const migrated = await one.resolve(baseConfig);
  assert.strictEqual(migrated.modelName, 'qwen/qwen3.6-27b', 'one compatible model is auto-selected');
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(one.storageWrites)),
    [{ modelName: 'qwen/qwen3.6-27b' }],
    'auto-selected model is persisted before startup continues'
  );

  const multiple = makePreflightHarness({
    ok: true,
    models: [{ id: 'qwen/a' }, { id: 'qwen/b' }]
  });
  await assert.rejects(
    () => multiple.resolve(baseConfig),
    /Multiple LM Studio chat models are loaded/,
    'multiple compatible models require explicit user selection'
  );
  assert.strictEqual(multiple.storageWrites.length, 0, 'ambiguous discovery does not mutate storage');

  const unavailable = makePreflightHarness({
    ok: false,
    reason: 'network-failed',
    message: 'connection refused'
  });
  await assert.rejects(
    () => unavailable.resolve(baseConfig),
    /LM Studio is not ready: connection refused/,
    'offline LM Studio fails with an actionable pre-session error'
  );

  const configured = makePreflightHarness({ ok: false });
  const unchanged = await configured.resolve({ ...baseConfig, modelName: 'qwen/qwen3.6-27b' });
  assert.strictEqual(unchanged.modelName, 'qwen/qwen3.6-27b', 'configured model passes through unchanged');
  assert.strictEqual(configured.discoveryCalls, 0, 'configured model does not trigger startup discovery');

  const handlerStart = backgroundSource.indexOf('async function handleStartAutomation(request, sender, sendResponse) {');
  const handlerEnd = backgroundSource.indexOf('\n// Handle automation stop\nasync function handleStopAutomation', handlerStart);
  const handler = backgroundSource.slice(handlerStart, handlerEnd);
  // The follow-up reuse check that used to come next went with the old
  // autopilot loop; the first mutations are now these two writes.
  const preflightAt = handler.indexOf('fsbResolveLmStudioModelForStart(authoritativeProvider)');
  assert(
    preflightAt > 0
      && preflightAt < handler.indexOf('activeSessions.set(sessionId, sessionData);')
      && preflightAt < handler.indexOf('conversationSessions.set(conversationId,'),
    'LM Studio preflight runs before conversation/session mutation'
  );
  assert(
    handler.indexOf('fsbResolveLmStudioModelForStart(authoritativeProvider)')
      < handler.indexOf('sendResponse({\n      success: true'),
    'LM Studio preflight runs before the success response'
  );

  // Test connection (the short title of a long task has its scenarios in agent-loop-pi-e2e.test.js).
  const asked = [];
  const logged = [];
  let reply = { ok: true };
  const connection = {
    FsbPiLoop: { ask: async (want) => { asked.push(want); return reply; } },
    FsbLoopProvider: { LIMITS: { outputCap: 4096 } },
    automationLogger: { debug: (text, facts) => logged.push(['debug', text, { ...facts }]), error: (text, facts) => logged.push(['error', text, { ...facts }]) }
  };
  vm.runInNewContext(sliceFunction('async function handleTestConnection(request) {', '\n}\n') + '\n}', connection);
  const test = async (provider, form) => ({ ...(await connection.handleTestConnection({ provider, config: form })) });
  assert.deepStrictEqual(await test('lmstudio', { model: ' ', baseUrl: 'http://localhost:1234/v1' }), { ok: false, error: 'LM Studio model is required before testing the connection.' });
  assert.strictEqual(asked.length, 0, 'LM Studio without a model is not asked');
  assert.deepStrictEqual(await test('lmstudio', { model: 'qwen/qwen3.6-27b', baseUrl: 'http://localhost:1234/v1' }), { ok: true });
  assert.deepStrictEqual(await test('custom', { model: 'm', baseUrl: 'https://llm.test/v1', apiKey: ' k-1 ' }), { ok: true });
  assert.deepStrictEqual(
    asked.map((want) => [want.providerKey, want.model, want.endpoint, want.apiKey, want.ms, want.firstWords, want.maxTokens]),
    [['lmstudio', 'qwen/qwen3.6-27b', 'http://localhost:1234/v1', '', 180000, true, 4096], ['custom', 'm', 'https://llm.test/v1', 'k-1', 60000, true, 4096]],
    'the provider, model, address and key in the form are what is tested, and a local model gets three minutes'
  );
  logged.length = 0;
  reply = { ok: false, error: '401: invalid x-api-key', status: 401, timedOut: false };
  assert.deepStrictEqual(await test('anthropic', { model: 'claude', apiKey: 'k-2' }), { ok: false, error: '401: invalid x-api-key' }, 'the provider\'s own words reach the form');
  const failure = logged.find((entry) => entry[0] === 'error')[2];
  assert.deepStrictEqual([failure.status, typeof failure.errorKind], [401, 'string'], 'the log records the status and a safe classification');
  assert(!/invalid x-api-key|k-2/.test(JSON.stringify(logged)), 'and neither the key nor what the provider said');

  console.log('PASS lmstudio-startup-preflight.test.js');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
