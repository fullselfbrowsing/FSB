/**
 * What the autopilot uses reaches the control panel's figures, and stays there.
 *
 * The list behind the figures (chrome.storage.local.fsbUsageData) is filled from
 * two sides: background.js adds a row for each model call of the autopilot, and
 * utils/mcp-metrics-recorder.js one for each tool call, the autopilot's own and
 * those of connected agents. background.js used to keep a copy of the list and
 * write all of it back with every model call, so each one erased what the other
 * side had added since. The figures then lost the autopilot's actions and other
 * agents' calls, and got back whatever the user had cleared.
 *
 * Everything here is the shipped code over one storage that copies its values,
 * as Chrome's does: the class is cut out of background.js, the rest is loaded.
 *
 * Run: node --test tests/autopilot-usage-analytics.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const EXTENSION = path.join(__dirname, '..', 'extension');
const read = (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8');
const KEY = 'fsbUsageData';
const DAY = 24 * 60 * 60 * 1000;

// From `signature` to the brace that closes it in the first column.
function cut(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, 'missing: ' + signature);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}

// A worker with the shipped files in it, over `stored`.
function worker(stored = {}) {
  const store = JSON.parse(JSON.stringify(stored));
  const pause = () => new Promise((resolve) => setImmediate(resolve));
  const world = { store, errors: [], broken: false };
  const local = {
    async get(keys) {
      await pause();
      const wanted = keys == null ? Object.keys(store) : [].concat(keys);
      return JSON.parse(JSON.stringify(Object.fromEntries(wanted.filter((key) => key in store).map((key) => [key, store[key]]))));
    },
    async set(items) {
      await pause();
      if (world.broken) throw new Error('QUOTA_BYTES quota exceeded');
      Object.assign(store, JSON.parse(JSON.stringify(items)));
    },
    async remove(keys) { await pause(); for (const key of [].concat(keys)) delete store[key]; }
  };
  const prices = JSON.parse(read('utils/mcp-pricing-data.json'));
  const context = vm.createContext({
    chrome: { storage: { local }, runtime: { getURL: (file) => 'chrome-extension://fsb/' + file, sendMessage: () => Promise.resolve() } },
    fetch: async () => ({ ok: true, json: async () => prices }),
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} },
    automationLogger: new Proxy({}, { get: (_t, level) => (...args) => { if (level === 'error') world.errors.push(args); } }),
    setTimeout, clearTimeout, setImmediate, performance,
    PROVIDER_CONFIGS: {}, FsbLoopContext: {}, FsbScreenshotAttachments: {}
  });
  vm.runInContext('var self = globalThis; let globalAnalytics = null;', context);
  for (const file of ['utils/mcp-pricing.js', 'utils/mcp-metrics-recorder.js', 'utils/analytics.js', 'ai/loop-provider.js']) {
    vm.runInContext(read(file), context, { filename: file });
  }
  // The recorder rests between writes, longer after a slow one. settle() counts
  // turns, not time, so the rest is off here. Its own test is
  // tests/extension-record-dispatch-serializes.test.js.
  context._writeRest.factor = 0;
  const background = readWorkerSource();
  vm.runInContext(cut(background, 'class BackgroundAnalytics {') + '\n' + cut(background, 'function initializeAnalytics() {'), context, { filename: 'background.js' });

  const run = { session: {}, settings: { providerKey: 'anthropic', model: 'claude-opus-4-6' }, step: 0, usage: { input: 0, output: 0, cost: 0 } };
  return Object.assign(world, {
    context,
    run,
    ready: async () => { vm.runInContext('initializeAnalytics()', context); await vm.runInContext('fsbMcpPricing._loadDataIfNeeded()', context); await settle(); },
    // One model call of the autopilot, as ai/agent-loop-pi.js counts it.
    model: (usage, settings) => { if (settings) run.settings = settings; context.FsbLoopProvider.recordUsage(run, usage); },
    // One action of the autopilot, as ai/loop-tools.js records it.
    action: (tool, success = true) => context.fsbMcpMetricsRecorder.recordDispatch({ client: 'Autopilot', tool, success, dispatcher_route: 'autopilot', requestMetadata: { textLength: 0 }, drivingModel: { provider: run.settings.providerKey, model_id: run.settings.model } }),
    // One tool call of a connected agent, as ws/mcp-tool-dispatcher.js records it.
    agent: (tool, success = true) => context.fsbMcpMetricsRecorder.recordDispatch({ client: 'Claude', tool, success, dispatcher_route: 'tool', requestMetadata: {} }),
    clear: () => local.remove([KEY, 'fsbCurrentModel']),   // ui/options.js clearAnalyticsData
    rows: () => (store[KEY] || []),
    // What the control panel shows for this list: its own class, its own sums.
    panel: () => {
      context.rowsForPanel = JSON.parse(JSON.stringify(store[KEY] || []));
      return vm.runInContext('(() => { const a = Object.create(FSBAnalytics.prototype); a.usageData = rowsForPanel; return a.getAllTimeStats(); })()', context);
    }
  });
}

// Long enough for everything on its way to the storage to get there.
async function settle() { for (let i = 0; i < 400; i++) await new Promise((resolve) => setImmediate(resolve)); }

const priced = (input, output, total, fromProvider = false) => ({ input, output, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total, totalFromProvider: fromProvider } });
const claudeRow = (at) => ({ source: 'mcp', client: 'Claude', tool: 'click', model: 'claude-opus-4-7', tokens_in: 50, tokens_out: 30, ts: at, timestamp: at, inputTokens: 50, outputTokens: 30, cost: 0.001, success: true });
const by = (rows, source, client) => rows.filter((row) => row.source === source && (client === undefined || row.client === client));

test('a run keeps its own actions and the calls other agents make meanwhile', async () => {
  const now = Date.now();
  const w = worker({ [KEY]: Array.from({ length: 5 }, (_, i) => claudeRow(now - 60000 + i)) });
  await w.ready();
  // Eleven model calls, twenty actions, and three calls of Claude in between.
  for (let step = 0; step < 10; step++) {
    w.model(priced(1000, 100, 0.0075));
    await settle();
    await w.action('click');
    await w.action('read_page', step !== 4);
    if (step % 4 === 1) await w.agent('click');
  }
  w.model(priced(1000, 100, 0.0075));
  await settle();
  assert.deepEqual(
    [by(w.rows(), 'automation').length, by(w.rows(), 'mcp', 'Autopilot').length, by(w.rows(), 'mcp', 'Claude').length],
    [11, 20, 8],
    'model calls, the autopilot\'s actions, Claude\'s calls: five from before and three during the run'
  );
  const panel = w.panel();
  assert.equal(panel.totalRequests, 39, 'the panel counts each of them');
  assert.equal(Math.round(panel.successRate * 10) / 10, Math.round((38 / 39) * 1000) / 10, 'the one action that failed shows in the success rate');
});

test('calls that end at the same moment all stay', async () => {
  const w = worker();
  await w.ready();
  for (let i = 0; i < 15; i++) { w.model(priced(10, 1, 0.0001)); void w.action('click'); void w.agent('click'); }
  await settle();
  assert.deepEqual([by(w.rows(), 'automation').length, by(w.rows(), 'mcp', 'Autopilot').length, by(w.rows(), 'mcp', 'Claude').length], [15, 15, 15]);
});

test('figures the user cleared stay cleared', async () => {
  const w = worker({ [KEY]: [claudeRow(Date.now() - 5000)] });
  await w.ready();
  w.model(priced(1000, 100, 0.01));
  await settle();
  await w.clear();
  w.model(priced(2000, 200, 0.02));
  await settle();
  assert.deepEqual(w.rows().map((row) => [row.source, row.inputTokens, row.outputTokens]), [['automation', 2000, 200]], 'only the call made since');
});

test('a run\'s tokens are counted once: by its model calls, not again by its actions', async () => {
  const w = worker();
  await w.ready();
  w.model(priced(20000, 500, 0.1));
  await settle();
  await w.action('read_page');
  await w.action('get_dom_snapshot');
  await w.action('type_text');
  await w.action('a_tool_no_table_knows');
  const actions = by(w.rows(), 'mcp', 'Autopilot');
  assert.equal(actions.length, 4);
  assert.ok(actions.every((row) => row.tokens_in === 0 && row.tokens_out === 0 && row.inputTokens === 0 && row.outputTokens === 0 && row.cost === 0), 'an action has no tokens of its own');
  assert.equal(w.panel().totalTokens, 20500);
  assert.equal(w.panel().totalCost, 0.1);
});

test('an agent that hands a task to the autopilot is not charged a second time for it', async () => {
  const w = worker();
  await w.ready();
  await w.agent('run_task');
  w.model(priced(40000, 1000, 0.3));
  await settle();
  const [handedOver] = by(w.rows(), 'mcp', 'Claude');
  assert.ok(handedOver.tokens_in + handedOver.tokens_out <= 500, 'run_task stands for its words and its answer, got ' + (handedOver.tokens_in + handedOver.tokens_out));
});

test('a call costs what the provider says, and never another model\'s price', async () => {
  const cost = async (usage, settings) => {
    const w = worker();
    await w.ready();
    w.model(usage, settings);
    await settle();
    assert.equal(w.rows().length, 1);
    assert.equal(w.run.usage.cost, w.rows()[0].cost, 'the session and the panel say the same');
    assert.equal(w.run.session.totalCost, w.rows()[0].cost);
    return w.rows()[0].cost;
  };
  const openrouter = { providerKey: 'openrouter', model: 'anthropic/claude-opus-4.6' };
  assert.equal(await cost(priced(20000, 500, 0.1125)), 0.1125, 'the price that came with the reply');
  assert.equal(await cost(priced(20000, 500, 0.0815, true), openrouter), 0.0815, 'what OpenRouter billed');
  assert.equal(await cost(priced(20000, 500, 0, true), { providerKey: 'openrouter', model: 'claude-opus-4-6' }), 0, 'a call the provider billed at nothing is free, whatever a table says');
  // No price with the reply: FSB's own table, for a model it lists.
  const rate = JSON.parse(read('utils/mcp-pricing-data.json')).model_pricing['claude-opus-4-7'];
  const listed = await cost(priced(1000000, 100000, 0), { providerKey: 'custom', model: 'claude-opus-4-7' });
  assert.ok(Math.abs(listed - (rate.input_per_mtok + rate.output_per_mtok / 10)) < 1e-9, 'its listed price, got ' + listed);
  assert.equal(await cost(priced(1000000, 100000, 0), { providerKey: 'custom', model: 'a-model-of-my-own' }), 0, 'an unknown price is 0, not the price of an old Grok');
  assert.equal(await cost({ input: 1000, output: 100 }, { providerKey: 'custom', model: 'a-model-of-my-own' }), 0, 'and so is a reply with no price field at all');
  assert.equal(await cost(priced(1000000, 100000, 3), { providerKey: 'lmstudio', model: 'claude-opus-4-7' }), 0, 'a model on the user\'s own computer costs nothing');
});

test('a row says which model of which provider it was', async () => {
  const w = worker();
  await w.ready();
  w.model(priced(10, 5, 0.001, true), { providerKey: 'openrouter', model: 'x-ai/grok-4.1-fast' });
  await settle();
  const [row] = w.rows();
  assert.deepEqual([row.source, row.provider, row.model, row.inputTokens, row.outputTokens, row.success], ['automation', 'openrouter', 'x-ai/grok-4.1-fast', 10, 5, true]);
  assert.ok(Math.abs(row.timestamp - Date.now()) < 60000);
  assert.equal(w.store.fsbCurrentModel, 'x-ai/grok-4.1-fast');
});

test('rows older than 30 days leave with the next call, whoever makes it', async () => {
  const now = Date.now();
  const old = [claudeRow(now - 31 * DAY), claudeRow(now - 29 * DAY)];
  for (const add of [(w) => w.model(priced(10, 5, 0.001)), (w) => w.agent('click')]) {
    const w = worker({ [KEY]: old });
    await w.ready();
    await add(w);
    await settle();
    assert.equal(w.rows().length, 2, 'the row of 31 days ago is gone, the one of 29 days ago is not');
    assert.equal(w.rows()[0].timestamp, now - 29 * DAY);
  }
});

test('a storage that refuses a row never breaks the run', async () => {
  const w = worker();
  await w.ready();
  const unhandled = [];
  const note = (error) => unhandled.push(error);
  process.on('unhandledRejection', note);
  try {
    w.broken = true;
    w.model(priced(10, 5, 0.001));
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(unhandled, [], 'nothing is left rejected');
    assert.ok(w.errors.length > 0, 'the log says so');
    w.broken = false;
    w.model(priced(20, 5, 0.001));
    await settle();
    assert.deepEqual(w.rows().map((row) => row.inputTokens), [20], 'and the next call is counted');
  } finally {
    process.off('unhandledRejection', note);
  }
});
