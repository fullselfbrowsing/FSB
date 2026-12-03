import type { EditorialPost } from '../../core/blog/blog-posts';
import DATA from './blog-action-receipts.json';

export const RECEIPTS_POST = {
  path: '/blog/action-receipts',
  published: DATA.published,
  readingMinutes: DATA.readingMinutes,
  primarySource: DATA.sources.primary,
  icon: 'fa-solid fa-chart-simple',
  shortLabel: () => $localize`:@@blog.receipts.card.short:Action receipts`,
  kicker: () => $localize`:@@blog.receipts.card.kicker:Research`,
  title: () => $localize`:@@blog.receipts.card.title:What an independent researcher learned from FSB’s action receipts`,
  dek: () => $localize`:@@blog.receipts.card.dek:FSB’s change report inspired Gregory Shevchenko’s action receipts. His controlled browser MCP experiment shows how stable output can help prompt caching.`,
} satisfies EditorialPost;
