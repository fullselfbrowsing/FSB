import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  Renderer2,
  inject,
  DOCUMENT,
  LOCALE_ID,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Title, Meta } from '@angular/platform-browser';

import INSTALL_WIDGET from './install-widget.json';
import { PixelLoaderComponent } from '../../components/pixel-loader/pixel-loader.component';
import { DepthEndComponent } from '../../layout/depth/depth-end.component';
import { DepthRailComponent, type DepthRailItem } from '../../layout/depth/depth-rail.component';
import { DepthStageDirective } from '../../layout/depth/depth-stage.directive';
import { CAPABILITY_ROW_1, CAPABILITY_ROW_2, type CapabilityApp } from '../../core/capabilities/capability-apps';
import { APP_VERSION } from '../../core/seo/version';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import ONLINE_MIND2WEB from '../../core/seo/online-mind2web.json';
import { ThemeService } from '../../core/theme.service';

interface InstallClient {
  readonly id: string;
  readonly name: string;
  readonly logo: string;
  readonly flag: string;
  readonly cmd?: string;
}

interface FanClient extends InstallClient {
  readonly dx: number;
  readonly rot: number;
  readonly flagLabel: string;
}

const ROUTE_PATH = '';
const OG_IMAGE = `${HOST}/assets/og/online-mind2web.png`;
const OG_IMAGE_ALT = $localize`:@@home.og.imageAlt:Online-Mind2Web top 10 agents chart. FSB: AI-reviewed result (277/300), 92.3%.`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;
const YOUTUBE_CHANNEL = 'https://www.youtube.com/@parzival5707';
const GITHUB_REPO = 'https://github.com/fullselfbrowsing/FSB';
const STORE_URL = 'https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk';
const BASE_INSTALL_COMMAND = INSTALL_WIDGET.command;
@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [RouterLink, PixelLoaderComponent, DepthStageDirective, DepthRailComponent, DepthEndComponent],
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.scss',
})
export class HomePageComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pageJsonLd = inject(PageJsonLdService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);
  private readonly themeService = inject(ThemeService);

  private rollTimer?: number;
  private hoverTimer?: ReturnType<typeof setTimeout>;
  private fanCloseTimer?: ReturnType<typeof setTimeout>;
  private copiedTimer?: ReturnType<typeof setTimeout>;
  private rafId?: number;
  private tokenTimer?: number;
  private tokenRafId?: number;
  private targetRafId?: number;
  private tokenIndex = 0;
  private tokenPaused = false;
  private tokenCycling = false;
  private visibilityHandler?: () => void;

  readonly storeUrl = `${STORE_URL}?utm_source=item-share-cp`;
  readonly githubRepo = GITHUB_REPO;
  readonly rollClients: readonly InstallClient[] = INSTALL_WIDGET.clients;
  readonly allClients: readonly InstallClient[] = [
    ...this.rollClients.map(client => ({ ...client, cmd: `${BASE_INSTALL_COMMAND} ${client.flag}` })),
    { id: 'openclaw', name: 'OpenClaw', logo: 'openclaw.svg', flag: '', cmd: 'npx -y fsb-mcp-server@latest' },
    { id: 'all', name: $localize`:@@home.install.allClients:All Clients`, logo: 'all.svg', flag: '--all', cmd: `${BASE_INSTALL_COMMAND} --all` },
  ];
  readonly capRow1: readonly CapabilityApp[] = CAPABILITY_ROW_1;
  private readonly manualFlagLabel = $localize`:@@home.install.manualFlag:manual`;
  readonly capRow2: readonly CapabilityApp[] = CAPABILITY_ROW_2;
  readonly featuredAgents = FEATURED_AGENTS;
  readonly hostChips = HOST_CHIPS;
  readonly ctaLogos = CTA_LOGOS;
  readonly benchmarkName = BENCHMARK_NAME;
  readonly leaderboard = buildLeaderboardRows(this.localeId);
  readonly leaderboardTicks = buildLeaderboardTicks(this.localeId);
  browserIconClass = 'fa-chrome';
  iconIndex = 0;
  token = this.rollClients[0].flag;
  morphing = false;
  paused = false;
  fanOpen = false;
  copied: string | null = null;
  /* The agent named in the intro badge and flow strip: the name on screen (scrambled
     mid-change) and the one it settles on, which the mark and screen readers follow. */
  currentToken: string = AGENT_TOKENS[0];
  markToken: AgentToken = AGENT_TOKENS[0];
  tokenMorphing = false;
  /* The flow strip's last stop: the reader's browser and phone take turns, each right
     after the agent's name settles. Under reduced motion both stand there together. */
  readonly swapsTarget = !prefersReducedMotion();
  target: FlowTarget = 'browser';
  targetText: string = FLOW_TARGETS[this.target];
  targetMorphing = false;

  /* Prerender-safe guard (matchMedia check mirrors the theme bootstrap). On
     coarse pointers the fan is click-toggled: taps fire synthetic mouseenter,
     so the 500ms hover-intent timer would reopen it right after a tap-close. */
  private readonly coarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  get markFile(): string {
    return AGENT_MARKS[this.markToken];
  }

  get currentClient(): InstallClient {
    return this.rollClients[this.iconIndex];
  }

  get copyIconClass(): string {
    return this.copied === 'current' ? 'fa-solid fa-check' : 'fa-regular fa-copy';
  }

  get loaderTheme(): 'dark' | 'light' {
    return this.themeService.isDark() ? 'dark' : 'light';
  }

  get fanItems(): FanClient[] {
    return this.buildFanItems(this.allClients);
  }

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const t = $localize`:@@home.meta.title:Full Self-Browsing (FSB) | Chrome Browser Automation & MCP`;
    const d = $localize`:@@home.meta.description:FSB is an open-source Chrome extension and Android app. Automate tasks in plain language or connect an AI agent via MCP to work in your existing Chrome session and on your phone.`;
    this.applyMeta(t, d, url);
    this.injectSoftwareApplicationJsonLd();
    if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string') {
      this.browserIconClass = detectBrowserIconClass(navigator);
    }
  }

  ngAfterViewInit(): void {
    if (typeof window === 'undefined') return;
    this.rollTimer = setZoneFreeInterval(() => this.advance(), INSTALL_WIDGET.rotationMs);
    // Read once, not subscribed: under reduced motion the agent name never changes.
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce) this.startTokenCycle();
  }

  ngOnDestroy(): void {
    this.pageJsonLd.remove('software-application');
    if (this.rollTimer) clearInterval(this.rollTimer);
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    if (this.fanCloseTimer) clearTimeout(this.fanCloseTimer);
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    if (this.tokenTimer) clearInterval(this.tokenTimer);
    if (typeof window !== 'undefined') {
      if (this.rafId !== undefined) window.cancelAnimationFrame(this.rafId);
      if (this.tokenRafId !== undefined) window.cancelAnimationFrame(this.tokenRafId);
      if (this.targetRafId !== undefined) window.cancelAnimationFrame(this.targetRafId);
    }
    if (this.visibilityHandler) this.doc.removeEventListener('visibilitychange', this.visibilityHandler);
  }

  logoMask(logo: string): string {
    return `url("/assets/providers/${logo}")`;
  }

  onBarEnter(): void {
    this.paused = true;
  }

  onBarLeave(): void {
    this.paused = false;
  }

  onCopyEnter(): void {
    if (this.coarsePointer) return;
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    if (this.fanCloseTimer) clearTimeout(this.fanCloseTimer);
    this.hoverTimer = setTimeout(() => {
      this.fitFan();
      this.fanOpen = true;
    }, 500);
  }

  onCopyLeave(): void {
    if (this.coarsePointer) return;
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    if (this.fanCloseTimer) clearTimeout(this.fanCloseTimer);
    this.fanCloseTimer = setTimeout(() => {
      this.fanOpen = false;
    }, 260);
  }

  onCopyClick(): void {
    if (this.coarsePointer) {
      if (!this.fanOpen) this.fitFan();
      this.fanOpen = !this.fanOpen;
      return;
    }
    this.copyCurrent();
  }

  /* The badge and the flow strip show the same name, so holding either holds both. */
  onTokenEnter(): void {
    this.tokenPaused = true;
  }

  onTokenLeave(): void {
    this.tokenPaused = false;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.coarsePointer || !this.fanOpen) return;
    const target = event.target as Element | null;
    if (target && typeof target.closest === 'function' && target.closest('.install-copy-wrap')) return;
    this.fanOpen = false;
  }

  copyCurrent(): void {
    const client = this.currentClient;
    this.copyText(`${BASE_INSTALL_COMMAND} ${client.flag}`, 'current');
  }

  copyClient(client: InstallClient): void {
    this.copyText(client.cmd ?? `${BASE_INSTALL_COMMAND} ${client.flag}`.trim(), client.id);
  }

  trackInstallClient(_index: number, client: InstallClient): string {
    return client.id;
  }

  trackCapability(_index: number, app: CapabilityApp): string {
    return app.name;
  }

  private applyMeta(t: string, d: string, url: string): void {
    this.title.setTitle(t);
    this.meta.updateTag({ name: 'description', content: d });
    this.meta.updateTag({ property: 'og:title', content: t });
    this.meta.updateTag({ property: 'og:description', content: d });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:image', content: OG_IMAGE });
    this.meta.updateTag({ property: 'og:image:width', content: '1200' });
    this.meta.updateTag({ property: 'og:image:height', content: '630' });
    this.meta.updateTag({ property: 'og:image:alt', content: OG_IMAGE_ALT });
    this.meta.updateTag({ property: 'og:site_name', content: SITE_NAME });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
    this.meta.updateTag({ name: 'twitter:title', content: t });
    this.meta.updateTag({ name: 'twitter:description', content: d });
    this.meta.updateTag({ name: 'twitter:image', content: OG_IMAGE });
    this.meta.updateTag({ name: 'twitter:image:alt', content: OG_IMAGE_ALT });
    emitLocaleHead(this.renderer, this.doc, this.localeId, ROUTE_PATH);
  }

  private injectSoftwareApplicationJsonLd(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const software = {
      '@type': 'SoftwareApplication',
      '@id': `${HOST}/#software`,
      name: 'FSB',
      description: $localize`:@@home.schema.description:Open-source Chrome extension and Android app. Give its built-in agent a task by text or voice, or connect an AI agent via MCP to act, observe, verify, watch for changes, upload files and invoke guarded API capabilities in your browser and on your phone.`,
      url: HOST,
      applicationCategory: 'BrowserApplication',
      applicationSubCategory: $localize`:@@home.schema.subcategory:AI browser automation and MCP tools`,
      operatingSystem: 'Windows, macOS, Linux',
      softwareRequirements: 'Google Chrome or another Chromium browser',
      softwareVersion: APP_VERSION,
      downloadUrl: STORE_URL,
      sameAs: [GITHUB_REPO, YOUTUBE_CHANNEL],
      subjectOf: { '@id': `${HOST}/#online-mind2web` },
      featureList: [
        $localize`:@@home.schema.feature.autopilot:Autopilot: type or say a task in Heads up, the bar on the page, with Complimentary Credits or your own model key`,
        $localize`:@@home.schema.feature.android:FSB for Android: an agent reads the screen, taps, types and swipes in the apps on your phone`,
        $localize`:@@home.schema.feature.benchmark:Online-Mind2Web: AI-reviewed result (277/300), 92.3%`,
        $localize`:@@home.schema.feature.mcp:MCP server with 72 tools for Claude Code, Claude Desktop, Codex, Cursor, VS Code, Antigravity, OpenCode, Cline, OpenClaw, and Hermes`,
        $localize`:@@home.schema.feature.browser:Real browser automation through a local Chrome extension`,
        $localize`:@@home.schema.feature.triggers:Trigger watchers for reactive DOM monitoring`,
        $localize`:@@home.schema.feature.capabilities:Native first-party API capability catalog with guarded invoke_capability calls`,
        $localize`:@@home.schema.feature.uploads:Real file uploads through upload_file plus synthetic drop_file support`,
        $localize`:@@home.schema.feature.vault:Vault and payment autofill boundary where raw secrets never cross the MCP bridge`,
        $localize`:@@home.schema.feature.dom:DOM-based page understanding, browser actions, visual feedback, local memory, and BYO model keys`,
      ],
      keywords: $localize`:@@home.schema.keywords:MCP browser automation, AI browser agent, trigger watchers, first-party API capability calling, Claude Code browser testing, Codex browser testing, self-browsing automation`,
      license: `${GITHUB_REPO}/blob/main/LICENSE`,
      publisher: { '@id': `${HOST}/#org` },
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    };
    // The leaderboard chart in the features section, restated for crawlers. The visible FSB row
    // is a wordmark with no text name, so this is where "FSB: 92.3%" is spelled out.
    const benchmark = {
      '@type': 'Dataset',
      '@id': `${HOST}/#online-mind2web`,
      name: $localize`:@@home.schema.benchmark.name:FSB on Online-Mind2Web: top 10 agents by average success rate`,
      description: $localize`:@@home.schema.benchmark.description:Average success rates on Online-Mind2Web, with FSB included. FSB: AI-reviewed result (277/300), 92.3%. Other values are transcribed from the leaderboard. Evaluation methods differ; numerical placement is illustrative, not an official leaderboard ranking. Tested on FSB v0.9.92 · MCP v0.11.2.`,
      url: `${url}#features`,
      inLanguage: this.localeId,
      isAccessibleForFree: true,
      datePublished: ONLINE_MIND2WEB.fsb.published,
      creator: { '@id': `${HOST}/#org` },
      about: { '@id': software['@id'] },
      isBasedOn: ONLINE_MIND2WEB.leaderboardUrl,
      citation: ONLINE_MIND2WEB.reportUrl,
      keywords: [ONLINE_MIND2WEB.name, 'web agent benchmark', 'browser automation'],
      variableMeasured: {
        '@type': 'PropertyValue',
        name: $localize`:@@home.schema.benchmark.metric:Average success rate`,
        unitText: 'percent',
      },
    };
    // Tells search engines what to call the site; the home page is where it is declared.
    const site = {
      '@type': 'WebSite',
      '@id': `${HOST}/#site`,
      url: HOST,
      name: 'FSB',
      alternateName: ['Full Self-Browsing', 'Full Self Browsing'],
      publisher: { '@id': `${HOST}/#org` },
    };
    this.pageJsonLd.set('software-application', {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          '@id': `${url}#webpage`,
          url,
          inLanguage: this.localeId,
          name: this.title.getTitle(),
          description: this.meta.getTag('name="description"')?.content,
          isPartOf: { '@id': site['@id'] },
          mainEntity: { '@id': software['@id'] },
          publisher: { '@id': `${HOST}/#org` },
        },
        site,
        software,
        benchmark,
      ],
    });
  }

  private advance(): void {
    if (this.activePlane !== INSTALL_PLANE || this.paused || this.fanOpen || this.morphing) return;
    const next = (this.iconIndex + 1) % this.rollClients.length;
    this.scramble(next);
  }

  private scramble(targetIndex: number): void {
    if (typeof window === 'undefined') return;
    const target = this.rollClients[targetIndex].flag;
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789-_/';
    const duration = INSTALL_WIDGET.transitionMs;
    const lockTimes = Array.from({ length: target.length }, (_, i) => ((i + 1) / target.length) * (duration * 0.82));
    const start = performance.now();
    this.morphing = true;
    if (this.rafId !== undefined) window.cancelAnimationFrame(this.rafId);

    const tick = (now: number) => {
      const elapsed = now - start;
      if (elapsed >= duration) {
        this.rafId = undefined;
        this.token = target;
        this.iconIndex = targetIndex;
        this.morphing = false;
        return;
      }
      this.token = Array.from({ length: target.length }, (_, i) =>
        elapsed >= lockTimes[i] ? target[i] : alphabet[Math.floor(Math.random() * alphabet.length)]
      ).join('');
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private copyText(text: string, key: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => this.copyTextFallback(text));
    } else {
      this.copyTextFallback(text);
    }
    this.markCopied(key);
  }

  private copyTextFallback(text: string): void {
    const textarea = this.renderer.createElement('textarea') as HTMLTextAreaElement;
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    this.renderer.appendChild(this.doc.body, textarea);
    textarea.select();
    try {
      this.doc.execCommand('copy');
    } catch {
      // Copy feedback is still shown; failure is non-fatal for the page.
    }
    this.renderer.removeChild(this.doc.body, textarea);
  }

  private markCopied(key: string): void {
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copied = key;
    this.copiedTimer = setTimeout(() => {
      this.copied = null;
    }, 1600);
  }

  /* The intro's agent name changes every TOKEN_CYCLE_MS while the intro is in view,
     the pointer is off the badge and the flow strip, and the tab is visible. */
  private startTokenCycle(): void {
    this.visibilityHandler = () => {
      if (this.doc.visibilityState !== 'hidden') return;
      // A scramble cut short by a hidden tab settles on the name the mark already shows.
      if (this.tokenRafId !== undefined) window.cancelAnimationFrame(this.tokenRafId);
      this.tokenRafId = undefined;
      this.tokenCycling = false;
      this.tokenMorphing = false;
      this.currentToken = this.markToken;
      if (this.targetRafId !== undefined) window.cancelAnimationFrame(this.targetRafId);
      this.targetRafId = undefined;
      this.targetMorphing = false;
      this.targetText = FLOW_TARGETS[this.target];
    };
    this.doc.addEventListener('visibilitychange', this.visibilityHandler);
    this.tokenTimer = setZoneFreeInterval(() => this.advanceToken(), TOKEN_CYCLE_MS);
  }

  private advanceToken(): void {
    if (this.activePlane !== TOKEN_PLANE || this.tokenCycling || this.tokenPaused || this.doc.visibilityState === 'hidden') return;
    this.scrambleToken(AGENT_TOKENS[(this.tokenIndex + 1) % AGENT_TOKENS.length]);
  }

  private scrambleToken(target: AgentToken): void {
    const alphabet = SCRAMBLE_LETTERS;
    const duration = 700;
    const lockTimes = Array.from({ length: target.length }, (_, index) => ((index + 1) / target.length) * (duration * 0.85));
    const start = performance.now();
    this.tokenCycling = true;
    this.tokenMorphing = true;
    const settle = (): void => {
      this.tokenIndex = (this.tokenIndex + 1) % AGENT_TOKENS.length;
      this.currentToken = target;
      this.markToken = target;
      this.tokenMorphing = false;
      this.tokenCycling = false;
      this.tokenRafId = undefined;
      this.swapTarget();
    };
    const tick = (now: number): void => {
      const elapsed = now - start;
      if (this.doc.visibilityState === 'hidden' || elapsed >= duration) {
        settle();
        return;
      }
      // Spaces never scramble, so a two-word name keeps its word gap mid-change. The
      // scrambled text is as long as the target from the first frame, so the badge's
      // name box (--n) starts easing to the new width at once.
      this.currentToken = Array.from(target, (char, index) =>
        char === ' ' || elapsed >= lockTimes[index] ? char : alphabet[Math.floor(Math.random() * alphabet.length)]
      ).join('');
      this.tokenRafId = window.requestAnimationFrame(tick);
    };
    this.tokenRafId = window.requestAnimationFrame(tick);
  }

  /* Browser to phone and back. The mark changes where its glitch is faintest, and the
     name settles letter by letter, like the agent's. A name in another script shuffles
     its own letters. */
  private swapTarget(): void {
    if (this.doc.visibilityState === 'hidden') return;
    const next: FlowTarget = this.target === 'browser' ? 'phone' : 'browser';
    const name = Array.from(FLOW_TARGETS[next]);
    const letters = Array.from(/^[\p{Script=Latin}\s]+$/u.test(FLOW_TARGETS[next]) ? SCRAMBLE_LETTERS : FLOW_TARGETS.browser + FLOW_TARGETS.phone);
    const start = performance.now();
    this.targetMorphing = true;
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / 700);
      if (t >= 0.4) this.target = next;
      this.targetText = name.map((char, index) =>
        char === ' ' || t >= ((index + 1) / name.length) * 0.85 ? char : letters[Math.floor(Math.random() * letters.length)]
      ).join('');
      this.targetMorphing = t < 1;
      this.targetRafId = t < 1 ? window.requestAnimationFrame(tick) : undefined;
    };
    this.targetRafId = window.requestAnimationFrame(tick);
  }

  /* The fan opens upward from the copy button. On a short window it shrinks
     until it fits between the bar and the nav, never below 55%. The plane may
     itself be scaled to fit, which the bounding box includes and offsetHeight
     does not, so both sides are measured in screen pixels. */
  private fitFan(): void {
    const root = this.host.nativeElement;
    const fan = root.querySelector<HTMLElement>('.install-fan-up');
    const wrap = root.querySelector<HTMLElement>('.install-copy-wrap');
    if (!fan || !wrap || !wrap.offsetHeight) return;
    const nav = this.doc.querySelector('nav.nav');
    const wr = wrap.getBoundingClientRect();
    const s = wr.height / wrap.offsetHeight || 1;
    const top = (nav ? nav.getBoundingClientRect().bottom : 0) + 10;
    const avail = wr.top - 14 * s - top;
    const need = fan.offsetHeight * s;
    const k = need > avail && need > 0 ? Math.max(0.55, avail / need) : 1;
    if (k < 0.999) fan.style.scale = k.toFixed(3);
    else fan.style.removeProperty('scale');
  }

  private buildFanItems(clients: readonly InstallClient[]): FanClient[] {
    return clients.map((client, index) => {
      const t = clients.length > 1 ? index / (clients.length - 1) : 0;
      const [dx, rot] = fanOffset(t);
      return { ...client, flagLabel: client.flag || this.manualFlagLabel, dx, rot };
    });
  }

  /* Depth page wiring. The intro's agent name and the install bar's client change
     only while their plane is the one in view. */
  readonly tiltSelector = TILT_SELECTOR;
  readonly rail: readonly DepthRailItem[] = HOME_RAIL_LABELS.map((label, layer) => ({ label, layer }));
  readonly railLabel = HOME_RAIL_ARIA;
  activePlane = 0;

  onDepthActive(index: number): void {
    this.activePlane = index;
  }
}

