---
phase: quick-261216-pn4
slice: A (safety and access core)
reviewed: 2026-12-17T02:22:27Z
depth: deep
diff_base: e65dc51
head: 854b8a0
files_reviewed: 25
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/EffectClassifier.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/AppAccess.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/SensitiveApps.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityCatalog.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityController.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/ShownWindows.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/AppAccessStopsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/SystemScreenWiringTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/ActionReviewTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/AdaptedToolsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/AppAccessActionsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/PerceptionTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/act/ResultWordsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorReviewTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/AccessSitesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/AppAccessTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/EffectClassifierTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEntryRulesTest.kt
findings:
  critical: 2
  warning: 2
  info: 4
  total: 8
status: issues_found
---

# Quick task 261216-pn4, slice A: Code Review Report

**Reviewed:** 2026-12-17T02:22:27Z
**Depth:** deep (call chains traced through BridgeClient, PlatformGestureSink, ScrollPaths, LiveTree, LiveTriggers, VaultController and ConfirmationGate, read only)
**Files Reviewed:** 25
**Status:** issues_found

## Summary

The access model change is clean. Nothing in app access produces `no_go`, both `no_go` branches of `SafetySupervisor.decide`, the window-state stop, the `no_go` arm of `client.onRefusal` and the `no_go` term of `dispatchObservation` are gone. The remaining stops are unchanged: locked phone, pairing lost, Advanced Protection, injection, Kill, the volume chord and Kill Switch. A stored mode is read back for every valid package (`AppAccess.kt:442-454`), so nothing the owner explicitly stored as Off becomes Auto. Apps that were Off only by the old Sensitive default do become Auto on upgrade, which is decision D-01.

The new approval-sheet safety net for the permission controller and the package installer has two verified holes. Through either one, the agent can press "While using the app", "Only this time", "Update", "Update anyway" or the uninstall "OK" with no sheet:

- `cdpScrollAt`, and the swipe fallback of `scroll`, are exempt from the screen rule. Their strokes are real touches that start where the agent chooses (CR-01).
- The sink's backstop now trusts the live foreground rather than the package the touch was decided for. At `e65dc51` the same backstop refused every touch on these screens (CR-02).

Answers to the specific questions:

- **Taps by ref.** These are held when the ref is in the screen. A ref in a screen that is not in front opens a sheet that can never run (WR-01). A ref's fallback tap is covered by CR-02.
- **Coordinate tools in split screen or a pop-up view.**
  - The screen not in front: refused before decide, except `cdpScrollAt`. The sink refuses that scroll's start point.
  - The screen in front: held, except `cdpScrollAt` (CR-01).
- **Key presses, Enter and IME actions.** These are held while the screen is in front. Neither screen has an editable field, so the focused-editable paths have nothing to reach there.
- **`set_attribute` and `insert_text`.** `set_attribute` is in `ABSENT_TOOLS`. `insert_text` is not dispatched and answers `not-ready`.
- **Capabilities.** Every capability always asks, with an explicit effect (`CapabilityController.kt:127-131`).
- **`vault_fill`.** Its frame type is `""`, and it only sets text on fields that `vaultFieldAccepts` approves.
- **Global actions.** Back, Home and Recents only leave or deny.
- **Triggers.** They read but never act. They do read Off apps (WR-02).
- **An approved replay.** The replay runs the executor again (`systemScreenBehind`, `decide` with `gate.matches`, `pointRefusal`). The held run requires the foreground to be the gate's package (`PhoneAccessibilityService.kt:466-476`), so it does not land on another app. The race in CR-02 still applies to the gesture itself.
- **OEM package names.** `com.samsung.android.packageinstaller` and `com.samsung.android.permissioncontroller` both end in the two suffixes, so the sheet rule covers them. What is known is the citation in `261216-600-RESEARCH.md:335`: Google's names on SM-S921B and SM-S928B, and no Samsung-named screens. The Rules rows, however, write only the four `com.android`/`com.google.android` names (IN-03).
- **Can the agent approve its own sheet?** No path was found:
  - While a prompt is open, `decide` refuses every mutating tool (`SafetySupervisor.kt:43`).
  - BridgeClient refuses every frame while `approvedAction != null` (`PhoneAccessibilityService.kt:239-241`).
  - `ConfirmationGate.resolvePrompt` is called only from `ConfirmationActivity`.
  - Once a prompt has timed out, its `promptId` is null, so a late tap on the sheet's Allow does nothing.

