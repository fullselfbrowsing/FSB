# 0038. The repository README ships in every public locale with rotating screens and live badges

- Status: Accepted
- Date: 2026-12-09

## Context and problem statement

The owner asked for the repository README to follow a common open-source layout:
- a centred wordmark and a one-line tagline;
- a badge row;
- links to the same README in other languages;
- one large image of the product;
- then short sections.

The badges should show live figures from FSB's own stats, the image should rotate through the product's screens, and the translations should cover the languages the extension and showcase already ship ([0032](0032-brazilian-portuguese-and-indonesian.md)). GitHub renders a README without scripts, and it serves an SVG from the repository with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.

After reviewing the first version, the owner asked for five more changes:
- drop the install and last-commit badges;
- name Safari next to Chrome, since FSB ships both;
- replace a social post with the independent write-up on action receipts;
- play the install picker the way the showcase plays it;
- draw the architecture as a high-level Mermaid chart.

## Considered options

1. **The rotating image:**
   - an animated SVG that cross-fades screenshots embedded as `data:` URIs;
   - an animated WebP built from the captures.
2. **Translated promo copy and install notes:**
   - written by hand in each file;
   - generated from the showcase's reviewed catalogs and a small copy file.
3. **Live figures:**
   - a new badge route on the stats server;
   - shields.io reading the public stats JSON that the /stats page already uses.
4. **The browser badge:**
   - two shields.io badges, one per browser;
   - one generated badge that carries both marks.
5. **The install picker:**
   - keep three clients that play once;
   - loop every showcase client, as the home page does.
6. **The architecture:**
   - keep the drawn connection figure;
   - a Mermaid chart.

## Decision outcome

**Rotating image.** An animated WebP, built by `scripts/build-readme-screens.mjs` from the six captures in `docs/assets/screenshots`, one file per theme. Firefox applies an SVG image's CSP header, which would block embedded screenshots; a raster animation renders in every browser.
- Every held screen is a key frame, so no fade leaves traces behind.
- Frames carry no text, so all translations share them.
- With reduced motion, the `<picture>` shows the first capture still, as the wordmark and install picker do ([0025](0025-readme-wordmark-and-showcase-motion.md)).

**Languages.** Each public locale has a root README. English uses `README.md`, and translations use names such as `README.es.md`. The language row follows the showcase locale registry for its count, order and native labels.
- The browser-access table, the research callout and the blog cards use the showcase XLIFF catalogs.
- From `scripts/readme-i18n.json`: the picker's caption and notes, the architecture labels and the benchmark sentence.
- `scripts/build-readme-art.mjs` writes all of these between markers, and the prose around them is translated by hand.

**Live badges.** shields.io's dynamic JSON badge reads `users_365d` from `/api/public-stats/global` and links to /stats, the page the privacy policy names for these totals. Its label is just "Users". npm downloads and the Web Store rating come from shields.io's own services.
- No version badge: the masthead stays version-free.
- No live-users badge: that counter restarts at zero with every deploy.
- No install badge, because the extension badge links to the store, and no last-commit badge, because the live counters say more about the project.

**One extension badge.** `docs/assets/extension-badge.svg` is drawn by `build-readme-art.mjs` in the same for-the-badge style as the Online-Mind2Web badge. It reads "EXTENSION | Chrome · Safari", with the Font Awesome Chrome and Safari marks outlined from the showcase's brand font. It links to the Chrome Web Store until the Safari build has a store listing of its own.

**The install picker plays the showcase widget.** It uses the same `install-widget.json` and `pixel-sequence.json`:
- every client in turn, `rotationMs` apart;
- each flag scrambling into the next over `transitionMs`, with letters locking in from the left;
- the mark glitching in twelve steps before its logo swaps;
- the pixel loader spelling F, S and B without end, through its eight sweep directions.

It is pure CSS, as a README image requires. A seeded generator draws the scramble frames, so the build is repeatable. The bar uses the showcase's tokens:
- `bg-body` on a `border-color` outline;
- the `shadow-md` and faint orange glow;
- the mono stack;
- an orange flag at weight 600 in both themes.

The caption is the label above the showcase bar. The copy button and fan are left out: an image cannot copy, and the client disclosures below the picture already offer GitHub's copy buttons.

**Two content loops.** The rotating screens and the install picker loop forever because they show content: the product's screens and its install commands. [Motion](../foundations/motion.md) keeps the hero glow as the site's only decorative loop. Both README loops hold their first frame for reduced motion and under `#still`.

**A Mermaid architecture.** Under its Architecture heading, the root README draws the path from agent to page as a Mermaid flowchart:
- agent;
- `fsb-mcp-server` on your computer;
- the extension, content script and task tab in Chrome or Safari.

The chart runs top to bottom, with a left-to-right lane for the browser, so it fits the README column. Its labels are translated, and readers can select and search them. The npm README keeps 0025's drawn figure, because npm does not render Mermaid.

**Research callout.** Where the first version quoted a post on X, Why FSB now sets the action receipts post's summary and title as a quote, from the blog catalog in each language.

## Consequences

- `tests/benchmark-assets-parity.test.js` checks that every translation keeps README.md's anchors, images, generated blocks, fenced commands and links, and that both WebPs are animated and within budget. `build-readme-art.mjs --check` fails when a generated block drifts in any language.
- The same test checks:
  - the badge set, and that the retired badges stay out;
  - the extension badge's two marks;
  - that each picker SVG cycles every client, holds still and stays under 80 KB;
  - that every translation draws the same Mermaid nodes and edges.
- A change to README prose has to be repeated in each translation. The test checks their structure.
- Replacing a capture means running `node scripts/build-readme-screens.mjs` locally, with ImageMagick and libwebp installed. CI only checks the committed files.
- A new client in `install-widget.json` joins the picker's loop on the next build. Its logo must exist in `showcase/assets/providers/`.
- The README carries the KeePass line that [0019](0019-name-keepass-as-a-format.md) asks for.

## Evidence

[README](../../README.md) · [README art builder](../../scripts/build-readme-art.mjs) · [Screens builder](../../scripts/build-readme-screens.mjs) · [README copy](../../scripts/readme-locales.mjs) · [Showcase install widget](../../showcase/angular/src/app/pages/home/install-widget.json) · [Showcase catalogs](../../showcase/angular/src/locale/) · [Public stats route](../../showcase/server/src/routes/public-stats.js) · [Brand rules](../foundations/brand.md) · [Motion](../foundations/motion.md)