/* Declared in the module tail rather than beside the interfaces at the top of the
   file on purpose: messages.xlf pins a linenumber for every $localize call in this
   module (the last one is in injectSoftwareApplicationJsonLd) and CI diffs
   `ng extract-i18n` byte-for-byte, so nothing at or above that line may move. Same reason there is no
   separate browser-icon.ts -- importing it would shift every one of those numbers.

   Narrower than Navigator so the detector stays a pure function over plain objects
   in tests; the real `navigator` satisfies it structurally, so the call site needs
   no cast. `brave` exists only in Brave, and only synchronously. Its isBrave()
   promise is deliberately never awaited: it resolves to `true` unconditionally --
   the namespace's existence is the entire signal -- and awaiting it would land the
   icon a tick after every other browser, adding a second visible flip. */
export interface BrowserSignals {
  readonly userAgent: string;
  readonly brave?: { readonly isBrave: () => Promise<boolean> };
}

/* Branch order is load-bearing. Every Chromium fork inherits `Chrome/` and every
   iOS browser is WebKit and inherits `Safari/`, so all brand tokens must be tested
   before the two engine fallbacks at the bottom. */
export function detectBrowserIconClass(nav: BrowserSignals): string {
  const ua = nav.userAgent;
  // Brave's desktop/Android UA is byte-identical to Chrome's, so the namespace is
  // the only signal there. iOS Brave is WebKit and carries a UA token instead.
  if (typeof nav.brave === 'object' && nav.brave !== null) return 'fa-brave';
  if (/\bBrave\b/.test(ua)) return 'fa-brave';
  // Edg/ desktop, EdgA/ Android, EdgiOS/ iOS, Edge/ legacy EdgeHTML.
  if (/\bEdg(?:e|A|iOS)?\//.test(ua)) return 'fa-edge';
  // OPR/ desktop+Android, OPT/ and OPiOS/ on iOS, bare Opera for Mini/Presto.
  if (/\bOP(?:R|T|iOS)\//.test(ua) || /\bOpera\b/.test(ua)) return 'fa-opera';
  if (/\bYaBrowser\//.test(ua)) return 'fa-yandex';
  if (/\bFirefox\/|\bFxiOS\//.test(ua)) return 'fa-firefox-browser';
  // Chrome on iOS carries Safari/ but no Chrome/, so it must be claimed here before
  // the fallback below, even though it returns the same value as the default.
  if (/\bCriOS\//.test(ua)) return 'fa-chrome';
  // Engine fallbacks. The negative test is intentionally unanchored: `HeadlessChrome/`
  // must still read as Chromium, not Safari.
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\//.test(ua)) return 'fa-safari';
  return 'fa-chrome';
}

/* Online-Mind2Web top 10 by average success rate, read from core/seo/online-mind2web.json
   so the README chart, the social card and the structured data draw the same numbers
   (scripts/build-benchmark-assets.mjs). Agent names are interpolated for the same reason
   as ENG_CHIPS. FSB's score is its own run, AI-reviewed at 277 of 300 tasks; every other
   value is transcribed from the leaderboard's human-evaluation table. Percentages go
   through Intl so separators and the % position follow the reader's locale. */
const BENCHMARK_NAME = ONLINE_MIND2WEB.name;

interface LeaderboardEntry {
  readonly name: string;
  readonly score: number;
  readonly fsb?: boolean;
}

export interface LeaderboardRow extends LeaderboardEntry {
  readonly rank: string;
  readonly value: string;
}

export interface LeaderboardTick {
  readonly at: number;
  readonly label: string;
}

const LEADERBOARD: readonly LeaderboardEntry[] = ONLINE_MIND2WEB.leaderboard;

const LEADERBOARD_TICKS: readonly number[] = [0, 20, 40, 60, 80];

export function buildLeaderboardRows(localeId: string): LeaderboardRow[] {
  const percent = new Intl.NumberFormat(localeId, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return LEADERBOARD.map((entry, index) => ({
    ...entry,
    rank: String(index + 1).padStart(2, '0'),
    value: percent.format(entry.score / 100),
  }));
}

export function buildLeaderboardTicks(localeId: string): LeaderboardTick[] {
  const percent = new Intl.NumberFormat(localeId, { style: 'percent', maximumFractionDigits: 0 });
  return LEADERBOARD_TICKS.map((at) => ({ at, label: percent.format(at / 100) }));
}

/* Depth page: the planes of this page in order, the buttons that lean toward the
   pointer, and the planes whose animations run only while in view. */
const TOKEN_PLANE = 0;
const INSTALL_PLANE = 3;
const TILT_SELECTOR = '.btn:not(.agents-cta .btn), .install-copy, .install-fan-item';
const HOME_RAIL_ARIA = $localize`:@@home.depth.rail.aria:FSB home sections`;
const HOME_RAIL_LABELS: readonly string[] = [
  $localize`:@@depth.rail.intro:Intro`,
  $localize`:@@agents.depth.rail.yourAgents:Your agents`,
  $localize`:@@home.depth.rail.benchmark:Benchmark`,
  $localize`:@@home.depth.rail.worksWithAll:Works with all`,
  $localize`:@@home.depth.rail.nativeApis:Native APIs`,
  $localize`:@@agents.depth.rail.getStarted:Get started`,
  $localize`:@@depth.rail.index:Index`,
];

/* The intro names one always-on agent at a time. Every display string here is a
   brand: the template interpolates it verbatim, so no locale translates it. Each
   mark renders as a currentColor mask under /assets/providers, so one glyph element
   serves every name and follows the theme. */
const TOKEN_CYCLE_MS = 3000;
const SCRAMBLE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*+=<>';

/* What FSB hands the agent, as the flow strip names it. */
const FLOW_TARGETS = {
  browser: $localize`:@@agents.flow.browser.label:Browser`,
  phone: $localize`:@@home.phone.flow.label:Phone`,
};
type FlowTarget = keyof typeof FLOW_TARGETS;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const AGENT_TOKENS = ['Grok Bot', 'Muse', 'Dots', 'OpenClaw', 'Hermes'] as const;
type AgentToken = typeof AGENT_TOKENS[number];

const AGENT_MARKS: Record<AgentToken, string> = {
  'Grok Bot': 'grok-bot.png',
  Muse: 'meta.svg',
  Dots: 'openai.svg',
  OpenClaw: 'openclaw.svg',
  Hermes: 'hermes.png',
};

/* Your agents: `id` selects the card's translated description in the template. */
interface FeaturedAgent {
  readonly id: 'grok' | 'muse' | 'dots';
  readonly name: string;
  readonly maker: string;
  readonly logo: string;
}

const FEATURED_AGENTS: readonly FeaturedAgent[] = [
  { id: 'grok', name: 'Grok Bot', maker: 'xAI', logo: 'grok-bot.png' },
  { id: 'muse', name: 'Muse', maker: 'Meta', logo: 'meta.svg' },
  { id: 'dots', name: 'Dots', maker: 'OpenAI', logo: 'openai.svg' },
];

interface HostChip {
  readonly name: string;
  readonly logo: string;
}

const HOST_CHIPS: readonly HostChip[] = [
  { name: 'OpenClaw', logo: 'openclaw.svg' },
  { name: 'Hermes', logo: 'hermes.png' },
  { name: 'Claude Code', logo: 'claude.svg' },
  { name: 'Codex', logo: 'openai.svg' },
  { name: 'Grok Build', logo: 'xai.png' },
  { name: 'Cursor', logo: 'cursor.svg' },
  { name: 'Gemini CLI', logo: 'google.png' },
  { name: 'VS Code', logo: 'vscode.svg' },
  { name: 'Antigravity', logo: 'antigravity.svg' },
  { name: 'OpenCode', logo: 'opencode.svg' },
  { name: 'Cline', logo: 'cline.svg' },
];

const CTA_LOGOS: readonly string[] = [
  'grok-bot.png',
  'meta.svg',
  'openai.svg',
  'openclaw.svg',
  'hermes.png',
  'claude.svg',
  'cursor.svg',
];

/* The install fan's curve: [dx px, rotation deg] at evenly spaced points from the
   entry next to the button (t = 0) to the farthest one (t = 1). Entries in
   between are interpolated, so the arc keeps its shape for any client count. */
const FAN_CURVE: readonly (readonly [number, number])[] = [
  [0, 0], [-3, -1.5], [-13, -3], [-27, -4.5], [-45, -6], [-72, -7.6], [-108, -9.4], [-153, -11.3], [-214, -13.5],
];

export function fanOffset(t: number): [number, number] {
  const x = Math.min(1, Math.max(0, t)) * (FAN_CURVE.length - 1);
  const i = Math.min(FAN_CURVE.length - 2, Math.floor(x));
  const f = x - i;
  const [dx0, r0] = FAN_CURVE[i];
  const [dx1, r1] = FAN_CURVE[i + 1];
  return [Math.round(dx0 + (dx1 - dx0) * f), Number((r0 + (r1 - r0) * f).toFixed(1))];
}

// Imported here, below every $localize call, so the line numbers messages.xlf pins do not move.
import { setZoneFreeInterval } from '../../core/zone/zone-free-interval';
