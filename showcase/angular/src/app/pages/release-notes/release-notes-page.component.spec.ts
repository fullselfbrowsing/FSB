import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';

import { ReleaseNotesPageComponent } from './release-notes-page.component';
import { SpeedBarsDirective, timeAt } from './speed-bars.directive';

describe('ReleaseNotesPageComponent', () => {
  it('renders all six 0.9.1 sections and the literal JSON example after selecting the release', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [ReleaseNotesPageComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ReleaseNotesPageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    const release = page.querySelector<HTMLElement>('.rn-rail-row[data-v="0.9.1"]')!;
    release.click();
    flush();
    fixture.detectChanges();

    expect(release.getAttribute('aria-current')).toBe('true');
    const sections = page.querySelectorAll<HTMLElement>('.rn-content > .rn-sec');
    expect(sections.length).toBe(6);
    const example = sections[1].querySelectorAll('.rn-sec-viz div[translate="no"]');
    expect(example[0].textContent).toBe('{"tool":"click",');
    expect(example[1].textContent).toBe('\u00a0"selector":"#btn"}');
  }));

  it('shows 1.1.0 with its name, its eight sections and speed bars', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [ReleaseNotesPageComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ReleaseNotesPageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    const release = page.querySelector<HTMLElement>('.rn-rail-row[data-v="1.1.0"]')!;
    release.click();
    flush();
    fixture.detectChanges();

    expect(release.getAttribute('aria-current')).toBe('true');
    expect(page.querySelector('.rn-hero p[translate="no"]')?.textContent?.trim()).toBe('Autopilot Returns');
    const headings = Array.from(page.querySelectorAll('.rn-content h2'), (heading) => heading.textContent?.trim());
    expect(headings).toEqual([
      'Heads up: Autopilot is back. More Pi, less panel.',
      'Keyless entry',
      'Basically open source Skydive at this point',
      'Your tabs finally get closure',
      'Orange is the new busy',
      "Faster, leaner, and that's no token gesture",
      "We're phoning it in. On purpose.",
      'Autopilot goes on Safari',
    ]);
    const numbers = Array.from(page.querySelectorAll('.rn-content .rn-sec-num'), (number) => number.textContent?.trim());
    expect(numbers).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
    const app = page.querySelector<HTMLAnchorElement>('.rn-content a[href="/android"]');
    expect(app?.textContent?.trim()).toBe('FSB for Android');
    // Each bar is as long as the time printed beside it, before and then now.
    const bars = Array.from(page.querySelectorAll<HTMLElement>('.rn-content .rn-time'));
    const labels = bars.map((bar) => bar.nextElementSibling?.textContent?.trim() ?? '');
    expect(labels).toEqual(['0.47 s', '0.15 s', '0.36 s', '0.15 s', '0.69 s', '0.10 s', '1.94 s', '1.14 s']);
    expect(bars.map((bar) => Number(bar.style.getPropertyValue('--t')))).toEqual(labels.map((label) => Number.parseFloat(label)));
  }));

  it('shows 1.0.0 as a milestone with its eight sections and speed bars', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [ReleaseNotesPageComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ReleaseNotesPageComponent);
    fixture.detectChanges();

    const page: HTMLElement = fixture.nativeElement;
    const release = page.querySelector<HTMLElement>('.rn-rail-row[data-v="1.0.0"]')!;
    release.click();
    flush();
    fixture.detectChanges();

    expect(release.getAttribute('aria-current')).toBe('true');
    expect(release.querySelector('.rn-rail-dot')).not.toBeNull();
    const headings = Array.from(page.querySelectorAll('.rn-content h2'), (heading) => heading.textContent?.trim());
    expect(headings).toEqual([
      'Agents keep working in background tabs',
      'Four new languages, right to left included',
      'Safari coming soon!',
      'Android support in beta',
      'Fewer pages stop an agent',
      'Enterprise mode',
      'Performance improvements',
      'One command sets up every agent',
    ]);
    const numbers = Array.from(page.querySelectorAll('.rn-content .rn-sec-num'), (number) => number.textContent?.trim());
    expect(numbers).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
    const app = page.querySelector<HTMLAnchorElement>('.rn-content a[href="/android"]');
    expect(app?.textContent?.trim()).toBe('FSB for Android');
    // Each bar is as long as the time printed beside it, before and then now.
    const bars = Array.from(page.querySelectorAll<HTMLElement>('.rn-content .rn-time'));
    expect(bars.map((bar) => `${Number(bar.style.getPropertyValue('--t'))} s`))
      .toEqual(['0.62 s', '0.47 s', '0.62 s', '0.11 s', '0.82 s', '0.32 s', '2.4 s', '0.47 s']);
    for (const bar of bars) {
      expect(bar.nextElementSibling?.textContent?.trim()).toBe(`${Number(bar.style.getPropertyValue('--t'))} s`);
      expect(bar.style.width).toContain('var(--t)');
    }

    // Part-way through a run, each bar and its number stand at the clock, or at their own end.
    const race = fixture.debugElement.query(By.directive(SpeedBarsDirective)).injector.get(SpeedBarsDirective);
    race.drawAt(0.4);
    expect(bars.map((bar) => (bar.nextElementSibling as HTMLElement).dataset['now']))
      .toEqual(['0.40 s', '0.40 s', '0.40 s', '0.11 s', '0.40 s', '0.32 s', '0.4 s', '0.40 s']);
    for (const bar of bars) {
      const share = bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width;
      expect(share).toBeCloseTo(Math.min(0.4, Number(bar.style.getPropertyValue('--t'))) / 3, 2);
    }
    race.stop();
    expect(page.querySelector('[data-now]')).toBeNull();
  }));

  it('counts in the format of the finished label', () => {
    expect(timeAt('0,47\u00a0s', 0.2)).toBe('0,20\u00a0s');
    expect(timeAt('2.4\u00a0\u79d2', 1.29)).toBe('1.2\u00a0\u79d2');
    expect(timeAt('0.47 s', 0.47)).toBe('0.47 s');
  });

  for (const reduced of [false, true]) {
    it(reduced ? 'leaves the finished bars alone under reduced motion' : 'starts the bars at zero when they come into view', () => {
      let seen: IntersectionObserverCallback = () => undefined;
      spyOn(window, 'matchMedia').and.returnValue({ matches: reduced, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as MediaQueryList);
      spyOn(window, 'IntersectionObserver').and.callFake(function (callback: IntersectionObserverCallback) {
        seen = callback;
        return { observe: () => undefined, disconnect: () => undefined } as unknown as IntersectionObserver;
      } as never);
      TestBed.configureTestingModule({ imports: [ReleaseNotesPageComponent], providers: [provideRouter([])] });
      const fixture = TestBed.createComponent(ReleaseNotesPageComponent);
      fixture.detectChanges();
      const panel: HTMLElement = fixture.nativeElement.querySelector('[rnSpeedBars]');
      expect(panel.style.getPropertyValue('--clock')).toBe('');

      seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      expect(panel.style.getPropertyValue('--clock')).toBe(reduced ? '' : '0.000');
      expect(panel.querySelectorAll('[data-now]').length).toBe(reduced ? 0 : 8);

      seen([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
      expect(panel.style.getPropertyValue('--clock')).toBe('');
      fixture.destroy();
    });
  }
});
