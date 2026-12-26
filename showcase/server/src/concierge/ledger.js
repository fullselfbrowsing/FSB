'use strict';

/**
 * Accounting for the website assistant on the server SQLite db.
 *
 * Two tables, created in src/db/schema.js:
 *   - concierge_daily: one row per UTC day and outcome, with counts, tokens and cost.
 *     cap_accrued_usd is what the daily and monthly ceilings add up. Kept 400 days.
 *   - concierge_ip_daily: questions per daily-salted IP hash per UTC day, for the daily
 *     allowance. Kept for today and yesterday only.
 *
 * No column can hold a question, an answer, a page or an IP, and nothing here logs.
 * The Privacy Policy promises that (its section on the website's assistant), so a new
 * column needs a look at that page first.
 */

const { CONTRACT } = require('./contract');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 400;
const OUTCOMES = Object.freeze(['ok', ...CONTRACT.REASONS]);
const LOG_KEYS = Object.freeze(['outcome', 'rounds', 'promptTokens', 'completionTokens', 'costUsd', 'costSource', 'ms', 'upstreamStatus']);
const statementCache = new WeakMap();

const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isIpHash = (value) => typeof value === 'string' && /^[0-9a-f]{16}$/.test(value);
const amount = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

function invalid(field) {
  return new TypeError(`concierge ledger: invalid ${field}`);
}

/** Milliseconds until the next UTC midnight, when a day's allowance renews. */
function msToMidnight(ms) {
  return ONE_DAY_MS - (ms % ONE_DAY_MS);
}

function statements(db) {
  let cached = statementCache.get(db);
  if (cached) return cached;
  const upsert = db.prepare(`
    INSERT INTO concierge_daily (
      day_utc, outcome, questions, rounds, prompt_tokens, completion_tokens, cost_provider_usd, cost_estimate_usd, cap_accrued_usd
    ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(day_utc, outcome) DO UPDATE SET
      questions = questions + 1,
      rounds = rounds + excluded.rounds,
      prompt_tokens = prompt_tokens + excluded.prompt_tokens,
      completion_tokens = completion_tokens + excluded.completion_tokens,
      cost_provider_usd = cost_provider_usd + excluded.cost_provider_usd,
      cost_estimate_usd = cost_estimate_usd + excluded.cost_estimate_usd,
      cap_accrued_usd = cap_accrued_usd + excluded.cap_accrued_usd
  `);
  const spendFrom = db.prepare('SELECT COALESCE(SUM(cap_accrued_usd), 0) AS usd FROM concierge_daily WHERE day_utc >= ? AND day_utc <= ?');
  const countFor = db.prepare('SELECT questions FROM concierge_ip_daily WHERE day_utc = ? AND ip_hash = ?');
  const bump = db.prepare(`
    INSERT INTO concierge_ip_daily (day_utc, ip_hash, questions) VALUES (?, ?, 1)
    ON CONFLICT(day_utc, ip_hash) DO UPDATE SET questions = questions + 1
  `);
  const takePlace = db.transaction((day, ipHash, max) => {
    if (Number(countFor.get(day, ipHash)?.questions ?? 0) >= max) return false;
    bump.run(day, ipHash);
    return true;
  });
  const dropDays = db.prepare('DELETE FROM concierge_daily WHERE day_utc < ?');
  const dropIps = db.prepare('DELETE FROM concierge_ip_daily WHERE day_utc < ?');
  cached = { upsert, spendFrom, takePlace, dropDays, dropIps };
  statementCache.set(db, cached);
  return cached;
}

/** What counts toward the ceilings today and since the first of the month, in USD. */
function spentUsd(db, nowMs) {
  const today = dayKey(nowMs);
  const { spendFrom } = statements(db);
  return {
    day: amount(spendFrom.get(today, today).usd),
    month: amount(spendFrom.get(`${today.slice(0, 7)}-01`, today).usd),
  };
}

/** One question from this IP hash's allowance for the day. False when it is used up. */
function takeDailyPlace(db, { day, ipHash, max }) {
  if (!isDay(day)) throw invalid('day');
  if (!isIpHash(ipHash)) throw invalid('ipHash');
  if (!Number.isSafeInteger(max) || max < 1) throw invalid('max');
  return statements(db).takePlace(day, ipHash, max);
}

/** Count one question or refusal, with what it used. */
function record(db, { day, outcome, rounds, promptTokens, completionTokens, costUsd, costKnown, capUsd }) {
  if (!isDay(day)) throw invalid('day');
  if (!OUTCOMES.includes(outcome)) throw invalid('outcome');
  statements(db).upsert.run(day, outcome, amount(rounds), amount(promptTokens), amount(completionTokens),
    costKnown ? amount(costUsd) : 0, costKnown ? 0 : amount(costUsd), amount(capUsd));
}

function pruneConciergeLedger(db, nowMs) {
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) throw invalid('nowMs');
  const { dropDays, dropIps } = statements(db);
  return {
    ips: dropIps.run(dayKey(nowMs - ONE_DAY_MS)).changes,
    days: dropDays.run(dayKey(nowMs - RETENTION_DAYS * ONE_DAY_MS)).changes,
  };
}

/** The one line logged per question: numbers and known names, never content. */
function formatAttemptLog(entry) {
  const out = {};
  for (const key of LOG_KEYS) {
    const value = entry[key];
    if (key === 'outcome') out[key] = OUTCOMES.includes(value) ? value : null;
    else if (key === 'costSource') out[key] = value === 'provider' || value === 'estimate' ? value : null;
    else out[key] = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 1e6) / 1e6 : null;
  }
  return `[concierge] question ${JSON.stringify(out)}`;
}

module.exports = { OUTCOMES, LOG_KEYS, dayKey, msToMidnight, spentUsd, takeDailyPlace, record, pruneConciergeLedger, formatAttemptLog };
