'use strict';

/**
 * What the website assistant knows, and how it looks things up.
 *
 * Two files: concierge-index.json, cut from the finished pages and the public guides at
 * every site build (showcase/angular/scripts/build-concierge-index.mjs), and facts.json,
 * short answers written by hand, among them the questions that left the Support page.
 *
 * The model never gets the index. It gets a map of the site's pages (about one line
 * each) and, per question, the few passages this search ranks first. Ranking is BM25
 * over stemmed words, with a small push for headings, page names and the page the
 * visitor is on. No embedding model, so a lookup costs nothing and takes a millisecond.
 *
 * The Stats page shows one view at a time, and its numbers are read when someone asks:
 * its entry in the index names the view of each section, and figures.js the line for it.
 */

const fs = require('fs');
const path = require('path');

const FACTS_PATH = path.join(__dirname, 'facts.json');
const PASSAGES = 5;
const PAGE_PART_CHARS = 5000;
const K1 = 1.2;
const B = 0.6;

const STOP_WORDS = new Set(('a about an and are as at be but by can could did do does for from get has have how i if in into is it its '
  + 'just me my of on or please show so tell that the their them there they this to us use want was we what when where which who why '
  + 'will with would you your fsb').split(' '));

// Words visitors use for words the site uses. Looked up after stemming, both ways off.
const SYNONYMS = {
  price: ['cost', 'free', 'bill'], pricing: ['cost', 'free', 'bill'], paid: ['cost', 'free'], subscription: ['cost', 'free'], money: ['cost', 'free'], pay: ['cost', 'card'],
  ios: ['iphone', 'ipad'], ipad: ['iphone'], apple: ['iphone', 'safari', 'mac'], mobile: ['phone', 'android'], cell: ['phone', 'android'], smartphone: ['phone', 'android'], apk: ['android', 'download'],
  setup: ['install', 'connect'], configure: ['install', 'connect'], config: ['install', 'connect'], add: ['install'], start: ['install'],
  broken: ['doctor', 'troubleshoot'], error: ['doctor', 'troubleshoot'], fail: ['doctor', 'troubleshoot'], fix: ['doctor', 'troubleshoot'], stuck: ['doctor', 'stop'], work: ['support'],
  secure: ['safe', 'encrypt'], security: ['safe', 'encrypt'], private: ['privacy', 'data'], privacy: ['data'], track: ['telemetry', 'statistic'], tracking: ['telemetry', 'statistic'], telemetry: ['statistic', 'usage'],
  password: ['vault', 'login'], credential: ['vault', 'login'], login: ['vault'], card: ['vault', 'payment'],
  uninstall: ['remove', 'erase'], delete: ['erase', 'remove'], remove: ['erase'],
  contact: ['issue', 'github'], email: ['contact', 'issue'], help: ['contact', 'support'], bug: ['issue', 'report'], feature: ['issue', 'request'],
  score: ['benchmark'], accuracy: ['benchmark'], performance: ['benchmark', 'faster'], fast: ['faster', 'benchmark'], compare: ['benchmark', 'versus'],
  blocked: ['deny', 'denylist'], latest: ['release', 'new'], update: ['release', 'new'], changelog: ['release', 'new'], sheet: ['spreadsheet'], excel: ['sheet'],
  developer: ['source', 'team'], author: ['team', 'made'], creator: ['team', 'made'], license: ['mit'], opensource: ['source', 'mit'],
  claude: ['agent'], chatgpt: ['agent', 'openai'], codex: ['agent'], cursor: ['agent'], pair: ['scan', 'phone'], qr: ['scan', 'pair'], playstore: ['google', 'play'],
};

