import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  Renderer2,
  ViewChild,
  inject,
  DOCUMENT,
  LOCALE_ID,
} from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import TESTED_SITES from '../../../../../js/tested-sites.json';

import { DepthEndComponent } from '../../layout/depth/depth-end.component';
import { DepthRailComponent, type DepthRailItem } from '../../layout/depth/depth-rail.component';
import { DepthStageDirective } from '../../layout/depth/depth-stage.directive';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import TRAILER_VIDEO from '../../core/seo/trailer-video.json';
import { ThemeService } from '../../core/theme.service';

const ROUTE_PATH = '/about';
const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const OG_IMAGE_ALT = $localize`:@@about.og.imageAlt:FSB Full Self-Browsing logo`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;
const YOUTUBE_CHANNEL = 'https://www.youtube.com/@parzival5707';

const KNOWLEDGE_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  'E-Commerce & Shopping': $localize`:@@about.memory.category.ecommerce:E-Commerce & Shopping`,
  'Finance & Trading': $localize`:@@about.memory.category.finance:Finance & Trading`,
  'Travel & Booking': $localize`:@@about.memory.category.travel:Travel & Booking`,
  'Email Platforms': $localize`:@@about.memory.category.email:Email Platforms`,
  'Coding Platforms': $localize`:@@about.memory.category.coding:Coding Platforms`,
  'Career & Job Search': $localize`:@@about.memory.category.career:Career & Job Search`,
  Media: $localize`:@@about.memory.category.media:Media`,
  Reference: $localize`:@@about.memory.category.reference:Reference`,
  Sports: $localize`:@@about.memory.category.sports:Sports`,
  Utilities: $localize`:@@about.memory.category.utilities:Utilities`,
  Education: $localize`:@@about.coverage.education:Education`,
  Health: $localize`:@@about.coverage.health:Health`,
  Housing: $localize`:@@about.coverage.housing:Housing`,
};

const KNOWLEDGE_GRAPH_COPY = {
  siteCount: (count: number) => count === 1
    ? $localize`:@@about.memory.graph.siteCountOne:${count}:count: site`
    : $localize`:@@about.memory.graph.siteCount:${count}:count: sites`,
  benchmarkTasks: $localize`:@@about.coverage.completed:Benchmark tasks completed`,
  session: $localize`:@@about.coverage.session:Recorded session`,
  readThread: $localize`:@@about.coverage.readThread:Read an existing email conversation.`,
  readListing: $localize`:@@about.coverage.readListing:Read a listing.`,
  readHotel: $localize`:@@about.coverage.readHotel:Read hotel details.`,
  readRate: $localize`:@@about.coverage.readRate:Read a room rate.`,
  readResults: $localize`:@@about.coverage.readResults:Read search results.`,
  readReference: $localize`:@@about.coverage.readReference:Read reference material.`,
  inspectForm: $localize`:@@about.coverage.inspectForm:Inspect form fields.`,
  inspectControls: $localize`:@@about.coverage.inspectControls:Inspect page controls.`,
  inspectExample: $localize`:@@about.coverage.inspectExample:Inspect an interactive example.`,
  inspectEditor: $localize`:@@about.coverage.inspectEditor:Read the contents of an editor.`,
  readValue: $localize`:@@about.coverage.readValue:Read a calculated result.`,
  inspectModel: $localize`:@@about.coverage.inspectModel:Inspect a 3D model.`,
};

interface KnowledgeGraphApi {
  render(container: HTMLElement, options?: { detailLevel?: GraphDetail; siteList?: HTMLDataListElement; evidenceOutput?: HTMLElement }): void;
  destroy(container: HTMLElement): void;
  setDetailLevel(level: GraphDetail): void;
  highlight(query: string): void;
  pause?(): void;
  resume?(): void;
}

interface FsbKnowledgeWindow extends Window {
  FSB_TESTED_SITES?: typeof TESTED_SITES;
  __FSB_CATEGORY_LABELS?: Readonly<Record<string, string>>;
  __FSB_GRAPH_COPY?: typeof KNOWLEDGE_GRAPH_COPY;
  KnowledgeGraph?: KnowledgeGraphApi;
}

type GraphDetail = 'simple' | 'full';

let knowledgeGraphLoadPromise: Promise<void> | null = null;

