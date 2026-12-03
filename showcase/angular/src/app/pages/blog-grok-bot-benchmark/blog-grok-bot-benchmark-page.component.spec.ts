import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Event as RouterEvent, NavigationEnd, Router, Scroll, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { articleSearchMetadata } from '../../core/blog/article-search-metadata';
import { GROK_POST } from './blog-grok-bot-benchmark.post';
import ONLINE_MIND2WEB from '../../core/seo/online-mind2web.json';
import { BlogGrokBotBenchmarkPageComponent, SECTION_IDS } from './blog-grok-bot-benchmark-page.component';
import BENCH from './grok-bot-benchmark-2026-11-24.json';

type Winner = 'fsb' | 'tie' | 'native';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** The discussion's rule: a 10-point success gap wins; at equal success, 30% less time wins. */
function winnerByRule(fsbRate: number, nativeRate: number, fsbSeconds: number, nativeSeconds: number): Winner {
  const gap = BENCH.winRule.successGapPoints / 100;
  if (fsbRate - nativeRate >= gap - 1e-9) return 'fsb';
  if (nativeRate - fsbRate >= gap - 1e-9) return 'native';
  const margin = 1 - BENCH.winRule.fasterFraction;
  if (fsbRate === nativeRate && fsbSeconds <= nativeSeconds * margin + 1e-9) return 'fsb';
  if (fsbRate === nativeRate && nativeSeconds <= fsbSeconds * margin + 1e-9) return 'native';
  return 'tie';
}

describe('grok bot benchmark JSON', () => {
  it('reproduces the headline totals, means, and task wins', () => {
    expect(BENCH.categories.length).toBe(BENCH.categoryCount);
    expect(BENCH.tasks).toBe(BENCH.wins.fsb + BENCH.wins.tie + BENCH.wins.native);
    expect(BENCH.runs).toBe(BENCH.tasks * BENCH.trialsPerTask * 2);

    const fsbSuccess = BENCH.categories.reduce((sum, category) => sum + category.fsbSuccess, 0);
    const nativeSuccess = BENCH.categories.reduce((sum, category) => sum + category.nativeSuccess, 0);
    expect(fsbSuccess).toBe(BENCH.arms.fsb.success);
    expect(nativeSuccess).toBe(BENCH.arms.native.success);
    expect(BENCH.categories.every((category) => category.trials === BENCH.tasksPerCategory * BENCH.trialsPerTask)).toBeTrue();

    const fsbMean = BENCH.categories.reduce((sum, category) => sum + category.fsbMeanSeconds, 0) / BENCH.categories.length;
    const nativeMean = BENCH.categories.reduce((sum, category) => sum + category.nativeMeanSeconds, 0) / BENCH.categories.length;
    expect(round1(fsbMean)).toBe(BENCH.arms.fsb.meanSeconds);
    expect(round1(nativeMean)).toBe(BENCH.arms.native.meanSeconds);

    for (const category of BENCH.categories) {
      const winner = winnerByRule(
        category.fsbSuccess / category.trials,
        category.nativeSuccess / category.trials,
        category.fsbMeanSeconds,
        category.nativeMeanSeconds,
      );
      expect(winner).withContext(category.id).toBe(category.winner as Winner);
    }
    const fsb = BENCH.arms.fsb;
    const native = BENCH.arms.native;
    expect(winnerByRule(fsb.success / fsb.runs, native.success / native.runs, fsb.meanSeconds, native.meanSeconds))
      .toBe(BENCH.overallWinner as Winner);

    expect(BENCH.timeSplit.model + BENCH.timeSplit.browserTools + BENCH.timeSplit.other).toBeCloseTo(1, 5);
  });

  it('keeps the chart axes wide enough for every value', () => {
    const slowest = Math.max(...BENCH.categories.map((category) => Math.max(category.fsbMeanSeconds, category.nativeMeanSeconds)));
    expect(slowest).toBeLessThan(BENCH.categoryAxisSeconds);
    expect(BENCH.arms.native.meanSeconds).toBeLessThan(BENCH.spreadAxisSeconds);
    expect(BENCH.categoryAxisSeconds % BENCH.secondsGrid).toBe(0);
    expect(BENCH.spreadAxisSeconds % BENCH.secondsGrid).toBe(0);
  });

  it('splits Online-Mind2Web by difficulty without drifting from the site total', () => {
    const passed = BENCH.mind2webByDifficulty.reduce((sum, row) => sum + row.passed, 0);
    const total = BENCH.mind2webByDifficulty.reduce((sum, row) => sum + row.total, 0);
    expect(passed).toBe(ONLINE_MIND2WEB.fsb.passed);
    expect(total).toBe(ONLINE_MIND2WEB.fsb.total);
  });
});

