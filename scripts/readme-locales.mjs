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

export function languageRow(current) {
  const links = LOCALES.map(locale => locale === current
    ? `  <strong>${LABELS[locale]}</strong>`
    : `  <a href="${readmePath(locale)}">${LABELS[locale]}</a>`);
  return ['<p align="center">', links.join(' |\n'), '</p>'].join('\n');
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

export function blogCards(locale) {
  const prefix = SUBPATHS[locale] ? `/${SUBPATHS[locale]}` : '';
  return posts.map(post => `- **[${message(locale, post.title)}](${SITE}${prefix}${post.path})**<br>${message(locale, post.dek)}`).join('\n');
}

// Copy for the generated install picker and benchmark table. English is the source;
// readme-i18n.json holds the translations, and a missing key fails the build.
const ENGLISH = {
  chooseClient: 'Choose your client',
  pickerAlt: 'The install command cycles through Claude Code, Codex, and Cursor.',
  claudeCode: 'Restart Claude Code, open `/mcp`, and look for `fsb`. Or install the [Full Self Browsing plugin](https://github.com/fullselfbrowsing/fsb-claude-plugin), which adds the FSB skill with a pinned server: `claude plugin install full-self-browsing --marketplace fullselfbrowsing/fsb-claude-plugin`. Use one or the other.',
  codex: 'Start a fresh Codex session. In the CLI, open `/mcp` and find `fsb`.',
  cursor: 'Reload Cursor and open MCP tools in Cursor Settings.',
  moreClients: '<strong>More clients</strong> · VS Code, Claude Desktop, Antigravity, OpenCode, Cline, and OpenClaw',
  openClaw: 'Add the following as a stdio MCP server command in your host configuration.',
  allClients: 'All supported clients',
  benchmarkResult: 'FSB completed **{passed} of {total} tasks ({score})** in the AI-reviewed run. The other scores come from the published leaderboard.',
  agentColumn: 'Agent',
  scoreColumn: 'Average success rate',
};
const translations = JSON.parse(read('scripts/readme-i18n.json'));

export function readmeCopy(locale) {
  if (locale === 'en') return ENGLISH;
  const copy = translations[locale];
  if (!copy) throw new Error(`scripts/readme-i18n.json has no ${locale} entry`);
  const missing = Object.keys(ENGLISH).filter(key => typeof copy[key] !== 'string' || !copy[key].trim());
  if (missing.length) throw new Error(`scripts/readme-i18n.json ${locale} is missing ${missing.join(', ')}`);
  return copy;
}

export function percent(locale, value) {
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value / 100);
}
