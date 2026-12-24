---
phase: 03-nearby-phone
reviewed: 2026-12-02T05:28:13Z
depth: deep
files_reviewed: 42
files_reviewed_list:
  - android/app/src/main/AndroidManifest.xml
  - android/app/src/main/res/xml/accessibility_service_config.xml
  - android/app/src/main/res/xml/network_security_config.xml
  - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/AppCatalog.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/GestureSink.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/Perception.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/PlatformGestureSink.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotGrab.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/ScreenshotPolicy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/SettledWait.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/act/StuckWatch.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/Envelope.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingPayload.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PendingPair.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/bridge/TokenStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/indicator/KillSwitch.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/DomProjector.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/Projector.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/RefTable.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowFilter.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/project/WindowMapper.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/EffectClassifier.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/InjectionHook.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/NoGoList.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/PasswordMask.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/PauseLatch.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConfirmationActivity.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt
  - vendor/fsb/mcp/src/phone/back-tool.ts
  - vendor/fsb/mcp/src/phone/phone-prompts.ts
  - vendor/fsb/mcp/src/phone/tool-surface.ts
  - vendor/fsb/mcp/src/runtime.ts
  - vendor/fsb/mcp/src/tools/manual.ts
  - vendor/fsb/mcp/src/tools/read-only.ts
  - vendor/fsb/mcp/src/tools/screenshots.ts
  - vendor/fsb/mcp/src/bridge.ts
findings:
  critical: 5
  warning: 7
  info: 0
  total: 12
status: issues_found
resolution: addressed in the follow-up fix commit
---

# Phase 03: Code Review Report

**Reviewed:** 2026-12-02T05:28:13Z
**Depth:** deep
**Files Reviewed:** 42
**Status:** issues_found

## Summary

Re-reviewed the nearby-phone wiring after `b6d209d`. Four of the named checks hold. `isAccessibilityTool` is absent from the manifest and service XML. A model `confirmed` field is ignored and cannot approve a gate. The service installs `PlatformGestureSink`, not a spy. `capture_screenshot` is mutating, so `SafetySupervisor` refuses it while `gate.isPending`, and that is the only `takeScreenshot` call. Phone mode registers `phone-prompts.ts` instead of the browser prompts, and `run_task` stays out of `tools/list`.

Those checks do not make the approval path safe. The sheet's Allow button can run a later model frame, including a different click, because a retry overwrites the stored action and the approval skips the rails. Unlabeled OTP digits still leave the phone on the snapshot, read, and screenshot paths.

## Critical Issues

### CR-01: Allow can run a different frame than the one the human was shown

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt:113-119`
**Issue:** A gated `mcp:execute-action` returns `confirmation_pending` immediately. The hub settles that id and drops the later `sendResult` (`vendor/fsb/mcp/src/bridge.ts:1364-1370`), so the model is told the action failed and retries. Every `confirmation_pending` result, including the "gate already open" refusal, calls `onConfirmation`. That callback overwrites `pendingRaw` (`PhoneAccessibilityService.kt:68-70`) while `showGate` keeps the original sheet up (`PhoneAccessibilityService.kt:285-286`). Allow then runs whatever frame was stored last (`PhoneAccessibilityService.kt:133-142`). A retry whose tool name matches the approval skips the effect classifier, lock, pairing-loss, no-go, and OTP checks (`SafetySupervisor.kt:18-20`). A retry whose tool does not match still runs if that tool classifies as ordinary. The model `confirmed` field is not the approval; the overwritten raw is.
**Fix:** Keep one pending frame. Do not replace it, and do not send `mcp:result` for that id until the human resolves it. On Allow, re-check lock, pairing, no-go, and OTP, then execute that same frame only if the tool, package, and ref still match. On Dismiss or timeout, send one refusal and clear the approval.

```kotlin
if (decision.code == "confirmation_pending" && !supervisor.gate.isPending) {
    onConfirmation?.invoke(raw)
}
if (!decision.success) {
    return HandleResult(success = false, errorCode = decision.code)
}
```

```kotlin
if (gate.consumeApproval(action.tool, action.packageName)) {
    if (action.params["locked"] == true) return Decision.refuse("locked")
    if (action.params["pairingLost"] == true) return Decision.refuse("pairing_lost")
    if (action.packageName != null && NoGoList.refuses(action.packageName)) {
        return Decision.refuse("no_go")
    }
    val node = action.node
    if (node != null && isFill(action.tool) && PasswordMask.matchesOtp(node)) {
        return Decision.refuse("otp_refused")
    }
    return Decision.allow()
}
```

### CR-02: press_enter and click_at skip the effect gate

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt:105-108`
**Issue:** `press_enter` is not ref-keyed, so `nodeLookup` is null and `EffectClassifier` sees no label. `editorAction` then calls `performOn(null)`, and `LiveTree.perform` uses `firstActionable` (`LiveTree.kt:17`, `LiveTree.kt:110-111`). That can be a Send or Pay control. `click_at` is the same hole with coordinates: `cdpClickAt` strokes `x,y` after a decide that had no node (`ActionExecutor.kt:131-133`). Neither path opens the confirmation gate.
**Fix:** Resolve the node under the focused field or the coordinate before `decide`. If that label is not ordinary, open the gate and do not gesture. Do not fall back to the first clickable node in the first window.

