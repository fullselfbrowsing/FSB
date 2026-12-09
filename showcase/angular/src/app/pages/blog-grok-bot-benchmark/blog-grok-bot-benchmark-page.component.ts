import { Component, LOCALE_ID, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ArticleNav } from '../../core/blog/article-nav';
import { ArticleCodeComponent } from '../../core/blog/article-code.component';
import { applyArticleHead } from '../../core/blog/article-seo';
import { buildLocaleUrl } from '../../core/seo/locale-seo';
import ONLINE_MIND2WEB from '../../core/seo/online-mind2web.json';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import { GROK_POST } from './blog-grok-bot-benchmark.post';
import BENCH from './grok-bot-benchmark-2026-11-24.json';

const ROUTE_PATH = '/blog/grok-bot-benchmark';
/** Section ids in reading order. The rail links to them and highlights the one in view. */
export const SECTION_IDS = [
  'bgb-short',
  'bgb-setup',
  'bgb-scoring',
  'bgb-outcomes',
  'bgb-time',
  'bgb-spread',
  'bgb-steps',
  'bgb-native',
  'bgb-caveats',
  'bgb-context',
  'bgb-try',
] as const;

export type SectionId = (typeof SECTION_IDS)[number];
export type Arm = 'fsb' | 'native';
export type Winner = Arm | 'tie';

export interface ScoreStat {
  readonly id: 'completed' | 'time' | 'actions';
  readonly fsbValue: string;
  readonly nativeValue: string;
  readonly fsbWidth: string;
  readonly nativeWidth: string;
  readonly delta: string;
}

export interface GapRow {
  readonly id: string;
  readonly label: string;
  readonly overall: boolean;
  readonly winner: Winner;
  readonly fsbAt: string;
  readonly nativeAt: string;
  readonly lo: string;
  readonly hi: string;
  readonly fsbFaster: boolean;
  readonly fsbValue: string;
  readonly nativeValue: string;
  readonly gapPct: string;
  readonly nativeMissed: number;
  readonly missedLabel: string;
}

export interface OutcomeGroup {
  readonly winner: Winner;
  readonly count: number;
  readonly countLabel: string;
  readonly cells: readonly number[];
}

export interface SpreadRow {
  readonly arm: Arm;
  readonly medianAt: string;
  readonly meanAt: string;
  readonly median: string;
  readonly mean: string;
  readonly gap: string;
}

export interface StepRow {
  readonly arm: Arm;
  readonly value: string;
  readonly dots: readonly string[];
}

export interface PassRow {
  readonly id: string;
  readonly label: string;
  readonly overall: boolean;
  readonly width: string;
  readonly pct: string;
  readonly ratio: string;
}

export interface AxisTick {
  readonly at: number;
  readonly label: string;
}

export interface BenchmarkView {
  readonly runsLabel: string;
  readonly tasksLabel: string;
  readonly trialsLabel: string;
  readonly categoryCountLabel: string;
  readonly perCategoryLabel: string;
  readonly publishedLabel: string;
  readonly benchmarkDateLabel: string;
  readonly readMinutes: string;
  readonly discussionNumber: string;
  readonly knownAnswerNumber: string;
  readonly score: readonly ScoreStat[];
  readonly fsbRuns: string;
  readonly nativeRuns: string;
  readonly extractionMissed: string;
  readonly dynamicMissed: string;
  readonly timeSaved: string;
  readonly fewerActions: string;
  readonly fsbMean: string;
  readonly nativeMean: string;
  readonly fsbMedian: string;
  readonly nativeMedian: string;
  readonly fsbSkew: string;
  readonly nativeSkew: string;
  readonly fsbActions: string;
  readonly nativeActions: string;
  readonly gapLabel: string;
  readonly fasterLabel: string;
  readonly outcomes: readonly OutcomeGroup[];
  readonly fsbWins: string;
  readonly tieWins: string;
  readonly nativeWins: string;
  readonly gaps: readonly GapRow[];
  readonly timeGrid: string;
  readonly timeTicks: readonly AxisTick[];
  readonly extractionFsbMean: string;
  readonly extractionNativeMean: string;
  readonly extractionTrials: string;
  readonly extractionZoom: string;
  readonly spread: readonly SpreadRow[];
  readonly spreadGrid: string;
  readonly spreadTicks: readonly AxisTick[];
  readonly steps: readonly StepRow[];
  readonly splitRuns: string;
  readonly modelShare: string;
  readonly toolsShare: string;
  readonly otherShare: string;
  readonly modelWidth: string;
  readonly toolsWidth: string;
  readonly otherWidth: string;
  readonly signedInFsbMean: string;
  readonly signedInNativeMean: string;
  readonly signedInSaved: string;
  readonly nativeWinFsbMean: string;
  readonly nativeWinNativeMean: string;
  readonly answerFiles: string;
  readonly t01Partial: string;
  readonly t13Pages: string;
  readonly t13Noted: string;
  readonly t13Partial: string;
  readonly failureTrials: string;
  readonly t18Actions: string;
  readonly t08Dollars: string;
  readonly t08Percent: string;
  readonly m2wTasks: string;
  readonly passes: readonly PassRow[];
  readonly passTicks: readonly AxisTick[];
}

