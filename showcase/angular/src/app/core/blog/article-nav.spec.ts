import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Event, NavigationEnd, Router, Scroll, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { ArticleNav } from './article-nav';

const PATH = '/de/blog/fsb-is-mit';
const SECTION = 'test-article-details';

@Component({ template: '<section id="test-article-intro"></section><section id="test-article-details"><h2>Details</h2></section>' })
class TestArticleComponent {
  readonly nav = new ArticleNav(['test-article-intro', SECTION], PATH);
}

describe('ArticleNav', () => {
  let events: Subject<Event>;
  let fixture: ComponentFixture<TestArticleComponent>;
  let scroll: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    events = new Subject<Event>();
    spyOnProperty(TestBed.inject(Router), 'events', 'get').and.returnValue(events);
    fixture = TestBed.createComponent(TestArticleComponent);
    fixture.detectChanges();
    scroll = spyOn(fixture.nativeElement.querySelector('#' + SECTION), 'scrollIntoView');
  });

  function event(position: [number, number] | null, id: string | null): Scroll {
    const url = `${PATH}#${SECTION}`;
    return new Scroll(new NavigationEnd(1, url, url), position, id);
  }

  it('scrolls after the router handles incoming fragment links', async () => {
    const nav = fixture.componentInstance.nav;
    expect(nav.sectionHref(SECTION)).toBe(`${PATH}#${SECTION}`);
    events.next(event(null, SECTION));
    expect(scroll).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(scroll).toHaveBeenCalledOnceWith({ behavior: 'instant', block: 'start' });
    expect(nav.active()).toBe(SECTION);
  });

  it('lets the router restore history positions and ignores unknown fragments', async () => {
    events.next(event([0, 640], SECTION));
    events.next(event(null, 'unknown'));
    events.next(event(null, null));
    await Promise.resolve();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('honors modifier keys and uses instant scrolling with reduced motion', () => {
    spyOn(window.history, 'replaceState');
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    const nav = fixture.componentInstance.nav;
    const modified = new MouseEvent('click', { ctrlKey: true, cancelable: true });
    nav.jump(modified, SECTION);
    expect(modified.defaultPrevented).toBeFalse();
    expect(scroll).not.toHaveBeenCalled();

    const click = new MouseEvent('click', { cancelable: true });
    nav.jump(click, SECTION);
    expect(click.defaultPrevented).toBeTrue();
    const heading = fixture.nativeElement.querySelector('h2');
    expect(document.activeElement).toBe(heading);
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(scroll).toHaveBeenCalledOnceWith({ behavior: 'instant', block: 'start' });
    expect(window.history.replaceState).toHaveBeenCalledOnceWith(
      window.history.state, '', `${location.pathname}${location.search}#${SECTION}`,
    );
  });
});