```kotlin
"pressEnter" -> {
    val label = looked?.text?.ifBlank { looked.contentDescription }
    if (EffectClassifier.classify(label, tool) != Effect.Ordinary) {
        return ActionResult(success = false, errorCode = "confirmation_pending", tool = tool)
    }
    sink.editorAction()
    ok(tool)
}
```

### CR-03: Unlabeled OTP digits and no-go content still reach the model

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/safety/PasswordMask.kt:14-18`
**Issue:** The mask matches only `otp`, `one-time`, `verification code`, and `pin` on that same node. A node whose text is `482913`, a hint of `code` or `SMS code`, or a notification body of `482913` is copied into the snapshot (`Projector.kt:43-50`). `mcp:read-page`, `mcp:get-dom`, and `mcp:capture-screenshot` skip the lock and no-go decide that `mcp:get-page-snapshot` performs (`BridgeClient.kt:121-123`, `Perception.kt:45-55`). `hasSecret` uses the same narrow regex and does not consult typed secrets (`LiveTree.kt:94-97`), so a screenshot of those digits is allowed. `get-dom` also skips `WindowFilter`, so a no-go window root is not dropped.
**Fix:** Treat a 4-8 digit node as OTP when any node in the same window matches code, passcode, SMS, 2FA, or authenticator, and when the text equals a value typed this session. Run the same decide used for `get_page_snapshot` before read, DOM, and capture. Refuse the capture when that decide is not allow.

```kotlin
private val otp = Regex(
    "otp|one-time|one time|verification code|\\bpin\\b|\\bcode\\b|passcode|authenticator|\\bsms\\b|2fa",
    RegexOption.IGNORE_CASE,
)
```

### CR-04: navigate does not classify the target and reports success when nothing launches

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt:221-228`
**Issue:** `launch` checks `NoGoList` and then calls `sink.launch`. It never calls `EffectClassifier`, so an unsure package or payment deep link does not open the gate. The URL is treated as a package name: `https://pay.example/checkout` becomes `https:`, `getLaunchIntentForPackage` returns null, and the executor still returns success. `PlatformGestureSink.launch` sets `didPerform = false` in that case (`PlatformGestureSink.kt:180-183`) and the caller ignores it.
**Fix:** Resolve the target package, run `NoGoList` and `EffectClassifier`, and open the gate on a non-ordinary result before `startActivity`. Return `not-ready` unless `performed()` is true. Use `ACTION_VIEW` for an http(s) URL instead of treating the URL as a package name.

```kotlin
sink.launch(packageName)
if (!sink.performed()) {
    return ActionResult(success = false, errorCode = "not-ready", tool = tool)
}
return ok(tool)
```

### CR-05: A successful screenshot is reported as a capture failure

