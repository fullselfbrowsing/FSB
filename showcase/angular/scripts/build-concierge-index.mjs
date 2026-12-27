#!/usr/bin/env node
/**
 * Builds what the site's assistant knows: dist/showcase-angular/concierge-index.json.
 *
 * It runs after every `ng build` (package.json "postbuild"), so the assistant always
 * knows the site that is being deployed, and nobody maintains a second copy of it. The
 * server (showcase/server/src/concierge/knowledge.js) searches this file and hands the
 * model a few passages per question; the file itself never reaches the model or a browser.
 *
 * Sources:
 *   - the prerendered English pages, cut at their planes and headings;
 *   - the Legal page's template, because that page is rendered in the browser;
 *   - the Stats page's list of views, because it draws one view at a time in the browser;
 *   - the release notes catalog, because the page shows one release at a time;
 *   - the public guides in this repository (DOCS below).
 *
 * Usage: node scripts/build-concierge-index.mjs [--dist <dir>] [--out <file>]
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ANGULAR_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(ANGULAR_ROOT, '..', '..');
const GITHUB = 'https://github.com/fullselfbrowsing/FSB/blob/main/';

export const CHUNK_CHARS = 750;
// Shorter than this is a label that lost its picture.
const MIN_CHUNK_CHARS = 25;

/** Every page the assistant can take a visitor to, in the order the prompt lists them. */
export const PAGES = [
  { id: 'home', path: '', title: 'Home' },
  { id: 'android', path: 'android', title: 'FSB for Android' },
  { id: 'about', path: 'about' },
  { id: 'support', path: 'support' },
  { id: 'privacy', path: 'privacy' },
  { id: 'release-notes', path: 'release-notes' },
  { id: 'blog', path: 'blog' },
  { id: 'blog-fsb-is-mit', path: 'blog/fsb-is-mit' },
  { id: 'blog-claude-code-real-chrome', path: 'blog/claude-code-real-chrome' },
  { id: 'blog-action-receipts', path: 'blog/action-receipts' },
  { id: 'blog-webwright-real-sessions', path: 'blog/webwright-real-sessions' },
  { id: 'blog-why-fsb-runs-in-chrome', path: 'blog/why-fsb-runs-in-chrome' },
  { id: 'blog-grok-bot-benchmark', path: 'blog/grok-bot-benchmark' },
  { id: 'concierge', path: 'concierge' },
  { id: 'lattice', path: 'lattice' },
  { id: 'phantom-stream', path: 'phantom-stream' },
  { id: 'prometheus', path: 'prometheus' },
  { id: 'sitemaps', path: 'sitemaps' },
  { id: 'legal', path: 'legal', template: 'src/app/pages/legal/legal-page.component.html' },
  { id: 'stats', path: 'stats', title: 'Public usage statistics', name: 'Stats', views: 'src/app/pages/stats/stats-page.component.ts' },
];

/**
 * What each view of the Stats page shows, under the page's own id for it. The names come
 * from the page, and the numbers are read when someone asks (src/concierge/figures.js).
 */
export const VIEWS = {
  'stars-cumulative': 'How many GitHub stars the FSB repository has: a line over time, with the total and the change in the last 7 days.',
  'commits-cumulative': 'How many commits the FSB repository has on GitHub: a line over time, with the total and the last 30 days.',
  'fsb-active-now': 'The globe, a turning map of the world with the places where FSB installs were last seen in the past 365 days, by city, state or country. With it, how many people use FSB right now, how many used it in the past year, how many agents are at work, and the agent-days, which add up the agents of every day.',
  'fsb-tokens': 'How many tokens AI models used on tasks with FSB: a line over time, with the total and the last 24 hours.',
  'fsb-popular-mcp': 'Which AI agents and clients people use FSB with, such as Claude, Codex or Cursor: a ring with the share of each over the last 7 days.',
};
// A passage of its own: next to a view it made the assistant explain the way to a view it was opening.
const SWITCHING = 'The name under the chart opens the list of the other views, and a press on one shows it. The arrow keys switch views too.';

