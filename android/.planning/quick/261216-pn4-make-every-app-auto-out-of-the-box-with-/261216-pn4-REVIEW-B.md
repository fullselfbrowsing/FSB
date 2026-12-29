---
phase: quick-261216-pn4 (slice B: Rules tab, copy, manifest, server prompt, docs)
reviewed: 2026-12-17T02:18:52Z
depth: deep
diff_base: e65dc51
files_reviewed: 21
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/RulesCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PlaybackCopy.kt
  - android/app/src/main/AndroidManifest.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/PackageVisibilityTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RecordingPlayerTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt
  - vendor/fsb/mcp/src/phone/phone-prompts.ts
  - vendor/fsb/mcp/test/phone-surface.test.ts
  - README.md
  - docs/phone-capabilities.md
  - docs/android-distribution.md
  - android/DEVICE-GAP.md
  - .planning/REQUIREMENTS.md
  - .planning/PROJECT.md
findings:
  critical: 0
  warning: 4
  info: 8
  total: 12
status: issues_found
---

# Quick task 261216-pn4, slice B: Code Review Report

**Reviewed:** 2026-12-17T02:18:52Z
**Depth:** deep
**Files Reviewed:** 21 (plus the call chains they reach: `AppAccess.kt`, `SafetySupervisor.kt`, `EffectClassifier.kt`, `ShownWindows.kt`, `PhoneAccessibilityService.kt`, `ResultWords.kt`, `VaultController.kt`, `BridgeClient.kt`)
**Status:** issues_found

## Summary

Slice B covers the Rules tab's switchable system rows, the owner-facing and agent-facing copy, the four `<package>` queries, the phone prompt and the dated doc notes. I ran no build or test, because the worktree is read-only. Every claim below comes from reading the code at HEAD (`854b8a0`).

What holds:
- The manifest adds exactly the four explicit `<package>` entries inside `<queries>`. There is no `QUERY_ALL_PACKAGES` in code.
- No emoji was added.
- The forbidden foreground-service substring appears nowhere in the diff.
- `git log e65dc51..HEAD` has no trailers.
- A system row's choice really writes both package names through `AppAccessStore.setMode`. Setting Off or Auto clears that name's pending request and notification. Setting Ask keeps them.
- `labels` is merged with the system rows on the right of `+`, so a system name always shows its row label.
- The Sensitive badge is now hint-only and never appears on a system row.
- Both permission-ask flags still feed `deviceUiVisible()`. That keeps `BridgeClient` refusing every agent request (`confirmation_pending`, `BridgeClient.kt:142-144`) while FSB's own notification or camera ask is open. Removing the window-state exemption removed nothing that anything else still needs.
- The phone prompt, the pairing facts and the Stopped page are now true. The server has no other copy of the old prompt sentence.

What does not hold:
- A system row can show a mode that the phone does not apply.
- The playback slate now blames "an app you set to Off or Ask" for screens the owner never set. With every app Auto, that is now the most common case.
- The Apps panel says every app follows the default, but the two system rows placed right under that sentence never do.
- Two older DEVICE-GAP checks still expect the removed behaviour and are not marked superseded.

## Warnings

