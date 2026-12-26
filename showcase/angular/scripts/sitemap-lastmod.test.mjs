import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  computeRouteHashes,
  hashRouteContent,
  isContentFile,
  parseCatalogUnits,
  parseRoutePageDirs,
  resolveLastmods,
  unitsForFiles,
} from './sitemap-lastmod.mjs';

const TODAY = '2026-12-01';
const ABOUT_HTML = 'src/app/pages/about/about-page.component.html';
const ABOUT_TS = 'src/app/pages/about/about-page.component.ts';
const HOME_HTML = 'src/app/pages/home/home-page.component.html';

const ROUTES_SOURCE = `
export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home-page.component').then(m => m.HomePageComponent), data: { depth: 'home' } },
  { path: 'about', loadComponent: () => import('./pages/about/about-page.component').then(m => m.AboutPageComponent) },
  { path: 'release-notes', title: 'Release notes', loadComponent: () => import("./pages/release-notes/release-notes-page.component").then(m => m.ReleaseNotesPageComponent) },
  { path: '**', redirectTo: '' },
];`;

function unit(id, target, locations) {
  const groups = locations.map(([file, line]) => `
        <context-group purpose="location">
          <context context-type="sourcefile">${file}</context>
          <context context-type="linenumber">${line}</context>
        </context-group>`).join('');
  return `
      <trans-unit id="${id}" datatype="html">
        <source>English ${id}</source>
        <target state="translated">${target}</target>${groups}
      </trans-unit>`;
}

function catalog({ aboutTitle = 'Über FSB', aboutLine = '12', homeTitle = 'Start' } = {}) {
  return `<?xml version="1.0" encoding="UTF-8" ?>
<xliff version="1.2"><file><body>${[
    unit('about.title', aboutTitle, [[ABOUT_HTML, aboutLine]]),
    unit('site.name', 'FSB <x id="INTERPOLATION"/>', [[HOME_HTML, '3'], [ABOUT_TS, '29']]),
    unit('home.title', homeTitle, [[HOME_HTML, '7,8']]),
  ].join('')}
    </body></file></xliff>`;
}

function aboutHash({ html = '<h1 i18n="@@about.title">About FSB</h1>\n', de = catalog() } = {}) {
  const files = [
    { path: ABOUT_HTML, content: html },
    { path: ABOUT_TS, content: 'export class AboutPageComponent {}\n' },
  ];
  return hashRouteContent({
    files,
    unitsByLocale: [{ locale: 'de', units: unitsForFiles(parseCatalogUnits(de), files.map((file) => file.path)) }],
  });
}

function decide(hash, committed) {
  return resolveLastmods({ routePaths: ['/about'], hashes: { '/about': hash }, committed, today: TODAY });
}

test('routes map to the page directories their lazy imports name', () => {
  const pageDirs = parseRoutePageDirs(ROUTES_SOURCE);
  assert.deepEqual([...pageDirs], [['/', 'home'], ['/about', 'about'], ['/release-notes', 'release-notes']]);
});

test('templates and component sources are content; styles and specs are not', () => {
  assert.ok(isContentFile('about-page.component.html'));
  assert.ok(isContentFile('privacy-page.component.ts'));
  assert.ok(!isContentFile('about-page.component.scss'));
  assert.ok(!isContentFile('about-page.component.spec.ts'));
});

test('a route takes the units extracted from its files, wherever else they are also used', () => {
  const units = unitsForFiles(parseCatalogUnits(catalog()), [ABOUT_HTML, ABOUT_TS]);
  assert.deepEqual(units.map((entry) => entry.id), ['about.title', 'site.name']);
  assert.equal(units[1].target, 'FSB <x id="INTERPOLATION"/>');
});

test('unchanged content keeps the committed date', () => {
  const hash = aboutHash();
  const { entries, stale } = decide(hash, { '/about': { hash, lastmod: '2026-10-22' } });
  assert.deepEqual(entries, { '/about': { hash, lastmod: '2026-10-22' } });
  assert.deepEqual(stale, []);
});

test('a changed template moves the date to today', () => {
  const committed = { '/about': { hash: aboutHash(), lastmod: '2026-10-22' } };
  const hash = aboutHash({ html: '<h1 i18n="@@about.title">About the FSB project</h1>\n' });
  const { entries, stale } = decide(hash, committed);
  assert.deepEqual(entries, { '/about': { hash, lastmod: TODAY } });
  assert.deepEqual(stale, [{ route: '/about', reason: 'content changed since 2026-10-22' }]);
});

