---
quick_id: 261221-6gm
status: complete
date: 2026-12-21
commits:
  - 86206d0
  - a71c6a2
---

# Quick Task 261221-6gm: the phone's tools do what their names say

Third of three tasks from the UAT on the owner's S24 Ultra. Kotlin only: no server file changed. The work was done inline, with no spawned agents.

## What changed

| Part | Change |
|------|--------|
| `click` by text | `act/TextTarget.kt`: the text is turned into the ref it names before the call is decided, so the approval, the app rules, the journal and a held call all see the element. `text_not_found` and `text_ambiguous` press nothing. |
| Wrong targets | `selector_not_ref` for a CSS selector, `invalid_arguments` for no target. `refStale` is left for a ref that is gone. |
| `select_option` | Clicks the field, waits for the list, and clicks the option whose text is `value`. With none it closes the list and answers `option_not_found` with the options seen. |
| `right_click` | A long press, longer than the phone's own Touch and hold delay. |
| `scroll_to_top`, `scroll_to_bottom` | The list that moves is picked over the container around it. The list is followed by its class and id, not by its place in the tree. A list that moves nothing in two steps is done, no new step starts after 3 seconds, and the answer says whether the end was reached. |
| Drags | `edge_gesture` with the clear range for a point on the system's edges. A drag between refs starts inside the element and off the edge. |
| Screenshots | `act/ScreenshotAsk.kt`: `region` and `element` are cut from the full-size picture after the masks are painted. `full_page` and device emulation return the screen with a warning. |
| Browser tabs | `act/WebTabs.kt`: `navigate` keeps its agent's browser tab, `open_tab` takes a new one. |

## What the review changed

- **An option is approved as itself.** The owner's approval of the field never covers the option. One whose label or screen needs approval is not pressed: `option_needs_approval` gives its ref for a `click`, which asks.
- **"Follow" never presses "Unfollow".** Text inside a name counts only from the start of a word.
- Two options that fit equally have words of their own. The shared ones said nothing was clicked, and by then the field was.
- `select_option` without a reading of the screen first is refused. Everything after the click would have passed for an option.

## Verification

- `./gradlew :app:testDebugUnitTest :app:assembleDebug`: 1381 tests, 0 failures, 1 skipped (`LanInteropTest`, as before). The forbidden scan was clean.
- The server's suite, which reads the phone's words: 504 of 504.
- **Red proofs:** 14 deliberate breaks failed 19 tests. The files were restored and compared.

## What the phone changed

The plan asked for the 12-second scroll to be traced on the phone before the fix. The phone was not free then, so `86206d0` was written from the code. On the S24 it was fast and wrong: `scroll_to_bottom` in Settings' app list answered "at the bottom" one page down.

- **Traced cause.** A list was known by its path in the tree. When the header above it scrolled away, the list's path changed, and only the container around it was found again. The container takes the scroll, says it can move, and stands still, so its two missed steps passed for the end.
- **The fix, `a71c6a2`.** `Scrollers.follow` finds the list again by its class, id and package, and of several by the place it had. A list that is gone ends the call. `LiveTree.scrollWith` looks it up the same way, which `scroll` by pages in a session FSB unlocked needs too.
- **A new answer.** When the list itself still says there is more and does not move, the answer says so and does not call it the end.
- **3 seconds, not 4.** The last step and the reading after it come on top, so a call took up to 4.3 seconds on the phone.

With the fix: 1385 tests, 0 failures, 1 skipped, and 504 of 504 on the server. Five more deliberate breaks each failed a test. The phone's results are in `android/DEVICE-GAP.md`.
