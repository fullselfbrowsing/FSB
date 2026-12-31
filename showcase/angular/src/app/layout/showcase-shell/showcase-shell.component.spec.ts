import { Component, LOCALE_ID, Type } from '@angular/core';
import { ComponentFixture, DeferBlockBehavior, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { AppComponent } from '../../app.component';
import { ThemeService } from '../../core/theme.service';
import { MOBILE, depthPageForPath, shelllessForPath } from './showcase-shell.component';
import { routes } from '../../app.routes';

@Component({
  standalone: true,
  template: '<p class="test-page">Page content</p>',
})
class TestPageComponent {}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('Showcase shell footer readiness', () => {
  let fixture: ComponentFixture<AppComponent>;
  let router: Router;
  let lazyPage: ReturnType<typeof deferred<Type<unknown>>>;
  let lazyRequested: ReturnType<typeof deferred<void>>;

  beforeEach(async () => {
    lazyPage = deferred<Type<unknown>>();
    lazyRequested = deferred<void>();

    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: ThemeService, useValue: {} },
        provideRouter([
          { path: '', pathMatch: 'full', component: TestPageComponent },
          {
            path: 'delayed',
            loadComponent: () => {
              lazyRequested.resolve();
              return lazyPage.promise;
            },
          },
          { path: 'redirect', redirectTo: 'delayed' },
          {
            path: 'parent',
            children: [
              { path: 'hidden', component: TestPageComponent, data: { shellless: true } },
            ],
          },
          { path: 'cancelled', component: TestPageComponent, canActivate: [() => false] },
          {
            path: 'failed',
            loadComponent: () => Promise.reject(new Error('Page failed to load')),
          },
        ]),
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
  });

  function renderShell(): void {
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
  }

  function footer(): HTMLElement | null {
    return fixture.nativeElement.querySelector('footer.footer');
  }

  function page(): HTMLElement | null {
    return fixture.nativeElement.querySelector('.test-page');
  }

  it('keeps the footer absent until the first lazy page has activated', async () => {
    renderShell();
    expect(footer()).toBeNull();

    const navigation = router.navigateByUrl('/delayed');
    await lazyRequested.promise;
    fixture.detectChanges();
    expect(page()).toBeNull();
    expect(footer()).toBeNull();

    lazyPage.resolve(TestPageComponent);
    await navigation;
    fixture.detectChanges();
    expect(page()).not.toBeNull();
    expect(footer()).not.toBeNull();
  });

  it('lists the blog under Pages instead of in a column of its own', async () => {
    renderShell();
    await router.navigateByUrl('/');
    fixture.detectChanges();

    const columns = Array.from(footer()?.querySelectorAll<HTMLElement>('.footer-column') ?? []);
    const column = (title: string) => columns.find((col) => col.querySelector('h4')?.textContent?.trim() === title);
    const hrefs = (col?: HTMLElement) => Array.from(col?.querySelectorAll('a') ?? []).map((a) => a.getAttribute('href'));

    expect(hrefs(column('Pages'))).toEqual(['/', '/android', '/about', '/blog', '/privacy', '/support']);
    expect(column('Blog')).toBeUndefined();
    expect(columns.length).toBe(4);
  });

  it('shows the footer on a short page after successful navigation', async () => {
    renderShell();
    await router.navigateByUrl('/');
    fixture.detectChanges();

    expect(page()).not.toBeNull();
    expect(footer()).not.toBeNull();
  });

  it('renders the footer when initial navigation already completed before shell creation', async () => {
    await router.navigateByUrl('/');
    renderShell();

    expect(page()).not.toBeNull();
    expect(footer()).not.toBeNull();
  });

  it('waits for the redirect destination to activate before showing the footer', async () => {
    renderShell();
    const navigation = router.navigateByUrl('/redirect');
    await lazyRequested.promise;
    fixture.detectChanges();
    expect(footer()).toBeNull();

    lazyPage.resolve(TestPageComponent);
    await navigation;
    fixture.detectChanges();
    expect(router.url).toBe('/delayed');
    expect(page()).not.toBeNull();
    expect(footer()).not.toBeNull();
  });

  it('keeps the footer absent on a nested shellless route and restores it on a normal route', async () => {
    renderShell();
    expect(footer()).toBeNull();

    await router.navigateByUrl('/parent/hidden');
    fixture.detectChanges();
    expect(page()).not.toBeNull();
    expect(footer()).toBeNull();

    await router.navigateByUrl('/');
    fixture.detectChanges();
    expect(footer()).not.toBeNull();
  });

  it('preserves the existing footer while a subsequent lazy navigation is pending', async () => {
    renderShell();
    await router.navigateByUrl('/');
    fixture.detectChanges();
    const existingFooter = footer();
    expect(existingFooter).not.toBeNull();

    const navigation = router.navigateByUrl('/delayed');
    await lazyRequested.promise;
    fixture.detectChanges();
    expect(footer()).toBe(existingFooter);

    lazyPage.resolve(TestPageComponent);
    await navigation;
    fixture.detectChanges();
    expect(footer()).toBe(existingFooter);
  });

  it('keeps the footer absent after cancelled initial navigation until a page activates', async () => {
    renderShell();
    expect(await router.navigateByUrl('/cancelled')).toBeFalse();
    fixture.detectChanges();
    expect(page()).toBeNull();
    expect(footer()).toBeNull();

    const navigation = router.navigateByUrl('/delayed');
    await lazyRequested.promise;
    lazyPage.resolve(TestPageComponent);
    await navigation;
    fixture.detectChanges();
    expect(footer()).not.toBeNull();
  });

  it('keeps the footer absent when the first lazy page fails to load', async () => {
    renderShell();
    await expectAsync(router.navigateByUrl('/failed')).toBeRejectedWithError('Page failed to load');
    fixture.detectChanges();
    expect(page()).toBeNull();
    expect(footer()).toBeNull();
  });
});