/**
 * Public guides worth quoting. `only` or `skip` name level-2 headings, and `cut` names generated blocks. The phone's
 * install steps stay out of all of them, so that the Android page's own steps are the ones the assistant gives.
 */
export const DOCS = [
  { id: 'doc-readme', file: 'README.md', title: 'FSB README', skip: ['Guides', 'From the blog'], cut: ['android-setup'] },
  { id: 'doc-mcp', file: 'mcp/README.md', title: 'MCP server guide' },
  { id: 'doc-clients', file: 'mcp/docs/clients.md', title: 'Setup for each AI client' },
  { id: 'doc-tools', file: 'mcp/docs/browser-tools.md', title: 'Browser tool reference' },
  { id: 'doc-runtime', file: 'mcp/docs/runtime.md', title: 'Connection and diagnostics' },
  { id: 'doc-phones', file: 'mcp/docs/android.md', title: 'Phones over MCP', skip: ['Install the app'] },
  { id: 'doc-extension', file: 'extension/README.md', title: 'Chrome extension guide', only: ['Give FSB a task', 'Load Unpacked', 'Trigger Watchers', 'Debugging', 'Local Data'] },
  { id: 'doc-android', file: 'android/README.md', title: 'FSB for Android guide', only: ['Try it in your agent'] },
];

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const DROPPED = new Set(['script', 'style', 'svg', 'noscript', 'nav', 'footer', 'template', 'video', 'iframe', 'canvas',
  'app-depth-end', 'app-depth-rail']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'code', 'em', 'i', 'kbd', 'mark', 'ng-container', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);
const TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g;

