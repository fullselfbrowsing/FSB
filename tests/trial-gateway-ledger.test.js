/**
 * The FSB free trial -- the accounting ledger.
 *
 * Covers showcase/server/src/trial/ledger.js on an in-memory database built by
 * the real schema:
 *   - the trial key is a salted hash of the trial ID, never the ID;
 *   - UTC month, day, next month and next midnight;
 *   - a new trial key takes a place in its network's day and gets a row whose
 *     start is the time of that first call; a key with a row costs nothing;
 *   - metering adds the cost to the trial and to the month's row for its kind
 *     and outcome, by cost source, and to the spend-ceiling accrual;
 *   - a failed attempt and a refusal are counted, a timeout accrues spend;
 *   - retention: trial rows 400 days, new-ID counts two days, monthly rows
 *     400 days;
 *   - bad values throw fixed messages that never quote the value;
 *   - no table has a column that could hold a prompt, an answer, audio, a
 *     transcript, an ID or an IP, and the log line is an allowlist.
 *
 * Needs showcase/server's better-sqlite3: run it on the Node that built it.
 *
 * Run: node tests/trial-gateway-ledger.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'showcase', 'server');
const LEDGER_PATH = path.join(SERVER, 'src', 'trial', 'ledger.js');
const Database = require(require.resolve('better-sqlite3', { paths: [path.join(SERVER, 'node_modules')] }));
const { initializeDatabase } = require(path.join(SERVER, 'src', 'db', 'schema'));
const ledger = require(LEDGER_PATH);
const { CONTRACT } = require(path.join(SERVER, 'src', 'trial', 'contract.js'));

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}
function near(a, b) {
  return Math.abs(a - b) < 1e-12;
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const MONTH = '2026-12';
const ID_A = '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b';
const ID_B = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ID_C = '11111111-2222-4333-8444-555555555555';
const IP_1 = '0123456789abcdef';
const IP_2 = 'fedcba9876543210';

function freshDb() {
  const db = new Database(':memory:');
  const original = console.log;
  console.log = () => {};
  try { initializeDatabase(db); } finally { console.log = original; }
  return db;
}

function throwsFixed(fn, field, secret) {
  try {
    fn();
  } catch (error) {
    return error instanceof TypeError && error.message === `trial ledger: invalid ${field}`
      && (secret === undefined || String(secret) === '' || !error.message.includes(String(secret)));
  }
  return false;
}

const entryFor = (trialKey, extra) => Object.assign({
  trialKey, dayUtc: ledger.dayUtcKey(NOW), ipHash: IP_1, maxNewIds: 2, nowMs: NOW,
}, extra || {});

// ---------------------------------------------------------------------------
function keysSection() {
  console.log('\n--- keys and calendar ---');
  const key = ledger.trialKeyFor(ID_A);
  check('a trial key is 32 hex characters', /^[0-9a-f]{32}$/.test(key) && ledger.TRIAL_KEY_HEX_CHARS === 32);
  check('it is not the ID, nor a part of it', !key.includes(ID_A.replace(/-/g, '').slice(0, 12)));
  check('the same ID gives the same key, whatever its case', ledger.trialKeyFor(ID_A.toUpperCase()) === key);
  check('another ID gives another key', ledger.trialKeyFor(ID_B) !== key);
  for (const bad of ['', 'x'.repeat(65), null, undefined, 42, {}]) {
    check(`trialKeyFor(${show(bad)}) throws a fixed message`, throwsFixed(() => ledger.trialKeyFor(bad), 'trialId', bad));
  }
  check('monthKey', ledger.monthKey(NOW) === MONTH && ledger.monthKey(Date.UTC(2027, 0, 1) - 1) === '2026-12'
    && ledger.monthKey(Date.UTC(2027, 0, 1)) === '2027-01');
  check('dayUtcKey', ledger.dayUtcKey(NOW) === '2026-12-26' && ledger.dayUtcKey(Date.UTC(2026, 11, 26, 23, 59, 59, 999)) === '2026-12-26');
  check('nextMonthStart', ledger.nextMonthStart(NOW) === '2027-01-01T00:00:00.000Z'
    && ledger.nextMonthStart(Date.UTC(2026, 0, 31)) === '2026-02-01T00:00:00.000Z');
  check('nextUtcMidnight', ledger.nextUtcMidnight(NOW) === '2026-12-27T00:00:00.000Z'
    && ledger.nextUtcMidnight(Date.UTC(2026, 11, 31, 23)) === '2027-01-01T00:00:00.000Z');
  for (const bad of [NaN, Infinity, '2026', null]) {
    check(`monthKey(${show(bad)}) throws`, throwsFixed(() => ledger.monthKey(bad), 'nowMs'));
  }
  check('the lists', show(ledger.KINDS) === show(['chat', 'speech', 'status', 'other']) && show(ledger.METERED_KINDS) === show(['chat', 'speech'])
    && show(ledger.USE_OUTCOMES) === show(['ok', 'cut']) && show(ledger.SOURCES) === show(['provider', 'estimate']));
  check('OUTCOMES are the two uses and the gateway reasons',
    show(ledger.OUTCOMES) === show(['ok', 'cut', ...CONTRACT.GATEWAY_REASONS]));
  check('the lists are frozen', [ledger.KINDS, ledger.OUTCOMES, ledger.SOURCES, ledger.LOG_KEYS].every(Object.isFrozen));
}

function admissionSection() {
  console.log('\n--- admission ---');
  const db = freshDb();
  const a = ledger.trialKeyFor(ID_A);
  const b = ledger.trialKeyFor(ID_B);
  const c = ledger.trialKeyFor(ID_C);
  check('an unknown key has no row', ledger.trialRow(db, a) === null);
  check('peek says new and writes nothing', ledger.peekTrialId(db, entryFor(a)) === 'new'
    && db.prepare('SELECT COUNT(*) AS n FROM trial_ids').get().n === 0
    && db.prepare('SELECT COUNT(*) AS n FROM trial_ip_new_ids').get().n === 0);
  check('reserve admits it', ledger.reserveTrialId(db, entryFor(a)) === 'reserved');
  const row = ledger.trialRow(db, a);
  check('its row starts at the time of that call, with nothing used', show(row) === show({ startedAt: NOW, usedUsd: 0 }), show(row));
  check('a second reserve finds it existing and counts nothing',
    ledger.reserveTrialId(db, entryFor(a, { nowMs: NOW + 5000 })) === 'existing'
      && db.prepare('SELECT count FROM trial_ip_new_ids').get().count === 1);
  check('its start does not move', ledger.trialRow(db, a).startedAt === NOW);
  check('peek says existing', ledger.peekTrialId(db, entryFor(a)) === 'existing');
  check('the second new key of the network is admitted', ledger.reserveTrialId(db, entryFor(b)) === 'reserved');
  check('the third is over the limit', ledger.peekTrialId(db, entryFor(c)) === 'limit' && ledger.reserveTrialId(db, entryFor(c)) === 'limit');
  check('and gets no row', ledger.trialRow(db, c) === null);
  check('an existing key is admitted even at the limit', ledger.reserveTrialId(db, entryFor(a)) === 'existing');
  check('another network has its own count', ledger.reserveTrialId(db, entryFor(c, { ipHash: IP_2 })) === 'reserved');
  const d = ledger.trialKeyFor('66666666-7777-4888-9999-aaaaaaaaaaaa');
  check('the next day the count starts again',
    ledger.reserveTrialId(db, entryFor(d, { dayUtc: ledger.dayUtcKey(NOW + DAY), nowMs: NOW + DAY })) === 'reserved');
  const cells = db.prepare('SELECT * FROM trial_ip_new_ids').all();
  check('no trial key sits next to an IP hash', cells.every((cell) => show(Object.keys(cell)) === show(['day_utc', 'ip_hash', 'count'])));

  for (const [field, extra] of [
    ['trialKey', { trialKey: ID_A }], ['trialKey', { trialKey: 'ABCDEF' }], ['dayUtc', { dayUtc: '26-12-2026' }],
    ['ipHash', { ipHash: '203.0.113.10' }], ['maxNewIds', { maxNewIds: 0 }], ['maxNewIds', { maxNewIds: 1.5 }],
    ['nowMs', { nowMs: 0 }], ['nowMs', { nowMs: 1.5 }], ['nowMs', { nowMs: '1' }],
  ]) {
    check(`reserve with a bad ${field} throws a fixed message`,
      throwsFixed(() => ledger.reserveTrialId(db, entryFor(a, extra)), field, Object.values(extra)[0]));
  }
  check('reserve without an entry throws', throwsFixed(() => ledger.reserveTrialId(db, null), 'entry'));
  check('trialRow with a bad key throws', throwsFixed(() => ledger.trialRow(db, 'nope'), 'trialKey', 'nope'));
}

function meterSection() {
  console.log('\n--- metering ---');
  const db = freshDb();
  const a = ledger.trialKeyFor(ID_A);
  ledger.reserveTrialId(db, entryFor(a));
  const chat = { trialKey: a, month: MONTH, kind: 'chat', outcome: 'ok', inputTokens: 1200, outputTokens: 34, bytes: 5000,
    costUsd: 0.00004, costSource: 'provider', capUsd: 0.00004 };
  check('a chat call returns what the trial has used', near(ledger.meterUse(db, chat), 0.00004));
  check('a second adds to it', near(ledger.meterUse(db, chat), 0.00008));
  const speech = { trialKey: a, month: MONTH, kind: 'speech', outcome: 'ok', seconds: 4.2, bytes: 134444,
    costUsd: 0.00005, costSource: 'estimate', capUsd: 0.00005 };
  check('speech counts against the same trial', near(ledger.meterUse(db, speech), 0.00013));
  const cut = Object.assign({}, chat, { outcome: 'cut', costUsd: 0.00001, costSource: 'estimate', capUsd: 0.00001, inputTokens: 300, outputTokens: 0 });
  check('an answer cut short is metered too', near(ledger.meterUse(db, cut), 0.00014));
  check('the trial row holds the sum', near(ledger.trialRow(db, a).usedUsd, 0.00014));
  const counts = db.prepare('SELECT chat_requests, speech_requests FROM trial_ids').get();
  check('and counts its requests by kind', counts.chat_requests === 3 && counts.speech_requests === 1, show(counts));

  const month = (kind, outcome) => db.prepare('SELECT * FROM trial_monthly WHERE kind = ? AND outcome = ?').get(kind, outcome);
  const okChat = month('chat', 'ok');
  check('the month\'s chat row sums tokens, bytes and provider cost',
    okChat.requests === 2 && okChat.input_tokens === 2400 && okChat.output_tokens === 68 && okChat.bytes === 10000
      && near(okChat.cost_provider_usd, 0.00008) && okChat.cost_estimate_usd === 0 && near(okChat.cap_accrued_usd, 0.00008), show(okChat));
  const okSpeech = month('speech', 'ok');
  check('the month\'s speech row sums seconds and estimated cost',
    okSpeech.requests === 1 && near(okSpeech.seconds, 4.2) && okSpeech.cost_provider_usd === 0 && near(okSpeech.cost_estimate_usd, 0.00005), show(okSpeech));
  check('a cut answer has its own row', month('chat', 'cut').requests === 1 && near(month('chat', 'cut').cost_estimate_usd, 0.00001));
  check('the month\'s spend is the accrual of every row', near(ledger.monthSpendUsd(db, MONTH), 0.00014));
  check('another month has spent nothing', ledger.monthSpendUsd(db, '2027-01') === 0);

  ledger.recordAttemptFailure(db, { month: MONTH, kind: 'chat', outcome: 'upstream_unavailable', bytes: 700, capUsd: 0 });
  ledger.recordAttemptFailure(db, { month: MONTH, kind: 'chat', outcome: 'timeout', bytes: 900, capUsd: 0.013 });
  check('a failed attempt is counted and costs nothing',
    month('chat', 'upstream_unavailable').requests === 1 && month('chat', 'upstream_unavailable').cap_accrued_usd === 0);
  check('a timeout accrues what it may have cost, as an estimate',
    near(month('chat', 'timeout').cap_accrued_usd, 0.013) && near(month('chat', 'timeout').cost_estimate_usd, 0.013));
  check('and moves the month\'s spend but not the trial', near(ledger.monthSpendUsd(db, MONTH), 0.01314) && near(ledger.trialRow(db, a).usedUsd, 0.00014));
  ledger.recordRefusal(db, { month: MONTH, kind: 'status', outcome: 'disabled' });
  ledger.recordRefusal(db, { month: MONTH, kind: 'status', outcome: 'disabled' });
  ledger.recordRefusal(db, { month: MONTH, kind: 'other', outcome: 'not_found' });
  check('refusals are one bounded row per month, kind and reason',
    month('status', 'disabled').requests === 2 && month('other', 'not_found').requests === 1);

  console.log('\n--- metering: bad values ---');
  const bad = (field, extra, base = chat) => check(`meterUse with a bad ${field} throws a fixed message`,
    throwsFixed(() => ledger.meterUse(db, Object.assign({}, base, extra)), field, Object.values(extra)[0]));
  bad('trialKey', { trialKey: ID_A });
  bad('month', { month: '2026-13' });
  bad('kind', { kind: 'status' });
  bad('kind', { kind: 'DROP TABLE' });
  bad('outcome', { outcome: 'timeout' });
  bad('outcome', { outcome: 'anything else' });
  bad('inputTokens', { inputTokens: -1 });
  bad('inputTokens', { inputTokens: 1.5 });
  bad('outputTokens', { outputTokens: ledger.MAX_METERED_TOKENS + 1 });
  bad('seconds', { seconds: ledger.MAX_METERED_SECONDS + 1 });
  bad('bytes', { bytes: -5 });
  bad('costUsd', { costUsd: NaN });
  bad('costUsd', { costUsd: ledger.MAX_METERED_USD + 1 });
  bad('costSource', { costSource: 'guess' });
  bad('capUsd', { capUsd: -0.1 });
  check('meterUse without an entry throws', throwsFixed(() => ledger.meterUse(db, []), 'entry'));
  check('a failure cannot be recorded as a use',
    throwsFixed(() => ledger.recordAttemptFailure(db, { month: MONTH, kind: 'chat', outcome: 'ok', bytes: 0, capUsd: 0 }), 'outcome'));
  check('a failure needs a metered kind',
    throwsFixed(() => ledger.recordAttemptFailure(db, { month: MONTH, kind: 'status', outcome: 'timeout', bytes: 0, capUsd: 0 }), 'kind'));
  check('a refusal needs a known reason',
    throwsFixed(() => ledger.recordRefusal(db, { month: MONTH, kind: 'chat', outcome: 'the user said hello' }), 'outcome', 'hello'));
  check('a client-only reason is not a ledger outcome',
    throwsFixed(() => ledger.recordRefusal(db, { month: MONTH, kind: 'chat', outcome: 'aborted' }), 'outcome'));
  check('a refusal needs a known kind', throwsFixed(() => ledger.recordRefusal(db, { month: MONTH, kind: 'x', outcome: 'busy' }), 'kind'));
  check('monthSpendUsd with a bad month throws', throwsFixed(() => ledger.monthSpendUsd(db, 'December'), 'month', 'December'));
  check('nothing bad was written', near(ledger.trialRow(db, a).usedUsd, 0.00014)
    && db.prepare("SELECT COUNT(*) AS n FROM trial_monthly WHERE outcome NOT IN ('ok','cut','upstream_unavailable','timeout','disabled','not_found')").get().n === 0);
}

function retentionSection() {
  console.log('\n--- retention ---');
  const db = freshDb();
  const a = ledger.trialKeyFor(ID_A);
  const b = ledger.trialKeyFor(ID_B);
  ledger.reserveTrialId(db, entryFor(a));
  ledger.reserveTrialId(db, entryFor(b, { nowMs: NOW + 10 * DAY, dayUtc: ledger.dayUtcKey(NOW + 10 * DAY) }));
  ledger.recordRefusal(db, { month: MONTH, kind: 'chat', outcome: 'busy' });
  ledger.recordRefusal(db, { month: '2027-01', kind: 'chat', outcome: 'busy' });
  check('retention is 400 days', ledger.RETENTION_DAYS === 400);

  let gone = ledger.pruneTrialLedger(db, NOW + DAY);
  check('a day later only yesterday\'s and today\'s new-ID counts stay', gone.trials === 0 && gone.monthly === 0 && gone.newIds === 0, show(gone));
  gone = ledger.pruneTrialLedger(db, NOW + 2 * DAY);
  check('two days later the first day\'s count goes', gone.newIds === 1 && gone.trials === 0, show(gone));
  gone = ledger.pruneTrialLedger(db, NOW + 31 * DAY);
  check('an expired trial keeps its row', gone.trials === 0 && ledger.trialRow(db, a) !== null, show(gone));
  gone = ledger.pruneTrialLedger(db, NOW + 400 * DAY);
  check('400 days to the millisecond still keeps it', gone.trials === 0 && ledger.trialRow(db, a) !== null, show(gone));
  gone = ledger.pruneTrialLedger(db, NOW + 400 * DAY + 1);
  check('past 400 days the first trial row goes, the later one stays',
    gone.trials === 1 && ledger.trialRow(db, a) === null && ledger.trialRow(db, b) !== null, show(gone));
  gone = ledger.pruneTrialLedger(db, Date.UTC(2028, 1, 15));
  check('monthly rows older than 400 days go, month by month', gone.monthly === 1
    && db.prepare('SELECT month FROM trial_monthly').all().map((r) => r.month).join() === '2027-01', show(gone));
  for (const bad of [NaN, '5', null]) check(`prune(${show(bad)}) throws`, throwsFixed(() => ledger.pruneTrialLedger(db, bad), 'nowMs'));
}

function privacySection() {
  console.log('\n--- privacy ---');
  const db = freshDb();
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  check('trial_ids columns', show(columns('trial_ids')) === show(['trial_key', 'started_at', 'used_usd', 'chat_requests', 'speech_requests']));
  check('trial_monthly columns', show(columns('trial_monthly')) === show(['month', 'kind', 'outcome', 'requests', 'input_tokens',
    'output_tokens', 'seconds', 'bytes', 'cost_provider_usd', 'cost_estimate_usd', 'cap_accrued_usd']));
  check('trial_ip_new_ids columns', show(columns('trial_ip_new_ids')) === show(['day_utc', 'ip_hash', 'count']));
  const all = ['trial_ids', 'trial_monthly', 'trial_ip_new_ids'].flatMap(columns).join(' ');
  check('no column for a prompt, an answer, audio, text, an ID, an IP, a model or a message',
    !/prompt|answer|content|audio|text|transcript|trial_id|voice|\bip\b|address|model|message|error|goal|url/.test(all), all);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
  check('the tables of the route this one replaced are not created', !tables.some((name) => /^stt_/.test(name)), tables.join(','));

  const line = ledger.formatAttemptLog({
    kind: 'chat', outcome: 'ok', inputTokens: 1200, outputTokens: 34, costUsd: 0.0000274123, costSource: 'provider', bytes: 5000,
    upstreamMs: 812.4, upstreamStatus: 200, trialId: ID_A, ip: '203.0.113.10', text: 'SECRET', error: 'SECRET', model: 'SECRET',
  });
  check('the log line is the fixed prefix and the allowlisted keys in order',
    line === '[trial] attempt {"kind":"chat","outcome":"ok","inputTokens":1200,"outputTokens":34,"seconds":null,"costUsd":0.000027,'
      + '"costSource":"provider","bytes":5000,"upstreamMs":812.4,"upstreamStatus":200}', line);
  check('unknown keys never reach the line', !line.includes('SECRET') && !line.includes(ID_A) && !line.includes('203.0.113.10'));
  const odd = ledger.formatAttemptLog({ kind: 'status', outcome: 'made up', costSource: 'guess', seconds: 'four', upstreamStatus: 999, bytes: -1 });
  check('values that are not what they should be become null',
    odd === '[trial] attempt {"kind":null,"outcome":null,"inputTokens":null,"outputTokens":null,"seconds":null,"costUsd":null,'
      + '"costSource":null,"bytes":null,"upstreamMs":null,"upstreamStatus":null}', odd);
  check('anything that is not an object gives the empty line', ledger.formatAttemptLog('x') === ledger.formatAttemptLog(null));

  const source = fs.readFileSync(LEDGER_PATH, 'utf8');
  check('the ledger never logs', !/console\./.test(source));
  check('its errors never quote a value', !/invalid \$\{field\}.*\$\{/.test(source) && /`trial ledger: invalid \$\{field\}`/.test(source));
}

keysSection();
admissionSection();
meterSection();
retentionSection();
privacySection();

console.log(`\n=== trial-gateway-ledger results: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
