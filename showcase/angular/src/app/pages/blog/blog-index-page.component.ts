import { DOCUMENT } from '@angular/common';
import { Component, LOCALE_ID, OnDestroy, OnInit, Renderer2, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';

import { BLOG_POSTS, EDITORIAL_POSTS } from '../../core/blog/blog-posts';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import { HOST, buildLocaleUrl, emitLocaleHead } from '../../core/seo/locale-seo';
import { blogBreadcrumbs, pageSchema } from '../../core/seo/page-schema';
import { PageJsonLdService } from '../../core/seo/page-json-ld.service';
import BENCH from '../blog-grok-bot-benchmark/grok-bot-benchmark-2026-11-24.json';

const ROUTE_PATH = '/blog';
const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const OG_IMAGE_ALT = $localize`:@@blog.index.og.imageAlt:FSB Full Self-Browsing logo`;
const SITE_NAME = $localize`:@@site.name:FSB - Full Self-Browsing`;
const JSON_LD_KEY = 'blog-index';

@Component({
  selector: 'app-blog-index-page',
  standalone: true,
  imports: [RouterLink, BrandMarkComponent],
  templateUrl: './blog-index-page.component.html',
  styleUrl: './blog-index-page.component.scss',
})
export class BlogIndexPageComponent implements OnInit, OnDestroy {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly renderer = inject(Renderer2);
  private readonly doc = inject(DOCUMENT);
  private readonly localeId = inject(LOCALE_ID);
  private readonly pageJsonLd = inject(PageJsonLdService);

  readonly grokName = 'Grok Bot';
  readonly view = buildIndexView(this.localeId);

  readonly cards = EDITORIAL_POSTS.map(post => ({
    path: post.path,
    icon: post.icon,
    title: post.title(),
    dek: post.dek(),
    kicker: post.kicker(),
    publishedLabel: formatDate(this.localeId, post.published),
    readMinutes: formatInt(this.localeId, post.readingMinutes),
  }));

  ngOnInit(): void {
    const url = buildLocaleUrl(this.localeId, ROUTE_PATH);
    const t = $localize`:@@blog.index.meta.title:FSB Blog | Browser automation guides and research`;
    const d = $localize`:@@blog.index.meta.description:Read FSB setup guides, browser automation research and engineering notes on MCP, real Chrome sessions, benchmarks and the project's MIT license.`;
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
    const blog = {
      '@type': 'Blog',
      '@id': `${url}#blog`,
      url,
      name: t,
      description: d,
      inLanguage: this.localeId,
      publisher: { '@id': `${HOST}/#org` },
      blogPost: BLOG_POSTS.map(post => ({
        '@type': 'BlogPosting',
        '@id': `${buildLocaleUrl(this.localeId, post.path)}#post`,
        headline: post.title(),
        datePublished: post.published,
        url: buildLocaleUrl(this.localeId, post.path),
        inLanguage: this.localeId,
      })),
    };
    const page = pageSchema(this.localeId, ROUTE_PATH, t, d);
    this.pageJsonLd.set(JSON_LD_KEY, {
      '@context': 'https://schema.org',
      '@graph': [
        { ...page, mainEntity: { '@id': blog['@id'] }, breadcrumb: blogBreadcrumbs(this.localeId, ROUTE_PATH) },
        { ...blog, mainEntityOfPage: { '@id': page['@id'] } },
      ],
    });
  }

  ngOnDestroy(): void {
    this.pageJsonLd.remove(JSON_LD_KEY);
  }
}

function formatInt(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

function formatDate(locale: string, iso: string): string {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

interface ThumbMetric {
  readonly id: 'completed' | 'time';
  readonly fsbValue: string;
  readonly nativeValue: string;
  readonly fsbWidth: string;
  readonly nativeWidth: string;
}

function formatSeconds(locale: string, value: number): string {
  const amount = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
  return $localize`:@@blog.grok.unit.seconds:${amount}:amount: s`;
}

function formatRatio(locale: string, success: number, runs: number): string {
  const done = formatInt(locale, success);
  const total = formatInt(locale, runs);
  return $localize`:@@blog.grok.unit.ratio:${done}:success:/${total}:runs:`;
}

function widthOf(value: number, axis: number): string {
  return `${Number(Math.max(0, Math.min(100, (value / axis) * 100)).toFixed(3))}%`;
}

function buildIndexView(locale: string) {
  const fsb = BENCH.arms.fsb;
  const native = BENCH.arms.native;
  const maxSeconds = Math.max(fsb.meanSeconds, native.meanSeconds);
  const thumb: ThumbMetric[] = [
    {
      id: 'time',
      fsbValue: formatSeconds(locale, fsb.meanSeconds),
      nativeValue: formatSeconds(locale, native.meanSeconds),
      fsbWidth: widthOf(fsb.meanSeconds, maxSeconds),
      nativeWidth: widthOf(native.meanSeconds, maxSeconds),
    },
    {
      id: 'completed',
      fsbValue: formatRatio(locale, fsb.success, fsb.runs),
      nativeValue: formatRatio(locale, native.success, native.runs),
      fsbWidth: widthOf(fsb.success, fsb.runs),
      nativeWidth: widthOf(native.success, native.runs),
    },
  ];
  return {
    tasksLabel: formatInt(locale, BENCH.tasks),
    trialsLabel: formatInt(locale, BENCH.trialsPerTask),
    publishedLabel: formatDate(locale, BENCH.published),
    readMinutes: formatInt(locale, BENCH.readingMinutes),
    thumb,
  };
}
