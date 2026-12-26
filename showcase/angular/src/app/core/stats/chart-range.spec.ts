import { ChartRange, DAY, point, tokenChartPoints, tokenHistory } from './chart-range';
import type { FSBTelemetryHeadline, SessionTokenTotals } from './fsb-telemetry.types';

const start = Date.UTC(2025, 0, 1);
const time = (i: number) => start + i * DAY;
const days = (n: number) => Array.from({length: n}, (_, i) => ({x: time(i), y: i}));

describe('ChartRange', () => {
  it('uses inclusive calendar windows and only offers shorter useful presets', () => {
    const r = new ChartRange(30);
    r.setData(days(365));
    expect(r.presets).toEqual([7, 30, 90]);
    expect(r.visible).toEqual(days(365).slice(-30));
    r.select(7);
    expect(r.visible).toEqual(days(365).slice(-7));
    r.select('all');
    expect(r.visible.length).toBe(365);
    r.select('default');
    expect(r.visible.length).toBe(30);
  });

  it('tracks the latest day for presets, but retains custom dates across refreshes', () => {
    const r = new ChartRange();
    r.setData(days(100));
    r.select(7);
    r.setData(days(101));
    expect(r.start).toBe(time(94));
    r.move(time(10), time(25));
    r.setData([]);
    r.setData(days(105));
    expect([r.start,r.end]).toEqual([time(10),time(25)]);
    r.setData(days(110).slice(15));
    expect([r.start,r.end]).toEqual([time(15),time(30)]);
  });

  it('zooms around a chosen date, pans at both ends and prevents crossed handles', () => {
    const r = new ChartRange();
    r.setData(days(101));
    r.zoom(0.5, 0.2);
    expect([r.start,r.end]).toEqual([time(10),time(60)]);
    r.move(time(-5),time(45));
    expect(r.start).toBe(time(0));
    r.move(time(60),time(110));
    expect(r.start).toBe(time(50));
    r.resize('start',time(101));
    expect(r.span).toBe(DAY);
    r.resize('end',time(20));
    expect(r.span).toBe(DAY);
    r.zoom(200);
    expect(r.visible.length).toBe(101);
  });

  it('holds the opposite handle still when a handle is pushed past either end', () => {
    const r = new ChartRange();
    r.setData(days(101));
    r.move(time(0),time(20));
    r.resize('start',time(-1));
    expect([r.start,r.end]).toEqual([time(0),time(20)]);
    r.move(time(10),time(20));
    r.resize('start',time(-10));
    expect([r.start,r.end]).toEqual([time(0),time(20)]);
    r.resize('start',time(10.5));
    expect([r.start,r.end]).toEqual([time(11),time(20)]);
    r.move(time(80),time(90));
    r.resize('end',time(120));
    expect([r.start,r.end]).toEqual([time(80),time(100)]);
  });

  it('hands the line the neighbour beyond an edge only when the line crosses that edge', () => {
    const [a, b, c] = [point('2025-01-01',10), point('2025-01-11',20), point('2025-01-21',40)];
    const r = new ChartRange();
    r.setData([a,b,c]);
    expect([r.drawn,r.edges]).toEqual([[a,b,c],[]]);
    r.move(time(5),time(15));
    expect(r.visible).toEqual([b]);
    expect([r.drawn,r.edges]).toEqual([[a,b,c],[15,30]]);
    r.move(time(12),time(18));
    expect(r.visible).toEqual([]);
    expect([r.drawn,r.edges]).toEqual([[b,c],[24,36]]);
    // An entry on the edge itself already carries the line there.
    r.move(time(10),time(20));
    expect([r.drawn,r.edges]).toEqual([[b,c],[]]);
    // Token counts are not joined across missing days.
    const tokens = new ChartRange(30, DAY);
    tokens.setData([a,b,c]);
    tokens.move(time(5),time(15));
    expect([tokens.drawn,tokens.edges]).toEqual([[b],[]]);
  });

  it('adds up zoom steps smaller than a day until something else changes the window', () => {
    const r = new ChartRange();
    r.setData(days(101));
    r.move(time(40),time(50));
    const { visible } = r;
    r.zoom(0.96, 0);
    expect(r.visible).toBe(visible);
    r.zoom(0.96, 0);
    expect([r.start,r.end]).toEqual([time(40),time(49)]);
    r.zoom(1 / 0.96 ** 2, 0);
    expect([r.start,r.end]).toEqual([time(40),time(50)]);
    r.zoom(0.96, 0);
    r.move(time(60),time(70));
    r.zoom(0.96, 0);
    expect([r.start,r.end]).toEqual([time(60),time(70)]);
  });

  it('only inspects actual observations and never fills a gap with invented points', () => {
    const r = new ChartRange();
    r.setData([point('2025-01-01',1), point('2025-01-18',2), point('2025-01-31',4)]);
    expect(r.nearest(time(11))).toBe(1);
    expect(r.presets).toEqual([30]);
    r.move(time(1),time(16));
    expect(r.visible).toEqual([]);
    expect(r.nearest(time(5))).toBe(-1);
    r.setData(days(1));
    r.zoom(0.5);
    expect(r.visible.length).toBe(1);
    expect(r.nearest(time(7))).toBe(0);
    r.setData([]);
    expect(r.visible).toEqual([]);
    expect(r.presets).toEqual([]);
  });
});

