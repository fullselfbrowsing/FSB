'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const schema = require('../extension/shared/failure-diagnostics-schema.js');
const classifier = fs.readFileSync(path.join(__dirname, '../extension/utils/failure-classifier.js'), 'utf8');
const source = fs.readFileSync(path.join(__dirname, '../extension/utils/failure-diagnostics.js'), 'utf8');

const example = {stage: 'browser_action', tool: 'click', reason: 'target_not_found', target_method: 'selector', recovery: 'unknown'};
const boundary = (off = false, generation = null) => ({
  values: {fsbFailureDiagnosticsOptOut: off}, failureDiagnosticsGeneration: generation
});

function worker({data = {}, initial = boundary(), ready, version = '1.0.0', post, platform, manifest = {}} = {}) {
  let subscriber;
  // While `reads` is an array, each read of the store waits in it to be let go.
  const held = {reads: null};
  const consent = {
    current: initial, ready,
    async canReportFailures(window) {
      return (data.fsbFailureDiagnosticsConsentGeneration ?? null) === window &&
        !data.fsbTelemetryOptOut && !data.fsbFailureDiagnosticsOptOut && !data.fsbEnterpriseMode;
    },
    subscribe(listener) { subscriber = listener; if (this.current) listener(this.current); }
  };
  const requests = [];
  const navigator = {onLine: true, globalPrivacyControl: false};
  const storage = {
    async get() {
      if (held.reads) await new Promise(release => held.reads.push(release));
      return structuredClone(data);
    },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(keys) { for (const key of keys) delete data[key]; }
  };
  const ctx = {
    chrome: {storage: {local: storage}, runtime: {getManifest: () => ({version, ...manifest})}},
    FsbEnterpriseMode: consent, FsbFailureDiagnosticsSchema: schema,
    ...(platform ? {FsbPlatform: {id: platform}} : {}),
    navigator, AbortController, setTimeout, clearTimeout,
    fetch: async (url, init) => {
      requests.push({url, body: JSON.parse(init.body), credentials: init.credentials});
      if (post) return post(init);
      return {ok: true};
    }
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  vm.runInContext(classifier, ctx);
  return {
    ...ctx.fsbFailureDiagnostics, classify: ctx.FsbFailureClassifier, data, requests, navigator, storage, held,
    change(state) {
      const prev = consent.current;
      consent.current = state;
      data.fsbFailureDiagnosticsConsentGeneration = state.failureDiagnosticsGeneration;
      subscriber(state, prev);
    }
  };
}

test('enabled by default after resolution, only exact approved groups are persisted and sent', async () => {
  const w = worker({initial: null});
  await w.record(example);
  w.change(boundary());
  const secret = 'example@example.invalid /private/secret?pin=1234';
  for (const field of [...Object.keys(example), 'error', 'stack', 'args', 'tab_id', 'selector', 'url', 'transcript']) {
    await w.record({...example, [field]: secret});
  }
  await w.flush();
  assert.equal(w.requests.length, 0);
  await Promise.all([w.record(example), w.record(example)]);
  assert.ok(!JSON.stringify(w.data).includes(secret));
  await w.flush();
  assert.deepEqual(w.requests, [{
    url: 'https://full-selfbrowsing.com/api/telemetry/failures/v1', credentials: 'omit',
    body: {schema_version: 1, fsb_version: '1.0.0', failures: [{...example, count: 2}]}
  }]);
  await w.flush();
  assert.equal(w.requests.length, 1);
});

test('retains offline counts across restarts and assigns the manifest version at observation', async () => {
  const w = worker();
  w.navigator.onLine = false;
  await w.record(example);
  await w.flush();
  assert.equal(w.requests.length, 0);
  const resumed = worker({data: w.data, version: '1.0.1'});
  await resumed.record(example);
  await Promise.all([resumed.flush(), resumed.flush()]);
  await resumed.flush();
  assert.deepEqual(resumed.requests.map(r => [r.body.fsb_version, r.body.failures[0].count]), [['1.0.0', 1], ['1.0.1', 1]]);
});

test('revocation discards counts, aborts a pending send, and never replays the disabled interval', async () => {
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  let aborted = false;
  const w = worker({post(init) {
    entered();
    return new Promise(resolve => init.signal.addEventListener('abort', () => { aborted = true; resolve(); }));
  }});
  await w.record(example);
  const sending = w.flush();
  await started;
  w.change(boundary(true, 'disabled'));
  await w.record(example);
  w.change(boundary(false, 'new-window'));
  await sending;
  await w.flush();
  assert.equal(aborted, true);
  assert.equal(w.requests.length, 1);
  assert.ok(!w.data.fsbFailureCounts?.length);
  await w.record(example);
  assert.equal(w.data.fsbFailureCounts[0].failures[0].count, 1);
});

test('a missed consent transition or GPC invalidates durable pre-restart counts', async () => {
  const w = worker();
  await w.record(example);
  const restarted = worker({data: w.data, initial: boundary(false, 'new-window')});
  await restarted.flush();
  assert.equal(restarted.requests.length, 0);
  assert.ok(!restarted.data.fsbFailureCounts?.length);
  await restarted.record(example);
  restarted.navigator.globalPrivacyControl = true;
  await restarted.flush();
  await restarted.record(example);
  restarted.navigator.globalPrivacyControl = false;
  await restarted.flush();
  assert.equal(restarted.requests.length, 0);
});

test('a lost response is never retried and uncleared storage prevents sending', async () => {
  const w = worker({post() { throw Error('acknowledgement lost'); }});
  await w.record(example);
  const set = w.storage.set;
  w.storage.set = async () => { throw Error('unavailable'); };
  await w.flush();
  assert.equal(w.requests.length, 0);
  w.storage.set = set;
  await w.flush();
  const next = worker({data: w.data});
  await next.flush();
  assert.equal(w.requests.length, 1);
  assert.equal(next.requests.length, 0);
});

test('revalidates persisted counters and rejects arbitrary data before transmission', async () => {
  const w = worker();
  await w.record(example);
  w.data.fsbFailureCounts[0].failures[0].private = 'private@example.invalid';
  await w.flush();
  assert.equal(w.requests.length, 0);
  assert.ok(!JSON.stringify(w.data).includes('private@example.invalid'));
});


test('real action classification cannot send raw tool inputs, injected error text, or an identifier', async () => {
  const w = worker();
  const secret = 'https://private.invalid/account?email=person@example.invalid';
  const payload = {tool: 'click', agentId: secret, params: {selector: secret, text: secret}};
  w.classify.mcp('mcp:execute-action', payload, {success: true, result: secret});
  await w.flush();
  assert.equal(w.requests.length, 0);
  w.classify.mcp('mcp:execute-action', payload, {
    success: false, code: 'ELEMENT_NOT_FOUND', error: secret, stack: secret, result: {url: secret}
  });
  await w.flush();
  assert.equal(w.requests.length, 1);
  assert.deepEqual(w.requests[0].body.failures, [{...example, surface: 'mcp', count: 1}]);
  assert.ok(!JSON.stringify([w.data, w.requests]).includes(secret));
});

test('a batch says which build sent it, and a row says which surface ran the call', async () => {
  const store = {update_url: 'https://clients2.google.com/service/update2/crx'};
  const sent = async (options) => {
    const w = worker(options);
    await w.record(example);
    await w.flush();
    assert.equal(schema.validateBatch(w.requests[0].body), true);
    const {failures, ...build} = w.requests[0].body;
    return build;
  };
  assert.deepEqual(await sent({platform: 'chrome', manifest: store, version: '1.1.1'}),
    {schema_version: 1, fsb_version: '1.1.1', platform: 'chrome', channel: 'store'});
  assert.deepEqual(await sent({platform: 'chrome', version: '1.1.1'}),
    {schema_version: 1, fsb_version: '1.1.1', platform: 'chrome', channel: 'development'});
  // Safari's manifest never has update_url, so the channel is not known there.
  assert.deepEqual(await sent({platform: 'safari', version: '1.1.1'}),
    {schema_version: 1, fsb_version: '1.1.1', platform: 'safari'});
  assert.deepEqual(await sent({platform: 'safari', manifest: store}),
    {schema_version: 1, fsb_version: '1.0.0', platform: 'safari'});
  // A platform the server does not know would refuse the whole batch.
  assert.deepEqual(await sent({platform: 'firefox', manifest: store}), {schema_version: 1, fsb_version: '1.0.0'});

  const w = worker({platform: 'chrome', manifest: store});
  w.classify.mcp('mcp:execute-action', {tool: 'click', params: {selector: '#a'}}, {success: false, code: 'ELEMENT_NOT_FOUND'});
  w.classify.action('click', {selector: '#a'}, {success: false, code: 'ELEMENT_NOT_FOUND'});
  w.classify.action('click', {selector: '#a'}, {success: false, code: 'ELEMENT_NOT_FOUND'});
  await w.record(example);
  await w.flush();
  assert.deepEqual(w.requests[0].body.failures, [
    {...example, surface: 'mcp', count: 1}, {...example, surface: 'autopilot', count: 2}, {...example, count: 1},
  ]);
});

test('counts queued by the release before are sent as they were, apart from new ones', async () => {
  const queued = {schema_version: 1, fsb_version: '1.1.0', failures: [{...example, count: 7}]};
  const w = worker({data: {fsbFailureCounts: [structuredClone(queued)]}, version: '1.1.0', platform: 'chrome'});
  await w.record(example);
  await w.flush();
  await w.flush();
  assert.deepEqual(w.requests.map(r => r.body), [queued,
    {schema_version: 1, fsb_version: '1.1.0', platform: 'chrome', channel: 'development', failures: [{...example, count: 1}]}]);
});

test('a batch the rate limiter refused is put back; any other answer is final', async () => {
  let status = 429;
  let offWhileSending = false;
  const w = worker({post: () => {
    if (offWhileSending) w.data.fsbFailureDiagnosticsOptOut = true;
    return {ok: status < 400, status};
  }});
  await w.record(example);
  await w.flush();
  assert.equal(w.requests.length, 1);
  assert.equal(w.data.fsbFailureCounts[0].failures[0].count, 1, 'the refused batch is back in the queue');
  await w.record(example);
  await w.record({...example, tool: 'type'});
  status = 204;
  await w.flush();
  assert.equal(w.requests.length, 2);
  assert.deepEqual(w.requests[1].body.failures.map(row => [row.tool, row.count]), [['click', 2], ['type', 1]],
    'what failed while the batch was away is added to it');
  assert.ok(!w.data.fsbFailureCounts.length);

  // A server error may have been answered after the counts were stored.
  for (status of [500, 502, 400, 404]) {
    await w.record(example);
    const before = w.requests.length;
    await w.flush();
    assert.equal(w.requests.length, before + 1);
    assert.ok(!w.data.fsbFailureCounts.length, status + ' is not sent again');
  }

  // A refused batch is not put back when the user turned reporting off meanwhile,
  status = 429;
  await w.record(example);
  offWhileSending = true;
  const before = w.requests.length;
  await w.flush();
  assert.equal(w.requests.length, before + 1);
  assert.ok(!w.data.fsbFailureCounts.length);
  // nor when the queue filled up while it was away.
  const full = worker({post() {
    full.data.fsbFailureCounts = ['1.0.1', '1.0.2', '1.0.3', '1.0.4'].map(fsb_version => (
      {schema_version: 1, fsb_version, failures: [{...example, count: 1}]}));
    return {ok: false, status: 429};
  }});
  await full.record(example);
  await full.flush();
  assert.deepEqual(full.data.fsbFailureCounts.map(batch => batch.fsb_version), ['1.0.1', '1.0.2', '1.0.3', '1.0.4']);
});

test('a refused batch goes back to the front of the queue, before a newer build\'s', async () => {
  // Two batches wait: one that build 1.0.0 left, and one of build 1.0.1.
  const older = worker();
  await older.record(example);
  let status = 429;
  const w = worker({data: older.data, version: '1.0.1', post: () => ({ok: status < 400, status})});
  await w.record({...example, tool: 'type'});
  const queued = () => w.data.fsbFailureCounts.map(batch => [batch.fsb_version, batch.failures.map(row => row.tool).join()]);
  assert.deepEqual(queued(), [['1.0.0', 'click'], ['1.0.1', 'type']]);
  await w.flush();
  assert.deepEqual(w.requests.map(r => r.body.fsb_version), ['1.0.0'], 'the oldest batch is sent first');
  assert.deepEqual(queued(), [['1.0.0', 'click'], ['1.0.1', 'type']], 'and, refused, it is the first again');
  status = 204;
  await w.flush();
  await w.flush();
  assert.deepEqual(w.requests.map(r => r.body.fsb_version), ['1.0.0', '1.0.0', '1.0.1'],
    'so the next flush sends the same batch, and the newer one after it');
  assert.ok(!w.data.fsbFailureCounts.length);
});

test('a failure recorded while a refused batch is on its way back loses neither', async () => {
  const turns = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  // Which of the two reaches the store first is the caller's timing, so both orders are run.
  for (const recordFirst of [true, false]) {
    let answer;
    const w = worker({post: () => new Promise(resolve => { answer = resolve; })});
    await w.record(example);
    const flushing = w.flush();
    await turns();
    assert.equal(typeof answer, 'function', 'the batch is on its way');
    assert.deepEqual(w.data.fsbFailureCounts, [], 'and out of the queue while it is');
    // From here every read of the store waits, so the put-back and the new
    // failure are both under way before either writes.
    w.held.reads = [];
    let recording;
    if (recordFirst) recording = w.record({...example, tool: 'type'});
    answer({ok: false, status: 429});
    await turns();
    if (!recordFirst) recording = w.record({...example, tool: 'type'});
    await turns();
    const waiting = w.held.reads;
    w.held.reads = null;
    for (const release of waiting) release();
    await Promise.all([flushing, recording]);
    assert.deepEqual(w.data.fsbFailureCounts.flatMap(batch => batch.failures).map(row => [row.tool, row.count]).sort(),
      [['click', 1], ['type', 1]], recordFirst ? 'the failure was recorded first' : 'the put-back began first');
  }
});


test('an alarm waking a cold worker waits for consent before claiming retained failures', async () => {
  const prior = worker();
  await prior.record(example);
  let resolve;
  const ready = new Promise(done => { resolve = done; });
  const cold = worker({data: prior.data, initial: null, ready});
  const alarm = cold.flush();
  assert.equal(cold.requests.length, 0);
  cold.change(boundary());
  resolve();
  await alarm;
  assert.deepEqual(cold.requests[0].body.failures, [{...example, count: 1}]);
});


test('delayed settings notifications cannot leak a batch after users disable reporting', async () => {
  for (const key of ['fsbTelemetryOptOut', 'fsbFailureDiagnosticsOptOut', 'fsbEnterpriseMode']) {
    const w = worker();
    await w.record(example);
    w.data[key] = true;
    // The worker still sees its old in-memory policy, as during onChanged delivery.
    await w.record(example);
    await w.flush();
    assert.equal(w.requests.length, 0);
    assert.equal(w.data.fsbFailureCounts[0].failures[0].count, 1);
  }
  const w = worker();
  await w.record(example);
  const commit = w.storage.set;
  w.storage.set = async values => {
    await commit(values);
    w.data.fsbFailureDiagnosticsOptOut = true;
  };
  await w.flush();
  assert.equal(w.requests.length, 0);
});


test('going offline while a batch is claimed restores it before the next write', async () => {
  const w = worker();
  await w.record(example);
  const commit = w.storage.set;
  w.storage.set = async values => {
    await commit(values);
    if (!values.fsbFailureCounts.length) w.navigator.onLine = false;
  };
  await w.flush();
  assert.equal(w.requests.length, 0);
  w.storage.set = commit;
  w.navigator.onLine = true;
  await w.record(example);
  await w.flush();
  assert.equal(w.requests[0].body.failures[0].count, 2);
});
