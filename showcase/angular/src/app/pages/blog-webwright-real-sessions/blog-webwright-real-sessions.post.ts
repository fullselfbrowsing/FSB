import type { EditorialPost } from '../../core/blog/blog-posts';
import DATA from './blog-webwright-real-sessions.json';

export const WEBWRIGHT_POST = {
  path: '/blog/webwright-real-sessions',
  published: DATA.published,
  readingMinutes: DATA.readingMinutes,
  primarySource: DATA.sources.primary,
  icon: 'fa-solid fa-route',
  shortLabel: () => $localize`:@@blog.webwright.card.short:Webwright`,
  kicker: () => $localize`:@@blog.webwright.card.kicker:Browser architecture`,
  title: () => $localize`:@@blog.webwright.card.title:Webwright and the case for real sessions`,
  dek: () => $localize`:@@blog.webwright.card.dek:Microsoft’s Webwright turns browser work into reusable scripts. FSB connects an MCP client to your existing Chrome profile. Each approach preserves a different kind of state.`,
} satisfies EditorialPost;
