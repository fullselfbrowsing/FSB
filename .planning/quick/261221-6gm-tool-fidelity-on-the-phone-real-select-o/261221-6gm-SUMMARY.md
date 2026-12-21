---
quick_id: 261221-6gm
status: complete
date: 2026-12-21
commits:
  - 86206d0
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
| `scroll_to_top`, `scroll_to_bottom` | The list that moves is picked over the container around it. A list that moves nothing in two steps is done, the call stops at 4 seconds, and the answer says whether the end was reached. |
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

## Not traced first

The plan asked for the 12-second scroll to be traced on the phone before the fix. The phone was not touched during the task, so the cause, Samsung's container taking the scroll without moving, is read from the code. The phone check confirms it or not. It is in `android/DEVICE-GAP.md` with the others, which run on one build.
