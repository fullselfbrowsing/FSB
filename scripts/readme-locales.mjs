// Shared copy for the root README and its translations.
// build-readme-art.mjs writes these blocks into every README between their markers.
// Promo copy comes from the showcase's reviewed XLIFF catalogs, so each language matches the site.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './build-benchmark-assets.mjs';

const read = path => readFileSync(join(ROOT, path), 'utf8');
const registry = read('showcase/angular/src/app/core/i18n/locale-constants.ts');
const unescapeTs = text => text.replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
const record = name => Object.fromEntries([...registry.match(new RegExp(`${name}[^=]*=\\s*\\{([^}]+)\\}`))[1]
  .matchAll(/'([\w-]+)':\s*'([^']*)'/g)].map(m => [m[1], unescapeTs(m[2])]));

export const LOCALES = JSON.parse(registry.match(/LOCALES = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
export const LABELS = record('LOCALE_NATIVE_LABELS');
const SUBPATHS = record('LOCALE_SUBPATHS');
const SITE = 'https://full-selfbrowsing.com';

export const readmePath = locale => locale === 'en' ? 'README.md' : `README.${locale}.md`;

const xml = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const catalogs = new Map();
function catalog(locale) {
  if (!catalogs.has(locale)) {
    const file = `showcase/angular/src/locale/messages${locale === 'en' ? '' : `.${locale}`}.xlf`;
    const tag = locale === 'en' ? 'source' : 'target';
    const units = new Map();
    for (const [, id, body] of read(file).matchAll(/<trans-unit id="([^"]+)"[^>]*>([\s\S]*?)<\/trans-unit>/g)) {
      const text = body.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1];
      if (text !== undefined) units.set(id, xml(text.trim()));
    }
    catalogs.set(locale, units);
  }
  return catalogs.get(locale);
}
function message(locale, id) {
  if (!id) throw new Error('a README block points at a catalog unit that the showcase source no longer declares');
  const text = catalog(locale).get(id);
  if (!text) throw new Error(`showcase catalog ${locale} has no target for ${id}`);
  if (/<x\b/.test(text)) throw new Error(`${id} has a placeholder, which a README cannot show`);
  return text;
}

export function languageRow(current, copy) {
  const summary = copy.languageSummary.replace('{count}', new Intl.NumberFormat(current).format(LOCALES.length));
  const links = LOCALES.map(locale => locale === current
    ? `  <strong>${LABELS[locale]}</strong>`
    : `  <a href="${readmePath(locale)}">${LABELS[locale]}</a>`);
  return ['<p align="center">', `  ${summary}<br>`, links.join(' |\n'), '</p>'].join('\n');
}

// The comparison table from "Why FSB runs inside your Chrome".
const chromePage = read('showcase/angular/src/app/pages/blog-why-fsb-runs-in-chrome/blog-why-fsb-runs-in-chrome-page.component.ts');
const chromeData = JSON.parse(read('showcase/angular/src/app/pages/blog-why-fsb-runs-in-chrome/blog-why-fsb-runs-in-chrome.json'));
const unitIn = (source, key) => source.match(new RegExp(`\\b${key}: (?:\\(\\) => )?\\$localize\`:@@([\\w.-]+):`))?.[1];
function laneUnits(lane) {
  const block = chromePage.match(new RegExp(`\\b${lane}: \\{([^}]+)\\}`))[1];
  return Object.fromEntries(['title', ...chromeData.dimensions].map(key => [key, unitIn(block, key)]));
}
const dimensionBlock = chromePage.match(/dimensions = \{([^}]+)\}/)[1];
const cell = text => text.replace(/\|/g, '\\|');