Concurrency and lifecycle:

- `AppAccess.install` is posted to the observation thread (`PhoneAccessibilityService.kt:379`). The synchronized `install` is then taken again on the main thread by `feedLaunchable` (`:504`, `:876-881`, with `fedCatalog` null at first), before the bridge is created. So no agent call can see the store-less "everything Auto" answer. The SUMMARY's bullet about "the first moment" overstates the risk.
- The new code adds no shared mutable state. Its window reads happen at check time, which is the root of the race in CR-02.

Rules:

- No added line adds "data"+"Sync" or the all-packages permission outside `.planning/quick`. `PROJECT.md` rewrites one line that already held the permission name, so the net count is 0.
- No emoji was added.
- `indicator/OverlayBadge.kt` is untouched.
- `git log e65dc51..HEAD` carries no trailer of any kind.

## Critical Issues

### CR-01: A short `cdpScrollAt` inside a permission or installer button presses it with no sheet

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt:146-155` (the `SCREEN_QUIET` set, used at `:134-137`), with `act/ActionExecutor.kt:192-194` and `:273-279`, `act/ScrollPaths.kt:43-52`, `act/PlatformGestureSink.kt:371-374` and `:620-622`, and `PhoneAccessibilityService.kt:403`.

**Issue:** `SCREEN_QUIET` exempts `cdpScrollAt`, `scroll`, `scrollToTop` and `scrollToBottom` from `screenEffect`, on the premise that "a scroll grants nothing". That premise is false for the gesture paths:

- `cdpScrollAt` runs `sink.scrollAt(x, y, deltaX, deltaY)`. `ScrollPaths.wheel` starts the stroke exactly at the agent's `(x, y)` and moves it by `-deltaX`/`-deltaY`. It needs only `minTravel` (twice the touch slop, roughly 45-60 px on the owner's S24 Ultra).
- On Android, a press that moves but stays inside a View's bounds (or a Compose `clickable`'s bounds) is still a click on release. A vertical scroll parent does not intercept a horizontal move, and an unscrollable `ScrollView` does not intercept at all.

Traced call chain for a `cdpScrollAt` at `{"x": <centre of "While using the app">, "deltaX": 80, "deltaY": 0}`, with `com.google.android.permissioncontroller` in front:

1. `BridgeClient.handleAction` decide #1 (`BridgeClient.kt:176`). `screenEffect` is null because the tool is in `SCREEN_QUIET`. With no ref the label is null, so the result is `Ordinary` and the call is allowed.
2. `ActionExecutor.run`. `systemScreenBehind` returns false for `cdpScrollAt` (`:274`), and the point is in front anyway. Decide #2 classifies the label at the point: "While using the app" is `Ordinary` (RESEARCH Section 5), so the call is allowed.
3. `pointRefusal`: `AppAccess.answer` of the screen is null (Auto), so nothing is refused.
4. `dragPath` checks `pointRefused(fromX, fromY)`. The window is the system screen and it is the foreground, so it is not refused (`PhoneAccessibilityService.kt:403`).
5. The 80 px horizontal stroke inside the button is a tap, and the permission is granted.

The same holds for:

- "Only this time";
- the installer's "Update" and "Update anyway";
- the uninstall confirmation's "OK", which is data loss.

Only labels that the word rules already catch ("Allow", "Install") still raise a sheet.

`scroll`, `scrollToTop` and `scrollToBottom` with no ref, or with no list that takes the scroll action, swipe through the middle of the screen or list (`PlatformGestureSink.kt:269-288`, `ScrollPaths.swipes`). These are also unheld strokes on the screen, although the agent can choose their start point only through which list it names.

Before this task, every touch here was refused as `no_go`. The plan's must-have "Every executed agent touch in a package whose name ends in .permissioncontroller or .packageinstaller raises the approval sheet" does not hold.

`SafetySupervisorTest.kt:356` (`readsScrollsAndLeavingAreNotHeldInASystemScreen`) pins `scroll` and `scrollToTop` as not held. No test covers `cdpScrollAt` in a screen that is in front.

**Fix:** Keep only tools that never inject a stroke in the quiet set. Hold `cdpScrollAt`, and either hold the swipe scrolls or forbid their swipe fallback on a system screen. CR-02's sink rule does the second.

```kotlin
// SafetySupervisor: only accessibility actions that never send a touch stay quiet on a system screen.
private val SCREEN_QUIET = setOf("capture_screenshot", "focus", "selectTextRange", "scrollToElement")

