import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { AboutPageComponent } from '../../pages/about/about-page.component';
import { HomePageComponent } from '../../pages/home/home-page.component';
import { SupportPageComponent } from '../../pages/support/support-page.component';
import { BLOG_POSTS } from '../blog/blog-posts';
import { LOCALES, LOCALE_SUBPATHS } from '../i18n/locale-constants';
import { HOST } from './locale-seo';
import ONLINE_MIND2WEB from './online-mind2web.json';
import VIDEOS from './videos.json';

describe('marketing route metadata', () => {

  it('replaces the blog index schema with each editorial article and restores it on return', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes), { provide: LOCALE_ID, useValue: 'en' }] });
    const harness = await RouterTestingHarness.create();

    for (const post of BLOG_POSTS) {
      await harness.navigateByUrl(post.path);
      const scripts = document.head.querySelectorAll('script[data-ld]');
      expect(scripts.length).toBe(1);
      const [, schema] = JSON.parse(scripts[0].textContent!)['@graph'];
      expect(schema['@type']).toBe('BlogPosting');
      expect(schema.url).toBe(HOST + post.path);
    }

    await harness.navigateByUrl('/blog');
    const scripts = document.head.querySelectorAll('script[data-ld]');
    expect(scripts.length).toBe(1);
    const [, schema] = JSON.parse(scripts[0].textContent!)['@graph'];
    expect(schema['@type']).toBe('Blog');
    expect(schema.blogPost.map((post: { url: string }) => post.url))
      .toEqual(BLOG_POSTS.map(post => HOST + post.path));
    expect(schema.blogPost.map((post: { '@id': string }) => post['@id']))
      .toEqual(BLOG_POSTS.map(post => HOST + post.path + '#post'));
    expect(document.head.querySelector('meta[property="article:published_time"]')).toBeNull();
    const cards = harness.routeNativeElement!.querySelectorAll<HTMLAnchorElement>('.bix-card');
    expect(Array.from(cards, card => card.getAttribute('href'))).toEqual(BLOG_POSTS.map(post => post.path));
  });

  it('clears indexable route tags on legal and restores the public head when leaving', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create();
    for (const path of ['/lattice', '/phantom-stream', '/release-notes', '/prometheus', '/blog/fsb-is-mit', '/legal', '/blog']) {
      await harness.navigateByUrl(path);
      const robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
      if (path === '/legal') {
        expect(robots?.content).toBe('noindex, nofollow');
        expect(document.head.querySelector('script[data-ld], link[rel="canonical"], link[hreflang], meta[name^="twitter:"], meta[property^="article:"], meta[property="og:url"]')).toBeNull();
      } else {
        expect(robots).toBeNull();
        expect(document.head.querySelectorAll('script[data-ld]').length).toBe(1);
        expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(HOST + path);
        expect(document.head.querySelectorAll('meta[property="og:locale"]').length).toBe(1);
        expect(document.head.querySelectorAll('meta[property="og:locale:alternate"]').length).toBe(LOCALES.length - 1);
      }
    }
  });

  for (const locale of LOCALES) {
  it(`replaces localized schemas across Home → About → watch pages → Support → About (${locale})`, async () => {
    // The graph loads external scripts and is unrelated to route metadata.
    spyOn(AboutPageComponent.prototype, 'ngAfterViewInit').and.stub();
    TestBed.configureTestingModule({ providers: [{ provide: LOCALE_ID, useValue: locale }, provideRouter([
      ...routes.filter(route => route.path?.startsWith('videos/')),
      { path: '', component: HomePageComponent },
      { path: 'about', component: AboutPageComponent },
      { path: 'support', component: SupportPageComponent },
    ])] });
    const organization = document.createElement('script');
    organization.type = 'application/ld+json';
    organization.textContent = JSON.stringify({
      '@type': 'Organization', '@id': `${HOST}/#org`, name: 'FSB',
      alternateName: ['Full Self-Browsing', 'Full Self Browsing'],
    });
    document.head.appendChild(organization);
    const harness = await RouterTestingHarness.create();
    try {
      for (const [path, key] of [
        ['/', 'software-application'], ['/about', 'about-video'],
        [VIDEOS.nineAgents.path, 'watch-video'], [VIDEOS.onboarding.path, 'watch-video'],
        ['/support', 'support-faq'], ['/about', 'about-video'],
      ]) {
        await harness.navigateByUrl(path);
        const schemas = document.head.querySelectorAll('script[data-ld]');
        expect(schemas.length).withContext(path).toBe(1);
        expect(schemas[0].getAttribute('data-ld')).withContext(path).toBe(key);
        expect(document.head.contains(organization)).toBeTrue();
        expect(document.head.querySelectorAll('link[rel="canonical"]').length).toBe(1);
        expect(document.head.querySelectorAll('link[hreflang]').length).toBe(LOCALES.length + 1);
        const route = path === '/' ? '' : path;
        const prefix = LOCALE_SUBPATHS[locale];
        const url = `${HOST}${prefix ? `/${prefix}` : ''}${route}`;
        expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(url);
        expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(url);
        expect(document.head.querySelector(`link[hreflang="${locale}"]`)?.getAttribute('href')).toBe(url);
        expect(document.head.querySelector('link[hreflang="x-default"]')?.getAttribute('href')).toBe(`${HOST}${route}`);

        const schema = JSON.parse(schemas[0].textContent || '{}');
        const nodes = schema['@graph'] || [schema];
        const pageType = path === '/about' ? 'AboutPage' : path === '/support' ? 'FAQPage' : 'WebPage';
        const page = nodes.find((node: { '@type': string }) => node['@type'] === pageType);
        expect(page.url).toBe(url);
        expect(page['@id']).toBe(`${url}${path === '/support' ? '#faq' : '#webpage'}`);
        expect(page.inLanguage).toBe(locale);
        expect(page.name).toBe(document.title);
        expect(page.description).toBe(document.head.querySelector('meta[name="description"]')?.getAttribute('content'));
        const nodeIds = new Set<string>(nodes.map((node: { '@id': string }) => node['@id']));
        nodeIds.add(`${HOST}/#org`);
        expectResolvedReferences(schema, nodeIds);

        const software = nodes.find((node: { '@type': string }) => node['@type'] === 'SoftwareApplication');
        if (software) {
          expect(software.inLanguage).toBeUndefined();
          expect(path).toBe('/');
          expect(software['@id']).toBe(`${HOST}/#software`);
          expect(software.url).toBe(HOST);
          expect(page.mainEntity['@id']).toBe(software['@id']);
        }
        const datasets = nodes.filter((node: { '@type': string }) => node['@type'] === 'Dataset');
        expect(datasets.length).toBe(path === '/' ? 1 : 0);
        if (path === '/') {
          expect(datasets[0]['@id']).toBe(`${HOST}/#online-mind2web`);
          expect(datasets[0].about['@id']).toBe(software['@id']);
          expect(software.subjectOf['@id']).toBe(datasets[0]['@id']);
          expect(datasets[0].isBasedOn).toBe(ONLINE_MIND2WEB.leaderboardUrl);
          expect(datasets[0].description).toContain(`${ONLINE_MIND2WEB.fsb.passed}/${ONLINE_MIND2WEB.fsb.total}`);
        }
        const videos = nodes.filter((node: { '@type': string }) => node['@type'] === 'VideoObject');
        const watch = path.startsWith('/videos/');
        const media = path === VIDEOS.onboarding.path ? VIDEOS.onboarding : VIDEOS.nineAgents;
        expect(videos.length).toBe(path === '/about' || watch ? 1 : 0);
        expect(document.head.querySelector('meta[property="og:video"]')?.getAttribute('content'))
          .toBe(watch ? media.embedUrl : undefined);
        if (path === '/about' || watch) {
          expect(videos[0]['@id']).toBe(`${HOST}${media.path}#demo-${media.id}`);
          expect(videos[0].url).toBe(media.watchUrl);
          expect(videos[0].inLanguage).toBeUndefined();
          expect(videos[0].isPartOf['@id']).toBe(page['@id']);
          expect(page.video['@id']).toBe(videos[0]['@id']);
          expect(harness.routeNativeElement!.querySelector('iframe')!.src).toBe(media.embedUrl);
          if (watch) expect(page.mainEntity['@id']).toBe(videos[0]['@id']);
          else expect(harness.routeNativeElement!.querySelector(`#demo-${VIDEOS.trailer.id}`)?.getAttribute('href')).toBe(VIDEOS.trailer.watchUrl);
        }
        if (path === '/support') {
          const answers = Array.from(harness.routeNativeElement!.querySelectorAll('.faq-answer-inner > p'));
          expect(answers.map(answer => answer.textContent!.trim()))
            .toEqual(schema.mainEntity.map((question: { acceptedAnswer: { text: string } }) => question.acceptedAnswer.text));
          const questions = harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.faq-question');
          expect(Array.from(questions, question => question.textContent!.trim()))
            .toEqual(schema.mainEntity.map((question: { name: string }) => question.name));
          questions[0].click();
          harness.fixture.detectChanges();
          expect(questions[0].getAttribute('aria-expanded')).toBe('true');
          // One answer open at a time: opening the second closes the first.
          questions[1].click();
          harness.fixture.detectChanges();
          expect(questions[0].getAttribute('aria-expanded')).toBe('false');
          expect(questions[1].getAttribute('aria-expanded')).toBe('true');
        }
      }
    } finally {
      harness.fixture.destroy();
      organization.remove();
    }
  });
  }
});

function expectResolvedReferences(value: unknown, ids: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach(item => expectResolvedReferences(item, ids));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === '@id') expect(typeof item === 'string' && ids.has(item)).withContext(`Unresolved schema reference ${item}`).toBeTrue();
      else expectResolvedReferences(item, ids);
    }
  }
}