/** A light stemmer: enough that "installing", "installs" and "installed" meet. */
function stem(word) {
  if (word.length > 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 6 && word.endsWith('ing')) return undouble(word.slice(0, -3));
  if (word.length > 5 && word.endsWith('ed')) return undouble(word.slice(0, -2));
  if (word.length > 3 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

function undouble(word) {
  return /([bdgmnprt])\1$/.test(word) ? word.slice(0, -1) : word.replace(/e$/, '');
}

function words(text) {
  const found = [];
  for (const [token] of String(text).toLowerCase().replace(/[’']s\b/g, '').matchAll(/[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*/gu)) {
    found.push(stem(token).replace(/e$/, ''));
    // "fsb-mcp-server" is also found by "server".
    if (/[._-]/.test(token)) for (const part of token.split(/[._-]/)) if (part.length > 2) found.push(stem(part).replace(/e$/, ''));
  }
  return found;
}

const norm = (word) => stem(word).replace(/e$/, '');
const STOPS = new Set([...STOP_WORDS].map(norm));
const RELATED = new Map(Object.entries(SYNONYMS).map(([word, others]) => [norm(word), others.map(norm)]));

function queryTerms(query) {
  const all = [...new Set(words(query))];
  const weights = new Map(all.filter((word) => !STOPS.has(word)).map((word) => [word, 1]));
  for (const word of [...weights.keys()]) {
    for (const other of RELATED.get(word) ?? []) if (!weights.has(other)) weights.set(other, 0.45);
  }
  return weights;
}

/**
 * Build the searchable knowledge from parsed index and facts data. `figures` gives the
 * line of live figures for a view, or ''.
 */
function createKnowledge(index, facts, { figures = () => '' } = {}) {
  const pages = index.pages.map((page) => ({ ...page }));
  const pageById = new Map(pages.map((page) => [page.id, page]));
  const docById = new Map(index.docs.map((doc) => [doc.id, doc]));
  const titleOf = (id) => pageById.get(id)?.title ?? docById.get(id)?.title ?? 'FSB answers';

  const entries = [
    ...facts.map((fact) => ({ p: fact.page ?? null, s: fact.section ?? 0, h: fact.h, x: fact.x, fact: true })),
    ...index.chunks,
  ].map((chunk) => {
    const counts = new Map();
    const list = words(`${chunk.h} ${chunk.x}`);
    for (const word of list) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { chunk, counts, length: list.length, heading: new Set(words(chunk.h)), page: new Set(words(`${titleOf(chunk.p)} ${chunk.p ?? ''}`)) };
  });
  const frequency = new Map();
  for (const { counts } of entries) for (const word of counts.keys()) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  const average = entries.reduce((sum, entry) => sum + entry.length, 0) / Math.max(1, entries.length);

  function search(query, { page = null, limit = PASSAGES } = {}) {
    const terms = queryTerms(query);
    // "What is FSB?" has no telling word: the first fact is the overview.
    if (terms.size === 0) return entries.slice(0, 1).map((entry) => passageOf(entry.chunk));
    const ranked = [];
    for (const entry of entries) {
      let score = 0;
      let inHeading = 0;
      let inPage = false;
      for (const [word, weight] of terms) {
        const count = entry.counts.get(word);
        if (!count) continue;
        const idf = Math.log(1 + (entries.length - frequency.get(word) + 0.5) / (frequency.get(word) + 0.5));
        score += weight * idf * (count * (K1 + 1)) / (count + K1 * (1 - B + (B * entry.length) / average));
        if (weight === 1 && entry.heading.has(word)) inHeading += 1;
        if (weight === 1 && entry.page.has(word)) inPage = true;
      }
      if (score <= 0) continue;
      score *= 1 + 0.2 * Math.min(3, inHeading);
      if (inPage) score *= 1.15;
      if (entry.chunk.fact) score *= 1.25;
      if (page !== null && entry.chunk.p === page) score *= 1.15;
      ranked.push([score, entry.chunk]);
    }
    ranked.sort((a, b) => b[0] - a[0]);
    const taken = new Map();
    const passages = [];
    for (const [, chunk] of ranked) {
      // One long page must not crowd the others out.
      const source = chunk.fact ? 'facts' : chunk.p;
      const count = taken.get(source) ?? 0;
      if (count >= 2) continue;
      taken.set(source, count + 1);
      passages.push(passageOf(chunk));
      if (passages.length === limit) break;
    }
    return passages;
  }

  /** A passage's text, and on a page of views what that view says right now. */
  function textOf(chunk) {
    const view = pageById.get(chunk.p)?.views?.[chunk.s];
    const line = view === undefined || chunk.fact ? '' : figures(view);
    return line ? `${chunk.x} Right now: ${line}` : chunk.x;
  }

  function passageOf(chunk) {
    const page = pageById.get(chunk.p);
    return {
      page: page ? page.id : null,
      section: page ? chunk.s : null,
      source: page || docById.has(chunk.p) ? titleOf(chunk.p) : 'FSB answers',
      heading: chunk.h,
      text: textOf(chunk),
    };
  }

  /** The first passage of a page's section, or null. */
  function passageAt(id, section) {
    const chunk = index.chunks.find((candidate) => candidate.p === id && candidate.s === section);
    return chunk ? passageOf(chunk) : null;
  }

  /** One page or guide in full, in parts the model can afford. */
  function readPage(id, part = 0) {
    if (!pageById.has(id) && !docById.has(id)) return null;
    let text = '';
    let heading = null;
    for (const chunk of index.chunks) {
      if (chunk.p !== id) continue;
      if (chunk.h !== heading) text += `\n\n${chunk.h}\n`;
      heading = chunk.h;
      text += `${textOf(chunk)} `;
    }
    text = text.trim();
    const parts = Math.max(1, Math.ceil(text.length / PAGE_PART_CHARS));
    const at = Math.min(Math.max(0, part), parts - 1);
    return { title: titleOf(id), part: at, parts, text: text.slice(at * PAGE_PART_CHARS, (at + 1) * PAGE_PART_CHARS).trim() };
  }

  /**
   * The site in about one line per page, which the model reads on every question. Only
   * pages made of planes or of views list their sections: on the others the search names
   * one. The first plane is the page itself, the first view is a view like the others.
   */
  function siteMap() {
    return pages.map((page) => {
      const from = page.views ? 0 : 1;
      const sections = page.depth || page.views
        ? page.sections.map((name, at) => (name && at >= from ? `${at} ${name.slice(0, 60)}` : null)).filter(Boolean)
        : [];
      return `${page.id}: ${page.title}${page.note ? `, ${page.note}` : ''}${sections.length ? ` (sections: ${sections.join('; ')})` : ''}`;
    }).join('\n');
  }

  return {
    search,
    passageAt,
    readPage,
    siteMap,
    pageIds: pages.map((page) => page.id),
    docIds: [...docById.keys()],
    page: (id) => pageById.get(id) ?? null,
    docs: [...docById.values()],
    size: entries.length,
  };
}

function isIndex(value) {
  return value !== null && typeof value === 'object' && value.v === 1
    && Array.isArray(value.pages) && value.pages.length > 0
    && Array.isArray(value.docs) && Array.isArray(value.chunks) && value.chunks.length > 0;
}

/** The knowledge from disk, or null with one log line when there is none. Never throws. */
function loadKnowledge(indexPaths, { log = console, figures } = {}) {
  try {
    const found = indexPaths.find((candidate) => fs.existsSync(candidate));
    if (!found) throw new Error('missing');
    const index = JSON.parse(fs.readFileSync(found, 'utf8'));
    if (!isIndex(index)) throw new Error('shape');
    return createKnowledge(index, JSON.parse(fs.readFileSync(FACTS_PATH, 'utf8')), { figures });
  } catch (_error) {
    try { log.warn('[concierge] no usable concierge-index.json; build the site first'); } catch (_ignored) { /* boot goes on */ }
    return null;
  }
}

module.exports = { createKnowledge, loadKnowledge, FACTS_PATH };
