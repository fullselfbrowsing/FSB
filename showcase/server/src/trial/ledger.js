/**
 * Accounting for the FSB free trial on the server SQLite db.
 *
 * Three tables, created in src/db/schema.js:
 *   - trial_ids: one row per trial key with the time of its first admitted
 *     call, what it has used in USD, what its calls in flight may still cost
 *     (the hold) and two request counts. The trial key is a hash of the
 *     extension's random trial ID; the ID itself is never stored. Kept 400
 *     days from the first call, as the privacy page says. A trial has no
 *     time limit, so an ID that is used after that starts a new one.
 *   - trial_monthly: one row per (UTC month, kind, outcome) with request
 *     counts, tokens, seconds, bytes, FSB-borne cost by source and a separate
 *     spend-ceiling accrual. Kept 400 days.
 *   - trial_ip_new_ids: how many new trial IDs each daily-salted IP hash
 *     brought today. No trial key sits next to an IP hash. Kept for today and
 *     yesterday only.
 *
 * A call is charged in two steps. holdForCall puts the most it may cost on its
 * trial before it is sent, so calls side by side cannot pass the allowance
 * together; meterUse or recordAttemptFailure then takes that hold off and puts
 * the real charge on, in one transaction. A hold that outlives its server (a
 * crash, a stop in the middle of a call) is charged by sweepHolds at the next
 * start: the upstream may have run the call.
 *
 * Privacy:
 *   - no column can hold a prompt, an answer, audio, a transcript, a trial ID
 *     or an IP; kinds and outcomes must be members of fixed lists, so no
 *     caller string is ever stored;
 *   - TypeError messages are fixed strings that never quote a value, and this
 *     module never logs.
 *
 * Prepared statements are cached per db in a WeakMap, as in src/jev/ledger.js,
 * so the housekeeper's broken-Queries test seam stays independent of this.
 */

'use strict';

const crypto = require('crypto');
const { CONTRACT } = require('./contract');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 400;
const TRIAL_KEY_HEX_CHARS = 32;
const TRIAL_KEY_DOMAIN = 'fsb-trial-id:';
// One call can never be larger than these; anything larger is a bug.
const MAX_METERED_SECONDS = 24 * 60 * 60;
const MAX_METERED_TOKENS = 100000000;
const MAX_METERED_USD = 1000;

// What was asked for. 'other' is a request that reached no known path.
const KINDS = Object.freeze(['chat', 'speech', 'status', 'other']);
const METERED_KINDS = Object.freeze(['chat', 'speech']);
// Every outcome a monthly row can carry: an answer, an answer that began and
// was cut short (the caller left, or the upstream broke off), or a refusal.
const USE_OUTCOMES = Object.freeze(['ok', 'cut']);
const OUTCOMES = Object.freeze([...USE_OUTCOMES, ...CONTRACT.GATEWAY_REASONS]);
const SOURCES = Object.freeze(['provider', 'estimate']);

// Fixed key order of the one allowlisted attempt log line.
const LOG_KEYS = Object.freeze([
  'kind',
  'outcome',
  'inputTokens',
  'outputTokens',
  'seconds',
  'costUsd',
  'costSource',
  'bytes',
  'upstreamMs',
  'upstreamStatus',
]);

const statementCache = new WeakMap();