test('a changed translation of the route moves the date to today', () => {
  const committed = { '/about': { hash: aboutHash(), lastmod: '2026-10-22' } };
  const { entries, stale } = decide(aboutHash({ de: catalog({ aboutTitle: 'Über das FSB-Projekt' }) }), committed);
  assert.equal(entries['/about'].lastmod, TODAY);
  assert.equal(stale.length, 1);
});

test('a catalog whose units only moved to other lines leaves the hash alone', () => {
  assert.equal(aboutHash({ de: catalog({ aboutLine: '480,481' }) }), aboutHash());
  const reordered = catalog().replace(/(\s*<trans-unit id="about\.title"[\s\S]*?<\/trans-unit>)([\s\S]*)(\s*<\/body>)/, '$2$1$3');
  assert.notEqual(reordered, catalog());
  assert.equal(aboutHash({ de: reordered }), aboutHash());
});

test('another page changing its translation leaves the hash alone', () => {
  assert.equal(aboutHash({ de: catalog({ homeTitle: 'Startseite' }) }), aboutHash());
});

test('a route with no committed entry is dated today', () => {
  const hash = aboutHash();
  const { entries, stale } = decide(hash, {});
  assert.deepEqual(entries, { '/about': { hash, lastmod: TODAY } });
  assert.deepEqual(stale, [{ route: '/about', reason: 'no entry' }]);
});

test('malformed and leftover entries are reported rather than trusted', () => {
  const hash = aboutHash();
  const { entries, stale } = decide(hash, {
    '/about': { hash, lastmod: 'yesterday' },
    '/retired': { hash: 'abc', lastmod: '2026-01-01' },
  });
  assert.deepEqual(entries, { '/about': { hash, lastmod: TODAY } });
  assert.deepEqual(stale, [
    { route: '/about', reason: 'malformed entry' },
    { route: '/retired', reason: 'not a sitemap route' },
  ]);
});

test('the same text under a different file, locale or unit id hashes differently', () => {
  const base = { files: [{ path: 'a.html', content: 'x' }], unitsByLocale: [{ locale: 'de', units: [{ id: 'u', target: 't' }] }] };
  const variants = [
    { ...base, files: [{ path: 'b.html', content: 'x' }] },
    { ...base, unitsByLocale: [{ locale: 'es', units: [{ id: 'u', target: 't' }] }] },
    { ...base, unitsByLocale: [{ locale: 'de', units: [{ id: 'v', target: 't' }] }] },
    { ...base, unitsByLocale: [{ locale: 'de', units: [] }] },
  ];
  const hashes = new Set([base, ...variants].map(hashRouteContent));
  assert.equal(hashes.size, variants.length + 1);
  assert.match(hashRouteContent(base), /^[0-9a-f]{64}$/);
});

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'sitemap-lastmod-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const PROJECT = {
  'src/app/app.routes.ts': ROUTES_SOURCE,
  'src/locale/messages.de.xlf': catalog(),
  'src/locale/messages.xlf': catalog(),
  [ABOUT_HTML]: '<h1 i18n="@@about.title">About FSB</h1>\n',
  [ABOUT_TS]: 'export class AboutPageComponent {}\n',
  'src/app/pages/about/about-page.component.scss': 'h1 { color: red; }\n',
  'src/app/pages/about/about-page.component.spec.ts': 'it("works", () => {});\n',
  [HOME_HTML]: '<h1 i18n="@@home.title">Home</h1>\n',
};

test('a project on disk hashes like its content, ignoring styles and specs', (t) => {
  const root = project(PROJECT);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = { angularRoot: root, routePaths: ['/', '/about'], locales: ['de'] };
  const hashes = computeRouteHashes(options);
  assert.equal(hashes['/about'], aboutHash());
  assert.notEqual(hashes['/'], hashes['/about']);

  writeFileSync(join(root, 'src/app/pages/about/about-page.component.scss'), 'h1 { color: blue; }\n');
  writeFileSync(join(root, 'src/app/pages/about/about-page.component.spec.ts'), 'it("still works", () => {});\n');
  assert.deepEqual(computeRouteHashes(options), hashes);

  // A sub-component template in the page directory is part of the page.
  writeFileSync(join(root, 'src/app/pages/about/about-history.component.html'), '<p>History</p>\n');
  const withSubComponent = computeRouteHashes(options);
  assert.notEqual(withSubComponent['/about'], hashes['/about']);
  assert.equal(withSubComponent['/'], hashes['/']);
});

