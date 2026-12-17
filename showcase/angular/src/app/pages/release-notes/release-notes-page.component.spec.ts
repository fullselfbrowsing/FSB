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

  it('shows 1.0.0 as a milestone with its performance section and bars', fakeAsync(() => {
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
    expect(headings).toEqual(['Performance improvements']);
    // Each bar's resting width is its share of the time before; under reduced
    // motion the bar stays at it.
    const bars = Array.from(page.querySelectorAll<HTMLElement>('.rn-content .rn-a46, .rn-content .rn-a47'),
      (bar) => bar.style.getPropertyValue('--w').trim());
    expect(bars).toEqual(['75%', '20%', '20%']);
  }));
});
