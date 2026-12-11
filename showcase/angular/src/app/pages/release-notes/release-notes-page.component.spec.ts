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
});
