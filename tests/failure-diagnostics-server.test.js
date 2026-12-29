'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const express = require('../showcase/server/node_modules/express');
const Database = require('../showcase/server/node_modules/better-sqlite3');
const { initializeDatabase } = require('../showcase/server/src/db/schema');
const { createGlobalJsonParser } = require('../showcase/server/src/middleware/global-json-parser');
const { createFailureDiagnosticsRouter, createRefusalLog } = require('../showcase/server/src/routes/failure-diagnostics');
const { initialize, createFailureRecorder } = require('../showcase/server/src/telemetry/failure-diagnostics');
const schema = require('../extension/shared/failure-diagnostics-schema');
const { runHousekeeperTick } = require('../showcase/server/src/telemetry/housekeeper');

const click = {
  stage: 'browser_action', tool: 'click', reason: 'target_not_found',
  target_method: 'selector', recovery: 'unknown', count: 12,
};
const batch = (...failures) => ({ schema_version: 1, fsb_version: '1.0.0', failures });

test('HTTP diagnostics validate the complete payload and store only aggregate counts', async (t) => {
  const db = new Database(':memory:');
  initializeDatabase(db);
  const app = express();
  Object.defineProperty(app.request, 'ip', { get: () => assert.fail('Diagnostics read the connection IP') });
  app.use(createGlobalJsonParser());
  // The refusal log's timer is held here, so the test decides when a window ends.
  const logged = [];
  let endWindow = null;
  const noteRefusal = createRefusalLog({
    write: line => logged.push(line),
    schedule: (flush) => { assert.equal(endWindow, null, 'one timer a window'); endWindow = flush; },
  });
  app.use('/api/telemetry/failures', createFailureDiagnosticsRouter(db, { noteRefusal }));
  app.use(() => assert.fail('Diagnostics escaped into the general request logger'));

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/API/telemetry/failures/v1';
  const post = (raw, headers) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: raw,
  });
  const privateValue = 'user@example.invalid';
  const invalid = [
    {},
    { ...batch(click), install_uuid: privateValue },
    { ...batch(click), fsb_version: privateValue },
    batch(click, { ...click, selector: privateValue }),
    batch({ ...click, reason: privateValue }),
    batch({ ...click, target_method: privateValue }),
    batch({ ...click, tool: 'provider', target_method: 'selector' }),
    batch({ ...click, count: 0 }),
    batch({ ...click, count: 1.1 }),
    batch({ ...click, count: 65536 }),
    batch({ ...click, active_close_override: true }),
    batch(...Array(51).fill(click)),
    batch(),
    { ...batch(click), platform: privateValue },
    { ...batch(click), platform: null },
    { ...batch(click), channel: privateValue },
    batch({ ...click, surface: privateValue }),
    { schema_version: 1, fsb_version: '1.0.0', platform: 'chrome', channel: 'store' },
  ];
  for (const body of invalid) {
    const response = await post(JSON.stringify(body));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid_failure_batch' });
  }
  assert.equal((await post('{"bad"')).status, 400);
  assert.equal((await post(JSON.stringify(batch(click)), { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('x'.repeat(33 * 1024))).status, 413);
  assert.equal((await post('x'.repeat(33 * 1024), { 'Sec-GPC': '1' })).status, 204);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM failure_diagnostics_daily').get().n, 0);

  // Every refusal above is counted under a fixed word. Nothing a sender wrote is kept.
  assert.deepEqual(logged, [], 'nothing is written while the window is open');
  endWindow();
  endWindow = null;
  assert.deepEqual(logged, ['[failure-diagnostics] refused batches: batch_fields=3 body_too_large=1 channel=1 ' +
    'failures=2 fsb_version=1 platform=2 row_active_close_override=1 row_count=3 row_fields=1 row_reason=1 ' +
    'row_surface=1 row_target_method=2 unreadable_body=1 wrong_content_type=1']);
  assert.ok(!logged.join().includes(privateValue));
  logged.length = 0;

  const noShape = { ...click };
  delete noShape.target_method;
  const close = { ...noShape, tool: 'close_tab', reason: 'tab_ownership', count: 1 };
  const success = await post(JSON.stringify(batch(click, noShape, close,
    { ...close, active_close_override: false }, { ...close, active_close_override: true })));
  assert.equal(success.status, 204);
  assert.equal(success.headers.get('cache-control'), 'no-store');
  assert.equal((await post(JSON.stringify(batch(click)))).status, 204);
  assert.deepEqual(db.prepare('SELECT target_method, active_close_override, count FROM failure_diagnostics_daily ORDER BY tool, target_method, active_close_override').all(), [
    { target_method: '', active_close_override: -1, count: 12 },
    { target_method: 'selector', active_close_override: -1, count: 24 },
    { target_method: '', active_close_override: -1, count: 1 },
    { target_method: '', active_close_override: 0, count: 1 },
    { target_method: '', active_close_override: 1, count: 1 },
  ]);
  assert.deepEqual(db.prepare('PRAGMA table_info(failure_diagnostics_daily)').all().map(c => c.name), [
    'day_utc', 'fsb_version', 'platform', 'channel', 'surface', 'stage', 'tool', 'reason', 'target_method',
    'active_close_override', 'recovery', 'count',
  ]);
  assert.equal(endWindow, null, 'an accepted batch opens no window');

  // A sender may say which platform and channel it is, and which surface ran
  // each call. Each is part of the key, and a sender that says nothing is ''.
  const named = (platform, channel, surface) => ({
    ...batch({ ...noShape, tool: 'key', reason: 'target_obscured', surface }), platform, channel,
  });
  for (const body of [named('chrome', 'store', 'mcp'), named('chrome', 'store', 'mcp'),
    named('chrome', 'store', 'autopilot'), named('chrome', 'development', 'mcp'), named('safari', 'store', 'mcp'),
    { ...batch({ ...noShape, tool: 'key', reason: 'target_obscured' }), platform: 'android' },
    batch({ ...noShape, tool: 'key', reason: 'target_obscured' })]) {
    assert.equal((await post(JSON.stringify(body))).status, 204);
  }
  assert.deepEqual(db.prepare(`SELECT platform, channel, surface, count FROM failure_diagnostics_daily
    WHERE tool = 'key' ORDER BY platform, channel, surface`).all(), [
    { platform: '', channel: '', surface: '', count: 12 },
    { platform: 'android', channel: '', surface: '', count: 12 },
    { platform: 'chrome', channel: 'development', surface: 'mcp', count: 12 },
    { platform: 'chrome', channel: 'store', surface: 'autopilot', count: 12 },
    { platform: 'chrome', channel: 'store', surface: 'mcp', count: 24 },
    { platform: 'safari', channel: 'store', surface: 'mcp', count: 12 },
  ]);
  assert.equal(db.prepare("SELECT count FROM failure_diagnostics_daily WHERE tool = 'click' AND target_method = 'selector'").get().count, 24,
    'a batch without the new fields still adds to the row it added to before');

  // What a site's own API answered to a capability call: the five labels
  // added for it are stored like any other.
  const answered = ['signed_out', 'site_error', 'network_error', 'rate_limited', 'response_invalid'];
  const capability = answered.map(reason => (
    { stage: 'browser_action', tool: 'capability', reason, recovery: 'unknown', surface: 'autopilot', count: 3 }));
  assert.equal((await post(JSON.stringify({ ...batch(...capability), platform: 'chrome', channel: 'store' }))).status, 204);
  assert.deepEqual(db.prepare(`SELECT reason, surface, count FROM failure_diagnostics_daily
    WHERE tool = 'capability' ORDER BY reason`).all(),
  [...answered].sort().map(reason => ({ reason, surface: 'autopilot', count: 3 })));
  for (const table of ['telemetry_events', 'task_token_receipts', 'task_token_ip_daily']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
  }

  db.exec("CREATE TEMP TRIGGER reject_timeout BEFORE INSERT ON failure_diagnostics_daily WHEN NEW.reason = 'timeout' BEGIN SELECT RAISE(ABORT, 'private SQL error'); END");
  const failed = await post(JSON.stringify(batch(click, { ...click, reason: 'timeout' })));
  assert.equal(failed.status, 500);
  assert.equal(await failed.text(), '');
  endWindow();
  assert.deepEqual(logged, ['[failure-diagnostics] refused batches: not_stored=1']);
  assert.equal(db.prepare("SELECT count FROM failure_diagnostics_daily WHERE target_method = 'selector'").get().count, 24);
  assert.equal((await fetch(url)).status, 404);
});

