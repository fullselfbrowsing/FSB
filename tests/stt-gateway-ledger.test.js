/**
 * Hosted voice transcription -- accounting on the server SQLite db.
 *
 * Covers showcase/server/src/stt/ledger.js, the stt_* tables in
 * src/db/schema.js and the guarded prune step in src/telemetry/housekeeper.js:
 *   - the three tables exist with exactly the documented columns, none of
 *     which can hold audio, a transcript, a voice ID or an IP, and a second
 *     initializeDatabase changes nothing;
 *   - UTC month and day keys, including year boundaries;
 *   - the voice key is a domain-separated hash, never the ID;
 *   - a new voice key is admitted in one transaction, counted per IP hash per
 *     day, and a key seen this month or last month is never new;
 *   - metering adds seconds per key and per month, splits cost by source and
 *     feeds the month's spend ceiling; failures and refusals are bounded;
 *   - retention keeps this month and last month of usage, today and yesterday
 *     of new-ID counts, and 400 days of monthly rows;
 *   - the housekeeper prunes in its own guarded step with a fixed log line;
 *   - the attempt log line is allowlisted and never carries an ID or text;
 *   - invalid input throws fixed messages that never quote the value.
 *
 * Needs showcase/server's better-sqlite3: run it on the Node that built it.
 *
 * Run: node tests/stt-gateway-ledger.test.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER_DIR = path.join(ROOT, 'showcase', 'server');
const SERVER_NM = path.join(SERVER_DIR, 'node_modules');
const STT_DIR = path.join(SERVER_DIR, 'src', 'stt');

const Database = require(require.resolve('better-sqlite3', { paths: [SERVER_NM] }));
const { initializeDatabase } = require(path.join(SERVER_DIR, 'src', 'db', 'schema'));
const ledger = require(path.join(STT_DIR, 'ledger.js'));
const { CONTRACT } = require(path.join(STT_DIR, 'contract.js'));

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function deepEqual(a, b) {
  try { assert.deepStrictEqual(a, b); return true; } catch (_e) { return false; }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}
function approx(a, b) {
  return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9;
}

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0); // 2026-12-16 12:00 UTC
const ONE_DAY_MS = 86400000;
const VOICE_ID = '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b';
const OTHER_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const IP_A = '0123456789abcdef';
const IP_B = 'fedcba9876543210';

const EXPECTED_COLUMNS = {
  stt_usage: ['voice_key', 'month', 'seconds', 'requests'],
  stt_monthly: ['month', 'outcome', 'requests', 'seconds', 'bytes', 'cost_provider_usd', 'cost_estimate_usd',
    'cap_accrued_usd'],
  stt_ip_new_ids: ['day_utc', 'ip_hash', 'count'],
};

function quietly(fn) {
  const originalLog = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = originalLog;
  }
}

function freshDb() {
  const db = new Database(':memory:');
  quietly(() => initializeDatabase(db));
  return db;
}

function columns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

function throwsFixed(fn, field, secret) {
  try {
    fn();
    return false;
  } catch (error) {
    return error instanceof TypeError && error.message === `stt ledger: invalid ${field}`
      && (secret === undefined || !error.message.includes(String(secret)));
  }
}

function newcomer(over) {
  return Object.assign({
    voiceKey: ledger.voiceKeyFor(VOICE_ID),
    month: ledger.monthKey(NOW),
    previousMonth: ledger.previousMonthKey(NOW),
    dayUtc: ledger.dayUtcKey(NOW),
    ipHash: IP_A,
    maxNewIds: 2,
  }, over || {});
}
const reserve = (db, over) => ledger.reserveNewVoiceId(db, newcomer(over));
const peek = (db, over) => ledger.peekVoiceId(db, newcomer(over));

function meter(db, over) {
  return ledger.meterTranscription(db, Object.assign({
    voiceKey: ledger.voiceKeyFor(VOICE_ID),
    month: ledger.monthKey(NOW),
    seconds: 10,
    bytes: 40000,
    costUsd: 0.00003,
    costSource: 'provider',
    capUsd: 0.00003,
  }, over || {}));
}

// ---------------------------------------------------------------------------
function schemaSection() {
  console.log('\n--- schema ---');
  const db = freshDb();
  for (const [table, expected] of Object.entries(EXPECTED_COLUMNS)) {
    check(`${table} has exactly the documented columns`, deepEqual(columns(db, table), expected), show(columns(db, table)));
  }
  const all = [].concat(...Object.keys(EXPECTED_COLUMNS).map((t) => columns(db, t)));
  check('no stt column can hold audio, text, a voice ID or an IP',
    all.every((c) => !/audio|text|transcript|voice_id|^ip$|ip_address|address/.test(c)), show(all));

  const pk = db.prepare('PRAGMA table_info(stt_usage)').all().filter((c) => c.pk > 0)
    .sort((a, b) => a.pk - b.pk).map((c) => c.name);
  check('stt_usage is keyed by (voice_key, month)', deepEqual(pk, ['voice_key', 'month']), show(pk));
  const ipPk = db.prepare('PRAGMA table_info(stt_ip_new_ids)').all().filter((c) => c.pk > 0)
    .sort((a, b) => a.pk - b.pk).map((c) => c.name);
  check('stt_ip_new_ids is keyed by (day_utc, ip_hash)', deepEqual(ipPk, ['day_utc', 'ip_hash']), show(ipPk));
  const unique = db.prepare('PRAGMA index_list(stt_monthly)').all().filter((i) => i.unique === 1)
    .map((i) => db.prepare(`PRAGMA index_info(${JSON.stringify(i.name)})`).all().map((c) => c.name));
  check('stt_monthly is UNIQUE(month, outcome)', unique.some((cols) => deepEqual(cols, ['month', 'outcome'])), show(unique));

  const master = () => db.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all();
  const before = master();
  let threw = false;
  try {
    quietly(() => initializeDatabase(db));
  } catch (_e) {
    threw = true;
  }
  check('a second initializeDatabase does not throw', !threw);
  check('a second initializeDatabase changes no table or index', deepEqual(before, master()));
  const others = before.filter((r) => r.type === 'table' && !r.name.startsWith('stt_'));
  check('no other table definition mentions stt_', others.every((r) => !String(r.sql || '').includes('stt_')));
  for (const table of ['telemetry_events', 'jev_daily', 'jev_decisions', 'github_cache']) {
    check(`existing table ${table} still exists`, before.some((r) => r.type === 'table' && r.name === table));
  }
}

function calendarSection() {
  console.log('\n--- calendar keys ---');
  check('monthKey', ledger.monthKey(NOW) === '2026-12');
  check('previousMonthKey', ledger.previousMonthKey(NOW) === '2026-11');
  check('previousMonthKey across a year', ledger.previousMonthKey(Date.UTC(2027, 0, 3)) === '2026-12');
  check('resetsAt is the first of next month, UTC', ledger.resetsAt(NOW) === '2027-01-01T00:00:00.000Z');
  check('resetsAt mid-year', ledger.resetsAt(Date.UTC(2026, 5, 30, 23, 59, 59)) === '2026-07-01T00:00:00.000Z');
  check('resetsAt at the last instant of a month', ledger.resetsAt(Date.UTC(2027, 0, 1) - 1) === '2027-01-01T00:00:00.000Z');
  check('nextUtcMidnight', ledger.nextUtcMidnight(NOW) === '2026-12-17T00:00:00.000Z');
  check('nextUtcMidnight at year end', ledger.nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 0)) === '2027-01-01T00:00:00.000Z');
  check('dayUtcKey', ledger.dayUtcKey(NOW) === '2026-12-16');
  check('a non-finite time throws a fixed message', throwsFixed(() => ledger.monthKey(NaN), 'nowMs'));
}

function voiceKeySection() {
  console.log('\n--- voice key ---');
  const key = ledger.voiceKeyFor(VOICE_ID);
  check('the voice key is 32 lower-case hex characters', /^[0-9a-f]{32}$/.test(key), key);
  check('the voice key is deterministic', ledger.voiceKeyFor(VOICE_ID) === key);
  check('the voice key ignores case', ledger.voiceKeyFor(VOICE_ID.toUpperCase()) === key);
  check('different IDs give different keys', ledger.voiceKeyFor(OTHER_ID) !== key);
  const plain = require('crypto').createHash('sha256').update(VOICE_ID).digest('hex').slice(0, 32);
  check('the voice key is domain-separated from a plain hash', key !== plain);
  check('the voice key never contains the ID', !key.includes(VOICE_ID.replace(/-/g, '').slice(0, 8)));
  check('a non-string ID throws a fixed message', throwsFixed(() => ledger.voiceKeyFor(42), 'voiceId'));
  check('an over-long ID throws a fixed message', throwsFixed(() => ledger.voiceKeyFor('x'.repeat(65)), 'voiceId'));
}

function reserveSection() {
  console.log('\n--- new voice IDs ---');
  const db = freshDb();
  check('a new key is reserved', reserve(db) === 'reserved');
  check('the reservation inserts an empty usage row',
    deepEqual(db.prepare('SELECT seconds, requests FROM stt_usage').all(), [{ seconds: 0, requests: 0 }]));
  check('the same key again is existing', reserve(db) === 'existing');
  check('an existing key does not bump the network count',
    db.prepare('SELECT count FROM stt_ip_new_ids').get().count === 1);
  check('a second new key from the same network is reserved',
    reserve(db, { voiceKey: ledger.voiceKeyFor(OTHER_ID) }) === 'reserved');
  const third = ledger.voiceKeyFor('11111111-2222-4333-8444-555555555555');
  check('a third new key from the same network hits the limit', reserve(db, { voiceKey: third }) === 'limit');
  check('a refused key gets no usage row',
    db.prepare('SELECT COUNT(*) AS n FROM stt_usage WHERE voice_key = ?').get(third).n === 0);
  check('the network count stops at the limit', db.prepare('SELECT count FROM stt_ip_new_ids').get().count === 2);
  check('another network is counted on its own', reserve(db, { voiceKey: third, ipHash: IP_B }) === 'reserved');
  const tomorrow = NOW + ONE_DAY_MS;
  const fourth = ledger.voiceKeyFor('66666666-7777-4888-9999-aaaaaaaaaaaa');
  check('the next day the first network may bring new keys again',
    reserve(db, { voiceKey: fourth, dayUtc: ledger.dayUtcKey(tomorrow) }) === 'reserved');

  const db2 = freshDb();
  db2.prepare('INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, 50, 3)')
    .run(ledger.voiceKeyFor(VOICE_ID), ledger.previousMonthKey(NOW));
  check('a key with a row last month is existing on the 1st',
    reserve(db2, { maxNewIds: 1, ipHash: IP_B }) === 'existing');
  check('an existing key from last month costs the network nothing',
    db2.prepare('SELECT COUNT(*) AS n FROM stt_ip_new_ids').get().n === 0);
  check('no row has a voice key next to an IP hash',
    columns(db, 'stt_ip_new_ids').every((c) => c !== 'voice_key') && columns(db, 'stt_usage').every((c) => c !== 'ip_hash'));

  // A look decides the same and writes nothing.
  const db3 = freshDb();
  const looked = () => show(['stt_usage', 'stt_ip_new_ids'].map((table) => db3.prepare(`SELECT * FROM ${table}`).all()));
  const empty = looked();
  check('a look finds a key new, as often as it is asked', peek(db3) === 'new' && peek(db3, { maxNewIds: 1 }) === 'new' && peek(db3) === 'new');
  check('a look writes no row', looked() === empty, looked());
  reserve(db3);
  const taken = looked();
  check('a look finds a reserved key existing', peek(db3) === 'existing' && peek(db3, { maxNewIds: 1 }) === 'existing');
  check('a look finds the limit', peek(db3, { voiceKey: third, maxNewIds: 1 }) === 'limit' && peek(db3, { voiceKey: third }) === 'new');
  check('and leaves the count as it was', looked() === taken, looked());

  const bad = [
    [{ voiceKey: VOICE_ID }, 'voiceKey', VOICE_ID],
    [{ month: '2026-13' }, 'month'],
    [{ previousMonth: 'last' }, 'previousMonth'],
    [{ dayUtc: '2026/12/16' }, 'dayUtc'],
    [{ ipHash: '203.0.113.9' }, 'ipHash', '203.0.113.9'],
    [{ maxNewIds: 0 }, 'maxNewIds'],
    [{ maxNewIds: 1.5 }, 'maxNewIds'],
  ];
  for (const [over, field, secret] of bad) {
    check(`reserveNewVoiceId refuses a bad ${field}`, throwsFixed(() => reserve(freshDb(), over), field, secret));
    check(`peekVoiceId refuses a bad ${field}`, throwsFixed(() => peek(freshDb(), over), field, secret));
  }
  check('reserveNewVoiceId refuses a non-object', throwsFixed(() => ledger.reserveNewVoiceId(db, null), 'entry'));
  check('peekVoiceId refuses a non-object', throwsFixed(() => ledger.peekVoiceId(db, null), 'entry'));
}

function meterSection() {
  console.log('\n--- metering ---');
  const db = freshDb();
  const key = ledger.voiceKeyFor(VOICE_ID);
  const month = ledger.monthKey(NOW);
  check('a key with no row has used 0 seconds', ledger.usageSeconds(db, key, month) === 0);
  reserve(db);
  check('the first meter returns the key\'s total', approx(meter(db), 10));
  check('a second meter adds up', approx(meter(db, { seconds: 2.5, costUsd: 0.0000075, costSource: 'estimate',
    capUsd: 0.0000275 }), 12.5));
  check('usageSeconds reads the total', approx(ledger.usageSeconds(db, key, month), 12.5));
  check('another month starts at 0', ledger.usageSeconds(db, key, '2027-01') === 0);
  const usage = db.prepare('SELECT requests FROM stt_usage WHERE voice_key = ? AND month = ?').get(key, month);
  check('requests are counted per key', usage.requests === 2, show(usage));
  const ok = db.prepare("SELECT * FROM stt_monthly WHERE month = ? AND outcome = 'ok'").get(month);
  check('the month\'s ok row counts requests, seconds and bytes',
    ok.requests === 2 && approx(ok.seconds, 12.5) && ok.bytes === 80000, show(ok));
  check('cost is split by source',
    approx(ok.cost_provider_usd, 0.00003) && approx(ok.cost_estimate_usd, 0.0000075), show(ok));
  check('monthSpendUsd sums the cap accrual', approx(ledger.monthSpendUsd(db, month), 0.0000575));

  ledger.recordAttemptFailure(db, { month, outcome: 'timeout', bytes: 4000, capUsd: 0.000011 });
  ledger.recordAttemptFailure(db, { month, outcome: 'upstream_unavailable', bytes: 4000, capUsd: 0 });
  check('a timeout accrues toward the ceiling', approx(ledger.monthSpendUsd(db, month), 0.0000685));
  const timeout = db.prepare("SELECT * FROM stt_monthly WHERE outcome = 'timeout'").get();
  check('a failure row counts the request and bytes, no seconds',
    timeout.requests === 1 && timeout.bytes === 4000 && timeout.seconds === 0, show(timeout));
  ledger.recordRefusal(db, { month, outcome: 'quota_exhausted' });
  ledger.recordRefusal(db, { month, outcome: 'quota_exhausted' });
  const refused = db.prepare("SELECT requests, cap_accrued_usd FROM stt_monthly WHERE outcome = 'quota_exhausted'").get();
  check('refusals share one bounded row per month and reason', refused.requests === 2 && refused.cap_accrued_usd === 0);
  check('every monthly outcome is a contract member',
    db.prepare('SELECT outcome FROM stt_monthly').all().every((r) => r.outcome === 'ok' || CONTRACT.GATEWAY_REASONS.includes(r.outcome)));
  check('the outcome list is ok plus every gateway reason', deepEqual(ledger.OUTCOMES, ['ok', ...CONTRACT.GATEWAY_REASONS]));

  const bad = [
    [{ voiceKey: 'short' }, 'voiceKey'],
    [{ month: '26-12' }, 'month'],
    [{ seconds: -1 }, 'seconds'],
    [{ seconds: Infinity }, 'seconds'],
    [{ seconds: ledger.MAX_METERED_SECONDS + 1 }, 'seconds'],
    [{ bytes: 1.5 }, 'bytes'],
    [{ costUsd: -0.1 }, 'costUsd'],
    [{ costSource: 'guess' }, 'costSource'],
    [{ capUsd: NaN }, 'capUsd'],
  ];
  for (const [over, field] of bad) {
    check(`meterTranscription refuses a bad ${field}`, throwsFixed(() => meter(db, over), field));
  }
  check('recordAttemptFailure refuses ok', throwsFixed(() => ledger.recordAttemptFailure(db, { month, outcome: 'ok', bytes: 0, capUsd: 0 }), 'outcome'));
  check('recordAttemptFailure refuses a client-only reason',
    throwsFixed(() => ledger.recordAttemptFailure(db, { month, outcome: 'network_error', bytes: 0, capUsd: 0 }), 'outcome'));
  check('recordRefusal refuses an unknown outcome',
    throwsFixed(() => ledger.recordRefusal(db, { month, outcome: 'DROP TABLE' }), 'outcome', 'DROP TABLE'));
  check('a failed meter writes nothing',
    db.prepare("SELECT requests FROM stt_monthly WHERE outcome = 'ok'").get().requests === 2);
}

function pruneSection() {
  console.log('\n--- retention ---');
  const db = freshDb();
  const key = ledger.voiceKeyFor(VOICE_ID);
  const insertUsage = db.prepare('INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, 1, 1)');
  for (const month of ['2026-10', '2026-11', '2026-12']) insertUsage.run(key, month);
  const insertIp = db.prepare('INSERT INTO stt_ip_new_ids (day_utc, ip_hash, count) VALUES (?, ?, 1)');
  for (const day of ['2026-12-14', '2026-12-15', '2026-12-16']) insertIp.run(day, IP_A);
  const insertMonthly = db.prepare("INSERT INTO stt_monthly (month, outcome, requests) VALUES (?, 'ok', 1)");
  for (const month of ['2025-10', '2025-11', '2026-12']) insertMonthly.run(month);

  const counts = ledger.pruneSttLedger(db, NOW);
  check('prune reports what it deleted', deepEqual(counts, { usage: 1, newIds: 1, monthly: 1 }), show(counts));
  check('usage keeps this month and last month',
    deepEqual(db.prepare('SELECT month FROM stt_usage ORDER BY month').all().map((r) => r.month), ['2026-11', '2026-12']));
  check('new-ID counts keep today and yesterday',
    deepEqual(db.prepare('SELECT day_utc FROM stt_ip_new_ids ORDER BY day_utc').all().map((r) => r.day_utc),
      ['2026-12-15', '2026-12-16']));
  check('monthly rows keep 400 days (2025-11 onward)',
    deepEqual(db.prepare('SELECT month FROM stt_monthly ORDER BY month').all().map((r) => r.month), ['2025-11', '2026-12']));
  check('a non-finite time throws a fixed message', throwsFixed(() => ledger.pruneSttLedger(db, NaN), 'nowMs'));
}

function captureConsoleError(fn) {
  const calls = [];
  const original = console.error;
  console.error = (...args) => { calls.push(args); };
  let threw = false;
  try {
    fn();
  } catch (_e) {
    threw = true;
  } finally {
    console.error = original;
  }
  return { calls, threw };
}

function housekeeperSection() {
  console.log('\n--- housekeeper ---');
  const housekeeper = require(path.join(SERVER_DIR, 'src', 'telemetry', 'housekeeper'));
  const Queries = require(path.join(SERVER_DIR, 'src', 'db', 'queries'));

  const db = freshDb();
  const queries = new Queries(db);
  db.prepare('INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, 1, 1)')
    .run(ledger.voiceKeyFor(VOICE_ID), '2026-09');
  db.prepare('INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, 1, 1)')
    .run(ledger.voiceKeyFor(VOICE_ID), '2026-12');
  const tick = captureConsoleError(() => housekeeper.runHousekeeperTick(db, queries, NOW));
  check('a healthy tick does not throw and logs nothing', !tick.threw && tick.calls.length === 0, show(tick.calls));
  check('the tick prunes old usage',
    deepEqual(db.prepare('SELECT month FROM stt_usage').all().map((r) => r.month), ['2026-12']));

  const missing = freshDb();
  missing.exec('DROP TABLE stt_usage; DROP TABLE stt_monthly; DROP TABLE stt_ip_new_ids;');
  const missingTick = captureConsoleError(() => housekeeper.runHousekeeperTick(missing, undefined, NOW));
  check('missing stt tables: the tick does not throw', !missingTick.threw);
  check('missing stt tables: console.error gets exactly the fixed line',
    missingTick.calls.length === 1 && missingTick.calls[0].length === 1
      && missingTick.calls[0][0] === '[housekeeper] stt prune failed', show(missingTick.calls));

  const throwing = freshDb();
  throwing.prepare('INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, 1, 1)')
    .run(ledger.voiceKeyFor(VOICE_ID), '2026-01');
  throwing.prepare("INSERT INTO jev_daily (day_utc, outcome, requests) VALUES ('2020-01-01', 'busy', 1)").run();
  throwing.exec("CREATE TRIGGER stt_prune_fail BEFORE DELETE ON stt_usage BEGIN SELECT RAISE(ABORT, 'MARKER-STT-SQL-7c2e'); END;");
  const throwingTick = captureConsoleError(() => housekeeper.runHousekeeperTick(throwing, undefined, NOW));
  check('a throwing prune: the tick does not throw', !throwingTick.threw);
  check('a throwing prune: only the fixed line, never the SQL message',
    throwingTick.calls.length === 1 && throwingTick.calls[0][0] === '[housekeeper] stt prune failed'
      && !show(throwingTick.calls).includes('MARKER-STT-SQL'), show(throwingTick.calls));
  check('a throwing prune: its transaction rolled back',
    throwing.prepare('SELECT COUNT(*) AS n FROM stt_usage').get().n === 1);
  check('a throwing stt prune leaves the Jev prune working',
    throwing.prepare('SELECT COUNT(*) AS n FROM jev_daily').get().n === 0);
}

function logSection() {
  console.log('\n--- attempt log line ---');
  const line = ledger.formatAttemptLog({
    outcome: 'ok', seconds: 10.123456789, secondsSource: 'provider', costUsd: 0.00003, costSource: 'provider',
    bytes: 40000, upstreamMs: 812.4, upstreamStatus: 200,
    voiceKey: ledger.voiceKeyFor(VOICE_ID), voiceId: VOICE_ID, ipHash: IP_A, text: 'hello SECRET-TRANSCRIPT',
  });
  check('the line has a fixed prefix', line.startsWith('[stt] attempt {'));
  const body = JSON.parse(line.slice('[stt] attempt '.length));
  check('the line has exactly LOG_KEYS in order', deepEqual(Object.keys(body), ledger.LOG_KEYS), show(Object.keys(body)));
  check('numbers are rounded to 6 places', body.seconds === 10.123457, show(body));
  check('the line never carries an ID, an IP hash or text',
    !line.includes(VOICE_ID) && !line.includes(ledger.voiceKeyFor(VOICE_ID)) && !line.includes(IP_A)
      && !line.includes('SECRET-TRANSCRIPT'));
  const garbage = JSON.parse(ledger.formatAttemptLog({ outcome: 'evil text', seconds: 'x', costSource: 'me',
    upstreamStatus: 42, bytes: -1 }).slice('[stt] attempt '.length));
  check('unknown values become null',
    garbage.outcome === null && garbage.seconds === null && garbage.costSource === null
      && garbage.upstreamStatus === null && garbage.bytes === null, show(garbage));
  check('a non-object gives an all-null line', ledger.formatAttemptLog(null).includes('"outcome":null'));
}

function staticSection() {
  console.log('\n--- static checks ---');
  const source = fs.readFileSync(path.join(STT_DIR, 'ledger.js'), 'utf8');
  check('ledger.js has no console call', !/console\.(log|warn|error|info)\s*\(/.test(source));
  check('ledger.js never reads err.message or a stack', !/\.message\b|\.stack\b/.test(source));
  check('ledger.js never reads process.env', !/process\.env/.test(source));
}

const sections = [schemaSection, calendarSection, voiceKeySection, reserveSection, meterSection, pruneSection,
  housekeeperSection, logSection, staticSection];

function main() {
  console.log('--- stt-gateway-ledger ---');
  for (const section of sections) section();
  console.log(`\n=== stt-gateway-ledger results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
