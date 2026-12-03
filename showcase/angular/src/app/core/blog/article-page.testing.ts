import { LOCALE_ID, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';

import { buildLocaleUrl } from '../seo/locale-seo';
import { articleSearchMetadata } from './article-search-metadata';
import { ArticlePage } from './article-page';

export function testEditorialArticle(component: Type<{ article: ArticlePage }>): void {
  describe(component.name, () => {
    it('links every localized rail entry to its section and emits one matching article schema', () => {
      const locale = 'de';
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: LOCALE_ID, useValue: locale }] });
      const fixture = TestBed.createComponent(component);
      fixture.detectChanges();
      const page = fixture.componentInstance.article;
      const root: HTMLElement = fixture.nativeElement;
      const url = buildLocaleUrl(locale, page.post.path);
      const links = root.querySelectorAll<HTMLAnchorElement>('.ba-toc a');
      expect(Array.from(links, link => link.getAttribute('href')))
        .toEqual(page.sections.map(section => `${new URL(url).pathname}#${section.id}`));
      expect(Array.from(root.querySelectorAll('.ba-section'), section => section.id))
        .toEqual(page.sections.map(section => section.id));

      const title = root.querySelector('h1')?.textContent?.trim();
      const search = articleSearchMetadata(page.post.path);
      expect(TestBed.inject(Title).getTitle()).toBe(search.title);
      const scripts = document.head.querySelectorAll('script[data-ld]');
      expect(scripts.length).toBe(1);
      const [webPage, payload] = JSON.parse(scripts[0].textContent!)['@graph'];
      expect(webPage.description).toBe(search.description);
      expect(webPage.mainEntity['@id']).toBe(payload['@id']);
      expect(webPage.breadcrumb.itemListElement.map((item: { item: string }) => item.item))
        .toEqual([buildLocaleUrl(locale, ''), buildLocaleUrl(locale, '/blog'), url]);
      expect(payload.hasPart.map((part: { url: string }) => part.url)).toEqual(page.sections.map(section => `${url}#${section.id}`));
      expect(payload).toEqual(jasmine.objectContaining({
        '@type': 'BlogPosting',
        '@id': `${url}#post`,
        headline: title,
        inLanguage: locale,
        isBasedOn: page.post.primarySource,
        isPartOf: { '@id': `${buildLocaleUrl(locale, '/blog')}#blog` },
        datePublished: page.post.published,
        articleSection: page.kicker,
      }));
      expect(document.head.querySelector('meta[property="article:published_time"]')?.getAttribute('content'))
        .toBe(page.post.published);

      const external = root.querySelectorAll<HTMLAnchorElement>('a[href^="https://"]');
      expect(external.length).toBeGreaterThan(0);
      external.forEach(link => {
        expect(link.target).withContext(link.href).toBe('_blank');
        expect(link.relList.contains('noopener')).withContext(link.href).toBeTrue();
      });
      expect(root.textContent).not.toMatch(/assisted|zero vision|\d+ (?:MCP )?tools\b/i);

      fixture.destroy();
      expect(document.head.querySelector('script[data-ld]')).toBeNull();
      expect(document.head.querySelector('meta[property="article:published_time"]')).toBeNull();
    });
  });
}
