---
quick_id: 261223-pzw
status: complete
date: 2026-12-23
commits:
  - 8e2400e
  - e96af22
---

# Quick Task 261223-pzw: the camera prompt in card scan, and the Google Messages guide

The two low-severity findings the branch review left open.

## What changed

- **Card scan** (`CardScanScreen.kt`): a camera prompt closed with Back leaves "Allow camera", which asks again. Before,
  the button went to Android's settings, although Android would still ask. It follows the onboarding's rule
  (`CameraAsk`, review IN-55), and ignores a second ask while a prompt is open (WR-53).
- **One refusal for both screens** (`ConsentActivity.kt`): card scan reads and keeps the same stored `cameraRefused` as
  the onboarding. Before, two refusals in card scan left the onboarding's Pair step with an Allow button that did nothing.
- **Google Messages guide** (`PackageGuides.kt`): it says how to use the app and to check the recipient and the text
  before Send. It still said the app is handed to the person, which has not been so since 261216-pn4.

No words on screen changed.

## Checks

| Check | Result |
|---|---|
| The two new source tests on the old code | Both failed, as they should |
| Unit tests | 1,910: none failed, 1 skipped as always |
| Android lint | No errors |
| `check-forbidden.mjs`, `check-repo-boundary.mjs`, `check-readme.mjs` | Clean |
| Emulator, Android 15: Back on card scan's prompt | "Allow camera" stays, and a tap shows the prompt again. The same after one refusal |
| Emulator: refused twice in card scan | "Open camera permission settings". With the camera allowed there, the scan was live on return |
| Emulator: then asked on the onboarding's Pair step | "Open settings" |
| Emulator: then FSB restarted, and card scan opened | "Open camera permission settings" at once |
| Review of the diff | Nothing to fix |

The emulator ran read-only, so nothing was kept on it. `CameraAskTest`'s new case, the two screens taking turns, passes on
the old code too: it checks the rule for both screens, and the rule did not change.

## Not checked

- Two refusals on the Pair step first and card scan after: the unit test only.
- The guard against a second ask: its place in the code only. Two quick taps on the emulator did no harm, but the second
  may have landed on the prompt.
- A tap outside the prompt: on this emulator it does not close it, so only Back was seen.
- The guide as an agent receives it from a phone.
- Nothing was installed on the owner's S24.

## Known and left as they are

- After a refusal, a camera allowed in Android's settings and then set there to "Ask every time" still has the stored
  refusal, so a dismissed prompt then offers settings instead of asking again. Seen on the emulator in card scan. The
  onboarding's rule is the same. The camera can still be allowed from that page.
- A phone that refused twice in card scan on an earlier build has no stored refusal, so "Allow camera" does nothing until
  the camera is allowed in Android's settings. "Type it instead" works. No build has been published.
