#!/usr/bin/env node
// Phase 216 SMOKE-01..03: production-or-local crawler smoke.
// Curls marketing routes under GPTBot UA; curls crawler files; resolves every
// sitemap <loc>. Asserts route-specific titles, canonicals, licensed JSON-LD
// software metadata, Content-Type headers, and llms-full.txt size budget.
//
// Run:
//   npm --prefix showcase/angular run smoke:crawler:local           (local static build)
//   BASE_URL=http://localhost:3217 node scripts/smoke-crawler.mjs   (custom local target)
//   node scripts/smoke-crawler.mjs                                  (production default)
//
// Zero new npm dependencies -- node:fetch is built into Node 18+; the only
// import is node:fs, used to read the locale registry so the expected sitemap
// set is derived rather than duplicated. Exit 0 on full pass; exit 1 with a
// printed report on any failure; exit 2 on fatal (uncaught) errors.

import { readFileSync } from 'node:fs';

const BASE_URL = (process.env.BASE_URL || 'https://full-selfbrowsing.com').replace(/\/$/, '');
const PROD_HOST = 'https://full-selfbrowsing.com';
const LICENSE_URL = 'https://github.com/fullselfbrowsing/FSB/blob/main/LICENSE';
const UA = 'GPTBot';

const failures = [];
const passes = [];

function record(passed, label, detail) {
  const entry = { label, detail };
  if (passed) {
    passes.push(entry);
  } else {
    failures.push(entry);
  }
  const tag = passed ? 'PASS' : 'FAIL';
  const suffix = detail ? ` -- ${detail}` : '';
  console.log(`${tag}: ${label}${suffix}`);
}

async function fetchText(url, opts = {}) {
  const headers = { 'User-Agent': opts.ua || UA };
  const res = await fetch(url, { redirect: 'follow', headers });
  const body = await res.text();
  return { status: res.status, contentType: res.headers.get('content-type') || '', body };
}

// licensedSoftware, where present, selects the SoftwareApplication node whose
// `license` must be the canonical MIT URL. Routes without one skip the JSON-LD asserts.
const MARKETING_ASSERTIONS = [
  { path: '/',               titleSubstr: 'Full Self-Browsing', canonical: `${PROD_HOST}`,
    licensedSoftware: (node) => node['@type'] === 'SoftwareApplication' && node.name === 'FSB' },
  { path: '/android',        titleSubstr: 'Android',            canonical: `${PROD_HOST}/android` },
  { path: '/about',          titleSubstr: 'About',              canonical: `${PROD_HOST}/about` },
  { path: '/videos/nine-agents', titleSubstr: 'Nine agents', canonical: `${PROD_HOST}/videos/nine-agents` },
  { path: '/videos/onboarding', titleSubstr: 'Connect Cursor', canonical: `${PROD_HOST}/videos/onboarding` },
  { path: '/support',        titleSubstr: 'Support',            canonical: `${PROD_HOST}/support` },
  { path: '/privacy',        titleSubstr: 'Privacy',            canonical: `${PROD_HOST}/privacy` },
  { path: '/release-notes',  titleSubstr: 'Release notes',      canonical: `${PROD_HOST}/release-notes` },
  { path: '/lattice',        titleSubstr: 'Lattice',            canonical: `${PROD_HOST}/lattice` },
  { path: '/concierge',      titleSubstr: 'Concierge',          canonical: `${PROD_HOST}/concierge`,
    licensedSoftware: (node) => node['@type'] === 'SoftwareApplication'
      && node['@id'] === `${PROD_HOST}/concierge#concierge-sdk` },
  { path: '/phantom-stream', titleSubstr: 'PhantomStream',      canonical: `${PROD_HOST}/phantom-stream` },
  { path: '/prometheus',     titleSubstr: 'Prometheus',         canonical: `${PROD_HOST}/prometheus` },
  { path: '/sitemaps',       titleSubstr: 'Site Maps',          canonical: `${PROD_HOST}/sitemaps` },
  { path: '/blog',           titleSubstr: 'Blog',               canonical: `${PROD_HOST}/blog` },
  { path: '/blog/fsb-is-mit', titleSubstr: 'FSB is MIT licensed', canonical: `${PROD_HOST}/blog/fsb-is-mit` },
  { path: '/blog/claude-code-real-chrome', titleSubstr: 'Give Claude Code your real Chrome', canonical: `${PROD_HOST}/blog/claude-code-real-chrome` },
  { path: '/blog/action-receipts', titleSubstr: 'What an independent researcher learned from FSB’s action receipts', canonical: `${PROD_HOST}/blog/action-receipts` },
  { path: '/blog/webwright-real-sessions', titleSubstr: 'Webwright and the case for real sessions', canonical: `${PROD_HOST}/blog/webwright-real-sessions` },
  { path: '/blog/why-fsb-runs-in-chrome', titleSubstr: 'Why FSB runs inside your Chrome', canonical: `${PROD_HOST}/blog/why-fsb-runs-in-chrome` },
  { path: '/blog/grok-bot-benchmark', titleSubstr: 'Grok Bot benchmarked', canonical: `${PROD_HOST}/blog/grok-bot-benchmark` },
];