@Component({
  selector: 'app-blog-grok-bot-benchmark-page',
  standalone: true,
  imports: [RouterLink, BrandMarkComponent, ArticleCodeComponent],
  templateUrl: './blog-grok-bot-benchmark-page.component.html',
  styleUrl: './blog-grok-bot-benchmark-page.component.scss',
})
export class BlogGrokBotBenchmarkPageComponent {
  private readonly localeId = inject(LOCALE_ID);
  readonly fsbName = 'FSB';
  readonly grokName = 'Grok Bot';
  readonly installCommand = BENCH.installCommand;
  readonly sourceUrl = BENCH.sourceUrl;
  readonly knownAnswerUrl = BENCH.knownAnswerUrl;
  readonly githubUrl = BENCH.githubUrl;
  readonly mind2webUrl = ONLINE_MIND2WEB.resultsUrl;
  readonly t01 = BENCH.t01.taskId;
  readonly t08 = BENCH.t08.taskId;
  readonly t13 = BENCH.t13.taskId;
  readonly t16 = BENCH.t16.taskId;
  readonly t18 = BENCH.t18.taskId;
  readonly t19 = BENCH.nativeWin.taskId;
  readonly view: BenchmarkView = buildBenchmarkView(this.localeId);

  readonly nav = new ArticleNav(SECTION_IDS, new URL(buildLocaleUrl(this.localeId, ROUTE_PATH)).pathname, {
    selector: '[data-bgb-chart]', pending: 'bgb-pending', threshold: 0.25,
  });

  constructor() {
    applyArticleHead({
      ...GROK_POST,
      headline: GROK_POST.title(),
      description: GROK_POST.dek(),
      category: GROK_POST.kicker(),
      primarySource: BENCH.sourceUrl,
      sections: SECTION_IDS.map(id => ({ id })),
    }, this.localeId);
  }
}

const CATEGORY_EXTRACTION = $localize`:@@blog.grok.category.extraction:Extraction`;
const CATEGORY_NAVIGATION = $localize`:@@blog.grok.category.navigation:Navigation`;
const CATEGORY_FORMS = $localize`:@@blog.grok.category.forms:Forms`;
const CATEGORY_DYNAMIC = $localize`:@@blog.grok.category.dynamic:Dynamic`;
const CATEGORY_SIGNED_IN = $localize`:@@blog.grok.category.signedIn:Signed-in`;
const CATEGORY_ALL = $localize`:@@blog.grok.category.all:All tasks`;
const DIFFICULTY_EASY = $localize`:@@blog.grok.difficulty.easy:Easy`;
const DIFFICULTY_MEDIUM = $localize`:@@blog.grok.difficulty.medium:Medium`;
const DIFFICULTY_HARD = $localize`:@@blog.grok.difficulty.hard:Hard`;

function categoryLabel(id: string): string {
  switch (id) {
    case 'extraction': return CATEGORY_EXTRACTION;
    case 'navigation': return CATEGORY_NAVIGATION;
    case 'forms': return CATEGORY_FORMS;
    case 'dynamic': return CATEGORY_DYNAMIC;
    case 'signed-in': return CATEGORY_SIGNED_IN;
    default: return id;
  }
}

function difficultyLabel(id: string): string {
  switch (id) {
    case 'easy': return DIFFICULTY_EASY;
    case 'medium': return DIFFICULTY_MEDIUM;
    case 'hard': return DIFFICULTY_HARD;
    default: return id;
  }
}

function asWinner(value: string): Winner {
  if (value === 'fsb' || value === 'tie' || value === 'native') return value;
  throw new Error(`Unknown benchmark winner: ${value}`);
}

