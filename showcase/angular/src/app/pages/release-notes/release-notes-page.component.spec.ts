import { TestBed, fakeAsync, flush } from '@angular/core/testing';

import { ReleaseNotesPageComponent } from './release-notes-page.component';

describe('ReleaseNotesPageComponent', () => {
  it('renders all six 0.9.1 sections and the literal JSON example after selecting the release', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [ReleaseNotesPageComponent] });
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

  it('shows 1.0.0 as a milestone with its eight sections and speed bars', fakeAsync(() => {
    TestBed.configureTestingModule({ imports: [ReleaseNotesPageComponent] });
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
    const app = page.querySelector<HTMLAnchorElement>('.rn-content a[href="https://github.com/fullselfbrowsing/FSB-for-Android"]');
    expect(app?.textContent?.trim()).toBe('FSB for Android');
    expect(app?.rel).toContain('noopener');
    // Each bar is as long as the time printed beside it, before and then now.
    const bars = Array.from(page.querySelectorAll<HTMLElement>('.rn-content .rn-time'));
    expect(bars.map((bar) => `${Number(bar.style.getPropertyValue('--t'))} s`))
      .toEqual(['0.62 s', '0.47 s', '0.62 s', '0.11 s', '0.82 s', '0.32 s', '2.4 s', '0.47 s']);
    for (const bar of bars) {
      expect(bar.nextElementSibling?.textContent?.trim()).toBe(`${Number(bar.style.getPropertyValue('--t'))} s`);
      expect(bar.style.width).toContain('var(--t)');
    }
  }));
});