**File:** `vendor/fsb/mcp/src/tools/screenshots.ts:80-89`
**Issue:** The phone puts the JPEG on `image` and `mimeType` (`PhoneAccessibilityService.kt:362-366`). The hub reads `image_data` and `mime_type`. `sendAndWait` returns the payload unchanged, so every phone capture becomes `SCREENSHOT_CAPTURE_FAILED` after the pixels have already left the device. The model retries the capture.
**Fix:** Accept the phone fields, and do not require the extension's names.

```typescript
const imageData = typeof result.image_data === 'string' && result.image_data
  ? result.image_data
  : (typeof result.image === 'string' ? result.image : '');
const mimeType = result.mime_type === 'image/jpeg' || result.mimeType === 'image/jpeg'
  ? 'image/jpeg'
  : null;
```

## Warnings

### WR-01: back and click report success when the sink did nothing

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt:123-126`
**Issue:** `globalBack` and `click` ignore `performed()`. `back-tool.ts:40-44` turns any `success: true` into `status: sent`. A failed back still looks done, so the model does not retry or stop.
**Fix:** Return `success: false` and `not-ready` when `sink.performed()` is false. Have `back` return that phone status instead of inventing `sent`.

### WR-02: The secure-window check never reads FLAG_SECURE

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt:160-171`
**Issue:** `secureWindow` returns true only when an application window has a null root. A FLAG_SECURE window that still exposes a root is treated as not secure, so the pre-check does not refuse before `takeScreenshot`.
**Fix:** Refuse capture when `takeScreenshot` fails with the secure-window error, and treat a window the platform will not expose as secure. Do not equate "has a root" with "not secure".

### WR-03: Gate timeout dismisses the logical gate and leaves the sheet up

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/safety/ConfirmationGate.kt:15-22`
**Issue:** `isPending` clears the pending tool after 60 seconds and returns false. `ConfirmationActivity` is not finished. The next `capture_screenshot` passes the gate check and can capture the still-visible confirmation sheet and the app behind it.
**Fix:** On timeout, call `onResolved(false)`, finish the activity, and refuse capture until that activity is gone. Do not mutate the gate from a getter.

### WR-04: get_dom_snapshot drops child nodes and session secrets

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/project/DomProjector.kt:9-18`
**Issue:** `project` serializes only the window roots and defaults to a new empty `TypedSecrets`. `Perception.handle` does not pass the service secrets or run `WindowFilter` (`Perception.kt:46-49`). Nested OTP text is omitted rather than masked, and a no-go root is not removed.
**Fix:** Walk the filtered tree, pass the service `TypedSecrets`, and reuse `PasswordMask.maskNode` before writing each node.

### WR-05: Submit, Continue, and Order do not open the gate

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/safety/EffectClassifier.kt:15-27`
**Issue:** The phrase list now includes confirm, allow, transfer, checkout, and place order. `Submit`, `Continue`, `Order`, and `Withdraw` still classify as `Ordinary`, so those buttons are clicked with no sheet.
**Fix:** Add those verbs to the non-ordinary list. `Unsure` must open the gate.

### WR-06: Typed text is written to the MCP server log

**File:** `vendor/fsb/mcp/src/tools/manual.ts:189`
**Issue:** Phone `type_text` uses `execAction`, which logs the first 150 characters of params. That includes a password or OTP the model is sending to the phone.
**Fix:** Log the tool name only. Do not interpolate `params`.

### WR-07: The action diff is computed and then dropped

**File:** `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt:349-354`
**Issue:** `ActionExecutor` builds `changeReport`, and `toHandle` omits it. The model never receives the diff the executor already calculated.
**Fix:** Put `changeReport` on the result payload under `change_report`.

## Resolution

The follow-up fix keeps one pending frame and holds its result until the human resolves it. Allow re-checks lock, pairing, no-go, and OTP before the gesture. `pressEnter` and coordinate frames resolve the focused or hit node before the gate. OTP masking covers code, SMS, 2FA, and digit nodes beside those labels. `navigate` classifies the target and does not report success when nothing launches. The hub accepts phone JPEG fields `image` and `mimeType`. Click and back require `performed()`. A timed-out gate finishes the sheet. DOM projection walks the filtered tree. Typed params are not written to the server log. The action diff is returned as `change_report`.

---

_Reviewed: 2026-12-02T05:28:13Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: deep_
