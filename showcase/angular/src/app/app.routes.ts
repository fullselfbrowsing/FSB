import { Routes } from '@angular/router';
import { loadDashboardRuntime } from './core/dashboard/dashboard-runtime-loader';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home-page.component').then(m => m.HomePageComponent), data: { depth: 'home' } },
  { path: 'about', loadComponent: () => import('./pages/about/about-page.component').then(m => m.AboutPageComponent), data: { depth: 'about' } },
  { path: 'dashboard', loadComponent: () => Promise.all([import('./pages/dashboard/dashboard-page.component'), loadDashboardRuntime()]).then(([m]) => m.DashboardPageComponent) },
  { path: 'agents', loadComponent: () => import('./pages/agents/agents-page.component').then(m => m.AgentsPageComponent), data: { depth: 'agents' } },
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
  { path: 'blog/grok-bot-benchmark', loadComponent: () => import('./pages/blog-grok-bot-benchmark/blog-grok-bot-benchmark-page.component').then(m => m.BlogGrokBotBenchmarkPageComponent) },
  { path: '**', redirectTo: '' },
];