describe('Showcase shell on depth pages', () => {
  let fixture: ComponentFixture<AppComponent>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: ThemeService, useValue: {} },
        provideRouter([
          { path: '', pathMatch: 'full', component: TestPageComponent, data: { depth: 'home' } },
          { path: 'about', component: TestPageComponent, data: { depth: 'about' } },
          { path: 'privacy', component: TestPageComponent, data: { depth: 'privacy' } },
          { path: 'support', component: TestPageComponent, data: { depth: 'support' } },
          { path: 'plain', component: TestPageComponent },
        ]),
      ],
    }).compileComponents();
    router = TestBed.inject(Router);
  });

  async function open(url: string): Promise<HTMLElement> {
    await router.navigateByUrl(url);
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('swaps the top links for the nav cue and leaves the footer to the page', async () => {
    const el = await open('/');
    expect(el.querySelector('.fsb-navcue')).not.toBeNull();
    expect(el.querySelector('.nav-links')).toBeNull();
    expect(el.querySelector('.nav-toggle')).toBeNull();
    expect(el.querySelector('.nav-mobile')).toBeNull();
    expect(el.querySelector('footer.footer')).toBeNull();
    expect(el.querySelector('nav.nav')?.classList).toContain('nav--depth');
  });

  it('labels the cue with the current page and hides that page from the list', async () => {
    const el = await open('/about');
    expect(el.querySelector('.fsb-navcue-text')?.textContent?.trim()).toBe('About');
    const current = el.querySelector('.fsb-navcue-list li.is-current a');
    expect(current?.getAttribute('href')).toBe('/about');
    expect(current?.getAttribute('aria-current')).toBe('page');
    expect(el.querySelectorAll('.fsb-navcue-list li').length).toBe(5);
    expect(el.querySelector('.fsb-navcue-list a[href="/agents"]')).toBeNull();
  });

  for (const path of ['/', '/about', '/privacy', '/support']) {
    it('spells out Full Self-Browsing on the intro at ' + path, async () => {
      const el = await open(path);
      const brand = el.querySelector('a.nav-brand.fsb-brand');
      expect(brand?.getAttribute('aria-label')).toBe('Full Self-Browsing');
      expect(brand?.getAttribute('href')).toBe('/');
      expect(brand?.classList).toContain('is-full');
      expect(brand?.querySelector('.fsbx')?.getAttribute('translate')).toBe('no');
      expect(brand?.querySelector('.fsbx')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Full Self-Browsing');
    });
  }

  it('gives each intro a fresh 2.2 seconds when navigating between depth pages', fakeAsync(() => {
    void router.navigateByUrl('/about');
    flushMicrotasks();
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const brand = fixture.nativeElement.querySelector('a.nav-brand');
    tick(1500);
    void router.navigateByUrl('/privacy');
    flushMicrotasks();
    fixture.detectChanges();
    tick(2199);
    fixture.detectChanges();
    expect(brand.classList).toContain('is-full');
    tick(1);
    fixture.detectChanges();
    expect(brand.classList).toContain('is-mark');

    void router.navigateByUrl('/support');
    flushMicrotasks();
    fixture.detectChanges();
    expect(brand.classList).toContain('is-full');
    fixture.destroy();
  }));

  it('opens on click and closes on Escape or a click elsewhere', async () => {
    const el = await open('/');
    const trigger = el.querySelector<HTMLButtonElement>('.fsb-navcue-trigger')!;
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.click();
    fixture.detectChanges();
    document.body.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('leaves no tinted flash on a tapped control', async () => {
    // Chrome on Android paints a translucent blue box over anything tapped unless
    // the page says otherwise; the controls have their own pressed and focus states.
    const el = await open('/');
    const transparent = 'rgba(0, 0, 0, 0)';
    const tapped = [document.documentElement, el.querySelector('.fsb-navcue-trigger'), el.querySelector('.fsb-navcue-list a')];
    expect(tapped.every((node) => node instanceof Element)).toBeTrue();
    for (const node of tapped) {
      expect(getComputedStyle(node as Element).getPropertyValue('-webkit-tap-highlight-color')).toBe(transparent);
    }
  });

  it('opens on hover only where the pointer can hover', async () => {
    // A tap leaves :hover stuck on a touch screen, so every rule that opens the cue
    // on hover (here and in styles/depth.scss) must sit behind (hover: hover).
    await open('/');
    const opensOnHover = /\.fsb-navcue(\[[^\]]*\])*:hover/;
    const found: { selector: string; media: string | null }[] = [];
    const walk = (rules: CSSRuleList, media: string | null): void => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSMediaRule) walk(rule.cssRules, rule.conditionText);
        else if (rule instanceof CSSStyleRule) {
          for (const selector of rule.selectorText.split(',')) {
            if (opensOnHover.test(selector)) found.push({ selector: selector.trim(), media });
          }
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      walk(rules, null);
    }
    expect(found.length).toBeGreaterThanOrEqual(5);
    expect(found.filter((r) => r.media !== '(hover: hover)')).toEqual([]);
  });

  it('leaves the folding name off a phone, where the small mark takes its place', async () => {
    // The test window is wider than a phone, so the rule itself is looked for.
    const el = await open('/');
    expect(el.querySelector('.nav--depth .nav-brand-fold')).not.toBeNull();
    expect(el.querySelector('.nav--depth .nav-brand-mark')?.getAttribute('href')).toBe('/');
    const hidesBrand = /\.nav--depth(\[[^\]]*\])*\s+\.nav-brand-fold(\[[^\]]*\])*$/;
    const media: (string | null)[] = [];
    const walk = (rules: CSSRuleList, within: string | null): void => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSMediaRule) walk(rule.cssRules, rule.conditionText);
        else if (rule instanceof CSSStyleRule && rule.style.display === 'none' && rule.selectorText.split(',').some((s) => hidesBrand.test(s.trim()))) {
          media.push(within);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        walk(sheet.cssRules, null);
      } catch {
        // A sheet from another origin cannot be read.
      }
    }
    expect(media).toEqual(['(max-width: 768px)']);
  });

  it('brings back the classic nav and footer on a page without depth', async () => {
    const el = await open('/');
    await router.navigateByUrl('/plain');
    fixture.detectChanges();
    expect(el.querySelector('.fsb-navcue')).toBeNull();
    expect(el.querySelector('.nav-links')).not.toBeNull();
    expect(el.querySelector('.nav-brand .fsbx')).toBeNull();
    expect(el.querySelector('.nav-brand .fsb-mark')?.getAttribute('aria-label')).toBe('FSB');
    expect(el.querySelector('footer.footer')).not.toBeNull();
  });
});

