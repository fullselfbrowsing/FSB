import { Component, ElementRef, HostListener, LOCALE_ID, OnDestroy, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { AssistantBarComponent } from '../../core/assistant/assistant-bar.component';
import { APP_VERSION } from '../../core/seo/version';
import { ThemeService } from '../../core/theme.service';
import { BrandFoldComponent } from '../brand-fold/brand-fold.component';
import { LanguagePickerComponent } from '../language-picker/language-picker.component';

/* Pages drawn as planes along the z axis (layout/depth). Their routes carry
   `data: { depth: <key> }`; on them the shell swaps the top links for the nav cue
   at the bottom edge and leaves the footer to the page's closing plane. */
export type DepthPageKey = 'home' | 'android' | 'about' | 'privacy' | 'support';

const DEPTH_PATHS: Readonly<Record<string, DepthPageKey>> = {
  '': 'home',
  android: 'android',
  about: 'about',
  privacy: 'privacy',
  support: 'support',
};

/* Routes that draw their own chrome (`data: { shellless: true }`): no nav, no footer. */
const SHELLLESS_PATHS: ReadonlySet<string> = new Set(['stats', 'lattice', 'concierge', 'phantom-stream', 'prometheus']);

/* Nav cue entries, top to bottom. Its list opens upward from the bottom edge. */
const CUE_ORDER: readonly string[] = ['home', 'android', 'about', 'privacy', 'support'];

/* Where the website assistant stays away: a window as narrow as the shell's own phone
   layout, and a phone held sideways, which is wider than that but short. */
export const MOBILE = '(max-width: 768px), (hover: none) and (pointer: coarse) and (max-height: 500px)';

@Component({
  selector: 'app-showcase-shell',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, AssistantBarComponent, BrandFoldComponent, LanguagePickerComponent],
  templateUrl: './showcase-shell.component.html',
  styleUrl: './showcase-shell.component.scss',
})
export class ShowcaseShellComponent implements OnInit, OnDestroy {
  // Unused directly, but injecting it here -- the one layout component that
  // wraps every route -- is what makes Angular construct this app-wide
  // singleton at all, which is what actually applies the system theme.
  private readonly themeService = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private routeSub?: Subscription;

  readonly appVersion = APP_VERSION;
  mobileMenuOpen = false;
  navScrolled = false;
  initialNavigationComplete = this.router.navigated;
  /* Both read from the URL before the router has resolved anything, so the first
     render already matches the prerendered page instead of flipping once navigation
     ends: the right nav on a depth page, and no nav at all on a shellless one. */
  shellless = shelllessForPath(this.location.path());
  depthPage: DepthPageKey | null = depthPageForPath(this.location.path());
  cueOpen = false;
  /* Stats has its view picker where the depth pages have their cue, and the assistant's
     bar has to stay above both. */
  onStats = false;

  /* The website assistant speaks English only. Its bar is a chunk of its own, loaded
     on Support, and elsewhere once someone reaches for the brand in the nav. */
  private readonly assistantSpeaks = /^en\b/.test(inject(LOCALE_ID));
  readonly assistantWanted = signal(false);
  readonly assistantSummons = signal(0);
  /* True until the window is measured, or a page that opens on a phone would fetch the bar first. */
  private readonly mobile = signal(true);
  private mobileQuery?: MediaQueryList;
  private readonly onMobileChange = (event: MediaQueryListEvent): void => this.mobile.set(event.matches);
  /* Never on a phone: a window that becomes as narrow as one loses the bar again. */
  readonly assistantHere = computed(() => this.assistantWanted() && !this.mobile());

  constructor() {
    afterNextRender(() => {
      this.mobileQuery = window.matchMedia?.(MOBILE);
      this.mobileQuery?.addEventListener('change', this.onMobileChange);
      this.mobile.set(!!this.mobileQuery?.matches);
      this.offerAssistant();
    });
  }

  toggleMobileMenu(): void {
    this.mobileMenuOpen = !this.mobileMenuOpen;
  }

  closeMobileMenu(): void {
    this.mobileMenuOpen = false;
  }

  toggleCue(): void {
    this.cueOpen = !this.cueOpen;
  }

  closeCue(): void {
    this.cueOpen = false;
  }

  /** Stagger slot of a nav cue entry: the current page is hidden, so the ones
      after it move up one. */
  cueSlot(key: string): number {
    const i = CUE_ORDER.indexOf(key);
    const current = this.depthPage ? CUE_ORDER.indexOf(this.depthPage) : -1;
    return current < 0 || i < current ? i : Math.max(0, i - 1);
  }

  ngOnInit(): void {
    this.updateShellMode();
    this.routeSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(() => {
        this.updateShellMode();
        this.initialNavigationComplete = true;
        this.cueOpen = false;
        this.offerAssistant();
      });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.mobileQuery?.removeEventListener('change', this.onMobileChange);
  }

  /* A finger on the brand is on its way to Home, so only a pointer or the keyboard calls. */
  @HostListener('pointerover', ['$event'])
  @HostListener('focusin', ['$event'])
  onReach(event: Event): void {
    if (!this.assistantSpeaks || (event as PointerEvent).pointerType === 'touch') return;
    if (!(event.target as Element | null)?.closest?.('.nav-brand')) return;
    this.assistantWanted.set(true);
    this.assistantSummons.update((count) => count + 1);
  }

  @HostListener('window:scroll')
  onScroll(): void {
    this.navScrolled = window.scrollY > 10;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeCue();
  }

  /* A tap outside the cue closes it (hover closes it with a mouse already). */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.cueOpen) return;
    const target = event.target as Element | null;
    if (target?.closest?.('.fsb-navcue') && this.host.nativeElement.contains(target)) return;
    this.cueOpen = false;
  }

  private offerAssistant(): void {
    if (this.assistantSpeaks && this.depthPage === 'support' && typeof window !== 'undefined') this.assistantWanted.set(true);
  }

  private updateShellMode(): void {
    let activeRoute = this.route;
    while (activeRoute.firstChild) {
      activeRoute = activeRoute.firstChild;
    }
    if (this.router.navigated) {
      this.shellless = activeRoute.snapshot.data['shellless'] === true;
      const depth = activeRoute.snapshot.data['depth'];
      this.depthPage = isDepthPageKey(depth) ? depth : null;
      this.onStats = activeRoute.snapshot.routeConfig?.path === 'stats';
    }
    if (this.shellless || this.depthPage) this.closeMobileMenu();
  }
}

function isDepthPageKey(value: unknown): value is DepthPageKey {
  return typeof value === 'string' && Object.values(DEPTH_PATHS).includes(value as DepthPageKey);
}

/* Location.path() is relative to the locale's base href, so /es/about reads as
   /about here. Query strings and fragments are not part of the match. */
export function depthPageForPath(path: string): DepthPageKey | null {
  const clean = path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return DEPTH_PATHS[clean] ?? null;
}

export function shelllessForPath(path: string): boolean {
  return SHELLLESS_PATHS.has(path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, ''));
}
