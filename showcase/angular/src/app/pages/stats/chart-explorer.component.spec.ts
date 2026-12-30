import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Chart } from 'chart.js/auto';
import { BehaviorSubject } from 'rxjs';

import { DAY, point } from '../../core/stats/chart-range';
import { FSBTelemetryService } from '../../core/stats/fsb-telemetry.service';
import { GitHubStatsService } from '../../core/stats/github-stats.service';
import { STATS_CHART_LOADER, StatsPageComponent } from './stats-page.component';

// These run the page with the real Chart.js, because each of them depends on
// how it lays out, clips and resizes a chart.
describe('ChartExplorerComponent on a real chart', () => {
  const stars$ = new BehaviorSubject<unknown>({ kind: 'loading' });
  let fixture: ComponentFixture<StatsPageComponent>;
  let root: HTMLElement;

  const day = (value: string) => point(value, 0).x;
  // Stars skip every day on which the total stayed the same.
  const sparse = [
    { day_utc: '2025-08-04', total: 4 }, { day_utc: '2025-10-20', total: 23 },
    { day_utc: '2026-03-13', total: 24 }, { day_utc: '2026-06-01', total: 170 },
    { day_utc: '2026-12-25', total: 214 }, { day_utc: '2026-12-26', total: 215 },
  ];
  const daily = Array.from({ length: 501 }, (_, i) => ({
    day_utc: new Date(day('2025-01-01') + i * DAY).toISOString().slice(0, 10), total: i,
  }));

  const chart = () => Chart.getChart(root.querySelector<HTMLCanvasElement>('.chart-canvas-box canvas')!)!;
  const plot = () => root.querySelector<HTMLElement>('.plot')!;
  const range = () => fixture.componentInstance.lineRange!;
  const frames = async (count = 4) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  };

  async function show(history: { day_utc: string; total: number }[], width = 800) {
    stars$.next({ kind: 'loading' });
    fixture = TestBed.createComponent(StatsPageComponent);
    root = fixture.nativeElement;
    root.style.cssText = `display: block; width: ${width}px`;
    fixture.autoDetectChanges();
    stars$.next({
      kind: 'ready',
      data: { schema_version: 1, total: history.at(-1)!.total, history, history_complete: true, source: 'stargazers', as_of: new Date().toISOString() },
      availability: { snapshotAt: Date.now(), checkedAt: Date.now(), upstreamStatus: '200' },
    });
    await fixture.whenStable();
    await frames();
  }

  /** Where the drawn line meets an x position, or undefined if it does not reach it. */
  function lineAt(x: number) {
    const points = chart().getDatasetMeta(0).data;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      if (a.x <= x && x <= b.x) return a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
    }
    return undefined;
  }

  function expectLineAcrossThePlot() {
    const { left, right, top, bottom } = chart().chartArea;
    for (const x of [left + 1, right - 1]) {
      const y = lineAt(x);
      expect(y).withContext('line at ' + x).toBeDefined();
      expect(y!).toBeGreaterThanOrEqual(top - 1);
      expect(y!).toBeLessThanOrEqual(bottom + 1);
    }
  }

  function wheel(deltaY: number, fraction: number) {
    const { left, width } = chart().chartArea;
    const event = new WheelEvent('wheel', {
      bubbles: true, cancelable: true, ctrlKey: true, deltaY,
      clientX: plot().getBoundingClientRect().left + left + width * fraction,
    });
    plot().dispatchEvent(event);
    return event;
  }

  /** How far the crosshair is from the inspected point on the chart as it is now. */
  function crosshairError() {
    const guides = root.querySelector<HTMLElement>('.guides')!;
    const line = guides.querySelector<HTMLElement>('.vertical')!;
    const inspected = range().visible[Number(plot().getAttribute('aria-valuenow'))];
    return Math.abs(parseFloat(guides.style.left) + parseFloat(line.style.left) -
      chart().scales['x'].getPixelForValue(inspected.x));
  }

  beforeEach(async () => {
    const loading$ = new BehaviorSubject({ kind: 'loading' });
    const service = { start: () => {}, stop: () => {} };
    await TestBed.configureTestingModule({
      imports: [StatsPageComponent],
      providers: [
        provideRouter([]),
        { provide: GitHubStatsService, useValue: { ...service, stars$, commits$: loading$ } },
        { provide: FSBTelemetryService, useValue: { ...service, headline$: loading$, series$: loading$ } },
        { provide: STATS_CHART_LOADER, useValue: async () => ({ default: Chart }) },
      ],
    }).compileComponents();
  });

  it('draws the line up to both edges when the history has no entry on those days', async () => {
    await show(sparse);
    const year = Array.from(root.querySelectorAll<HTMLButtonElement>('.presets button')).at(-2)!;
    expect(year.textContent).toBe('1Y');
    year.click();
    await fixture.whenStable();
    expect(new Date(range().start).toISOString().slice(0, 10)).toBe('2025-12-27');
    expectLineAcrossThePlot();
    expect(root.querySelectorAll('#stats-chart-data li').length).toBe(4);
  });

  it('keeps the line through a range between two entries instead of reporting no data', async () => {
    await show(sparse);
    range().move(day('2025-11-01'), day('2026-03-01'));
    plot().dispatchEvent(new KeyboardEvent('keydown', { key: '+' }));
    await fixture.whenStable();
    expect(range().visible).toEqual([]);
    expectLineAcrossThePlot();
    expect(root.querySelector('.no-points')).toBeNull();
    expect(root.querySelector('.readout')).toBeNull();
  });

  it('zooms by the distance of a trackpad pinch and keeps the day under the pointer', async () => {
    await show(daily);
    const under = () => range().start + range().span * 0.3;
    const before = under();
    // A pinch that doubles the scale adds up to 100 * ln(2), in small steps.
    for (let i = 0; i < 35; i++) wheel(-100 * Math.LN2 / 35, 0.3);
    expect(range().span / DAY).toBe(250);
    expect(Math.abs(under() - before)).toBeLessThanOrEqual(DAY);
    // Steps far below one day still add up, and lead back to where they began.
    for (let i = 0; i < 200; i++) wheel(-1, 0.3);
    expect(range().span / DAY).toBe(34);
    expect(Math.abs(under() - before)).toBeLessThanOrEqual(DAY);
    for (let i = 0; i < 200; i++) wheel(1, 0.3);
    expect(range().span / DAY).toBe(250);
    // Sideways scrolling is not a zoom, and still must not scale the page.
    expect(wheel(0, 0.3).defaultPrevented).toBeTrue();
    expect(range().span / DAY).toBe(250);
    // One notch of a mouse wheel stays a moderate step.
    wheel(-120, 0.5);
    expect(range().span / DAY).toBeGreaterThan(150);
    expect(range().span / DAY).toBeLessThan(180);
  });

  for (const [width, fewest] of [[320, 2], [400, 3], [800, 7], [1150, 8]]) {
    it(`writes level, evenly spaced dates that never touch in a ${width}px card`, async () => {
      await show(daily, width);
      const check = () => {
        const x = chart().scales['x'];
        const { ctx, ticks } = x;
        ctx.save();
        ctx.font = `${chart().options.font!.size}px ${chart().options.font!.family}`;
        const labels = ticks.map((tick, i) => {
          const half = ctx.measureText(String(tick.label)).width / 2;
          return { day: tick.value / DAY, left: x.getPixelForTick(i) - half, right: x.getPixelForTick(i) + half };
        });
        ctx.restore();
        expect((x as unknown as { labelRotation: number }).labelRotation).toBe(0);
        expect(labels[0].day).toBe(range().start / DAY);
        expect(labels.at(-1)!.day).toBe(range().end / DAY);
        const steps = labels.slice(1).map((label, i) => label.day - labels[i].day);
        expect(steps.every(Number.isInteger)).toBeTrue();
        expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(1);
        for (let i = 1; i < labels.length; i++) expect(labels[i].left - labels[i - 1].right).toBeGreaterThan(8);
        return labels.length;
      };
      expect(check()).toBeGreaterThanOrEqual(fewest);
      root.querySelector<HTMLButtonElement>('.presets button')!.click();
      await fixture.whenStable();
      check();
    });
  }

  it('keeps the crosshair on its point when the chart is resized or rebuilt', async () => {
    await show(daily);
    plot().focus();
    plot().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    expect(crosshairError()).toBeLessThan(1);
    const before = chart().width;
    root.style.width = '480px';
    await frames();
    expect(chart().width).toBeLessThan(before);
    expect(crosshairError()).toBeLessThan(1);
    const old = chart();
    stars$.next({ ...stars$.value as object, data: {
      schema_version: 1, total: 900, history_complete: true, source: 'stargazers', as_of: new Date().toISOString(),
      history: [...daily, { day_utc: '2026-12-01', total: 900 }],
    } });
    await fixture.whenStable();
    await frames();
    expect(chart()).not.toBe(old);
    expect(crosshairError()).toBeLessThan(1);
  });
});
