---
phase: 13-settings
plan: 11
subsystem: phone-app
tags: [kotlin, compose, coroutines, assets, licences, accessibility, design-parity, junit4]

# Dependency graph
requires:
  - phase: 13-settings
    provides: "SettingsCopy.LICENCE_UNREADABLE (13-01); SettingsPage, SettingsSection, SettingsCard, CardDivider, GroupHeading, SettingsRow (leading, enabled, onClick null), OutsideRow, settingsText, pressedWash, settingsFocusRing and SettingsSizes (13-05); LegalPage with HelpLinks.LEGAL and HelpLinks.PRIVACY (13-10)"
  - phase: 11-redesign
    provides: "HelpCopy and HelpLinks, openLink, the Help drawables and the Prometheus wordmark, OpenSourceLicences and the texts in assets/licenses/"
provides:
  - "HelpPage(status, scroll, back, guide): Help as a Settings page of icon lists (D-25)"
  - "LicencesPage(status, scroll, back, open): every component, each entry with a text opening it by name (D-27, UD-10)"
  - "LicenceTextPage(status, scroll, back, entry): the licence's name as the title and its texts as sans 13/19 muted paragraphs 12 apart, read on IO (D-27, D-34, UD-11)"
  - "licenceParagraphs(text) and licenceTitle(licence), pure"
  - "The Font Awesome credit listed always, naming the onboarding and Settings icons (D-40)"
  - "HelpPageTest: 6 tests; LicencesTest: 3 new tests and 1 replaced"