// The sitemap declares every locale variant of every marketing route, so the
// expected set is routes x locales. Locales come from the shared registry for
// the same reason build-crawler-files.mjs reads it: a new locale must not need
// a second edit here.
const LOCALE_SUBPATHS_FOR_SITEMAP = (() => {
  const source = readFileSync(
    new URL('../src/app/core/i18n/locale-constants.ts', import.meta.url),
    'utf8'
  );
  const order = source.match(/LOCALES\s*=\s*\[([^\]]+)\]/)[1]
    .split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  const block = source.match(/LOCALE_SUBPATHS[^{]*\{([\s\S]*?)\}/)[1];
  const map = {};
  for (const m of block.matchAll(/['"]([\w-]+)['"]\s*:\s*['"]([^'"]*)['"]/g)) map[m[1]] = m[2];
  return order.map((code) => map[code]);
})();

const EXPECTED_SITEMAP_LOCS = MARKETING_ASSERTIONS.flatMap(({ canonical }) => {
  const routePath = canonical.slice(PROD_HOST.length);
  return LOCALE_SUBPATHS_FOR_SITEMAP.map((subpath) => {
    const prefix = subpath ? `/${subpath}` : '';
    return routePath === '' ? `${PROD_HOST}${prefix}` : `${PROD_HOST}${prefix}${routePath}`;
  });
});
const EXCLUDED_SITEMAP_LOCS = ['/legal', '/stats'].map((path) => `${PROD_HOST}${path}`);
const TOOL_REFERENCE_MARKERS = [
  'trigger',
  'stop_trigger',
  'get_trigger_status',
  'list_triggers',
  'search_capabilities',
  'invoke_capability',
  'upload_file',
  'drop_file',
  '128-app',
  't1-ready',
  't1-guarded-fail-closed',
  'fill_credential',
  'use_payment_method',
  'never reach the MCP client or the model',
  'OpenClaw',
  'Hermes',
];
const AEO_MUST_CONTAIN = [
  'FSB gives your AI agent tools to work in the browser you’re already signed into.',
  'fsb-mcp-server@latest',
  '/#works-with',
  'Open FSB’s About page in a new tab.',
  'FSB: E-Commerce Autopilot by Grok 4.1',
  'Flight Booking: Powered by Codex MCP',
  'OpenClaw Monitoring Doge Price',
  'An Aha Moment by Claude Opus 4.6',
  'MIT License',
  LICENSE_URL,
  'Online-Mind2Web',
  'AI-reviewed result (277/300)',
  'Heads up',
  'Complimentary Credits',
];
const AEO_MUST_NOT_CONTAIN = [
  'Watch FSB drive Google, search Amazon, and book travel autonomously.',
  'Claude Opus 4.7',
  // Heads up replaced it in 1.1.0.
  'side panel',
];

function extractJsonLdNodes(html) {
  const nodes = [];
  const parseErrors = [];
  const scriptRe = /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;

  function visit(value) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    nodes.push(value);
    if (value['@graph']) visit(value['@graph']);
  }

  while ((match = scriptRe.exec(html)) !== null) {
    try {
      visit(JSON.parse(match[1]));
    } catch (err) {
      parseErrors.push(err.message);
    }
  }

  return { nodes, parseErrors };
}

async function checkMarketingRoutes() {
  for (const { path, titleSubstr, canonical, licensedSoftware } of MARKETING_ASSERTIONS) {
    const url = `${BASE_URL}${path}`;
    let r;
    try {
      r = await fetchText(url);
    } catch (err) {
      record(false, `GET ${path}`, `fetch threw: ${err.message}`);
      continue;
    }
    record(r.status === 200, `GET ${path} -> 200`, `actual ${r.status}`);
    record(/text\/html/i.test(r.contentType), `GET ${path} content-type is text/html`, r.contentType);
    record(r.body.includes(titleSubstr), `GET ${path} body contains title substring "${titleSubstr}"`, '');
    record(r.body.includes(`href="${canonical}"`), `GET ${path} canonical href="${canonical}"`, '');
    record(r.body.includes('<app-root'), `GET ${path} contains <app-root>`, '');
    if (licensedSoftware) {
      const { nodes, parseErrors } = extractJsonLdNodes(r.body);
      record(
        r.body.includes('type="application/ld+json"'),
        `GET ${path} contains JSON-LD <script type="application/ld+json">`,
        ''
      );
      record(
        parseErrors.length === 0,
        `GET ${path} JSON-LD parses`,
        parseErrors.join('; ')
      );
      const software = nodes.find(licensedSoftware);
      record(
        software?.license === LICENSE_URL,
        `GET ${path} SoftwareApplication license is canonical MIT URL`,
        software ? `actual ${software.license || '(missing)'}` : 'SoftwareApplication node not found'
      );
    }
  }
}

const CRAWLER_FILES = [
  { path: '/robots.txt',    ctMatch: /text\/plain/i,        bodyMustContain: ['User-agent: GPTBot'] },
  { path: '/sitemap.xml',   ctMatch: /(application|text)\/xml/i, bodyMustContain: ['<urlset'] },
  { path: '/llms.txt',      ctMatch: /text\/plain/i,        bodyMustContain: ['# FSB (Full Self-Browsing)', ...AEO_MUST_CONTAIN], bodyMustNotContain: AEO_MUST_NOT_CONTAIN },
  { path: '/llms-full.txt', ctMatch: /text\/plain/i,        bodyMustContain: [...AEO_MUST_CONTAIN, ...TOOL_REFERENCE_MARKERS], bodyMustNotContain: AEO_MUST_NOT_CONTAIN },
];

async function checkCrawlerFiles() {
  for (const { path, ctMatch, bodyMustContain, bodyMustNotContain } of CRAWLER_FILES) {
    const url = `${BASE_URL}${path}`;
    let r;
    try {
      r = await fetchText(url, { ua: 'curl/7.0' });
    } catch (err) {
      record(false, `GET ${path}`, `fetch threw: ${err.message}`);
      continue;
    }
    record(r.status === 200, `GET ${path} -> 200`, `actual ${r.status}`);
    record(ctMatch.test(r.contentType), `GET ${path} content-type matches ${ctMatch}`, r.contentType);
    record(r.body.length > 0, `GET ${path} body non-empty`, `${r.body.length} chars`);
    for (const expected of bodyMustContain || []) {
      record(r.body.includes(expected), `GET ${path} body contains "${expected}"`, '');
    }
    for (const forbidden of bodyMustNotContain || []) {
      record(!r.body.includes(forbidden), `GET ${path} body does not contain stale text "${forbidden}"`, '');
    }
    if (path === '/llms-full.txt') {
      const bytes = Buffer.byteLength(r.body, 'utf8');
      record(bytes < 256000, `GET ${path} body < 256000 bytes`, `${bytes} bytes`);
    }
  }
}

async function checkSitemapLocs() {
  const url = `${BASE_URL}/sitemap.xml`;
  let r;
  try {
    r = await fetchText(url, { ua: 'curl/7.0' });
  } catch (err) {
    record(false, 'parse sitemap', err.message);
    return;
  }
  if (r.status !== 200) {
    record(false, 'parse sitemap', `sitemap status ${r.status}`);
    return;
  }
  const locs = [...r.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const missing = EXPECTED_SITEMAP_LOCS.filter((loc) => !locs.includes(loc));
  const unexpected = locs.filter((loc) => !EXPECTED_SITEMAP_LOCS.includes(loc));
  const excludedPresent = EXCLUDED_SITEMAP_LOCS.filter((loc) => locs.includes(loc));
  record(
    locs.length === EXPECTED_SITEMAP_LOCS.length && missing.length === 0 && unexpected.length === 0,
    `sitemap has exact expected <loc> set (${EXPECTED_SITEMAP_LOCS.length} entries)`,
    `actual ${locs.length}; missing ${missing.join(', ') || 'none'}; unexpected ${unexpected.join(', ') || 'none'}`
  );
  record(
    excludedPresent.length === 0,
    'sitemap excludes noindex/client-only routes',
    excludedPresent.length === 0 ? '/legal, /stats absent' : `present ${excludedPresent.join(', ')}`
  );
  for (const loc of locs) {
    // When running locally, rewrite the prod-host URLs in sitemap.xml to BASE_URL
    // so the loc assertions exercise the local server (the sitemap content is
    // canonical production URLs, not request targets).
    const target = BASE_URL === PROD_HOST ? loc : loc.replace(PROD_HOST, BASE_URL);
    let lr;
    try {
      lr = await fetchText(target);
    } catch (err) {
      record(false, `sitemap loc ${loc}`, `fetch threw: ${err.message}`);
      continue;
    }
    record(lr.status === 200, `sitemap loc ${loc} -> 200`, `actual ${lr.status}`);
    record(lr.body.includes('<app-root'), `sitemap loc ${loc} body contains <app-root>`, '');
  }
}

export default async function main() {
  console.log(`[smoke-crawler] BASE_URL=${BASE_URL}`);
  await checkMarketingRoutes();
  await checkCrawlerFiles();
  await checkSitemapLocs();
  console.log('');
  console.log(`[smoke-crawler] passed=${passes.length} failed=${failures.length}`);
  if (failures.length > 0) {
    console.log('[smoke-crawler] FAILURES:');
    for (const f of failures) {
      const suffix = f.detail ? ` (${f.detail})` : '';
      console.log(`  - ${f.label}${suffix}`);
    }
    process.exit(1);
  }
  console.log('[smoke-crawler] all assertions passed');
}

main().catch((err) => {
  console.error('[smoke-crawler] FATAL:', err && err.message ? err.message : err);
  process.exit(2);
});
