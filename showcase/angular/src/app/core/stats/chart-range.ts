import type { FSBTelemetryHeadline, FSBTelemetrySeries } from './fsb-telemetry.types';

export const DAY = 86_400_000;
export type ChartPoint = { x: number; y: number; note?: string };
export type DateWindow = { start: number; end: number };
type Selection = 'default' | 'all' | number | DateWindow;

export function point(day: string, value: number): ChartPoint {
  return { x: Date.parse(`${day}T00:00:00Z`), y: value };
}

// Series and headlines have independent caches. Only extend a verified headline
// with contiguous history whose entire overlapping tail matches the headline.
export function tokenHistory(
  summary: FSBTelemetryHeadline['session_tokens'],
  history: FSBTelemetrySeries['session_series'],
) {
  if (!summary?.since) return [];
  const recent = summary.d30;
  if (recent.length !== 30 || !Array.isArray(history) || history.length <= 30 || history.length > 365) return recent;
  const last = Date.parse(recent[29].day_utc);
  let total = 0;
  for (const [i, day] of history.entries()) {
    const date = new Date(last - (history.length - 1 - i) * DAY).toISOString().slice(0, 10);
    if (day?.day_utc !== date || date < summary.since ||
        !Number.isSafeInteger(day.session_tokens) || day.session_tokens < 0) return recent;
    const overlap = recent[i - history.length + recent.length];
    if (overlap && (overlap.day_utc !== date || overlap.session_tokens !== day.session_tokens)) return recent;
    total += day.session_tokens;
  }
  if (total > summary.cumulative.tokens ||
      (history[0].day_utc === summary.since && total !== summary.cumulative.tokens)) return recent;
  return history;
}

// Both counters still run. The reporting change is a fixed UTC day, independent
// of which snapshots are cached or how much whole-task history is retained.
const TOKEN_CHANGEOVER = '2026-12-14';

export function tokenChartPoints(
  summary: FSBTelemetryHeadline['session_tokens'],
  series: Pick<FSBTelemetrySeries, 'session_series' | 'd365'> | null,
  changeNote: string,
): ChartPoint[] {
  const tasks = tokenHistory(summary, series?.session_series);
  if (!tasks.length) return [];

  const earlier = new Map<string, ChartPoint>();
  if (Array.isArray(series?.d365)) {
    for (const row of series.d365) {
      if (!row || !Number.isSafeInteger(row.tokens) || row.tokens < 0) continue;
      const day = row.day_utc;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= TOKEN_CHANGEOVER || earlier.has(day)) continue;
      const p = point(day, row.tokens);
      if (Number.isFinite(p.x) && new Date(p.x).toISOString().slice(0, 10) === day) earlier.set(day, p);
    }
  }
  const points = [...earlier.values()].sort((a, b) => a.x - b.x);
  for (const day of tasks) {
    if (day.day_utc < TOKEN_CHANGEOVER) continue;
    const p = point(day.day_utc, day.session_tokens);
    if (day.day_utc === TOKEN_CHANGEOVER) p.note = changeNote;
    points.push(p);
  }
  return points;
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

// Keep each chart's selection in UTC calendar days. Presets follow new data,
// while a manually chosen window stays pinned to its dates across refreshes.
export class ChartRange {
  private selection: Selection = 'default';
  private points: ChartPoint[] = [];
  // Zoom steps build on the unrounded window, so that steps smaller than a day
  // add up. Any other change to the window starts again from whole days.
  private exact: DateWindow = { start: 0, end: 0 };
  visible: ChartPoint[] = [];
  // What the line needs: the visible points, plus the neighbour beyond an edge
  // when the line to it crosses that edge. `edges` holds its height there.
  drawn: ChartPoint[] = [];
  edges: number[] = [];
  noteIndex = -1;
  presets: number[] = [];
  first = 0;
  last = 0;
  start = 0;
  end = 0;

  // Points further apart than `maxGap` are not joined by a line.
  constructor(private readonly defaultDays?: number, private readonly maxGap = Infinity) {}

  get span() { return this.end - this.start; }
  get extent() { return this.last - this.first; }
  get hasData() { return this.points.length > 0; }
  get selected() { return this.selection === 'default' ? this.defaultDays ?? 'all' : this.selection; }
  get initial() { return this.selection === 'default'; }

  setData(points: ChartPoint[]) {
    this.points = points;
    this.first = points[0]?.x ?? 0;
    this.last = points.at(-1)?.x ?? 0;
    this.presets = [7, 30, 90, 365].filter(days =>
      this.extent >= days * DAY && points.some(p => p.x < this.last && p.x > this.last - days * DAY)
    );
    this.apply();
  }

  select(selection: Selection) {
    this.selection = selection;
    this.apply();
  }

  private apply() {
    const choice = this.selected;
    if (typeof choice === 'object') {
      const span = Math.min(this.extent, choice.end - choice.start);
      this.start = clamp(choice.start, this.first, this.last - span);
      this.end = this.start + span;
    } else {
      this.end = this.last;
      this.start = choice === 'all' ? this.first : Math.max(this.first, this.last - (choice - 1) * DAY);
    }
    this.exact = { start: this.start, end: this.end };
    this.visible = this.points.filter(p => p.x >= this.start && p.x <= this.end);
    this.noteIndex = this.visible.findIndex(p => p.note);
    this.drawn = [...this.visible];
    this.edges = [];
    const before = this.points.filter(p => p.x < this.start).length;
    const after = before + this.visible.length;
    if (this.crosses(before, this.start)) this.drawn.unshift(this.points[before - 1]);
    if (this.crosses(after, this.end)) this.drawn.push(this.points[after]);
  }

  // Whether the line from the point before `index` to the one at it passes `time`.
  private crosses(index: number, time: number) {
    const from = this.points[index - 1];
    const to = this.points[index];
    if (!from || !to || from.x >= time || to.x <= time || to.x - from.x > this.maxGap) return false;
    this.edges.push(from.y + (to.y - from.y) * (time - from.x) / (to.x - from.x));
    return true;
  }

  move(start: number, end: number) {
    if (!this.extent) return;
    const span = clamp(Math.round((end - start) / DAY) * DAY, DAY, this.extent);
    const left = clamp(Math.round(start / DAY) * DAY, this.first, this.last - span);
    if (left === this.start && span === this.span) return;
    this.select({ start: left, end: left + span });
  }

  // A resize keeps the opposite edge still. move() slides a window that crosses
  // either end and rounds its span and start separately, so the start edge is
  // rounded to a whole day and kept within the data before it gets there.
  resize(edge: 'start' | 'end', value: number) {
    if (edge === 'start') this.move(clamp(Math.round(value / DAY) * DAY, this.first, this.end - DAY), this.end);
    else this.move(this.start, clamp(value, this.start + DAY, this.last));
  }

  zoom(factor: number, fraction = 0.5) {
    if (!this.extent) return;
    const { start, end } = this.exact;
    const span = clamp((end - start) * factor, DAY, this.extent);
    const left = clamp(start + (end - start - span) * clamp(fraction, 0, 1), this.first, this.last - span);
    this.move(left, left + span);
    this.exact = { start: left, end: left + span };
  }

  nearest(time: number): number {
    let left = 0, right = this.visible.length - 1;
    if (right < 0) return -1;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (this.visible[mid].x < time) left = mid + 1;
      else right = mid;
    }
    return left && time - this.visible[left - 1].x <= this.visible[left].x - time ? left - 1 : left;
  }
}