### WR-01: A system row can show a mode the phone does not apply, and a test pins one such case

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RulesCopy.kt:105-109`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:389-401, 432-438`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt:130-132`

**Issue:** `systemMode` chooses which name's mode to show in this order:
1. A name that is both installed and stored.
2. Otherwise, the first stored name, whether or not it is installed.
3. Otherwise, the row's first name.

Access, on the other hand, is answered per exact package name by `AppAccessStore.answer(pkg) = refusal(pkg, policy, covered(pkg))`. Two reachable cases disagree:

1. **Neither of the row's two names is on the phone.**
   - Example: an OEM installer such as Xiaomi's `com.miui.packageinstaller`. `EffectClassifier.systemScreen` treats it as the installer, because it ends in `.packageinstaller`. But the row writes only `com.google.android.packageinstaller` and `com.android.packageinstaller`.
   - The owner taps Off on "Package installer". `installedSystem` is `{}`, so `systemMode` falls to "first stored" and the row reads **Off**.
   - `AppAccess.answer("com.miui.packageinstaller")` is still `null` (Auto), because there is no stored mode and the package is not a launcher app.
   - So the agent can still snapshot and screenshot the installer. Its taps raise the sheet instead of being refused.
   - The row gives no sign of this. The comment at `ControlPanel.kt:397` ("never a package name") is also untrue for such a name: `AuditCard` falls back to the raw package at `ControlPanel.kt:593`.
   - DEVICE-GAP check 2 asks to "Note which package names the S24 Ultra has", but says nothing about what to do when neither name is present.
2. **The installed name is not stored, but the other name is.**
   - Rule 2 prefers the stored-but-absent name over the installed one.
   - `RulesCopyTest.kt:130-132` asserts this as intended: with `{com.android.packageinstaller: Ask}` stored and `com.google.android.packageinstaller` installed, the row reads Ask.
   - On that phone the installer actually answers Auto, so the test locks in a row that disagrees with access.
   - The only current path to this state is a phone with both names, or a name change across an update. Still, the rule and its test are wrong in principle.

**Fix:** Show the installed name's effective mode whenever one is installed. Show "not on this phone" when, after loading, none is. Correct the test to match.

```kotlin
/** Null until the installed names are read; empty when this phone has neither name. */
fun systemMode(row: SystemRow, policy: AppAccess.Policy, installed: Set<String>?): AppAccess.Mode? {
    if (installed == null) return null
    val present = row.packages.firstOrNull { it in installed } ?: return null
    return AppAccess.modeOf(present, policy, launchable = false)
}
```

```kotlin
// ControlPanel.kt
val installedSystem by produceState<Set<String>?>(null) { value = withContext(Dispatchers.IO) { /* same read */ } }
...
val shownMode = RulesCopy.systemMode(row, policy, installedSystem)
AccessRow(null, row.label, null, warning,
    if (installedSystem != null && shownMode == null) RulesCopy.SYSTEM_ABSENT_HINT else RulesCopy.SYSTEM_HINT,
    (shownMode ?: AppAccess.Mode.Auto).name) { ... }
```

```kotlin
// RulesCopyTest.kt:130-132: the installed name's mode wins
assertEquals(AppAccess.Mode.Auto, RulesCopy.systemMode(installer, one, setOf("com.google.android.packageinstaller")))
```

Alternatively, key the store by suffix, so the rows and `EffectClassifier.systemScreen` agree on which packages are "the installer". That change lives in `AppAccess`, so coordinate it with slice A.

### WR-02: The playback slate blames "an app you set to Off or Ask" for Recents and unreadable windows, which is now its most common cause

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PlaybackCopy.kt:27`, `docs/phone-capabilities.md:28` (producer: `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:909`, `android/app/src/main/java/com/fullselfbrowsing/phone/project/ShownWindows.kt:47-60`)

**Issue:** `stillRefusal()` returns `RecordingTimeline.BLOCKED_APP` whenever `AppAccess.answer(pkg) != null || captureMask() is CaptureMask.Refuse`.

`ShownWindows.mask` returns `Refuse(UNREADABLE)` in two cases, neither of which involves an owner's mode:
- the home app shows Recents (`overview_panel` visible);
- an application window's tree cannot be read.

After this change no app is Off or Ask out of the box. So for an owner who has set nothing, that branch is now the only way to get this slate. Here is the scenario:
1. The agent calls `press_key` with `recents`.
2. The still for that step reads "Nothing was recorded here: an app you set to Off or Ask was in front".
3. The owner set nothing.

`docs/phone-capabilities.md:28` repeats the claim. Recordings made before this update, for example Gmail at its old default Off, also replay with "an app you set to", although the owner did not set it.

**Fix:** Keep `blocked_app` for access codes only, and route an unreadable or Recents mask to the existing "could not be captured" slate. The still is still refused:

```kotlin
private fun stillRefusal(): String? {
    if (locked()) return RecordingTimeline.LOCKED
    if (pauseLatch.paused) return RecordingTimeline.PAUSED
    val pkg = foregroundInfo().packageName
    val mask = captureMask()
    return when {
        AppAccess.answer(pkg) != null ||
            (mask as? CaptureMask.Refuse)?.code in AppAccess.ACCESS_CODES -> RecordingTimeline.BLOCKED_APP
        pkg == packageName || gateVisible || deviceUiVisible() || capabilities.busy || approvedAction != null ||
            ConfirmationActivity.isShowing() -> RecordingTimeline.FSB
        vault.containsFilledSecrets || liveTree.hasSecret() -> RecordingTimeline.SECRET
        mask is CaptureMask.Refuse -> RecordingTimeline.UNAVAILABLE
        else -> null
    }
}
```

If the producer must stay as it is, make the words cover both causes instead. For example: `"an app set to Off or Ask, or a screen the phone could not read such as recent apps, was in front"`. Update `docs/phone-capabilities.md:28` and `RecordingPlayerTest` to match.

### WR-03: The Apps panel says every app follows the default, but the two system rows under that sentence never do

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RulesCopy.kt:31-33`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:428-438`, `README.md:304`

**Issue:** `APPS_BODY` says "Every app follows the default above unless you set it here." The system rows are drawn directly below it (`ControlPanel.kt:432`). But `systemMode` uses `launchable = false`, and `AppAccessStore.covered()` returns false for both screens once the launcher set is loaded, so neither screen ever follows the default.

Scenario:
1. An owner who wants to allow-list sets the default to Off.
2. They read "Every app follows the default above".
3. The permission controller and the package installer stay Auto. The agent can still read and screenshot both screens; its taps raise the sheet rather than being refused.

The rows do display "Auto", but the copy two lines above contradicts them. The README says the two screens are "rows under Rules like any other, Auto out of the box", which reads as "they follow the default like any other". `SYSTEM_HINT` does not say it either.

**Fix:** State the exception where the owner reads it.

```kotlin
const val APPS_BODY = "Every app follows the default above unless you set it here. The permission controller " +
    "and the package installer are Auto until you set them."
const val SYSTEM_HINT = "Android's own screen. It does not follow the default above. While it is Auto, every tap " +
    "the agent makes here waits for your approval on the phone."
```

In `README.md:304`, replace "rows under Rules like any other, Auto out of the box" with "rows under Rules that stay Auto, whatever the default, until you set them". The other way to resolve it is to make both rows follow the default, both in `systemMode` and in the store. That is an owner decision under A-02.

### WR-04: Two DEVICE-GAP checks still expect the removed behaviour and are not marked superseded

**File:** `android/DEVICE-GAP.md:254`, `android/DEVICE-GAP.md:192`

**Issue:** The task marked 261216-600's checks 10 and 11, and 261216-cvu's check 14, but missed two others:
- **Line 254**, 261216-9nc review check 11, ends with "Answer it, and a permission screen brought to the front afterwards stops the agent as before." Since this task, nothing stops the agent when the permission controller comes to the front: the window-state stop is gone, and `AppAccessStopsTest` pins that. A tester who runs the 9nc list on this build will record a regression that is in fact the intended behaviour.
- **Line 192**, in 261216-600's "Not checked" list, still asks to check "the Blocked and Sensitive badges in light and dark". The Blocked badge no longer exists.

The IN-64 item at lines 92-98 is older and also stale. It tells the tester to "open an app the control panel lists under 'Show blocked packages'", a list that no longer exists. This predates this task, but item 5 of the brief asks for exactly this sweep.

**Fix:** Append a dated note to each, in the same style as checks 10 and 11:

```markdown
11. ... Answer it, and a permission screen brought to the front afterwards stops the agent as before. Superseded on 2026-12-16 by quick task 261216-pn4: a permission screen in front no longer stops the agent; the rest of this check stands.
```

