/* The part of the website assistant's contract the browser needs.
   MIRROR of showcase/server/src/concierge/contract.js, which says what each part is
   for. tests/concierge-assistant-contract.test.js compares the two. */

export const ASSISTANT_ASK = '/api/concierge/ask';
export const ASSISTANT_SPEECH = '/api/concierge/speech';
export const ASSISTANT_STATUS = '/api/concierge/status';

export const STEPS = ['searching', 'reading', 'answering'] as const;
export const ACTS = ['goToPage', 'openFaq', 'proposeLink'] as const;

export const LIMITS = {
  QUESTION_CHARS: 600,
  HISTORY_TURNS: 3,
  HISTORY_ANSWER_CHARS: 900,
  ISSUE_TITLE_CHARS: 120,
  ISSUE_BODY_CHARS: 1200,
  SECTION_MAX: 40,
} as const;

/* Links the assistant may offer. It only ever names one; the address is here. */
const REPOSITORY = 'https://github.com/fullselfbrowsing/FSB';
export const LINKS = {
  chromeWebStore: {
    name: 'the Chrome Web Store',
    url: 'https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk',
  },
  releases: { name: 'FSB releases on GitHub', url: `${REPOSITORY}/releases` },
  issues: { name: 'GitHub issues', url: `${REPOSITORY}/issues` },
  newIssue: { name: 'a new GitHub issue', url: `${REPOSITORY}/issues/new` },
  repository: { name: 'the FSB repository', url: REPOSITORY },
  clawhub: { name: 'FSB on ClawHub', url: 'https://clawhub.ai/lakshmanturlapati/full-selfbrowsing' },
  clientGuide: { name: 'the setup guide for each AI client', url: `${REPOSITORY}/blob/main/mcp/docs/clients.md` },
  toolReference: { name: 'the browser tool reference', url: `${REPOSITORY}/blob/main/mcp/docs/browser-tools.md` },
  troubleshootingGuide: { name: 'the troubleshooting guide', url: `${REPOSITORY}/blob/main/mcp/docs/runtime.md` },
} as const;
export type LinkName = keyof typeof LINKS;

export const SUPPORT_QUESTIONS = ['install', 'browsers', 'mcp', 'safety', 'costs'] as const;

/* What a page is called while the assistant goes there. A blog post is `blog-<slug>`. */
export const PAGE_NAMES: Readonly<Record<string, string>> = {
  home: 'Home',
  android: 'Android',
  about: 'About',
  support: 'Support',
  privacy: 'Privacy',
  legal: 'Legal',
  'release-notes': 'Release notes',
  blog: 'the blog',
  lattice: 'Lattice',
  concierge: 'Concierge',
  'phantom-stream': 'PhantomStream',
  prometheus: 'Prometheus',
  sitemaps: 'Sitemaps',
  stats: 'Stats',
};

export type Act =
  | { name: 'goToPage'; args: { page: string; section?: number; heading?: string } }
  | { name: 'openFaq'; args: { id: string } }
  | { name: 'proposeLink'; args: { target: string; issueTitle?: string; issueBody?: string } };

export type AssistantEvent =
  | { event: 'step'; step: (typeof STEPS)[number]; title?: string }
  /* The whole answer so far, not the new part. An empty one takes an aside back. */
  | { event: 'text'; text: string }
  | { event: 'act'; act: Act }
  /* `ignored`: the words were spoken, but not to the assistant. */
  | { event: 'done'; ignored?: true }
  | { event: 'error'; reason: string };

export interface Turn {
  readonly q: string;
  readonly a: string;
}

/** Where a page lives, relative to the site's base. Null for an id that is no page. */
export function pathOfPage(id: string): string | null {
  if (id === 'home') return '/';
  if (/^blog-[a-z0-9-]+$/.test(id)) return `/blog/${id.slice(5)}`;
  return Object.hasOwn(PAGE_NAMES, id) ? `/${id}` : null;
}

/** The page id of an address on this site, the way the server knows it. */
export function pageOfPath(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return clean === '' ? 'home' : clean.replace(/\//g, '-');
}
