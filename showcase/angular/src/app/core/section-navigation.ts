import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, inject } from '@angular/core';
import { Router, Scroll } from '@angular/router';

export class SectionNavigation<Section extends string> {
  private readonly doc = inject(DOCUMENT);
  private readonly win = isPlatformBrowser(inject(PLATFORM_ID)) ? this.doc.defaultView : null;

  constructor(
    private readonly root: () => HTMLElement | undefined,
    private readonly isSection: (id: string) => id is Section,
    private readonly setActive: (id: Section) => void,
  ) {
    if (!this.win) return;
    const destroyRef = inject(DestroyRef);
    const subscription = inject(Router).events.subscribe(event => {
      if (!(event instanceof Scroll) || event.position || !event.anchor || !this.isSection(event.anchor)) return;
      const id = event.anchor;
      // The router restores scroll before the section takes its final position.
      queueMicrotask(() => {
        if (!destroyRef.destroyed) this.scrollTo(id, 'instant');
      });
    });
    destroyRef.onDestroy(() => subscription.unsubscribe());
  }

  jump(event: MouseEvent, id: Section): void {
    if (!this.win || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const behavior = this.win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    const target = this.scrollTo(id, behavior);
    if (!target) return;

    event.preventDefault();
    const { history, location } = this.win;
    history.replaceState(history.state, '', `${location.pathname}${location.search}#${id}`);

    const heading = target.querySelector('h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  private scrollTo(id: Section, behavior: ScrollBehavior): HTMLElement | null {
    const target = this.doc.getElementById(id);
    if (!target || !this.root()?.contains(target)) return null;
    target.scrollIntoView({ behavior, block: 'start' });
    this.setActive(id);
    return target;
  }
}
