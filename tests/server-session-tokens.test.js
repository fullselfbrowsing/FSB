'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const express = require('../showcase/server/node_modules/express');
const Database = require('../showcase/server/node_modules/better-sqlite3');
const { initializeDatabase } = require('../showcase/server/src/db/schema');
const Queries = require('../showcase/server/src/db/queries');
const telemetry = require('../showcase/server/src/routes/telemetry');
const { hashIp } = require('../showcase/server/src/utils/telemetry-hash');
const publicStats = require('../showcase/server/src/routes/public-stats');
const serverTasks = require('../showcase/server/src/telemetry/task-tokens');

test('HTTP ingest, erasure and both public windows reconcile across late corrections and retention', async (t) => {
  const db = new Database(':memory:');
  initializeDatabase(db);
  const q = new Queries(db),
    app = express();
  app.use('/api/telemetry', telemetry(db, q, hashIp));
  app.use('/api/public-stats', publicStats(db, q));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = (route, body, headers) =>
    fetch(base + '/api/telemetry/' + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  const uuid = randomUUID(),
    minute = Math.floor(Date.now() / 60000) * 60000;
  const report = {
    version: 1,
    install_uuid: uuid,
    task_id: randomUUID(),
    completed_minute: minute,
    client: 'Grok',
    task_type: 'unknown',
    source: 'estimated',
    tokens: 200,
    cached: null,
    low: 30,
    high: 320,
    estimator_version: 1,
  };
  assert.equal((await send('tasks/v1', { ...report, prompt: 'forbidden' })).status, 400);
  assert.equal((await send('tasks/v1', report, { 'Sec-GPC': '1' })).status, 204);
  assert.equal(serverTasks.headline(db, Date.now()).since, null);
  for (let i = 0; i < 2; i++) assert.equal((await send('tasks/v1', report)).status, 204);
  const measured = {
    ...report,
    task_type: 'mixed',
    source: 'measured',
    tokens: 120,
    cached: 25,
    low: null,
    high: null,
    estimator_version: null,
  };
  for (const r of [
    measured,
    report,
    measured,
    { ...report, client: 'Cursor', task_id: randomUUID(), completed_minute: minute - 86400000 },
  ]) {
    assert.equal((await send('tasks/v1', r)).status, 204);
  }
  const body = await (await fetch(base + '/api/public-stats/global')).json();
  assert.equal(body.tokens_24h, 0);
  for (const [window, total] of [
    [body.session_tokens.cumulative, 320],
    [body.session_tokens.last_24h, 120],
  ]) {
    assert.equal(window.tokens, total);
    for (const grouping of [window.by_client, window.by_task_type, window.by_source]) {
      assert.equal(
        Object.values(grouping).reduce((a, b) => a + b, 0),
        total
      );
    }
    assert.equal(window.cached_tokens, 25);
  }
  const series = await (await fetch(base + '/api/public-stats/global/series')).json();
  assert.equal(
    series.session_series.reduce((n, day) => n + day.session_tokens, 0),
    320
  );
  serverTasks.prune(db, minute + 8 * 86400000);
  assert.equal(db.prepare('SELECT count(minute) AS n FROM task_token_receipts').get().n, 0);
  const old = db.prepare("SELECT task_id FROM task_token_receipts WHERE source='estimated'").get();
  assert.equal(
    serverTasks.record(db, { ...measured, task_id: old.task_id, tokens: 70 }, 'test', minute + 8 * 86400000),
    204
  );
  assert.equal(serverTasks.headline(db, minute + 8 * 86400000).cumulative.tokens, 190);
  assert.equal((await send('forget', { install_uuid: uuid })).status, 204);
  assert.equal(db.prepare('SELECT count(*) AS n FROM task_token_receipts').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM task_token_ip_daily').get().n, 0);
  assert.equal(serverTasks.headline(db, Date.now()).cumulative.tokens, 190);
});

test('the receipt the Android app sends for a voice task is one the server takes and adds once', () => {
  // The same file is the app's own test of what it sends (TaskReporterTest.kt).
  const receipts = require('../android/app/src/test/resources/telemetry/task-receipts.json');
  assert.deepEqual(receipts.map((r) => r.source), ['measured', 'estimated']);
  for (const receipt of receipts) {
    assert.equal(serverTasks.validate(receipt, new Set()), true, receipt.source);
    assert.equal(receipt.client, 'Autopilot');
  }
  const db = new Database(':memory:');
  try {
    initializeDatabase(db);
    const now = receipts[1].completed_minute + 60000;
    for (const receipt of [...receipts, ...receipts]) serverTasks.record(db, receipt, 'hash', now);
    const total = db.prepare('SELECT SUM(tasks) tasks, SUM(tokens) tokens, SUM(cached) cached FROM task_token_days').get();
    assert.deepEqual({ ...total }, { tasks: 2, tokens: 42100, cached: 30500 });
  } finally {
    db.close();
  }
});

test('release verifier accepts independently cached snapshots across the first receipt', async t => {
  const { promisify } = require('node:util');
  const execFile = promisify(require('node:child_process').execFile);
  const app = express();
  const db = new Database(':memory:');
  initializeDatabase(db);
  const now = Date.now();
  const empty = serverTasks.headline(db, now);
  const receipt = {
    version: 1, install_uuid: randomUUID(), task_id: randomUUID(), client: 'Claude', task_type: 'mixed',
    source: 'measured', tokens: 30, cached: 10, low: null, high: null, estimator_version: null,
    completed_minute: Math.floor(now / 60000) * 60000,
  };
  serverTasks.record(db, receipt, 'test', now);
  const first = serverTasks.headline(db, now);
  db.close();
  let headline = empty;
  let series = first.d30;
  app.get('/api/public-stats/global', (_, res) => res.json({
    session_tokens: headline, tokens_total_lifetime: 0, tokens_24h: 0
  }));
  app.get('/api/public-stats/global/series', (_, res) => res.json({ session_series: series }));
  const server = await new Promise(resolve => {
    const http = app.listen(0, '127.0.0.1', () => resolve(http));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const verify = (...args) => execFile(process.execPath, [
    require.resolve('../scripts/session-tokens/verify.mjs'), 'http://127.0.0.1:' + server.address().port, ...args
  ]);
  await verify('--server-ready');
  await assert.rejects(verify(), { code: 2 });
  headline = first;
  series = [];
  await verify();
  series = [{ ...first.d30[0], session_tokens: 20 }];
  await verify('--server-ready');
  headline = { ...first, d30: series };
  await assert.rejects(verify('--server-ready'), { code: 1 });
});