affects: [13-12, 13-13, 13-14, 13-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A long list in a scrolling Settings page is drawn a step at a time: a derivedStateOf on the page's ScrollState (room left below the view against two viewports) and a LaunchedEffect add a step a frame, and the count is saveable"
    - "A row with two notes (a licence entry) is its own small composable on pressedWash, settingsFocusRing and settingsText, since SettingsRow has one note"

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpPage.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencePages.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/HelpPageTest.kt
  modified:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt
    - android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt

key-decisions:
  - "Licence text adds paragraphs 40 at a time while the page's end is within two screens. ML Kit's notices are 2.4 MB in about 7,600 paragraphs, too many to lay out in one frame. The page keeps the planned SettingsPage, ScrollState and plain column"
  - "Discord is SettingsRow(..., enabled = false, onClick = null): drawn at .5, announced disabled, and not a control"
  - "The Prometheus mark stays a fixed-size picture (15.dp.asText() at 16), as HelpScreen drew it, so it fits its 24 box whatever the text size"
  - "Loading and the unreadable line are the app's own words, so they follow the app's direction. Only a licence's paragraphs go inside LeftToRight"
  - "A licence entry is its own LicenceRow (title and two notes 2 apart), as SettingsLicences.html draws it. SettingsRow has one note, and SettingsParts.kt is left as 13-05 made it"
  - "A Licence text route whose entry no longer exists shows the Open-source licences title and the unreadable line"

patterns-established:
  - "HelpPageTest.eachLinkOpensFromOnePlace: each of the 18 HelpLinks constants occurs once across HelpPage.kt and LegalPage's body, 16 of them in HelpPage.kt, each through openLink(context, HelpLinks.X)"
  - "LicencesTest.thePagesLookTheGlyphUpByNameAndReadTextsOffTheMainThread: one assets.open, inside the one withContext(Dispatchers.IO) block under produceState, with runCatching per file and the split on IO"

requirements-completed: []

# Metrics
duration: 5min
completed: 2026-12-22
---

# Phase 13 Plan 11: Help, Open-source licences and Licence text Summary

**Help, Open-source licences and Licence text are now Settings pages, ready for 13-12 to route. Help is the design's icon lists in order, with sixteen outside rows that each open their own link, Guided setup on the panel's guide, and Discord shown but disabled. Open-source licences lists every component, and an entry with a text opens it. Licence text reads its files on IO and draws sans 13/19 muted paragraphs 12 apart. It shows "Loading" until the files arrive and a clear line when none can be read. A long text is added a step at a time so it never stalls a frame. The Font Awesome credit is now listed always, for the Settings and onboarding icons.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-12-22T22:40:56Z
- **Completed:** 2026-12-22T22:45:57Z
- **Tasks:** 2
- **Files modified:** 5 (3 created, 2 modified)

## Accomplishments
- **Help (`HelpPage`, D-25):** `SettingsPage(status, HelpCopy.TITLE, back, scroll)`, in `Help.html`'s order, every card divided 56 to 16:
  - A card with no heading:
    - Getting started (`ic_rocket`);
    - Guided setup (`ic_route`), `SettingsRow(..., onClick = guide)`, with no external icon;
    - Support & FAQ (`ic_life_ring`).
  - Project: Source code (`ic_code` 22.5 x 18), Issues, Release notes, Stats and License.
  - Research:
    - The heading has a bottom margin of 2.
    - Its note sits at 0 / 16 / 8, at 13/18 muted.
    - Lattice: `ic_lattice` 25 x 25, in the ink.
    - Concierge: `ic_concierge` 25 x 13, in the accent.
    - PhantomStream: the dark or light drawing, untinted, 25 x 25.
    - Prometheus: `wordmark("P", "M")` in `wordmarkFonts()` at 15/16, letter spacing -0.3, hidden from TalkBack.
    - Each mark overflows the 24 box evenly.
  - Blog, with no captions: Independent research, Webwright, Grok Bot (`ic_robot` 15.8 x 18), and All posts (`ic_st_newspaper`), which is now a row.
  - Community:
    - X.
    - Discord (`ic_discord` 22.5 x 18): `enabled = false, onClick = null`, so it is drawn at .5, announced disabled and opens nothing.
  - Sixteen `OutsideRow`s end in `ic_external` 12 x 12. Each calls `openLink(context, HelpLinks.X)` with its own constant.
  - Gone: the Privacy tile, the accent tiles, the All posts button and the Back to Settings row.
- **Open-source licences (`LicencesPage`, D-27):**
  - One `SettingsCard` inside `LeftToRight { }` of every `OpenSourceLicences.all(hasVaultGlyph)` entry, divided 16 to 16.
  - The glyph is found by `getIdentifier("ic_vault", "drawable", ...)`.
  - Each `LicenceRow` is at least 56 high, with padding 10 and 16:
    - the name and version (or the name alone) at 15/21 weight 500;
    - then the licence and the holder, each at 13/18 muted, 2 below.
  - An entry with `textAssets` is a button with the wash and focus ring and calls `open(entry.name)`. One without is plain text, not dimmed (UD-10). TalkBack reads each as one.
- **Licence text (`LicenceTextPage`, D-27, D-34):**
  - The `Licence` is found by name in `all(true)`.
  - The title is `licenceTitle(licence)`, for example "Apache License 2.0" (UD-11). A missing entry shows the Open-source licences title.
  - The texts are read by `produceState<List<String>?>(null, entry) { value = withContext(Dispatchers.IO) { ... } }`:
    - one `context.assets.open(` per file, each inside `runCatching`;
    - the readable files are split through `licenceParagraphs` on IO, in order.
  - What it shows:
    - before the texts arrive, `OpenSourceLicences.LOADING`;
    - when no text could be read, `SettingsCopy.LICENCE_UNREADABLE`;
    - otherwise the paragraphs, inside `LeftToRight { }`, 12 apart at 13/19, letter spacing 0.15, muted, with `LineBreak.Simple` and `Hyphens.None`.
- **The pure helpers:**
  - `licenceParagraphs`: a line that is empty once trimmed ends a paragraph, the trimmed lines are joined with one space, and no paragraph is empty.
  - `licenceTitle`: drops a trailing `, http(s)://...`.
- **Font Awesome credit (D-40):**
  - "Font Awesome Free, icons" is always the last entry.
  - Its notice: "Icons by Fonticons, Inc.: the onboarding and Settings icons, from the owner's design".
  - When the glyph is present, it adds ", and the vault icon, from 6.6.0".
  - The notice ends ". https://fontawesome.com/license/free".
  - `textAssets` stays empty, and the KDoc says so.
- **Tests:**
  - `HelpPageTest` has 6 cases:
    - `eachLinkOpensFromOnePlace`
    - `guidedSetupCallsGuide`
    - `discordIsShownButOpensNothing`
    - `theOldTilesAreGone`
    - `theSectionsAreInOrder`
    - `thePageIsDrawnThroughTheSettingsParts`
  - `LicencesTest` replaces `fontAwesomeIsListedOnlyWithTheVaultGlyph` with `fontAwesomeIsListedAlwaysAndNamesTheVaultOnlyWithItsGlyph`, and adds:
    - `thePagesLookTheGlyphUpByNameAndReadTextsOffTheMainThread`
    - `paragraphsJoinLinesAndSplitOnBlankLines`
    - `everyNamedTextIsReadable`

    The dialog test, the Settings tab test and the sentence-case test stay for 13-12 and 13-13.
  - Results:
    - HelpPageTest 6/6, LicencesTest 16/16, SettingsCopyTest 16/16, OnboardingParityTest 11/11.
    - The full unit suite: 1770 tests, 0 failures, 1 skipped on purpose.
    - `:app:compileDebugKotlin` has no warning in the three files.
    - `node android/check-forbidden.mjs` and `node scripts/check-repo-boundary.mjs` pass.

## Task Commits

1. **Task 1: The Help page, and HelpPageTest** - `f8a037c` (feat)
2. **Task 2: Open-source licences and Licence text, and the Font Awesome credit** - `5d842da` (feat)

## Files Created/Modified
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpPage.kt`: `HelpPage` (154 lines).
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencePages.kt`: `licenceParagraphs`, `licenceTitle`, `LicencesPage`, `LicenceRow`, `LicenceTextPage`, `LicenceParagraphs` and `LicenceParagraph` (194 lines).
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt`: the Font Awesome entry is listed always, with the widened notice, and the `all` KDoc is updated.
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/HelpPageTest.kt`: 6 tests (151 lines).
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/LicencesTest.kt`: 1 test replaced and 3 added.

`HelpScreen.kt`, `LicencesDialog.kt` and `ControlPanel.kt` are untouched. 13-12 stops calling them, and 13-13 deletes them.

## Decisions Made
- **The Discord row is not a control:** `onClick = null` with `enabled = false`, so it is drawn at .5 and announced disabled, as the design's `aria-disabled` link is. There is no no-op click.
- **The Prometheus mark keeps a fixed size.** It is drawn at `15.dp.asText()` / `16.dp.asText()`, as HelpScreen drew it, so the two letters fit their 24 box as the icons beside them do. UI-SPEC's "15sp / 16sp" is the size at the default text scale.
- **Direction:** the licence card and the paragraphs are inside `LeftToRight { }`. "Loading" and the unreadable line are translated words, so they follow the app's direction, as the header does.
- **LicenceRow is local:** the design's entry has two notes, each 2 below the line above. `SettingsRow` has one note, so the entry is a small composable built on the same parts (`pressedWash`, `settingsFocusRing`, `settingsText`, `SettingsSizes`), and `SettingsParts.kt` is left as it was.
- **A missing entry:** a saved route that names an entry no longer in the list shows the Open-source licences title and the unreadable line. It never shows an empty page.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Licence text draws a long text a step at a time**
- **Found during:** Task 2
- **Issue:** The plan's page is one plain column of every paragraph. `mlkit-third-party-licenses.txt`, which both ML Kit entries open, is 2.4 MB in 7,626 paragraphs. Composing and laying out all of them in the first frame after the read would hold the main thread for seconds. The old dialog used a `LazyColumn` for this reason. A `LazyColumn` cannot sit inside `SettingsPage`'s scrolling column, and the host (13-12) passes a `ScrollState`.
- **Fix:** `LicenceParagraphs` keeps the planned `SettingsPage`, `ScrollState` and plain column:
  - It draws the first 40 paragraphs.
  - A `derivedStateOf { scroll.maxValue - scroll.value <= 2 * scroll.viewportSize }` and a `LaunchedEffect` add 40 more each frame while the page's end is within two screens. Before the first layout `maxValue` is unbounded, so nothing is added until then.
  - The count is `rememberSaveable`, so a page coming back has as many paragraphs as when it left.
  - Every other text is 81 paragraphs or fewer, so it shows in one or two steps.
- **Files modified:** `LicencePages.kt`, with pins in `LicencesTest`.
- **Commit:** `5d842da`

### Additions beyond the plan
- **Stronger pins in the planned tests:**
  - HelpPage has exactly 16 `HelpLinks.` lines, each through `openLink(context, ...)`, and no `startActivity(`.
  - Rows, headings and the Research note are in `Help.html`'s order and positions.
  - There are 13 dividers, each at 56.
  - All posts is a row.
  - No `Text("` literal and no `stringResource(` in HelpPage.kt.
  - The licence pages hold no dialog, `TextButton`, `LazyColumn` or `CLOSE`.
  - Licence text uses 13/19 and 12 apart, and the step pins hold.
  - `licenceTitle` leaves no address in any entry's title.
  - The Apache text's first three paragraphs are the design's.

## Issues Encountered
- In `HelpPageTest`, the divider count was first written as 15. The cards have 18 rows, so there are 13 dividers. The count was corrected before the first run, and both tasks then passed their verify commands on the first run.

## Known Stubs
None. Help opens the real links and the panel's guide. The licence pages read `OpenSourceLicences` and the bundled assets. Nothing routes to them yet: 13-12's host routes Help, Licences and LicenceText here.

## Threat Flags
None. The plan's register covers these pages, and each mitigation is pinned:
- **T-13-39:** there is one `assets.open`, inside the one `withContext(Dispatchers.IO)` block under `produceState`, and a long text is added a step at a time (`thePagesLookTheGlyphUpByNameAndReadTextsOffTheMainThread`).
- **T-13-40:** the Font Awesome entry is always listed and names the Settings icons (`fontAwesomeIsListedAlwaysAndNamesTheVaultOnlyWithItsGlyph`).
- **T-13-41:** only `HelpLinks` constants are opened, each once across Help and Legal, through `openLink` (`eachLinkOpensFromOnePlace`). SettingsCopyTest's URL pattern still passes.
- **T-13-42 (accepted):** Guided setup calls the panel's own `guide` (`guidedSetupCallsGuide`).

## Next Phase Readiness
- **13-12:**
  - Route `Help` to `HelpPage(status, scroll, back, guide)`.
  - Route `Licences` to `LicencesPage(status, scroll, back) { open(SettingsRoute.LicenceText(it)) }`. `it` is the entry's name, which `LicenceTextPage` looks up in `all(true)`.
  - Route `LicenceText` to `LicenceTextPage(status, scroll, back, top.entry)`.
  - The three signatures are the ones the plan names.
  - In `SettingsCopyTest.helpAndLegalOpensHelpTheTwoPoliciesAndTheLicences`, the new count across `HelpPage.kt` plus `PrivacyPages.kt` holds now. Each of the 18 constants occurs once, and `HelpPage.kt` holds `onClick = guide` and no `discord.g`.
- **13-13:**
  - `LicencesDialog.kt` and its test `theDialogLooksTheGlyphUpByNameAndReadsTextsOffTheMainThread` can go.
  - `OpenSourceLicences.CLOSE` is read only by the dialog and the sentence-case test.
  - `HelpCopy.BACK`, `HelpCopy.PRIVACY` and `PRIVACY_CAPTION` are not read by `HelpPage.kt`. `PRIVACY` and `PRIVACY_CAPTION` are still read by `LegalPage`.
- **13-16:** at the Phase 12 merge, 12-08's doc edit in `HelpScreen.kt` meets 13-13's deletion. Keep the deletion. `HelpPage.kt`'s Guided setup calls `guide`, which 12-08 routes to the onboarding.

## Self-Check: PASSED
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/HelpPage.kt (154 lines, at least 90; the planned signature; 16 `HelpLinks.` lines; 0 `HelpLinks.PRIVACY|LEGAL|Tile(`)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/LicencePages.kt (194 lines, at least 100; all four functions; 1 `assets.open(`)
- FOUND: android/app/src/test/java/com/fullselfbrowsing/phone/shell/HelpPageTest.kt (151 lines, at least 40; 6 @Test)
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/OpenSourceLicences.kt ("Settings icons" in the notice; no `if (hasVaultGlyph) {`)
- FOUND: commit f8a037c
- FOUND: commit 5d842da

---
*Phase: 13-settings*
*Completed: 2026-12-22*
