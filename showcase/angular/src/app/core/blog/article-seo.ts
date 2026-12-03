import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, Renderer2, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

import { HOST, buildLocaleUrl, emitLocaleHead } from '../seo/locale-seo';
import { blogBreadcrumbs, pageSchema } from '../seo/page-schema';
import { articleSearchMetadata } from './article-search-metadata';
import { PageJsonLdService } from '../seo/page-json-ld.service';

const OG_IMAGE = `${HOST}/assets/fsb_logo_dark.png`;
const PUBLISHED_TAG = 'article:published_time';

export interface ArticleDetails {
  readonly path: string;
  readonly headline: string;
  readonly category: string;
  readonly sections: ReadonlyArray<{ id: string; label?: string }>;
  readonly description: string;
  readonly published: string;
  readonly readingMinutes: number;
  readonly primarySource: string;
}

export function blogPostingJsonLd(article: ArticleDetails, locale: string) {
  const url = buildLocaleUrl(locale, article.path);
  return {
    '@type': 'BlogPosting',
    '@id': `${url}#post`,
    url,
    headline: article.headline,
    articleSection: article.category,
    description: article.description,
    datePublished: article.published,
    timeRequired: `PT${article.readingMinutes}M`,
    inLanguage: locale,
    image: OG_IMAGE,
    author: { '@type': 'Organization', name: 'FSB', '@id': `${HOST}/#org` },
    publisher: { '@id': `${HOST}/#org` },
    isBasedOn: article.primarySource,
    isPartOf: { '@id': `${buildLocaleUrl(locale, '/blog')}#blog` },
    mainEntityOfPage: { '@id': `${url}#webpage` },
    hasPart: article.sections.map(section => ({
      '@type': 'WebPageElement',
      url: `${url}#${section.id}`,
      name: section.label,
    })),
  };
}

export function applyArticleHead(article: ArticleDetails, locale: string): void {
  const meta = inject(Meta);
  const title = inject(Title);
  const renderer = inject(Renderer2);
  const doc = inject(DOCUMENT);
  const jsonLd = inject(PageJsonLdService);
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const post = blogPostingJsonLd(article, locale);
  const imageAlt = $localize`:@@blog.grok.og.imageAlt:FSB Full Self-Browsing logo`;
  const siteName = $localize`:@@site.name:FSB - Full Self-Browsing`;

  const search = articleSearchMetadata(article.path);
  title.setTitle(search.title);
  const properties = {
    'og:title': search.title,
    'og:description': search.description,
    'og:url': post.url,
    'og:type': 'article',
    [PUBLISHED_TAG]: article.published,
    'og:image': OG_IMAGE,
    'og:image:width': '1000',
    'og:image:height': '1000',
    'og:image:alt': imageAlt,
    'og:site_name': siteName,
  };
  const names = {
    description: search.description,
    'twitter:card': 'summary',
    'twitter:title': search.title,
    'twitter:description': search.description,
    'twitter:image': OG_IMAGE,
    'twitter:image:alt': imageAlt,
  };
  for (const [property, content] of Object.entries(properties)) meta.updateTag({ property, content });
  for (const [name, content] of Object.entries(names)) meta.updateTag({ name, content });

  emitLocaleHead(renderer, doc, locale, article.path);
  const page = pageSchema(locale, article.path, search.title, search.description);
  jsonLd.set(article.path, {
    '@context': 'https://schema.org',
    '@graph': [
      { ...page, mainEntity: { '@id': post['@id'] }, breadcrumb: blogBreadcrumbs(locale, article.path, article.headline) },
      post,
    ],
  });
  inject(DestroyRef).onDestroy(() => {
    if (browser) removeArticleHead(meta, jsonLd, article.path);
  });
}

function removeArticleHead(meta: Meta, jsonLd: PageJsonLdService, key: string): void {
  meta.removeTag(`property="${PUBLISHED_TAG}"`);
  jsonLd.remove(key);
}