export function decode(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', zwnj: '', times: '×', middot: '·', copy: '©', rarr: '→', mdash: ', ', ndash: '-', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  return text
    .replace(/&#x([\da-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name) => named[name.toLowerCase()] ?? whole);
}

/** One line of prose: no zero-width joiners (Wi-Fi carries one), no doubled spaces. */
export function clean(text) {
  return decode(text).replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim();
}

function attribute(source, name) {
  const match = source.match(new RegExp(`(?:^|\\s)${name}(?:=(?:"([^"]*)"|'([^']*)'))?(?=\\s|/|$)`));
  return match ? (match[1] ?? match[2] ?? '') : null;
}

/** Words of a sentence that open something, like "Google Play" on the Android page. */
function isInSentence(tag, parent) {
  return tag === 'button' && parent === 'p';
}

function isDropped(tag, attributes, parent) {
  if (DROPPED.has(tag) || attribute(attributes, 'aria-hidden') === 'true' || attribute(attributes, 'data-depth-ghost') !== null) return true;
  const classes = (attribute(attributes, 'class') || '').split(/\s+/);
  // A phone's shorter wording of a line that is there in full.
  if (classes.includes('narrow')) return true;
  // A button's label is not prose, except a question on Support.
  return tag === 'button' && !isInSentence(tag, parent) && !classes.includes('faq-question');
}

/**
 * The page as ordered blocks: { layer, level, text }. `layer` counts a depth page's planes
 * (-1 elsewhere) and `level` is the heading level, 0 for prose.
 */
export function readBlocks(html) {
  const main = html.search(/<main[\s>]/);
  const source = main < 0 ? html : html.slice(main, html.lastIndexOf('</main>'));
  const blocks = [];
  const open = [];
  let dropped = 0;
  let layer = -1;
  let layers = 0;
  let level = 0;
  let text = '';
  const flush = () => {
    const line = clean(text);
    if (line) blocks.push({ layer, level, text: line });
    text = '';
  };
  for (const [token, closing, name, attributes = ''] of source.matchAll(TOKEN)) {
    if (!name) {
      if (!dropped && !token.startsWith('<!')) text += token;
      continue;
    }
    const tag = name.toLowerCase();
    if (closing) {
      let at = open.length - 1;
      while (at >= 0 && open[at].tag !== tag) at -= 1;
      if (at < 0) continue;
      for (const element of open.splice(at).reverse()) {
        if (element.dropped) { dropped -= 1; continue; }
        if (dropped) continue;
        if (!element.inline) flush();
        if (element.heading) level = 0;
        if (element.layer) layer = -1;
      }
      continue;
    }
    if (tag === 'br' && !dropped) { text += ' '; continue; }
    if (VOID.has(tag) || attributes.trimEnd().endsWith('/')) continue;
    // The digits of a countdown would stand still in here, so the day it runs to takes their place.
    const until = dropped ? null : attribute(attributes, 'data-until');
    if (until) {
      flush();
      text = `The page counts down to ${new Date(until).toLocaleDateString('en-US', { dateStyle: 'long' })}.`;
      flush();
    }
    const parent = open.at(-1)?.tag;
    const element = {
      tag,
      dropped: Boolean(until) || isDropped(tag, attributes, parent),
      inline: INLINE.has(tag) || isInSentence(tag, parent),
      heading: /^h[1-6]$/.test(tag),
      layer: false,
    };
    if (!dropped && !element.dropped) {
      if (!element.inline) flush();
      if (/\bfsb-depth-layer\b/.test(attribute(attributes, 'class') || '')) {
        element.layer = true;
        layer = layers;
      }
      if (element.heading) level = Number(tag[1]);
    }
    // Every plane counts, also one with nothing to read, because the rail counts them.
    if (/\bfsb-depth-layer\b/.test(attribute(attributes, 'class') || '')) layers += 1;
    if (element.dropped) dropped += 1;
    open.push(element);
  }
  flush();
  return { blocks, layers };
}

// ---------------------------------------------------------------------------
// Chunks
// ---------------------------------------------------------------------------

/** Joins blocks into passages of at most CHUNK_CHARS that never cross a heading. */
function pack(pageId, groups) {
  const chunks = [];
  for (const { heading, section, lines } of groups) {
    let text = '';
    const push = () => {
      if (text.length >= MIN_CHUNK_CHARS) chunks.push({ p: pageId, h: heading, s: section, x: text });
      text = '';
    };
    for (const line of lines) {
      const parts = line.length <= CHUNK_CHARS ? [line] : splitLong(line);
      for (const part of parts) {
        if (text && text.length + part.length + 1 > CHUNK_CHARS) push();
        text = text ? `${text} ${/[.!?:;,…]$/.test(text) ? '' : '· '}${part}` : part;
      }
    }
    push();
  }
  return chunks;
}

function splitLong(line) {
  const parts = [];
  let rest = line;
  while (rest.length > CHUNK_CHARS) {
    const cut = Math.max(rest.lastIndexOf('. ', CHUNK_CHARS) + 1, rest.lastIndexOf('; ', CHUNK_CHARS) + 1);
    const at = cut > CHUNK_CHARS / 3 ? cut : rest.lastIndexOf(' ', CHUNK_CHARS);
    const end = at > 0 ? at : CHUNK_CHARS;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function indexPage(id, html) {
  const { blocks: all, layers } = readBlocks(html);
  const depth = layers > 0;
  // What stands above the title of a scrolling page is a label, not a section.
  const first = depth ? 0 : Math.max(0, all.findIndex((block) => block.level === 1));
  const blocks = all.slice(first);
  const sections = [];
  const groups = [];
  let group = null;
  let section = -1;
  let layer = -2;
  for (const block of blocks) {
    const starts = depth ? block.layer !== layer : block.level === 1 || block.level === 2;
    if (depth && block.layer < 0) continue;
    if (starts) {
      layer = block.layer;
      // On a depth page a section is its plane, named by the plane's first heading.
      const own = depth ? blocks.filter((b) => b.layer === layer) : [block];
      const name = (own.find((b) => b.level > 0) ?? own[0]).text.slice(0, 90);
      section = depth ? layer : sections.length;
      sections[section] = name;
      group = null;
    }
    if (section < 0) {
      sections.push(block.text.slice(0, 80));
      section = 0;
    }
    if (block.level > 0) {
      const heading = block.text === sections[section] ? block.text : `${sections[section]}: ${block.text}`;
      group = { heading, section, lines: [] };
      groups.push(group);
    } else {
      if (!group) {
        group = { heading: sections[section], section, lines: [] };
        groups.push(group);
      }
      group.lines.push(block.text);
    }
  }
  const title = (blocks.find((block) => block.level === 1)?.text ?? sections.find(Boolean) ?? id).replace(/\.$/, '');
  return {
    page: { id, title, depth, sections: Array.from(sections, (name) => name ?? '') },
    chunks: pack(id, groups),
  };
}

/** The views a page shows one at a time, from the list in its component, in that order. */
export function indexViews({ id, title, name }, source) {
  const list = source.match(/\bviews\b[^=\n]*=\s*\[([\s\S]*?)\n\s*\];/)?.[1] ?? '';
  const views = [...list.matchAll(/\bid:\s*'([^']+)',\s*label:\s*\$localize`(?::[^:`]*:)?([^`]+)`/g)].map(([, view, label]) => ({ view, label }));
  const ids = views.map(({ view }) => view);
  if (!ids.length || [...ids].sort().join() !== Object.keys(VIEWS).sort().join()) {
    throw new Error(`concierge index: ${id} has the views ${ids.join(', ') || '(none)'}, and VIEWS describes ${Object.keys(VIEWS).join(', ')}`);
  }
  return {
    page: { id, title, depth: false, sections: views.map(({ label }) => label), views: ids },
    chunks: [
      ...views.map(({ view, label }, at) => ({ p: id, h: `${name}: ${label}`, s: at, x: `${VIEWS[view]} ${name} shows one view at a time and opens on ${views[0].label}.` })),
      { p: id, h: `${name}: How to switch to another view`, s: 0, x: SWITCHING },
    ],
  };
}

/** An Angular template read as a page: its English source text, without control flow. */
export function templateHtml(template) {
  return template
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/@(?:if|else if|for|switch|case|defer|else|default|empty|placeholder|loading)\b[^{<]*\{/g, '')
    .replace(/^\s*\}\s*$/gm, '')
    .replace(/\{\{[\s\S]*?\}\}/g, '');
}

/** Release notes for every version, from the catalog the page itself is made of. */
export function releaseNotes(catalog) {
  const versions = new Map();
  for (const [, id, body] of catalog.matchAll(/<trans-unit id="releaseNotes\.v(\d+)\.[^"]*"([\s\S]*?)<\/trans-unit>/g)) {
    const source = body.match(/<source>([\s\S]*?)<\/source>/)?.[1] ?? '';
    const line = clean(source.replace(/<x\b[^>]*\bequiv-text="([^"]*)"[^>]*\/>/g, ' ').replace(/<x\b[^>]*\/>/g, ' '));
    if (line.length < 25) continue;
    versions.set(id, [...(versions.get(id) ?? []), line]);
  }
  return versions;
}

/** Ids carry a version without its dots; the page's own list has them written out. */
export function versionName(digits, known) {
  return known.find((version) => version.replaceAll('.', '') === digits) ?? null;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

function plainMarkdown(text) {
  return clean(text
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+\.|>)\s+/, '')
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/, '')
    .replace(/\s*\|\s*/g, ' | ')
    .replace(/^ \| | \| $/g, ''));
}

export function indexDoc({ id, title, only, skip = [], cut = [] }, markdown) {
  for (const name of cut) {
    const block = new RegExp(`<!-- ${name}:start -->[\\s\\S]*?<!-- ${name}:end -->`);
    if (!block.test(markdown)) throw new Error(`concierge index: ${id} has no ${name} block to leave out`);
    markdown = markdown.replace(block, '');
  }
  const groups = [];
  let group = null;
  let top = null;
  let fence = false;
  let code = [];
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    if (/^\s*```/.test(line)) {
      // A short command is an answer in itself; a long block is not.
      if (fence && group && code.join(' ').length <= 500 && !/^\s*```mermaid/.test(code.opener)) group.lines.push(clean(code.join(' ')));
      fence = !fence;
      code = [];
      code.opener = line;
      continue;
    }
    if (fence) { code.push(line); continue; }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const name = plainMarkdown(heading[2]);
      if (heading[1].length <= 2) top = name;
      const kept = only ? only.includes(top) : !skip.includes(top);
      group = kept ? { heading: `${title}: ${name}`, section: 0, lines: [] } : null;
      if (group) groups.push(group);
      continue;
    }
    if (!group) continue;
    const text = plainMarkdown(line);
    if (text.length > 1) group.lines.push(text);
  }
  return pack(id, groups);
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