// ActionExecutor.systemScreenBehind: drop the cdpScrollAt skip, so the not-in-front case is refused before decide
private fun systemScreenBehind(tool: String, raw: String, active: String?): Boolean =
    points(tool, raw).any { (x, y) ->
        val pkg = windowPackageAt(x, y)
        pkg != null && EffectClassifier.systemScreen(pkg) != null && pkg != active
    }
```

`scroll`, `scrollToTop` and `scrollToBottom` can stay quiet only if the sink refuses their swipe on a system-screen window that was not approved (see CR-02). Their `ACTION_SCROLL_FORWARD`/`BACKWARD` path via `scrollWith` is not a touch and can stay open.

Tests:

- Add a `cdpScrollAt` case to `aTouchInEitherSystemScreenAsksTheOwner`.
- Change `readsScrollsAndLeavingAreNotHeldInASystemScreen` to match.
- Add a DEVICE-GAP check: a short horizontal `cdpScrollAt` on "While using the app" must raise the sheet.

### CR-02: The sink backstop exempts the system screen in front, so a touch decided for another app lands on it with no sheet (a regression from `e65dc51`)

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:402-404`, with `act/PlatformGestureSink.kt:96-104`, `:578-583`, `:592-593` and `:620-622`, and `act/ActionExecutor.kt:96`, `:103-119`, `:132` and `:138-141`.

**Issue:** `pointRefused` refuses a system-screen point only when `it != foregroundInfo().packageName`, the live foreground at gesture time. The reasoning is that a screen in front was already held by `decide`. But `decide` ran for a different package in two cases, and neither case is checked:

1. **A ref's fallback tap (pop-up view or freeform).** `click` on a ref is decided for `liveTree.packageOf(ref)`, the ref's own app P (`ActionExecutor.kt:96`, `PhoneAccessibilityService.kt:1216-1221`).
   - When `ACTION_CLICK` returns false, as it does for a non-clickable `TextView`, `PlatformGestureSink.click` falls back to `tap(node)` at the node's centre (`:103`, `:578-583`).
   - If a permission or installer dialog is the active window and covers that centre, the check at `:403` passes. An example is a Samsung pop-up window over a full-screen app P.
   - The tap presses the dialog's button. P is Auto and its label is ordinary, so no sheet opens.
2. **A screen that comes to the front after `decide`.** For a coordinate or fallback tap, `decide` (`:103`) and `systemScreenBehind` (`:100`) read the windows. Then two full `tree()` reads (`:132`, `:138`) and the badge wait run before the gesture.
   - A permission dialog raised by the agent's previous call can become the active window inside that gap. The agent can queue its next call immediately and aim at where "While using the app" will appear.
   - At gesture time the dialog is the foreground, so `pointRefused` lets the tap through on a decision made for the app behind.

At `e65dc51`, `pointRefused` refused every point whose window answered non-null, and both screens answered `no_go`. So the backstop caught both cases. After this task it catches neither. `SystemScreenWiringTest.kt:30-38` pins the exemption itself (`foregroundInfo().packageName`).

**Fix:** Key the backstop on the package the touch was decided for, not on the live foreground. Let a system-screen point through only when decide consumed the owner's approval for that very screen. This also closes CR-01's swipe paths without holding every list scroll.

```kotlin
// SafetySupervisor.Decision: say whether an owner approval was consumed
class Decision(val code: String, val success: Boolean, val approved: Boolean = false)
// in decide, on the gate.matches branch: return Decision("allow", true, approved = true)

// GestureSink / PlatformGestureSink: the one system screen this action may touch, or null
@Volatile var approvedScreen: String? = null

// ActionExecutor.run, after decide succeeds and before dispatch (cleared in a finally after dispatch):
sink.approvedScreen = packageName?.takeIf { decision.approved && EffectClassifier.systemScreen(it) != null }

// PhoneAccessibilityService, the backstop as a pure, testable rule in ShownWindows:
platformSink.pointRefused = { x, y ->
    ShownWindows.at(shownWindows(), x, y)?.pkg?.let {
        AppAccess.answer(it) != null ||
            (EffectClassifier.systemScreen(it) != null && it != platformSink.approvedScreen)
    } == true
}
```

Move the predicate into `ShownWindows`, for example `touchRefused(windows, x, y, answer, approvedScreen)`, and give it JVM tests. Cover these cases:

- a point on an approved screen;
- a point on an unapproved screen in front;
- a point on a screen not in front;
- a point on an Off app.

