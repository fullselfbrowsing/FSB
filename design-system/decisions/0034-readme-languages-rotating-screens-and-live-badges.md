# 0034. The repository README ships in ten languages with rotating screens and live badges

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

## Decision outcome

**Rotating image.** An animated WebP, built by `scripts/build-readme-screens.mjs` from the six captures in `docs/assets/screenshots`, one file per theme. Firefox applies an SVG image's CSP header, which would block embedded screenshots; a raster animation renders in every browser.
- Every held screen is a key frame, so no fade leaves traces behind.
- Frames carry no text, so all ten READMEs share them.
- With reduced motion, the `<picture>` shows the first capture still, as the wordmark and install picker do ([0025](0025-readme-wordmark-and-showcase-motion.md)).

**Languages.** `README.md` plus one root file per public code: `README.es.md` and so on, in 0032's order and labels.
- The language row, the browser-access table and the blog cards come from the showcase XLIFF catalogs.
- The install picker's notes and the benchmark sentence come from `scripts/readme-i18n.json`.
- `scripts/build-readme-art.mjs` writes all of these between markers, and the prose around them is translated by hand.

**Live badges.** shields.io's dynamic JSON badge reads `users_365d` from `/api/public-stats/global` and links to /stats, the page the privacy policy names for these totals. npm downloads and the Web Store rating come from shields.io's own services.
- No version badge: the masthead stays version-free.
- No live-users badge: that counter restarts at zero with every deploy.

## Consequences

- `tests/benchmark-assets-parity.test.js` checks that every translation keeps README.md's anchors, images, generated blocks, fenced commands and links, and that both WebPs are animated and within budget. `build-readme-art.mjs --check` fails when a generated block drifts in any language.
- A change to README prose has to be repeated in the nine translations; the test catches structural drift, not wording.
- Replacing a capture means running `node scripts/build-readme-screens.mjs` locally, with ImageMagick and libwebp installed. CI only checks the committed files.
- The README carries the KeePass line that [0019](0019-name-keepass-as-a-format.md) asks for.

## Evidence

[README](../../README.md) · [Screens builder](../../scripts/build-readme-screens.mjs) · [README copy](../../scripts/readme-locales.mjs) · [Showcase catalogs](../../showcase/angular/src/locale/) · [Public stats route](../../showcase/server/src/routes/public-stats.js) · [Brand rules](../foundations/brand.md)
