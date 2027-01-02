---
version: alpha
name: FSB
description: "Design system for FSB (Full Self-Browsing), a browser agent. One brand orange over three palettes: the showcase site (cool, dark first), the extension's own pages (warm, light first) and the overlays FSB draws on web pages."
colors:
  primary: "#ff6b35"
  primary-hover: "#e55a2b"
  site:
    dark:
      surface: "#000000"
      surface-card: "#0a0a0a"
      surface-elevated: "#141414"
      on-surface: "#f1f5f9"
      on-surface-variant: "#94a3b8"
      on-surface-muted: "#64748b"
    light:
      surface: "#ffffff"
      surface-card: "#f8f9fa"
      surface-elevated: "#f1f5f9"
      on-surface: "#0f172a"
      on-surface-variant: "#475569"
      on-surface-muted: "#64748b"
  product:
    light:
      surface: "#fffdfb"
      surface-card: "#ffffff"
      surface-muted: "#f8f4ef"
      on-surface: "#1f1a17"
      on-surface-variant: "#6a584d"
      on-surface-muted: "#8d7a6e"
    dark:
      surface: "#050505"
      surface-card: "#0d0d0d"
      surface-muted: "#121212"
      on-surface: "#f6efe9"
      on-surface-variant: "#d2c1b4"
      on-surface-muted: "#a99283"
      success: "#81c784"
      warning: "#e6b844"
      error: "#e57373"
      info: "#4dd0e1"
    success: "#10b981"
    warning: "#d97706"
    error: "#dc2626"
    info: "#0891b2"
  overlay:
    thinking: "#ff8c00"
    acting: "#ff6600"
    calling: "#8b5cf6"
    done: "#34d399"
    guarded: "#f5a524"
typography:
  wordmark:
    fontFamily: "'Poppins', system-ui, sans-serif"
    fontWeight: 100
  body-md:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: 1rem
    lineHeight: 1.6
  paragraph:
    lineHeight: 1.7
  label-mono:
    fontFamily: "'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace"
    letterSpacing: 0.22em
  headline:
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  sm:
    headline-lg:
      fontSize: 2rem
    headline-md:
      fontSize: 1.5rem
    headline-sm:
      fontSize: 1.125rem
  lg:
    headline-lg:
      fontSize: 3.5rem
    headline-md:
      fontSize: 2.5rem
    headline-sm:
      fontSize: 1.5rem
rounded:
  site:
    sm: 0.5rem
    md: 0.75rem
    lg: 1rem
    xl: 1.5rem
  product:
    sm: 8px
    md: 12px
    lg: 18px
    xl: 24px
  full: 999px
spacing:
  "1": 4px
  "2": 8px
  "3": 12px
  "4": 16px
  "6": 24px
  "8": 32px
  "12": 48px
  container-max: 1200px
  nav-height: 64px
  sm:
    nav-height: 56px
motion:
  state-change:
    duration: 150ms
    timingFunction: ease
  surface-change:
    duration: 250ms
    timingFunction: ease
  surface-enter:
    duration: 400ms
    timingFunction: ease
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    rounded: "{rounded.site.md}"
    padding: 12px 28px
  card:
    backgroundColor: "{colors.site.dark.surface-card}"
    rounded: "{rounded.site.md}"
    padding: 28px 26px
  product-card:
    backgroundColor: "{colors.product.light.surface-card}"
    rounded: "{rounded.product.md}"
---

# FSB design

This file is the contract. Read it before changing anything people see:
- the showcase site under `showcase/angular`;
- the extension's pages under `extension/ui`;
- the overlays `extension/content/visual-feedback.js` draws on web pages.