## Warnings

### WR-01: A ref in a system screen that is not in front still opens a sheet that can never run

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:173-181` (decide #1, before the executor runs), with `PhoneAccessibilityService.kt:1216-1221`, `act/ActionExecutor.kt:96-103` and `PhoneAccessibilityService.kt:470-475`.

**Issue:** The plan refuses a coordinate point on a screen that is not in front (`system_screen_not_in_front`), because "a sheet for a window that is not in front could never run". The ref path does not get the same rule.

- In split screen, a permission dialog in the inactive half is in the snapshot. A `click` on its ref gets `packageName = packageOf(ref)`, which is the permission controller.
- `BridgeClient.handleAction`'s first `decide` opens the PermissionGrant sheet, and `onConfirmation` shows it.
- The owner taps Allow. The held run then finds `foregroundInfo().packageName != pending.targetPackage` and answers `confirmation_target_changed`.
- The owner is asked for nothing, which teaches them that Allow does nothing. The agent gets a code whose words do not say why. This happens before `ActionExecutor` runs, so a fix in the executor alone does not reach it.

**Fix:** Refuse before the first `decide` when the decided package is a system screen and is not the foreground. Do the same in `ActionExecutor.run`, which covers the held run.

```kotlin
// PhoneAccessibilityService.actionContext: carry the foreground, so BridgeClient can refuse before decide
ActionContext(packageName = liveTree.packageOf(ref) ?: info.packageName, foreground = info.packageName, ...)

// BridgeClient.handleAction, first thing inside withSession, unless locked or pairing lost:
if (!context.locked && !context.pairingLost && EffectClassifier.systemScreen(context.packageName) != null &&
    context.packageName != context.foreground) return HandleResult(false, "system_screen_not_in_front")

// ActionExecutor.run, beside systemScreenBehind:
if (!env.locked && !env.pairingLost && packageName != env.packageName &&
    EffectClassifier.systemScreen(packageName) != null
) return@connected ActionResult(success = false, errorCode = "system_screen_not_in_front", tool = tool)
```

### WR-02: A trigger armed before the owner sets an app to Off or Ask keeps reading that app

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:665-680` (`observeScreen`) and `:1198`, with `trigger/LiveTriggers.kt:65-89` and `:188-195`.

**Issue:**

- `dispatchObservation` checks access only when a trigger is armed (`:1187-1191`).
- `observeScreen` calls `triggers.onContentChanged(pkg, nodes)` for the foreground package with no `AppAccess.answer` check. `readWindows()` does not filter Off or Ask apps.
- `mcp:get-trigger-status` returns `fire_count` and `last_event.timestamp` with no access check.

So the following happens:

1. The agent arms a trigger on Messages or a banking app while it is Auto, which is now the out-of-the-box state.
2. The owner sets that app to Off.
3. For up to 240 s, the agent keeps learning when the watched value changes in an app it may not read.

At `e65dc51` this applied only to plain Off apps. A sensitive app at Off answered `no_go`, and its coming to the front stopped the agent, which cleared the triggers (`onDisconnected`, `:296`). This task extends it to every app.

**Fix:** Re-check access where the trigger fires, and end the watches for that app.

```kotlin
// observeScreen, before onContentChanged:
if (AppAccess.answer(pkg) != null) {
    triggers.stopFor(pkg)          // new: marks every active watch on pkg "stopped"
    return@Runnable
}
```

Add a `LiveTriggers` test: a watch whose package now answers `app_off` stops and never fires.

## Info

### IN-01: Several new pins pass on the wrong code or assert nothing new

**File:**

- `android/app/src/test/java/com/fullselfbrowsing/phone/SystemScreenWiringTest.kt:24-38`
- `android/app/src/test/java/com/fullselfbrowsing/phone/safety/AppAccessTest.kt:77`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/AppAccessActionsTest.kt:219-237`

**Issue:**

- `theExecutorRefusesASystemScreenThatIsNotInFront` only checks that two strings occur anywhere in `ActionExecutor.kt`. It would pass if `systemScreenBehind` were never called.
- `theSinkBackstopRefusesASystemScreenThatIsNotInFront` checks for the presence of three tokens. It would pass with `==` in place of `!=`, and it pins the exemption that CR-02 identifies.
- `AppAccessTest.kt:77` (`store.answer(pkg) != AppAccess.NO_GO`) is implied by the equality on the line before it.
- `aTouchOnASystemScreenThatIsNotInFrontIsRefused` omits `cdpDoubleClickAt`, which `points()` also covers.

**Fix:**

- Replace the backstop pin with JVM tests of a pure `ShownWindows` predicate (see CR-02).
- Pin the call to `systemScreenBehind` in `run` with behaviour, which `AppAccessActionsTest` already does, and drop the string pin.
- Drop the redundant assertion.
- Add a `cdpDoubleClickAt` case.

### IN-02: Dead `no_go` handling remains in VaultController, and one redundant fallback remains in CapabilityController

**File:**

- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt:54` and `:366-374`
- `android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityController.kt:105`

