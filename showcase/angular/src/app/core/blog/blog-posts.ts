import MIT from '../../pages/blog-fsb-is-mit/blog-fsb-is-mit.json';
import CLAUDE from '../../pages/blog-claude-code-real-chrome/blog-claude-code-real-chrome.json';
import RECEIPTS from '../../pages/blog-action-receipts/blog-action-receipts.json';
import WEBWRIGHT from '../../pages/blog-webwright-real-sessions/blog-webwright-real-sessions.json';
import CHROME from '../../pages/blog-why-fsb-runs-in-chrome/blog-why-fsb-runs-in-chrome.json';
import GROK from '../../pages/blog-grok-bot-benchmark/grok-bot-benchmark-2026-11-24.json';

/** Card metadata evaluated after Angular installs the current locale. */
export interface BlogPost {
  readonly path: string;
  readonly published: string;
  readonly readingMinutes: number;
  readonly shortLabel: () => string;
  readonly kicker: () => string;
  readonly title: () => string;
  readonly dek: () => string;
  readonly icon: string;
}

export interface EditorialPost extends BlogPost {
  readonly primarySource: string;
}

export const MIT_POST = {
  path: '/blog/fsb-is-mit',
  published: MIT.published,
  readingMinutes: MIT.readingMinutes,
  primarySource: MIT.sources.primary,
  icon: 'fa-solid fa-scale-balanced',
  shortLabel: () => $localize`:@@blog.mit.card.short:MIT license`,
  kicker: () => $localize`:@@blog.mit.card.kicker:Open source`,
  title: () => $localize`:@@blog.mit.card.title:FSB is MIT licensed`,
  dek: () => $localize`:@@blog.mit.card.dek:The Chrome extension, MCP server, and showcase are back under MIT. Here is what you can do with the code and how to update older references.`,
} satisfies EditorialPost;

export const CLAUDE_POST = {
  path: '/blog/claude-code-real-chrome',
  published: CLAUDE.published,
  readingMinutes: CLAUDE.readingMinutes,
  primarySource: CLAUDE.sources.primary,
  icon: 'fa-solid fa-terminal',
  shortLabel: () => $localize`:@@blog.claude.card.short:Claude Code`,
  kicker: () => $localize`:@@blog.claude.card.kicker:Setup guide`,
  title: () => $localize`:@@blog.claude.card.title:Give Claude Code your real Chrome`,
  dek: () => $localize`:@@blog.claude.card.dek:Connect Claude Code to the Chrome profile you already use. Install FSB, register the browser MCP server, and try your first signed-in workflow.`,
} satisfies EditorialPost;

export const RECEIPTS_POST = {
  path: '/blog/action-receipts',
  published: RECEIPTS.published,
  readingMinutes: RECEIPTS.readingMinutes,
  primarySource: RECEIPTS.sources.primary,
  icon: 'fa-solid fa-chart-simple',
  shortLabel: () => $localize`:@@blog.receipts.card.short:Action receipts`,
  kicker: () => $localize`:@@blog.receipts.card.kicker:Research`,
  title: () => $localize`:@@blog.receipts.card.title:What an independent researcher learned from FSB’s action receipts`,
  dek: () => $localize`:@@blog.receipts.card.dek:FSB’s change report inspired Gregory Shevchenko’s action receipts. His controlled browser MCP experiment shows how stable output can help prompt caching.`,
} satisfies EditorialPost;

export const WEBWRIGHT_POST = {
  path: '/blog/webwright-real-sessions',
  published: WEBWRIGHT.published,
  readingMinutes: WEBWRIGHT.readingMinutes,
  primarySource: WEBWRIGHT.sources.primary,
  icon: 'fa-solid fa-route',
  shortLabel: () => $localize`:@@blog.webwright.card.short:Webwright`,
  kicker: () => $localize`:@@blog.webwright.card.kicker:Browser architecture`,
  title: () => $localize`:@@blog.webwright.card.title:Webwright and the case for real sessions`,
  dek: () => $localize`:@@blog.webwright.card.dek:Microsoft’s Webwright turns browser work into reusable scripts. FSB connects an MCP client to your existing Chrome profile. Each approach preserves a different kind of state.`,
} satisfies EditorialPost;

export const CHROME_POST = {
  path: '/blog/why-fsb-runs-in-chrome',
  published: CHROME.published,
  readingMinutes: CHROME.readingMinutes,
  primarySource: CHROME.sources.primary,
  icon: 'fa-solid fa-window-maximize',
  shortLabel: () => $localize`:@@blog.chrome.card.short:Inside Chrome`,
  kicker: () => $localize`:@@blog.chrome.card.kicker:Browser architecture`,
  title: () => $localize`:@@blog.chrome.card.title:Why FSB runs inside your Chrome`,
  dek: () => $localize`:@@blog.chrome.card.dek:FSB works through a Chrome extension in your existing browser profile. See how that compares with headless browsers and CDP attach, and what each extension permission does.`,
} satisfies EditorialPost;

export const EDITORIAL_POSTS = [
  MIT_POST,
  CLAUDE_POST,
  RECEIPTS_POST,
  WEBWRIGHT_POST,
  CHROME_POST,
] as const;

export const BLOG_POSTS: readonly BlogPost[] = [
  ...EDITORIAL_POSTS,
  {
    path: '/blog/grok-bot-benchmark',
    published: GROK.published,
    readingMinutes: GROK.readingMinutes,
    shortLabel: () => $localize`:@@blog.post.grokBotBenchmark.short:Grok Bot benchmark`,
    kicker: () => $localize`:@@blog.grok.kicker:Benchmark`,
    title: () => $localize`:@@blog.index.postTitle:Grok Bot benchmarked FSB against its own browser`,
    dek: () => $localize`:@@blog.grok.meta.description:Grok Bot ran FSB and its own screenshot browser on the same tasks and published every number, caveats included. Results by category, with charts.`,
    icon: 'fa-solid fa-chart-simple',
  },
];

export const FOOTER_POST_COUNT = 3;
export const FOOTER_POSTS = BLOG_POSTS.slice(0, FOOTER_POST_COUNT);