function formatInt(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

function formatFixed(locale: string, value: number, digits: number, signed = false): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(value);
}

function formatPercent(locale: string, value: number, digits = 0): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatPartial(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value);
}

function formatUsd(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(locale: string, iso: string): string {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatSeconds(locale: string, value: number, signed = false): string {
  const amount = formatFixed(locale, value, 1, signed);
  return $localize`:@@blog.grok.unit.seconds:${amount}:amount: s`;
}

function formatActions(locale: string, value: number): string {
  const amount = formatFixed(locale, value, 1);
  return $localize`:@@blog.grok.unit.actions:${amount}:amount: actions`;
}

function formatRatio(locale: string, success: number, runs: number): string {
  const done = formatInt(locale, success);
  const total = formatInt(locale, runs);
  return $localize`:@@blog.grok.unit.ratio:${done}:success:/${total}:runs:`;
}

function lessTime(faster: number, slower: number): number {
  return 1 - faster / slower;
}

function widthOf(value: number, axis: number): string {
  const pct = Math.max(0, Math.min(100, (value / axis) * 100));
  return `${Number(pct.toFixed(3))}%`;
}

function ticks(axis: number, step: number, label: (value: number) => string): AxisTick[] {
  const out: AxisTick[] = [];
  for (let value = 0; value <= axis + 1e-9; value += step) {
    out.push({ at: Number(((value / axis) * 100).toFixed(3)), label: label(value) });
  }
  return out;
}

/** One entry per action: '1' for a whole action, a fraction for the remainder. */
function stepDots(value: number): string[] {
  const whole = Math.floor(value + 1e-9);
  const rest = Math.round((value - whole) * 10) / 10;
  const dots = Array.from({ length: whole }, () => '1');
  if (rest > 0) dots.push(String(rest));
  return dots;
}

function gapRow(locale: string, input: {
  id: string;
  label: string;
  overall: boolean;
  winner: string;
  fsbSeconds: number;
  nativeSeconds: number;
  nativeMissed: number;
  trials: number;
}, axis: number): GapRow {
  const fsbFaster = input.fsbSeconds <= input.nativeSeconds;
  const fsbAt = widthOf(input.fsbSeconds, axis);
  const nativeAt = widthOf(input.nativeSeconds, axis);
  const saved = fsbFaster
    ? lessTime(input.fsbSeconds, input.nativeSeconds)
    : lessTime(input.nativeSeconds, input.fsbSeconds);
  const missed = formatInt(locale, input.nativeMissed);
  const trials = formatInt(locale, input.trials);
  return {
    id: input.id,
    label: input.label,
    overall: input.overall,
    winner: asWinner(input.winner),
    fsbAt,
    nativeAt,
    lo: fsbFaster ? fsbAt : nativeAt,
    hi: fsbFaster ? nativeAt : fsbAt,
    fsbFaster,
    fsbValue: formatSeconds(locale, input.fsbSeconds),
    nativeValue: formatSeconds(locale, input.nativeSeconds),
    gapPct: formatPercent(locale, saved),
    nativeMissed: input.nativeMissed,
    missedLabel: $localize`:@@blog.grok.time.missed:Native missed ${missed}:missed: of ${trials}:trials:`,
  };
}

export function buildBenchmarkView(locale: string): BenchmarkView {
  const fsb = BENCH.arms.fsb;
  const native = BENCH.arms.native;
  const axis = BENCH.categoryAxisSeconds;
  const spreadAxis = BENCH.spreadAxisSeconds;
  const grid = BENCH.secondsGrid;
  const extraction = BENCH.categories.find((category) => category.id === 'extraction');
  const dynamic = BENCH.categories.find((category) => category.id === 'dynamic');
  const signedIn = BENCH.categories.find((category) => category.id === 'signed-in');
  if (!extraction || !dynamic || !signedIn) throw new Error('Benchmark categories are incomplete');

  const missedRuns = formatInt(locale, native.runs - native.success);
  const timeSaved = formatPercent(locale, lessTime(fsb.meanSeconds, native.meanSeconds));
  const fewerActions = formatPercent(locale, lessTime(fsb.meanActions, native.meanActions));
  const maxActions = Math.max(fsb.meanActions, native.meanActions);
  const maxSeconds = Math.max(fsb.meanSeconds, native.meanSeconds);

  const score: ScoreStat[] = [
    {
      id: 'completed',
      fsbValue: formatRatio(locale, fsb.success, fsb.runs),
      nativeValue: formatRatio(locale, native.success, native.runs),
      fsbWidth: widthOf(fsb.success, fsb.runs),
      nativeWidth: widthOf(native.success, native.runs),
      delta: $localize`:@@blog.grok.delta.missed:Native missed ${missedRuns}:missed:`,
    },
    {
      id: 'time',
      fsbValue: formatSeconds(locale, fsb.meanSeconds),
      nativeValue: formatSeconds(locale, native.meanSeconds),
      fsbWidth: widthOf(fsb.meanSeconds, maxSeconds),
      nativeWidth: widthOf(native.meanSeconds, maxSeconds),
      delta: $localize`:@@blog.grok.delta.time:${timeSaved}:pct: less time`,
    },
    {
      id: 'actions',
      fsbValue: formatFixed(locale, fsb.meanActions, 1),
      nativeValue: formatFixed(locale, native.meanActions, 1),
      fsbWidth: widthOf(fsb.meanActions, maxActions),
      nativeWidth: widthOf(native.meanActions, maxActions),
      delta: $localize`:@@blog.grok.delta.actions:${fewerActions}:pct: fewer actions`,
    },
  ];

  const gaps: GapRow[] = [
    gapRow(locale, {
      id: 'all',
      label: CATEGORY_ALL,
      overall: true,
      winner: BENCH.overallWinner,
      fsbSeconds: fsb.meanSeconds,
      nativeSeconds: native.meanSeconds,
      nativeMissed: native.runs - native.success,
      trials: native.runs,
    }, axis),
    ...BENCH.categories.map((category) => gapRow(locale, {
      id: category.id,
      label: categoryLabel(category.id),
      overall: false,
      winner: category.winner,
      fsbSeconds: category.fsbMeanSeconds,
      nativeSeconds: category.nativeMeanSeconds,
      nativeMissed: category.trials - category.nativeSuccess,
      trials: category.trials,
    }, axis)),
  ];

  const outcomes: OutcomeGroup[] = (['fsb', 'tie', 'native'] as const).map((winner) => ({
    winner,
    count: BENCH.wins[winner],
    countLabel: formatInt(locale, BENCH.wins[winner]),
    cells: Array.from({ length: BENCH.wins[winner] }, (_, index) => index),
  }));

  const m2wPassed = ONLINE_MIND2WEB.fsb.passed;
  const m2wTotal = ONLINE_MIND2WEB.fsb.total;
  const passes: PassRow[] = [
    {
      id: 'all',
      label: CATEGORY_ALL,
      overall: true,
      width: widthOf(m2wPassed, m2wTotal),
      pct: formatPercent(locale, m2wPassed / m2wTotal, 1),
      ratio: formatRatio(locale, m2wPassed, m2wTotal),
    },
    ...BENCH.mind2webByDifficulty.map((row) => ({
      id: row.id,
      label: difficultyLabel(row.id),
      overall: false,
      width: widthOf(row.passed, row.total),
      pct: formatPercent(locale, row.passed / row.total, 1),
      ratio: formatRatio(locale, row.passed, row.total),
    })),
  ];

  return {
    runsLabel: formatInt(locale, BENCH.runs),
    tasksLabel: formatInt(locale, BENCH.tasks),
    trialsLabel: formatInt(locale, BENCH.trialsPerTask),
    categoryCountLabel: formatInt(locale, BENCH.categoryCount),
    perCategoryLabel: formatInt(locale, BENCH.tasksPerCategory),
    publishedLabel: formatDate(locale, BENCH.published),
    benchmarkDateLabel: formatDate(locale, BENCH.benchmarkDate),
    readMinutes: formatInt(locale, BENCH.readingMinutes),
    discussionNumber: BENCH.discussionNumber,
    knownAnswerNumber: BENCH.knownAnswerNumber,
    score,
    fsbRuns: formatInt(locale, fsb.success),
    nativeRuns: formatInt(locale, native.success),
    extractionMissed: formatInt(locale, extraction.trials - extraction.nativeSuccess),
    dynamicMissed: formatInt(locale, dynamic.trials - dynamic.nativeSuccess),
    timeSaved,
    fewerActions,
    fsbMean: formatSeconds(locale, fsb.meanSeconds),
    nativeMean: formatSeconds(locale, native.meanSeconds),
    fsbMedian: formatSeconds(locale, fsb.medianSeconds),
    nativeMedian: formatSeconds(locale, native.medianSeconds),
    fsbSkew: formatSeconds(locale, fsb.meanSeconds - fsb.medianSeconds),
    nativeSkew: formatSeconds(locale, native.meanSeconds - native.medianSeconds),
    fsbActions: formatFixed(locale, fsb.meanActions, 1),
    nativeActions: formatFixed(locale, native.meanActions, 1),
    gapLabel: formatInt(locale, BENCH.winRule.successGapPoints),
    fasterLabel: formatPercent(locale, BENCH.winRule.fasterFraction),
    outcomes,
    fsbWins: formatInt(locale, BENCH.wins.fsb),
    tieWins: formatInt(locale, BENCH.wins.tie),
    nativeWins: formatInt(locale, BENCH.wins.native),
    gaps,
    timeGrid: widthOf(grid, axis),
    timeTicks: ticks(axis, grid, (value) => formatInt(locale, value)),
    extractionFsbMean: formatSeconds(locale, extraction.fsbMeanSeconds),
    extractionNativeMean: formatSeconds(locale, extraction.nativeMeanSeconds),
    extractionTrials: formatInt(locale, extraction.trials),
    extractionZoom: formatPercent(locale, BENCH.t01.zoom),
    spread: [
      {
        arm: 'fsb',
        medianAt: widthOf(fsb.medianSeconds, spreadAxis),
        meanAt: widthOf(fsb.meanSeconds, spreadAxis),
        median: formatSeconds(locale, fsb.medianSeconds),
        mean: formatSeconds(locale, fsb.meanSeconds),
        gap: formatSeconds(locale, fsb.meanSeconds - fsb.medianSeconds, true),
      },
      {
        arm: 'native',
        medianAt: widthOf(native.medianSeconds, spreadAxis),
        meanAt: widthOf(native.meanSeconds, spreadAxis),
        median: formatSeconds(locale, native.medianSeconds),
        mean: formatSeconds(locale, native.meanSeconds),
        gap: formatSeconds(locale, native.meanSeconds - native.medianSeconds, true),
      },
    ],
    spreadGrid: widthOf(grid, spreadAxis),
    spreadTicks: ticks(spreadAxis, grid, (value) => formatInt(locale, value)),
    steps: [
      { arm: 'fsb', value: formatActions(locale, fsb.meanActions), dots: stepDots(fsb.meanActions) },
      { arm: 'native', value: formatActions(locale, native.meanActions), dots: stepDots(native.meanActions) },
    ],
    splitRuns: formatInt(locale, BENCH.timeSplit.runs),
    modelShare: formatPercent(locale, BENCH.timeSplit.model),
    toolsShare: formatPercent(locale, BENCH.timeSplit.browserTools),
    otherShare: formatPercent(locale, BENCH.timeSplit.other),
    modelWidth: widthOf(BENCH.timeSplit.model, 1),
    toolsWidth: widthOf(BENCH.timeSplit.browserTools, 1),
    otherWidth: widthOf(BENCH.timeSplit.other, 1),
    signedInFsbMean: formatSeconds(locale, signedIn.fsbMeanSeconds),
    signedInNativeMean: formatSeconds(locale, signedIn.nativeMeanSeconds),
    signedInSaved: formatPercent(locale, lessTime(signedIn.nativeMeanSeconds, signedIn.fsbMeanSeconds)),
    nativeWinFsbMean: formatSeconds(locale, BENCH.nativeWin.fsbMeanSeconds),
    nativeWinNativeMean: formatSeconds(locale, BENCH.nativeWin.nativeMeanSeconds),
    answerFiles: formatInt(locale, BENCH.answerFilesPerTask),
    t01Partial: formatPartial(locale, BENCH.t01.partial),
    t13Pages: formatInt(locale, BENCH.t13.pagesReadClaim),
    t13Noted: formatInt(locale, BENCH.t13.noFailureTrials),
    t13Partial: formatPartial(locale, BENCH.t13.partial),
    failureTrials: formatInt(locale, BENCH.t01.trials),
    t18Actions: formatInt(locale, BENCH.t18.actionsPerTrial),
    t08Dollars: formatUsd(locale, BENCH.t08.dollars),
    t08Percent: formatPercent(locale, BENCH.t08.percent),
    m2wTasks: formatInt(locale, m2wTotal),
    passes,
    passTicks: ticks(1, 0.2, (value) => formatPercent(locale, value)),
  };
}