```markdown
- The Rules tab's look on a phone: ... the Blocked and Sensitive badges in light and dark. Changed on 2026-12-16 by quick task 261216-pn4: there is no Blocked badge; check the Sensitive badge and the two system rows.
```

## Info

### IN-01: "Kept from the agent" and "Allowed packages" are fixed text that ignores the owner's default

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:58`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt:31-33`

**Issue:**
- `blockedSummary` reads "Nothing, out of the box. Only the apps you set to Off or Ask under Rules."
- `allowedPackages` reads "Nothing is kept from the agent until you set an app to Off or Ask."

Both are constants. If the owner sets the default to Off, every launcher app they have not set is kept from the agent, but the Overview still says "Only the apps you set to Off or Ask". That understates what is kept.

**Fix:** Either mention the default ("...the apps you set to Off or Ask, and every app you have not set while the default is Off or Ask"), or derive the line from `access.policy.default` on the Overview.

### IN-02: `SYSTEM_HINT` is true only while the row is Auto

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RulesCopy.kt:32-33`

**Issue:** The hint says "Every tap the agent makes here waits for your approval on the phone." It is shown under the row whatever its mode. When the row is Off, the tap is refused as `app_off` and no sheet opens (DEVICE-GAP check 7). When it is Ask, the tap is refused as `app_ask` and queued. "With no app icon" is also contradicted by the Pending card, which loads and shows the screen's real icon (`ControlPanel.kt` `loadIcons(context, pending.map { it.pkg }, icons)`).

**Fix:** Qualify the sentence: "While it is Auto, every tap the agent makes here waits for your approval." Drop "with no app icon" (see the WR-03 wording).

### IN-03: The first frame of the Rules tab can show a system row's wrong mode

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt:390-396`

**Issue:** `installedSystem` starts as `emptySet()`, so until the IO read finishes, `systemMode` uses the first stored name.

Example, on a phone that has only `com.android.permissioncontroller`:
1. The owner set the row to Ask, so both names are Ask.
2. The owner later granted the request from `com.android.permissioncontroller`, which wrote Auto for that name only.
3. On opening the tab, the row reads Ask (from `com.google.android.permissioncontroller`) and then flips to Auto.

**Fix:** Use a nullable state, `produceState<Set<String>?>(null)`, and treat null as loading, as in the WR-01 fix.

### IN-04: Doc notes overclaim "every touch" and contain two ambiguous sentences