test('the label lists hold every label a sender may use, and nothing else passes', () => {
  const row = (change) => ({ stage: 'browser_action', tool: 'other', reason: 'unknown', recovery: 'unknown', count: 1, ...change });
  // 1.1.0's labels must stay valid for as long as an install of it reports.
  const tools110 = ['click', 'type', 'screenshot', 'navigate', 'open_tab', 'close_tab', 'read_page', 'snapshot',
    'execute_js', 'provider', 'task', 'other'];
  const reasons110 = ['target_not_found', 'target_not_ready', 'target_not_editable', 'restricted_page', 'tab_ownership',
    'active_tab_guard', 'invalid_arguments', 'permission_denied', 'route_unavailable', 'bridge_unavailable',
    'page_unresponsive', 'timeout', 'effect_uncertain', 'debugger_busy', 'foreground_required', 'script_policy',
    'provider_auth', 'provider_request', 'provider_error', 'task_failed', 'unknown'];
  const tools = [...tools110, 'key', 'form_control', 'hover', 'scroll', 'wait', 'drag', 'upload', 'tab', 'sheet',
    'vault', 'capability', 'trigger', 'settings'];
  const reasons = [...reasons110, 'target_hidden', 'target_disabled', 'target_unstable', 'target_offscreen',
    'target_obscured', 'capture_failed', 'out_of_bounds', 'script_error', 'blocked_by_prompt', 'navigation_failed',
    'tab_unavailable', 'page_unavailable', 'limit_reached', 'no_effect', 'unexpected_error',
    // What a site's own API answered to a capability call.
    'signed_out', 'site_error', 'network_error', 'rate_limited', 'response_invalid'];
  // The two lists above are the schema's own, label for label: one added to
  // the schema alone would pass every check below without being named here.
  const source = fs.readFileSync(path.join(__dirname, '../extension/shared/failure-diagnostics-schema.js'), 'utf8');
  const listed = (name) => {
    const start = source.indexOf('const ' + name + ' = new Set([');
    assert.notEqual(start, -1, name);
    return [...source.slice(start, source.indexOf(']);', start)).matchAll(/'([a-z_]+)'/g)].map(found => found[1]).sort();
  };
  assert.deepEqual(listed('tools'), [...tools].sort());
  assert.deepEqual(listed('reasons'), [...reasons].sort());
  for (const tool of tools) assert.equal(schema.validRow(row({ tool })), true, tool);
  for (const reason of reasons) assert.equal(schema.validRow(row({ reason })), true, reason);
  for (const surface of ['mcp', 'autopilot']) assert.equal(schema.validRow(row({ surface })), true, surface);
  for (const wrong of ['', 'Click', 'keyboard', 'toString', 'constructor', '__proto__']) {
    assert.equal(schema.validRow(row({ tool: wrong })), false, 'tool ' + wrong);
    assert.equal(schema.validRow(row({ reason: wrong })), false, 'reason ' + wrong);
    assert.equal(schema.validRow(row({ surface: wrong })), false, 'surface ' + wrong);
  }

  // How a target was named is reported for tools that take one, and for no other.
  const targeted = ['click', 'type', 'read_page', 'key', 'form_control', 'hover', 'scroll', 'wait', 'drag', 'upload'];
  for (const tool of tools) {
    assert.equal(schema.validRow(row({ tool, target_method: 'reference' })), targeted.includes(tool), tool);
  }

  const three = { schema_version: 1, fsb_version: '1.1.0', failures: [row()] };
  assert.equal(schema.batchFault(three), null, 'the batch 1.0.0, 1.1.0 and the phone send');
  for (const platform of ['chrome', 'safari', 'android']) assert.equal(schema.batchFault({ ...three, platform }), null);
  for (const channel of ['store', 'development']) assert.equal(schema.batchFault({ ...three, channel }), null);
  assert.equal(schema.batchFault({ ...three, platform: 'firefox' }), 'platform');
  assert.equal(schema.batchFault({ ...three, channel: 'beta' }), 'channel');
  assert.equal(schema.batchFault({ ...three, surface: 'mcp' }), 'batch_fields', 'the surface belongs to a row');
  assert.equal(schema.batchFault({ ...three, schema_version: 2 }), 'schema_version');
  assert.equal(schema.batchFault({ ...three, failures: [row({ platform: 'chrome' })] }), 'row_fields');
  for (const notABatch of [null, undefined, 'x', 1, [], [three]]) {
    assert.equal(schema.batchFault(notABatch), 'batch_fields');
    assert.equal(schema.validateBatch(notABatch), false);
  }
  for (const notARow of [null, undefined, 'x', 1, []]) {
    assert.equal(schema.batchFault({ ...three, failures: [notARow] }), 'row_fields');
  }
});

