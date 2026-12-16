---
quick_id: 261216-0id
status: complete
date: 2026-12-16
commits:
  - fd4f9ff
  - d081c26
  - 648d22b
  - 999066d
device_check: passed with one fix (scroll header); WR-08 shade check not run
---

# Quick Task 261216-0id: Make the phone snapshot match FSB's snapshot grammar

## Why

The phone tour on 2026-12-16 found that the phone's screen reading was noisy and lost state:

- `text "text"` lines;
- repeated refs;
- the status bar in every read;
- `Viewport: unknown`;
- launcher icons and links shown as text;
- radios sharing one ref;
- switches with no on/off;
- a slider read as "94371840".

This task writes the snapshot in the extension's grammar, `` `eN: role "name" [flags] = "value"` ``, as `.planning/sources/architecture.md` specifies.

## What changed

- **`project/UiNode.kt`, `project/WindowMapper.kt`**
  - A node now records:
    - long-clickable, focusable and heading;
    - `stateDescription` and `rangeInfo`;
    - the scroll directions it reports;
    - Chromium's role for web nodes;
    - its live child index.
  - `WindowMapper.tree` captures one window.
- **`project/Projector.kt`** (rewritten)
  - Which nodes get a line:
    - only controls, scroll containers and named nodes;
    - a row-sized clickable row speaks for the text inside it;
    - a row whose only control is a switch or radio is one line with that control's state;
    - an unnamed control takes the nearest label on its side.
  - Roles follow architecture.md. Any other clickable node is a button, and a Chromium link is a link.
  - Flags and values:
    - flags are `[disabled] [checked] [selected] [password] [scrollable]`;
    - a slider's value is its state description or a percentage.
  - Windows:
    - app windows are shown, along with other apps' floating windows;
    - a system window in front, such as the notification shade, is shown alone;
    - the status bar, the navigation bar and the keyboard are not listed as content.
  - The header carries `Viewport: WxH`, `Focus: eN` and the main list's scroll edge.
  - Caps:
    - the element cap counts printed lines and adds `[N more elements not shown]`;
    - the character cap cuts at a whole line.
- **`project/RefTable.kt`** (rewritten)
  - Keys are computed over a whole tree, so the snapshot, a read and an action resolve a ref the same way.
  - Copies of one control are told apart:
    - first by the title of their own row;
    - then by how many copies there are and where each sits.
  - Adding or removing a copy makes the refs stale. A ref never slides onto a sibling.
  - Labels are escaped. Lists and text fields keep their keys as they are used.
  - Each published key keeps the path where it was seen.
- **`project/LiveTree.kt`**: a ref's live node is found by that path first and checked against what was captured. A full window read is the fallback.
- **`act/Perception.kt`, `trigger/LiveTriggers.kt`**
  - Reads use the same keys.
  - `get_text` on a row returns its text.
  - A merged row's `checked`, `selected` and `enabled` come from its switch.
- **`act/StaleRef.kt`**: a stale ref answers with "That element ref is stale..." and a recovery hint.
- **`PhoneAccessibilityService.kt`**
  - The viewport comes from the window metrics.
  - The front app window is preferred over System UI.
  - A rootless front window is retried up to 3 times at 100 ms.
- **`project/DomProjector.kt`**: `get_dom_snapshot` uses the same lines and real positions.

## Review

`261216-0id-REVIEW.md` lists 4 critical findings, 9 warnings and 10 info items. Commit 648d22b fixed all four critical findings, WR-01 to WR-08, and IN-01, IN-04, IN-05, IN-09 and IN-10. Commit 999066d holds each one as a regression test (WR-09).

Not changed:

- **IN-02.** Publishing and assigning refs is not atomic. Every caller runs under `BridgeClient.serializeRequest`.
- **IN-03.** `DomProjector.project`'s throwaway ref table is used only by a vault test.
- **IN-06.** Cap edge cases.
- **IN-07.** The rootless retry still adds up to 300 ms on a window that never gets a tree.
- **IN-08.** The double publish. The read path relies on the first publish to refresh which refs are live.

## Verification

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintRelease`: 261 tests, 0 failures, 1 skipped. The forbidden scan is clean, and lint finds nothing new in the changed files.
- **Device check: passed, with one fix, on 2026-12-16.** It ran with Tasks A, B and C stacked, on the owner's Galaxy S24 Ultra (Android 17, One UI), paired over Wi-Fi as `android-qzflok6h`. The first install reached the phone while it was locked. The app's lock stop then revoked the pairing and turned accessibility off, as designed, and the owner turned it back on and paired again.
  - **Settings > Display reads cleanly.** There is no `text "text"`, no repeated ref and no status bar. The header carries `Viewport: 1080x2340` and `Focus`.
  - **State shows.** `radio "Dark" [checked]`, `slider "Brightness" = "35%"` and `switch "Eye comfort shield" [checked]` appear.
  - **Roles.** Home screen icons are buttons with their labels, for example `button "Settings"` and `button "WhatsApp"`.
  - **Chrome.** `textbox "Search Google or type URL" [selected] = "example.com"` reads correctly.
  - **A stale ref says so.** `get_text e29` on a page that had changed answered "That element ref is stale. The screen has changed since the snapshot that named it", with get_page_snapshot as the next action.
  - **Fixed after the check (`fix` and `test` commits after the review).** Display opened at the top and the header said `Scroll: scrollable | atBottom`. A uiautomator dump showed why: Samsung puts the settings list (RecyclerView, 0,801 to 1080,2340) inside a full-screen coordinator ScrollView that reports only a backward scroll, and the header read the largest scroller. The header now takes the innermost list at least half the size of the biggest, with sideways pagers left out, the way `Scrollers` picks the list a scroll moves. After a reinstall, the page opened with `scrollable | atTop`.
  - **Not run:** the One UI notification panel's `isActive` (WR-08). Another agent began driving the phone over adb during the check (an `am start` of the FSB app from the shell at 01:40:55), so the check stopped there.
  - **Seen, not changed here:** home screen widgets give unnamed buttons, and a widget whose text ticks (`"4:37:09 ago"`) gets a new ref on every read, so even pressing Home on the home screen reports `hadEffect: true`.
