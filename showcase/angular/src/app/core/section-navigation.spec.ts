import { Component, ElementRef, inject } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Event, NavigationEnd, Router, Scroll, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { SectionNavigation } from './section-navigation';

const SECTION = 'test-section-details';
const PATH = `/de/lattice#${SECTION}`;

@Component({
  template: `
    <a href="lattice#test-section-details" (click)="nav.jump($event, 'test-section-details')">Details</a>
    <section id="test-section-details"><h2>Details</h2></section>
  `,
})
class TestPageComponent {
  private readonly root = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly setActive = jasmine.createSpy('setActive');
  readonly nav = new SectionNavigation(
    () => this.root.nativeElement,
    (id): id is typeof SECTION => id === SECTION,
    this.setActive,
  );
}

describe('SectionNavigation', () => {
  let events: Subject<Event>;
  let fixture: ComponentFixture<TestPageComponent>;
  let link: HTMLAnchorElement;
  let scroll: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    events = new Subject<Event>();
    spyOnProperty(TestBed.inject(Router), 'events', 'get').and.returnValue(events);
    fixture = TestBed.createComponent(TestPageComponent);
    fixture.detectChanges();
    link = fixture.nativeElement.querySelector('a');
    scroll = spyOn(fixture.nativeElement.querySelector('section'), 'scrollIntoView');
  });

  function routerScroll(position: [number, number] | null, id: string | null): Scroll {
    return new Scroll(new NavigationEnd(1, PATH, PATH), position, id);
  }

  it('scrolls to a known fragment after the router restores scroll', async () => {
    events.next(routerScroll(null, SECTION));
    expect(scroll).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(scroll).toHaveBeenCalledOnceWith({ behavior: 'instant', block: 'start' });
    expect(fixture.componentInstance.setActive).toHaveBeenCalledOnceWith(SECTION);
  });

  it('leaves saved history positions and unknown fragments to the router', async () => {
    events.next(routerScroll([0, 300], SECTION));
    events.next(routerScroll(null, 'other-page'));
    await Promise.resolve();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('preserves the path and query on keyboard activation and honors reduced motion', () => {
    const original = location.href;
    const state = history.state;
    history.replaceState(state, '', `${location.pathname}?section-test=1#old`);
    const replaceState = spyOn(history, 'replaceState');
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    try {
      link.click();
      const heading = fixture.nativeElement.querySelector('h2');
      expect(document.activeElement).toBe(heading);
      expect(scroll).toHaveBeenCalledOnceWith({ behavior: 'instant', block: 'start' });
      expect(fixture.componentInstance.setActive).toHaveBeenCalledOnceWith(SECTION);
      expect(replaceState).toHaveBeenCalledOnceWith(state, '', `${location.pathname}?section-test=1#${SECTION}`);
    } finally {
      replaceState.and.callThrough();
      history.replaceState(state, '', original);
    }
  });

  it('leaves modifier clicks available for opening the locale-relative href', () => {
    const modified = new MouseEvent('click', { metaKey: true, cancelable: true });
    fixture.componentInstance.nav.jump(modified, SECTION);
    expect(modified.defaultPrevented).toBeFalse();
    expect(link.getAttribute('href')).toBe(`lattice#${SECTION}`);
    expect(scroll).not.toHaveBeenCalled();
  });
});
