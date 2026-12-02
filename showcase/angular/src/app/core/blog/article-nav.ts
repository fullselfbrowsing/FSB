import { DOCUMENT } from '@angular/common';
import { DestroyRef, ElementRef, afterNextRender, inject, signal } from '@angular/core';
import { Router, Scroll } from '@angular/router';

export class ArticleNav {
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private chartObserver?: IntersectionObserver;
  private sectionObserver?: IntersectionObserver;

  readonly active;

  constructor(private readonly sectionIds: readonly string[], private readonly pagePath: string) {
    this.active = signal(sectionIds[0]);
    const subscription = inject(Router).events.subscribe(event => {
      if (!(event instanceof Scroll) || event.position || !event.anchor || !sectionIds.includes(event.anchor)) return;
      const id = event.anchor;
      // Run after the router applies its scroll restoration.
      queueMicrotask(() => {
        if (!this.scrollTo(id, 'instant')) return;
        this.active.set(id);
      });
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      this.chartObserver?.disconnect();
      this.sectionObserver?.disconnect();
    });
    afterNextRender(() => {
      this.watchSections();
      this.armCharts();
    });
  }

  sectionHref(id: string): string {
    return `${this.pagePath}#${id}`;
  }

  jump(event: MouseEvent, id: string): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const win = this.doc.defaultView;
    if (!win || !this.scrollTo(id, win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')) return;
    event.preventDefault();
    const { history, location } = win;
    history.replaceState(history.state, '', `${location.pathname}${location.search}#${id}`);
    this.active.set(id);
  }

  private scrollTo(id: string, behavior: ScrollBehavior): boolean {
    const target = this.doc.getElementById(id);
    if (!target || !this.host.nativeElement.contains(target)) return false;
    target.scrollIntoView({ behavior, block: 'start' });
    return true;
  }

  private watchSections(): void {
    this.sectionObserver = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length) this.active.set(visible[0].target.id);
    }, { rootMargin: '-20% 0px -65% 0px' });

    for (const id of this.sectionIds) {
      const section = this.doc.getElementById(id);
      if (section) this.sectionObserver.observe(section);
    }
  }

  private armCharts(): void {
    const win = this.doc.defaultView;
    if (!win || win.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const below = Array.from(this.host.nativeElement.querySelectorAll('[data-ba-chart]'))
      .filter(node => node.getBoundingClientRect().top >= win.innerHeight);
    if (!below.length) return;

    this.chartObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        this.chartObserver?.unobserve(entry.target);
      }
    });
    for (const node of below) {
      node.classList.add('ba-pending');
      this.chartObserver.observe(node);
    }
  }
}