describe('Extended token history', () => {
  const totals = (tokens: number): SessionTokenTotals => ({
    tokens, tasks: tokens, cached_tokens: 0, cache_known_tokens: 0,
    by_client: {Claude: tokens}, by_source: {estimated: tokens, measured: 0},
    by_task_type: {fsb_only: 0, mixed: 0, unknown: tokens},
  });
  const history = days(365).map(p => ({
    day_utc: new Date(p.x).toISOString().slice(0, 10), session_tokens: 1,
  }));
  const summary: NonNullable<FSBTelemetryHeadline['session_tokens']> = {
    version: 1, since: history[0].day_utc, cumulative: totals(365), last_24h: totals(1), d30: history.slice(-30),
  };

  it('uses up to a year of matching whole-task history', () => {
    expect(tokenHistory(summary,history)).toEqual(history);
    expect(tokenHistory({...summary, since: '2024-12-01', cumulative: totals(400)},history)).toEqual(history);
  });

  it('keeps the verified 30-day series through missing, delayed or conflicting updates', () => {
    expect(tokenHistory(undefined,history)).toEqual([]);
    expect(tokenHistory(summary,undefined)).toBe(summary.d30);
    expect(tokenHistory(summary,history.slice(0,-1))).toBe(summary.d30);
    const mismatch = history.map((p,i) => ({...p, session_tokens: i === 350 ? 0 : i === 351 ? 2 : 1}));
    expect(tokenHistory(summary,mismatch)).toBe(summary.d30);
    expect(tokenHistory(summary,[history[0],...history.slice(2)])).toBe(summary.d30);
    expect(tokenHistory({...summary, cumulative: totals(366)},history)).toBe(summary.d30);
  });

  const browserDay = (day_utc: string, tokens: number) => ({
    day_utc, tokens, unique_installs: 1, agents_active: null, session_tokens: 0,
  });
  const change = Date.UTC(2026, 11, 14);
  const date = (offset: number) => new Date(change + offset * DAY).toISOString().slice(0, 10);
  const recent = {
    ...summary, since: date(0), cumulative: totals(7),
    d30: [7, 0].map((session_tokens, i) => ({day_utc: date(i), session_tokens})),
  };

  it('preserves the 214 original days, ignores overlapping counts and marks the first whole-task day', () => {
    const d365 = Array.from({length: 216}, (_, i) => browserDay(date(i - 214), i));
    const points = tokenChartPoints(recent, {d365}, 'change');
    expect(points.slice(0, 214)).toEqual(d365.slice(0, 214).map(p => point(p.day_utc, p.tokens)));
    expect(points.slice(214)).toEqual([{x: change, y: 7, note: 'change'}, {x: change + DAY, y: 0}]);
    const range = new ChartRange(30);
    range.setData(points);
    expect(range.presets).toEqual([7, 30, 90]);
    expect(range.visible.length).toBe(30);
    expect(range.noteIndex).toBe(28);
    range.select(90);
    expect(range.noteIndex).toBe(88);
    range.move(change - 91 * DAY, change - 2 * DAY);
    expect(range.noteIndex).toBe(-1);
    range.select('all');
    expect(range.noteIndex).toBe(214);
  });

  it('keeps missing dates empty even if browser data continues past the change', () => {
    const d365 = [
      browserDay(date(-1), 0), browserDay(date(-3), 4), browserDay(date(-3), 4),
      browserDay('2026-11-31', 2), browserDay(date(-2), -1), browserDay(date(0), 9),
    ];
    const late = {...recent, since: date(1), cumulative: totals(0), last_24h: totals(0), d30: recent.d30.slice(1)};
    expect(tokenChartPoints(late, {d365}, 'change')).toEqual([
      point(date(-3), 4), point(date(-1), 0), point(date(1), 0),
    ]);
    expect(tokenChartPoints(undefined, {d365}, 'change')).toEqual([]);
  });

  it('appends verified extended task history without filling a delayed interval from browser calls', () => {
    const d365 = Array.from({length: 41}, (_, i) => browserDay(date(i - 1), 2));
    const session_series = Array.from({length: 40}, (_, i) => ({day_utc: date(i), session_tokens: 1}));
    const tasks = {...recent, cumulative: totals(40), d30: session_series.slice(-30)};
    const all = tokenChartPoints(tasks, {d365, session_series}, 'change');
    expect(all.length).toBe(41);
    expect(all[1]).toEqual({x: change, y: 1, note: 'change'});
    const delayed = tokenChartPoints(tasks, {d365, session_series: session_series.slice(0, -1)}, 'change');
    expect(delayed.length).toBe(31);
    expect(delayed.slice(0, 2)).toEqual([point(date(-1), 2), point(date(10), 1)]);
  });
});