export function browserAccessTable(locale) {
  const lanes = chromeData.lanes.map(laneUnits);
  const strong = (lane, text) => chromeData.lanes[lanes.indexOf(lane)] === 'extension' ? `**${cell(text)}**` : cell(text);
  const rows = chromeData.dimensions.map(dimension =>
    `| ${cell(message(locale, unitIn(dimensionBlock, dimension)))} | ${lanes.map(lane => strong(lane, message(locale, lane[dimension]))).join(' | ')} |`);
  return [
    `| | ${lanes.map(lane => strong(lane, message(locale, lane.title))).join(' | ')} |`,
    `| --- | ${lanes.map(() => '---').join(' | ')} |`,
    ...rows,
  ].join('\n');
}

// Blog cards in the order of the site's blog index.
const postsIndex = read('showcase/angular/src/app/core/blog/blog-posts.ts');
const postFiles = Object.fromEntries([...postsIndex.matchAll(/import \{ (\w+) \} from '\.\.\/\.\.\/(pages\/[^']+)';/g)]
  .map(m => [m[1], `showcase/angular/src/app/${m[2]}.ts`]));
const listed = name => postsIndex.match(new RegExp(`${name}[^=]*= \\[([^\\]]+)\\]`))[1].split(',').map(s => s.trim()).filter(Boolean);
const order = listed('BLOG_POSTS').flatMap(entry => entry.startsWith('...') ? listed(entry.slice(3)) : [entry]);
const posts = order.map(name => {
  const source = read(postFiles[name]);
  return { path: source.match(/path: '([^']+)'/)[1], title: unitIn(source, 'title'), dek: unitIn(source, 'dek') };
});

const localSite = locale => `${SITE}${SUBPATHS[locale] ? `/${SUBPATHS[locale]}` : ''}`;

const videos = JSON.parse(read('showcase/angular/src/app/core/seo/videos.json'));

export function videoLinks(locale, copy) {
  const demo = videos.nineAgents;
  const title = message(locale, 'nineAgents.meta.title');
  const alt = message(locale, 'nineAgents.og.imageAlt');
  const duration = Math.floor(demo.durationSeconds / 60) + ':' + String(demo.durationSeconds % 60).padStart(2, '0');
  const thumbnail = 'showcase' + new URL(demo.thumbnailUrl).pathname;
  return {
    demo: [
      `<a href="${localSite(locale)}${demo.path}">`,
      `  <img src="${thumbnail}" alt="${alt}" width="480"><br>`,
      `  <strong>${title}</strong> (${duration})`,
      '</a>',
    ].join('\n'),
    setup: `[${copy.watchSetup.replace('{seconds}', videos.onboarding.durationSeconds)}](${localSite(locale)}${videos.onboarding.path})`,
  };
}

export function blogCards(locale) {
  return posts.map(post => `- **[${message(locale, post.title)}](${localSite(locale)}${post.path})**<br>${message(locale, post.dek)}`).join('\n');
}

// The independent write-up of FSB's action receipts, set like the review quote that follows it.
export function researchCallout(locale) {
  const post = posts.find(entry => entry.path === '/blog/action-receipts');
  if (!post) throw new Error('the blog index no longer lists /blog/action-receipts');
  return `> ${message(locale, post.dek)}\n>\n> [${message(locale, post.title)}](${localSite(locale)}${post.path})`;
}