The detail behind every rule is in [design-system/](design-system/README.md). The front matter above holds the key values in the [design.md](https://github.com/google-labs-code/design.md) format. `scripts/verify-design-system.mjs` fails when any of them drifts from the token files.

## Overview

FSB reads web pages and acts on them for the user. Its look is quiet, technical and confident:
- flat near-black or warm-white surfaces;
- hairline borders;
- one orange accent.

Motion is quick and eased. Copy makes a claim and backs it.

There are three palettes, each tied to where it ships ([decision 0002](design-system/decisions/0002-three-palettes-one-brand-orange.md)):

| Palette | Ships on | Default | Theme switch |
|---|---|---|---|
| Site | the showcase (every route) and extension onboarding | dark | `[data-theme="light"]` |
| Product | control panel, recording player | light | `[data-theme="dark"]` |
| Overlay | everything drawn on web pages, the autopilot's bar included. The showcase's assistant takes its black glass from here and its orange from the site ([decision 0080](design-system/decisions/0080-the-websites-assistant-wears-the-sites-orange.md)) | dark cards | none |

## Colors

- **Brand accent.** The site and the extension pages use `#ff6b35` (`--primary`, `--fsb-primary`), hovering to `#e55a2b`. The overlays use `#ff8c00` and its neighbours ([decision 0003](design-system/decisions/0003-overlay-accent-ff8c00.md)).
- **The orange appears four ways and no others:**
  - flat;
  - the 135° gradient to `#ff8c42`;
  - a transparency at one of four steps: faint 8%, soft 12%, glow 24%, glow-strong 40% (`--primary-*`, `--fsb-primary-*`; [decision 0018](design-system/decisions/0018-brand-orange-transparencies-four-steps.md));
  - a glow (shadows keep their own alphas until a shadow scale exists).
- **Semantic colours carry meaning only.** On product pages there is one hue per role: success `#10b981`, warning `#d97706`, danger `#dc2626`, info `#0891b2` (`--fsb-success` etc.; [decision 0014](design-system/decisions/0014-product-status-colours-one-per-role.md)). Dark mode uses a softer set ([0015](design-system/decisions/0015-status-colours-soften-in-dark-mode.md)), and a filled status control uses dark ink there. On the site, red marks competitor and warning states.
- **Tokens:** `@design-system/tokens/colors.css` (site), `@design-system/tokens/product-surface.css` (product), `@design-system/tokens/overlay.css` (overlays). Rules: `@design-system/foundations/color.md`.

## Typography

- **System stack** for every readable word.
- **Poppins 100 and 900** only in the wordmark. The GitHub and npm READMEs fold the full name into the centered mark once on load. [README logo fold](design-system/decisions/0042-readme-logo-fold.md) They also draw on the showcase’s pixel loader and browser connection diagram. [README wordmark and motion](design-system/decisions/0025-readme-wordmark-and-showcase-motion.md) The repository README adds a language row, rotating product screens, a Chrome and Safari badge, and a Mermaid architecture chart in place of the drawn diagram. [README languages, screens and badges](design-system/decisions/0038-readme-languages-rotating-screens-and-live-badges.md) It presents the Android app with a badge, two phone clips and a section of its own. [The Android app in the README](design-system/decisions/0076-the-readme-presents-the-android-app.md) The clips speak the README's language. [The language of the Android clips](design-system/decisions/0085-the-android-clips-speak-the-readers-language.md)
- The showcase navigation on Home, Android, About, Privacy and Support folds Full Self-Browsing into the FSB wordmark. [Depth navigation logo](design-system/decisions/0041-depth-navigation-brand-fold.md)
- **The platform monospace stack** (`--font-mono`: SF Mono, Monaco, Cascadia Code and on) for code, selectors, tool names, version tags and eyebrows, marked `translate="no"`. No web font; Chrome on a Mac draws it in Monaco ([decision 0012](design-system/decisions/0012-platform-mono-for-technical-text.md)).
- **Site headings** are 700 and fluid; pages that track them use -0.02em (home, about and support do not):

  | Heading | Phones | Desktop |
  |---|---|---|
  | h1 | 2rem | 3.5rem |
  | h2 | 1.5rem | 2.5rem |
  | h3 | 1.125rem | 1.5rem |

- **Body** is 1rem at 1.6, and paragraphs at 1.7.
- **Product pages** keep to the sizes they already use.

Rules: `@design-system/foundations/typography.md`.

## Layout

- **Container.** 1200px with 24px gutters; 16px gutters on phones.
- **Sections.** 80px apart; 48px on phones.
- **Nav.** 64px tall; 56px on phones.
- **Spacing.** A 4px grid: 4, 8, 12, 16, 20, 24, 32, 48.
- **Reading direction.** Hebrew and Arabic pages run right to left. Layout that follows reading direction uses logical properties (`margin-inline-start`, `text-align: start`), forward and back arrows mirror, and code, URLs and keys stay left to right. Overlays on other sites keep their frame and turn only their text ([decision 0037](design-system/decisions/0037-hebrew-and-right-to-left-layout.md), [0035](design-system/decisions/0035-arabic.md)). A drawn phone mirrors with its language, except for clock faces, camera pictures and QR codes ([0085](design-system/decisions/0085-the-android-clips-speak-the-readers-language.md)).
- **Heads up.** The bar and its buttons fit a 480px window.
- **Depth pages** (home, android, about, support) are fixed 3D stages. Privacy has the same chrome but no depth: its parts stand in one column that scrolls the browser's own way ([decision 0072](design-system/decisions/0072-the-privacy-page-scrolls-flat.md)). On phones:
  - on home, android, about and support, every plane fits one screen (support's Common Issues scrolls so it can be read);
  - Home opens on the Android page, once per tab ([decision 0068](design-system/decisions/0068-the-android-app-has-a-page-and-phones-start-there.md));
  - nothing scrolls sideways;
  - content that opens inside a plane scrolls there rather than shrinking it.

  See [decision 0007](design-system/decisions/0007-depth-pages-on-phones.md).

Rules: `@design-system/foundations/spacing-layout.md`.

## Elevation & Depth

- **Cards** are flat at rest: a hairline border, no shadow. On hover they gain a shadow and lift.
- **Site shadows** are deep and soft on dark and shallow on light. **Product shadows** are warm and tight.
- **The orange glow** marks emphasis, never height.
- **Blur** is only for fixed chrome (the nav, at 16px).
- **Page overlays** live in the top layer ([decision 0006](design-system/decisions/0006-overlays-in-shadow-dom-top-layer.md)).

Rules: `@design-system/foundations/elevation.md`.

## Shapes

- **Site radii:** 8 / 12 / 16 / 24px (`--radius-*`, written in rem).
- **Product radii:** 8 / 12 / 18 / 24px (`--fsb-radius-*`).
- **Pills** are 999px; **square tags** 10px.

## Motion & Micro-interaction

- **Durations:** 150ms for colour, 250ms for transform and state, 400ms for slow reveals, all eased.
- **Hover:** cards lift 4px, buttons 2px. No bounce, spring or scale-in. Two exceptions are recorded: the status pill and the Heads up bar on it ([decision 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)), and the first phone on the Android page, which zooms into its place once on a phone ([decision 0082](design-system/decisions/0082-the-android-page-opens-on-the-phone.md)).
- **Reduced motion:** honour `prefers-reduced-motion` everywhere.
- **Plan motion toward the end state.** When someone names the parts of a motion that feel wrong, every part they name goes.
- **Pointer motion is a hint.** Parallax and tilt that follow the pointer stay within about 10px and 1.5°. A hover that dims its neighbours keeps them readable: opacity .7 or higher, never blur.
- **Showcase keyframes:** prefix the names per page. Never put an `animation` in an Angular inline style, or first in a rule inside `@media`; it silently does nothing.

Rules: `@design-system/foundations/motion.md`.

## Iconography

Font Awesome 6.6 Free; showcase glyphs go through the self-hosted subset (`node scripts/build-icon-fonts.mjs` in `showcase/angular`). Provider marks are the shipped SVGs. No emoji, anywhere. Icon-only controls carry an `aria-label`. Rules: `@design-system/foundations/iconography.md`.

## Voice & Content Strategy

- **Product introduction.** Present FSB as the browser harness for the reader’s AI agent. Show a real task and where its answer comes from. [Decision 0024](design-system/decisions/0024-browser-harness-copy.md).
- **Tone:** confident, technical, specific. A claim, then a mechanism or a number from its source of truth.
- **Release notes** may joke in their English headlines. The lines below say what changed, and the other languages get plain headlines ([decision 0077](design-system/decisions/0077-release-note-headlines-may-joke-in-english.md)).
- **Casing:** sentence case everywhere. Uppercase only for eyebrows, footer column titles and the `recommended` flag.
- **Feedback:** a toast confirms an action with no visible trace. Errors appear inline, next to their control.
- **Numbers:** never type a version, a tool count or a benchmark figure into a page by hand. Release notes may give measured times and a rough speed-up over the previous build, such as "0.47 seconds instead of 2.4, about 80% sooner", with a note on how they were measured. Bars that show speed share one scale and move in real time ([decision 0049](design-system/decisions/0049-release-notes-give-measured-times.md)).
- The tested sites graph on the showcase and in Memory names sites where FSB completed a reviewed benchmark task or a documented session workflow. Each site includes an example. [Tested sites](design-system/decisions/0039-tested-sites.md)
- **Other apps' names:** on web-page surfaces the vault is the "FSB vault". KeePassXC and KeePass appear in plain text only, as the file format ("a KeePass database") or as apps that open or make the file, never as a brand of FSB's vault and never as a logo, icon or colour. Buttons name the file type (`.kdbx`) ([decision 0019](design-system/decisions/0019-name-keepass-as-a-format.md)).
- **Extension copy** goes through `extension/_locales` (checked by `scripts/verify-extension-copy.mjs`).
- **Showcase copy** carries Angular i18n markers (checked by `lint:i18n`). Terms that stay English are listed in `showcase/angular/src/locale/DO-NOT-TRANSLATE.md`.

Rules: `@design-system/foundations/voice-and-copy.md`.

## Components

FSB has no component library. The design tool's prototyping kit lives in `design-system/components/` for canvases only. `@design-system/components/README.md` maps each prototype to the shipped CSS class or Angular template and lists where they differ. The surfaces are documented one page each:

- [showcase](design-system/surfaces/showcase.md)
- [Heads up](design-system/surfaces/heads-up.md), the autopilot's bar on the page, which the toolbar icon opens in Chrome ([decision 0054](design-system/decisions/0054-heads-up-replaces-the-side-panel.md)) and in Safari ([decision 0063](design-system/decisions/0063-safari-gets-the-autopilot.md))
- [control panel](design-system/surfaces/control-panel.md), which the toolbar icon opens instead wherever FSB runs MCP-only (a build with its switch off). On pages Chrome keeps extensions off, the icon opens the search engine's homepage with the bar on it, or the control panel by a setting ([decision 0055](design-system/decisions/0055-icon-opens-the-search-homepage.md)). In Safari, which has no search API, the user names the engine ([decision 0070](design-system/decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md))
- [onboarding](design-system/surfaces/onboarding.md)
- [overlays](design-system/surfaces/overlays.md)
- [vault](design-system/surfaces/vault.md); its sheet asks for the fields a sign-in page shows, and only those a saved login lacks ([decision 0031](design-system/decisions/0031-login-fields-beyond-the-password.md))

## Overlays

- **Hosting.** Each overlay is a shadow-root host promoted to the top layer. Hosts are click-through except where the user must click.
- **Typed text and answers** never sit in a page's own document, shadow roots included: the page hears the keys. They go in an extension frame ([decision 0009](design-system/decisions/0009-secret-input-in-extension-frame.md)). The one exception is what the user says in voice mode, shown on the pill while they speak ([decision 0058](design-system/decisions/0058-voice-mode-keeps-listening.md)).
- **Fonts** inside a shadow root are ignored, so overlays use the system stack or draw outlines. The status pill sets its labels in the platform monospace stack.
- **Silence:** after 60s without an update the page's overlays show a waiting state, and the page removes them 120s after that, 180s after the last update (the overlay watchdog in `extension/content/messaging.js`). The service worker keeps its own 60s and 120s clocks (`MCP_VISUAL_SESSION_DEGRADE_AFTER_MS`, `MCP_VISUAL_SESSION_ORPHAN_CLEAR_AFTER_MS` in `extension/utils/mcp-visual-session.js`).
- **What raises an overlay:** action tools, which carry a visual reason and the calling client. Reads such as `read_page` stay silent.
- **The status pill** replaced the progress card ([decision 0008](design-system/decisions/0008-status-pill-replaces-progress-card.md)). It grows inward from one of six positions along the top and bottom edges. A drag or the control panel sets the position for every site and for vault prompts. Bottom center is the default ([decision 0050](design-system/decisions/0050-pill-starts-at-the-bottom-center.md)). A press opens it into the [Heads up](design-system/surfaces/heads-up.md) bar. The pill plays the toolbar icon's motions on one clock. [Pill placement](design-system/decisions/0030-pill-placement.md)
- **Session recordings** keep the overlays, with quoted text blanked, and the player draws them back. Its "Show FSB overlays" switch hides them. The vault pill and the element inspector are never recorded ([decision 0027](design-system/decisions/0027-session-recordings-show-overlays.md)).

Detail: `@design-system/surfaces/overlays.md`.

## Accessibility

- **Focus:** visible on every interactive element (`--fsb-focus-ring` on product pages).
- **Targets:** new controls are at least 44×44px.
- **Contrast:** WCAG AA in both themes of each palette.
- **Colour** is never the only signal.
- **Keyboard:** every action is reachable.
- **Secrets:** never show a secret value, with one exception: Show on the Vault page asks for the PIN again, then shows one saved value (a password, or a login's secret field such as a site PIN) as text for about 10 seconds, never in an attribute and never copied to the clipboard ([decision 0020](design-system/decisions/0020-vault-page-show-after-pin.md)). Never collect secret input in page DOM or a shadow root ([decision 0009](design-system/decisions/0009-secret-input-in-extension-frame.md)).

Rules: `@design-system/foundations/accessibility.md`.

## Do's and Don'ts

- **Do** take every colour, radius, shadow and duration from a token of the surface's own palette. **Don't** copy raw values between palettes:

  ```css
  /* Don't: a product page borrowing the site's black */
  .panel-card { background: #0a0a0a; }
  /* Do */
  .panel-card { background: var(--fsb-surface-elevated); }
  ```

- **Do** use one primary button per view. **Don't** stack two gradient buttons side by side.
- **Do** keep cards flat at rest and lift them on hover. **Don't** add shadows to resting cards or translucency to content.
- **Do** write `prefers-reduced-motion` handling with every new animation. **Don't** animate layout to make room for opened content.
- **Do** put new showcase copy behind i18n markers and new extension copy into the locale catalogs. **Don't** hard-code English, versions or counts.
- **Do** add a decision record when a rule that several surfaces follow changes. **Don't** let a phase spec quietly fork the theme.
- **Don't** use emoji, new icon sets, or `#ff6b35` inside page overlays.

## Known Gaps

These are open, or decided and not yet applied. Each has a home in a foundation or surface page.

1. **Product pages keep page-only dark tones.** Every product page takes its dark surfaces and status colours from the core ([0011](design-system/decisions/0011-product-dark-is-near-black.md), [0015](design-system/decisions/0015-status-colours-soften-in-dark-mode.md), [0017](design-system/decisions/0017-side-panel-uses-core-dark-surfaces.md)). The control panel still declares its 14% status washes and `--shadow-xl`.
2. **Google Fonts never load on the showcase.** Its Content-Security-Policy refuses them, so Outfit and `'Poppins'` outside the wordmark render in their fallbacks. The wordmark's F and S are one-glyph `data:` faces in `fsb-wordmark.css`.
3. **The status pill draws its own wordmark.** Its outlined B is a 0.68em B, short of the 0.74em every other copy uses, and its F is Poppins 200. `fsb-wordmark-parity.test.js` does not read it.
4. **Control panel timings differ.** options.css uses 150/200/300ms ease-in-out under the site's token names.
5. **Status gaps:**
   - The control panel's `.status-toast` carries errors.
   - Green, amber and the Beta badge's white label fail AA as small text on white (2.5:1, 3.2:1 and 3.0:1). Text in these roles needs a darker shade.
   - Orange text on a light surface fails AA: `#ff6b35` is 2.84:1 on white and 2.47:1 on its soft wash (the AI memory badge). A darker text orange is an open decision.
   - The control panel's "Stop all" button is white on the softer dark red (2.99:1); its `#b91c1c` hover needs the white.
   - Tonal alert shades (`#991b1b` on `#fee2e2` and similar) are still literals ([0014](design-system/decisions/0014-product-status-colours-one-per-role.md), [0016](design-system/decisions/0016-indigo-folds-into-brand-orange.md)).
6. **No type-size or motion tokens ship yet.** Stacking layers have tokens now (`--fsb-z-*`, `--z-*`; [decision 0013](design-system/decisions/0013-name-values-before-changing-them.md)). The site still re-declares three `--fsb-*` names with its own values; `--fsb-primary-soft` now reads the site's `--primary-soft`.
7. **Raw values remain.**
   - `design-system/style-literals.baseline.json` records them per file, and the counts may only fall. HTML inline styles are not counted yet.
   - The conflicts named in [0013](design-system/decisions/0013-name-values-before-changing-them.md) are settled ([0014](design-system/decisions/0014-product-status-colours-one-per-role.md) to [0018](design-system/decisions/0018-brand-orange-transparencies-four-steps.md)), except shadows, which need a scale first. Shadows and focus rings keep literal alphas.
8. **The credential sheet predates the colour decisions.** It keeps its own red, amber and orange instead of [0014](design-system/decisions/0014-product-status-colours-one-per-role.md)–[0018](design-system/decisions/0018-brand-orange-transparencies-four-steps.md). Folding it in is a visible change with contrast trade-offs, so it waits for a decision. See `@design-system/surfaces/vault.md#known-issues`.

## How to check, and how to make an exception

- **Run** `npm run test:design`, which `npm test` also runs. It does two things:
  - `scripts/verify-design-system.mjs` compares the token files with the shipped token blocks, this front matter with the tokens, the specimen cards, assets, links and page templates;
  - `scripts/check-style-literals.mjs` holds raw colours, integer z-index values of 10 and up, literal font stacks and page-local colour tokens to the baseline. Smaller z-indexes order siblings inside one component and are not counted; layers use the `--fsb-z-*` and `--z-*` tokens.
- **Changing a token** means changing the shipped file and its twin in `design-system/tokens/` together.
- **A literal that must stay** gets a comment on the declaration that starts with `design-literal-ok:` and gives the reason.
- **A lower count** is locked in with `node scripts/check-style-literals.mjs --write`. Raising a count is a hand edit to the baseline, visible in review.
- **Hash-pinned files:** several shipped files are pinned by tests, either by hash or by exact substrings. Each surface page lists its pins.
