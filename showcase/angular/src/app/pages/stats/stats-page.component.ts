// /stats Easter-egg page (quick task 260514-1nv).
//
// SSR contract:
//   * ngOnInit runs on server AND client; it ONLY sets <title> and the
//     robots noindex meta tag -- no DOM probing, no fetches, no Chart.js.
//   * afterNextRender(...) only runs in the browser (Angular contract). All
//     Chart.js access + GitHubStatsService.start() lives there, so the SSR
//     bundle never imports chart.js.
//   * The component participates in routing via lazy loadComponent from
//     app.routes.ts and is pinned to RenderMode.Client in app.routes.server.ts
//     -- so it is never prerendered into static HTML under any locale subpath.
//   * Crawler invariant: no entry in sitemap.xml / llms.txt / llms-full.txt /
//     prerender-routes.txt / hreflang verifier ROUTE_PATHS / locale-seo. The
//     <meta name="robots" content="noindex, nofollow"> tag is belt-and-
//     suspenders for the rare case a crawler stumbles in via the footer link.

import {
  AfterRenderRef,
  Component,
  ElementRef,
  HostListener,
  InjectionToken,
  Injector,
  LOCALE_ID,
  NgZone,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  afterNextRender,
  inject,
} from '@angular/core';
import { CommonModule, DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Title, Meta } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import type { ScriptableChartContext } from 'chart.js';
import { Subscription } from 'rxjs';

import { clearPublicHead } from '../../core/seo/locale-seo';
import { CLIENT_BRANDS, logoMaskUrl, POPULAR_LEGEND_SIZE, popularClientColours } from '../../core/stats/client-brand';
import { APP_VERSION } from '../../core/seo/version';
import { GitHubStatsService } from '../../core/stats/github-stats.service';
import {
  DatasetState,
  GitHubCommitsStats,
  GitHubStarsStats,
  StatsViewId,
} from '../../core/stats/github-stats.types';
import { ChartRange, DAY, point, tokenChartPoints } from '../../core/stats/chart-range';
import { ChartExplorerComponent, chartNotePlugin, chartResizePlugin, spreadDates } from './chart-explorer.component';
import { FSBTelemetryService } from '../../core/stats/fsb-telemetry.service';
import {
  DatasetState as FSBDatasetState,
  FSBTelemetryHeadline,
  FSBTelemetryRegion,
  FSBTelemetrySeries,
} from '../../core/stats/fsb-telemetry.types';
import {
  activeSnapshotDatasetState,
  aggregateDatasetState,
  initialStatsSourceStates,
  rollingSevenDayStars,
  selectedStatsViewState,
  sourcesForStatsView,
  StatsDataSource,
  StatsSourceStateMap,
  StatsViewDataState,
  updateStatsSourceState,
} from '../../core/stats/stats-view.model';
import { regionDisplayName, regionPlaceName, regionPosition, regionSpread } from '../../core/stats/region-geo';
import { GlobeVisualizationService } from '../../core/globe/globe-visualization.service';
import { GlobeRegion } from '../../core/globe/globe-visualization.types';
import { LanguagePickerComponent } from '../../layout/language-picker/language-picker.component';

type StatsChartLoader = () => Promise<any>;

export const STATS_CHART_LOADER = new InjectionToken<StatsChartLoader>(
  'STATS_CHART_LOADER',
  {
    providedIn: 'root',
    factory: () => () => import('chart.js/auto'),
  }
);

// The picker combines two GitHub aggregate views with three FSB telemetry
// views. The local union keeps component switches limited to those five.
export type FSBViewId = 'fsb-active-now' | 'fsb-tokens' | 'fsb-popular-mcp';
export type GitHubViewId = Extract<
  StatsViewId,
  'stars-cumulative' | 'commits-cumulative'
>;
export type AnyViewId = GitHubViewId | FSBViewId;

interface ViewOption {
  id: AnyViewId;
  label: string;
}

interface TabMetric {
  label: string;
  value: string;
}

interface AccessibleDatum {
  label: string;
  value: string;
}

@Component({
  selector: 'app-stats-page',
  standalone: true,
  imports: [CommonModule, RouterLink, LanguagePickerComponent, ChartExplorerComponent],
  templateUrl: './stats-page.component.html',
  styleUrl: './stats-page.component.scss',
})
export class StatsPageComponent implements OnInit, OnDestroy {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly statsService = inject(GitHubStatsService);
  // Phase 274 / STATS-03 -- FSB telemetry stream alongside GitHub stats.
  private readonly fsbService = inject(FSBTelemetryService);
  private readonly globeService = inject(GlobeVisualizationService);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly chartLoader = inject(STATS_CHART_LOADER);

  readonly appVersion = APP_VERSION;
  readonly fallbackErrorMessage = $localize`:@@stats.error.default:Network or parse error.`;

  @ViewChild('chartCanvas') chartCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('globeCanvas') globeCanvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('activeViewButton') activeViewButton?: ElementRef<HTMLButtonElement>;

  readonly views: readonly ViewOption[] = [
    { id: 'stars-cumulative', label: $localize`:@@stats.view.cumulativeStars:Stars` },
    { id: 'commits-cumulative', label: $localize`:@@stats.view.cumulativeCommits:Commits` },
    { id: 'fsb-active-now', label: $localize`:@@SHOWCASE_STATS_FSB_VIEW_ACTIVE:Active now` },
    { id: 'fsb-tokens', label: $localize`:@@SHOWCASE_STATS_FSB_VIEW_TOKENS:Tokens` },
    { id: 'fsb-popular-mcp', label: $localize`:@@SHOWCASE_STATS_FSB_VIEW_POPULAR_MCP:Popular` },
  ];

