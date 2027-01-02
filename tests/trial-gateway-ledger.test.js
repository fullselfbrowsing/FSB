/**
 * The FSB free trial -- the accounting ledger.
 *
 * Covers showcase/server/src/trial/ledger.js on an in-memory database built by
 * the real schema:
 *   - the trial key is a salted hash of the trial ID, never the ID;
 *   - UTC month, day, next month and next midnight;
 *   - a new trial key takes a place in its network's day, and in the day of
 *     every network together, and gets a row whose start is the time of that
 *     first call; a key with a row takes no place;
 *   - a call holds what it may cost on its trial before it is sent, calls side
 *     by side cannot pass the allowance together, and a hold left by a stopped
 *     server is charged at the next start;
 *   - metering adds the cost to the trial and to the month's row for its kind
 *     and outcome, by cost source, and to the spend-ceiling accrual, and takes
 *     the call's hold off;
 *   - a failed attempt and a refusal are counted, a timeout accrues spend and
 *     is charged to its trial;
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
const IP_3 = 'aaaaaaaaaaaaaaaa';
// What one call may cost at most in the cases below, of an allowance of $1.
const HOLD = 0.05;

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
/** The same with what a call holds: what holdForCall takes. */
const callFor = (trialKey, extra) => entryFor(trialKey, Object.assign({ holdUsd: HOLD, usdPerId: 1 }, extra || {}));
/** Begin a trial and hold nothing: for the cases that only need its row. */
const begin = (db, trialKey, extra) => ledger.holdForCall(db, callFor(trialKey, Object.assign({ holdUsd: 0 }, extra || {})));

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
  check('a call of a new key is admitted', ledger.holdForCall(db, callFor(a)) === 'held');
  const row = ledger.trialRow(db, a);
  check('its row starts at the time of that call, with nothing used and the call\'s hold',
    show(row) === show({ startedAt: NOW, usedUsd: 0, heldUsd: HOLD }), show(row));
  check('a second call finds the key existing and takes no place',
    ledger.holdForCall(db, callFor(a, { nowMs: NOW + 5000 })) === 'held'
      && db.prepare('SELECT count FROM trial_ip_new_ids').get().count === 1);
  check('its start does not move', ledger.trialRow(db, a).startedAt === NOW);
  check('peek says existing', ledger.peekTrialId(db, entryFor(a)) === 'existing');
  check('the second new key of the network is admitted', ledger.holdForCall(db, callFor(b)) === 'held');
  check('the third is over the limit', ledger.peekTrialId(db, entryFor(c)) === 'limit' && ledger.holdForCall(db, callFor(c)) === 'limit');
  check('and gets no row', ledger.trialRow(db, c) === null);
  check('an existing key is admitted even at the limit', ledger.holdForCall(db, callFor(a)) === 'held');
  check('another network has its own count', ledger.holdForCall(db, callFor(c, { ipHash: IP_2 })) === 'held');
  const d = ledger.trialKeyFor('66666666-7777-4888-9999-aaaaaaaaaaaa');
  check('the next day the count starts again',
    ledger.holdForCall(db, callFor(d, { dayUtc: ledger.dayUtcKey(NOW + DAY), nowMs: NOW + DAY })) === 'held');
  const cells = db.prepare('SELECT * FROM trial_ip_new_ids').all();
  check('no trial key sits next to an IP hash', cells.every((cell) => show(Object.keys(cell)) === show(['day_utc', 'ip_hash', 'count'])));
  check('newIdsOn counts the day\'s new keys of every network', ledger.newIdsOn(db, ledger.dayUtcKey(NOW)) === 3
    && ledger.newIdsOn(db, ledger.dayUtcKey(NOW + DAY)) === 1 && ledger.newIdsOn(db, ledger.dayUtcKey(NOW - DAY)) === 0);

  for (const [field, extra] of [
    ['trialKey', { trialKey: ID_A }], ['trialKey', { trialKey: 'ABCDEF' }], ['dayUtc', { dayUtc: '26-12-2026' }],
    ['ipHash', { ipHash: '203.0.113.10' }], ['maxNewIds', { maxNewIds: 0 }], ['maxNewIds', { maxNewIds: 1.5 }],
    ['maxNewIdsAll', { maxNewIdsAll: 0 }], ['maxNewIdsAll', { maxNewIdsAll: 1.5 }], ['maxNewIdsAll', { maxNewIdsAll: '5' }],
    ['nowMs', { nowMs: 0 }], ['nowMs', { nowMs: 1.5 }], ['nowMs', { nowMs: '1' }],
    ['holdUsd', { holdUsd: -0.01 }], ['holdUsd', { holdUsd: NaN }], ['holdUsd', { holdUsd: ledger.MAX_METERED_USD + 1 }],
    ['holdUsd', { holdUsd: undefined }], ['usdPerId', { usdPerId: 0 }], ['usdPerId', { usdPerId: -1 }], ['usdPerId', { usdPerId: '1' }],
  ]) {
    check(`a call with a bad ${field} throws a fixed message`,
      throwsFixed(() => ledger.holdForCall(db, callFor(a, extra)), field, Object.values(extra)[0]));
  }
  check('a call without an entry throws', throwsFixed(() => ledger.holdForCall(db, null), 'entry'));
  check('peek with a bad limit for every network throws', throwsFixed(() => ledger.peekTrialId(db, entryFor(a, { maxNewIdsAll: -3 })), 'maxNewIdsAll'));
  check('trialRow with a bad key throws', throwsFixed(() => ledger.trialRow(db, 'nope'), 'trialKey', 'nope'));
  check('newIdsOn with a bad day throws', throwsFixed(() => ledger.newIdsOn(db, 'today'), 'dayUtc', 'today'));

  console.log('\n--- admission: every network together ---');
  const all = freshDb();
  const together = (key, ipHash, extra) => callFor(key, Object.assign({ ipHash, maxNewIdsAll: 2 }, extra || {}));
  check('the day\'s first two new keys are admitted, whatever their networks',
    ledger.holdForCall(all, together(a, IP_1)) === 'held' && ledger.holdForCall(all, together(b, IP_2)) === 'held');
  check('a third is over the day\'s limit though its own network brought none',
    ledger.peekTrialId(all, entryFor(c, { ipHash: IP_3, maxNewIdsAll: 2 })) === 'limit'
      && ledger.holdForCall(all, together(c, IP_3)) === 'limit' && ledger.trialRow(all, c) === null);
  check('...and takes no place', ledger.newIdsOn(all, ledger.dayUtcKey(NOW)) === 2
    && all.prepare('SELECT COUNT(*) AS n FROM trial_ip_new_ids').get().n === 2);
  check('a key that has begun is admitted at that limit too', ledger.holdForCall(all, together(a, IP_3)) === 'held');
  check('without the limit only the network\'s own count decides', ledger.holdForCall(all, callFor(c, { ipHash: IP_3 })) === 'held');
  check('the next day everyone\'s count starts again',
    ledger.holdForCall(all, together(d, IP_3, { dayUtc: ledger.dayUtcKey(NOW + DAY), nowMs: NOW + DAY })) === 'held');
}

