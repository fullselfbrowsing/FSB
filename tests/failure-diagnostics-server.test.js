'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('../showcase/server/node_modules/express');
const Database = require('../showcase/server/node_modules/better-sqlite3');
const { initializeDatabase } = require('../showcase/server/src/db/schema');
const { createGlobalJsonParser } = require('../showcase/server/src/middleware/global-json-parser');
const { createFailureDiagnosticsRouter } = require('../showcase/server/src/routes/failure-diagnostics');
const { createFailureRecorder } = require('../showcase/server/src/telemetry/failure-diagnostics');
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
  app.use('/api/telemetry/failures', createFailureDiagnosticsRouter(db));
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
    'day_utc', 'fsb_version', 'stage', 'tool', 'reason', 'target_method', 'active_close_override', 'recovery', 'count',
  ]);
  for (const table of ['telemetry_events', 'task_token_receipts', 'task_token_ip_daily']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
  }

  db.exec("CREATE TEMP TRIGGER reject_timeout BEFORE INSERT ON failure_diagnostics_daily WHEN NEW.reason = 'timeout' BEGIN SELECT RAISE(ABORT, 'private SQL error'); END");
  const failed = await post(JSON.stringify(batch(click, { ...click, reason: 'timeout' })));
  assert.equal(failed.status, 500);
  assert.equal(await failed.text(), '');
  assert.equal(db.prepare("SELECT count FROM failure_diagnostics_daily WHERE target_method = 'selector'").get().count, 24);
  assert.equal((await fetch(url)).status, 404);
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