  selectedView: AnyViewId = 'stars-cumulative';
  private sourceStates: StatsSourceStateMap = initialStatsSourceStates();
  private chartLibraryState: 'loading' | 'ready' | 'error' = 'loading';

  @ViewChild('viewPicker') private viewPicker?: ElementRef<HTMLElement>;
  pickerOpen = false;

  // Latest dataset snapshots, populated from subject subscriptions. We keep
  // these as fields (not signals) because the redraw cycle is driven by
  // setView() / new dataset arrival, not by Angular change-detection ticks.
  private latestStars: GitHubStarsStats | null = null;
  private latestCommits: GitHubCommitsStats | null = null;

  // Phase 274 / STATS-02 + STATS-03 -- FSB telemetry snapshots; template
  // reads `fsbHeadline` getter for the live headline row above the chart card.
  private latestFsbHeadline: FSBTelemetryHeadline | null = null;
  private latestFsbSeries: FSBTelemetrySeries | null = null;

  @ViewChild(ChartExplorerComponent) private explorer?: ChartExplorerComponent;
  private readonly ranges = {
    'stars-cumulative': new ChartRange(),
    'commits-cumulative': new ChartRange(),
    'fsb-tokens': new ChartRange(30, DAY),
  };

  get lineRange() {
    const view = this.selectedView;
    return view === 'stars-cumulative' || view === 'commits-cumulative' || view === 'fsb-tokens'
      ? this.ranges[view] : undefined;
  }

  private sessionSummary: FSBTelemetryHeadline['session_tokens'];

