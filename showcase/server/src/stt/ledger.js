/**
 * Accounting for the hosted transcription route on the server SQLite db.
 *
 * Three tables, created in src/db/schema.js:
 *   - stt_usage: seconds and requests per voice key per UTC month. The voice
 *     key is a hash of the extension's random voice ID; the ID itself is never
 *     stored. Kept for this month and last month only.
 *   - stt_monthly: one row per (UTC month, outcome) with request counts,
 *     seconds, bytes, FSB-borne cost by source and a separate spend-cap
 *     accrual. Kept 400 days.
 *   - stt_ip_new_ids: how many new voice IDs each daily-salted IP hash brought
 *     today. No voice key sits next to an IP hash. Kept for today and
 *     yesterday only.
 *
 * Privacy:
 *   - no column can hold audio, a transcript, a voice ID or an IP; outcomes
 *     must be contract members, so no caller string is ever stored;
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
const MONTHLY_RETENTION_DAYS = 400;
const VOICE_KEY_HEX_CHARS = 32;
const VOICE_KEY_DOMAIN = 'fsb-stt-voice:';
// One recording can never be longer than this; anything larger is a bug.
const MAX_METERED_SECONDS = 24 * 60 * 60;

// Every outcome a monthly row can carry: a success, or a gateway reason.
const OUTCOMES = Object.freeze(['ok', ...CONTRACT.GATEWAY_REASONS]);
const SOURCES = Object.freeze(['provider', 'estimate']);

// Fixed key order of the one allowlisted attempt log line.
const LOG_KEYS = Object.freeze([
  'outcome',
  'seconds',
  'secondsSource',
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

function isVoiceKey(value) {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

function isIpHash(value) {
  return typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
}

function isSeconds(value) {
  return isNonNegativeFinite(value) && value <= MAX_METERED_SECONDS;
}

function invalid(field) {
  // Fixed field names only; never the rejected value.
  return new TypeError(`stt ledger: invalid ${field}`);
}

// ---------------------------------------------------------------------------
// Keys and calendar
// ---------------------------------------------------------------------------

/**
 * The stored stand-in for a voice ID: the first 32 hex characters of
 * SHA-256('fsb-stt-voice:' + the lower-cased ID). The caller validates the ID.
 */
function voiceKeyFor(voiceId) {
  if (typeof voiceId !== 'string' || voiceId.length === 0 || voiceId.length > 64) throw invalid('voiceId');
  return crypto.createHash('sha256').update(VOICE_KEY_DOMAIN + voiceId.toLowerCase(), 'utf8').digest('hex')
    .slice(0, VOICE_KEY_HEX_CHARS);
}

function utcParts(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) throw invalid('nowMs');
  const d = new Date(ms);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

function formatMonth(year, monthIndex) {
  const d = new Date(Date.UTC(year, monthIndex, 1));
  return d.toISOString().slice(0, 7);
}

/** 'YYYY-MM' for the UTC month containing `ms`. */
function monthKey(ms) {
  const { year, month } = utcParts(ms);
  return formatMonth(year, month);
}

/** 'YYYY-MM' for the UTC month before the one containing `ms`. */
function previousMonthKey(ms) {
  const { year, month } = utcParts(ms);
  return formatMonth(year, month - 1);
}

