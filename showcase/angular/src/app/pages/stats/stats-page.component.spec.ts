import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { GlobeVisualizationService } from '../../core/globe/globe-visualization.service';
import { popularClientColours } from '../../core/stats/client-brand';
import { FSBTelemetryService } from '../../core/stats/fsb-telemetry.service';
import {
  DatasetState as FSBDatasetState,
  FSBTelemetryHeadline,
  FSBTelemetrySeries,
} from '../../core/stats/fsb-telemetry.types';
import { GitHubStatsService } from '../../core/stats/github-stats.service';
import {
  DatasetAvailability,
  DatasetState,
  GitHubCommitsStats,
  GitHubStarsStats,
} from '../../core/stats/github-stats.types';
import {
  AnyViewId,
  STATS_CHART_LOADER,
  StatsPageComponent,
} from './stats-page.component';

class FakeGitHubStatsService {
  readonly stars$ = new BehaviorSubject<DatasetState<GitHubStarsStats>>({ kind: 'loading' });
  readonly commits$ = new BehaviorSubject<DatasetState<GitHubCommitsStats>>({ kind: 'loading' });
  readonly start = jasmine.createSpy('githubStart');
  readonly stop = jasmine.createSpy('githubStop');
}

class FakeFSBTelemetryService {
  readonly headline$ = new BehaviorSubject<FSBDatasetState<FSBTelemetryHeadline>>({ kind: 'loading' });
  readonly series$ = new BehaviorSubject<FSBDatasetState<FSBTelemetrySeries>>({ kind: 'loading' });
  readonly start = jasmine.createSpy('fsbStart');
  readonly stop = jasmine.createSpy('fsbStop');
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

function availability(
  snapshotAt: number | null = Date.now(),
  upstreamStatus = '200',
  checkedAt = Date.now()
): DatasetAvailability {
  return { snapshotAt, checkedAt, upstreamStatus };
}

function readyState<T>(
  data: T,
  sourceAvailability = availability()
): DatasetState<T> {
  return { kind: 'ready', data, availability: sourceAvailability };
}

function stars(total = 12, historyComplete = true): GitHubStarsStats {
  return {
    schema_version: 1,
    total,
    history: [{ day_utc: '2026-07-21', total }],
    history_complete: historyComplete,
    source: 'repository-count',
    as_of: '2026-07-21T12:00:00Z',
  };
}

function starState(
  snapshotAt = Date.now(),
  upstreamStatus = '200',
  historyComplete = true
): DatasetState<GitHubStarsStats> {
  return readyState(
    stars(12, historyComplete),
    availability(snapshotAt, upstreamStatus)
  );
}

function commits(historyComplete = true): GitHubCommitsStats {
  return {
    schema_version: 1,
    total: 20,
    last_30_days: 4,
    history: [{ day_utc: '2026-07-21', total: 20 }],
    history_complete: historyComplete,
    as_of: new Date().toISOString(),
  };
}

function fsbHeadline(
  overrides: Partial<FSBTelemetryHeadline> = {}
): FSBTelemetryHeadline {
  const now = new Date().toISOString();
  return {
    generated_at: now,
    aggregate_as_of_day: now.slice(0, 10),
    aggregate_updated_at: now,
    active_users_now: 2,
    active_agents_now: 3,
    active_agents_reporting_users_now: 2,
    active_agents_coverage: 1,
    active_agents_bucket: '2-4',
    active_count_version: 2,
    active_history_since: '2026-07-01',
    active_history_complete: true,
    active_metric_semantics: 'reported_registry_count_v2',
    total_users: 4,
    users_365d: 4,
    total_agents_lifetime: null,
    agent_days_lifetime: null,
    agent_days_since_active_v2: 8,
    tokens_total_lifetime: 1000,
    tokens_24h: 100,
    popular_mcp_clients: [],
    popular_agents: [],
    popular_regions: [{ label: 'United States', uniq: 5 }],
    avg_agents_per_user: 1.5,
    avg_agents_per_reporting_user: 1.5,
    ...overrides,
  };
}

function fsbSeries(
  overrides: Partial<FSBTelemetrySeries> = {}
): FSBTelemetrySeries {
  const now = new Date().toISOString();
  return {
    generated_at: now,
    aggregate_as_of_day: now.slice(0, 10),
    aggregate_updated_at: now,
    d30: [],
    d90: [],
    d365: [],
    ...overrides,
  };
}

describe('StatsPageComponent visualization lifecycle', () => {
  let github: FakeGitHubStatsService;
  let fsb: FakeFSBTelemetryService;
  let globeStop: jasmine.Spy;
  let globe: jasmine.SpyObj<GlobeVisualizationService>;
  let chartLoader: Deferred<{ default: typeof FakeChart }>;
  let chartInstances: FakeChart[];

  class FakeChart {
    readonly destroy = jasmine.createSpy('chartDestroy');
    readonly setActiveElements = jasmine.createSpy('chartSetActiveElements');
    readonly update = jasmine.createSpy('chartUpdate');
    readonly tooltip = { setActiveElements: jasmine.createSpy('tooltipSetActiveElements') };

    constructor(
      readonly canvas: HTMLCanvasElement,
      readonly config: any
    ) {
      chartInstances.push(this);
    }
  }

  beforeEach(async () => {
    github = new FakeGitHubStatsService();
    fsb = new FakeFSBTelemetryService();
    globeStop = jasmine.createSpy('globeStop');
    globe = jasmine.createSpyObj<GlobeVisualizationService>('globe', ['setupGlobe']);
    globe.setupGlobe.and.returnValue(globeStop);
    chartLoader = deferred<{ default: typeof FakeChart }>();
    chartInstances = [];

    await TestBed.configureTestingModule({
      imports: [StatsPageComponent],
      providers: [
        { provide: GitHubStatsService, useValue: github },
        { provide: FSBTelemetryService, useValue: fsb },
        { provide: GlobeVisualizationService, useValue: globe },
        { provide: STATS_CHART_LOADER, useValue: () => chartLoader.promise },
      ],
    })
      .overrideComponent(StatsPageComponent, {
        set: {
          imports: [],
          template: `
            @if (isViewRenderable) {
              <canvas #chartCanvas></canvas>
              <canvas #globeCanvas></canvas>
            }
          `,
        },
      })
      .compileComponents();
  });

  async function createFixture(
    selectedView: AnyViewId = 'stars-cumulative'
  ): Promise<ComponentFixture<StatsPageComponent>> {
    const fixture = TestBed.createComponent(StatsPageComponent);
    fixture.componentInstance.selectedView = selectedView;
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return fixture;
  }

  async function settle(fixture: ComponentFixture<StatsPageComponent>): Promise<void> {
    await Promise.resolve();
    await fixture.whenStable();
  }

  it('renders the initial Stars chart when data arrives before Chart.js', async () => {
    const fixture = await createFixture();

    github.stars$.next(starState());
    await settle(fixture);
    expect(chartInstances).toHaveSize(0);
    expect(fixture.nativeElement.querySelector('canvas')).toBeNull();

    chartLoader.resolve({ default: FakeChart });
    await settle(fixture);

    expect(chartInstances).toHaveSize(1);
    expect(chartInstances[0].canvas).toBe(fixture.nativeElement.querySelector('canvas'));
    expect(chartInstances[0].config.type).toBe('line');
  });

  it('renders the initial Stars chart when Chart.js loads before data', async () => {
    const fixture = await createFixture();

    chartLoader.resolve({ default: FakeChart });
    await settle(fixture);
    expect(chartInstances).toHaveSize(0);
    expect(fixture.nativeElement.querySelector('canvas')).toBeNull();

    github.stars$.next(starState());
    await settle(fixture);

    expect(chartInstances).toHaveSize(1);
    expect(chartInstances[0].canvas).toBe(fixture.nativeElement.querySelector('canvas'));
  });

  it('mounts a chart for a usable snapshot outside the freshness SLA', async () => {
    const fixture = await createFixture();
    chartLoader.resolve({ default: FakeChart });
    await settle(fixture);

    github.stars$.next(starState(Date.now() - 16 * 60 * 1000));
    await settle(fixture);

    expect(fixture.componentInstance.viewState.kind).toBe('partial');
    expect(chartInstances).toHaveSize(1);
    expect(chartInstances[0].canvas).toBe(fixture.nativeElement.querySelector('canvas'));
  });

  it('coalesces a compound Active now update into one post-render redraw', async () => {
    const fixture = await createFixture('fsb-active-now');
    const redraw = spyOn<any>(fixture.componentInstance, 'redrawChart').and.callThrough();

    // One headline event updates both sources used by Active now. Both update
    // paths request a redraw, but only the final post-render callback may run.
    fsb.headline$.next(readyState(fsbHeadline()));
    await settle(fixture);

    expect(redraw).toHaveBeenCalledTimes(1);
    expect(globe.setupGlobe).toHaveBeenCalledTimes(1);
  });

  it('mounts the initial Active now globe without waiting for Chart.js', async () => {
    const fixture = await createFixture('fsb-active-now');

    fsb.headline$.next(readyState(fsbHeadline()));
    await settle(fixture);

    expect(chartInstances).toHaveSize(0);
    expect(globe.setupGlobe).toHaveBeenCalledTimes(1);
    expect(globe.setupGlobe.calls.mostRecent().args[0]).toBe(
      fixture.nativeElement.querySelectorAll('canvas')[1]
    );
  });

  it('plots published places at the server centroid, tight for a city', async () => {
    const fixture = await createFixture('fsb-active-now');
    fsb.headline$.next(readyState(fsbHeadline({
      users_by_region_365d: [
        { label: 'US-CA/San Jose', uniq: 5, lat: 37.3, lon: -121.9 },
        { label: 'JP', uniq: 6, lat: 36.2, lon: 138.3 },
        { label: 'US-TX', uniq: 5 },
        { label: 'Other', uniq: 25 },
      ],
    })));
    await settle(fixture);

    expect(globe.setupGlobe.calls.mostRecent().args[1]).toEqual([
      { lon: -121.9, lat: 37.3, spread: 1.5, count: 2 },
      { lon: 138.3, lat: 36.2, spread: 6, count: 2 },
      { lon: -99.3, lat: 31.5, spread: 3, count: 2 },
    ]);
    expect(fixture.componentInstance.hasPlottableRegions).toBeTrue();
    expect(fixture.componentInstance.accessibleGlobeData.map((d) => d.label))
      .toEqual(['San Jose, US-CA', 'JP', 'US-TX', 'Other']);
  });

  it('shows the empty-globe caption when only Other is published', async () => {
    const fixture = await createFixture('fsb-active-now');
    fsb.headline$.next(readyState(fsbHeadline({
      users_by_region_365d: [{ label: 'Other', uniq: 55 }],
    })));
    await settle(fixture);

    expect(globe.setupGlobe.calls.mostRecent().args[1]).toEqual([]);
    expect(fixture.componentInstance.hasPlottableRegions).toBeFalse();
  });

  it('colours Popular slices by brand and names only the top five beside the doughnut', async () => {
    const fixture = await createFixture('fsb-popular-mcp');
    chartLoader.resolve({ default: FakeChart });
    await settle(fixture);

    const clients = [
      { label: 'Claude', uniq: 12 }, { label: 'Codex', uniq: 5 }, { label: 'Cursor', uniq: 3 },
      { label: 'Grok', uniq: 3 }, { label: 'Grok Bot', uniq: 2 }, { label: 'Antigravity', uniq: 1 },
      { label: 'Hermes', uniq: 1 }, { label: 'OpenClaw', uniq: 1 }, { label: 'OpenCode', uniq: 1 },
    ];
    fsb.headline$.next(readyState(fsbHeadline({ popular_mcp_clients: clients })));
    await settle(fixture);

    const config = chartInstances[chartInstances.length - 1].config;
    const colours: string[] = config.data.datasets[0].backgroundColor;
    expect(config.type).toBe('doughnut');
    expect(config.data.labels).toEqual(clients.map((c) => c.label));
    const style = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    expect(colours).toEqual(popularClientColours(clients.map((c) => c.label), {
      text: token('--text-primary', '#f1f5f9'),
      surface: token('--bg-card', '#0a0a0a'),
      muted: token('--text-secondary', '#94a3b8'),
    }));
    expect(colours[0]).toBe('#d97757');
    expect(colours[5]).toBe('#4285f4');
    expect(new Set(colours).size).toBe(clients.length);
    expect(colours.every((colour) => /^#[0-9a-f]{6}$/.test(colour))).toBeTrue();
    // The canvas legend's colour boxes are replaced by the chip row; every
    // slice still names itself in the tooltip.
    expect(config.options.plugins.legend.display).toBeFalse();
    expect(config.options.plugins.tooltip.enabled).toBeTrue();

    const legend = fixture.componentInstance.popularLegend;
    expect(legend.map((item) => item.label)).toEqual(['Claude', 'Codex', 'Cursor', 'Grok', 'Grok Bot']);
    expect(legend.map((item) => item.color)).toEqual(colours.slice(0, 5));
    expect(legend[0].mask).toBe('url("/assets/providers/claude.svg")');
    expect(legend[4].mask).toBe('url("/assets/providers/grok-bot.png")');
    expect(legend[1].value).toBe('5');
    expect(fixture.componentInstance.tabMetrics[0]).toEqual({ label: 'clients (7d)', value: '9' });
  });

  it('lights up the matching slice while a legend chip is hovered', async () => {
    const fixture = await createFixture('fsb-popular-mcp');
    chartLoader.resolve({ default: FakeChart });
    await settle(fixture);
    fsb.headline$.next(readyState(fsbHeadline({
      popular_mcp_clients: [{ label: 'Claude', uniq: 3 }, { label: 'Codex', uniq: 2 }],
    })));
    await settle(fixture);
    const chart = chartInstances[chartInstances.length - 1];

    fixture.componentInstance.highlightSlice(1);
    expect(chart.setActiveElements).toHaveBeenCalledWith([{ datasetIndex: 0, index: 1 }]);
    expect(chart.tooltip.setActiveElements).toHaveBeenCalledWith([{ datasetIndex: 0, index: 1 }], { x: 0, y: 0 });
    expect(chart.update).toHaveBeenCalled();

    fixture.componentInstance.highlightSlice(null);
    expect(chart.setActiveElements).toHaveBeenCalledWith([]);
  });

  it('does not mount a chart when the loader resolves after destruction', async () => {
    const fixture = await createFixture();
    github.stars$.next(starState());
    await settle(fixture);

    fixture.destroy();
    chartLoader.resolve({ default: FakeChart });
    await chartLoader.promise;
    await Promise.resolve();

    expect(chartInstances).toHaveSize(0);
    expect(github.stop).toHaveBeenCalledTimes(1);
    expect(fsb.stop).toHaveBeenCalledTimes(1);
  });
});

describe('StatsPageComponent public status presentation', () => {
  let github: FakeGitHubStatsService;
  let fsb: FakeFSBTelemetryService;

  class RenderedChart {
    destroy(): void {}
  }

  beforeEach(async () => {
    github = new FakeGitHubStatsService();
    fsb = new FakeFSBTelemetryService();
    const globe = jasmine.createSpyObj<GlobeVisualizationService>('globe', ['setupGlobe']);
    globe.setupGlobe.and.returnValue(() => undefined);

    await TestBed.configureTestingModule({
      imports: [StatsPageComponent],
      providers: [
        provideRouter([]),
        { provide: GitHubStatsService, useValue: github },
        { provide: FSBTelemetryService, useValue: fsb },
        { provide: GlobeVisualizationService, useValue: globe },
        {
          provide: STATS_CHART_LOADER,
          useValue: () => Promise.resolve({ default: RenderedChart }),
        },
      ],
    }).compileComponents();
  });

  async function createFixture(
    selectedView: AnyViewId = 'stars-cumulative'
  ): Promise<ComponentFixture<StatsPageComponent>> {
    const fixture = TestBed.createComponent(StatsPageComponent);
    fixture.componentInstance.selectedView = selectedView;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  async function render(fixture: ComponentFixture<StatsPageComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function text(fixture: ComponentFixture<StatsPageComponent>, selector: string): string {
    return String(fixture.nativeElement.querySelector(selector)?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  it('shows Live without exposing incomplete star history', async () => {
    const fixture = await createFixture();

    github.stars$.next(starState(Date.now(), '200', false));
    await render(fixture);

    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-live-badge').getAttribute('title'))
      .toBeNull();
    expect(fixture.nativeElement.querySelector('.stats-live-badge').getAttribute('aria-label'))
      .toBeNull();
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();
  });

  it('shows Live without exposing a failed fresh GitHub check', async () => {
    const fixture = await createFixture();

    github.stars$.next(starState(Date.now() - 5 * 60 * 1000, '403'));
    await render(fixture);

    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();
  });

  it('keeps the public badge Live for a future-skewed usable snapshot', async () => {
    const fixture = await createFixture();

    github.stars$.next(starState(Date.now() + 6 * 60 * 1000, '403'));
    await render(fixture);

    expect(fixture.componentInstance.viewState.kind).toBe('partial');
    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();
  });

  it('keeps the badge Live for partial and error states while preserving the hard-error card', async () => {
    const fixture = await createFixture();

    github.stars$.next(starState(Date.now() - 16 * 60 * 1000));
    await render(fixture);
    expect(fixture.componentInstance.viewState.kind).toBe('partial');
    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();

    github.stars$.next(starState(Date.now() - 24 * 60 * 60 * 1000 - 1));
    await render(fixture);
    expect(fixture.componentInstance.viewState.kind).toBe('error');
    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.error-card')).not.toBeNull();
  });

  it('does not expose Active now reporting coverage or missing regions', async () => {
    const fixture = await createFixture('fsb-active-now');
    fsb.headline$.next(readyState(fsbHeadline({
      active_users_now: 32,
      active_agents_now: 0,
      active_agents_reporting_users_now: 0,
      active_agents_coverage: 0,
      avg_agents_per_reporting_user: 0,
      aggregate_updated_at: null,
      popular_regions: [],
    })));
    await render(fixture);

    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();
    const metricValues = Array.from(
      fixture.nativeElement.querySelectorAll('.stats-tab-metrics strong')
    ).map((node) => (node as HTMLElement).textContent?.trim());
    expect(metricValues).toEqual(['—', '—']);
  });

  it('hides expired aggregate pills while a fresh Active snapshot remains Live', async () => {
    const fixture = await createFixture('fsb-active-now');
    fsb.headline$.next(readyState(fsbHeadline({
      aggregate_updated_at: new Date(Date.now() - 24 * 60 * 60 * 1000 - 1).toISOString(),
    })));
    await render(fixture);

    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.componentInstance.hasFsbAggregateSnapshot).toBeFalse();
    expect(text(fixture, '.stats-headline')).toContain('active right now');
    expect(text(fixture, '.stats-headline')).not.toContain('users (365d)');
    expect(text(fixture, '.stats-headline')).not.toContain('Agent-days');
    expect(text(fixture, '.stats-headline')).not.toContain('tokens (24h)');
  });

  it('does not expose a delayed regional aggregate', async () => {
    const fixture = await createFixture('fsb-active-now');
    fsb.headline$.next(readyState(fsbHeadline({
      aggregate_updated_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    })));
    await render(fixture);

    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();
  });

  it('keeps Active now publicly Live when its internal state is partial', async () => {
    const fixture = await createFixture('fsb-active-now');
    fsb.headline$.next(readyState(
      fsbHeadline({ generated_at: 'not-a-date' }),
      availability(null)
    ));
    await render(fixture);

    expect(fixture.componentInstance.viewState.kind).toBe('partial');
    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-live-badge').getAttribute('aria-label'))
      .toBeNull();
  });

  it('keeps the badge Live while Tokens waits for independently ordered responses', async () => {
    const fixture = await createFixture('fsb-tokens');

    fsb.series$.next(readyState(fsbSeries()));
    await render(fixture);
    expect(fixture.componentInstance.viewState.kind).toBe('loading');
    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.skeleton')).not.toBeNull();

    fsb.headline$.next(readyState(fsbHeadline()));
    await render(fixture);
    expect(text(fixture, '.stats-live-badge')).toBe('Live');
  });

  it('switches the token headline and chart only after the task breakdowns reconcile', async () => {
    const fixture = await createFixture('fsb-tokens');
    const day = '2026-12-10';
    const bucket = {tokens: 37, tasks: 1, cached_tokens: 3, cache_known_tokens: 37,
      by_client: {Claude: 37}, by_task_type: {fsb_only: 37, mixed: 0, unknown: 0},
      by_source: {measured: 37, estimated: 0}};
    fsb.series$.next({kind: 'error', message: 'series unavailable'});
    fsb.headline$.next(readyState(fsbHeadline()));
    await render(fixture);
    expect(fixture.componentInstance.viewState.kind).toBe('ready');
    expect(fixture.componentInstance.formattedFsbTokens).toBe('Awaiting session data');
    const d30 = [{day_utc: day, session_tokens: 37}];
    const data = {version: 1 as const, since: day, last_24h: bucket, cumulative: bucket, d30};
    fsb.headline$.next(readyState(fsbHeadline({session_tokens: {...data,
      cumulative: {...bucket, by_source: {measured: 30, estimated: 0}}}})));
    await render(fixture);
    expect(fixture.componentInstance.sessionPoints).toEqual([]);
    fsb.headline$.next(readyState(fsbHeadline({session_tokens: data})));
    await render(fixture);
    expect(fixture.componentInstance.formattedFsbTokens).toBe('37');
    expect(fixture.componentInstance.sessionPoints).toEqual(d30);
    expect(text(fixture, '.session-token-table')).toContain('Claude');
  });

  it('does not expose incomplete commit history', async () => {
    const fixture = await createFixture('commits-cumulative');
    github.commits$.next(readyState(commits(false)));
    await render(fixture);

    expect(text(fixture, '.stats-live-badge')).toBe('Live');
    expect(fixture.nativeElement.querySelector('.stats-notice')).toBeNull();
  });
});
