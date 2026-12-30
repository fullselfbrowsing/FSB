import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AboutPageComponent } from '../../pages/about/about-page.component';
import { AndroidPageComponent } from '../../pages/android/android-page.component';
import { HomePageComponent } from '../../pages/home/home-page.component';
import { PrivacyPageComponent } from '../../pages/privacy/privacy-page.component';
import { SupportPageComponent } from '../../pages/support/support-page.component';

/* Before the engine starts (prerendered HTML, slow connection), depth.scss hides every
   plane but the first with `visibility: hidden` on the plane. A descendant that sets
   `visibility: visible` itself is not hidden by that and paints over the first plane.
   Rules inside a plane must use `inherit` to show something.

   The one plane allowed to show is a second plane marked `data-depth-ghost`, which
   depth.scss draws as the faint preview the engine would leave there.

   A flat page (`data-depth-flat`: privacy) has nothing to hide. Its parts stand one under
   the other and can all be read before the engine starts. */
describe('depth pages before the engine starts', () => {
  const pages: [string, Type<unknown>][] = [
    ['home', HomePageComponent],
    ['about', AboutPageComponent],
    ['support', SupportPageComponent],
    ['android', AndroidPageComponent],
  ];
  /* The tests run in a frame. The styles ask how wide it is: a phone's screen has rules of its own. */
  const frame = window.frameElement as HTMLElement;
  let before: string;
  beforeEach(() => void (before = frame.style.cssText));
  afterEach(() => void (frame.style.cssText = before));

  for (const [name, component, width] of pages.flatMap(([name, component]) => [390, 1280].map((width) => [name, component, width] as const))) {
    it(`shows nothing from a later plane on ${name}, ${width}px wide`, async () => {
      frame.style.cssText += `; height: 760px; width: ${width}px;`;
      expect(window.innerWidth).toBe(width);
      await TestBed.configureTestingModule({
        imports: [component],
        providers: [provideRouter([])],
      }).compileComponents();
      const fixture = TestBed.createComponent(component);
      fixture.detectChanges();

      const host: HTMLElement = fixture.nativeElement;
      const stage = host.querySelector<HTMLElement>('.fsb-depth')!;
      stage.removeAttribute('data-depth-live');
      const planes = Array.from(host.querySelectorAll<HTMLElement>('.fsb-depth-layer'));
      const ghosts = planes.filter(plane => plane.hasAttribute('data-depth-ghost'));
      // The preview is the look of the plane directly behind the first; it fits no other.
      expect(ghosts.every(plane => plane === planes[1])).withContext('data-depth-ghost only on the second plane').toBeTrue();
      const laterPlanes = planes.slice(1).filter(plane => !plane.hasAttribute('data-depth-ghost'));
      expect(laterPlanes.length).toBeGreaterThan(0);

      const showing = laterPlanes.flatMap(plane =>
        Array.from(plane.querySelectorAll<HTMLElement>('*'))
          .filter(element => getComputedStyle(element).visibility === 'visible')
          .map(element => `${element.tagName.toLowerCase()}.${element.className}`),
      );
      expect(showing).toEqual([]);

      fixture.destroy();
    });
  }

  it('shows every part of the flat privacy page, one under the other', async () => {
    await TestBed.configureTestingModule({
      imports: [PrivacyPageComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(PrivacyPageComponent);
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const stage = host.querySelector<HTMLElement>('.fsb-depth')!;
    expect(stage.hasAttribute('data-depth-flat')).toBeTrue();
    stage.removeAttribute('data-depth-live');
    const parts = Array.from(host.querySelectorAll<HTMLElement>('.fsb-depth-layer'));
    expect(parts.length).toBe(3);
    expect(parts.map(part => getComputedStyle(part).visibility)).toEqual(['visible', 'visible', 'visible']);
    const boxes = parts.map(part => part.getBoundingClientRect());
    expect(boxes[1].top).toBeGreaterThanOrEqual(Math.floor(boxes[0].bottom));
    expect(boxes[2].top).toBeGreaterThanOrEqual(Math.floor(boxes[1].bottom));
    expect(stage.scrollHeight).toBeGreaterThan(stage.clientHeight);

    fixture.destroy();
  });
});