  // Live totals and recent task days must reconcile independently of the
  // browser-call archive, which is used only for earlier chart dates.
  private verifiedSessionTokens(summary: FSBTelemetryHeadline['session_tokens']) {
    if (summary?.version !== 1 || !summary.since) return;
    const { cumulative, last_24h, d30, since } = summary;
    if (!Array.isArray(d30) || !d30.length || d30.length > 30) return;
    const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
    for (const bucket of [cumulative, last_24h]) {
      if (!bucket || !count(bucket.tokens)) return;
      for (const group of [bucket.by_client, bucket.by_task_type, bucket.by_source]) {
        if (!group || typeof group !== 'object' || Array.isArray(group)) return;
        const values = Object.values(group);
        if (!values.every(count) || values.reduce((sum, n) => sum + n, 0) !== bucket.tokens) return;
      }
    }
    if (last_24h.tokens > cumulative.tokens) return;
    let total = 0;
    let previous = '';
    for (const point of d30) {
      if (!point || !count(point.session_tokens) || !/^\d{4}-\d{2}-\d{2}$/.test(point.day_utc) ||
          point.day_utc <= previous || point.day_utc < since) return;
      const date = new Date(point.day_utc);
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== point.day_utc) return;
      previous = point.day_utc;
      total += point.session_tokens;
    }
    if (total > cumulative.tokens || (d30[0].day_utc === since && total !== cumulative.tokens)) return;
    return summary;
  }

  get fsbHeadline(): FSBTelemetryHeadline | null {
    return this.latestFsbHeadline;
  }

  get viewState(): StatsViewDataState {
    const dataState = selectedStatsViewState(this.selectedView, this.sourceStates);
    if (dataState.kind === 'error' || dataState.kind === 'loading') return dataState;
    if (this.requiresChartLibrary && this.chartLibraryState === 'loading') return { kind: 'loading' };
    if (this.requiresChartLibrary && this.chartLibraryState === 'error') {
      return {
        kind: 'error',
        message: CHART_LIBRARY_ERROR,
      };
    }
    if (this.requiresChartLibrary && this.chartRenderErrorView === this.selectedView) {
      return {
        kind: 'error',
        message: this.chartRenderErrorMessage || CHART_RENDER_ERROR,
      };
    }
    return dataState;
  }

  get isViewRenderable(): boolean {
    return this.viewState.kind === 'ready' ||
      this.viewState.kind === 'partial';
  }

  get headlinePending(): boolean {
    return this.sourceStates['fsb-headline'].kind === 'loading' && !this.latestFsbHeadline;
  }

  get hasFsbHeadlineSnapshot(): boolean {
    if (this.latestFsbHeadline === null) return false;
    const activeState = selectedStatsViewState('fsb-active-now', this.sourceStates);
    return activeState.kind === 'ready' || activeState.kind === 'partial' ||
      this.hasFsbAggregateSnapshot;
  }

  get hasFsbAggregateSnapshot(): boolean {
    const aggregateState = selectedStatsViewState('fsb-popular-mcp', this.sourceStates);
    return aggregateState.kind === 'ready' || aggregateState.kind === 'partial';
  }

  get isFsbActiveSnapshotCurrent(): boolean {
    return selectedStatsViewState('fsb-active-now', this.sourceStates).kind === 'ready';
  }

  get isMcpEmpty(): boolean {
    return this.selectedView === 'fsb-popular-mcp' &&
      this.latestFsbHeadline !== null &&
      this.latestFsbHeadline.popular_mcp_clients.length === 0;
  }

  // Error text reaching the card must always be localized. Upstream messages are
  // developer diagnostics (and browser-native strings like "Failed to fetch"),
  // so map the states a reader can act on and send everything else to the
  // generic fallback rather than rendering raw English.
  get errorMessage(): string {
    const state = this.viewState;
    if (state.kind !== 'error') return '';
    const raw = state.message || '';
    if (PRELOCALIZED_ERRORS.has(raw)) return raw;
    if (/warming up/i.test(raw)) {
      return $localize`:@@stats.error.warmingUp:Stats are warming up; retrying shortly.`;
    }
    if (/freshness metadata/i.test(raw)) {
      return $localize`:@@stats.error.missingFreshness:The stats response is missing freshness metadata.`;
    }
    if (/24 hours old/i.test(raw)) {
      return $localize`:@@stats.error.stale:The last usable snapshot is more than 24 hours old.`;
    }
    if (/^Malformed/i.test(raw)) {
      return $localize`:@@stats.error.malformed:The stats response was malformed.`;
    }
    if (/browser-only/i.test(raw)) {
      return $localize`:@@stats.error.browserOnly:Stats are only available in the browser.`;
    }
    return this.fallbackErrorMessage;
  }

  get chartAriaLabel(): string {
    switch (this.selectedView) {
      case 'stars-cumulative':
        return $localize`:@@stats.chart.stars.aria:Cumulative repository stars over time`;
      case 'commits-cumulative':
        return $localize`:@@stats.chart.commits.aria:Cumulative repository commits over time`;
      case 'fsb-tokens':
        if (!this.lineRange?.initial) return this.activeViewLabel;
        return $localize`:@@stats.chart.tokens.aria:FSB token usage over the last 30 days`;
      case 'fsb-popular-mcp':
        return $localize`:@@stats.chart.mcp.aria:Share of tracked MCP clients`;
      default:
        return this.activeViewLabel;
    }
  }

  // A cursor move does not change the visible dates. Reuse their formatted
  // values instead of reformatting hundreds of points on every pointer event.
  private accessibleLine?: { points: ChartRange['visible']; rows: AccessibleDatum[] };

  get accessibleChartData(): readonly AccessibleDatum[] {
    const range = this.lineRange;
    if (range) {
      if (this.accessibleLine?.points === range.visible) return this.accessibleLine.rows;
      const rows = range.visible.map(({ x, y, note }) => ({
        label: new Date(x).toISOString().slice(0, 10),
        value: this.fmtNum(y) + (note ? ' · ' + note : ''),
      }));
      this.accessibleLine = {points: range.visible, rows};
      return rows;
    }
    if (this.selectedView !== 'fsb-popular-mcp') return [];
    return (this.latestFsbHeadline?.popular_mcp_clients ?? []).map((item) => ({
      label: this.displayLabel(item.label),
      value: this.fmtNum(item.uniq),
    }));
  }

  // The server emits geographic identifiers ('DE', 'US-CA', 'US-CA/San Jose')
  // that stay untranslated, plus two English sentinels that are prose and must
  // not. See region-geo.ts for the full label contract.
  displayLabel(label: string): string {
    if (label === 'unknown') return $localize`:@@stats.label.unknown:Unknown`;
    if (label === 'Other') return $localize`:@@stats.label.other:Other`;
    return regionDisplayName(label);
  }

  get accessibleGlobeData(): readonly AccessibleDatum[] {
    return this.globeRegionList.map((item) => ({
      label: this.displayLabel(item.label),
      value: this.fmtNum(item.uniq),
    }));
  }

  get globeAriaLabel(): string {
    return $localize`:@@stats.globe.aria:Globe showing where FSB installs were last seen over the past 365 days, by city, state, or country`;
  }

  get tabMetrics(): readonly TabMetric[] {
    const headline = this.latestFsbHeadline;
    switch (this.selectedView) {
      case 'stars-cumulative': {
        const rolling = this.latestStars ? rollingSevenDayStars(this.latestStars) : null;
        return [
          { label: $localize`:@@stats.metric.totalStars:total stars`, value: this.fmtNum(this.latestStars?.total ?? 0) },
          { label: $localize`:@@stats.metric.last7Days:last 7 days`, value: rolling === null ? '—' : this.fmtNum(rolling) },
        ];
      }
      case 'commits-cumulative': {
        const commitsComplete = this.latestCommits?.history_complete !== false;
        return [
          {
            label: $localize`:@@stats.metric.totalCommits:total commits`,
            value: `${commitsComplete ? '' : '≥'}${this.fmtNum(this.latestCommits?.total ?? 0)}`,
          },
          {
            label: $localize`:@@stats.metric.last30Days:last 30 days`,
            value: `${commitsComplete ? '' : '≥'}${this.fmtNum(this.latestCommits?.last_30_days ?? 0)}`,
          },
        ];
      }
      case 'fsb-active-now': {
        const reportingUsers = headline?.active_agents_reporting_users_now;
        const hasTrustedActiveCount = Number(headline?.active_count_version) >= 2 &&
          headline?.active_metric_semantics === 'reported_registry_count_v2' &&
          typeof reportingUsers === 'number' && Number.isInteger(reportingUsers) &&
          reportingUsers > 0;
        const reportedAverage = headline?.avg_agents_per_reporting_user;
        return [
          {
            label: $localize`:@@stats.metric.activeAgents:active agents`,
            value: hasTrustedActiveCount ? this.fmtNum(headline?.active_agents_now ?? 0) : '—',
          },
          {
            label: $localize`:@@stats.metric.avgPerUser:avg/reporting user`,
            value: hasTrustedActiveCount &&
              typeof reportedAverage === 'number' && Number.isFinite(reportedAverage)
              ? reportedAverage.toFixed(1)
              : '—',
          },
        ];
      }
      case 'fsb-tokens':
        return [
          {
            label: $localize`:@@stats.metric.tokensLifetime:tokens`,
            value: this.sessionSummary ? this.fmtBig(this.sessionSummary.cumulative.tokens) : '—',
          },
          { label: $localize`:@@stats.metric.tokens24h:tokens (24h)`, value: this.formattedFsbTokens },
        ];
      case 'fsb-popular-mcp': {
        const list = headline?.popular_mcp_clients ?? [];
        const top = list[0];
        return [
          { label: $localize`:@@stats.metric.trackedClients:clients (7d)`, value: this.fmtNum(list.length) },
          { label: top ? $localize`:@@stats.metric.topNamed:top: ${this.displayLabel(top.label)}:entityLabel:` : $localize`:@@stats.metric.topClient:top client`, value: top ? this.fmtNum(top.uniq) : '0' },
        ];
      }
      default:
        // Legacy GitHub helper view IDs are not exposed by this page.
        return [];
    }
  }

  get formattedFsbActive(): string {
    return this.fmtNum(this.latestFsbHeadline?.active_users_now ?? 0);
  }

  get formattedFsbTotal(): string {
    return this.fmtNum(
      this.latestFsbHeadline?.users_365d ?? this.latestFsbHeadline?.total_users ?? 0
    );
  }

  get formattedFsbAgentDays(): string {
    return this.fmtBig(this.latestFsbHeadline?.agent_days_since_active_v2 ?? 0);
  }

  get hasFsbAgentDaysSinceActiveV2(): boolean {
    return typeof this.latestFsbHeadline?.agent_days_since_active_v2 === 'number' &&
      Number.isFinite(this.latestFsbHeadline.agent_days_since_active_v2);
  }

  get formattedFsbTokens(): string {
    return this.sessionSummary ? this.fmtBig(this.sessionSummary.last_24h.tokens) : '—';
  }

  get activeViewLabel(): string {
    return this.views.find((v) => v.id === this.selectedView)?.label ?? '';
  }

  get viewPickerAriaLabel(): string {
    return $localize`:@@stats.view.currentAria:Choose stats view. Current view: ${this.activeViewLabel}:viewLabel:`;
  }

  private get requiresChartLibrary(): boolean {
    return this.selectedView === 'stars-cumulative' ||
      this.selectedView === 'commits-cumulative' ||
      this.selectedView === 'fsb-tokens' ||
      (this.selectedView === 'fsb-popular-mcp' && !this.isMcpEmpty);
  }

  // Redesign: whether the "Active now" globe has at least one geolocatable
  // region to glow. k>=5-anonymity-floored entries like 'unknown'/'Other'
  // (see region-geo.ts) don't count -- the annotation caption falls back to
  // an explicit "still gathering data" message when this is false rather
  // than silently showing a globe with no nodes.
  get hasPlottableRegions(): boolean {
    return this.globeRegionList.some((r) => regionPosition(r) !== null);
  }

  private get globeRegionList(): readonly FSBTelemetryRegion[] {
    const persistent = this.latestFsbHeadline?.users_by_region_365d;
    if (persistent && persistent.length > 0) return persistent;
    return this.latestFsbHeadline?.popular_regions ?? [];
  }

  get otherViews(): readonly ViewOption[] {
    return this.views.filter(view => view.id !== this.selectedView);
  }

  // Chart.js Chart class -- captured from the dynamic import inside
  // afterNextRender. Typed `any` because we never import the type on the
  // server bundle.
  private ChartCtor: any = null;
  private chartInstance: any = null;
  private chartRenderErrorView: AnyViewId | null = null;
  private chartRenderErrorMessage = '';
  @ViewChild('globeTooltip') private globeTooltip?: ElementRef<HTMLElement>;
  @ViewChild('globeGrip') private globeGrip?: ElementRef<HTMLElement>;
  // A refresh replaces the probes, not the motion controller attached to this canvas.
  private stopGlobe: ReturnType<GlobeVisualizationService['setupGlobe']>;
  // JSON snapshot of the popular_regions list backing the running globe --
  // lets redrawChart() keep the globe spinning across redraws that don't
  // change the region data. Meaningful only while stopGlobe is set.
  private lastGlobeKey = '';
  private pendingViewRedraw: AfterRenderRef | null = null;

  private subs: Subscription[] = [];
  // Set by ngOnDestroy so the async bootstrap() can tell when it lost the
  // race against a route change (see the guard after the chart.js import).
  private destroyed = false;
  private themeMedia: MediaQueryList | null = null;
  private motionMedia: MediaQueryList | null = null;
  private prefersReducedMotion = false;
  private readonly onThemeChange = () => this.scheduleViewRedraw();
  private readonly onMotionChange = (event: MediaQueryListEvent) => {
    this.prefersReducedMotion = event.matches;
    this.stopGlobe?.();
    this.stopGlobe = undefined;
    this.lastGlobeKey = '';
    this.scheduleViewRedraw();
  };

  constructor() {
    afterNextRender(() => {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        this.themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
        this.themeMedia.addEventListener('change', this.onThemeChange);
        this.motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.prefersReducedMotion = this.motionMedia.matches;
        this.motionMedia.addEventListener('change', this.onMotionChange);
      }
      this.bootstrapData();
      void this.bootstrapChart();
    });
  }

  ngOnInit(): void {
    // Runs on server + browser. Static head-only work: metadata + robots noindex.
    this.title.setTitle($localize`:@@stats.meta.title:FSB · Stats`);
    clearPublicHead(this.doc);
    this.meta.updateTag({
      name: 'description',
      content: $localize`:@@stats.meta.description:Live aggregate adoption, usage, and repository signals for FSB.`,
    });
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.statsService.stop();
    // Phase 274 / STATS-03 -- mirror lifecycle for the FSB telemetry service.
    this.fsbService.stop();
    for (const s of this.subs) s.unsubscribe();
    this.subs = [];
    if (this.themeMedia) {
      this.themeMedia.removeEventListener('change', this.onThemeChange);
      this.themeMedia = null;
    }
    if (this.motionMedia) {
      this.motionMedia.removeEventListener('change', this.onMotionChange);
      this.motionMedia = null;
    }
    if (this.chartInstance) {
      try {
        this.chartInstance.destroy();
      } catch {
        /* swallow */
      }
      this.chartInstance = null;
    }
    this.stopGlobe?.();
    this.stopGlobe = undefined;
    this.cancelPendingViewRedraw();
    this.meta.removeTag('name="robots"');
  }

  setView(id: AnyViewId): void {
    this.pickerOpen = false;
    if (this.selectedView === id) return;
    this.clearChartRenderError(id);
    this.selectedView = id;
    this.scheduleViewRedraw();
  }

  selectView(id: AnyViewId): void {
    // Move focus before Angular removes the selected option from the list.
    if (!this.focusIsElsewhere()) this.activeViewButton?.nativeElement.focus({ preventScroll: true });
    this.setView(id);
  }

  onPickerHover(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    if (event.type === 'pointerenter') this.pickerOpen = true;
    else if (!this.viewPicker?.nativeElement.querySelector(':focus-visible')) this.pickerOpen = false;
  }

  onPickerFocus(): void {
    if (this.activeViewButton?.nativeElement.matches(':focus-visible')) this.pickerOpen = true;
  }

  togglePicker(event: MouseEvent): void {
    // A mouse click follows pointerenter. Keep the list visible under the pointer.
    this.pickerOpen = (event as PointerEvent).pointerType === 'mouse' || !this.pickerOpen;
  }

  onPickerBlur(event: FocusEvent): void {
    if (!this.viewPicker?.nativeElement.contains(event.relatedTarget as Node | null)) this.pickerOpen = false;
  }

  @HostListener('document:pointerdown', ['$event'])
  onOutsidePress(event: PointerEvent): void {
    if (this.pickerOpen && !this.viewPicker?.nativeElement.contains(event.target as Node)) this.pickerOpen = false;
  }

  @HostListener('document:keydown.escape')
  closePicker(): void {
    if (!this.pickerOpen) return;
    if (this.viewPicker?.nativeElement.contains(this.doc.activeElement)) {
      this.activeViewButton?.nativeElement.focus({ preventScroll: true });
    }
    this.pickerOpen = false;
  }

  onViewPickerKeydown(event: KeyboardEvent): void {
    const current = this.views.findIndex((view) => view.id === this.selectedView);
    let next = current;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = (current + 1) % this.views.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (current - 1 + this.views.length) % this.views.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = this.views.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    this.selectView(this.views[next].id);
  }

  trackByMetric(index: number, metric: TabMetric): string {
    return `${metric.label}:${index}`;
  }

  private fmtNum(value: number): string {
    return new Intl.NumberFormat(this.localeId).format(Math.round(value || 0));
  }

  private fmtBig(value: number): string {
    if (value >= 1_000) {
      return new Intl.NumberFormat(this.localeId, {
        maximumFractionDigits: 1,
        notation: 'compact',
      }).format(value);
    }
    return this.fmtNum(value);
  }

  private bootstrapData(): void {
    if (!isPlatformBrowser(this.platformId) || this.destroyed) return;
    this.sourceStates = initialStatsSourceStates();

    // start() synchronously resets singleton subjects to loading before the
    // subscriptions attach, so a snapshot from a previous route visit cannot
    // flash as ready in this component.
    this.statsService.start();
    this.fsbService.start();
    this.subs.push(
      this.statsService.stars$.subscribe((state) =>
        this.zone.run(() => this.onSourceUpdate('stars', state))
      ),
      this.statsService.commits$.subscribe((state) =>
        this.zone.run(() => this.onSourceUpdate('commits', state))
      ),
      this.fsbService.headline$.subscribe((state) =>
        this.zone.run(() => this.onFsbHeadlineUpdate(state))
      ),
      this.fsbService.series$.subscribe((state) =>
        this.zone.run(() => this.onFsbSeriesUpdate(state))
      )
    );
  }

  private async bootstrapChart(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) return;
    try {
      const chartMod = await this.chartLoader();
      if (this.destroyed) return;
      this.zone.run(() => {
        if (this.destroyed) return;
        this.ChartCtor = chartMod.default ?? chartMod;
        this.chartLibraryState = 'ready';
        this.scheduleViewRedraw();
      });
    } catch (err) {
      console.warn('[stats-page] failed to load chart.js', err);
      if (this.destroyed) return;
      this.zone.run(() => {
        if (this.destroyed) return;
        this.chartLibraryState = 'error';
        this.scheduleViewRedraw();
      });
    }
  }

  private onFsbHeadlineUpdate(state: FSBDatasetState<FSBTelemetryHeadline>): void {
    if (state.kind === 'ready') {
      this.latestFsbHeadline = state.data;
      this.sessionSummary = this.verifiedSessionTokens(state.data.session_tokens);
      this.refreshTokenRange();
      this.onSourceState(
        'fsb-active',
        activeSnapshotDatasetState(state.data, state.availability)
      );
      this.onSourceState(
        'fsb-headline',
        aggregateDatasetState(state.data, state.availability)
      );
    } else {
      this.onSourceState('fsb-active', state);
      this.onSourceState('fsb-headline', state);
    }
  }

  private refreshTokenRange(): void {
    const note = $localize`:@@stats.tokens.changeover:Token counts expanded from browser calls to whole tasks.`;
    this.ranges['fsb-tokens'].setData(tokenChartPoints(this.sessionSummary, this.latestFsbSeries, note));
  }

  private onFsbSeriesUpdate(state: FSBDatasetState<FSBTelemetrySeries>): void {
    this.latestFsbSeries = state.kind === 'ready' ? state.data : null;
    this.refreshTokenRange();
    if (this.selectedView === 'fsb-tokens' && this.isViewRenderable) this.scheduleViewRedraw();
    this.onSourceState(
      'fsb-series',
      state.kind === 'ready' ? aggregateDatasetState(state.data, state.availability) : state
    );
  }

  private onSourceUpdate(key: 'stars' | 'commits', state: DatasetState<unknown>): void {
    if (state.kind === 'ready') {
      if (key === 'stars') {
        this.latestStars = state.data as GitHubStarsStats;
        this.ranges['stars-cumulative'].setData(this.latestStars.history.map(p => point(p.day_utc, p.total)));
      } else {
        this.latestCommits = state.data as GitHubCommitsStats;
        this.ranges['commits-cumulative'].setData(this.latestCommits.history.map(p => point(p.day_utc, p.total)));
      }
    }
    this.onSourceState(key, state);
  }

  private onSourceState(
    source: StatsDataSource,
    state: DatasetState<unknown> | FSBDatasetState<unknown>
  ): void {
    this.sourceStates = updateStatsSourceState(
      this.sourceStates,
      source,
      state as DatasetState<unknown>
    );
    if (!sourcesForStatsView(this.selectedView).includes(source)) return;
    if (state.kind === 'ready') {
      this.clearChartRenderError(this.selectedView);
    }
    if (!this.isViewRenderable) this.teardownVisualization();
    this.scheduleViewRedraw();
  }

  private scheduleViewRedraw(): void {
    this.cancelPendingViewRedraw();
    if (!isPlatformBrowser(this.platformId) || this.destroyed) return;
    this.pendingViewRedraw = afterNextRender(
      {
        mixedReadWrite: () => {
          this.pendingViewRedraw = null;
          if (this.destroyed) return;
          this.zone.runOutsideAngular(() => this.redrawChart());
        },
      },
      { injector: this.injector }
    );
  }

  private cancelPendingViewRedraw(): void {
    this.pendingViewRedraw?.destroy();
    this.pendingViewRedraw = null;
  }

  private redrawChart(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    if (!this.isViewRenderable) {
      this.teardownVisualization();
      return;
    }

    if (this.selectedView === 'fsb-active-now') {
      const key = JSON.stringify({
        regions: this.globeRegionList,
        reducedMotion: this.prefersReducedMotion,
        theme: this.doc.documentElement.getAttribute('data-theme'),
      });
      if (this.stopGlobe && key === this.lastGlobeKey) return;
      this.lastGlobeKey = key;
      if (this.stopGlobe) {
        this.zone.runOutsideAngular(() => this.stopGlobe?.update(this.buildGlobeRegions()));
        return;
      }
      if (this.chartInstance) {
        try { this.chartInstance.destroy(); } catch { /* swallow */ }
        this.chartInstance = null;
      }
      const globeCanvas = this.globeCanvasRef?.nativeElement;
      if (globeCanvas) {
        this.stopGlobe = this.zone.runOutsideAngular(() =>
          this.globeService.setupGlobe(
            globeCanvas, this.buildGlobeRegions(),
            undefined,
            !this.prefersReducedMotion,
            { interactive: true, grip: this.globeGrip?.nativeElement, tooltip: this.globeTooltip?.nativeElement }
          )
        );
      }
      return;
    }

    // Any chart view: tear down a globe left over from the globe view.
    this.stopGlobe?.();
    this.stopGlobe = undefined;

    const canvasRef = this.chartCanvas;
    if (!canvasRef) return; // template not yet in `ready` branch.
    const canvas = canvasRef.nativeElement;
    if (!canvas) return;

    // Destroy prior chart before mounting the next one.
    if (this.chartInstance) {
      try {
        this.chartInstance.destroy();
      } catch {
        /* swallow */
      }
      this.chartInstance = null;
    }

    if (this.isMcpEmpty) {
      try { canvas.style.display = 'none'; } catch { /* swallow */ }
      return;
    }

    // Restore the canvas after leaving an empty MCP view.
    try { canvas.style.display = ''; } catch { /* swallow */ }

    try {
      if (!this.ChartCtor) return;
      const config = this.buildChartConfig();
      if (!config) return;
      this.chartInstance = new this.ChartCtor(canvas, config);
      this.explorer?.connect(this.chartInstance);
      this.clearChartRenderError(this.selectedView);
    } catch (err) {
      console.warn('[stats-page] chart render failed', err);
      this.zone.run(() => {
        this.chartRenderErrorView = this.selectedView;
        this.chartRenderErrorMessage = CHART_RENDER_ERROR;
        this.teardownVisualization();
      });
    }
  }

  private clearChartRenderError(view: AnyViewId): void {
    if (this.chartRenderErrorView !== view) return;
    this.chartRenderErrorView = null;
    this.chartRenderErrorMessage = '';
  }

  private teardownVisualization(): void {
    this.stopGlobe?.();
    this.stopGlobe = undefined;
    if (this.chartInstance) {
      try { this.chartInstance.destroy(); } catch { /* swallow */ }
      this.chartInstance = null;
    }
  }

  // Redesign -- maps the k>=5-anonymity-floored region breakdown (see
  // fsb-telemetry.types.ts) to globe node clusters. Labels that can't be
  // geolocated (unmapped, or the literal 'unknown'/'Other' k-floor buckets)
  // are skipped rather than guessed. `count` is a coarse, capped scale of
  // `uniq` (the k-floor already guarantees uniq >= 5 for any real entry) so
  // one dominant region can't visually swamp the globe; `spread` jitters nodes
  // around the single centroid we have per label -- tight for a city, wider
  // for a state or country.
  private buildGlobeRegions(): GlobeRegion[] {
    const list = this.globeRegionList;
    const countries = new Intl.DisplayNames(this.localeId, { type: 'region' });
    const regions: GlobeRegion[] = [];
    for (const region of list) {
      const position = regionPosition(region);
      if (!position) continue;
      regions.push({
        lon: position.lon,
        lat: position.lat,
        spread: regionSpread(region.label),
        tooltip: {
          place: regionPlaceName(region.label, countries),
          users: $localize`:@@stats.globe.approxUsers:Users (approx.): ${this.fmtNum(region.uniq)}:count:`,
        },
        count: Math.min(16, Math.max(2, Math.round(region.uniq / 5))),
      });
    }
    return regions;
  }

  private buildChartConfig(): unknown {
    const tokens = readChartTokens();
    const formatDate = (value: unknown): string => {
      const numeric = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(numeric)) return '';
      return new Intl.DateTimeFormat(this.localeId, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(numeric);
    };
    const animation = this.prefersReducedMotion ? false : { duration: 400 };
    const range = this.lineRange;
    const isTokens = this.selectedView === 'fsb-tokens';
    // Three digits, so that neighbouring values on a zoomed axis stay different.
    const shortTokens = new Intl.NumberFormat(this.localeId, { notation: 'compact', maximumFractionDigits: 3 });
    const lineOpts = {
      responsive: true,
      maintainAspectRatio: false,
      animation,
      parsing: false,
      // Reserve the controls from the first frame. Narrow cards show dates
      // above the timeline, so recompute the bottom inset on resize.
      layout: {
        padding: ({ chart }: ScriptableChartContext) =>
          range?.extent ? { top: 44, bottom: chart.width <= 740 ? 56 : 44 } : 0,
      },
      plugins: {
        legend: { display: !range?.extent, labels: { color: tokens.text } },
        tooltip: {
          enabled: true,
          callbacks: {
            title: (items: Array<{ parsed?: { x?: number } }>) =>
              formatDate(items[0]?.parsed?.x),
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          min: range?.extent ? range.start : undefined,
          max: range?.extent ? range.end : undefined,
          afterBuildTicks: range?.extent ? spreadDates(formatDate) : undefined,
          ticks: {
            color: tokens.muted,
            autoSkip: !range?.extent,
            maxTicksLimit: 8,
            maxRotation: 0,
            callback: (value: unknown) => formatDate(value),
          },
          grid: { color: tokens.border },
        },
        y: {
          ticks: {
            color: tokens.muted,
            ...(isTokens && { callback: (value: unknown) => shortTokens.format(Number(value)) }),
          },
          grid: { color: tokens.border },
          beginAtZero: true,
        },
      },
    };
    const doughnutOpts = {
      responsive: true,
      maintainAspectRatio: false,
      animation,
      plugins: {
        legend: { labels: { color: tokens.text } },
        tooltip: { enabled: true },
      },
    };
    if (range) {
      const label = this.selectedView === 'stars-cumulative'
        ? $localize`:@@stats.chart.cumulativeStars.legend:Cumulative stars`
        : this.selectedView === 'commits-cumulative'
          ? $localize`:@@stats.chart.cumulativeCommits.legend:Cumulative commits`
          : $localize`:@@SHOWCASE_STATS_FSB_CHART_TOKENS_LEGEND:Tokens (last 30 days)`;
      return {
        type: 'line',
        plugins: [...(isTokens ? [chartNotePlugin(range, tokens.primary)] : []), chartResizePlugin(() => this.explorer?.realign())],
        data: {
          datasets: [{
            label,
            data: range.drawn,
            spanGaps: isTokens ? DAY : false,
            borderColor: tokens.primary,
            backgroundColor: tokens.primarySoft,
            fill: true,
            tension: 0.2,
            pointRadius: range.drawn.length === 1 ? 3 : 0,
            pointHitRadius: 8,
          }],
        },
        options: lineOpts,
      };
    }
    switch (this.selectedView) {
      case 'fsb-popular-mcp': {
        const list = this.latestFsbHeadline?.popular_mcp_clients ?? [];
        if (list.length === 0) return null;
        return {
          type: 'doughnut',
          data: {
            labels: list.map((x) => this.displayLabel(x.label)),
            datasets: [
              {
                label: $localize`:@@SHOWCASE_STATS_FSB_CHART_POPULAR_MCP_LEGEND:Popular MCP clients`,
                data: list.map((x) => x.uniq),
                // Brand colours; black-and-white brands get theme greys (client-brand.ts).
                backgroundColor: popularClientColours(list.map((x) => x.label), tokens),
              },
            ],
          },
          // The legend is the logo chip row in the template, top clients only;
          // every slice still names itself in the tooltip.
          options: {
            ...doughnutOpts,
            plugins: { legend: { display: false }, tooltip: { enabled: true, displayColors: false } },
          },
        };
      }
      default:
        // fsb-active-now is rendered before this method is called.
        return null;
    }
  }

  // Declared at the end of the class: messages.xlf pins a line number for every
  // $localize call, and members added here move only the two at the file tail.
  private popularLegendCache: { list: unknown; theme: string | null; items: readonly PopularLegendItem[] } | null = null;

  /** The top clients named beside the doughnut; the rest appear only on hover. */
  get popularLegend(): readonly PopularLegendItem[] {
    const list = this.latestFsbHeadline?.popular_mcp_clients ?? [];
    const theme = typeof document === 'undefined'
      ? null
      : document.documentElement.getAttribute('data-theme');
    const cached = this.popularLegendCache;
    if (cached && cached.list === list && cached.theme === theme) return cached.items;
    const colours = popularClientColours(list.map((x) => x.label), readChartTokens());
    const items = list.slice(0, POPULAR_LEGEND_SIZE).map((item, index) => {
      const logo = CLIENT_BRANDS[item.label]?.logo ?? null;
      return {
        index,
        label: this.displayLabel(item.label),
        initial: this.displayLabel(item.label).charAt(0),
        value: this.fmtNum(item.uniq),
        color: colours[index],
        mask: logo ? logoMaskUrl(logo) : null,
      };
    });
    this.popularLegendCache = { list, theme, items };
    return items;
  }

  /** Light up one doughnut slice and its tooltip, or clear with null. */
  highlightSlice(index: number | null): void {
    const chart = this.chartInstance;
    if (!chart || this.selectedView !== 'fsb-popular-mcp') return;
    try {
      const active = index === null ? [] : [{ datasetIndex: 0, index }];
      chart.setActiveElements(active);
      chart.tooltip?.setActiveElements(active, { x: 0, y: 0 });
      chart.update();
    } catch { /* a chart torn down mid-hover has nothing to highlight */ }
  }

  /** A view by its place in the list. The site's assistant opens views by it (core/assistant/assistant-pointer.ts). */
  viewNumber(id: AnyViewId): number {
    return this.views.findIndex((view) => view.id === id);
  }

  /** The assistant switches views while the visitor is in its text box, and must not pull them out. */
  private focusIsElsewhere(): boolean {
    const focused = this.doc.activeElement;
    return focused !== null && focused !== this.doc.body && !this.viewPicker?.nativeElement.contains(focused);
  }
}