describe('Showcase shell assistant', () => {
  /** `resize` makes the window a phone's, or a computer's again. The test browser's own size does not count. */
  async function open(
    url: string,
    locale: string,
    mobile = false,
  ): Promise<{ el: HTMLElement; loaded: () => Promise<boolean>; resize: (mobile: boolean) => void; go: (url: string) => Promise<void> }> {
    const query = Object.assign(new EventTarget(), { matches: mobile });
    const matchMedia = window.matchMedia.bind(window);
    spyOn(window, 'matchMedia').and.callFake((asked: string) => (asked === MOBILE ? (query as unknown as MediaQueryList) : matchMedia(asked)));
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      providers: [
        { provide: ThemeService, useValue: {} },
        { provide: LOCALE_ID, useValue: locale },
        provideRouter([
          { path: 'support', component: TestPageComponent, data: { depth: 'support' } },
          { path: 'stats', component: TestPageComponent, data: { shellless: true } },
          { path: '**', component: TestPageComponent },
        ]),
      ],
    }).compileComponents();
    spyOn(window, 'fetch').and.resolveTo(new Response('{"ok":true,"available":false}'));
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return {
      el,
      loaded: async () => {
        for (let at = 0; at < 10 && !el.querySelector('app-assistant-bar'); at += 1) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          fixture.detectChanges();
        }
        return el.querySelector('app-assistant-bar') !== null;
      },
      go: async (to) => {
        await TestBed.inject(Router).navigateByUrl(to);
        fixture.detectChanges();
      },
      resize: (to) => {
        query.matches = to;
        query.dispatchEvent(Object.assign(new Event('change'), { matches: to }));
        fixture.detectChanges();
      },
    };
  }

  it('comes with the English Support page', async () => {
    expect(await (await open('/support', 'en')).loaded()).toBeTrue();
  });

  it('comes elsewhere when the pointer or the keyboard reaches the brand', async () => {
    const { el, loaded } = await open('/release-notes', 'en');
    expect(await loaded()).toBeFalse();
    el.querySelector('.nav-links a')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    el.querySelector('.nav-brand')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
    expect(await loaded()).toBeFalse();
    el.querySelector('.nav-brand')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    expect(await loaded()).toBeTrue();
  });

  it('stays above the view picker on Stats, as above the cue on a depth page', async () => {
    const { el, loaded, go } = await open('/support', 'en');
    expect(await loaded()).toBeTrue();
    const raised = () => el.querySelector('app-assistant-bar')!.classList.contains('over-cue');
    expect(raised()).toBeTrue();
    await go('/release-notes');
    expect(raised()).toBeFalse();
    await go('/stats');
    expect(raised()).toBeTrue();
  });

  it('goes behind the open view picker on Stats, in the blur of the chart', async () => {
    // Dark first. Another test may have left a light computer's theme on the page.
    const root = document.documentElement;
    root.removeAttribute('data-theme');
    const { el, loaded, go } = await open('/support', 'en');
    expect(await loaded()).toBeTrue();
    await go('/stats');
    const picker = document.createElement('div');
    picker.className = 'stats-tab-wrap';
    el.append(picker);
    const bar = el.querySelector<HTMLElement>('app-assistant-bar')!;
    const look = () => {
      bar.getAnimations().forEach((animation) => animation.finish());
      const { zIndex, filter, opacity } = getComputedStyle(bar);
      return { zIndex, filter, opacity };
    };
    const atRest = look();
    expect(Number(atRest.zIndex)).toBeGreaterThan(1);
    expect(atRest.filter).toBe('none');
    picker.classList.add('is-open');
    // main.stats-main is at 1.
    expect(look()).toEqual({ zIndex: '0', filter: 'blur(6px)', opacity: '0.3' });
    // Fainter on white, where a black bar would swallow the words of the list.
    root.setAttribute('data-theme', 'light');
    expect(look().opacity).toBe('0.15');
    root.removeAttribute('data-theme');
    picker.classList.remove('is-open');
    expect(look()).toEqual(atRest);
  });

  it('stays off a phone, and asks the server nothing there', async () => {
    const { el, loaded } = await open('/support', 'en', true);
    el.querySelector('.nav-brand')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(await loaded()).toBeFalse();
    expect(window.fetch).not.toHaveBeenCalled();
  });

  it('goes when the window becomes as narrow as a phone, and comes back with the room', async () => {
    const { el, loaded, resize } = await open('/support', 'en');
    expect(await loaded()).toBeTrue();
    resize(true);
    expect(el.querySelector('app-assistant-bar')).toBeNull();
    resize(false);
    expect(await loaded()).toBeTrue();
  });

  it('stays away from every other language, and asks the server nothing there', async () => {
    const { el, loaded } = await open('/support', 'de');
    el.querySelector('.nav-brand')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(await loaded()).toBeFalse();
    expect(window.fetch).not.toHaveBeenCalled();
  });
});

