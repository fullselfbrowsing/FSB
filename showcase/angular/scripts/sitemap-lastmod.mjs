// Sitemap <lastmod> that moves only when a route's content does.
//
// Each sitemap route has a committed entry in sitemap-lastmod.json holding a
// hash of its content and the date that hash was first seen. A build keeps the
// committed date while the hash still matches and uses the build date once it
// does not. No git: the Docker build has no history to ask.
//
// A route's content is its page directory's templates and component sources
// (styles and specs excluded), imported JSON and shared blog content, plus the translations extracted
// from those files. Translations are hashed by unit id and target text, so
// the line numbers a catalog records for each unit can shift freely.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { PUBLIC_PAGES } from './crawler-locale-summaries.mjs';

const VIDEO_CATALOG = 'src/app/core/seo/videos.json';
const GROK_BENCHMARK = 'src/app/pages/blog-grok-bot-benchmark/grok-bot-benchmark-2026-11-24.json';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Code-unit order, not localeCompare: the hash must not depend on the ICU data
// of whichever Node version runs the build.
function byKey(key) {
  return (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
}

/** Route path ('/about') to page directory name ('about'), read from the lazy imports in app.routes.ts. */
export function parseRoutePageDirs(routesSource) {
  const pageDirs = new Map();
  // Other route fields may sit between `path` and `loadComponent`; a brace would start another object.
  const routeRe = /\{\s*path:\s*['"]([^'"]*)['"][^{}]*?\bloadComponent:\s*\(\)\s*=>\s*import\(\s*['"]\.\/pages\/([^/'"]+)\//g;
  for (const match of routesSource.matchAll(routeRe)) {
    pageDirs.set(match[1] ? `/${match[1].replace(/^\/+/, '')}` : '/', match[2]);
  }
  return pageDirs;
}

/** Templates and component sources count as content; styles and specs do not. */
export function isContentFile(name) {
  return (name.endsWith('.html') || name.endsWith('.ts')) && !name.endsWith('.spec.ts');
}

/** Every unit of an XLIFF catalog: its id, target text, and the source files it was extracted from. */
export function parseCatalogUnits(catalog) {
  const units = [];
  for (const match of catalog.matchAll(/<trans-unit\b([^>]*)>([\s\S]*?)<\/trans-unit>/g)) {
    const id = match[1].match(/\bid="([^"]+)"/)?.[1];
    if (!id) continue;
    units.push({
      id,
      source: match[2].match(/<source>([\s\S]*?)<\/source>/)?.[1] ?? '',
      target: match[2].match(/<target\b[^>]*>([\s\S]*?)<\/target>/)?.[1] ?? '',
      files: [...match[2].matchAll(/<context context-type="sourcefile">([^<]*)<\/context>/g)]
        .map((context) => context[1].trim()),
    });
  }
  return units;
}

/** The units of a catalog that were extracted from any of the given source files. */
export function unitsForFiles(units, sourceFiles, extraIds = new Set()) {
  const wanted = new Set(sourceFiles);
  return units.filter((unit) => extraIds.has(unit.id) || unit.files.some((file) => wanted.has(file)));
}

/**
 * sha256 of one route's content.
 * files: [{ path, content }]; unitsByLocale: [{ locale, units: [{ id, target }] }].
 */
export function hashRouteContent({ files, unitsByLocale }) {
  const hash = createHash('sha256');
  // Length-prefixed so no two different inputs can serialize to the same bytes.
  const add = (...parts) => {
    for (const part of parts) {
      const text = String(part).replace(/\r\n/g, '\n');
      hash.update(`${Buffer.byteLength(text, 'utf8')}:`);
      hash.update(text, 'utf8');
    }
  };
  for (const file of [...files].sort(byKey('path'))) add('file', file.path, file.content);
  for (const { locale, units } of [...unitsByLocale].sort(byKey('locale'))) {
    for (const unit of [...units].sort(byKey('id'))) add('unit', locale, unit.id, unit.target);
  }
  return hash.digest('hex');
}

/**
 * Decide each route's lastmod from its current hash and the committed entries.
 * Returns the entries to publish and the routes whose committed entry no
 * longer describes them.
 */
export function resolveLastmods({ routePaths, hashes, committed = {}, today }) {
  const entries = {};
  const stale = [];
  for (const routePath of routePaths) {
    const hash = hashes[routePath];
    const entry = committed[routePath];
    const wellFormed = Boolean(entry) && typeof entry.hash === 'string' && ISO_DATE.test(entry.lastmod);
    if (wellFormed && entry.hash === hash) {
      entries[routePath] = { hash, lastmod: entry.lastmod };
      continue;
    }
    entries[routePath] = { hash, lastmod: today };
    let reason = `content changed since ${entry?.lastmod}`;
    if (!entry) reason = 'no entry';
    else if (!wellFormed) reason = 'malformed entry';
    stale.push({ route: routePath, reason });
  }
  for (const routePath of Object.keys(committed)) {
    if (!routePaths.includes(routePath)) stale.push({ route: routePath, reason: 'not a sitemap route' });
  }
  return { entries, stale };
}

function listContentFiles(directory) {
  const found = [];
  for (const name of readdirSync(directory).sort()) {
    const full = join(directory, name);
    if (statSync(full).isDirectory()) found.push(...listContentFiles(full));
    else if (isContentFile(name)) found.push(full);
  }
  return found;
}

// The index renders two summary bars per arm. Per-task outcomes, scoring
// details and source citations are content of the full benchmark article.
function benchmarkCardContent(json) {
  const { tasks, trialsPerTask, published, readingMinutes, arms } = JSON.parse(json);
  const displayedArm = ({ success, runs, meanSeconds }) => ({ success, runs, meanSeconds });
  return JSON.stringify({
    tasks, trialsPerTask, published, readingMinutes,
    fsb: displayedArm(arms.fsb),
    native: displayedArm(arms.native),
  });
}

// Follow the relative imports that supply page copy and data. Article metadata
// lives beside its page, so the index sees all cards and each article sees its own.
function routeContentFiles(angularRoot, directory, routePath) {
  const blogRoute = routePath === '/blog' || routePath.startsWith('/blog/');
  const paths = new Set(listContentFiles(directory));
  const files = [];
  const blogCore = join(angularRoot, 'src', 'app', 'core', 'blog') + sep;
  for (const file of paths) {
    const content = readFileSync(file, 'utf8');
    const sourcePath = relative(angularRoot, file).split(sep).join('/');
    files.push({
      path: sourcePath,
      content: routePath === '/blog' && sourcePath === GROK_BENCHMARK ? benchmarkCardContent(content) : content,
    });
    if (!file.endsWith('.ts')) continue;
    const imports = /^import\s+(?!type\b)[\w{},\s*]+?\s+from\s+['"](\.[^'"]+)['"]/gm;
    for (const [, specifier] of content.matchAll(imports)) {
      const dependency = resolve(dirname(file), specifier);
      if (routePath === '/blog' && file.endsWith('.post.ts') && specifier.endsWith('.json')) {
        // An article card shares only these dataset fields with the index.
        const { published, readingMinutes } = JSON.parse(readFileSync(dependency, 'utf8'));
        files.push({ path: relative(angularRoot, dependency).split(sep).join('/') + '#card', content: JSON.stringify({ published, readingMinutes }) });
      } else if (specifier.endsWith('.json')) paths.add(dependency);
      else if (blogRoute && (dependency.startsWith(blogCore) || specifier.endsWith('.post'))) {
        paths.add(dependency + '.ts');
      }
    }
  }
  return files;
}

/** Hash every route from the Angular project on disk. Throws when a route has no page directory. */
export function computeRouteHashes({ angularRoot, routePaths, locales }) {
  const pageDirs = parseRoutePageDirs(readFileSync(join(angularRoot, 'src', 'app', 'app.routes.ts'), 'utf8'));
  const catalogs = locales.map((locale) => ({
    locale,
    units: parseCatalogUnits(readFileSync(join(angularRoot, 'src', 'locale', `messages.${locale}.xlf`), 'utf8')),
  }));
  const sourceCatalog = parseCatalogUnits(readFileSync(join(angularRoot, 'src/locale/messages.xlf'), 'utf8'));
  const hashes = {};
  for (const routePath of routePaths) {
    const pageDir = pageDirs.get(routePath);
    if (!pageDir) throw new Error(`sitemap lastmod: ${routePath} has no lazy page import in src/app/app.routes.ts`);
    const directory = join(angularRoot, 'src', 'app', 'pages', pageDir);
    if (!existsSync(directory) || !statSync(directory).isDirectory()) {
      throw new Error(`sitemap lastmod: ${routePath} maps to src/app/pages/${pageDir}, which is not a directory`);
    }
    const sharedMetadata = 'src/app/core/blog/article-search-metadata.ts';
    const files = routeContentFiles(angularRoot, directory, routePath)
      .filter(file => file.path !== sharedMetadata && file.path !== VIDEO_CATALOG);
    const page = PUBLIC_PAGES.find(page => (page.route || '/') === routePath);
    const metadataIds = new Set();
    // About shares the featured title and description. The two watch pages
    // share a component, but only the current video's metadata dates each page.
    const key = routePath === '/about' ? 'nineAgents' : page?.id;
    const catalogPath = join(angularRoot, VIDEO_CATALOG);
    if ((routePath === '/about' || routePath.startsWith('/videos/')) && existsSync(catalogPath)) {
      const videos = JSON.parse(readFileSync(catalogPath, 'utf8'));
      const facts = routePath === '/about' ? [videos[key], videos.trailer] : [videos[key]];
      files.push({ path: VIDEO_CATALOG + '#' + key, content: JSON.stringify(facts) });
      for (const unit of sourceCatalog) {
        if (unit.id.startsWith(key + '.') && unit.files.includes('src/app/core/seo/video.ts')) {
          metadataIds.add(unit.id);
          files.push({ path: 'i18n/' + unit.id, content: unit.source });
        }
      }
    }
    if (page) {
      // A shared module provides distinct title/description pairs. Only hash
      // the English and translated strings attached to the current route.
      const fields = new Set([page.id + '.meta.title', page.id + '.meta.description']);
      for (const unit of sourceCatalog) {
        if (fields.has(unit.id) && unit.files.includes(sharedMetadata)) {
          metadataIds.add(unit.id);
          files.push({ path: 'i18n/' + unit.id, content: unit.source });
        }
      }
    }
    if (files.length === 0) throw new Error(`sitemap lastmod: src/app/pages/${pageDir} has no template or component source`);
    const sourceFiles = files.map((file) => file.path);
    hashes[routePath] = hashRouteContent({
      files,
      unitsByLocale: catalogs.map(({ locale, units }) => ({ locale, units: unitsForFiles(units, sourceFiles, metadataIds) })),
    });
  }
  return hashes;
}