// ---------------------------------------------------------------------------
// Value checks (fresh regex literals: no shared lastIndex)
// ---------------------------------------------------------------------------

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isNonNegativeSafeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeFinite(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function isDayUtc(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTrialKey(value) {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

function isIpHash(value) {
  return typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
}

function isMs(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isUsd(value) {
  return isNonNegativeFinite(value) && value <= MAX_METERED_USD;
}

function invalid(field) {
  // Fixed field names only; never the rejected value.
  return new TypeError(`trial ledger: invalid ${field}`);
}

// ---------------------------------------------------------------------------
// Keys and calendar
// ---------------------------------------------------------------------------

/**
 * The stored stand-in for a trial ID: the first 32 hex characters of
 * SHA-256('fsb-trial-id:' + the lower-cased ID). The caller validates the ID.
 */
function trialKeyFor(trialId) {
  if (typeof trialId !== 'string' || trialId.length === 0 || trialId.length > 64) throw invalid('trialId');
  return crypto.createHash('sha256').update(TRIAL_KEY_DOMAIN + trialId.toLowerCase(), 'utf8').digest('hex')
    .slice(0, TRIAL_KEY_HEX_CHARS);
}

function utcParts(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) throw invalid('nowMs');
  const d = new Date(ms);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

/** 'YYYY-MM' for the UTC month containing `ms`. */
function monthKey(ms) {
  const { year, month } = utcParts(ms);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
}

/** ISO time of the first instant of the next UTC month: when trials the month's ceiling paused go on. */
function nextMonthStart(ms) {
  const { year, month } = utcParts(ms);
  return new Date(Date.UTC(year, month + 1, 1)).toISOString();
}

/** ISO time of the next UTC midnight: when the new-ID counts renew and trials the day's ceiling paused go on. */
function nextUtcMidnight(ms) {
  const { year, month, day } = utcParts(ms);
  return new Date(Date.UTC(year, month, day + 1)).toISOString();
}

/** 'YYYY-MM-DD' for the UTC day containing `ms`. */
function dayUtcKey(ms) {
  const { year, month, day } = utcParts(ms);
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

function statements(db) {
  let cached = statementCache.get(db);
  if (cached) return cached;

  const trialFor = db.prepare('SELECT started_at, used_usd, held_usd FROM trial_ids WHERE trial_key = ?');
  const insertTrial = db.prepare(`
    INSERT INTO trial_ids (trial_key, started_at) VALUES (?, ?)
    ON CONFLICT(trial_key) DO NOTHING
  `);
  const addChat = db.prepare(
    'UPDATE trial_ids SET used_usd = used_usd + ?, chat_requests = chat_requests + 1 WHERE trial_key = ?'
  );
  const addSpeech = db.prepare(
    'UPDATE trial_ids SET used_usd = used_usd + ?, speech_requests = speech_requests + 1 WHERE trial_key = ?'
  );
  const chargeTrial = db.prepare('UPDATE trial_ids SET used_usd = used_usd + ? WHERE trial_key = ?');
  const addHold = db.prepare('UPDATE trial_ids SET held_usd = held_usd + ? WHERE trial_key = ?');
  // Sums of fractions leave a remainder; a hold that small is none.
  const dropHold = db.prepare(`
    UPDATE trial_ids SET held_usd = CASE WHEN held_usd - ? < 1e-9 THEN 0 ELSE held_usd - ? END
    WHERE trial_key = ?
  `);
  const heldNow = db.prepare('SELECT COUNT(*) AS trials, COALESCE(SUM(held_usd), 0) AS usd FROM trial_ids WHERE held_usd > 0');
  const chargeHolds = db.prepare('UPDATE trial_ids SET used_usd = used_usd + held_usd, held_usd = 0 WHERE held_usd > 0');
  const usedSince = db.prepare('SELECT COALESCE(SUM(used_usd), 0) AS usd FROM trial_ids WHERE started_at >= ?');
  const newIdsFor = db.prepare('SELECT count FROM trial_ip_new_ids WHERE day_utc = ? AND ip_hash = ?');
  const newIdsOn = db.prepare('SELECT COALESCE(SUM(count), 0) AS count FROM trial_ip_new_ids WHERE day_utc = ?');
  const bumpNewIds = db.prepare(`
    INSERT INTO trial_ip_new_ids (day_utc, ip_hash, count) VALUES (?, ?, 1)
    ON CONFLICT(day_utc, ip_hash) DO UPDATE SET count = count + 1
  `);
  const upsertMonthly = db.prepare(`
    INSERT INTO trial_monthly (
      month, kind, outcome, requests, input_tokens, output_tokens, seconds, bytes,
      cost_provider_usd, cost_estimate_usd, cap_accrued_usd
    )
    VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(month, kind, outcome) DO UPDATE SET
      requests = requests + 1,
      input_tokens = input_tokens + excluded.input_tokens,
      output_tokens = output_tokens + excluded.output_tokens,
      seconds = seconds + excluded.seconds,
      bytes = bytes + excluded.bytes,
      cost_provider_usd = cost_provider_usd + excluded.cost_provider_usd,
      cost_estimate_usd = cost_estimate_usd + excluded.cost_estimate_usd,
      cap_accrued_usd = cap_accrued_usd + excluded.cap_accrued_usd
  `);
  const bumpMonthly = db.prepare(`
    INSERT INTO trial_monthly (month, kind, outcome, requests) VALUES (?, ?, ?, 1)
    ON CONFLICT(month, kind, outcome) DO UPDATE SET requests = requests + 1
  `);
  const spendForMonth = db.prepare(
    'SELECT COALESCE(SUM(cap_accrued_usd), 0) AS usd FROM trial_monthly WHERE month = ?'
  );
  const deleteOldTrials = db.prepare('DELETE FROM trial_ids WHERE started_at < ?');
  const deleteOldNewIds = db.prepare('DELETE FROM trial_ip_new_ids WHERE day_utc < ?');
  const deleteOldMonthly = db.prepare('DELETE FROM trial_monthly WHERE month < ?');

  const admission = (v) => {
    if (trialFor.get(v.trialKey)) return 'existing';
    const row = newIdsFor.get(v.dayUtc, v.ipHash);
    const count = row ? Number(row.count) : 0;
    if (count >= v.maxNewIds) return 'limit';
    if (v.maxNewIdsAll !== null && Number(newIdsOn.get(v.dayUtc).count) >= v.maxNewIdsAll) return 'limit';
    return 'new';
  };
  const hold = db.transaction((v) => {
    const standing = admission(v);
    if (standing === 'limit') return 'limit';
    if (standing === 'new') {
      bumpNewIds.run(v.dayUtc, v.ipHash);
      insertTrial.run(v.trialKey, v.nowMs);
    }
    const row = trialFor.get(v.trialKey);
    const used = row ? Number(row.used_usd) : 0;
    const held = row ? Number(row.held_usd) : 0;
    if (used >= v.usdPerId) return 'spent';
    if (used + held >= v.usdPerId) return 'busy';
    addHold.run(v.holdUsd, v.trialKey);
    return 'held';
  });

  const meter = db.transaction((v) => {
    (v.kind === 'chat' ? addChat : addSpeech).run(v.costUsd, v.trialKey);
    if (v.holdUsd > 0) dropHold.run(v.holdUsd, v.holdUsd, v.trialKey);
    upsertMonthly.run(
      v.month,
      v.kind,
      v.outcome,
      v.inputTokens,
      v.outputTokens,
      v.seconds,
      v.bytes,
      v.costSource === 'provider' ? v.costUsd : 0,
      v.costSource === 'estimate' ? v.costUsd : 0,
      v.capUsd
    );
    const row = trialFor.get(v.trialKey);
    return row ? Number(row.used_usd) : v.costUsd;
  });

  const fail = db.transaction((v) => {
    upsertMonthly.run(v.month, v.kind, v.outcome, 0, 0, 0, v.bytes, 0, v.capUsd, v.capUsd);
    if (v.trialKey === null) return;
    if (v.capUsd > 0) chargeTrial.run(v.capUsd, v.trialKey);
    if (v.holdUsd > 0) dropHold.run(v.holdUsd, v.holdUsd, v.trialKey);
  });

  const sweep = db.transaction((month) => {
    const left = heldNow.get();
    const trials = Number(left.trials);
    const usd = Number(left.usd);
    if (!(trials > 0)) return { trials: 0, usd: 0 };
    chargeHolds.run();
    upsertMonthly.run(month, 'other', 'server_error', 0, 0, 0, 0, 0, usd, usd);
    return { trials, usd };
  });

  const prune = db.transaction((trialCutoffMs, newIdsCutoffDay, monthlyCutoffMonth) => ({
    trials: deleteOldTrials.run(trialCutoffMs).changes,
    newIds: deleteOldNewIds.run(newIdsCutoffDay).changes,
    monthly: deleteOldMonthly.run(monthlyCutoffMonth).changes,
  }));

  cached = {
    trialFor, bumpMonthly, spendForMonth, usedSince, newIdsOn, admission, hold, meter, fail, sweep, prune,
  };
  statementCache.set(db, cached);
  return cached;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * A trial's start (epoch ms), its use and what its calls in flight hold (USD),
 * or null when no call of its ID was ever admitted.
 */
function trialRow(db, trialKey) {
  if (!isTrialKey(trialKey)) throw invalid('trialKey');
  const row = statements(db).trialFor.get(trialKey);
  if (!row) return null;
  const startedAt = Number(row.started_at);
  const usedUsd = Number(row.used_usd);
  const heldUsd = Number(row.held_usd);
  return {
    startedAt: Number.isFinite(startedAt) ? startedAt : 0,
    usedUsd: Number.isFinite(usedUsd) && usedUsd > 0 ? usedUsd : 0,
    heldUsd: Number.isFinite(heldUsd) && heldUsd > 0 ? heldUsd : 0,
  };
}

/** The month's spend-ceiling accrual across every kind and outcome, in USD. */
function monthSpendUsd(db, month) {
  if (!isMonth(month)) throw invalid('month');
  const row = statements(db).spendForMonth.get(month);
  const usd = row ? Number(row.usd) : 0;
  return Number.isFinite(usd) ? usd : 0;
}

/** The UTC day's spend by the trials begun since `sinceMs`, in USD: where a day's total starts after a restart. */
function usedByTrialsSince(db, sinceMs) {
  if (!isMs(sinceMs)) throw invalid('sinceMs');
  const row = statements(db).usedSince.get(sinceMs);
  const usd = row ? Number(row.usd) : 0;
  return Number.isFinite(usd) && usd > 0 ? usd : 0;
}

/** How many new trial IDs every network together brought on a UTC day. */
function newIdsOn(db, dayUtc) {
  if (!isDayUtc(dayUtc)) throw invalid('dayUtc');
  const row = statements(db).newIdsOn.get(dayUtc);
  const count = row ? Number(row.count) : 0;
  return Number.isFinite(count) && count > 0 ? count : 0;
}

/**
 * The checked fields that decide on a trial key. Throws on a bad one.
 * maxNewIdsAll, the day's limit across every network, is optional.
 */
function admissionFields(entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { trialKey, dayUtc, ipHash, maxNewIds, nowMs } = entry;
  const maxNewIdsAll = entry.maxNewIdsAll === undefined ? null : entry.maxNewIdsAll;
  if (!isTrialKey(trialKey)) throw invalid('trialKey');
  if (!isDayUtc(dayUtc)) throw invalid('dayUtc');
  if (!isIpHash(ipHash)) throw invalid('ipHash');
  if (!Number.isSafeInteger(maxNewIds) || maxNewIds < 1) throw invalid('maxNewIds');
  if (maxNewIdsAll !== null && (!Number.isSafeInteger(maxNewIdsAll) || maxNewIdsAll < 1)) throw invalid('maxNewIdsAll');
  if (!isMs(nowMs)) throw invalid('nowMs');
  return { trialKey, dayUtc, ipHash, maxNewIds, maxNewIdsAll, nowMs };
}

/**
 * What holdForCall would decide on the key now, without writing: for refusing
 * a request before its body. Another key may take the last place in between,
 * so only holdForCall admits one.
 *
 * @returns {'existing'|'new'|'limit'}
 */
function peekTrialId(db, entry) {
  return statements(db).admission(admissionFields(entry));
}

/**
 * Admit one call of a trial key and hold what it may cost, in one transaction.
 *
 * A key without a row is new. It is 'limit' when this IP hash has already
 * brought maxNewIds new keys today, or every network together maxNewIdsAll;
 * else the count is bumped and its row is inserted with nowMs as the trial's
 * start. Then, for any key: 'spent' when it has used usdPerId, 'busy' when its
 * use and the holds of its calls in flight reach usdPerId (one of them may
 * settle lower: worth a retry), else holdUsd is added to its hold ('held').
 * The last call of a trial may pass the allowance by its own cost; calls side
 * by side may not.
 *
 * @returns {'held'|'limit'|'spent'|'busy'}
 */
function holdForCall(db, entry) {
  const fields = admissionFields(entry);
  const { holdUsd, usdPerId } = entry;
  if (!isUsd(holdUsd)) throw invalid('holdUsd');
  if (!isNonNegativeFinite(usdPerId) || usdPerId <= 0) throw invalid('usdPerId');
  return statements(db).hold(Object.assign(fields, { holdUsd, usdPerId }));
}

/**
 * Charge every hold left by a server that stopped in the middle of its calls:
 * each to its trial, and their sum to the month's ceiling as one 'other'
 * row. Run once at start, before any call is admitted.
 *
 * @returns {{trials: number, usd: number}} how many trials had a hold, and the sum
 */
function sweepHolds(db, month) {
  if (!isMonth(month)) throw invalid('month');
  return statements(db).sweep(month);
}

/**
 * Meter one call that used the upstream: the trial's use and the month's row
 * for its kind and outcome ('ok', or 'cut' for an answer that did not finish),
 * in one transaction. holdUsd, what holdForCall held for the call, comes off
 * the trial's hold in the same transaction. Returns what the trial has used in
 * all, in USD.
 */
function meterUse(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { trialKey, month, kind, outcome, bytes, costUsd, costSource, capUsd } = entry;
  const holdUsd = entry.holdUsd === undefined ? 0 : entry.holdUsd;
  const inputTokens = entry.inputTokens === undefined ? 0 : entry.inputTokens;
  const outputTokens = entry.outputTokens === undefined ? 0 : entry.outputTokens;
  const seconds = entry.seconds === undefined ? 0 : entry.seconds;
  if (!isTrialKey(trialKey)) throw invalid('trialKey');
  if (!isMonth(month)) throw invalid('month');
  if (!METERED_KINDS.includes(kind)) throw invalid('kind');
  if (!USE_OUTCOMES.includes(outcome)) throw invalid('outcome');
  if (!isNonNegativeSafeInteger(inputTokens) || inputTokens > MAX_METERED_TOKENS) throw invalid('inputTokens');
  if (!isNonNegativeSafeInteger(outputTokens) || outputTokens > MAX_METERED_TOKENS) throw invalid('outputTokens');
  if (!isNonNegativeFinite(seconds) || seconds > MAX_METERED_SECONDS) throw invalid('seconds');
  if (!isNonNegativeSafeInteger(bytes)) throw invalid('bytes');
  if (!isUsd(costUsd)) throw invalid('costUsd');
  if (!SOURCES.includes(costSource)) throw invalid('costSource');
  if (!isUsd(capUsd)) throw invalid('capUsd');
  if (!isUsd(holdUsd)) throw invalid('holdUsd');
  return statements(db).meter({
    trialKey, month, kind, outcome, inputTokens, outputTokens, seconds, bytes, costUsd, costSource, capUsd, holdUsd,
  });
}

/**
 * Count one failed upstream attempt on the month's row for its kind and
 * outcome, in one transaction. capUsd is 0 unless the attempt may have been
 * billed (a timeout): then it goes to the month's ceiling and, with a
 * trialKey, to that trial's use. holdUsd, what holdForCall held for the call,
 * comes off the trial's hold.
 */
function recordAttemptFailure(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { month, kind, outcome, bytes, capUsd } = entry;
  const trialKey = entry.trialKey === undefined ? null : entry.trialKey;
  const holdUsd = entry.holdUsd === undefined ? 0 : entry.holdUsd;
  if (!isMonth(month)) throw invalid('month');
  if (!METERED_KINDS.includes(kind)) throw invalid('kind');
  if (USE_OUTCOMES.includes(outcome) || !OUTCOMES.includes(outcome)) throw invalid('outcome');
  if (!isNonNegativeSafeInteger(bytes)) throw invalid('bytes');
  if (!isUsd(capUsd)) throw invalid('capUsd');
  if (trialKey !== null && !isTrialKey(trialKey)) throw invalid('trialKey');
  if (!isUsd(holdUsd)) throw invalid('holdUsd');
  statements(db).fail({ month, kind, outcome, bytes, capUsd, trialKey, holdUsd });
}

/** Count one refusal before any upstream attempt. Bounded: one row per month, kind and reason. */
function recordRefusal(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { month, kind, outcome } = entry;
  if (!isMonth(month)) throw invalid('month');
  if (!KINDS.includes(kind)) throw invalid('kind');
  if (USE_OUTCOMES.includes(outcome) || !OUTCOMES.includes(outcome)) throw invalid('outcome');
  statements(db).bumpMonthly.run(month, kind, outcome);
}

/**
 * Retention: trial rows 400 days after their first call, new-ID counts older
 * than yesterday, monthly rows older than 400 days. Returns the deleted counts.
 */
function pruneTrialLedger(db, nowMs) {
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) throw invalid('nowMs');
  return statements(db).prune(
    nowMs - RETENTION_DAYS * ONE_DAY_MS,
    dayUtcKey(nowMs - ONE_DAY_MS),
    monthKey(nowMs - RETENTION_DAYS * ONE_DAY_MS)
  );
}

/**
 * The one allowlisted attempt log line: '[trial] attempt ' + JSON with
 * LOG_KEYS in fixed order. Unknown keys are dropped; values that are not
 * finite numbers, known kinds, sources or outcomes become null. Never an ID,
 * an IP hash, a prompt, an answer, a transcript or an error message.
 */
function formatAttemptLog(entry) {
  const source = isPlainObject(entry) ? entry : {};
  const out = {};
  for (const key of LOG_KEYS) {
    const value = source[key];
    if (key === 'kind') out[key] = METERED_KINDS.includes(value) ? value : null;
    else if (key === 'outcome') out[key] = OUTCOMES.includes(value) ? value : null;
    else if (key === 'costSource') out[key] = SOURCES.includes(value) ? value : null;
    else if (key === 'upstreamStatus') out[key] = Number.isSafeInteger(value) && value >= 100 && value <= 599 ? value : null;
    else out[key] = isNonNegativeFinite(value) ? Math.round(value * 1e6) / 1e6 : null;
  }
  return '[trial] attempt ' + JSON.stringify(out);
}

module.exports = {
  KINDS,
  METERED_KINDS,
  USE_OUTCOMES,
  OUTCOMES,
  SOURCES,
  LOG_KEYS,
  TRIAL_KEY_HEX_CHARS,
  RETENTION_DAYS,
  MAX_METERED_SECONDS,
  MAX_METERED_TOKENS,
  MAX_METERED_USD,
  trialKeyFor,
  monthKey,
  nextMonthStart,
  nextUtcMidnight,
  dayUtcKey,
  trialRow,
  monthSpendUsd,
  usedByTrialsSince,
  newIdsOn,
  peekTrialId,
  holdForCall,
  sweepHolds,
  meterUse,
  recordAttemptFailure,
  recordRefusal,
  pruneTrialLedger,
  formatAttemptLog,
};
