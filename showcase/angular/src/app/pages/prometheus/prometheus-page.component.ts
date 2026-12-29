import { DOCUMENT } from '@angular/common';
import { Component, LOCALE_ID, OnDestroy, OnInit, Renderer2, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';

import { pageSchema } from '../../core/seo/page-schema';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';

const ROUTE_PATH = '/prometheus';
const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const OG_IMAGE_ALT = $localize`:@@prometheus.og.imageAlt:FSB Full Self-Browsing logo`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;

@Component({
  selector: 'app-prometheus-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './prometheus-page.component.html',
  styleUrl: './prometheus-page.component.scss',
})
export class PrometheusPageComponent implements OnInit, OnDestroy {
  private readonly pageJsonLd = inject(PageJsonLdService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const t = $localize`:@@prometheus.meta.title:Prometheus | An archived native browser for AI agents`;
    const d = $localize`:@@prometheus.meta.description:Prometheus put the FSB browser runtime inside a native browser for AI agents. It is archived now, the code stays on GitHub, and the work goes on in FSB.`;
    this.applyMeta(t, d, url);
    this.pageJsonLd.set('prometheus-page', {
      '@context': 'https://schema.org',
      ...pageSchema(this.localeId, ROUTE_PATH, t, d),
    });
  }

  ngOnDestroy(): void {
    this.pageJsonLd.remove('prometheus-page');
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
}