@Component({
  selector: 'app-about-page',
  standalone: true,
  imports: [DepthStageDirective, DepthRailComponent, DepthEndComponent],
  templateUrl: './about-page.component.html',
  styleUrl: './about-page.component.scss',
})
export class AboutPageComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('graphHost') private graphHost?: ElementRef<HTMLElement>;

  @ViewChild('siteList') private siteList?: ElementRef<HTMLDataListElement>;
  @ViewChild('evidenceOutput') private evidenceOutput?: ElementRef<HTMLElement>;

  private readonly pageJsonLd = inject(PageJsonLdService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);
  private readonly themeService = inject(ThemeService);
  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly categories = TESTED_SITES.map(group => ({
    ...group, name: KNOWLEDGE_CATEGORY_LABELS[group.name] || group.name, count: group.sites.length,
  }));
  graphDetail: GraphDetail = 'simple';
  private graphQuery = '';
  readonly memoryStats = [
    { value: this.categories.reduce((total, group) => total + group.count, 0), label: $localize`:@@about.memory.stats.sites:Sites` },
    { value: this.categories.length, label: $localize`:@@about.memory.stats.categories:Categories` },
    { value: TESTED_SITES.reduce((total, group) => total + group.sites.reduce(
        (sum, site) => sum + ('passed' in site ? (site.passed ?? 0) : 0), 0), 0), label: KNOWLEDGE_GRAPH_COPY.benchmarkTasks },
  ];

  formatStatValue(value: number): string {
    try {
      return new Intl.NumberFormat(this.localeId).format(value);
    } catch {
      return String(value);
    }
  }

  get graphTheme(): 'dark' | 'light' {
    return this.themeService.isDark() ? 'dark' : 'light';
  }

  readonly trailerName = $localize`:@@about.schema.trailer.name:FSB Demo: AI Browser Automation in Chrome`;
  readonly trailerDescription = $localize`:@@about.schema.trailer.description:Watch the 33-second Full Self-Browsing trailer. FSB is an open-source Chrome extension for natural-language browser automation and a real browser connection for AI agents through MCP.`;
  readonly trailerWatchUrl = TRAILER_VIDEO.watchUrl;

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    // Title and description carry user-facing copy (browser tab + meta description / social cards).
    // Marked via $localize so per-locale builds emit translated strings; embedded brand tokens
    // (FSB, MCP) are listed in DO-NOT-TRANSLATE.md for translators.
    const t = $localize`:@@about.meta.title:About FSB | Browser demo, tested sites and actions`;
    const d = $localize`:@@about.meta.description:Watch FSB work in Chrome, explore sites where it has completed tasks, and see which browser actions an AI agent can use through MCP.`;
    this.applyMeta(t, d, url);
    this.injectTrailerVideoJsonLd();
  }

  ngAfterViewInit(): void {
    void this.initMemoryGraph();
    this.armVideoShield();
  }

  ngOnDestroy(): void {
    this.motionPreference?.removeEventListener('change', this.onMotionChange);
    this.pageJsonLd.remove('about-trailer-video');
    this.destroyMemoryGraph();
    this.disarmVideoShield?.();
  }

  setGraphDetail(detail: GraphDetail): void {
    this.graphDetail = detail;
    this.getKnowledgeGraph()?.setDetailLevel(detail);
  }

  onGraphSearch(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    this.graphQuery = input?.value ?? '';
    this.getKnowledgeGraph()?.highlight(this.graphQuery);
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

  private injectTrailerVideoJsonLd(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const videoId = `${HOST}/about#demo-${TRAILER_VIDEO.id}`;
    const payload = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'AboutPage',
          '@id': `${url}#webpage`,
          url,
          inLanguage: this.localeId,
          name: this.title.getTitle(),
          description: this.meta.getTag('name="description"')?.content,
          video: { '@id': videoId },
          publisher: { '@id': `${HOST}/#org` },
        },
        {
          '@type': 'VideoObject',
          '@id': videoId,
          name: this.trailerName,
          alternateName: TRAILER_VIDEO.originalTitle,
          description: this.trailerDescription,
          url: TRAILER_VIDEO.watchUrl,
          embedUrl: TRAILER_VIDEO.embedUrl,
          thumbnailUrl: TRAILER_VIDEO.thumbnailUrl,
          uploadDate: TRAILER_VIDEO.uploadDate,
          duration: TRAILER_VIDEO.duration,
          isPartOf: { '@id': `${url}#webpage` },
          publisher: { '@id': `${HOST}/#org` },
          author: { '@type': 'Person', name: 'Parzival', url: YOUTUBE_CHANNEL },
        },
      ],
    };
    this.pageJsonLd.set('about-trailer-video', payload);
  }

  private async initMemoryGraph(): Promise<void> {
    if (typeof window === 'undefined') return;
    const host = this.graphHost?.nativeElement;
    if (!host) return;

    try {
      await this.loadKnowledgeGraphScripts();
      const win = window as FsbKnowledgeWindow;
      win.__FSB_CATEGORY_LABELS = KNOWLEDGE_CATEGORY_LABELS;
      win.FSB_TESTED_SITES = TESTED_SITES;
      win.__FSB_GRAPH_COPY = KNOWLEDGE_GRAPH_COPY;
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      const currentHost = this.graphHost?.nativeElement;
      if (!currentHost?.isConnected) return;
      this.zone.runOutsideAngular(() => {
        win.KnowledgeGraph?.render(currentHost, {
          detailLevel: this.graphDetail,
          siteList: this.siteList?.nativeElement,
          evidenceOutput: this.evidenceOutput?.nativeElement,
        });
        if (this.graphQuery) win.KnowledgeGraph?.highlight(this.graphQuery);
        this.motionPreference = win.matchMedia('(prefers-reduced-motion: reduce)');
        this.motionPreference.addEventListener('change', this.onMotionChange);
        this.graphRunning = true;
        this.syncGraphMotion();
      });
    } catch (error) {
      console.warn('Tested sites graph render failed:', error);
    }
  }

  private destroyMemoryGraph(): void {
    if (typeof window === 'undefined') return;
    const host = this.graphHost?.nativeElement;
    if (!host) return;
    this.getKnowledgeGraph()?.destroy(host);
  }

  private loadKnowledgeGraphScripts(): Promise<void> {
    if (!knowledgeGraphLoadPromise) {
      knowledgeGraphLoadPromise = this.loadScript('/assets/knowledge-graph.js', 'fsb-knowledge-graph');
    }
    return knowledgeGraphLoadPromise;
  }

  private loadScript(src: string, id: string): Promise<void> {
    if (this.doc.getElementById(id)) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const script = this.renderer.createElement('script') as HTMLScriptElement;
      script.id = id;
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Unable to load ${src}`));
      this.renderer.appendChild(this.doc.body, script);
    });
  }

  private getKnowledgeGraph(): KnowledgeGraphApi | undefined {
    if (typeof window === 'undefined') return undefined;
    return (window as FsbKnowledgeWindow).KnowledgeGraph;
  }

  /* Depth page wiring. The memory graph is drawn once the page mounts but only
     animates while its plane is the one in view. */
  readonly rail: readonly DepthRailItem[] = ABOUT_RAIL_LABELS.map((label, layer) => ({ label, layer }));
  readonly railLabel = ABOUT_RAIL_ARIA;
  private activePlane = 0;
  private graphRunning = false;
  private motionPreference?: MediaQueryList;
  private readonly onMotionChange = () => this.syncGraphMotion();
  private disarmVideoShield?: () => void;

  onDepthActive(index: number): void {
    this.activePlane = index;
    this.syncGraphMotion();
  }

  private syncGraphMotion(): void {
    const graph = this.getKnowledgeGraph();
    if (!graph || !this.graphHost) return;
    const want = this.activePlane === GRAPH_PLANE && !this.motionPreference?.matches;
    if (want === this.graphRunning) return;
    this.graphRunning = want;
    this.zone.runOutsideAngular(() => (want ? graph.resume?.() : graph.pause?.()));
  }

  /* A cross-origin player swallows wheel and touch gestures, so scrolling over the
     trailer would never reach the depth engine. A transparent shield sits on the
     player and lets clicks through only once the pointer has settled on it (or
     after a first tap), and comes back when the pointer leaves. */
  private armVideoShield(): void {
    const frame = this.host.nativeElement.querySelector<HTMLElement>('.video-frame');
    const shield = frame?.querySelector<HTMLElement>('.video-shield');
    const win = this.doc.defaultView;
    if (!frame || !shield || !win) return;
    let dwell = 0;
    const lower = (): void => {
      win.clearTimeout(dwell);
      shield.classList.add('is-lowered');
    };
    const raise = (): void => {
      win.clearTimeout(dwell);
      shield.classList.remove('is-lowered');
    };
    const settle = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return;
      win.clearTimeout(dwell);
      dwell = win.setTimeout(lower, SHIELD_DWELL_MS);
    };
    const hold = (): void => win.clearTimeout(dwell);
    this.zone.runOutsideAngular(() => {
      shield.addEventListener('pointermove', settle, { passive: true });
      shield.addEventListener('wheel', hold, { passive: true });
      shield.addEventListener('click', lower);
      frame.addEventListener('mouseleave', raise);
    });
    this.disarmVideoShield = () => {
      win.clearTimeout(dwell);
      shield.removeEventListener('pointermove', settle);
      shield.removeEventListener('wheel', hold);
      shield.removeEventListener('click', lower);
      frame.removeEventListener('mouseleave', raise);
    };
  }
}

/* Depth page: the planes of this page in order. The memory graph sits on the
   fourth; the trailer shield waits this long for the pointer to settle. */
const GRAPH_PLANE = 3;
const SHIELD_DWELL_MS = 450;
const ABOUT_RAIL_ARIA = $localize`:@@about.depth.rail.aria:About FSB sections`;
const ABOUT_RAIL_LABELS: readonly string[] = [
  $localize`:@@depth.rail.intro:Intro`,
  $localize`:@@about.depth.rail.demo:Demo`,
  $localize`:@@about.coverage.sitesTitle:Tested sites`,
  $localize`:@@about.depth.rail.siteGraph:Site graph`,
  $localize`:@@about.depth.rail.actionLibrary:Action library`,
  $localize`:@@about.depth.rail.moreActions:More actions`,
  $localize`:@@depth.rail.index:Index`,
];