test('a table from before platform, channel and surface keeps its rows', () => {
  const db = new Database(':memory:');
  try {
    // The table as the release before this one created it.
    db.exec(`
      CREATE TABLE failure_diagnostics_daily (
        day_utc TEXT NOT NULL,
        fsb_version TEXT NOT NULL,
        stage TEXT NOT NULL,
        tool TEXT NOT NULL,
        reason TEXT NOT NULL,
        target_method TEXT NOT NULL,
        active_close_override INTEGER NOT NULL CHECK (active_close_override IN (-1, 0, 1)),
        recovery TEXT NOT NULL,
        count INTEGER NOT NULL CHECK (count > 0),
        PRIMARY KEY (day_utc, fsb_version, stage, tool, reason, target_method, active_close_override, recovery)
      ) WITHOUT ROWID
    `);
    const old = db.prepare(`
      INSERT INTO failure_diagnostics_daily
        (day_utc, fsb_version, stage, tool, reason, target_method, active_close_override, recovery, count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET count = count + excluded.count
    `);
    old.run('2026-12-28', '1.1.0', 'browser_action', 'click', 'target_not_found', 'selector', -1, 'unknown', 33);
    old.run('2026-12-28', '1.1.0', 'setup', 'close_tab', 'tab_ownership', '', 1, 'unknown', 4);
    old.run('2026-12-28', '0.1.0', 'browser_action', 'screenshot', 'unknown', '', -1, 'unknown', 120);
    // A table that an interrupted move left behind must not stop the next one.
    db.exec('CREATE TABLE failure_diagnostics_daily_next (leftover TEXT)');
    const before = db.prepare('SELECT * FROM failure_diagnostics_daily ORDER BY fsb_version, tool').all();

    initialize(db);
    const moved = db.prepare('SELECT * FROM failure_diagnostics_daily ORDER BY fsb_version, tool').all();
    assert.deepEqual(moved, before.map(({ day_utc, fsb_version, ...rest }) => (
      { day_utc, fsb_version, platform: '', channel: '', surface: '', ...rest })));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'failure_diagnostics_daily_%'").get().n, 0);

    // Extension 1.1.0 says nothing new, so its next batch adds to the moved row.
    createFailureRecorder(db)({ schema_version: 1, fsb_version: '1.1.0', failures: [click] }, Date.UTC(2026, 11, 28, 12));
    assert.equal(db.prepare("SELECT count FROM failure_diagnostics_daily WHERE tool = 'click'").get().count, 45);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM failure_diagnostics_daily').get().n, 3);

    // The statement of the release before this one still works on the new
    // table, so a deploy can be rolled back after the move.
    old.run('2026-12-28', '1.1.0', 'browser_action', 'click', 'target_not_found', 'selector', -1, 'unknown', 5);
    assert.equal(db.prepare("SELECT count FROM failure_diagnostics_daily WHERE tool = 'click'").get().count, 50);

    initialize(db);
    initialize(db);
    assert.equal(db.prepare('SELECT sum(count) AS total FROM failure_diagnostics_daily').get().total, 174);
  } finally {
    db.close();
  }
});

