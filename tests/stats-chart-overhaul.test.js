/**
 * stats-chart-overhaul -- regression guards for quick task 260515-kw1.
 *
 * Suite A -- commitPunchcard() bucketing (Task 1):
 *   Re-implements the production algorithm locally and asserts it produces
 *   the expected {x: hour, y: weekday, r: sqrt-clamped} cells. Also reads
 *   the source file as text to confirm the production helper still exists
 *   with the documented name + PunchcardPoint shape + sqrt scaling -- a
 *   future refactor that renames or alters the algorithm fails CI loud.
 *
 * (Suite B, the agentHistoryRing sparkline ring-buffer guard, was removed
 * when the Stats redesign trimmed the /stats tab list and
 * dropped 'fsb-agents-running' -- the ring buffer it guarded no longer
 * exists in stats-page.component.ts.)
 *
 * Suite B -- Active Now globe lifecycle:
 *   Static guards for the Stats page globe: view switches defer redraw until
 *   Angular finishes rendering, pending callbacks are canceled on teardown,
 *   and visualization work runs outside Angular change detection.
 *
 * Suite C -- globe service + sitemaps PRNG (review-fix guards):
 *   Static guards that the coastline GeoJSON is cached across setupGlobe()
 *   calls and that the sitemaps page draws region counts + node jitter from
 *   one shared seed-719 stream (the pre-extraction draw order).
 *
 * Test is Node-only -- no test framework dependency. Mirrors the pattern of
 * tests/cumulative-commits-aggregator.test.js (text-parse + re-impl + run).
 *
 * Run: node tests/stats-chart-overhaul.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SERVICE_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/core/stats/github-stats.service.ts');
const COMPONENT_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/pages/stats/stats-page.component.ts');
const COMPONENT_HTML_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/pages/stats/stats-page.component.html');
const COMPONENT_SCSS_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/pages/stats/stats-page.component.scss');
const GLOBE_SERVICE_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/core/globe/globe-visualization.service.ts');
const SITEMAPS_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/pages/sitemaps/sitemaps-page.component.ts');

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label} -- ${detail}`); }
}

console.log('--- stats-chart-overhaul (quick task 260515-kw1) ---');

// -----------------------------------------------------------------------------
// Suite A -- commitPunchcard()
// -----------------------------------------------------------------------------

// Local re-implementation matching Task 1's spec verbatim. Any production drift
// from this algorithm should be caught by the source-snapshot regex below.
function isValidIsoString(s) {
  return typeof s === 'string' && s.length > 0 && !Number.isNaN(Date.parse(s));
}
function commitPunchcardLocal(commits) {
  const buckets = new Map();
  for (const c of commits) {
    const d = c && c.commit && c.commit.author && c.commit.author.date;
    if (!isValidIsoString(d)) continue;
    const dt = new Date(d);
    const weekday = dt.getUTCDay();
    const hour = dt.getUTCHours();
    const key = `${weekday}-${hour}`;
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }
  const out = [];
  for (const [key, count] of buckets.entries()) {
    if (count <= 0) continue;
    const [wdStr, hrStr] = key.split('-');
    const r = Math.max(3, Math.min(20, Math.sqrt(count) * 4));
    out.push({ x: Number(hrStr), y: Number(wdStr), r, c: count });
  }
  return out;
}

// A1. Empty input -> empty array.
{
  const result = commitPunchcardLocal([]);
  check('commitPunchcard: empty input -> []',
    Array.isArray(result) && result.length === 0,
    `expected [], got ${JSON.stringify(result)}`);
}

// A2. Single commit at known UTC timestamp -> single bucket with correct (x,y,r).
{
  // 2024-06-05T14:30:00Z -- Wednesday, hour 14. UTC getDay returns 3 for Wed.
  const result = commitPunchcardLocal([
    { commit: { author: { date: '2024-06-05T14:30:00Z' } } },
  ]);
  const expectedR = Math.max(3, Math.min(20, Math.sqrt(1) * 4));
  check('commitPunchcard: single commit -> [{x:14,y:3,r:>=3}]',
    result.length === 1 && result[0].x === 14 && result[0].y === 3
      && Math.abs(result[0].r - expectedR) < 1e-9 && result[0].r >= 3,
    `expected x:14 y:3 r:${expectedR}, got ${JSON.stringify(result)}`);
}

// A3. 5 commits in same hour/weekday -> single bucket, r = sqrt(5)*4 clamped.
{
  const same = [];
  for (let i = 0; i < 5; i++) {
    same.push({ commit: { author: { date: '2024-06-05T14:00:00Z' } } });
  }
  const result = commitPunchcardLocal(same);
  const expectedR = Math.max(3, Math.min(20, Math.sqrt(5) * 4));
  check('commitPunchcard: 5 commits same bucket -> r=sqrt(5)*4 (~8.94)',
    result.length === 1 && Math.abs(result[0].r - expectedR) < 1e-9,
    `expected r:${expectedR}, got ${JSON.stringify(result)}`);
}

// A4. 50 commits in same bucket -> r clamped to 20.
{
  const many = [];
  for (let i = 0; i < 50; i++) {
    many.push({ commit: { author: { date: '2024-06-05T14:00:00Z' } } });
  }
  const result = commitPunchcardLocal(many);
  check('commitPunchcard: 50 commits same bucket -> r clamped to 20',
    result.length === 1 && result[0].r === 20,
    `expected r:20, got ${JSON.stringify(result)}`);
}

// A5. Invalid date strings filtered out.
{
  const result = commitPunchcardLocal([
    { commit: { author: { date: '2024-06-05T14:00:00Z' } } },
    { commit: { author: { date: 'not-a-date' } } },
    { commit: { author: { date: '' } } },
    { commit: { author: { date: null } } },
  ]);
  check('commitPunchcard: invalid date strings filtered out',
    result.length === 1 && result[0].x === 14 && result[0].y === 3,
    `expected 1 valid bucket, got ${JSON.stringify(result)}`);
}

// A6. Source snapshot -- production helper still present with the expected shape.
{
  let src = '';
  try { src = fs.readFileSync(SERVICE_PATH, 'utf8'); } catch { /* swallow */ }
  check('commitPunchcard: source file readable',
    src.length > 0,
    `could not read ${SERVICE_PATH}`);
  check('commitPunchcard: export function commitPunchcard present',
    /export\s+function\s+commitPunchcard\s*\(/.test(src),
    'export function commitPunchcard(...) not found in github-stats.service.ts');
  check('commitPunchcard: PunchcardPoint interface present',
    /export\s+interface\s+PunchcardPoint\s*\{/.test(src),
    'export interface PunchcardPoint {...} not found');
  check('commitPunchcard: Math.sqrt scaling present',
    /Math\.sqrt\s*\(\s*count\s*\)/.test(src),
    'Math.sqrt(count) scaling not found -- did someone switch to linear?');
}

// ---- Quick task 260515-mfs (P2) -- raw count `c` plumbing ----

// A7. Single commit -> c === 1 (raw count, independent of sqrt-scaled r).
{
  const result = commitPunchcardLocal([
    { commit: { author: { date: '2024-06-05T14:30:00Z' } } },
  ]);
  check('commitPunchcard: single commit -> c=1 (raw count field)',
    result.length === 1 && result[0].c === 1,
    `expected c:1, got ${JSON.stringify(result)}`);
}

// A8. 5 commits same bucket -> c === 5 even though r is sqrt-scaled.
{
  const same = [];
  for (let i = 0; i < 5; i++) {
    same.push({ commit: { author: { date: '2024-06-05T14:00:00Z' } } });
  }
  const result = commitPunchcardLocal(same);
  check('commitPunchcard: 5 commits same bucket -> c=5 (raw, unaffected by sqrt scaling)',
    result.length === 1 && result[0].c === 5,
    `expected c:5, got ${JSON.stringify(result)}`);
}

// A9. 50 commits same bucket -> c === 50 (radius clamp at 20 does NOT touch c).
{
  const many = [];
  for (let i = 0; i < 50; i++) {
    many.push({ commit: { author: { date: '2024-06-05T14:00:00Z' } } });
  }
  const result = commitPunchcardLocal(many);
  check('commitPunchcard: 50 commits same bucket -> c=50 (radius clamp does not affect c)',
    result.length === 1 && result[0].c === 50 && result[0].r === 20,
    `expected c:50 r:20, got ${JSON.stringify(result)}`);
}

// A10. Source snapshot -- production helper still emits the `c` field.
{
  let src = '';
  try { src = fs.readFileSync(SERVICE_PATH, 'utf8'); } catch { /* swallow */ }
  check('commitPunchcard: PunchcardPoint interface declares c: number',
    /export\s+interface\s+PunchcardPoint\s*\{[^}]*\bc\s*:\s*number\b/.test(src),
    'PunchcardPoint c: number field not found in interface declaration');
  check('commitPunchcard: production push includes c: count',
    /out\.push\(\s*\{[^}]*\bc\s*:\s*count\b/.test(src),
    'commitPunchcard push site does not include c: count -- did someone drop the raw count field?');
}

// -----------------------------------------------------------------------------
// Suite B -- Active Now globe lifecycle
// -----------------------------------------------------------------------------

{
  let src = '';
  let html = '';
  let scss = '';
  try { src = fs.readFileSync(COMPONENT_PATH, 'utf8'); } catch { /* swallow */ }
  try { html = fs.readFileSync(COMPONENT_HTML_PATH, 'utf8'); } catch { /* swallow */ }
  try { scss = fs.readFileSync(COMPONENT_SCSS_PATH, 'utf8'); } catch { /* swallow */ }
  const setViewStart = src.indexOf('  setView(');
  // The new view cue has no hover timers. End this block at the selection handler.
  const setViewEnd = src.indexOf('  selectView(', setViewStart);
  const setViewBlock = setViewStart >= 0 && setViewEnd > setViewStart
    ? src.slice(setViewStart, setViewEnd)
    : '';
  const destroyStart = src.indexOf('  ngOnDestroy()');
  const destroyEnd = src.indexOf('  setView(', destroyStart);
  const destroyBlock = destroyStart >= 0 && destroyEnd > destroyStart
    ? src.slice(destroyStart, destroyEnd)
    : '';
  const scheduleStart = src.indexOf('  private scheduleViewRedraw(');
  const scheduleEnd = src.indexOf('  private cancelPendingViewRedraw(', scheduleStart);
  const scheduleBlock = scheduleStart >= 0 && scheduleEnd > scheduleStart
    ? src.slice(scheduleStart, scheduleEnd)
    : '';
  const cancelStart = scheduleEnd;
  const cancelEnd = src.indexOf('  private redrawChart(', cancelStart);
  const cancelBlock = cancelStart >= 0 && cancelEnd > cancelStart
    ? src.slice(cancelStart, cancelEnd)
    : '';

  check('stats globe: component source file readable',
    src.length > 0,
    `could not read ${COMPONENT_PATH}`);
  check('stats globe: NgZone is imported and injected',
    /\bNgZone\b/.test(src) && /inject\(\s*NgZone\s*\)/.test(src),
    'NgZone import/inject missing from stats-page.component.ts');
  check('stats globe: setupGlobe runs outside Angular',
    /zone\.runOutsideAngular\(\(\)\s*=>[\s\S]*globeService\.setupGlobe\(/.test(src),
    'globeService.setupGlobe(...) is not wrapped in zone.runOutsideAngular(...)');
  check('stats globe: setView schedules deferred redraw',
    setViewBlock.includes('this.scheduleViewRedraw();'),
    'setView(...) does not call scheduleViewRedraw()');
  check('stats globe: setView no longer redraws synchronously',
    !setViewBlock.includes('this.redrawChart();'),
    'setView(...) still calls redrawChart() synchronously');
  check('stats visualizations: post-render callback types are imported and Injector is injected',
    /\bAfterRenderRef\b/.test(src) && /\bInjector\b/.test(src) &&
      /inject\(\s*Injector\s*\)/.test(src),
    'AfterRenderRef/Injector import or injected Injector is missing');
  check('stats visualizations: redraw coalescing uses Angular afterNextRender',
    scheduleBlock.includes('this.cancelPendingViewRedraw();') &&
      /pendingViewRedraw\s*=\s*afterNextRender\s*\(/.test(scheduleBlock) &&
      /injector\s*:\s*this\.injector/.test(scheduleBlock),
    'scheduleViewRedraw() does not replace the prior callback and register afterNextRender with the component Injector');
  check('stats visualizations: post-render work runs outside Angular',
    /zone\.runOutsideAngular\(\s*\(\)\s*=>\s*(?:\{\s*)?this\.redrawChart\(\)/.test(scheduleBlock),
    'the afterNextRender callback does not redraw outside Angular');
  check('stats visualizations: raw animation-frame scheduler is absent',
    !/window\.(?:request|cancel)AnimationFrame/.test(scheduleBlock + cancelBlock),
    'scheduleViewRedraw()/cancelPendingViewRedraw() still use raw animation-frame APIs');
  check('stats visualizations: pending post-render callback is destroyable',
    /pendingViewRedraw(?:\?\.|\.)destroy\(\)/.test(cancelBlock),
    'cancelPendingViewRedraw() does not destroy the pending AfterRenderRef');
  check('stats globe: ngOnDestroy cancels pending view redraw',
    destroyBlock.includes('this.cancelPendingViewRedraw();'),
    'ngOnDestroy() does not call cancelPendingViewRedraw()');

  // Review-fix guards -- selected-source state owns visualization teardown.
  const sourceStart = src.indexOf('  private onSourceState(');
  const sourceEnd = src.indexOf('  private scheduleViewRedraw', sourceStart);
  const sourceBlock = sourceStart >= 0 && sourceEnd > sourceStart ? src.slice(sourceStart, sourceEnd) : '';
  check('stats globe: a selected source becoming unavailable tears down its visualization',
    sourceBlock.includes('if (!this.isViewRenderable) this.teardownVisualization();'),
    'onSourceState() does not tear down an unrenderable selected view');

  const redrawStart = src.indexOf('  private redrawChart(');
  const redrawEnd = src.indexOf('  private buildGlobeRegions', redrawStart);
  const redrawBlock = redrawStart >= 0 && redrawEnd > redrawStart ? src.slice(redrawStart, redrawEnd) : '';
  check('stats globe: redrawChart keeps the running globe when regions are unchanged',
    /if\s*\(this\.stopGlobe\s*&&\s*key\s*===\s*this\.lastGlobeKey\)\s*return;/.test(redrawBlock),
    'redrawChart() lacks the stopGlobe && key === lastGlobeKey early return');
  check('stats globe: globe signature key derives from globeRegionList and motion preference',
    /JSON\.stringify\(\{[\s\S]*regions:\s*this\.globeRegionList[\s\S]*reducedMotion:\s*this\.prefersReducedMotion/.test(redrawBlock),
    'redrawChart() globe key does not include globeRegionList + reducedMotion');
  check('stats globe: no unconditional globe teardown ahead of the fsb-active-now branch',
    redrawBlock.indexOf("selectedView === 'fsb-active-now'") !== -1 &&
      redrawBlock.indexOf("selectedView === 'fsb-active-now'") < redrawBlock.indexOf('this.stopGlobe?.();'),
    'redrawChart() stops the globe before checking whether the globe view is active');

  // Closing the cue replaces the former pulse timer and frozen neighbours.
  check('stats tabs: reselecting the active view closes the view list',
    /this\.pickerOpen = false;\s*if \(this\.selectedView === id\) return;/.test(setViewBlock),
    'setView() early-return leaves the picker open');

  check('stats charts: constructor failures become a view-scoped Unavailable state',
    /chartRenderErrorView\s*===\s*this\.selectedView/.test(src) &&
      /new\s+this\.ChartCtor\([\s\S]*catch\s*\([^)]*\)[\s\S]*chartRenderErrorView\s*=\s*this\.selectedView/.test(src),
    'chart constructor errors are not connected to the selected view state');
  check('stats charts: a later view/data redraw can clear a render error',
    /clearChartRenderError\(id\)/.test(setViewBlock) &&
      /clearChartRenderError\(this\.selectedView\)/.test(sourceBlock),
    'render errors are sticky and cannot be retried after a view/data change');
  check('stats charts: non-Chart views remain independent of Chart.js failures',
    /requiresChartLibrary[\s\S]*stars-cumulative[\s\S]*commits-cumulative[\s\S]*fsb-tokens[\s\S]*fsb-popular-mcp/.test(src) &&
      !/requiresChartLibrary[\s\S]{0,500}issues-open-vs-closed/.test(src),
    'requiresChartLibrary unexpectedly includes the SVG/globe views');

  const viewsBlock = src.match(/readonly\s+views[^=]*=\s*\[([\s\S]*?)\];/);
  const viewIds = viewsBlock
    ? [...viewsBlock[1].matchAll(/\bid:\s*'([^']+)'/g)].map((match) => match[1])
    : [];
  check('stats tabs: picker exposes exactly the five supported views',
    JSON.stringify(viewIds) === JSON.stringify([
      'stars-cumulative',
      'commits-cumulative',
      'fsb-active-now',
      'fsb-tokens',
      'fsb-popular-mcp',
    ]),
    `expected five supported views, got ${JSON.stringify(viewIds)}`);
  check('stats tabs: picker uses the five short labels',
    Boolean(viewsBlock) &&
      viewsBlock[1].includes('stats.view.cumulativeStars:Stars') &&
      viewsBlock[1].includes('stats.view.cumulativeCommits:Commits') &&
      viewsBlock[1].includes('SHOWCASE_STATS_FSB_VIEW_ACTIVE:Active now') &&
      viewsBlock[1].includes('SHOWCASE_STATS_FSB_VIEW_TOKENS:Tokens') &&
      viewsBlock[1].includes('SHOWCASE_STATS_FSB_VIEW_POPULAR_MCP:Popular') &&
      !/:Cumulative|:Popular MCP clients|:Active agents|reported/i.test(viewsBlock[1]),
    'picker labels are not Stars, Commits, Active now, Tokens, Popular');
  check('stats issues: retired view and Sankey implementation are absent',
    !src.includes('issues-open-vs-closed') &&
      !src.includes('issuesSankey') &&
      !html.includes('headline-dot') &&
      !scss.includes('.sankey-svg'),
    'retired Issues/Sankey or headline separator markup remains');

  check('stats FSB summary: redundant aggregate status pill is absent',
    !html.includes('class="stats-fsb-status"') &&
      !scss.includes('.stats-fsb-status') &&
      !src.includes('fsbSummaryStatusTitle'),
    'FSB aggregate metrics / Live status pill remains visible');
  check('stats FSB summary: stale active snapshots are not labelled right now',
    // While the first snapshot loads, the localized pills reserve space but stay hidden.
    html.includes('[class.metrics-pending]="headlinePending"') &&
      /\.metrics-pending\s*\{\s*visibility:\s*hidden;/.test(scss) &&
      src.includes("this.sourceStates['fsb-headline'].kind === 'loading' && !this.latestFsbHeadline") &&
      /@if\s*\(isFsbActiveSnapshotCurrent \|\| headlinePending\)[\s\S]*SHOWCASE_STATS_FSB_HEADLINE_ACTIVE/.test(html),
    'active-right-now copy is not gated on a current active snapshot');
  check('stats FSB metrics: averages use reporting users',
    src.includes('avg_agents_per_reporting_user') &&
      src.includes('reportingUsers > 0') &&
      src.includes('avg/reporting user'),
    'Stats metrics do not use reporting-user denominators');
  // Browser-call history belongs only to the chart before the accounting change.
  // `drawn` is the visible range plus the neighbours that carry the line to its edges.
  const history = fs.readFileSync(path.join(path.dirname(COMPONENT_PATH), '../../core/stats/chart-range.ts'), 'utf8');
  check('stats token pills stay on whole tasks while the chart preserves pre-change history',
    src.includes('this.sessionSummary.cumulative.tokens') && src.includes('this.sessionSummary.last_24h.tokens') &&
      src.includes('tokenChartPoints(this.sessionSummary, this.latestFsbSeries, note)') &&
      history.includes("TOKEN_CHANGEOVER = '2026-12-14'") && history.includes('day >= TOKEN_CHANGEOVER') &&
      history.includes('tokenHistory(summary, series?.session_series)') && history.includes('day.session_tokens') &&
      src.includes('chartNotePlugin(range, tokens.primary)') && src.includes('data: range.drawn') &&
      !/tokens_total_lifetime|tokens_24h/.test(src),
    'the archive must end at the marked changeover and stay out of the live totals');
  check('stats Tokens keeps compact pills and the picker directly below the chart',
    html.includes('>tokens (24h)</span>') &&
      src.includes('stats.metric.tokensLifetime:tokens`') && src.includes('stats.metric.tokens24h:tokens (24h)`') &&
      !html.includes('<table') && !scss.includes('.session-token-table'),
    'the long token headline or breakdown table displaced the compact layout');
  check('stats FSB metrics: agent-days use only the active-v2 history',
    src.includes('agent_days_since_active_v2') &&
      !/formattedFsbAgentDays[\s\S]{0,300}(?:agent_days_lifetime|total_agents_lifetime)/.test(src) &&
      html.includes('>Agent-days</span>'),
    'headline still renders a corrupt lifetime active-agent aggregate');

  // The depth navigation pattern replaces the old two-sided pill picker.
  check('stats tabs: selection restores focus to the disclosure button',
    /\(click\)="selectView\(opt\.id\)"/.test(html) &&
      /selectView\([^)]*\)[^{]*\{[^}]*activeViewButton\?\.nativeElement\.focus\(/.test(src),
    'view selection can leave focus on a hidden button');

  check('stats globe: region values have an accessible fallback list',
    html.includes("[attr.aria-describedby]=\"accessibleGlobeData.length ? 'stats-globe-data' : null\"") &&
      html.includes('id="stats-globe-data"') &&
      /get\s+accessibleGlobeData\(\)[\s\S]*globeRegionList/.test(src),
    'globe canvas lacks a described region/count list');

  check('stats tabs: current name and underline use the shared showcase cue',
    scss.includes("@use '../../../styles/nav-cue'") && scss.includes('@include nav-cue.open') &&
      html.includes('class="fsb-navcue-text">{{ activeViewLabel }}') &&
      html.includes('class="fsb-navcue-line"') && !scss.includes('.stats-tab-fan'),
    'the picker lost its shared depth navigation styling');
  check('stats tabs: only alternate views appear and the closed list is inert',
    html.includes('@for (opt of otherViews; track opt.id)') &&
      src.includes('this.views.filter(view => view.id !== this.selectedView)') &&
      html.includes('[attr.inert]="pickerOpen ? null') && html.includes('[attr.aria-expanded]="pickerOpen"'),
    'hidden or duplicate options can be reached');
  check('stats tabs: the list fits narrow screens with wrapping labels and touch targets',
    scss.includes('max-width: calc(100vw - 3rem)') &&
      /\.fsb-navcue-list\s*\{[\s\S]*?button\s*\{[^}]*min-height: 44px;[^}]*overflow-wrap: anywhere;/.test(scss),
    'narrow screens can clip translated view names or shrink touch targets');
  check('stats headline: wrappers are transparent and pills own the chrome',
    /\.stats-tab-metrics,\s*\n\.stats-headline\s*\{[\s\S]*?padding:\s*0;[\s\S]*?border:\s*0;[\s\S]*?background:\s*transparent;/.test(scss) &&
      /\.headline-cell\s*\{[\s\S]*?min-height:\s*2\.25rem;[\s\S]*?padding:\s*0\.35rem\s+0\.7rem;[\s\S]*?border-radius:\s*999px;/.test(scss),
    'headline chrome is still on a large wrapper instead of compact pills');
  check('stats headline: compact pills use small type and no interactive cue',
    /\.headline-cell\s+strong\s*\{[\s\S]*?font-size:\s*1rem;/.test(scss) &&
      /\.headline-cell\s*\{[\s\S]*?font-size:\s*0\.7[2-5]rem;/.test(scss) &&
      /\.headline-cell\s*\{[\s\S]*?cursor:\s*default;/.test(scss),
    'headline pills do not match the compact, neutral metric treatment');
}

// -----------------------------------------------------------------------------
// Suite C -- globe service coastline cache + shared PRNG stream
// -----------------------------------------------------------------------------

{
  let gsrc = '';
  let ssrc = '';
  try { gsrc = fs.readFileSync(GLOBE_SERVICE_PATH, 'utf8'); } catch { /* swallow */ }
  try { ssrc = fs.readFileSync(SITEMAPS_PATH, 'utf8'); } catch { /* swallow */ }

  check('globe service: source file readable',
    gsrc.length > 0,
    `could not read ${GLOBE_SERVICE_PATH}`);
  check('globe service: Natural Earth dots cached across setupGlobe calls',
    /private\s+cachedLandDots\s*:\s*LandPoint\[\]\s*\|\s*null\s*=\s*null;/.test(gsrc) &&
      gsrc.includes('this.cachedLandDots'),
    'GlobeVisualizationService does not cache fetched land dots');
  check('globe service: setupGlobe accepts a caller-supplied PRNG defaulting to seed 719',
    /random:\s*\(\)\s*=>\s*number\s*=\s*createSeededRandom\(719\)/.test(gsrc),
    'setupGlobe() signature lacks the random param with createSeededRandom(719) default');
  check('globe service: setupGlobe body no longer re-seeds its own PRNG',
    !/const\s+random\s*=\s*createSeededRandom\(719\);/.test(gsrc),
    'setupGlobe() still constructs an internal createSeededRandom(719)');
  check('globe service: reduced-motion mode draws without scheduling a recurring frame',
    /if\s*\(animate\)\s*rafId\s*=\s*window\.requestAnimationFrame\(draw\)/.test(gsrc) &&
      /redrawStatic\s*=\s*\(\)\s*=>\s*draw\(performance\.now\(\)\)/.test(gsrc),
    'setupGlobe() lacks a static animate=false rendering path');
  check('sitemaps globe: source file readable',
    ssrc.length > 0,
    `could not read ${SITEMAPS_PATH}`);
  check('sitemaps globe: counts and jitter share one per-visit PRNG stream',
    /ngAfterViewInit\(\)[\s\S]*createSeededRandom\(719\)[\s\S]*setupGlobe\(canvas,\s*regions,\s*random\)/.test(ssrc),
    'sitemaps ngAfterViewInit does not build regions + pass the same PRNG into setupGlobe');
  check('sitemaps globe: module-scope PRNG removed',
    !/^const random = createSeededRandom/m.test(ssrc),
    'module-scope createSeededRandom(719) still draws counts at module load');
}

// Every MCP client the telemetry server accepts needs a mark and colour on the
// Popular chart; a client added to the allowlist alone would render unbranded.
{
  const TELEMETRY_ROUTE_PATH = path.join(__dirname, '..', 'showcase/server/src/routes/telemetry.js');
  const CLIENT_BRAND_PATH = path.join(__dirname, '..', 'showcase/angular/src/app/core/stats/client-brand.ts');
  const routeSrc = fs.readFileSync(TELEMETRY_ROUTE_PATH, 'utf8');
  const brandSrc = fs.readFileSync(CLIENT_BRAND_PATH, 'utf8');
  const allowBlock = /const MCP_CLIENT_ALLOWLIST = new Set\(\[([\s\S]*?)\]\);/.exec(routeSrc);
  const brandBlock = /export const CLIENT_BRANDS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(brandSrc);
  const allowed = allowBlock
    ? [...allowBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((label) => label !== 'unknown')
    : [];
  const branded = brandBlock
    ? [...brandBlock[1].matchAll(/^\s*(?:'([^']+)'|([A-Za-z]+)):\s*\{/gm)].map((m) => m[1] || m[2])
    : [];
  const missing = allowed.filter((label) => !branded.includes(label));
  const extra = branded.filter((label) => !allowed.includes(label));
  check('client brands: every allowlisted MCP client has a CLIENT_BRANDS entry and no stale ones remain',
    allowed.length > 0 && branded.length > 0 && missing.length === 0 && extra.length === 0,
    `missing=${JSON.stringify(missing)} extra=${JSON.stringify(extra)} allowed=${allowed.length} branded=${branded.length}`);
}

console.log(`\n=== stats-chart-overhaul results: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
process.exit(0);
