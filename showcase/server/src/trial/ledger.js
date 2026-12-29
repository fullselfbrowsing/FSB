/**
 * Accounting for the FSB free trial on the server SQLite db.
 *
 * Three tables, created in src/db/schema.js:
 *   - trial_ids: one row per trial key with the time of its first admitted
 *     call, what it has used in USD and two request counts. The trial key is a
 *     hash of the extension's random trial ID; the ID itself is never stored.
 *     Kept 400 days from the first call, so an ID cannot start a second trial
 *     by waiting for its row to go.
 *   - trial_monthly: one row per (UTC month, kind, outcome) with request
 *     counts, tokens, seconds, bytes, FSB-borne cost by source and a separate
 *     spend-ceiling accrual. Kept 400 days.
 *   - trial_ip_new_ids: how many new trial IDs each daily-salted IP hash
 *     brought today. No trial key sits next to an IP hash. Kept for today and
 *     yesterday only.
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

/** ISO time of the first instant of the next UTC month: when paused trials go on. */
function nextMonthStart(ms) {
  const { year, month } = utcParts(ms);
  return new Date(Date.UTC(year, month + 1, 1)).toISOString();
}

/** ISO time of the next UTC midnight: when the per-network new-ID count renews. */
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

  const trialFor = db.prepare('SELECT started_at, used_usd FROM trial_ids WHERE trial_key = ?');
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
  const newIdsFor = db.prepare('SELECT count FROM trial_ip_new_ids WHERE day_utc = ? AND ip_hash = ?');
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
    return count >= v.maxNewIds ? 'limit' : 'new';
  };
  const reserve = db.transaction((v) => {
    const standing = admission(v);
    if (standing !== 'new') return standing;
    bumpNewIds.run(v.dayUtc, v.ipHash);
    insertTrial.run(v.trialKey, v.nowMs);
    return 'reserved';
  });

  const meter = db.transaction((v) => {
    (v.kind === 'chat' ? addChat : addSpeech).run(v.costUsd, v.trialKey);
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

  const prune = db.transaction((trialCutoffMs, newIdsCutoffDay, monthlyCutoffMonth) => ({
    trials: deleteOldTrials.run(trialCutoffMs).changes,
    newIds: deleteOldNewIds.run(newIdsCutoffDay).changes,
    monthly: deleteOldMonthly.run(monthlyCutoffMonth).changes,
  }));

  cached = { trialFor, upsertMonthly, bumpMonthly, spendForMonth, admission, reserve, meter, prune };
  statementCache.set(db, cached);
  return cached;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** A trial's start (epoch ms) and use (USD), or null when no call of its ID was ever admitted. */
function trialRow(db, trialKey) {
  if (!isTrialKey(trialKey)) throw invalid('trialKey');
  const row = statements(db).trialFor.get(trialKey);
  if (!row) return null;
  const startedAt = Number(row.started_at);
  const usedUsd = Number(row.used_usd);
  return {
    startedAt: Number.isFinite(startedAt) ? startedAt : 0,
    usedUsd: Number.isFinite(usedUsd) && usedUsd > 0 ? usedUsd : 0,
  };
}

/** The month's spend-ceiling accrual across every kind and outcome, in USD. */
function monthSpendUsd(db, month) {
  if (!isMonth(month)) throw invalid('month');
  const row = statements(db).spendForMonth.get(month);
  const usd = row ? Number(row.usd) : 0;
  return Number.isFinite(usd) ? usd : 0;
}

/** The checked fields that decide on a trial key. Throws on a bad one. */
function admissionFields(entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { trialKey, dayUtc, ipHash, maxNewIds, nowMs } = entry;
  if (!isTrialKey(trialKey)) throw invalid('trialKey');
  if (!isDayUtc(dayUtc)) throw invalid('dayUtc');
  if (!isIpHash(ipHash)) throw invalid('ipHash');
  if (!Number.isSafeInteger(maxNewIds) || maxNewIds < 1) throw invalid('maxNewIds');
  if (!isMs(nowMs)) throw invalid('nowMs');
  return { trialKey, dayUtc, ipHash, maxNewIds, nowMs };
}

/**
 * What reserveTrialId would decide now, without writing: for refusing a
 * request before its body. Another key may take the last place in between, so
 * only reserveTrialId admits one.
 *
 * @returns {'existing'|'new'|'limit'}
 */
function peekTrialId(db, entry) {
  return statements(db).admission(admissionFields(entry));
}

/**
 * Admit a trial key, in one transaction.
 *
 * A key with a row is 'existing' and costs nothing. A key without one is new:
 * it is 'limit' when this IP hash has already brought maxNewIds new keys today,
 * else the count is bumped and its row is inserted with nowMs as the trial's
 * start ('reserved'), so a retry finds it 'existing'.
 *
 * @returns {'existing'|'reserved'|'limit'}
 */
function reserveTrialId(db, entry) {
  return statements(db).reserve(admissionFields(entry));
}

/**
 * Meter one call that used the upstream: the trial's use and the month's row
 * for its kind and outcome ('ok', or 'cut' for an answer that did not finish),
 * in one transaction. Returns what the trial has used in all, in USD.
 */
function meterUse(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { trialKey, month, kind, outcome, bytes, costUsd, costSource, capUsd } = entry;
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
  return statements(db).meter({
    trialKey, month, kind, outcome, inputTokens, outputTokens, seconds, bytes, costUsd, costSource, capUsd,
  });
}

/**
 * Count one failed upstream attempt on the month's row for its kind and
 * outcome. The accrual is 0 unless the attempt may have been billed (a timeout).
 */
function recordAttemptFailure(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { month, kind, outcome, bytes, capUsd } = entry;
  if (!isMonth(month)) throw invalid('month');
  if (!METERED_KINDS.includes(kind)) throw invalid('kind');
  if (USE_OUTCOMES.includes(outcome) || !OUTCOMES.includes(outcome)) throw invalid('outcome');
  if (!isNonNegativeSafeInteger(bytes)) throw invalid('bytes');
  if (!isUsd(capUsd)) throw invalid('capUsd');
  statements(db).upsertMonthly.run(month, kind, outcome, 0, 0, 0, bytes, 0, capUsd > 0 ? capUsd : 0, capUsd);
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
  peekTrialId,
  reserveTrialId,
  meterUse,
  recordAttemptFailure,
  recordRefusal,
  pruneTrialLedger,
  formatAttemptLog,
};
