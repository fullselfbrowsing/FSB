---
quick_id: 261223-pzw
mode: quick
phase: quick-261223-pzw
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# Patch the two open review findings

## Context

The branch review left two low-severity findings that are still true at `d66f114`:

1. **Card scan treats a dismissed camera prompt as a permanent refusal.** Close the prompt with Back or a tap outside it, and the button sends you to Android's app settings, although Android would still ask. The onboarding fixed this same bug (review IN-55); card scan kept the old rule.
2. **The Google Messages guide is out of date.** It tells the agent that Messages is handed to the person by default. This branch removed that policy, so an agent may decline a task the phone allows.

While reading the code for this plan I found that the first one reaches further. Both screens ask for the same Android permission, but only the onboarding remembers a refusal (`cameraRefused`). Refuse twice in card scan, and the onboarding's Pair step takes the next answer for a dismissal and offers an Allow button that does nothing. Sharing that memory fixes both directions.

## What changes for you

| When | Today | After |
|---|---|---|
| You dismiss the camera prompt in card scan | The button opens Android's settings | The button asks again |
| You refuse it once | It asks again | Same |
| You refuse it twice | The button opens Android's settings | Same, and the onboarding's Pair step now knows too |
| An agent asks for the Google Messages guide | "The default package policy hands this app to the person" | How to use the app, and to check the recipient and text before Send |

No words on screen change, so there is nothing to translate.

## Changes

Paths are under `android/app/src/main/java/com/fullselfbrowsing/phone/`.

1. **`shell/ConsentActivity.kt`**: `cameraRefused` goes from `private` to `internal`, and its comment says card scan uses it too. Nothing else changes there. Card scan must go through the activity because `VaultTabSourceTest` forbids that file from touching preferences.

2. **`shell/CardScanScreen.kt`**: follow the onboarding's rule, reusing `CameraAsk.refusedAfter` and `CameraAsk.forGood`.
   - `activity` becomes `LocalActivity.current as? ConsentActivity`, the only screen that shows the card form.
   - In the answer: read the rationale and the earlier refusal, store `refusedAfter(...)`, then set `blocked = forGood(...)`.
   - One `askCamera()` for both the first ask and the button. It records a refusal Android already shows a rationale for, as `requestCamera()` does.
   - It also ignores a second tap while a prompt is opening. Android cancels the second request at once, and the real answer is then lost (review WR-53).

3. **`record/PackageGuides.kt`**: the Messages entry becomes:
   > Search or scroll the conversation list and open the one the user named, or use Start chat for a new one. Check the name or number at the top and the text in the compose field before tapping Send, which the person may have to approve on the phone.

   It says "may" on purpose: the approval depends on the button's label containing the English word "send", so the agent should not count on it as a safety net.

## Tests

Written beside the code, and run against the old code first to see them fail:

- **`ConsentShellTest`**: `aCameraDismissedIsAskedAgain` also covers `CardScanScreen.kt`: read, store, then decide; the rationale is checked before the launch; there is one launch, behind the guard; the old one-line rule is gone. Its existing check that only `CameraAsk.kt` and `ConsentActivity.kt` name the stored key stays as it is.
- **`CameraAskTest`**: a new case where card scan and the onboarding take turns over one shared refusal, in both orders.
- **`PackageMemoryTest`**: no guide mentions a package policy, and the Messages guide names Send. The count stays 12.

## Verification

1. All unit tests, Android lint, `android/check-forbidden.mjs`, `scripts/check-repo-boundary.mjs` and `scripts/check-readme.mjs`.
2. On the Android 15 emulator (`Medium_Phone_API_35`), with the camera permission reset:
   - Vault, add a card, Scan card, then Back on the prompt: the button still offers to allow the camera, and tapping it shows the prompt again.
   - Refuse twice: the button opens Android's settings. Allow the camera there and come back: the scan goes live.
   - Refuse twice in card scan, then open the onboarding's Pair step and ask there: it offers Open settings.

   Approving this plan is your go-ahead to run the app on the emulator. Your S24 is connected to this Mac right now, so every `adb` command will name the emulator, and nothing will be installed or changed on the S24.

## How it is recorded

- A `/gsd-quick` task on the current branch: one commit per fix with its tests, then a docs commit for the plan, summary, `STATE.md` row and `android/DEVICE-GAP.md`. No Co-Authored-By trailer.
- A review of the diff before the docs commit, with fixes applied.
- Not included unless you ask: pushing, updating PR 1, or installing on the S24.

## Known limit

A phone that refused the camera twice in card scan on an earlier build has no stored refusal, so its Allow button would do nothing until the camera is allowed in Android's settings. "Type it instead" still works. No build has been published, so this can only affect your own test phones.
