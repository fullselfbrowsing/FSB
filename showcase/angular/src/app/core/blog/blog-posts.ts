/** One published post. `path` is the route without a locale prefix. */
export interface BlogPost {
  readonly path: string;
  /**
   * A short name for tight spaces such as the footer's Blog column. A function, not a string:
   * the shell imports this file eagerly, and a module-level $localize runs before the server
   * has installed $localize (route extraction fails with "$localize is not defined").
   */
  readonly shortLabel: () => string;
}

/**
 * Every published post, newest first. Posts can be about anything; the footers list the
 * newest few, and the blog index links them all. Adding a post: its route (app.routes.ts and
 * app.routes.server.ts, plus the crawler lists), its page, its card on the index, and an
 * entry here.
 */
export const BLOG_POSTS: readonly BlogPost[] = [
  {
    path: '/blog/grok-bot-benchmark',
    shortLabel: () => $localize`:@@blog.post.grokBotBenchmark.short:Grok Bot benchmark`,
  },
];

/** How many posts a footer lists before its "All posts" link. */
export const FOOTER_POST_COUNT = 3;

export const FOOTER_POSTS: readonly BlogPost[] = BLOG_POSTS.slice(0, FOOTER_POST_COUNT);
