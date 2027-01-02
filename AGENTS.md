# AGENTS.md

Guidance for coding agents working in this repository. Contributors who use Claude Code with a local `CLAUDE.md` should add the line `@AGENTS.md` to it. Claude Code reads this file on its own only when no `CLAUDE.md` exists.

## What lives where

| Path | What it is |
|---|---|
| `extension/` | The Chrome MV3 extension: `ui/` (control panel, onboarding, and the frames of the bar and the vault sheet on pages), `content/` (scripts, overlays and the autopilot's bar on web pages), `shared/fsb-ui-core.css` (product tokens), `_locales/` (UI copy in fifteen locales) |
| `showcase/angular/` | The showcase site (Angular). `src/styles.scss` holds the site tokens |
| `showcase/server/` | The server for the showcase on Fly |
| `mcp/` | The MCP server, for browsers and phones |
| `android/` | The Android app, with its own docs, designs and plans. Read [`android/AGENTS.md`](android/AGENTS.md) before changing it |
| `design-system/` | The design system: tokens, rules, surface pages, decision records, specimens. Start at [DESIGN.md](DESIGN.md) |
| `tests/`, `scripts/` | The test suites and the checks they run |

## Commands

- `npm run validate:extension` checks the extension files.
- `npm test` runs the full suite, except the planted faults below. It stops at the first failure, and one suite binds port 7226. If a local FSB host holds that port, the run halts early and the later suites never run.
- `npm run test:autopilot-faults` plants one bug at a time in the autopilot and checks that its tests notice. Run it when you change a file that `tests/tools/agent-loop-pi-faults.js` names, or the autopilot's tests. It takes about ten minutes on a 12-core Mac. Name a fault to run only that one, and pass `--lanes 3` to leave cores free. CI runs it in parts, in a job of its own.
- `npm run test:design` runs only the design-system checks.
- `npm run perf:gate` times a set of MCP calls on the commit your branch left `main` at and on your tree, in turns, and fails when one got more than 15% and 15 ms slower. It runs an isolated Chrome for Testing (set `FSB_CHROME_BIN`, or install one with `npx @puppeteer/browsers install chrome@stable --path ~/.cache/puppeteer`), takes six to ten minutes, and is not part of `npm test`.
- In `showcase/angular`: `npm run lint:i18n` and `npm run test:ci`.
- In `android`: `./gradlew :app:testDebugUnitTest`. `npm test` does not run it. The app's tests read `mcp/src`, `mcp/ai`, `mcp/data`, `extension/ai/tool-definitions.js`, `showcase/server/src/trial` and `tests/fixtures/voice-lock-parity.txt`, so CI also runs them when those change.
- CI runs Node 20, so do not use Node 22+ APIs in scripts or tests. Only the `android` job uses Node 24.
- CI tests each commit once: for its pull request into `main`, or from the push (`branch-ci.yml`) when there is none. A new push cancels the run before it, so collect commits into one push.

## Rules that trip people up

- **New `npm test` commands.** Add a new command to the `test` chain in `package.json` exactly once, and add the same string to `REFINEMENT_ROOT_TEST_COMMANDS` in `tests/delegation-phase-contract.test.js`. That test pins hashes of the historical chain.
- **Source pins.** Many tests pin exact source text: sha256 hashes of `extension/ui/onboarding.css` and `onboarding.html`, exact substrings, and counts of tokens, including in comments. Before editing a shipped file, find its pins with `grep -rl "<file name>" tests/`. Recompute a pin in the same change, with a comment saying why. For `extension/background.js` and the files in `extension/background/`, search with `grep -rlE 'background\.js|worker-source' tests/`: most suites read them as one text, through `tests/helpers/worker-source.js`.
- **Worker parts.** `extension/background.js` loads each file in `extension/background/` with a line of its own, where the code stood before it moved or, for `message-handlers.js`, just above the message router that calls it. All of them share one global scope. A function in a part exists only once that line has run. Code that runs while the worker loads must not name it earlier: nothing fails, `typeof fn` is just `'undefined'` and another branch runs. A part has no `'use strict'` and loads no script itself. `tests/worker-parts.test.js` checks all of this, and `tests/worker-dead-code.test.js` fails on a worker function or message that nothing uses. A test that reads the worker as text uses `tests/helpers/worker-source.js`. The router stays in `background.js` as the list of accepted actions. An action that needs more than a few lines is a function `fsbOn<Action>(request, sender, sendResponse)` in a part, mostly `background/message-handlers.js`: the router returns what it returns, so it is not `async`, and returns `true` when it replies later.
- **Failure labels.** The server loads `extension/shared/failure-diagnostics-schema.js` and refuses a whole batch that holds one label it does not know. The extension has deleted the batch by then, so those counts are lost. A new tool, reason, surface, platform or channel label must be merged and deployed (`main` deploys the server) before a release sends it. `FailureSchema.kt` in `android/` keeps its own copy of the lists.
- **Copy.** Extension UI text goes through `extension/_locales/*/messages.json`; `scripts/verify-extension-copy.mjs` fails on uncatalogued English. Showcase text carries Angular i18n markers; `lint:i18n` fails on unmarked text.

## UI work

Read [DESIGN.md](DESIGN.md) first. In short:

- **MUST** take values from the tokens of the surface's own palette:
  - site tokens on the showcase and onboarding;
  - `--fsb-*` on the control panel and the recording player;
  - the `#ff8c00` overlay family on web pages.
- **MUST** change a token's twin in `design-system/tokens/` whenever you change a shipped token.
- **MUST** honour `prefers-reduced-motion`, keep focus visible, and make new controls at least 44px square.
- **MUST NOT** use emoji, add icon sets, or hard-code versions, tool counts or benchmark figures.
- **MUST** run `npm run test:design`. A new raw colour, z-index or font stack in a shipped stylesheet fails it. Use a token, or mark a literal that must stay with a comment starting with `design-literal-ok:` and a reason.
- When a change alters a rule that several surfaces follow, update the page under `design-system/` and add a decision record in `design-system/decisions/`. When a correction from a person changes a design rule, propose the matching edit to DESIGN.md or a decision record in the same change.
- Planning specs for UI work should cite DESIGN.md as the baseline and record only what differs.
