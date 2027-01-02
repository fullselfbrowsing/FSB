// Shared copy for the root README and its translations.
// build-readme-art.mjs writes these blocks into every README between their markers.
// Promo copy comes from the showcase's reviewed XLIFF catalogs, so each language matches the site.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './build-benchmark-assets.mjs';
import { SHOWN_WIDTH, clip, still } from './build-readme-phones.mjs';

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

// The Android app, below the video: its setup, then an agent at work in the clock, both in the README's language. Each phone
// links to its part of the site's Android page. The two stay side by side: a narrow screen gets a smaller size from its own sources.
export function androidScreens(locale) {
  const page = `${localSite(locale)}/android`;
  const sources = (name, screen = [], size = '') => [
    [still, 'dark', ['(prefers-color-scheme: dark)', '(prefers-reduced-motion: reduce)']],
    [still, 'light', ['(prefers-reduced-motion: reduce)']],
    [clip, 'dark', ['(prefers-color-scheme: dark)']],
    [clip, 'light', []],
  ].map(([file, theme, media]) => {
    const when = [...screen, ...media].join(' and ');
    return `    <source${when && ` media="${when}"`}${file === clip ? ' type="image/avif"' : ''} srcset="${file(name, theme, locale)}"${size}>`;
  });
  const phone = (name, unit, href) => [
    `  <a href="${href}"><picture>`,
    ...sources(name, ['(max-width: 560px)'], ' width="128"'),
    ...sources(name),
    // The image itself is the still, for a browser that cannot show AVIF.
    // A space between the image and the end of the link would show up underlined.
    `    <img src="${still(name, 'light', locale)}" alt="${message(locale, unit).replace(/"/g, '&quot;')}" width="${SHOWN_WIDTH}" hspace="8"></picture></a>`,
  ];
  return [
    // The video above is not a paragraph, so it leaves no space below its title.
    '<p align="center">',
    '  <br>',
    ...phone('setup', 'android.film.onboarding', `${page}#setup`),
    ...phone('demo', 'android.film.home', page),
    '  <br>',
    `  ${message(locale, 'android.hero.lead')}<br>`,
    `  <a href="${page}"><strong>${message(locale, 'site.getAndroidApp')}</strong></a>`,
    '</p>',
  ].join('\n');
}

// A unit with bold words, a link or untranslated names in it, as markup a README can show. Bold is <strong>,
// because ** does not close beside Chinese and Japanese punctuation.
function rich(locale, id) {
  const text = catalog(locale).get(id);
  if (!text) throw new Error(`showcase catalog ${locale} has no target for ${id}`);
  return text.replace(/\u2060/g, '').replace(/<x id="(START|CLOSE)_(\w+?)(?:_\d+)?" ctype="[\w-]+" equiv-text="([\s\S]*?)"\/>/g, (_, end, kind, source) => {
    if (kind === 'TAG_SPAN') return '';
    if (kind === 'BOLD_TEXT') return end === 'START' ? '<strong>' : '</strong>';
    if (kind === 'LINK') return end === 'START' ? `<a href="${source.match(/href="([^"]+)"/)[1]}">` : '</a>';
    throw new Error(`${id} has a ${kind} placeholder, which a README cannot show`);
  });
}

// Putting the app on the phone, step by step as on the site, so its button names match the app in each language.
export function androidSetup(locale) {
  const step = name => rich(locale, `android.setup.${name}`);
  return [
    `1. **${step('install.title')}** · [${message(locale, 'site.getAndroidApp')}](${localSite(locale)}/android#download)<br>${step('install.body')}`,
    `2. **${step('turnOn.title')}**<br>${step('turnOn.body')}<br>**${step('blocked.q')}** ${step('blocked.a')}`,
    `3. **[${step('agent.title')}](#connect-your-agent)**`,
    `4. **${step('pair.title')}**<br>${step('pair.body')}`,
  ].join('\n');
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
  archTitle: 'How FSB connects your agent to your browser and your phone',
  archDescr: 'Your AI agent calls the local fsb-mcp-server over stdio or Streamable HTTP. The server reaches the extension’s background worker over a WebSocket on localhost. The worker sends page operations to the content script in the task tab, where your sign-ins already live. The same server reaches the FSB app on an Android phone over encrypted Wi-Fi or the USB cable, and the app’s accessibility service reads and acts in the app on screen.',
  archAgent: 'Your AI agent',
  archAnyClient: 'any MCP client',
  archComputer: 'Your computer',
  archServer: 'local MCP server',
  archBrowser: 'Your browser',
  archExtension: 'FSB extension',
  archWorker: 'background worker',
  archScript: 'Content script',
  archTab: 'Task tab',
  archSites: 'your signed-in sites',
  archPhone: 'Your Android phone',
  archService: 'accessibility service',
  archScreen: 'The app on screen',
  archApps: 'your signed-in apps',
  archTransport: 'stdio or Streamable HTTP',
  archSocket: 'WebSocket on localhost',
  archPairing: 'Wi-Fi or USB',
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
    // Declared before the computer, which puts the phone on its right.
    `    subgraph Phone["${label('archPhone')}"]`,
    `        App["FSB for Android<br/>${label('archService')}"]`,
    `        Screen["${label('archScreen')}<br/>${label('archApps')}"]`,
    '        App <--> Screen',
    '    end',
    `    subgraph Computer["${label('archComputer')}"]`,
    `        Server["fsb-mcp-server<br/>${label('archServer')}"]`,
    `        subgraph Browser["${label('archBrowser')}"]`,
    `            Worker["${label('archExtension')}<br/>${label('archWorker')}"]`,
    `            Script["${label('archScript')}"]`,
    `            Page["${label('archTab')}<br/>${label('archSites')}"]`,
    '            Worker <--> Script <--> Page',
    '        end',
    '    end',
    `    Client <-->|"${label('archTransport')}"| Server`,
    // Links to the boxes, not to the frames around them: Mermaid paints a linked frame over
    // the labels beside it. Browser and phone both run top to bottom, so side by side they fit
    // the README column at full text size.
    `    Server <-->|"${label('archSocket')}"| Worker`,
    `    Server <-->|"${label('archPairing')}"| App`,
    '    classDef fsb fill:#ff6b35,stroke:#e55a2b,color:#0f172a,stroke-width:2px',
    '    class Server,Worker,App fsb',
    '```',
    '',
    `[${copy.archLink}](mcp/docs/runtime.md#bridge-architecture)`,
  ].join('\n');
}