export function buildIndex({ dist, angularRoot = ANGULAR_ROOT, repoRoot = REPO_ROOT }) {
  const pages = [];
  const chunks = [];
  for (const { id, path, template, title, name, views } of PAGES) {
    let entry;
    if (views) {
      entry = indexViews({ id, title, name }, readFileSync(join(angularRoot, views), 'utf8'));
    } else {
      const html = template
        ? templateHtml(readFileSync(join(angularRoot, template), 'utf8'))
        : readFileSync(join(dist, 'browser', path, 'index.html'), 'utf8');
      entry = indexPage(id, html);
      if (id === 'release-notes') entry = withEveryRelease(entry, html, join(angularRoot, 'src/locale/messages.xlf'));
      if (title) entry.page.title = title;
    }
    if (!entry.chunks.length) throw new Error(`concierge index: ${id} has no text`);
    pages.push({ path: `/${path}`, ...entry.page });
    chunks.push(...entry.chunks);
  }
  const docs = [];
  for (const doc of DOCS) {
    const file = join(repoRoot, doc.file);
    if (!existsSync(file)) throw new Error(`concierge index: ${doc.file} is missing`);
    const found = indexDoc(doc, readFileSync(file, 'utf8'));
    if (!found.length) throw new Error(`concierge index: ${doc.file} has no text`);
    docs.push({ id: doc.id, title: doc.title, url: GITHUB + doc.file });
    chunks.push(...found);
  }
  return { v: 1, pages, docs, chunks };
}