// Copy for the generated install picker, architecture diagram and benchmark table.
// English is the source; readme-i18n.json holds the translations, and a missing key fails the build.
const ENGLISH = {
  languageSummary: 'The extension, website, and README are available in {count} languages.',
  installLabel: 'One command. Pick your agent.',
  watchSetup: 'Watch the {seconds}-second setup',
  pickerAlt: 'The install command cycles through {clients}.',
  claudeCode: 'Restart Claude Code, open `/mcp`, and look for `fsb`. Or install the [Full Self Browsing plugin](https://github.com/fullselfbrowsing/fsb-claude-plugin), which adds the FSB skill with a pinned server: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Use one or the other.',
  codex: 'Start a fresh Codex session. In the CLI, open `/mcp` and find `fsb`.',
  cursor: 'Reload Cursor and open MCP tools in Cursor Settings.',
  moreClients: '<strong>More clients</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline, and OpenClaw',
  openClaw: 'Add the following as a stdio MCP server command in your host configuration.',
  allClients: 'All supported clients',
  archTitle: 'How FSB connects your agent to your browser',
  archDescr: 'Your AI agent calls the local fsb-mcp-server over stdio or Streamable HTTP. The server reaches the extension’s background worker over a WebSocket on localhost. The worker sends page operations to the content script in the task tab, where your sign-ins already live.',
  archAgent: 'Your AI agent',
  archAnyClient: 'any MCP client',
  archComputer: 'Your computer',
  archServer: 'local MCP server',
  archBrowser: 'Your browser · Chrome or Safari',
  archExtension: 'FSB extension',
  archWorker: 'background worker',
  archScript: 'Content script',
  archTab: 'Task tab',
  archSites: 'your signed-in sites',
  archTransport: 'stdio or Streamable HTTP',
  archSocket: 'WebSocket on localhost',
  archLink: 'Bridge architecture in detail',
  benchmarkResult: 'FSB completed **{passed} of {total} tasks ({score})** in the AI-reviewed run. The other scores come from the published leaderboard.',
  agentColumn: 'Agent',
  scoreColumn: 'Average success rate',
};
const translations = JSON.parse(read('scripts/readme-i18n.json'));

export function readmeCopy(locale) {
  const copy = locale === 'en' ? ENGLISH : translations[locale];
  if (!copy) throw new Error(`scripts/readme-i18n.json has no ${locale} entry`);
  const missing = Object.keys(ENGLISH).filter(key => typeof copy[key] !== 'string' || !copy[key].trim());
  if (missing.length) throw new Error(`scripts/readme-i18n.json ${locale} is missing ${missing.join(', ')}`);
  const extra = Object.keys(copy).filter(key => !(key in ENGLISH));
  if (extra.length) throw new Error(`scripts/readme-i18n.json ${locale} has keys English no longer uses: ${extra.join(', ')}`);
  return copy;
}

export function percent(locale, value) {
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value / 100);
}

export const listOf = (locale, items) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(items);

// The high-level picture under ## Architecture. GitHub draws Mermaid natively, so the
// labels stay text a reader can translate, select and search.
export function architectureDiagram(locale, copy) {
  const label = key => {
    if (/["\n]/.test(copy[key])) throw new Error(`${key} in ${locale} cannot hold a quote or a line break inside a Mermaid label`);
    return copy[key];
  };
  return [
    '```mermaid',
    'flowchart TB',
    `    accTitle: ${label('archTitle')}`,
    `    accDescr: ${label('archDescr')}`,
    `    subgraph Agent["${label('archAgent')}"]`,
    `        Client["Claude Code · Codex · Cursor<br/>VS Code · ${label('archAnyClient')}"]`,
    '    end',
    `    subgraph Computer["${label('archComputer')}"]`,
    `        Server["fsb-mcp-server<br/>${label('archServer')}"]`,
    `        subgraph Browser["${label('archBrowser')}"]`,
    // The lane links only through its frame, so Mermaid keeps it left to right inside a
    // top-to-bottom chart that fits the README column.
    '            direction LR',
    `            Worker["${label('archExtension')}<br/>${label('archWorker')}"]`,
    `            Script["${label('archScript')}"]`,
    `            Page["${label('archTab')}<br/>${label('archSites')}"]`,
    '            Worker <--> Script <--> Page',
    '        end',
    '    end',
    `    Client <-->|"${label('archTransport')}"| Server`,
    `    Server <-->|"${label('archSocket')}"| Browser`,
    '    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px',
    '    class Server,Worker fsb',
    '```',
    '',
    `[${copy.archLink}](mcp/docs/runtime.md#bridge-architecture)`,
  ].join('\n');
}