describe('BlogGrokBotBenchmarkPageComponent', () => {
  let fixture: ComponentFixture<BlogGrokBotBenchmarkPageComponent>;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BlogGrokBotBenchmarkPageComponent],
      providers: [provideRouter([]), { provide: LOCALE_ID, useValue: 'en' }],
    }).compileComponents();
    fixture = TestBed.createComponent(BlogGrokBotBenchmarkPageComponent);
    fixture.detectChanges();
    root = fixture.nativeElement;
  });

  it('draws one time row per category plus the overall row, and marks the native misses', () => {
    expect(root.querySelectorAll('.bgb-gap').length).toBe(BENCH.categories.length + 1);
    expect(root.querySelector('.bgb-gap.is-overall')?.getAttribute('data-category')).toBe('all');

    for (const category of BENCH.categories) {
      const row = root.querySelector(`.bgb-gap[data-category="${category.id}"]`);
      const missed = category.trials - category.nativeSuccess;
      expect(row?.querySelector('.bgb-gap-missed') !== null).withContext(category.id).toBe(missed > 0);
      expect(row?.querySelector('.is-native-faster') !== null)
        .withContext(category.id)
        .toBe(category.nativeMeanSeconds < category.fsbMeanSeconds);
    }
  });

  it('draws the task strip, step marks, and difficulty rows from the data', () => {
    expect(root.querySelectorAll('.bgb-strip-cell').length).toBe(BENCH.tasks);
    expect(root.querySelectorAll('.bgb-strip-native .bgb-strip-cell').length).toBe(BENCH.wins.native);
    expect(root.querySelectorAll('.bgb-steps-fsb .bgb-step').length).toBe(Math.ceil(BENCH.arms.fsb.meanActions));
    expect(root.querySelectorAll('.bgb-steps-native .bgb-step').length).toBe(Math.ceil(BENCH.arms.native.meanActions));
    expect(root.querySelectorAll('.bgb-pass').length).toBe(BENCH.mind2webByDifficulty.length + 1);
    expect(root.querySelectorAll('.bgb-caveats li').length).toBe(8);
  });

  it('links every rail entry to a section on the page', () => {
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('.bgb-toc a'));
    expect(links.length).toBe(SECTION_IDS.length);
    for (const id of SECTION_IDS) {
      expect(root.querySelector(`#${id}`)).withContext(id).not.toBeNull();
      expect(links.some((link) => link.getAttribute('href')?.endsWith(`/blog/grok-bot-benchmark#${id}`))).withContext(id).toBeTrue();
    }
  });

  it('names both arms by their logos and keeps a text name for screen readers', () => {
    const arms = Array.from(root.querySelectorAll<HTMLElement>('.bgb-arm-name'));
    for (const arm of arms) {
      const mark = arm.querySelector('app-brand-mark');
      expect(mark?.getAttribute('aria-hidden')).withContext(arm.outerHTML).toBe('true');
      expect((arm.textContent || '').trim()).withContext(arm.outerHTML).toMatch(/^(FSB|Native)$/);
    }
    // Arm key, loop head, time key, spread row, step row; the native arm also labels each score cell.
    expect(root.querySelectorAll('.bgb-arm-name app-brand-mark.is-fsb').length).toBe(5);
    expect(root.querySelectorAll('.bgb-arm-name app-brand-mark.is-grok-bot').length).toBe(5 + root.querySelectorAll('.bgb-score-cell').length);

    const grokMark = root.querySelector<HTMLElement>('app-brand-mark.is-grok-bot');
    expect(grokMark?.style.getPropertyValue('--brand-mark-mask')).toContain('/assets/providers/grok-bot.png');
    expect(root.querySelector('.bgb-cover')?.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelectorAll('.bgb-cover app-brand-mark').length).toBe(2);
  });

  it('uses the visible title as the BlogPosting headline', () => {
    const script = document.head.querySelector(`script[data-ld="${GROK_POST.path}"]`);
    const [webPage, post] = JSON.parse(script!.textContent!)['@graph'];
    expect(post.headline).toBe(root.querySelector('h1')?.textContent?.trim());
    expect(post.isBasedOn).toBe(BENCH.sourceUrl);
    expect(post.hasPart.map((section: { url: string }) => new URL(section.url).hash.slice(1))).toEqual([...SECTION_IDS]);
    expect(webPage.mainEntity['@id']).toBe(post['@id']);
    expect(TestBed.inject(Title).getTitle()).toBe(articleSearchMetadata(GROK_POST.path).title);
  });

  it('states the figures and keeps the site wording for Online-Mind2Web', () => {
    const text = root.textContent || '';
    expect(text).toContain('60/60');
    expect(text).toContain('54/60');
    expect(text).toContain('41% less time');
    expect(text).toContain('34% fewer actions');
    expect(text).toContain(BENCH.installCommand);
    expect(text).toContain(`AI-reviewed result (${ONLINE_MIND2WEB.fsb.passed}/${ONLINE_MIND2WEB.fsb.total})`);
    expect(text).toContain('not an official leaderboard ranking');
    expect(text).not.toContain('assisted');
  });
});