**Issue:**

- `VaultController.accessCode` still maps `NO_GO` to `vault_unavailable`, and its KDoc still says "A no-go app keeps vault_unavailable". `AppAccess` no longer produces `no_go`, so that branch is unreachable.
- Line 54's `if (code == "vault_unavailable") AppAccess.NO_GO else code` is therefore also dead. If that branch were ever revived, it would write a "blocked" consent row.
- `CapabilityController.kt:105` calls `answerTarget` a second time with `?: code`, although `code` is already that answer (`CapabilityCatalog.kt:185`).

The plan leaves `VaultController.kt` to Unit B, so this is a note for whichever change lands second.

**Fix:** In VaultController:

```kotlin
fun accessCode(app: String): String? = AppAccess.answer(app)
// and noteRefusal(target.app, tool, code, effect)
```

In CapabilityController, pass `code` directly.

### IN-03: OEM screen names: the sheet covers the suffixes, but the Rules rows write only four names

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/safety/EffectClassifier.kt:52-59`, with the Rules rows in `shell/RulesCopy.kt` (slice B) and the manifest `<queries>`.

**Issue:** The sheet and the Rules rows cover different sets of names:

- **The sheet's suffix rule.** It covers any name ending in `.permissioncontroller` or `.packageinstaller`. That includes `com.samsung.android.packageinstaller`, `com.samsung.android.permissioncontroller` and `com.miui.packageinstaller`.
- **The Rules rows.** A row's Off or Ask writes only the `com.android.*` and `com.google.android.*` names. On a device that uses an OEM-named installer, setting "Package installer" to Off would not reach it, and the row would still read Auto (`modeOf` with `launchable = false`).
- **OEM permission screens without either suffix.** Examples are MIUI's `com.lbe.security.miui` and Vivo's `com.vivo.permissionmanager`. These fall back to the label rules, under which "While using the app" is Ordinary.

What is known: `261216-600-RESEARCH.md:335` cites sysapps.bayton.org for Google's names on SM-S921B and SM-S928B, and found no Samsung-named screens. So the owner's S24 Ultra is likely covered by both the sheet and the rows.

**Fix:** No code change is needed for the owner's phone. Add a DEVICE-GAP check that confirms the installed names on the S24 (`pm list packages | grep -E 'permissioncontroller|packageinstaller'`). Optionally, let a row write every installed package that matches the suffix rather than the four fixed names.

### IN-04: The screen rule is a denylist, so non-touch and unknown tools also open sheets

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt:134-137`, with `act/ActionExecutor.kt:246` and `:333-350`.

**Issue:** `screenEffect` holds any tool that is not in `READS` or `SCREEN_QUIET`. In a system screen, each of these opens a sheet that the owner must answer:

- an unknown tool name, which `dispatch` would answer with `not-ready`;
- an empty tool;
- `keyPress` with `back`, `home` or `recents`.

Separately, the four new `<queries>` entries make `installed("com.google.android.packageinstaller")` true. So `navigate` with `app://com.google.android.packageinstaller` now gets past `installed()`. The word "install" in the URL makes it Install, and an Install sheet opens. That sheet can never run, because the held run needs the installer to already be in front.

**Fix:** Make `screenEffect` an allowlist of the tools the executor dispatches as a touch, text or key on the screen:

- `click` and `doubleClick`;
- `rightClick`, `selectOption` and `toggleCheckbox`;
- `type`, `clearInput` and `cdpInsertText`;
- `pressEnter` and `keyPress` (except back, home and recents);
- `cdpClickAt`, `cdpDoubleClickAt` and `cdpClickAndHold`;
- `cdpDrag`, `cdpDragVariableSpeed`, `cdpScrollAt` and `dragdrop`.

In `launch()`, skip the effect gate when the target package is itself a system screen, because nothing launches there.

---

_Reviewed: 2026-12-17T02:22:27Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
