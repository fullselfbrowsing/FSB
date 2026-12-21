# 0049. Release notes give measured times beside rough speed-ups

- Status: Accepted
- Date: 2026-12-21

Supersedes 0048. The percentages, their rounding and the note on the page stay; the ban on timings goes.

## Context and problem statement

[0048](0048-release-notes-give-rough-speed-ups.md) let release notes give rough
percentages and no timings. On the 1.0.0 page the owner asked for the times as
well, found the tool names too technical, and found the bars confusing: the new
build's bar took seconds to fill beside an old bar that was already full, so
the faster build looked slower.

## Considered options

1. Keep percentages only, and drop the bars.
2. Show times and percentages, and keep the bars as they were.
3. Show times and percentages, with bars drawn and animated to the real time.

## Decision outcome

Option 3. A release-notes entry may say how long something takes now and how
long it took before, next to a percentage rounded to a multiple of 5. Each
figure:

- compares the release with the build before it, on the same pages and machine;
- comes from a measurement that `CHANGELOG.md` describes: a script in the
  repository and its pages, or the live site it was timed on;
- sits with a note on the page that says how it was measured and that times on
  other sites vary.

Name what the user does ("a click", "typing in a field"), not the tool an agent
calls.

A picture of speed uses one scale for every bar, so length is time. If it
moves, it moves in real time: a bar for 0.47 seconds is finished after 0.47
seconds, and its number counts up with it. Reduced motion shows the finished
bars.

Everywhere else the old rule holds: no timings, versions in prose, tool counts
or benchmark scores typed by hand. Other pages take every number from its
source.

## Consequences

Readers can compare the builds without knowing FSB's tools. Release notes are
history, so the figures stay as written when later builds change the timings.
Translations keep the numbers, with each locale's decimal mark, unit and
percent style (`0,47 s` and `25 %` in French, `0.47 秒` in Japanese). The page
test compares each bar's length with the time printed beside it.

## Evidence

- `showcase/angular/src/app/pages/release-notes/release-notes-page.component.html`:
  the 1.0.0 performance section and its measurement note. `speed-bars.directive.ts`
  beside it grows the bars and counts their times from one clock.
- `showcase/angular/src/app/pages/release-notes/release-notes-page.component.spec.ts`:
  the bars against their printed times.
- `CHANGELOG.md`, v1.0.0 Performance and Fixed: the figures, the script, the
  pages and the live site.
- `scripts/perf/mcp-bench.mjs` and `tests/fixtures/perf/`: the measurement.
- `tests/mcp-version-parity.test.js`: treats `releaseNotes.*` units as history
  when it checks tool counts.