describe('depthPageForPath', () => {
  it('maps the five depth routes and ignores everything else', () => {
    expect(depthPageForPath('')).toBe('home');
    expect(depthPageForPath('/')).toBe('home');
    expect(depthPageForPath('/android')).toBe('android');
    expect(depthPageForPath('/about')).toBe('about');
    expect(depthPageForPath('/privacy#telemetry-disclosure')).toBe('privacy');
    expect(depthPageForPath('/support?ref=x')).toBe('support');
    expect(depthPageForPath('/agents/')).toBeNull();
    expect(depthPageForPath('/legal')).toBeNull();
    expect(depthPageForPath('/release-notes')).toBeNull();
  });
});

describe('shelllessForPath', () => {
  it('is true for every route that declares itself shellless, and for no other', () => {
    for (const route of routes) {
      if (!route.path || route.path === '**') continue;
      expect(shelllessForPath('/' + route.path))
        .withContext(route.path)
        .toBe(route.data?.['shellless'] === true);
    }
    expect(shelllessForPath('')).toBeFalse();
  });

  it('ignores slashes, the query and the fragment', () => {
    expect(shelllessForPath('/lattice/?from=home#verbs')).toBeTrue();
    expect(shelllessForPath('about?x=1')).toBeFalse();
  });
});
