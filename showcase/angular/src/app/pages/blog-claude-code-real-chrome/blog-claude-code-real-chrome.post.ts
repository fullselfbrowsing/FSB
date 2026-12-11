import type { EditorialPost } from '../../core/blog/blog-posts';
import DATA from './blog-claude-code-real-chrome.json';

export const CLAUDE_POST = {
  path: '/blog/claude-code-real-chrome',
  published: DATA.published,
  readingMinutes: DATA.readingMinutes,
  primarySource: DATA.sources.primary,
  icon: 'fa-solid fa-terminal',
  shortLabel: () => $localize`:@@blog.claude.card.short:Claude Code`,
  kicker: () => $localize`:@@blog.claude.card.kicker:Setup guide`,
  title: () => $localize`:@@blog.claude.card.title:Give Claude Code your real Chrome`,
  dek: () => $localize`:@@blog.claude.card.dek:Connect Claude Code to the Chrome profile you already use. Install FSB, register the browser MCP server, and try your first signed-in workflow.`,
} satisfies EditorialPost;