function holdSection() {
  console.log('\n--- holds ---');
  const db = freshDb();
  const a = ledger.trialKeyFor(ID_A);
  const month = (kind, outcome) => db.prepare('SELECT * FROM trial_monthly WHERE kind = ? AND outcome = ?').get(kind, outcome);
  const call = () => ledger.holdForCall(db, callFor(a, { holdUsd: 0.4 }));
  const standing = () => ledger.trialRow(db, a);
  check('a call holds what it may cost', call() === 'held' && near(standing().heldUsd, 0.4) && standing().usedUsd === 0);
  check('a second beside it holds too', call() === 'held' && near(standing().heldUsd, 0.8));
  check('a third is admitted while use and holds are under the allowance', call() === 'held' && near(standing().heldUsd, 1.2));
  check('a fourth is busy: together they may reach it', call() === 'busy' && near(standing().heldUsd, 1.2));
  check('a hold is no use', standing().usedUsd === 0 && ledger.monthSpendUsd(db, MONTH) === 0);

  const use = { trialKey: a, month: MONTH, kind: 'chat', outcome: 'ok', bytes: 10, costSource: 'provider' };
  ledger.meterUse(db, Object.assign({ costUsd: 0.1, capUsd: 0.1, holdUsd: 0.4 }, use));
  check('metering a call takes its hold off and puts its cost on', near(standing().usedUsd, 0.1) && near(standing().heldUsd, 0.8), show(standing()));
  ledger.recordAttemptFailure(db, { month: MONTH, kind: 'chat', outcome: 'upstream_unavailable', bytes: 10, capUsd: 0, trialKey: a, holdUsd: 0.4 });
  check('a failed call lets its hold go and costs nothing', near(standing().usedUsd, 0.1) && near(standing().heldUsd, 0.4), show(standing()));
  ledger.recordAttemptFailure(db, { month: MONTH, kind: 'chat', outcome: 'timeout', bytes: 10, capUsd: 0.03, trialKey: a, holdUsd: 0.4 });
  check('a call no answer came for is charged to its trial', near(standing().usedUsd, 0.13) && standing().heldUsd === 0, show(standing()));
  check('...and to the month, as an estimate',
    near(ledger.monthSpendUsd(db, MONTH), 0.13) && near(month('chat', 'timeout').cost_estimate_usd, 0.03), show(month('chat', 'timeout')));
  ledger.recordAttemptFailure(db, { month: MONTH, kind: 'chat', outcome: 'server_error', bytes: 0, capUsd: 0, trialKey: a, holdUsd: 0.4 });
  check('a hold never goes below nothing', standing().heldUsd === 0);
  check('room is there again once the calls have ended', call() === 'held' && call() === 'held');
  ledger.meterUse(db, Object.assign({ costUsd: 0.9, capUsd: 0.9, holdUsd: 0.4 }, use));
  check('the last call may pass the allowance by its own cost', near(standing().usedUsd, 1.03) && near(standing().heldUsd, 0.4));
  check('a trial that has used its allowance is spent, not busy', call() === 'spent' && near(standing().heldUsd, 0.4));

  const fractions = freshDb();
  for (let i = 0; i < 3; i += 1) ledger.holdForCall(fractions, callFor(a, { holdUsd: 0.1 }));
  for (let i = 0; i < 3; i += 1) {
    ledger.recordAttemptFailure(fractions, { month: MONTH, kind: 'chat', outcome: 'busy', bytes: 0, capUsd: 0, trialKey: a, holdUsd: 0.1 });
  }
  check('holds taken and let go again leave exactly nothing', ledger.trialRow(fractions, a).heldUsd === 0
    && fractions.prepare('SELECT held_usd FROM trial_ids').get().held_usd === 0);

  check('a failure with a bad trial key throws', throwsFixed(() => ledger.recordAttemptFailure(db, {
    month: MONTH, kind: 'chat', outcome: 'timeout', bytes: 0, capUsd: 0, trialKey: ID_A,
  }), 'trialKey', ID_A));
  check('a failure with a bad hold throws', throwsFixed(() => ledger.recordAttemptFailure(db, {
    month: MONTH, kind: 'chat', outcome: 'timeout', bytes: 0, capUsd: 0, trialKey: a, holdUsd: -1,
  }), 'holdUsd'));
  check('a use with a bad hold throws',
    throwsFixed(() => ledger.meterUse(db, Object.assign({ costUsd: 0, capUsd: 0, holdUsd: Infinity }, use)), 'holdUsd'));

  console.log('\n--- holds: a server that stopped ---');
  const left = freshDb();
  const b = ledger.trialKeyFor(ID_B);
  const c = ledger.trialKeyFor(ID_C);
  ledger.holdForCall(left, callFor(a, { holdUsd: 0.2 }));
  ledger.holdForCall(left, callFor(a, { holdUsd: 0.05 }));
  ledger.holdForCall(left, callFor(b, { holdUsd: 0.3 }));
  begin(left, c, { ipHash: IP_2 });
  ledger.meterUse(left, Object.assign({}, use, { costUsd: 0.01, capUsd: 0.01, holdUsd: 0.05 }));
  const swept = ledger.sweepHolds(left, MONTH);
  check('a sweep finds the trials with a hold', swept.trials === 2 && near(swept.usd, 0.5), show(swept));
  check('...charges each hold to its trial', near(ledger.trialRow(left, a).usedUsd, 0.21) && near(ledger.trialRow(left, b).usedUsd, 0.3)
    && ledger.trialRow(left, c).usedUsd === 0);
  check('...leaves no hold', left.prepare('SELECT COUNT(*) AS n FROM trial_ids WHERE held_usd <> 0').get().n === 0);
  const leftRow = left.prepare("SELECT * FROM trial_monthly WHERE kind = 'other' AND outcome = 'server_error'").get();
  check('...and their sum to the month, in one row, as an estimate',
    !!leftRow && leftRow.requests === 1 && near(leftRow.cap_accrued_usd, 0.5) && near(leftRow.cost_estimate_usd, 0.5)
      && near(ledger.monthSpendUsd(left, MONTH), 0.51), show(leftRow));
  const again = ledger.sweepHolds(left, MONTH);
  check('a second sweep finds nothing and writes nothing', show(again) === show({ trials: 0, usd: 0 })
    && left.prepare("SELECT requests FROM trial_monthly WHERE kind = 'other'").get().requests === 1);
  check('a sweep with a bad month throws', throwsFixed(() => ledger.sweepHolds(left, 'December'), 'month', 'December'));

  console.log('\n--- holds: where a day\'s spend starts after a restart ---');
  const days = freshDb();
  const midnight = Date.UTC(2026, 11, 26);
  begin(days, a);
  begin(days, b, { nowMs: midnight - 1, dayUtc: ledger.dayUtcKey(midnight - 1) });
  begin(days, c, { nowMs: midnight, ipHash: IP_2 });
  ledger.meterUse(days, Object.assign({}, use, { trialKey: a, costUsd: 0.2, capUsd: 0.2 }));
  ledger.meterUse(days, Object.assign({}, use, { trialKey: b, costUsd: 0.3, capUsd: 0.3 }));
  ledger.meterUse(days, Object.assign({}, use, { trialKey: c, costUsd: 0.04, capUsd: 0.04 }));
  check('usedByTrialsSince sums the use of the trials begun since, the first instant included',
    near(ledger.usedByTrialsSince(days, midnight), 0.24), String(ledger.usedByTrialsSince(days, midnight)));
  check('...of every trial from an earlier time', near(ledger.usedByTrialsSince(days, midnight - DAY), 0.54));
  check('...and nothing for a time none began after', ledger.usedByTrialsSince(days, NOW + 1) === 0);
  for (const bad of [0, -5, 1.5, '1', null, undefined, NaN]) {
    check(`usedByTrialsSince(${show(bad)}) throws`, throwsFixed(() => ledger.usedByTrialsSince(days, bad), 'sinceMs'));
  }
}