test('a route without a page directory fails the build instead of going undated', (t) => {
  const root = project(PROJECT);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(
    () => computeRouteHashes({ angularRoot: root, routePaths: ['/pricing'], locales: ['de'] }),
    /\/pricing has no lazy page import/,
  );
  assert.throws(
    () => computeRouteHashes({ angularRoot: root, routePaths: ['/release-notes'], locales: ['de'] }),
    /\/release-notes maps to src\/app\/pages\/release-notes, which is not a directory/,
  );
});

test('blog dates follow article copy, its translations and the datasets each route imports', (t) => {
  const index = 'src/app/pages/blog/index.ts';
  const post = 'src/app/pages/blog-first/first.post.ts';
  const data = 'src/app/pages/blog-first/results.json';
  const benchmark = 'src/app/pages/blog-second/benchmark.json';
  const registry = 'src/app/core/blog/blog-posts.ts';
  const translation = target => '<xliff>' + unit('first.title', target, [[post, '2']]) + '</xliff>';
  const root = project({
    'src/app/app.routes.ts': ROUTES_SOURCE + `
      { path: 'blog', loadComponent: () => import('./pages/blog/index') },
      { path: 'blog/first', loadComponent: () => import('./pages/blog-first/page') },
      { path: 'blog/second', loadComponent: () => import('./pages/blog-second/page') }`,
    [index]: "import { posts } from '../../core/blog/blog-posts';\nimport chart from '../blog-second/benchmark.json';",
    [registry]: "import { first } from '../../pages/blog-first/first.post';",
    [post]: "import data from './results.json';\nexport const title = 'First';",
    [data]: '{"published":"2026-11-05","bodyFact":1}',
    'src/app/pages/blog-first/page.ts': "import { first } from './first.post';",
    [benchmark]: '{"passed":1}',
    'src/app/pages/blog-second/page.ts': "import chart from './benchmark.json';",
    'src/locale/messages.de.xlf': translation('Erster'),
    'src/locale/messages.xlf': translation('First'),
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const read = () => computeRouteHashes({ angularRoot: root, routePaths: ['/blog', '/blog/first', '/blog/second'], locales: ['de'] });
  let before = read();
  for (const [file, content] of [
    [post, "import data from './results.json';\nexport const title = 'First article';"],
    ['src/locale/messages.de.xlf', translation('Erster Artikel')],
    [data, '{"published":"2026-11-06","bodyFact":1}'],
  ]) {
    writeFileSync(join(root, file), content);
    const after = read();
    assert.deepEqual(Object.keys(after).filter(route => after[route] !== before[route]), ['/blog', '/blog/first'], file);
    before = after;
  }
  writeFileSync(join(root, data), '{"published":"2026-11-06","bodyFact":2}');
  const after = read();
  assert.deepEqual(Object.keys(after).filter(route => after[route] !== before[route]), ['/blog/first']);

  writeFileSync(join(root, benchmark), '{"passed":2}');
  const withBenchmark = read();
  assert.deepEqual(Object.keys(after).filter(route => withBenchmark[route] !== after[route]), ['/blog', '/blog/second']);
});

test('an article metadata change updates only the corresponding article date', (t) => {
  const shared = 'src/app/core/blog/article-search-metadata.ts';
  const catalog = (mit, chrome) => '<xliff>' +
    unit('blog.mit.meta.title', mit, [[shared, '1']]) +
    unit('blog.chrome.meta.title', chrome, [[shared, '2']]) + '</xliff>';
  const english = catalog('MIT', 'Chrome');
  const german = catalog('Lizenz', 'Chrome');
  const routes = ['/blog/fsb-is-mit', '/blog/why-fsb-runs-in-chrome'];
  const root = project({
    'src/app/app.routes.ts': ROUTES_SOURCE + routes.map((path, i) =>
      "{ path: '" + path.slice(1) + "', loadComponent: () => import('./pages/article-" + i + "/page') }"
    ).join(','),
    [shared]: 'export const titles = {};',
    'src/app/pages/article-0/page.ts': "import { titles } from '../../core/blog/article-search-metadata';",
    'src/app/pages/article-1/page.ts': "import { titles } from '../../core/blog/article-search-metadata';",
    'src/locale/messages.xlf': english,
    'src/locale/messages.de.xlf': german,
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const read = () => computeRouteHashes({ angularRoot: root, routePaths: routes, locales: ['de'] });
  let before = read();
  for (const [name, text] of [
    ['messages.xlf', english.replace('English blog.mit.meta.title', 'MIT license')],
    ['messages.de.xlf', catalog('MIT-Lizenz', 'Chrome')],
  ]) {
    writeFileSync(join(root, 'src/locale', name), text);
    const after = read();
    assert.deepEqual(routes.filter(route => after[route] !== before[route]), [routes[0]]);
    before = after;
  }
});

test('the blog index lastmod reflects the benchmark summary displayed on its card', (t) => {
  const dir = 'src/app/pages/blog-grok-bot-benchmark';
  const filename = 'grok-bot-benchmark-2026-11-24.json';
  const article = '/blog/grok-bot-benchmark';
  const routes = ['/blog', article];
  const data = {
    published: '2026-11-30', readingMinutes: 5, tasks: 20, trialsPerTask: 3,
    arms: {
      fsb: { meanSeconds: 25.8, success: 60, runs: 60 },
      native: { meanSeconds: 43.5, success: 54, runs: 60 },
    },
    detail: 'task detail',
  };
  const root = project({
    'src/app/app.routes.ts': `
      { path: 'blog', loadComponent: () => import('./pages/blog/index') },
      { path: 'blog/grok-bot-benchmark', loadComponent: () => import('./pages/blog-grok-bot-benchmark/page') }`,
    'src/app/pages/blog/index.ts': "import BENCH from '../blog-grok-bot-benchmark/" + filename + "';",
    [dir + '/page.ts']: "import BENCH from './" + filename + "';",
    [dir + '/' + filename]: JSON.stringify(data),
    'src/locale/messages.xlf': catalog(),
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const read = () => computeRouteHashes({ angularRoot: root, routePaths: routes, locales: [] });
  let before = read();
  function verifyUpdate(expected) {
    writeFileSync(join(root, dir, filename), JSON.stringify(data));
    const after = read();
    assert.deepEqual(routes.filter(route => after[route] !== before[route]), expected);
    before = after;
  }
  data.detail = 'updated detail';
  verifyUpdate([article]);
  data.arms.native.success += 1;
  verifyUpdate(routes);
  data.arms.fsb.meanSeconds += 1;
  verifyUpdate(routes);
  data.trialsPerTask += 1;
  verifyUpdate(routes);
});

test('video metadata dates its own watch page and the featured demo also dates About', (t) => {
  const demo = '/videos/nine-agents';
  const setup = '/videos/onboarding';
  const catalogPath = 'src/app/core/seo/videos.json';
  const videos = { nineAgents: { id: 'demo' }, onboarding: { id: 'setup' }, trailer: { id: 'original' } };
  const copy = (title) => unit('nineAgents.meta.title', title, [['src/app/core/seo/video.ts', 10]]);
  const root = project({
    ...PROJECT,
    'src/app/app.routes.ts': ROUTES_SOURCE + [demo, setup].map(route =>
      `{ path: '${route.slice(1)}', loadComponent: () => import('./pages/video/page') }`).join(','),
    'src/app/pages/video/page.ts': 'export class VideoPageComponent {}',
    [catalogPath]: JSON.stringify(videos),
    'src/locale/messages.xlf': copy('Nine agents'),
    'src/locale/messages.de.xlf': copy('Neun Agenten'),
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const routePaths = ['/about', demo, setup];
  const read = () => computeRouteHashes({ angularRoot: root, routePaths, locales: ['de'] });
  const before = read();
  videos.onboarding.id = 'new setup';
  writeFileSync(join(root, catalogPath), JSON.stringify(videos));
  const updated = read();
  assert.deepEqual(routePaths.filter(route => updated[route] !== before[route]), [setup]);
  writeFileSync(join(root, 'src/locale/messages.de.xlf'), copy('Neun Agenten in neun Tabs'));
  const translated = read();
  assert.deepEqual(routePaths.filter(route => translated[route] !== updated[route]), ['/about', demo]);
});
