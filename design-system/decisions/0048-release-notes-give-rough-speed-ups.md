# 0048. Release notes give rough speed-ups

- Status: Superseded by 0049
- Date: 2026-12-16

## Context and problem statement

The 1.0.0 release notes describe how much sooner MCP actions answer. DESIGN.md
and the voice rules forbid typing a benchmark figure into a page by hand,
because tests tie the site's figures to a source: the benchmark score to
`online-mind2web.json`, versions to `package.json`. A speed-up between two
builds has no such source on the site. It is measured once, when the release
ships, and stays true of that release. The owner asked for rough percentages.

## Considered options

1. Describe the speed-up in words only, such as "much sooner".
2. Give exact timings, such as 621 ms before and 467 ms after.
3. Give rough relative speed-ups, in release notes only.

## Decision outcome

Option 3. A release-notes entry may say how much sooner something answers, as
a percentage rounded to a multiple of 5, such as "about 25% sooner". Each
figure:

- compares the release with the build before it, on the same pages and machine;
- comes from a script in the repository, which `CHANGELOG.md` names with the
  pages it ran on;
- sits with a note on the page that says how it was measured and that times on
  real sites vary.

Everywhere else the old rule holds: no absolute timings, versions in prose,
tool counts or benchmark scores typed by hand. Other pages take every number
from its source.

## Consequences

The release notes can show a speed-up plainly. Release notes are history, so
the figure stays as written when later builds change the timings. Translations
keep the number and each locale's percent style (`25 %` in German and Spanish,
a no-break space in French). Anyone can rerun the named script to check a
figure. DESIGN.md, the voice foundation and `.claude/rules/ui-styling.md` name
this exception next to the rule.

## Evidence

- `showcase/angular/src/app/pages/release-notes/release-notes-page.component.html`:
  the 1.0.0 section and its measurement note.
- `CHANGELOG.md`, v1.0.0 Performance: the figures, the script and the pages.
- `scripts/perf/mcp-bench.mjs` and `tests/fixtures/perf/`: the measurement.
- `tests/mcp-version-parity.test.js`: treats `releaseNotes.*` units as history
  when it checks tool counts.
