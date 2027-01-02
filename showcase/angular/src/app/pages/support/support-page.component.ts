import { Component, OnDestroy, OnInit, Renderer2, inject, DOCUMENT, LOCALE_ID } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';

import { DepthEndComponent } from '../../layout/depth/depth-end.component';
import { DepthRailComponent, type DepthRailItem } from '../../layout/depth/depth-rail.component';
import { DepthStageDirective } from '../../layout/depth/depth-stage.directive';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';

const ROUTE_PATH = '/support';
const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const OG_IMAGE_ALT = $localize`:@@support.og.imageAlt:FSB Full Self-Browsing logo`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;

// The five questions people ask first, across the extension, the MCP server, Android and
// Safari. Used by the visible page and its structured data. Everything else is for the
// site assistant, whose answers live in showcase/server/src/concierge/knowledge.
const SUPPORT_FAQ = {
  install: {
    q: $localize`:@@support.schema.faq.install.q:How do I install FSB?`,
    a: $localize`:@@support.schema.faq.install.a:On a computer, add FSB from the Chrome Web Store and its icon appears in your toolbar. On an Android phone, download FSB for Android, open the file, allow the install and turn on its accessibility service. FSB for Safari on the Mac is still being tested, so there is no download yet.`,
  },
  browsers: {
    q: $localize`:@@support.schema.faq.browsers.q:Which browsers and phones are supported?`,
    a: $localize`:@@support.schema.faq.browsers.a:Chrome 116 or later on a computer, and other Chromium browsers such as Microsoft Edge, Brave, Opera and Vivaldi. Safari on the Mac is in testing. FSB for Android needs Android 11 or later. Firefox is not supported, and there is no iPhone app.`,
  },
  mcp: {
    q: $localize`:@@support.schema.faq.connect.q:How do I connect my AI agent?`,
    a: $localize`:@@support.schema.faq.connect.a:Run npx -y fsb-mcp-server@latest install --all on your computer. It adds FSB to the agents it finds, such as Claude Code, Codex and Cursor. Restart your agent and it can use FSB. One server covers Chrome, Safari and your Android phone: to add the phone, ask your agent to pair it, then scan the code in the app. If something doesn't connect, run npx -y fsb-mcp-server@latest doctor.`,
  },
  safety: {
    q: $localize`:@@support.schema.faq.safety.q:Is FSB safe to use?`,
    a: $localize`:@@support.schema.faq.safety.a:You can watch every step and stop it at any time. Passwords and card numbers come from an encrypted vault and never reach your agent, and a saved card needs your approval. On the phone, sends, purchases and deletions wait for your tap. Only you can turn the phone's approvals off, with Bypass permissions in the app's settings. What the agent reads does go to your AI provider. The source code is open.`,
  },
  costs: {
    q: $localize`:@@support.schema.faq.costs.q:Is FSB free, and what does AI usage cost?`,
    a: $localize`:@@support.schema.faq.costs.a:FSB is free and open source under the MIT license. When you use your own API key, your chosen provider sets and bills model usage. Agent CLI mode uses your existing agent setup; MCP mode uses the calling agent's model. Local models through LM Studio do not require a hosted-provider API key.`,
  },
} as const;

@Component({
  selector: 'app-support-page',
  standalone: true,
  imports: [RouterLink, DepthStageDirective, DepthRailComponent, DepthEndComponent],
  templateUrl: './support-page.component.html',
  styleUrl: './support-page.component.scss',
})
export class SupportPageComponent implements OnInit, OnDestroy {
  private readonly pageJsonLd = inject(PageJsonLdService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);

  readonly faqs = Object.entries(SUPPORT_FAQ).map(([id, answer]) => ({ id, ...answer }));
  readonly resourceNames = { store: 'Chrome Web Store', android: 'FSB for Android' };
  openFaq: string | null = null;

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    // Marked via $localize so per-locale builds emit translated strings; embedded brand
    // tokens (FSB, MCP, GitHub, Chrome) are preserved verbatim by translators per
    // DO-NOT-TRANSLATE.md.
    const t = $localize`:@@support.meta.title:FSB Support | Chrome setup and MCP troubleshooting`;
    const d = $localize`:@@support.meta.description:Find answers about installing FSB, connecting an MCP client, choosing a model provider, managing costs and resolving common setup problems.`;
    this.applyMeta(t, d, url);
    this.injectSupportFaqJsonLd();
  }

  ngOnDestroy(): void {
    this.pageJsonLd.remove('support-faq');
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

  private injectSupportFaqJsonLd(): void {
    const payload = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${buildLocaleUrl(this.localeId, ROUTE_PATH)}#faq`,
      url: buildLocaleUrl(this.localeId, ROUTE_PATH),
      inLanguage: this.localeId,
      name: this.title.getTitle(),
      description: this.meta.getTag('name="description"')?.content,
      publisher: { '@id': `${HOST}/#org` },
      mainEntity: Object.values(SUPPORT_FAQ).map((qa) => ({
        '@type': 'Question',
        name: qa.q,
        acceptedAnswer: { '@type': 'Answer', text: qa.a },
      })),
    };
    this.pageJsonLd.set('support-faq', payload);
  }

  toggleFaq(id: string): void {
    // One answer open at a time: opening one closes the one that was open.
    this.openFaq = this.openFaq === id ? null : id;
  }

  readonly rail: readonly DepthRailItem[] = SUPPORT_RAIL_LABELS.map((label, layer) => ({ label, layer }));
  readonly railLabel = SUPPORT_RAIL_ARIA;
}

/* Depth page: the planes of this page in order. */
const SUPPORT_RAIL_ARIA = $localize`:@@support.depth.rail.aria:FSB support sections`;
const SUPPORT_RAIL_LABELS: readonly string[] = [
  $localize`:@@support.depth.rail.support:Support`,
  $localize`:@@support.depth.rail.troubleshooting:Troubleshooting`,
  $localize`:@@support.depth.rail.contact:Contact`,
  $localize`:@@depth.rail.index:Index`,
];