**File:** `.planning/PROJECT.md:64`, `.planning/REQUIREMENTS.md:47`, `.planning/REQUIREMENTS.md:56`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt:10-12`

**Issue:**
- **"Every touch" is too broad.** These places say every agent touch in the two screens raises or waits for the sheet:
  - PROJECT.md: "every touch there is an on-phone approval";
  - TS-NOGO's note: "Every agent touch in them raises the on-phone approval sheet";
  - `NotificationAsk` KDoc: "every agent touch there waits".

  But `SafetySupervisor.SCREEN_QUIET` (`SafetySupervisor.kt:146-155`) leaves `scroll`, `scrollToElement`, `cdpScrollAt` (a swipe at coordinates), `focus` and `selectTextRange` ungated. The README's "every tap" is accurate; the others are not.
- **PROJECT.md:64** says "there are no no-go packages by default", which implies some exist otherwise.
- **REQUIREMENTS.md:47** ends with "Out of the box no app is.", which reads as "no app is screenshotted".

**Fix:**
- Use "every tap", or "every action except reads, scrolls, focus and leaving".
- Change PROJECT.md to "there are no no-go packages".
- End REQUIREMENTS.md:47 with "Out of the box no app is set to Off or Ask."

### IN-05: The new DEVICE-GAP checks are not all precise or complete

**File:** `android/DEVICE-GAP.md:425-427`

**Issue:**
- **Check 1** names "Messages". On the owner's Galaxy, Samsung Messages (`com.samsung.android.messaging`) matches no Sensitive fragment or exact name, so it shows no badge. Only Google Messages (`com.google.android.apps.messaging`) does.
- **Check 2** has no pass condition: "Switching one to Off and back works". Its "Note which package names the S24 Ultra has" gives no command and no consequence (see WR-01).
- **No check covers the Ask path for a system row:** a Pending row labelled "Permission controller", then Grant, then the row reading Auto.

**Fix:**
- In check 1, name the package `com.google.android.apps.messaging`.
- In check 2, say: "Set Package installer to Off, then have the agent read the installer: refused `app_off`. Run `adb shell pm list packages | grep -E 'permissioncontroller|packageinstaller'` and record the names; if neither of the row's two names is listed, the row has no effect (WR-01)."
- Add an Ask/Grant check for a system row.

### IN-06: The README states the Sensitive badge by category, but the list holds ten names and three fragments

**File:** `README.md:304`, `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RulesCopy.kt:22-23`, `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SensitiveApps.kt:8-20`

**Issue:** The README says "Banking, payments, authenticators, SMS, email, password managers, health and children's apps carry a Sensitive badge". `SensitiveApps.matches` covers only the fragments bank, wallet and payment, plus ten exact Google, PayPal, 1Password and LastPass names. Samsung Messages, Outlook, Bitwarden, Microsoft Authenticator and Samsung Health get no badge. The list itself is inherited, but this sentence was rewritten in this change. The badge is now the only hint left, so the categorical claim matters more.

**Fix:** Write "some banking, payment, ... apps, such as Gmail, Google Messages and 1Password, carry a Sensitive badge". Or widen `SensitiveApps.exact` (it is a hint only, so widening is cheap).

### IN-07: Result words edited in place still leave out codes' real producers

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt:83-85, 134-141, 258-260`

**Issue:**
- `vault_unavailable` now reads "the phone is locked, or the agent is off or disconnected". It is also produced when FSB's own app is in front (`VaultController.kt:291`) and when the agent is paused (`VaultController.kt:288`, via `live()`). In both cases the agent is told to have the phone unlocked.
- `observation_unavailable` and `recording_unavailable` are also produced while FSB's own consent, pairing or vault screens, or its permission asks, are open (`deviceUiVisible()` in `recordingBlocked`). The words do not say so.
- `capture_refused` names "an app set to Off or Ask". For an Off or Ask window the code that actually reaches the agent is `app_off` or `app_ask`, through `supervisor.decide` or `windowsRefusal`. Recents, a real producer through `ShownWindows.UNREADABLE`, is not named.

These omissions predate this change, but each sentence was rewritten here.

**Fix:** Add the missing causes. For example, for `vault_unavailable`: "the phone is locked, the agent is paused, off or disconnected, or the FSB app is in front". Add "or the recent apps screen" to `capture_refused`.

### IN-08: Some new and kept test pins prove less than they claim

**File:** `android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt:146-147, 168-176`, `android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt:154`

**Issue:**
- `theRulesTabNamesNoBlockedApp` checks only that the text `row.packages.forEach` and `RulesCopy.systemRows` appear in `ControlPanel.kt`. These regressions would pass it:
  - `systemMode(row, policy, emptySet())` instead of `installedSystem`;
  - a select that calls something other than `access.setMode`.
- The sentence-case comment ("only the first letter of the first word is a capital") is checked only as `text.first().isUpperCase()`.
- `NotificationAskTest.kt:154` asserts that one spelling, `pkg.endsWith(".permissioncontroller")`, is absent. The exemption could come back as `EffectClassifier.systemScreen(pkg)` and this test would still pass. `AppAccessStopsTest` is the real guard here.

**Fix:**
- Pin the call itself, for example `panel.contains("RulesCopy.systemMode(row, policy, installedSystem)")` and `panel.contains("row.packages.forEach { access.setMode(it, ")`. Better still, move the row's select into a pure helper and test it against an `AppAccessStore`.
- Make the sentence-case comment match what the test checks.

---

_Reviewed: 2026-12-17T02:18:52Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