test('hourly maintenance retains the newest ninety UTC aggregate days', () => {
  const db = new Database(':memory:');
  try {
    initializeDatabase(db);
    const record = createFailureRecorder(db);
    const day = 86_400_000;
    const now = Date.UTC(2026, 9, 4, 18);
    for (const age of [91, 90, 89, 1, 0]) record(batch(click), now - age * day);
    runHousekeeperTick(db, undefined, now);
    const kept = db.prepare('SELECT day_utc FROM failure_diagnostics_daily ORDER BY day_utc').all()
      .map(row => row.day_utc);
    assert.deepEqual(kept, [89, 1, 0].map(age => new Date(now - age * day).toISOString().slice(0, 10)));
    initializeDatabase(db);
    assert.equal(db.prepare('SELECT sum(count) AS total FROM failure_diagnostics_daily').get().total, 36);
  } finally {
    db.close();
  }
});

test('release verification requires the live receiver signature and the rendered policy', async () => {
  const { verifyFailureDiagnosticsRelease } = await import('../scripts/verify-failure-diagnostics-release.mjs');
  const disclosure = '<p id="failure-diagnostics-disclosure"><strong>Failure diagnostics</strong> are on by default. We keep daily counts for 90 days.</p>';
  const hosting = '<p id="failure-diagnostics-hosting">Fly.io may retain sampled client IP addresses for up to 60 days.</p>';
  function check({ page = disclosure + hosting, status = 400, receiver = { error: 'invalid_failure_batch' } } = {}) {
    return verifyFailureDiagnosticsRelease('http://test.invalid', async (url, options) => {
      assert.equal(options.credentials, 'omit');
      if (url.pathname === '/privacy') return new Response(page, { headers: { 'content-type': 'text/html' } });
      assert.equal(url.pathname, '/api/telemetry/failures/v1');
      assert.equal(options.method, 'POST');
      assert.equal(options.body, '{}');
      return Response.json(receiver, { status });
    });
  }
  await check();
  await assert.rejects(check({ status: 200 }), /receiver/);
  await assert.rejects(check({ receiver: { error: 'invalid_json' } }), /receiver/);
  for (const page of [
    '<app-root></app-root>',
    '<script>' + disclosure + '</script>' + hosting,
    '<!-- ' + disclosure + ' -->' + hosting,
    disclosure.replace('<p ', '<p hidden ') + hosting,
    disclosure.replace('90 days', '7 days') + hosting,
    disclosure,
    disclosure + hosting.replace('60 days', '7 days'),
    disclosure + hosting.replace('<p ', '<p hidden '),
  ]) await assert.rejects(check({ page }), /privacy page/);
});