describe('BlogGrokBotBenchmarkPageComponent section links', () => {
  const URL_WITH_SECTION = '/blog/grok-bot-benchmark#bgb-caveats';
  let events: Subject<RouterEvent>;
  let fixture: ComponentFixture<BlogGrokBotBenchmarkPageComponent>;
  let scrollSpy: jasmine.Spy;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BlogGrokBotBenchmarkPageComponent],
      providers: [provideRouter([]), { provide: LOCALE_ID, useValue: 'en' }],
    }).compileComponents();
    // The page subscribes while it is constructed, so the stream is swapped in first.
    events = new Subject<RouterEvent>();
    spyOnProperty(TestBed.inject(Router), 'events', 'get').and.returnValue(events);
    fixture = TestBed.createComponent(BlogGrokBotBenchmarkPageComponent);
    fixture.detectChanges();
    const section = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('#bgb-caveats');
    if (!section) throw new Error('caveats section missing');
    scrollSpy = spyOn(section, 'scrollIntoView');
  });

  function scrollEvent(position: [number, number] | null, anchor: string | null): Scroll {
    return new Scroll(new NavigationEnd(1, URL_WITH_SECTION, URL_WITH_SECTION), position, anchor);
  }

  it('scrolls to the section once the router has scrolled to the top', async () => {
    events.next(scrollEvent(null, 'bgb-caveats'));
    // The router's own scroll-to-top handler runs after this subscriber, in the same dispatch.
    expect(scrollSpy).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(scrollSpy).toHaveBeenCalledOnceWith({ behavior: 'instant', block: 'start' });
    expect(fixture.componentInstance.nav.active()).toBe('bgb-caveats');
  });

  it('leaves back/forward restores and unknown anchors to the router', async () => {
    events.next(scrollEvent([0, 640], 'bgb-caveats'));
    events.next(scrollEvent(null, 'pricing'));
    events.next(scrollEvent(null, null));
    await Promise.resolve();
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});