function withEveryRelease({ page }, html, catalogPath) {
  const known = [...new Set([...html.matchAll(/data-v="([\d.]+)"/g)].map((match) => match[1]))];
  const groups = [];
  for (const [digits, lines] of releaseNotes(readFileSync(catalogPath, 'utf8'))) {
    const version = versionName(digits, known);
    if (version) groups.push({ heading: `Release notes: FSB ${version}${version === known[0] ? ', the latest version, what is new' : ''}`, section: known.indexOf(version), lines });
  }
  // The list on the page is this page's table of contents, so sections are its versions.
  // The search for "release notes" finds an old one as easily as the newest.
  return { page: { ...page, title: 'Release notes', note: `the latest version is ${known[0]}`, sections: known }, chunks: pack('release-notes', groups) };
}

function main() {
  const argument = (name, fallback) => {
    const at = process.argv.indexOf(name);
    return at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : fallback;
  };
  const dist = argument('--dist', resolve(ANGULAR_ROOT, '..', 'dist', 'showcase-angular'));
  const out = argument('--out', join(dist, 'concierge-index.json'));
  const index = buildIndex({ dist });
  const json = JSON.stringify(index);
  writeFileSync(out, json);
  console.log(`[concierge-index] ${index.pages.length} pages, ${index.docs.length} guides, ${index.chunks.length} passages, ${Math.round(json.length / 1024)} KB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