interface PopularLegendItem {
  readonly index: number;
  readonly label: string;
  readonly initial: string;
  readonly value: string;
  readonly color: string;
  readonly mask: string | null;
}

interface ChartTokens {
  primary: string;
  primarySoft: string;
  text: string;
  muted: string;
  border: string;
  surface: string;
}

function readChartTokens(): ChartTokens {
  // Pull the CSS-custom-property tokens from the computed style of <html>
  // so chart colors track the active theme automatically.
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') {
    return {
      primary: '#ff6b35',
      primarySoft: 'rgba(255, 107, 53, 0.12)',
      text: '#f1f5f9',
      muted: '#94a3b8',
      border: 'rgba(255, 255, 255, 0.08)',
      surface: '#0a0a0a',
    };
  }
  const style = getComputedStyle(document.documentElement);
  return {
    primary: (style.getPropertyValue('--primary') || '#ff6b35').trim(),
    primarySoft: (style.getPropertyValue('--fsb-primary-soft') || 'rgba(255, 107, 53, 0.12)').trim(),
    text: (style.getPropertyValue('--text-primary') || '#f1f5f9').trim(),
    muted: (style.getPropertyValue('--text-secondary') || '#94a3b8').trim(),
    border: (style.getPropertyValue('--border-color') || 'rgba(255,255,255,0.08)').trim(),
    surface: (style.getPropertyValue('--bg-card') || '#0a0a0a').trim(),
  };
}

/* Declared in the module tail because messages.xlf pins a linenumber for every
   $localize call above. These two are the only error strings the view layer hands
   down already localized -- errorMessage passes them through instead of collapsing
   them into the generic network fallback. Comparing against the same call keeps
   that correct in every locale: both sides resolve through one trans-unit. */
const CHART_LIBRARY_ERROR = $localize`:@@stats.error.chartLibrary:Could not load chart library.`;
const CHART_RENDER_ERROR = $localize`:@@stats.error.chartRender:Could not render the selected chart.`;
const PRELOCALIZED_ERRORS: ReadonlySet<string> = new Set([CHART_LIBRARY_ERROR, CHART_RENDER_ERROR]);
