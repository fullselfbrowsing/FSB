import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home-page.component').then(m => m.HomePageComponent), data: { depth: 'home' } },
  { path: 'about', loadComponent: () => import('./pages/about/about-page.component').then(m => m.AboutPageComponent), data: { depth: 'about' } },
  { path: 'release-notes', loadComponent: () => import('./pages/release-notes/release-notes-page.component').then(m => m.ReleaseNotesPageComponent) },
  { path: 'privacy', loadComponent: () => import('./pages/privacy/privacy-page.component').then(m => m.PrivacyPageComponent), data: { depth: 'privacy' } },
  { path: 'support', loadComponent: () => import('./pages/support/support-page.component').then(m => m.SupportPageComponent), data: { depth: 'support' } },
  { path: 'stats', loadComponent: () => import('./pages/stats/stats-page.component').then(m => m.StatsPageComponent), data: { shellless: true } },
  { path: 'lattice', loadComponent: () => import('./pages/lattice/lattice-page.component').then(m => m.LatticePageComponent), data: { shellless: true } },
  { path: 'concierge', loadComponent: () => import('./pages/concierge/concierge-page.component').then(m => m.ConciergePageComponent), data: { shellless: true } },
  { path: 'phantom-stream', loadComponent: () => import('./pages/phantom-stream/phantom-stream-page.component').then(m => m.PhantomStreamPageComponent), data: { shellless: true } },
  { path: 'prometheus', loadComponent: () => import('./pages/prometheus/prometheus-page.component').then(m => m.PrometheusPageComponent), data: { shellless: true } },
  { path: 'sitemaps', loadComponent: () => import('./pages/sitemaps/sitemaps-page.component').then(m => m.SiteMapsPageComponent) },
  { path: 'legal', loadComponent: () => import('./pages/legal/legal-page.component').then(m => m.LegalPageComponent) },
  { path: 'blog', loadComponent: () => import('./pages/blog/blog-index-page.component').then(m => m.BlogIndexPageComponent) },
  { path: 'blog/fsb-is-mit', loadComponent: () => import('./pages/blog-fsb-is-mit/blog-fsb-is-mit-page.component').then(m => m.BlogFsbIsMitPageComponent) },
  { path: 'blog/claude-code-real-chrome', loadComponent: () => import('./pages/blog-claude-code-real-chrome/blog-claude-code-real-chrome-page.component').then(m => m.BlogClaudeCodeRealChromePageComponent) },
  { path: 'blog/action-receipts', loadComponent: () => import('./pages/blog-action-receipts/blog-action-receipts-page.component').then(m => m.BlogActionReceiptsPageComponent) },
  { path: 'blog/webwright-real-sessions', loadComponent: () => import('./pages/blog-webwright-real-sessions/blog-webwright-real-sessions-page.component').then(m => m.BlogWebwrightRealSessionsPageComponent) },
  { path: 'blog/why-fsb-runs-in-chrome', loadComponent: () => import('./pages/blog-why-fsb-runs-in-chrome/blog-why-fsb-runs-in-chrome-page.component').then(m => m.BlogWhyFsbRunsInChromePageComponent) },
  { path: 'blog/grok-bot-benchmark', loadComponent: () => import('./pages/blog-grok-bot-benchmark/blog-grok-bot-benchmark-page.component').then(m => m.BlogGrokBotBenchmarkPageComponent) },
  { path: '**', redirectTo: '' },
];
