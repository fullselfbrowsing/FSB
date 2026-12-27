'use strict';

/**
 * What the Stats page says at this moment, one line for each of its views.
 *
 * The index is cut when the site is built, so it can describe the page and never quote
 * its numbers. knowledge.js puts these lines behind a view's passage at the moment of the
 * question. They come from the functions the page's own requests run
 * (routes/public-stats.js) and keep the page's rules: nothing older than a day, "at
 * least" where the history has gaps, and no figure where the page shows a dash.
 */

const { buildHeadlineJson, readGithubSnapshot } = require('../routes/public-stats');

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_MS = 30 * 1000;

const whole = (value) => new Intl.NumberFormat('en-US').format(value);
const large = (value) => new Intl.NumberFormat('en-US', { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1 }).format(value);
const day = (value) => new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));

/** Stars gained in seven days, counted as rollingSevenDayStars() on the page counts them. */
function starsInSevenDays({ total, history, history_complete: complete, as_of: asOf }) {
  if (!complete) return null;
  const at = new Date(asOf);
  const from = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - 7 * DAY_MS;
  const before = history.filter((point) => Date.parse(`${point.day_utc}T00:00:00Z`) <= from).at(-1);
  return total - (before?.total ?? 0);
}

/** The daily totals are written by a job of their own; the page drops them after a day too. */
const totalsAreCurrent = (headline, now) => !(now - Date.parse(headline.aggregate_updated_at ?? '') > DAY_MS);

const LINES = {
  'stars-cumulative': ({ github }) => {
    const stars = github('stars');
    if (!stars) return '';
    const gained = starsInSevenDays(stars);
    const change = gained === null ? '' : `, ${whole(Math.abs(gained))} ${gained < 0 ? 'fewer' : 'more'} than seven days ago`;
    return `${whole(stars.total)} stars in total${change}.`;
  },

  'commits-cumulative': ({ github }) => {
    const commits = github('commits');
    if (!commits) return '';
    const least = commits.history_complete ? '' : 'at least ';
    return `${least}${whole(commits.total)} commits in total, ${least}${whole(commits.last_30_days)} of them in the last 30 days.`;
  },

  'fsb-active-now': ({ headline, now }) => {
    const figures = headline();
    const parts = [];
    if (totalsAreCurrent(figures, now) && figures.users_365d > 0) {
      parts.push(`${whole(figures.users_365d)} users in the past 365 days`);
      if (Number.isFinite(figures.agent_days_since_active_v2)) parts.push(`${whole(figures.agent_days_since_active_v2)} agent-days`);
    }
    // Nobody ever counted means there is nothing to say yet, not that nobody is there.
    if (!parts.length && !figures.active_users_now) return '';
    const agents = figures.active_agents_reporting_users_now > 0 ? [`${whole(figures.active_agents_now)} agents at work`] : [];
    return `${[`${whole(figures.active_users_now)} users active`, ...agents, ...parts].join(', ')}.`;
  },

  'fsb-tokens': ({ headline, now }) => {
    const figures = headline();
    const { since, cumulative, last_24h: lastDay } = figures.session_tokens ?? {};
    if (!since || !totalsAreCurrent(figures, now)) return '';
    return `${large(cumulative.tokens)} tokens since ${day(since)}, ${large(lastDay.tokens)} of them in the last 24 hours.`;
  },

  'fsb-popular-mcp': ({ headline, now }) => {
    const figures = headline();
    if (!figures.popular_mcp_clients.length || !totalsAreCurrent(figures, now)) return '';
    const clients = figures.popular_mcp_clients.slice(0, 10).map(({ label, uniq }) => `${label} ${whole(uniq)}`);
    return `users of each in the last 7 days: ${clients.join(', ')}.`;
  },
};

/**
 * `(view) => line` for a view id of the page, or '' while there is nothing to quote. It
 * never throws: an answer without a figure is better than no answer.
 */
function createFigures({ queries, now = Date.now }) {
  const kept = new Map();
  const recent = (key, read) => {
    const entry = kept.get(key);
    if (entry && now() - entry.at < KEPT_MS) return entry.value;
    const value = read();
    kept.set(key, { at: now(), value });
    return value;
  };
  const headline = () => recent('headline', () => buildHeadlineJson(queries, now()));
  const github = (id) => recent(id, () => readGithubSnapshot(queries, id, now()).payload ?? null);
  return (view) => {
    try {
      return Object.hasOwn(LINES, view) ? LINES[view]({ headline, github, now: now() }) : '';
    } catch (_error) {
      return '';
    }
  };
}

module.exports = { createFigures, FIGURE_VIEWS: Object.keys(LINES) };
