import type { EditorialPost } from '../../core/blog/blog-posts';
import DATA from './blog-why-fsb-runs-in-chrome.json';

export const CHROME_POST = {
  path: '/blog/why-fsb-runs-in-chrome',
  published: DATA.published,
  readingMinutes: DATA.readingMinutes,
  primarySource: DATA.sources.primary,
  icon: 'fa-solid fa-window-maximize',
  shortLabel: () => $localize`:@@blog.chrome.card.short:Inside Chrome`,
  kicker: () => $localize`:@@blog.chrome.card.kicker:Browser architecture`,
  title: () => $localize`:@@blog.chrome.card.title:Why FSB runs inside your Chrome`,
  dek: () => $localize`:@@blog.chrome.card.dek:FSB works through a Chrome extension in your existing browser profile. See how that compares with headless browsers and CDP attach, and what each extension permission does.`,
} satisfies EditorialPost;