function meterSection() {
  console.log('\n--- metering ---');
  const db = freshDb();
  const a = ledger.trialKeyFor(ID_A);
  begin(db, a);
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
  check('and, with no trial named, moves the month\'s spend but no trial\'s',
    near(ledger.monthSpendUsd(db, MONTH), 0.01314) && near(ledger.trialRow(db, a).usedUsd, 0.00014));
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
  begin(db, a);
  begin(db, b, { nowMs: NOW + 10 * DAY, dayUtc: ledger.dayUtcKey(NOW + 10 * DAY) });
  ledger.recordRefusal(db, { month: MONTH, kind: 'chat', outcome: 'busy' });
  ledger.recordRefusal(db, { month: '2027-01', kind: 'chat', outcome: 'busy' });
  check('retention is 400 days', ledger.RETENTION_DAYS === 400);

  let gone = ledger.pruneTrialLedger(db, NOW + DAY);
  check('a day later only yesterday\'s and today\'s new-ID counts stay', gone.trials === 0 && gone.monthly === 0 && gone.newIds === 0, show(gone));
  gone = ledger.pruneTrialLedger(db, NOW + 2 * DAY);
  check('two days later the first day\'s count goes', gone.newIds === 1 && gone.trials === 0, show(gone));
  gone = ledger.pruneTrialLedger(db, NOW + 31 * DAY);
  check('a month later a trial keeps its row', gone.trials === 0 && ledger.trialRow(db, a) !== null, show(gone));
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
  // held_usd joined the table with the hold a call puts on its trial: a sum of
  // money like used_usd, and nothing of a request.
  check('trial_ids columns',
    show(columns('trial_ids')) === show(['trial_key', 'started_at', 'used_usd', 'chat_requests', 'speech_requests', 'held_usd']));
  const older = new Database(':memory:');
  older.exec(`CREATE TABLE trial_ids (
    trial_key TEXT PRIMARY KEY, started_at INTEGER NOT NULL, used_usd REAL NOT NULL DEFAULT 0,
    chat_requests INTEGER NOT NULL DEFAULT 0, speech_requests INTEGER NOT NULL DEFAULT 0
  )`);
  const olderKey = ledger.trialKeyFor(ID_A);
  older.prepare('INSERT INTO trial_ids (trial_key, started_at, used_usd) VALUES (?, ?, ?)').run(olderKey, NOW, 0.25);
  const originalLog = console.log;
  console.log = () => {};
  try { initializeDatabase(older); initializeDatabase(older); } finally { console.log = originalLog; }
  check('a database from before the hold gets the column, and its trials hold nothing',
    show(older.prepare('PRAGMA table_info(trial_ids)').all().map((c) => c.name).slice(-1)) === show(['held_usd'])
      && show(ledger.trialRow(older, olderKey)) === show({ startedAt: NOW, usedUsd: 0.25, heldUsd: 0 }), show(ledger.trialRow(older, olderKey)));
  check('...and its trials go on', ledger.holdForCall(older, callFor(olderKey)) === 'held' && near(ledger.trialRow(older, olderKey).heldUsd, HOLD));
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
holdSection();
meterSection();
retentionSection();
privacySection();

console.log(`\n=== trial-gateway-ledger results: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
