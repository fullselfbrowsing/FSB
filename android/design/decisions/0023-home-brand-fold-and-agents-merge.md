# 0023. Home takes over the Agents page, and the Home logo folds the name into the mark

- Status: Accepted
- Date: 2026-12-02

## Context and problem statement

The owner's "FSB Showcase 3D" canvas of 1 December 2026 merged Home and Agents into one page and retired the Agents page. The new Home opens on the Agents intro ("Give your agent a real browser."), then shows Your agents, the Online-Mind2Web leaderboard, Works with all, Native APIs, Get started and the site index. The "Full Self-Browsing" heading that opened the old Home is gone from the page; instead the nav logo reads Full Self-Browsing on the intro and folds into the FSB mark. Two shared rules stood in the way: every wordmark had to be one `.fsb-row` holding F, S and B together, and `/agents` was a depth page in the shell, the sitemap and every footer.

## Considered options

1. Port the canvas as drawn: one merged Home, `/agents` redirected home, the fold in the nav, and one named exception in the wordmark rule for the fold.
2. Keep `/agents` beside the new Home and port only Home's changes.
3. Keep the old Home heading and drop the fold.

## Decision outcome

Chosen option 1, as the owner drew it.

## Consequences

- **The merged Home.** Seven planes, in this order: Intro (the agents hero and the agent, FSB and browser flow strip), Your agents, Benchmark, Works with all, Native APIs, Get started, Index. The old Home hero, Without vision, One engine and Open source planes are gone, and so are the Agents page's Power, Skill and connect, and Use cases planes. The planes Home took keep their `agents.*` message ids, so their translations carried over. The intro buttons are Home's Get Started and See it in Action; Get started's are Install now (the store, with the detected browser's icon), See source (the repository) and Add to your agent (ClawHub). On Home `.btn-primary` is the solid brand orange, not the gradient, because the gradient's light end left the white label hard to read.
- **Home's heading is the intro title.** The page's `<h1>` is "Give your agent a real browser.", not the brand. The brand stays in the title, in the WebSite structured data (`alternateName`) and in the nav link, which is named "Full Self-Browsing" and spells it out in `translate="no"` text. `verify-marketing-i18n-seo.mjs` checks all three; the reviewed tagline fixture moved to `agents.hero.subtitle`.
- **/agents is retired.** fsb-server answers `/agents`, `/agents/`, `/agents.html` and `/<locale>/agents` with a permanent redirect to the matching home, beside `/dashboard`. Shipped extensions still link to `/agents` (onboarding's agents card, the control panel's MCP guide) and land on Home. Support's FAQ links and answers point to Home's Your agents plane (`/#works-with`), which holds the install, connect and `doctor` sentence. `tests/agents-page-retired.test.js` keeps the page, its routes, links and catalog units from coming back.
- **The brand fold.** `layout/brand-fold` draws the Home logo; other pages keep the static mark. The whole name shows on the intro for 2.2 seconds after it opens, then folds; leaving the intro folds it at once, coming back opens it for another 2.2 seconds, and hovering the logo or reaching it with the keyboard (`:focus-visible`) opens it. F: a scan line wipes the bold F into the thin wordmark F. S: a white sweep crosses the orange S, which settles into the heavy wordmark S. B: the text B dissolves while the mark's B outline is traced, then fills. The scan line plays only after the first fold, so a fresh load starts quietly on the whole name. Prerender draws the whole name, which needs no measuring. Under reduced motion the name and the mark trade places at once. At 768px and below the logo stays hidden on depth pages, so phones do not show the fold.
- **The one split wordmark.** In the fold, F, S and B each sit alone in their own `.fsb-row` (as `.fsbx-m`), so each can trade places with its letter, and the B's path carries `pathLength="1"` for the outline trace. A hidden whole copy (`.fsbx-ref`) gives the folded B its landing spot, so the folded mark lands where the static mark sits on every other page. The parts still take their look from `fsb-wordmark.css`; the fold's own sheet styles only the wrappers and the B's outline, never `.fsb-f`, `.fsb-s` or `.fsb-b`. `fsb-wordmark-parity.test.js` accepts exactly this split: one F part, one S part, a B part in `.fsbx-m.fsb-row`, and the whole hidden copy, in one file.
- **A motion exception.** The S settles with a slight overshoot (`cubic-bezier(.2, 1.5, .4, 1)` over 231ms). That follows the owner's drawing. The motion rules discourage overshoot, so this records it as a deliberate exception.
- **What is unchanged.** Works with all, the leaderboard and Native APIs are the planes the old Home had, with their data, structured data and checks. The live tool count, client lists and benchmark figures stay as the site has them; the canvas carried older ones.
- **Not ported.** The canvas also merged About's two action library planes into one and added a pointer guard (`.fsb-nohover`) that turns hover off until the mouse really moves. They wait for their own change; the guard needs a touch rule first, since a touch screen never moves a mouse.

## Evidence

- [home-page.component.html](../../showcase/angular/src/app/pages/home/home-page.component.html), [home-page.component.ts](../../showcase/angular/src/app/pages/home/home-page.component.ts), [home-page.component.scss](../../showcase/angular/src/app/pages/home/home-page.component.scss)
- [brand-fold.component.ts](../../showcase/angular/src/app/layout/brand-fold/brand-fold.component.ts), [brand-fold.component.scss](../../showcase/angular/src/app/layout/brand-fold/brand-fold.component.scss), [depth-state.service.ts](../../showcase/angular/src/app/layout/depth/depth-state.service.ts)
- [server.js](../../showcase/server/server.js) `RETIRED_PAGE_ROUTES`
- `tests/agents-page-retired.test.js`, `tests/fsb-wordmark-parity.test.js`, `showcase/angular/scripts/verify-marketing-i18n-seo.mjs`
