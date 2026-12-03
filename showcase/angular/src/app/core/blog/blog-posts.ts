import { MIT_POST } from '../../pages/blog-fsb-is-mit/blog-fsb-is-mit.post';
import { CLAUDE_POST } from '../../pages/blog-claude-code-real-chrome/blog-claude-code-real-chrome.post';
import { RECEIPTS_POST } from '../../pages/blog-action-receipts/blog-action-receipts.post';
import { WEBWRIGHT_POST } from '../../pages/blog-webwright-real-sessions/blog-webwright-real-sessions.post';
import { CHROME_POST } from '../../pages/blog-why-fsb-runs-in-chrome/blog-why-fsb-runs-in-chrome.post';
import { GROK_POST } from '../../pages/blog-grok-bot-benchmark/blog-grok-bot-benchmark.post';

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

export const EDITORIAL_POSTS = [
  MIT_POST,
  CLAUDE_POST,
  RECEIPTS_POST,
  WEBWRIGHT_POST,
  CHROME_POST,
] as const;

export const BLOG_POSTS: readonly BlogPost[] = [
  ...EDITORIAL_POSTS,
  GROK_POST,
];

export const FOOTER_POST_COUNT = 3;
export const FOOTER_POSTS = BLOG_POSTS.slice(0, FOOTER_POST_COUNT);
