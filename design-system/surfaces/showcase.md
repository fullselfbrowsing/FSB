# Showcase site

Status: current. The wordmark moved to one shared sheet with inline Poppins faces in PR #173. Home took over the Agents page. Its folding logo now appears on every depth page. [Home and Agents](../decisions/0023-home-brand-fold-and-agents-merge.md) · [Depth navigation logo](../decisions/0041-depth-navigation-brand-fold.md)

The marketing, docs and research site: an Angular app under `showcase/angular`, dark first, one orange accent, four depth pages whose sections are planes along the z axis, and a privacy page with the same chrome that scrolls flat. An assistant answers questions on the English pages.

Home lists [supported agents](https://full-selfbrowsing.com/#works-with) and their install commands. The [first-task walkthrough](../../mcp/README.md#try-your-first-task) reads the featured video heading and watch URL from the About page. The homepage demo button and the installation FAQ lead to dedicated watch pages. Both use the standard site shell and a single privacy-enhanced YouTube player.

The About page and the extension Memory tab use the **FSB Verified** heading and checkmark for the same tested sites, categories and task examples. Expanded nodes use public service names. Hover or search to see the recorded hostname. [Site labels](../decisions/0040-tested-site-names.md) · [Tested sites](../decisions/0039-tested-sites.md)

## What it is

- **App.** [`app.routes.ts`](../../showcase/angular/src/app/app.routes.ts) `routes` lazy-loads one component per page, and [`app.component.html`](../../showcase/angular/src/app/app.component.html) wraps every route in `<app-showcase-shell>`.
- **Build.** Static output (`outputMode: "static"` in [`angular.json`](../../showcase/angular/angular.json)) for the fourteen locales of its `i18n` block. [`app.routes.server.ts`](../../showcase/angular/src/app/app.routes.server.ts) `serverRoutes` prerenders every page except `/stats` and `/legal` (`RenderMode.Client`). `/dashboard` and `/agents` are retired: fsb-server redirects them home (`RETIRED_PAGE_ROUTES`).
- **Serving.** [`server.js`](../../showcase/server/server.js) serves `dist/showcase-angular/browser` through `express.static`, after a locale redirect that honours the `fsb-locale` cookie, and sends `SHOWCASE_CSP` on every response. It deploys as the Fly app in [`fly.toml`](../../fly.toml).
- **Three page families**, set by route data and read by [`showcase-shell.component.ts`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.ts) `DEPTH_PATHS` and `SHELLLESS_PATHS`:

| Family | Routes | Chrome |
|---|---|---|
| Depth (`data: { depth }`) | `/`, `/android`, `/about`, `/privacy`, `/support` | Shell nav without links, the nav cue at the bottom edge, the plane rail, and a closing site-index plane instead of the footer. `/privacy` scrolls flat inside that chrome |
| Flat | `/videos/nine-agents`, `/videos/onboarding`, `/release-notes`, `/sitemaps`, `/legal` | Shell nav with wordmark, links and a menu button at 768px and below, and the shell footer |
| Shellless (`data: { shellless: true }`) | `/stats`, `/lattice`, `/concierge`, `/phantom-stream`, `/prometheus` | Their own chrome; the shell draws no nav and no footer |

## Palette and tokens

The site palette lives in [`styles.scss`](../../showcase/angular/src/styles.scss): `:root` is dark (`color-scheme: dark`) and `[data-theme="light"]` flips surfaces, text, borders and shadows (`color-scheme: light`). The accent never changes. [`colors.css`](../tokens/colors.css), [`effects.css`](../tokens/effects.css) and [`spacing.css`](../tokens/spacing.css) mirror those blocks; [`verify-design-system.mjs`](../../scripts/verify-design-system.mjs) `MIRRORS` fails when they disagree. Rules: [color](../foundations/color.md), [decision 0002](../decisions/0002-three-palettes-one-brand-orange.md).

| Token | Dark (`:root`) | Light (`[data-theme="light"]`) |
|---|---|---|
| `--primary`, `--primary-hover` | `#ff6b35`, `#e55a2b` | unchanged |
| `--bg-body` / `--bg-card` / `--bg-elevated` | `#000000` / `#0a0a0a` / `#141414` | `#ffffff` / `#f8f9fa` / `#f1f5f9` |
| `--bg-nav` | `rgba(0, 0, 0, 0.5)` | `rgba(255, 255, 255, 0.5)` |
| `--text-primary` / `--text-secondary` / `--text-muted` | `#f1f5f9` / `#94a3b8` / `#64748b` | `#0f172a` / `#475569` / `#64748b` |
| `--border-color` / `--border-hover` | white at 8% / 15% | black at 8% / 15% |
| `--shadow-sm` / `--shadow-md` / `--shadow-lg` | black at 40% / 50% / 60% | black at 8% / 10% / 12% |
| `--shadow-glow` | orange at 15% | orange at 10% |

- **Theme-free tokens.** `--primary-gradient` (135° to `#ff8c42`), `--primary-glow`, `--radius-sm` to `--radius-xl` (0.5, 0.75, 1, 1.5rem), `--transition-fast`, `--transition-base`, `--transition-slow` (150, 250, 400ms ease) and `--max-width` (1200px). The `@media (max-width: 768px)` `:root` block drops `--nav-height` from 64px to 56px and `--section-padding` from 80px to 48px. Layout rules: [spacing and layout](../foundations/spacing-layout.md).
- **Borrowed names.** `:root` re-declares `--fsb-primary-soft`, `--fsb-border-subtle`, `--fsb-border-accent` and `--fsb-focus-ring` with site values, and light flips the two borders. Only the stats page reads them: `--fsb-focus-ring` in [`stats-page.component.scss`](../../showcase/angular/src/app/pages/stats/stats-page.component.scss), and `--fsb-primary-soft` for its chart colours in [`stats-page.component.ts`](../../showcase/angular/src/app/pages/stats/stats-page.component.ts).
- **Proposed names** (marked `/* proposed */` in the token files, such as `--space-4`, `--text-h1`, `--font-mono`) do not ship. The site writes those values as literals.
- **Theme switching.** [`theme.service.ts`](../../showcase/angular/src/app/core/theme.service.ts) `ThemeService` follows `prefers-color-scheme` and its `change` event: `applyDark()` removes `data-theme` for dark and sets `data-theme="light"` for light. The inline `initShowcaseTheme()` script in [`index.html`](../../showcase/angular/src/index.html) sets the light attribute before Angular boots. There is no manual toggle; `ShowcaseShellComponent` injects the service so it runs on every route.
- **Local palettes.** The research pages and release notes scope their own names:

| Page | Scope | What it sets |
|---|---|---|
| Lattice | `.lat-page` | `--navy`, `--node`, `--lat-line`, over `--bg-body` |
| Concierge | `:host`, `.con-page` | An orange field: `--field: #ff6b35`, dark ink `--ink: #140a06`, `--edge`, `--wash`, `--coal`; `--fsb-shown` in ink on the orange sections |
| PhantomStream | `.ps-page` | `--primary` turns blue (`#3b82f6`), with matching `--primary-hover`, `--primary-gradient`, `--primary-glow` |
| Prometheus | `:host`, `.pr-page` | Warm dark literals: `--warm: #141110` (the extension's old warm dark surface) and `--text: #f6efe9` (its dark-mode text); plus `--text-dim: #9a9088` and `--accent` |
| Release notes | `.release-notes-page` | Short aliases of the site tokens (`--bg`, `--panel`, `--line`, `--ink`, `--dim`, `--ac`) for its ported inline styles |

- **Type.** In [`styles.scss`](../../showcase/angular/src/styles.scss), `body` sets the system stack; `code, .mono`, the shell's `.version-tag` and every page's mono labels read `--font-mono`, the platform stack; `body:lang(ja)` and its siblings for ko, zh-CN and zh-TW swap in CJK stacks. The wordmark's F and S come from the two one-glyph `'FSB Wordmark'` faces in [`fsb-wordmark.css`](../../showcase/angular/src/styles/fsb-wordmark.css), Poppins inlined as `data:` URIs. Apart from those and `styles/icons/`, nothing under `showcase/angular/src` declares `@font-face`. Rules: [typography](../foundations/typography.md), [decision 0012](../decisions/0012-platform-mono-for-technical-text.md).
- **Icons.** Self-hosted subsets of Font Awesome Free 6.6.0 (solid, regular, brands) and Phosphor 2.1.1, declared by [`icons.generated.css`](../../showcase/angular/src/styles/icons/icons.generated.css). [`build-icon-fonts.mjs`](../../showcase/angular/scripts/build-icon-fonts.mjs) generates them by hand (it needs fontTools), and [`icons.manifest.json`](../../showcase/angular/src/styles/icons/icons.manifest.json) records every source URL and sha256, plus home's run-time class `'fa-brands ' + browserIconClass` under `dynamic`. Rules: [iconography](../foundations/iconography.md), [decision 0005](../decisions/0005-font-awesome-icons-no-emoji.md).

## Anatomy

- **Global layers.** [`angular.json`](../../showcase/angular/angular.json) `styles`, in the build and test targets alike, loads `icons.generated.css` first, then `fsb-wordmark.css`, then `styles.scss`, then [`depth.scss`](../../showcase/angular/src/styles/depth.scss), [`phone.scss`](../../showcase/angular/src/styles/phone.scss) and [`assistant.scss`](../../showcase/angular/src/styles/assistant.scss). `fsb-wordmark.css` holds the wordmark's faces and the only rules for its parts. `styles.scss` holds tokens, reset, headings, `.container`, `.section`, `.section-header`, `.btn` variants, utilities and the footer layout (`.footer-inner`, `.footer-column`); page and shell stylesheets own their colours. `depth.scss` holds the rules that span shell and page, `phone.scss` what phones add to them, and `assistant.scss` what the assistant does to the page.
- **Budgets.** `anyComponentStyle` warns at 48 kB and fails at 64 kB per component stylesheet; the initial bundle warns at 500 kB. [`verify-bundle-budgets.mjs`](../../showcase/angular/scripts/verify-bundle-budgets.mjs) holds each locale's gzipped `main-*.js` to 1 MB.
- **Shell** ([`showcase-shell.component.html`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.html), [`showcase-shell.component.scss`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.scss)):

| Part | Selector | Behaviour |
|---|---|---|
| Bar | `.nav` | Fixed, `--nav-height` tall, `--bg-nav` behind a 16px backdrop blur, `z-index: 1000` |
| Wordmark | `.nav-brand .fsb-mark` | The parts come from [`fsb-wordmark.css`](../../showcase/angular/src/styles/fsb-wordmark.css): `.fsb-f` (Poppins 100) and `.fsb-s` (Poppins 900) print their letters with `::before`; `.fsb-b` is the inline SVG B at `height: 0.74em`; `.fsb-row` tracks -0.02em. The shell's `.fsb-mark` wrapper sets size and colour: 1.5rem in the nav, 1.32rem in the footer. Depth pages use the folding nav logo described below. Rules: [brand](../foundations/brand.md) |
| Links | `.nav-links a` | Secondary text; the active route gets a 2px `--primary` underline (`a.active::after`) |
| GitHub | `.nav-actions .btn-github` | Hidden at 768px and below |
| Menu | `.nav-toggle`, `.nav-mobile` | At 768px and below: three bars that turn into an X (`.nav-toggle.active`) and a panel under the bar |
| Footer | `.footer`, `.footer-column` | Columns Pages, Project, Research and Community, titles uppercase in `--text-muted`. The blog has no column; Pages links `/blog` after About, here, on the closing plane and in the research pages' copies |
| Footer bottom | `.footer-version`, `app-language-picker` | `.version-tag` prints ▽ and `appVersion` in mono tracked 0.4em; the [picker](../../showcase/angular/src/app/layout/language-picker/language-picker.component.html) is a native `<select>` of the fourteen autonyms (`LOCALE_NATIVE_LABELS`) |

## Depth pages

[`depth-engine.ts`](../../showcase/angular/src/app/layout/depth/depth-engine.ts) `createDepthEngine()` moves a camera through the planes; [`depth-stage.directive.ts`](../../showcase/angular/src/app/layout/depth/depth-stage.directive.ts) `DepthStageDirective` starts it after the first render, outside Angular's zone. The phone rules are the owner's decisions in [0007](../decisions/0007-depth-pages-on-phones.md). The markup contract, from the header of `depth-engine.ts` and from depth.scss:

| Hook | Meaning |
|---|---|
| `.fsb-depth[data-depth-stage]` | The stage: `position: fixed`, and the page itself never scrolls (`html:has(.fsb-depth)` in depth.scss) |
| `.fsb-depth-layer` > `.fsb-depth-fit` | One plane and its only child, which is scaled to fit |
| `[data-depth-flat]` | On the stage: no depth, the parts in one scrolling column (privacy only) |
| `[data-full]`, `[data-scroll]` | Fills the window (every closing plane); scrolls inside itself (on privacy, part of the column) |
| `[data-di="0.35"]`, `[data-dfade]` | Travels with its plane, delayed by the value; travels by fading only |
| `[data-depth-ambient="a,b"]` | A backdrop shown while planes a to b are in view (home's dots) |
| `[data-depth-anchor]` | A section start inside a long part (privacy's `h2`s, which also become rail entries) |
| `[data-depth-own]`, `[data-depth-rigid]` | Gestures starting here belong to the element (about's `.sitemap-graph`); keeps its width when fitted (about's graph plane) |
| `[data-depth-legible]` | On a phone, scrolls inside itself rather than shrink below a size that can be read (support's Common Issues) |
| `[data-depth-grows]`, `[data-depth-ghost]` | Opens on demand (support's `.faq-answer`); drawn one plane back before the engine starts (about's second plane) |

- **Flat** ([0072](../decisions/0072-the-privacy-page-scrolls-flat.md)). On privacy the stage itself scrolls, natively, with the overview, the policy and the site index one under the other. The engine places nothing there: `follow()` reads the scroll, marks the rail and reports the part being read to the folding logo, and `glide()` moves the page for the rail and the keys (the arrows by a step, Page and Space by most of a window, Home and End to the ends). The fades under the nav and above the page menu sit on the stage; the lower one lifts as the site index comes up (`--depth-foot`), except in a window 900px wide or less, or 720px tall or less. The notes on fitting, the wheel, keys and swipes below are about the other pages.
- **Fitting** (`layout()`). A plane scales by `min(1, room / height)`; the room is the stage minus the nav, the 84px bottom padding and 24px.
- **Wide windows.** A plane that would scale below `MIN_SCALE_WIDE` (0.6) becomes `[data-scroll]` and scrolls inside itself.
- **Stage 600px wide or less** (`NARROW_MAX_WIDTH`). Every plane is fitted, and first laid out wider than the window (`widen()`) so it shrinks less. Only a window too short for `MIN_SCALE_NARROW` (0.45) still scrolls; A `[data-depth-legible]` plane already scrolls below `MIN_SCALE_LEGIBLE` (0.8). `[data-full]`, `[data-scroll]` and `[data-depth-rigid]` planes keep their width.
- **Opened content never shrinks its plane.** `restHeight()` fits the plane without its `[data-depth-grows]` parts and `hold()` keeps that scale. While an answer does not fit, the layer carries `[data-depth-over]` and scrolls behind a fade mask; `keepInView()` glides an answer opened by a click into view.
- **Wheel and trackpad** (`onWheel()`). One plane per swipe: the camera sets off once a swipe has gone `COMMIT_PX` (50px) and eats the rest, momentum included. A shorter swipe leans the plane `LEAN` (8%) and springs back.
- **Keys** (`onKey()`). ArrowUp, ArrowDown, PageUp, PageDown, Space and Shift+Space move one plane, or scroll a scrolling plane first; Home and End go to the first and last plane. Keys in form fields or with modifiers are left alone.
- **Touch.** A vertical swipe drags the camera, half the stage height per plane, and `settle()` lands on the next plane past a tenth of the way. A sideways swipe stays with the page. `#fragment` links jump to the plane holding the target (`revealHash()`).
- **Rail** ([`depth-rail.component.html`](../../showcase/angular/src/app/layout/depth/depth-rail.component.html), [`depth-rail.component.scss`](../../showcase/angular/src/app/layout/depth/depth-rail.component.scss)). `nav.fsb-depth-rail` on the right edge holds one `.fsb-depth-go` per plane or section. Labels show on hover or focus, and the current tick grows and turns `--primary` (`.is-active`). More than 9 entries set `[data-dense]` (26px rows), more than 16 `[data-dense="xl"]` (22px). At 768px and below it reaches the screen edge, and a finger sliding along it runs through the planes with the name on a chip (`[data-sliding]`).
- **Nav cue** (`.fsb-navcue` in the shell). The current page's name over a short line at the bottom centre; the page list opens upward without the current page. Between planes the engine writes `--cue` (0 to 1) and the label warms toward orange. While open, `body:has(.fsb-navcue.is-open) .fsb-depth` in depth.scss blurs the stage and drops it to 30% opacity.
- **No top-left wordmark on phones.** At 768px and below `.nav--depth .nav-brand` is hidden; Home is in the cue.
- **Folding navigation logo.** Home, Android, About, Privacy and Support show Full Self-Browsing for 2.2 seconds on their opening plane, then fold the name into FSB. Each visit to an opening plane starts a fresh timer, including visits through the page menu. A later plane shows the compact mark. Hover or keyboard focus reveals the name on any plane. Prerender draws the full name and reduced motion switches between states instantly. [Brand fold](../../showcase/angular/src/app/layout/brand-fold/brand-fold.component.ts) · [Decision 0041](../decisions/0041-depth-navigation-brand-fold.md)
- **Closing plane** ([`depth-end.component.html`](../../showcase/angular/src/app/layout/depth/depth-end.component.html), [`depth-end.component.scss`](../../showcase/angular/src/app/layout/depth/depth-end.component.scss)). `app-depth-end` replaces the footer: a wordmark as large as the window allows (`.fsb-end-mark`, 9% of the text colour) sinks into the bottom edge under four groups (Pages, Project, Research, Community, two columns at 900px and below) that reuse the footer's trans-units. `.fsb-end-meta` holds the version tag and the language picker.
- **Phones, at rest** ([0007](../decisions/0007-depth-pages-on-phones.md)). One 3D swipe per section on home, android, about and support. No section but support's Common Issues scrolls inside itself, and none sideways: no carousels, scrolling chip lines or scrolling tab strips. Cards become short rows or two columns, chips wrap, and the plane shrinks instead.
- **Phones, opened content.** A Support answer keeps its plane at its resting size and scrolls inside it, and only one answer is open at a time (`openFaq`, `toggleFaq()` in [`support-page.component.ts`](../../showcase/angular/src/app/pages/support/support-page.component.ts)).
- **Compact rules.** The stylesheets of [home](../../showcase/angular/src/app/pages/home/home-page.component.scss), [about](../../showcase/angular/src/app/pages/about/about-page.component.scss) and [support](../../showcase/angular/src/app/pages/support/support-page.component.scss) each end with a `@media (max-width: 600px)` block; depth.scss adds one for `.section-header`. Check new content at phone sizes and in locales where text runs longer (German, Brazilian Portuguese, Indonesian and Russian).
- **Loading.** Until the engine sets `[data-depth-live]`, only the first plane shows (a flat page shows all of itself), plus any `[data-depth-ghost]` plane, drawn as the engine leaves the plane behind (`scale(calc(1200 / 2100))`, 12px blur, 9% opacity). An inline `<style>` in [`index.html`](../../showcase/angular/src/index.html) hides the first plane until the next one has begun to arrive.
- **No JavaScript, print.** The `<noscript>` styles in `index.html` lay the planes out as one scrolling column; `@media print` in depth.scss does the same and hides the rail, cue, ambient backdrops and closing plane.

## Android page

[`android-page.component.html`](../../showcase/angular/src/app/pages/android/android-page.component.html) has two sections, the app and **Set it up**, and the closing plane. [Decision 0068](../decisions/0068-the-android-app-has-a-page-and-phones-start-there.md)

- **Phones start here.** `phoneStartsOnAndroid()` in [`index.html`](../../showcase/angular/src/index.html) sends a phone that opens Home here, once per tab and before anything draws. A crawler, a frame, a link to a part of Home and a browser that refuses storage get Home.
- **The download** comes from [`android-release.json`](../../showcase/angular/src/app/core/android/android-release.json): version, size, oldest Android and address. Change that file with every release of the app, then run `node scripts/build-android-qr.mjs` for the QR code.
- **The QR code** shows from 960px. It is 57 squares a side at level M, drawn at 3px a square inside a white edge four squares wide. Its own black squares form the F of the loader on Home and shift to S, to B and straight back to F, each square at its own moment, like the pixels of the app's privacy screen, and all of them black ([`qr-letters.ts`](../../showcase/angular/src/app/pages/android/qr-letters.ts)). A letter is made of 3 by 3 blocks with a hole in each, not a solid shape, and is a whole code for the same address, which [`build-android-qr.mjs`](../../showcase/angular/scripts/build-android-qr.mjs) draws by choosing the filler behind the address. A letter stands for 0.9 seconds and shifts in 0.56, so a phone has time to read it. Under reduced motion, in print, and until the script starts, it stands still on the F. [Decision 0078](../decisions/0078-the-qr-code-on-the-android-page-carries-the-letters.md)
- **The phones** play clips of the app over a still picture ([`film.ts`](../../showcase/angular/src/app/pages/android/film.ts)), with the reader's own clock, date, battery and connection on the home screen ([`live-screen.ts`](../../showcase/angular/src/app/pages/android/live-screen.ts)). A clip plays only while its section is in view, has a pause button, and does not start under reduced motion.
- **On a phone** the four steps of Set it up become numbers under the clip, which shows the step in hand.

## Assistant

A bar at the bottom of the page answers questions, typed or spoken, from this website and the guides in the repository, and can take the visitor to the place it talks about. English pages only. It has the black glass of Heads up in both themes and the site's own orange. Decisions [0067](../decisions/0067-the-website-answers-questions.md), [0079](../decisions/0079-visitors-can-talk-to-the-websites-assistant.md) and [0080](../decisions/0080-the-websites-assistant-wears-the-sites-orange.md)

| Part | Where | What it does |
|---|---|---|
| The bar | [`assistant-bar.component.ts`](../../showcase/angular/src/app/core/assistant/assistant-bar.component.ts), in a shadow root | The states: ask, listen, run, steer, done; the answer, the earlier questions, the card for a link and the one before the microphone |
| The microphone | [`assistant-voice.ts`](../../showcase/angular/src/app/core/assistant/assistant-voice.ts), [`voice-frames.js`](../../showcase/angular/public/voice-frames.js) | The listener of the extension's voice mode, loaded when the visitor first presses the mic; the sound of any device at 16 kHz |
| Getting there | [`assistant-tour.ts`](../../showcase/angular/src/app/core/assistant/assistant-tour.ts), [`assistant-pointer.ts`](../../showcase/angular/src/app/core/assistant/assistant-pointer.ts) | The four things it may do, with [Concierge](https://full-selfbrowsing.com/concierge) between the model's wish and the page; finds, scrolls to and marks the place |
| The server | [`routes/concierge.js`](../../showcase/server/src/routes/concierge.js), [`src/concierge`](../../showcase/server/src/concierge/agent.js) | Limits, search, the model, speech into text, the spending ledger |
| What it knows | [`build-concierge-index.mjs`](../../showcase/angular/scripts/build-concierge-index.mjs), [`facts.json`](../../showcase/server/src/concierge/facts.json), [`figures.js`](../../showcase/server/src/concierge/figures.js) | The built pages and the guides cut into passages after every build; answers written by hand for common questions; the figures Stats shows at the moment of the question |

- **The context stays small.** The model gets a line per page and the few passages that match the question, never the site. It can search again or read one page.
- **When it shows.** On Support at once, except over the closing plane. On the other pages of the shell when a mouse or the keyboard reaches the logo. It steps aside while the page list is open.
- **Voice.** The mic in the text box stays on until the visitor ends it. The pill shows level bars and the words as they are said, the round button is the red square, and every finished sentence is a question. The first press in a visit says where the audio goes.
- **What it may do.** Open a page, a section or a view of Stats, open a question on Support, offer a link, and open that link after the visitor pressed Open on a card with the full address. The browser checks each against its own list.
- **The mark.** `.fsb-shown` outlines the place in the site's orange (`--fsb-shown`) for 2.8 seconds.
- **On the Concierge page,** whose ground is that orange, the send button is black with the lighter orange (`:host(.on-orange)`), and the mark is in the page's ink.
- **Room.** While the bar is there, an open answer on Support comes to rest above it.
- **Limits and settings** are in [`showcase/README.md`](../../showcase/README.md) and [`.env.example`](../../showcase/server/.env.example).

## Flat and shellless pages

- **Flat pages** keep the classic shell: wordmark, links, menu button and footer. [`release-notes-page.component.html`](../../showcase/angular/src/app/pages/release-notes/release-notes-page.component.html) ports a design handoff and styles nearly everything inline; its aliases follow the theme.
- **`/stats`** ([`stats-page.component.html`](../../showcase/angular/src/app/pages/stats/stats-page.component.html)) draws a round back link (`.stats-back-btn`), a fixed glow (`.stats-glow-bg`) and `footer.stats-footer`, which `styles.scss` keeps out of the shared footer layout (`.footer:not(.stats-footer)`).
- The [Stats view picker](../decisions/0073-stats-view-picker.md) uses the [depth page cue](../../showcase/angular/src/styles/_nav-cue.scss) centered below the chart. Hover, keyboard focus or a tap reveals the other four views above the underlined name. Only the chart dims while the list is open.
- Stars, Commits and Tokens keep the [range controls and timeline](../decisions/0074-stats-chart-controls.md) visible inside the chart card whenever there is a date range to explore. Only the crosshair and point details appear on hover, keyboard focus or touch. The card, live counters and view picker stay in place. Dates run from left to right in all languages. The globe and Popular chart keep their own interactions.
- **Research pages.** Lattice and Concierge draw their own `footer.footer`; PhantomStream its own `nav.nav` and footer; Prometheus a `.pr-nav` with a `.pr-back` link and no footer.

## States

| State | Selector or trigger | Effect |
|---|---|---|
| Dark (default) | no `data-theme` on `<html>` | `:root` tokens |
| Light | `[data-theme="light"]` | Tokens flip; planes not in focus drop to 30% opacity (`[data-theme='light'] .fsb-depth-layer[inert]`); Concierge and Prometheus keep their fixed `:host` backgrounds |
| Nav scrolled | `.nav.scrolled`, set past 10px of scroll (`onScroll()`) | Adds `--shadow-sm` |
| Depth nav | `.nav.nav--depth` | Transparent, no blur, no shadow |
| Menu open | `.nav-toggle.active`, `.nav-mobile.active` | Closes on a link tap and on depth and shellless routes (`updateShellMode()`) |
| Footer pending | `initialNavigationComplete` false | No footer until the first page has activated |
| Pre-live | `.fsb-depth:not([data-depth-live], [data-depth-flat])` | First plane (and ghost) only |
| Plane modes | `scale()` on `.fsb-depth-fit`, `[data-scroll]`, `[data-full]`, `[data-depth-over]` | Fitted; scrolling; full window; holding an open answer |
| Cue open | `.fsb-navcue.is-open`, `:has(:focus-visible)`, `:hover` under `(hover: hover)` | List shown, stage set back |
| Rail | `.is-active`, `[data-dense]`, `[data-sliding]` | Current entry; compact rows; name chip under a finger |
| Assistant | `.m-compose`, `.m-listen`, `.m-run`, `.m-steer`, `.m-done`, `.m-hidden` on its `.dock`; `.voice` while the mic is on | Asking; listening; working; adding to a running question; finished; stepped aside. With the mic on the pill keeps one size |
| Shown | `.fsb-shown` | What the assistant points at, for 2.8 seconds |
| FAQ | `.faq-item.active`, `aria-expanded`, `.faq-answer[inert]` | One answer open |
| Tilt | `[data-tilt]` | Home button leaning toward the pointer |

## Motion

- **Durations.** `--transition-fast`, `--transition-base` and `--transition-slow` in `styles.scss`. `.btn-primary:hover`, `.btn-outline:hover` and `.btn-github:hover` lift 2px under `transition: all var(--transition-base)`. Rules: [motion](../foundations/motion.md).
- **Camera** (`frame()`, `apply()` in depth-engine.ts). One frame loop eases every travelling element toward the target plane, higher `data-di` values more slowly. A plane ahead sits 900px back per plane, at 9% opacity one plane back and blurred up to 16px; a plane passed flies up to 650px toward the viewer, blurred up to 12px. The perspective is 1200px (`const P`) divided by the plane's scale. `strip()` drops opacity, filter and translate transitions from travelling elements; a refit eases with `FIT_EASE` (`.35s cubic-bezier(.16,1,.3,1)`).
- **Tilt** (home only, `TILT_SELECTOR` in [`home-page.component.ts`](../../showcase/angular/src/app/pages/home/home-page.component.ts)). [`depth-tilt.ts`](../../showcase/angular/src/app/layout/depth/depth-tilt.ts) writes `--tilt-*`, and `[data-tilt]` in depth.scss leans the button under `perspective(600px)`, lifts it 10px (`LIFT`) and moves a sheen with the pointer.
- **Closing plane.** Groups drift toward the pointer (`--px`, `--py`, eased over 1s by `.fsb-end-float`): about 10px at most (`.35px` per unit of `--d`), with the grid tilting 1° / 1.5°. Hovering a group dims the others to .7, without blur. On touch-first phones [`depth-sway.ts`](../../showcase/angular/src/app/layout/depth/depth-sway.ts) `createDepthSway()` takes the values from the phone's tilt, only where tilt arrives without a permission prompt, so iPhones stay still.
- **Nav cue.** Entries rise out of a 4px blur from the bottom, 38ms apart (`transition-delay` on `.fsb-navcue-list li`); the line widens over .4s.
- **Haptics.** `tick()` vibrates for 15ms (`TICK_MS`) when a touch lands the camera on another plane. Phones without `navigator.vibrate` but with switch controls get `labelEntries()`: a see-through `label[data-depth-tick]` holding a hidden `input[switch]` over each rail entry, so a tapped entry ticks; swipes stay silent there.
- **Reduced motion.** The engine crossfades planes without depth or blur and leaves `--cue` at 0 (`reduce` in depth-engine.ts). depth.scss drops the stage transition and the ghost plane; tilt, sway and the closing plane's float switch off (`.fsb-end-float`, `.fsb-end-groups`); the cue list stops transitioning. `styles.scss` gates only `scroll-behavior: smooth`, so each page handles its own loops (home `.hero-bg`, `.cap-track`; release notes `* { animation: none !important; }` with `.rn-cycle-first`, `.rn-enter` and `.rn-grow` resting frames).
- **Keyframes.** Prefix names per page (`psPktFly`, `dashWakePulse`, `capMarq`, `rnF16`). Angular scopes a component's `@keyframes` and rewrites `animation` only inside that stylesheet, so an `animation` in an inline `style` attribute names nothing and silently does nothing. [`release-notes-page.component.scss`](../../showcase/angular/src/app/pages/release-notes/release-notes-page.component.scss) lifts each inline declaration into a class (`.rn-a01` onward).
- **End state first.** Plan a motion toward what should be on screen at the end. When someone names the parts of a motion that feel wrong, remove every part they name ([0007](../decisions/0007-depth-pages-on-phones.md)).

## Copy and i18n

- **Locales.** Ten, from `LOCALES` in [`locale-constants.ts`](../../showcase/angular/src/app/core/i18n/locale-constants.ts) (source `en`), with targets in [`messages.xlf`](../../showcase/angular/src/locale/messages.xlf) siblings. The Express copy in [`locale-constants.js`](../../showcase/server/src/utils/locale-constants.js) must match ([`verify-locale-sync.mjs`](../../showcase/angular/scripts/verify-locale-sync.mjs)).
- **Markers.** Every visible string carries `i18n="@@id"`, and copy in attributes `i18n-aria-label` and the like. `lint:i18n` runs `@angular-eslint/template/i18n` with `checkId`, `checkText` and `checkAttributes` ([`eslint.config.js`](../../showcase/angular/eslint.config.js)); `ignoreAttributes` lists the machine tokens.
- **Hook attributes stay valueless or numeric.** `checkAttributes` reads a word value as copy, so the depth hooks are bare (`data-depth-ghost`) or numeric (`data-di="0.35"`), and `data-screen-label` carries `i18n-data-screen-label`.
- **TypeScript copy** uses `$localize`: rail labels are module-tail consts sharing `@@depth.rail.intro` and `@@depth.rail.index`, and [`depth-rail.component.ts`](../../showcase/angular/src/app/layout/depth/depth-rail.component.ts) `goTo()` builds the `@@depth.rail.goTo` button name.
- **Source lines are pinned.** `messages.xlf` records the line of every unit, and CI diffs a fresh `ng extract-i18n` against it, so new code goes below a module's last `$localize` (the module-tail comment in `home-page.component.ts`).
- **Terms that stay English** are listed in [`DO-NOT-TRANSLATE.md`](../../showcase/angular/src/locale/DO-NOT-TRANSLATE.md): `[attr.translate]="'no'"` on an element that also has an `i18n` marker, plain `translate="no"` on a wrapper span. In the shell, GitHub, the research names and the version tag carry it. Scope: [`I18N-BOUNDARIES.md`](../../showcase/angular/src/locale/I18N-BOUNDARIES.md).
- **Quality gate.** [`verify-translation-quality.mjs`](../../showcase/angular/scripts/verify-translation-quality.mjs) rejects a target that drops an `INVARIANT_TECHNICAL_LITERALS` term (FSB, PhantomStream, Lattice, Concierge, Prometheus, GitHub and more) or copies English; [`same-source-allowlist.json`](../../showcase/angular/src/locale/same-source-allowlist.json) exceptions are bound to the source hash.
- **Numbers come from their source.** Version tags bind `APP_VERSION` from [`version.ts`](../../showcase/angular/src/app/core/seo/version.ts), which [`build-crawler-files.mjs`](../../showcase/angular/scripts/build-crawler-files.mjs) generates from the extension manifest; the home leaderboard reads [`online-mind2web.json`](../../showcase/angular/src/app/core/seo/online-mind2web.json). Voice: [voice and copy](../foundations/voice-and-copy.md).

## Accessibility

- **Stage.** `.fsb-depth` is `tabindex="0"` and `role="region"`, with a localized `aria-label` naming scroll, swipe and the arrow keys (`@@home.depth.aria` and its siblings).
- **Hidden planes are out of reach.** `sync()` in depth-engine.ts marks every plane but the current one `inert` and `aria-hidden="true"`, with pointer events off.
- **Rail.** Buttons named "Go to" plus the label, `aria-current="step"` on the current one, a 2px `--primary` focus outline; after a rail click, focus returns to the stage (`onClick()`).
- **Nav cue.** A real `button` with `aria-expanded` and `aria-controls`. It opens on keyboard focus (`:has(:focus-visible)`), closes on Escape or a click elsewhere (`onEscape()`, `onDocumentClick()`), and opens on hover only under `(hover: hover)`. Current links get `aria-current="page"` (`ariaCurrentWhenActive`).
- **Site index.** `nav.fsb-end-groups` is labelled "Site index", each list is `aria-labelledby` its group title, the X link has an `aria-label`, and external-link arrows are `aria-hidden`.
- **FAQ.** Each question is a `button.faq-question` inside an `h3` with `aria-expanded` and `aria-controls`; closed answers are `inert`, so their links take no focus.
- **Language picker** ([`language-picker.component.scss`](../../showcase/angular/src/app/layout/language-picker/language-picker.component.scss)). A native `<select>` with a visually hidden label (`.lang-picker__sr`) and a localized `aria-label`; an opaque `--bg-card` and inherited `color-scheme` keep it readable in both themes.
- **Focus.** The cue, rail and site-index links draw a 2px `--primary` outline, the picker one in `currentColor`. `.nav-links a`, `.nav-mobile a` and `.btn` have no focus rule and show the browser default. `html` turns off the tap highlight (`-webkit-tap-highlight-color: transparent`). Rules: [accessibility](../foundations/accessibility.md).

## Tests that pin it

| Check | What it pins |
|---|---|
| [`showcase-depth-ghost-parity.test.js`](../../tests/showcase-depth-ghost-parity.test.js) | The `[data-depth-ghost]` block in depth.scss against `const P` and `apply()` in depth-engine.ts, and the `index.html` noscript rules that undo it |
| [`icon-fonts-parity.test.js`](../../tests/icon-fonts-parity.test.js) | **Hash pins:** every vendored and generated icon file against `icons.manifest.json`. Also: every icon class in use is in the subset, `icons.generated.css` is first in the build and test `styles`, and no stylesheet imports an icon library from a CDN |
| [`fsb-wordmark-parity.test.js`](../../tests/fsb-wordmark-parity.test.js) | **Hash pins:** the two inline faces in `fsb-wordmark.css`. Also: every wordmark in the showcase templates and onboarding is the shared markup with the canonical B path, no other showcase stylesheet restyles the parts, both `angular.json` targets load the sheet, `font-src` keeps `data:`, `/licenses/poppins.txt` is the Poppins licence, and onboarding.css and `wordmark()` in `build-benchmark-assets.mjs` keep the same B |
| [`benchmark-assets-parity.test.js`](../../tests/benchmark-assets-parity.test.js) | The home leaderboard, structured data, social card and llms files against `online-mind2web.json` |
| [`showcase-capability-logos.test.js`](../../tests/showcase-capability-logos.test.js) | Every slug in [`capability-apps.ts`](../../showcase/angular/src/app/core/capabilities/capability-apps.ts) has its logo file |
| [`showcase-privacy-page.test.js`](../../tests/showcase-privacy-page.test.js), [`about-knowledge-categories-parity.test.js`](../../tests/about-knowledge-categories-parity.test.js) | Privacy template invariants, and the policy against the code: its figures, the permissions it lists and the switches it names; the About category legend, and the graph renderer colouring its categories in the legend's order and colours |
| [`showcase-android-page.test.js`](../../tests/showcase-android-page.test.js) | Which visitors the start script moves to the Android page; the QR code opening the file the button opens, read back square by square in all three letters; no error correction spent on a letter, and each letter clear enough to make out; one version across the download facts; the page's clips and pictures shipping with the site |
| [`concierge-assistant-server.test.js`](../../tests/concierge-assistant-server.test.js), [`concierge-assistant-contract.test.js`](../../tests/concierge-assistant-contract.test.js), [`server-concierge-boot.test.js`](../../tests/server-concierge-boot.test.js) | The assistant's search, limits, spending ceiling and refusals against a fake model; the names the server and the page share; the microphone's sound at 16 kHz from any device; the container having the voice files; the server starting with and without it |
| [`showcase-angular-foundation.test.js`](../../tests/showcase-angular-foundation.test.js) | `ThemeService` mapping, the `index.html` theme script, `color-scheme`, the reduced-motion `scroll-behavior` gate, no page selectors in `styles.scss`. Not in `npm test`; run it by hand |
| [`verify-design-system.mjs`](../../scripts/verify-design-system.mjs) | The three `styles.scss` token blocks against [`../tokens`](../tokens/colors.css); the B path inlined in `showcase-shell.component.html` |
| [`check-style-literals.mjs`](../../scripts/check-style-literals.mjs) | Raw colours, integer z-index values, literal font stacks and page-local colour tokens in every SCSS file under `showcase/angular/src`, held to the baseline. The `.css` files there, `fsb-wordmark.css` among them, are not read |
| Karma specs (`test:ci`) | [Shell](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.spec.ts): footer readiness, the nav cue, no wordmark on phones, `depthPageForPath()`, `shelllessForPath()`. [Engine](../../showcase/angular/src/app/layout/depth/depth-engine.spec.ts): fitting, widening, touch, rail slides, haptics, wheel, opened content, the flat page. [Support](../../showcase/angular/src/app/pages/support/support-page.component.spec.ts) and [marketing navigation](../../showcase/angular/src/app/core/seo/marketing-navigation.spec.ts) in every locale: one answer open |
| [`ci.yml`](../../.github/workflows/ci.yml) `website` job | Locale sync, `lint:i18n`, translation drift and quality, `test:ci`, the `ng extract-i18n` diff, the prerender build, hreflang, video SEO, marketing SEO, hydration markers, bundle budgets, and the assistant's index against questions it must find |

The root suites run in the `npm test` chain of [`package.json`](../../package.json), which also runs the commands of `test:design` (the two design checks and their tests; see the [README](../README.md#checks)).

## Known issues

1. **Google Fonts never load on the live site.** `SHOWCASE_CSP` in `server.js` allows stylesheets from the site only and fonts from the site and `data:` (`style-src 'self' 'unsafe-inline'`, `font-src 'self' data:`), so the Google Fonts `@import` atop the lattice, concierge, phantom-stream and prometheus stylesheets is blocked. Outfit and every `'Poppins'` outside the wordmark (Concierge's `.con-mark`, all of Prometheus through `.pr-page`, the `.ps-mini-*` mocks on PhantomStream and release notes) render in their fallbacks. The wordmark is unaffected: its faces are `data:` URIs. Space Mono is retired ([0012](../decisions/0012-platform-mono-for-technical-text.md)): the stylesheets and the release-notes template read `--font-mono`. The dev server in `angular.json` sends no such policy, so those pages can look right locally. See [DESIGN.md](../../DESIGN.md), Known Gaps.
2. **Dead and stale shell CSS.** `showcase-shell.component.scss` keeps a stats-only block (`.stats-back-btn`, `.stats-glow-bg`, `@keyframes statsGlow`, `.footer.stats-footer`) that emulated encapsulation keeps from matching; the stats page has its own. Its comments cite a removed `isStatsRoute` and say keyframes leak globally, its header names a theme toggle that no longer exists, and the header of `release-notes-page.component.scss` repeats the keyframe claim that the same file's "Inline animation declarations, lifted" comment corrects.
3. **Inert reveal utilities.** `.reveal`, `.reveal-left`, `.reveal-right`, `.reveal-scale` and `.delay-*` in `styles.scss` rest at their final state, yet the depth templates still carry `.reveal`.
4. **Raw values.** Literal sizes and durations are common ([motion](../foundations/motion.md), [typography](../foundations/typography.md)). `check-style-literals.mjs` counts colours, z-index, font stacks and page-local colour tokens, not sizes, durations or inline `style` attributes, and `release-notes-page.component.html` alone carries thousands of inline styles.
5. **Menu button state.** `.nav-toggle` has an `aria-label` but no `aria-expanded` or `aria-controls`.
6. **Orphan page.** [`reference-placeholder-page.component.ts`](../../showcase/angular/src/app/pages/reference-placeholder/reference-placeholder-page.component.ts) has no route in `app.routes.ts`.

## Sources

- Shell: [`showcase-shell.component.ts`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.ts), [`.html`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.html), [`.scss`](../../showcase/angular/src/app/layout/showcase-shell/showcase-shell.component.scss); [`language-picker.component.html`](../../showcase/angular/src/app/layout/language-picker/language-picker.component.html)
- Depth: [`depth-engine.ts`](../../showcase/angular/src/app/layout/depth/depth-engine.ts), [`depth-tilt.ts`](../../showcase/angular/src/app/layout/depth/depth-tilt.ts), [`depth-sway.ts`](../../showcase/angular/src/app/layout/depth/depth-sway.ts), [`depth-end.component.ts`](../../showcase/angular/src/app/layout/depth/depth-end.component.ts), [`depth-rail.component.ts`](../../showcase/angular/src/app/layout/depth/depth-rail.component.ts), [`depth.scss`](../../showcase/angular/src/styles/depth.scss), [`index.html`](../../showcase/angular/src/index.html)
- Foundation: [`styles.scss`](../../showcase/angular/src/styles.scss), [`fsb-wordmark.css`](../../showcase/angular/src/styles/fsb-wordmark.css), [`angular.json`](../../showcase/angular/angular.json), [`theme.service.ts`](../../showcase/angular/src/app/core/theme.service.ts), [`app.routes.ts`](../../showcase/angular/src/app/app.routes.ts), [`server.js`](../../showcase/server/server.js)
- Pages: [`support-page.component.html`](../../showcase/angular/src/app/pages/support/support-page.component.html), [`privacy-page.component.ts`](../../showcase/angular/src/app/pages/privacy/privacy-page.component.ts), [`android-page.component.ts`](../../showcase/angular/src/app/pages/android/android-page.component.ts), [`about-page.component.html`](../../showcase/angular/src/app/pages/about/about-page.component.html), [`home-page.component.html`](../../showcase/angular/src/app/pages/home/home-page.component.html), the research page stylesheets ([lattice](../../showcase/angular/src/app/pages/lattice/lattice-page.component.scss), [concierge](../../showcase/angular/src/app/pages/concierge/concierge-page.component.scss), [phantom-stream](../../showcase/angular/src/app/pages/phantom-stream/phantom-stream-page.component.scss), [prometheus](../../showcase/angular/src/app/pages/prometheus/prometheus-page.component.scss))
- Design system: [DESIGN.md](../../DESIGN.md), [README](../README.md), [brand](../foundations/brand.md), [elevation](../foundations/elevation.md), decisions [0002](../decisions/0002-three-palettes-one-brand-orange.md), [0004](../decisions/0004-type-system-font-poppins-wordmark-space-mono.md), [0005](../decisions/0005-font-awesome-icons-no-emoji.md), [0007](../decisions/0007-depth-pages-on-phones.md), [0012](../decisions/0012-platform-mono-for-technical-text.md), [0023](../decisions/0023-home-brand-fold-and-agents-merge.md), [0067](../decisions/0067-the-website-answers-questions.md), [0068](../decisions/0068-the-android-app-has-a-page-and-phones-start-there.md), [0072](../decisions/0072-the-privacy-page-scrolls-flat.md), [0079](../decisions/0079-visitors-can-talk-to-the-websites-assistant.md), [0080](../decisions/0080-the-websites-assistant-wears-the-sites-orange.md)
