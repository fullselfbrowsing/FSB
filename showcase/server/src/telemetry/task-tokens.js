// A receipt is the minimum per-install contribution needed to replace an estimate
// after the raw-event window. Its exact completion minute expires after seven days.
'use strict';

const { isValidUuidV4 } = require('../utils/telemetry-hash');
const { checkPerUuidBudget } = require('../middleware/telemetry-rate-limit');
const DAY = 86400000;
const MINUTE = 60000;
const dimensions = 'client, task_type, source';
const columns = 'tasks, tokens, cached, cache_known_tokens';
const fields = new Set([
  'version',
  'install_uuid',
  'task_id',
  'completed_minute',
  'client',
  'task_type',
  'source',
  'tokens',
  'cached',
  'estimator_version',
  'low',
  'high',
]);
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const dayOf = (ms) => Math.floor(ms / DAY) * DAY;

function initialize(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_token_receipts (
      install_uuid TEXT NOT NULL, task_id TEXT NOT NULL, day INTEGER NOT NULL, minute INTEGER,
      client TEXT NOT NULL, task_type TEXT NOT NULL, source TEXT NOT NULL, tokens INTEGER NOT NULL,
      cached INTEGER, estimator_version INTEGER, low INTEGER, high INTEGER,
      PRIMARY KEY (install_uuid, task_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS task_token_raw_minutes ON task_token_receipts(minute) WHERE minute IS NOT NULL;
    CREATE TABLE IF NOT EXISTS task_token_ip_daily (
      day INTEGER NOT NULL, ip_hash TEXT NOT NULL, install_uuid TEXT NOT NULL, tokens INTEGER NOT NULL,
      PRIMARY KEY(day, ip_hash, install_uuid)
    ) WITHOUT ROWID;
  `);
  for (const table of ['task_token_days', 'task_token_minutes']) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
      timestamp INTEGER NOT NULL, client TEXT NOT NULL, task_type TEXT NOT NULL, source TEXT NOT NULL,
      tasks INTEGER NOT NULL, tokens INTEGER NOT NULL, cached INTEGER NOT NULL, cache_known_tokens INTEGER NOT NULL,
      PRIMARY KEY(timestamp, ${dimensions})
    ) WITHOUT ROWID`);
  }
}

function validate(r, clients) {
  return (
    r &&
    Object.keys(r).every((k) => fields.has(k)) &&
    r.version === 1 &&
    isValidUuidV4(r.install_uuid) &&
    isValidUuidV4(r.task_id) &&
    count(r.completed_minute) &&
    r.completed_minute % MINUTE === 0 &&
    (clients.has(r.client) || r.client === 'Autopilot') &&
    ['fsb_only', 'mixed', 'unknown'].includes(r.task_type) &&
    count(r.tokens) &&
    r.tokens <= 1e9 &&
    (r.cached === null || (count(r.cached) && r.cached <= r.tokens)) &&
    (r.source === 'estimated'
      ? r.estimator_version === 1 &&
        r.cached === null &&
        count(r.low) &&
        count(r.high) &&
        r.low <= r.tokens &&
        r.high >= r.tokens
      : r.source === 'measured' && r.estimator_version === null && r.low === null && r.high === null)
  );
}

function adjust(db, row, sign) {
  for (const [table, timestamp] of [
    ['task_token_days', row.day],
    ['task_token_minutes', row.minute],
  ]) {
    if (timestamp == null) continue;
    db.prepare(
      `INSERT INTO ${table} (timestamp, ${dimensions}, ${columns}) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(timestamp, ${dimensions}) DO UPDATE SET tasks=tasks+excluded.tasks,
      tokens=tokens+excluded.tokens, cached=cached+excluded.cached,
      cache_known_tokens=cache_known_tokens+excluded.cache_known_tokens`
    ).run(
      timestamp,
      row.client,
      row.task_type,
      row.source,
      sign,
      sign * row.tokens,
      sign * (row.cached || 0),
      row.cached == null ? 0 : sign * row.tokens
    );
  }
}

