# Contributing to FSB

Thank you for contributing to FSB.

## Start With an Issue

Open a GitHub Issue before beginning a substantial feature, behavior change, or architectural change. This lets maintainers confirm the direction and avoid duplicate work.

Small documentation corrections and focused fixes can be submitted directly as a pull request.

## Set Up Locally

Load [`extension/` as an unpacked extension](extension/README.md#load-unpacked). To work on the server or run the repository checks, install dependencies from the repository root:

```sh
npm ci
npm --prefix mcp ci
npm --prefix showcase/server install
npm --prefix showcase/angular ci
npm --prefix mcp run build
```

[Showcase development](showcase/README.md#develop) covers the site and local serving. [MCP compatibility and releases](mcp/docs/releases.md) covers packaging and the independent version setters.

### The Android app

The app in [`android/`](android/README.md) builds with JDK 17 and the Android SDK (platform 36, build-tools 36.0.0). None of the commands above are needed for it:

```sh
cd android
./gradlew :app:testDebugUnitTest :app:assembleDebug
```

[`android/AGENTS.md`](android/AGENTS.md) has its layout, version pins and design rules, and [Releasing](android/docs/releasing.md) covers its releases. They have their own tags, `android-v*`, apart from the extension's and the server's.

### Documentation

Keep install instructions in the two quick starts and client-specific settings in the [packaged client guide](mcp/docs/clients.md). Update the [documentation index](docs/README.md) when moving a topic.

The two READMEs share the showcase’s [install clients](showcase/angular/src/app/pages/home/install-widget.json), [pixel animation](showcase/angular/src/app/components/pixel-loader/pixel-sequence.json), provider glyphs, and FSB wordmark. Run `node scripts/build-readme-art.mjs` after changing those sources, the site palette, benchmark data, the blog posts, or `scripts/readme-i18n.json`. It updates the SVGs, copyable client menus, score and extension badges, and results table, and the language row, browser comparison, research callout, architecture chart and blog cards in every README. A new client in the install widget joins the picker's loop; its glyph must exist in `showcase/assets/providers/`. Run `node scripts/build-benchmark-assets.mjs` to refresh the leaderboard chart. After replacing a capture in `docs/assets/screenshots`, run `node scripts/build-readme-screens.mjs` (needs ImageMagick and libwebp) to rebuild the rotating screens.

The root README also ships as `README.<code>.md` in the showcase's other nine languages. When you change README prose, make the same change in each translation. The parity test checks that their anchors, images, commands and links still match `README.md`.

## Before Opening a Pull Request

1. Keep changes focused and explain the user visible impact.
2. Update relevant documentation when behavior or configuration changes.
3. Run the checks that cover the change. For general changes, run:

```sh
npm run validate:extension
npm test
npm run test:mcp-smoke
```

4. Link the related Issue and describe what you tested in the pull request.

## Design Changes

Anything people see follows [DESIGN.md](DESIGN.md) and the design system in [design-system/](design-system/README.md): the palettes, tokens, type, motion, icons and copy rules, plus one page per surface. Run `npm run test:design` (part of `npm test`) before opening a pull request that changes a stylesheet, a token or the design docs. If a change alters a rule that several surfaces follow, update the matching page and add a decision record in `design-system/decisions/`.

## Security

Do not report security vulnerabilities in public Issues or pull requests. Contact a maintainer privately through GitHub so that responsible disclosure can be arranged.