/** ISO time of the first instant of the next UTC month: when the free allowance renews. */
function resetsAt(ms) {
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

  const usageFor = db.prepare('SELECT seconds FROM stt_usage WHERE voice_key = ? AND month = ?');
  const recentUsage = db.prepare('SELECT 1 AS found FROM stt_usage WHERE voice_key = ? AND month IN (?, ?) LIMIT 1');
  const newIdsFor = db.prepare('SELECT count FROM stt_ip_new_ids WHERE day_utc = ? AND ip_hash = ?');
  const bumpNewIds = db.prepare(`
    INSERT INTO stt_ip_new_ids (day_utc, ip_hash, count) VALUES (?, ?, 1)
    ON CONFLICT(day_utc, ip_hash) DO UPDATE SET count = count + 1
  `);
  const insertUsage = db.prepare(`
    INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, 0, 0)
    ON CONFLICT(voice_key, month) DO NOTHING
  `);
  const addUsage = db.prepare(`
    INSERT INTO stt_usage (voice_key, month, seconds, requests) VALUES (?, ?, ?, 1)
    ON CONFLICT(voice_key, month) DO UPDATE SET
      seconds = seconds + excluded.seconds,
      requests = requests + 1
  `);
  const upsertMonthly = db.prepare(`
    INSERT INTO stt_monthly (
      month, outcome, requests, seconds, bytes, cost_provider_usd, cost_estimate_usd, cap_accrued_usd
    )
    VALUES (?, ?, 1, ?, ?, ?, ?, ?)
    ON CONFLICT(month, outcome) DO UPDATE SET
      requests = requests + 1,
      seconds = seconds + excluded.seconds,
      bytes = bytes + excluded.bytes,
      cost_provider_usd = cost_provider_usd + excluded.cost_provider_usd,
      cost_estimate_usd = cost_estimate_usd + excluded.cost_estimate_usd,
      cap_accrued_usd = cap_accrued_usd + excluded.cap_accrued_usd
  `);
  const bumpMonthly = db.prepare(`
    INSERT INTO stt_monthly (month, outcome, requests) VALUES (?, ?, 1)
    ON CONFLICT(month, outcome) DO UPDATE SET requests = requests + 1
  `);
  const spendForMonth = db.prepare(
    'SELECT COALESCE(SUM(cap_accrued_usd), 0) AS usd FROM stt_monthly WHERE month = ?'
  );
  const deleteOldUsage = db.prepare('DELETE FROM stt_usage WHERE month < ?');
  const deleteOldNewIds = db.prepare('DELETE FROM stt_ip_new_ids WHERE day_utc < ?');
  const deleteOldMonthly = db.prepare('DELETE FROM stt_monthly WHERE month < ?');

  const admission = (v) => {
    if (recentUsage.get(v.voiceKey, v.month, v.previousMonth)) return 'existing';
    const row = newIdsFor.get(v.dayUtc, v.ipHash);
    const count = row ? Number(row.count) : 0;
    return count >= v.maxNewIds ? 'limit' : 'new';
  };
  const reserve = db.transaction((v) => {
    const standing = admission(v);
    if (standing !== 'new') return standing;
    bumpNewIds.run(v.dayUtc, v.ipHash);
    insertUsage.run(v.voiceKey, v.month);
    return 'reserved';
  });

  const meter = db.transaction((v) => {
    addUsage.run(v.voiceKey, v.month, v.seconds);
    upsertMonthly.run(
      v.month,
      'ok',
      v.seconds,
      v.bytes,
      v.costSource === 'provider' ? v.costUsd : 0,
      v.costSource === 'estimate' ? v.costUsd : 0,
      v.capUsd
    );
    const row = usageFor.get(v.voiceKey, v.month);
    return row ? Number(row.seconds) : v.seconds;
  });

  const prune = db.transaction((usageCutoffMonth, newIdsCutoffDay, monthlyCutoffMonth) => ({
    usage: deleteOldUsage.run(usageCutoffMonth).changes,
    newIds: deleteOldNewIds.run(newIdsCutoffDay).changes,
    monthly: deleteOldMonthly.run(monthlyCutoffMonth).changes,
  }));

  cached = { usageFor, upsertMonthly, bumpMonthly, spendForMonth, admission, reserve, meter, prune };
  statementCache.set(db, cached);
  return cached;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Seconds a voice key has used in a month (0 when it has no row). */
function usageSeconds(db, voiceKey, month) {
  if (!isVoiceKey(voiceKey)) throw invalid('voiceKey');
  if (!isMonth(month)) throw invalid('month');
  const row = statements(db).usageFor.get(voiceKey, month);
  const seconds = row ? Number(row.seconds) : 0;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

/** The month's spend-cap accrual across every outcome, in USD. */
function monthSpendUsd(db, month) {
  if (!isMonth(month)) throw invalid('month');
  const row = statements(db).spendForMonth.get(month);
  const usd = row ? Number(row.usd) : 0;
  return Number.isFinite(usd) ? usd : 0;
}

/** The checked fields that decide on a voice key. Throws on a bad one. */
function admissionFields(entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { voiceKey, month, previousMonth, dayUtc, ipHash, maxNewIds } = entry;
  if (!isVoiceKey(voiceKey)) throw invalid('voiceKey');
  if (!isMonth(month)) throw invalid('month');
  if (!isMonth(previousMonth)) throw invalid('previousMonth');
  if (!isDayUtc(dayUtc)) throw invalid('dayUtc');
  if (!isIpHash(ipHash)) throw invalid('ipHash');
  if (!Number.isSafeInteger(maxNewIds) || maxNewIds < 1) throw invalid('maxNewIds');
  return { voiceKey, month, previousMonth, dayUtc, ipHash, maxNewIds };
}

/**
 * What reserveNewVoiceId would decide now, without writing: for refusing an
 * upload before its body. Another key may take the last place in between, so
 * only reserveNewVoiceId admits one.
 *
 * @returns {'existing'|'new'|'limit'}
 */
function peekVoiceId(db, entry) {
  return statements(db).admission(admissionFields(entry));
}

/**
 * Admit a voice key for this month, in one transaction.
 *
 * A key with a usage row this month or last month is 'existing' and costs
 * nothing. A key seen in neither is new: it is 'limit' when this IP hash has
 * already brought maxNewIds new keys today, else the count is bumped and an
 * empty usage row is inserted ('reserved'), so a retry finds it 'existing'.
 *
 * @returns {'existing'|'reserved'|'limit'}
 */
function reserveNewVoiceId(db, entry) {
  return statements(db).reserve(admissionFields(entry));
}

/**
 * Meter one successful transcription: the voice key's seconds and the
 * month's 'ok' row, in one transaction. Returns the key's seconds this month.
 */
function meterTranscription(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { voiceKey, month, seconds, bytes, costUsd, costSource, capUsd } = entry;
  if (!isVoiceKey(voiceKey)) throw invalid('voiceKey');
  if (!isMonth(month)) throw invalid('month');
  if (!isSeconds(seconds)) throw invalid('seconds');
  if (!isNonNegativeSafeInteger(bytes)) throw invalid('bytes');
  if (!isNonNegativeFinite(costUsd)) throw invalid('costUsd');
  if (!SOURCES.includes(costSource)) throw invalid('costSource');
  if (!isNonNegativeFinite(capUsd)) throw invalid('capUsd');
  return statements(db).meter({ voiceKey, month, seconds, bytes, costUsd, costSource, capUsd });
}

/**
 * Count one failed upstream attempt on the month's row for its outcome. The
 * accrual is 0 unless the attempt may have been billed (a timeout).
 */
function recordAttemptFailure(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { month, outcome, bytes, capUsd } = entry;
  if (!isMonth(month)) throw invalid('month');
  if (outcome === 'ok' || !OUTCOMES.includes(outcome)) throw invalid('outcome');
  if (!isNonNegativeSafeInteger(bytes)) throw invalid('bytes');
  if (!isNonNegativeFinite(capUsd)) throw invalid('capUsd');
  statements(db).upsertMonthly.run(month, outcome, 0, bytes, 0, capUsd > 0 ? capUsd : 0, capUsd);
}

/** Count one refusal before any upstream attempt. Bounded: one row per month and reason. */
function recordRefusal(db, entry) {
  if (!isPlainObject(entry)) throw invalid('entry');
  const { month, outcome } = entry;
  if (!isMonth(month)) throw invalid('month');
  if (outcome === 'ok' || !OUTCOMES.includes(outcome)) throw invalid('outcome');
  statements(db).bumpMonthly.run(month, outcome);
}

/**
 * Retention: usage rows older than last month, new-ID counts older than
 * yesterday, monthly rows older than 400 days. Returns the deleted counts.
 */
function pruneSttLedger(db, nowMs) {
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) throw invalid('nowMs');
  return statements(db).prune(
    previousMonthKey(nowMs),
    dayUtcKey(nowMs - ONE_DAY_MS),
    monthKey(nowMs - MONTHLY_RETENTION_DAYS * ONE_DAY_MS)
  );
}

/**
 * The one allowlisted attempt log line: '[stt] attempt ' + JSON with LOG_KEYS
 * in fixed order. Unknown keys are dropped; values that are not finite
 * numbers, known sources or contract outcomes become null. Never an ID, an IP
 * hash, a transcript or an error message.
 */
function formatAttemptLog(entry) {
  const source = isPlainObject(entry) ? entry : {};
  const out = {};
  for (const key of LOG_KEYS) {
    const value = source[key];
    if (key === 'outcome') out[key] = OUTCOMES.includes(value) ? value : null;
    else if (key === 'secondsSource' || key === 'costSource') out[key] = SOURCES.includes(value) ? value : null;
    else if (key === 'upstreamStatus') out[key] = Number.isSafeInteger(value) && value >= 100 && value <= 599 ? value : null;
    else out[key] = isNonNegativeFinite(value) ? Math.round(value * 1e6) / 1e6 : null;
  }
  return '[stt] attempt ' + JSON.stringify(out);
}

module.exports = {
  OUTCOMES,
  SOURCES,
  LOG_KEYS,
  VOICE_KEY_HEX_CHARS,
  MAX_METERED_SECONDS,
  voiceKeyFor,
  monthKey,
  previousMonthKey,
  resetsAt,
  nextUtcMidnight,
  dayUtcKey,
  usageSeconds,
  monthSpendUsd,
  peekVoiceId,
  reserveNewVoiceId,
  meterTranscription,
  recordAttemptFailure,
  recordRefusal,
  pruneSttLedger,
  formatAttemptLog,
};
