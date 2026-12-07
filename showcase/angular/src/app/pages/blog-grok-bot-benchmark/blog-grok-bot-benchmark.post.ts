import type { BlogPost } from '../../core/blog/blog-posts';
import DATA from './grok-bot-benchmark-2026-11-24.json';

export const GROK_POST = {
  path: '/blog/grok-bot-benchmark',
  published: DATA.published,
  readingMinutes: DATA.readingMinutes,
  shortLabel: () => $localize`:@@blog.post.grokBotBenchmark.short:Grok Bot benchmark`,
  kicker: () => $localize`:@@blog.grok.kicker:Benchmark`,
  title: () => $localize`:@@blog.index.postTitle:Grok Bot benchmarked FSB against its own browser`,
  dek: () => $localize`:@@blog.grok.card.dek:Grok Bot compared FSB with its screenshot browser on the same tasks. The published summary gives overall and category results, selected task results, and caveats.`,
  icon: 'fa-solid fa-chart-simple',
} satisfies BlogPost;
