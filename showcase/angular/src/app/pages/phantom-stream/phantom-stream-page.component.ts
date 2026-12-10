import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  LOCALE_ID,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  Renderer2,
  ViewChild,
  inject,
} from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';

import { APP_VERSION } from '../../core/seo/version';
import { pageSchema } from '../../core/seo/page-schema';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';
import { FOOTER_POSTS } from '../../core/blog/blog-posts';
import { LanguagePickerComponent } from '../../layout/language-picker/language-picker.component';
import { SectionNavigation } from '../../core/section-navigation';
type PhantomSection = 'overview' | 'problem' | 'whydom' | 'architecture' | 'features' | 'security' | 'quickstart' | 'docs';
type QuickstartTab = 'capture' | 'viewer' | 'relay';
type CopyTarget = 'install' | 'code';

const ROUTE_PATH = '/phantom-stream';
const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const OG_IMAGE_ALT = $localize`:@@phantomStream.og.imageAlt:FSB Full Self-Browsing logo`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;
const COPY_RESET_MS = 1600;
const SCROLL_SPY_OFFSET = 90;
const INSTALL_COMMAND = 'npm install @full-self-browsing/phantom-stream';

function escapeCodeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeSingleQuotedCode(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

const CODE_EXCLUDE_OWN_UI = $localize`:@@phantomStream.code.excludeOwnUi:exclude your own UI`;
const CODE_STREAM_DIFFS = $localize`:@@phantomStream.code.streamDiffs:snapshot once, then stream diffs`;
const CODE_VIEWER_IS = $localize`:@@phantomStream.code.viewerIs:viewer is`;
const CODE_RELAY_LIMIT = $localize`:@@phantomStream.code.relayLimit:1 MiB per-message cap, backpressure drop`;
const CODE_CLIENTS_JOIN = $localize`:@@phantomStream.code.clientsJoin:clients join with`;

const CAPTURE_CODE_TEXT = `import { createCapture } from '@full-self-browsing/phantom-stream/capture';
import { createWebSocketTransport } from '@full-self-browsing/phantom-stream/transport/websocket';

const transport = createWebSocketTransport({
  url: 'wss://relay.example.com/ws?room=ROOM&role=source',
  role: 'source'
});

const capture = createCapture({
  transport,
  skipElement: (el) => el.id === 'my-own-overlay' // ${CODE_EXCLUDE_OWN_UI}
});

capture.start(); // ${CODE_STREAM_DIFFS}`;

const VIEWER_CODE_TEXT = `import { createViewer } from '@full-self-browsing/phantom-stream/renderer';
import { createWebSocketTransport } from '@full-self-browsing/phantom-stream/transport/websocket';

const transport = createWebSocketTransport({
  url: 'wss://relay.example.com/ws?room=ROOM&role=viewer',
  role: 'viewer'
});

const viewer = createViewer({
  container: document.getElementById('mirror'),
  transport
});

viewer.on('state', (e) => console.log('${escapeSingleQuotedCode(CODE_VIEWER_IS)}', e.state));
// connecting | live | stale | disconnected`;

const RELAY_CODE_TEXT = `import http from 'node:http';
import { createRelay, createWebSocketRelayBackend } from '@full-self-browsing/phantom-stream/relay';

const relay = createRelay();   // ${CODE_RELAY_LIMIT}
const server = http.createServer();
createWebSocketRelayBackend({ server, relay, path: '/ws' });
server.listen(8787);

// ${CODE_CLIENTS_JOIN} ?room=<id>&role=source|viewer`;

const CAPTURE_CODE_HTML = `<span class="tk-k">import</span> { createCapture } <span class="tk-k">from</span> <span class="tk-s">'@full-self-browsing/phantom-stream/capture'</span>;
<span class="tk-k">import</span> { createWebSocketTransport } <span class="tk-k">from</span> <span class="tk-s">'@full-self-browsing/phantom-stream/transport/websocket'</span>;

<span class="tk-k">const</span> transport = <span class="tk-f">createWebSocketTransport</span>({
  url: <span class="tk-s">'wss://relay.example.com/ws?room=ROOM&amp;role=source'</span>,
  role: <span class="tk-s">'source'</span>
});

<span class="tk-k">const</span> capture = <span class="tk-f">createCapture</span>({
  transport,
  skipElement: (el) =&gt; el.id === <span class="tk-s">'my-own-overlay'</span> <span class="tk-c">// ${escapeCodeHtml(CODE_EXCLUDE_OWN_UI)}</span>
});

capture.<span class="tk-f">start</span>(); <span class="tk-c">// ${escapeCodeHtml(CODE_STREAM_DIFFS)}</span>`;

const VIEWER_CODE_HTML = `<span class="tk-k">import</span> { createViewer } <span class="tk-k">from</span> <span class="tk-s">'@full-self-browsing/phantom-stream/renderer'</span>;
<span class="tk-k">import</span> { createWebSocketTransport } <span class="tk-k">from</span> <span class="tk-s">'@full-self-browsing/phantom-stream/transport/websocket'</span>;

<span class="tk-k">const</span> transport = <span class="tk-f">createWebSocketTransport</span>({
  url: <span class="tk-s">'wss://relay.example.com/ws?room=ROOM&amp;role=viewer'</span>,
  role: <span class="tk-s">'viewer'</span>
});

<span class="tk-k">const</span> viewer = <span class="tk-f">createViewer</span>({
  container: document.<span class="tk-f">getElementById</span>(<span class="tk-s">'mirror'</span>),
  transport
});

viewer.<span class="tk-f">on</span>(<span class="tk-s">'state'</span>, (e) =&gt; console.<span class="tk-f">log</span>(<span class="tk-s">'${escapeCodeHtml(escapeSingleQuotedCode(CODE_VIEWER_IS))}'</span>, e.state));
<span class="tk-c">// connecting | live | stale | disconnected</span>`;

const RELAY_CODE_HTML = `<span class="tk-k">import</span> http <span class="tk-k">from</span> <span class="tk-s">'node:http'</span>;
<span class="tk-k">import</span> { createRelay, createWebSocketRelayBackend } <span class="tk-k">from</span> <span class="tk-s">'@full-self-browsing/phantom-stream/relay'</span>;

<span class="tk-k">const</span> relay = <span class="tk-f">createRelay</span>();   <span class="tk-c">// ${escapeCodeHtml(CODE_RELAY_LIMIT)}</span>
<span class="tk-k">const</span> server = http.<span class="tk-f">createServer</span>();
<span class="tk-f">createWebSocketRelayBackend</span>({ server, relay, path: <span class="tk-s">'/ws'</span> });
server.<span class="tk-f">listen</span>(<span class="tk-n">8787</span>);

<span class="tk-c">// ${escapeCodeHtml(CODE_CLIENTS_JOIN)} ?room=&lt;id&gt;&amp;role=source|viewer</span>`;

@Component({
  selector: 'app-phantom-stream-page',
  standalone: true,
  imports: [RouterLink, LanguagePickerComponent],
  templateUrl: './phantom-stream-page.component.html',
  styleUrl: './phantom-stream-page.component.scss',
})
export class PhantomStreamPageComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('pageRoot') private pageRoot?: ElementRef<HTMLElement>;

  private readonly pageJsonLd = inject(PageJsonLdService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly browser = isPlatformBrowser(this.platformId);

  readonly copyLabel = $localize`:@@phantomStream.copy:Copy`;
  readonly copiedLabel = $localize`:@@phantomStream.copied:Copied`;
  readonly installCommand = INSTALL_COMMAND;
  readonly captureCodeHtml = CAPTURE_CODE_HTML;
  readonly viewerCodeHtml = VIEWER_CODE_HTML;
  readonly relayCodeHtml = RELAY_CODE_HTML;
  readonly appVersion = APP_VERSION;
  readonly footerPosts = FOOTER_POSTS;

  activeSection: PhantomSection = 'overview';
  copied: CopyTarget | null = null;
  miniSec = 59;
  tab: QuickstartTab = 'capture';

  private copyTimer?: number;
  private miniTimer?: number;
  private setupTimer?: number;
  private scrollFrame?: number;
  private sections: HTMLElement[] = [];
  private navLinks: HTMLAnchorElement[] = [];
  private removeScrollListeners: Array<() => void> = [];
  private scrollSpyReady = false;

  private readonly handleViewportChange = (): void => {
    this.queueActiveSectionUpdate();
  };

  get miniSeconds(): string {
    return String(this.miniSec).padStart(2, '0');
  }

  get codeName(): string {
    if (this.tab === 'viewer') return 'viewer.js';
    if (this.tab === 'relay') return 'relay.js';
    return 'capture.js';
  }

  get currentCodeText(): string {
    if (this.tab === 'viewer') return VIEWER_CODE_TEXT;
    if (this.tab === 'relay') return RELAY_CODE_TEXT;
    return CAPTURE_CODE_TEXT;
  }

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const t = $localize`:@@phantomStream.meta.title:PhantomStream | Live browser mirroring with the DOM`;
    const d = $localize`:@@phantomStream.meta.description:See how PhantomStream mirrors a browser tab with an initial DOM snapshot and incremental updates, and how that differs from streaming screenshots.`;
    this.applyMeta(t, d, url);
    this.injectPhantomStreamJsonLd(t, d);
    this.queueScrollSpySetup();

    if (this.browser) {
      this.miniTimer = setZoneFreeInterval(() => {
        this.miniSec = (this.miniSec + 59) % 60;
      }, 1000);
    }
  }

  ngAfterViewInit(): void {
    if (!this.browser) return;
    this.queueScrollSpySetup();
  }

  ngOnDestroy(): void {
    this.pageJsonLd.remove('phantom-stream-page');
    if (this.copyTimer !== undefined && this.browser) {
      window.clearTimeout(this.copyTimer);
      this.copyTimer = undefined;
    }
    if (this.miniTimer !== undefined && this.browser) {
      window.clearInterval(this.miniTimer);
      this.miniTimer = undefined;
    }
    if (this.setupTimer !== undefined && this.browser) {
      window.clearTimeout(this.setupTimer);
      this.setupTimer = undefined;
    }
    if (this.scrollFrame !== undefined && this.browser) {
      window.cancelAnimationFrame(this.scrollFrame);
      this.scrollFrame = undefined;
    }
    for (const remove of this.removeScrollListeners) {
      remove();
    }
    this.removeScrollListeners = [];
  }

  setTab(tab: QuickstartTab): void {
    this.tab = tab;
  }

  copyInstall(): void {
    this.copyText(INSTALL_COMMAND, 'install');
  }

  copyCurrentCode(): void {
    this.copyText(this.currentCodeText, 'code');
  }

  private copyText(text: string, target: CopyTarget): void {
    if (this.browser && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => undefined);
    }

    this.copied = target;
    if (!this.browser) return;
    if (this.copyTimer !== undefined) {
      window.clearTimeout(this.copyTimer);
    }
    this.copyTimer = window.setTimeout(() => {
      this.copied = null;
      this.copyTimer = undefined;
    }, COPY_RESET_MS);
  }

  private applyMeta(t: string, d: string, url: string): void {
    this.title.setTitle(t);
    this.meta.updateTag({ name: 'description', content: d });
    this.meta.updateTag({ property: 'og:title', content: t });
    this.meta.updateTag({ property: 'og:description', content: d });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:image', content: OG_IMAGE });
    this.meta.updateTag({ property: 'og:image:width', content: '1000' });
    this.meta.updateTag({ property: 'og:image:height', content: '1000' });
    this.meta.updateTag({ property: 'og:image:alt', content: OG_IMAGE_ALT });
    this.meta.updateTag({ property: 'og:site_name', content: SITE_NAME });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary' });
    this.meta.updateTag({ name: 'twitter:title', content: t });
    this.meta.updateTag({ name: 'twitter:description', content: d });
    this.meta.updateTag({ name: 'twitter:image', content: OG_IMAGE });
    this.meta.updateTag({ name: 'twitter:image:alt', content: OG_IMAGE_ALT });
    emitLocaleHead(this.renderer, this.doc, this.localeId, ROUTE_PATH);
  }

  private injectPhantomStreamJsonLd(title: string, description: string): void {
    const entity = {
      '@type': 'SoftwareSourceCode',
      '@id': `${HOST}/phantom-stream#phantom-stream`,
      name: 'PhantomStream',
      url: `${HOST}/phantom-stream`,
      description: $localize`:@@phantomStream.schema.description:PhantomStream is DOM-native live browser mirroring: one style-inlined snapshot, then MutationObserver diffs instead of pixels. Ships capture, renderer, relay, and transport modules as @full-self-browsing/phantom-stream.`,
      programmingLanguage: 'TypeScript',
      runtimePlatform: $localize`:@@phantomStream.schema.runtimePlatform:Browser, Node.js 18+`,
      publisher: { '@id': `${HOST}/#org` },
    };
    const page = pageSchema(this.localeId, ROUTE_PATH, title, description);
    this.pageJsonLd.set('phantom-stream-page', {
      '@context': 'https://schema.org',
      '@graph': [
        { ...page, mainEntity: { '@id': entity['@id'] } },
        { ...entity, mainEntityOfPage: { '@id': page['@id'] } },
      ],
    });
  }

  private setupScrollSpy(): void {
    if (!this.refreshScrollSpyTargets()) return;

    this.scrollSpyReady = true;
    this.installScrollListeners();
    this.queueActiveSectionUpdate();
  }

  private updateActiveSection(): void {
    this.refreshScrollSpyTargets();
    if (!this.sections.length) return;

    const probeLine = window.scrollY + SCROLL_SPY_OFFSET;
    let current = this.sections[0].id as PhantomSection;
    for (const section of this.sections) {
      if (section.offsetTop <= probeLine) {
        current = section.id as PhantomSection;
      } else {
        break;
      }
    }

    const maxScrollY = Math.max(0, this.doc.documentElement.scrollHeight - window.innerHeight);
    if (window.scrollY >= maxScrollY - 8) {
      current = this.sections[this.sections.length - 1].id as PhantomSection;
    }

    this.setActiveSection(current);
  }

  private refreshScrollSpyTargets(): boolean {
    const root = this.pageRoot?.nativeElement;
    if (!root) return false;

    this.sections = Array.from(root.querySelectorAll<HTMLElement>('section[id]'))
      .filter((section): section is HTMLElement => this.isPhantomSection(section.id));
    this.navLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('.ps-side-link, .ps-toc a'));
    return this.sections.length > 0;
  }

  private isPhantomSection(id: string): id is PhantomSection {
    return id === 'overview'
      || id === 'problem'
      || id === 'whydom'
      || id === 'architecture'
      || id === 'features'
      || id === 'security'
      || id === 'quickstart'
      || id === 'docs';
  }

  private queueScrollSpySetup(): void {
    if (!this.browser || this.scrollSpyReady) return;

    window.requestAnimationFrame(() => {
      if (!this.scrollSpyReady) {
        this.setupScrollSpy();
      }
    });

    if (this.setupTimer !== undefined) {
      window.clearTimeout(this.setupTimer);
    }
    this.setupTimer = window.setTimeout(() => {
      this.setupTimer = undefined;
      if (!this.scrollSpyReady) {
        this.setupScrollSpy();
      }
    }, 250);
  }

  private installScrollListeners(): void {
    if (!this.browser || this.removeScrollListeners.length) return;

    window.addEventListener('scroll', this.handleViewportChange, { passive: true });
    window.addEventListener('resize', this.handleViewportChange, { passive: true });
    window.addEventListener('hashchange', this.handleViewportChange);
    this.removeScrollListeners = [
      () => window.removeEventListener('scroll', this.handleViewportChange),
      () => window.removeEventListener('resize', this.handleViewportChange),
      () => window.removeEventListener('hashchange', this.handleViewportChange),
    ];
  }

  private queueActiveSectionUpdate(): void {
    if (!this.browser || this.scrollFrame !== undefined) return;

    this.scrollFrame = window.requestAnimationFrame(() => {
      this.scrollFrame = undefined;
      this.updateActiveSection();
    });
  }

  readonly sectionNav = new SectionNavigation(
    () => this.pageRoot?.nativeElement,
    (id): id is PhantomSection => this.isPhantomSection(id),
    (section) => {
      this.refreshScrollSpyTargets();
      this.setActiveSection(section);
    },
  );

  private setActiveSection(section: PhantomSection): void {
    this.activeSection = section;
    for (const link of this.navLinks) {
      const active = link.hash === `#${section}`;
      link.classList.toggle('on', active);
      if (active) {
        link.setAttribute('aria-current', 'true');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }
}

// Imported here, below every $localize call, so the line numbers messages.xlf pins do not move.
import { setZoneFreeInterval } from '../../core/zone/zone-free-interval';
