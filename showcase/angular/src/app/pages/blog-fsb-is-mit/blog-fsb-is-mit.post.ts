import type { EditorialPost } from '../../core/blog/blog-posts';
import DATA from './blog-fsb-is-mit.json';

export const MIT_POST = {
  path: '/blog/fsb-is-mit',
  published: DATA.published,
  readingMinutes: DATA.readingMinutes,
  primarySource: DATA.sources.primary,
  icon: 'fa-solid fa-scale-balanced',
  shortLabel: () => $localize`:@@blog.mit.card.short:MIT license`,
  kicker: () => $localize`:@@blog.mit.card.kicker:Open source`,
  title: () => $localize`:@@blog.mit.card.title:FSB is MIT licensed`,
  dek: () => $localize`:@@blog.mit.card.dek:The Chrome extension, MCP server, and showcase are back under MIT. Here is what you can do with the code and how to update older references.`,
} satisfies EditorialPost;