function record(db, r, hash, now = Date.now()) {
  return db.transaction(() => {
    const old = db
      .prepare('SELECT * FROM task_token_receipts WHERE install_uuid=? AND task_id=?')
      .get(r.install_uuid, r.task_id);
    if (old?.source === 'measured') return 204;
    if (old && r.source === 'estimated') {
      // Retries can supply evidence of attribution after an inferred boundary.
      if (
        old.task_type !== 'unknown' ||
        r.task_type === 'unknown' ||
        r.client !== old.client ||
        r.tokens !== old.tokens ||
        r.estimator_version !== old.estimator_version ||
        r.low !== old.low ||
        r.high !== old.high
      )
        return 204;
    }
    if (!old && (r.completed_minute < now - 7 * DAY || r.completed_minute > now + MINUTE)) return 422;
    // Use the original completion bucket for late replacements.
    const row = {
      ...r,
      day: old ? old.day : dayOf(r.completed_minute),
      minute: old ? old.minute : r.completed_minute,
    };
    const day = dayOf(now);
    const budget = db
      .prepare(
        `SELECT count(*) AS installs, coalesce(sum(tokens),0) AS tokens,
      max(install_uuid=?) AS seen FROM task_token_ip_daily WHERE day=? AND ip_hash=?`
      )
      .get(r.install_uuid, day, hash);
    const increase = Math.max(0, r.tokens - (old?.tokens || 0));
    if (
      (!budget.seen && budget.installs >= 20) ||
      budget.tokens + increase > 1e9 ||
      !checkPerUuidBudget(r.install_uuid, now).ok
    )
      return 429;
    db.prepare(
      `INSERT INTO task_token_ip_daily VALUES(?,?,?,?) ON CONFLICT(day, ip_hash, install_uuid)
      DO UPDATE SET tokens=tokens+excluded.tokens`
    ).run(day, hash, r.install_uuid, increase);
    if (old) adjust(db, old, -1);
    adjust(db, row, 1);
    db.prepare(
      `INSERT OR REPLACE INTO task_token_receipts VALUES
      (@install_uuid,@task_id,@day,@minute,@client,@task_type,@source,@tokens,@cached,@estimator_version,@low,@high)`
    ).run(row);
    return 204;
  })();
}

function prune(db, now) {
  db.prepare('UPDATE task_token_receipts SET minute=NULL WHERE minute < ?').run(now - 7 * DAY);
  db.prepare('DELETE FROM task_token_minutes WHERE timestamp < ?').run(now - 7 * DAY);
  db.prepare('DELETE FROM task_token_ip_daily WHERE day < ?').run(dayOf(now));
}

function forget(db, uuid) {
  db.prepare('DELETE FROM task_token_receipts WHERE install_uuid=?').run(uuid);
  db.prepare('DELETE FROM task_token_ip_daily WHERE install_uuid=?').run(uuid);
}

function totals(db, table, start, end) {
  const rows = db
    .prepare(
      `SELECT ${dimensions}, sum(tokens) AS tokens, sum(tasks) AS tasks,
    sum(cached) AS cached, sum(cache_known_tokens) AS known FROM ${table}
    WHERE timestamp BETWEEN ? AND ? GROUP BY ${dimensions} HAVING sum(tasks)>0`
    )
    .all(start, end);
  const result = {
    tokens: 0,
    tasks: 0,
    cached_tokens: 0,
    cache_known_tokens: 0,
    by_client: {},
    by_task_type: { fsb_only: 0, mixed: 0, unknown: 0 },
    by_source: { measured: 0, estimated: 0 },
  };
  for (const r of rows) {
    result.tokens += r.tokens;
    result.tasks += r.tasks;
    result.cached_tokens += r.cached;
    result.cache_known_tokens += r.known;
    result.by_client[r.client] = (result.by_client[r.client] || 0) + r.tokens;
    result.by_task_type[r.task_type] += r.tokens;
    result.by_source[r.source] += r.tokens;
  }
  return result;
}

function headline(db, now) {
  const first = db.prepare('SELECT min(timestamp) AS day FROM task_token_days WHERE tasks>0').get().day;
  return {
    version: 1,
    since: first == null ? null : new Date(first).toISOString().slice(0, 10),
    d30: series(db, now, 30, first),
    cumulative: totals(db, 'task_token_days', 0, dayOf(now)),
    last_24h: totals(db, 'task_token_minutes', Math.floor(now / MINUTE) * MINUTE - DAY + MINUTE, now),
  };
}

function series(
  db,
  now,
  days = 365,
  first = db.prepare('SELECT min(timestamp) AS day FROM task_token_days WHERE tasks>0').get().day
) {
  if (first === null) return [];
  const today = dayOf(now);
  const start = Math.max(first, today - (days - 1) * DAY);
  const values = new Map(
    db
      .prepare(
        `SELECT timestamp, sum(tokens) AS n FROM task_token_days
    WHERE timestamp BETWEEN ? AND ? GROUP BY timestamp`
      )
      .all(start, today)
      .map((row) => [row.timestamp, row.n])
  );
  const points = [];
  for (let timestamp = start; timestamp <= today; timestamp += DAY) {
    points.push({
      day_utc: new Date(timestamp).toISOString().slice(0, 10),
      session_tokens: values.get(timestamp) ?? 0,
    });
  }
  return points;
}

module.exports = { initialize, validate, record, prune, forget, headline, series };
