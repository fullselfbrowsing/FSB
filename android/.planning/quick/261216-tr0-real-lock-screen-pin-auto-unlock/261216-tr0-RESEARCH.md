# Quick Task 261216-tr0: Real lock-screen PIN auto-unlock - Research

**Researched:** 2026-12-16
**Domain:** Android AccessibilityService interaction with the SystemUI keyguard bouncer; no-auth AndroidKeyStore key; unlock verification; lockout avoidance
**Device target:** Samsung Galaxy S24 Ultra, Android 17 / One UI 9 (per MEMORY). minSdk 30, compileSdk 36.
**Confidence:** MEDIUM-HIGH. The platform mechanics (no-auth key, rate-limiting, KeyguardManager semantics, FLAG_SECURE) are HIGH. Whether One UI's bouncer exposes *clickable* keypad nodes to a non-screen-reader service is MEDIUM — the end-to-end on-device test is the real feasibility gate, exactly as the owner decided.

## Summary

A general (non-screen-reader) `AccessibilityService` with `canRetrieveWindowContent` +
`flagRetrieveInteractiveWindows` + `canPerformGestures` can read the keyguard bouncer's node
tree and, on stock AOSP, its PIN digits are plain `android.widget.Button`
(`com.android.keyguard.NumPadKey`) nodes that TalkBack users click to type a PIN. There is no
"only the default/screen-reader service" gate on `performAction(ACTION_CLICK)` or on
`dispatchGesture`. `FLAG_SECURE` on the bouncer blocks screenshots (and the accessibility
*screenshot* path) but does **not** block node-tree reads or gesture injection. So both entry
techniques the owner specified are plausible; the uncertainty is purely whether One UI's custom
bouncer marks its keypad nodes clickable and in the window list — which is why the build-it-all,
test-on-device plan is correct.

The dangerous part is not feasibility, it is **wrong attempts**. Throttling is enforced in the
TEE/Secure Element below the UI and cannot be undone. On One UI 9 the S24 locks for 1 minute at 5
wrong entries, escalating to 24 h at 12, and **permanently (factory-reset-only) at 13**. The
implementation must stage a full, correct-length PIN, confirm the numeric keypad is actually
present, and never fire into a pattern/password screen or a half-built keypad.

**Primary recommendation:** Give `KeyguardAutoUnlock` its own direct `getWindows()` path that
targets `com.android.systemui` (the agent's normal capture filters SystemUI out — see Integration
Notes), decrypt the PIN under a **new** no-auth Keystore alias, require the numeric-keypad nodes
to be present before entering, try `ACTION_CLICK` then `dispatchGesture` per digit, and verify
unlock by polling `KeyguardManager.isDeviceLocked()` → false (not `isKeyguardLocked()`).

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **PIN at rest — auto, no fingerprint:** device PIN stored in the existing phone vault as a
  reserved, agent-invisible entry, encrypted under an AndroidKeyStore key created with
  `setUserAuthenticationRequired(false)`, so the wake path decrypts it with no one present. Owner
  accepted the trade (anything driving FSB could unlock unattended). Conscious deviation from the
  CLAUDE.md "Keystore plus biometric unlock" wording, debug-only opt-in only. Record it as a
  deviation. Agent still never sees the PIN.
- **Build order:** no separate feasibility probe. `KeyguardAutoUnlock` implements BOTH techniques
  and tries them in order: (1) node `ACTION_CLICK` on the bouncer's digit nodes (TalkBack path,
  exactly as `session/AutoLogin.kt` does on FSB's own test window); (2) fallback `dispatchGesture`
  taps at the digit node bounds if the nodes are not clickable. If neither lands within the auth
  window, fall back cleanly to today's manual-unlock path (`authentication_timeout`). The
  end-to-end on-device test is the feasibility check. Emit debug-only, no-value diagnostics (node
  class / contentDescription / bounds / clickable, gesture dispatched/failed) — never the PIN.
- **PIN storage location:** reuse existing vault file (VaultStore / VaultModel). Entry never
  returned by `fillCheck`, never listed by `list_credentials`, never crosses the bridge.
  Agent-invisible by construction (reserved app id such as `device://lockscreen`, or an explicit
  flag). Add any new store to backup/transfer exclude lists if it lands outside the vault file.
- **Secrecy discipline:** PIN never in the WebSocket envelope, logcat, session recording, audit
  log, or usage meter. Follow `session/TestLockPin.kt` and `safety/TypedSecrets.kt` redaction.
- **Settings:** new debug-only switch "Let the agent unlock with the saved PIN", off by default,
  distinct from `wakeForAgent` / `testLock` / `autoLogin`, effective only when `wakeForAgent` on.
  In `shell/PhoneSettings` + `shell/SettingsTab`.
- **Session wiring:** in `ProtectedSessionController` `AWAITING_AUTHENTICATION`, when auto-unlock
  on, drive `KeyguardAutoUnlock`; on verified unlock (existing `deviceLocked()` /
  `keyguardLocked()` checks ~`ProtectedSessionController.kt:547`) go ACTIVE; on failure within the
  window fall back to `authentication_timeout`. Relock path unchanged
  (`GLOBAL_ACTION_LOCK_SCREEN`, already verified for j18).
- **Carry-over fix:** keep the screen on for the full auth wait. On the owner's S24 the bouncer
  self-dims at 10 s and cancels the pending unlock. Moot when auto-unlock fires in the first
  second, but the manual fallback needs the full 20 s window.
- **Commits:** no Co-Authored-By trailer, ever. Planning docs are committed.

### Deferred / Out of scope
- Play submission; any path where the PIN crosses the bridge or reaches the model; changing j18's
  own simulated test-lock / Auto-Login behavior.
</user_constraints>

## Findings

### 1. Keyguard accessibility: can a non-screen-reader service read + click the bouncer keypad?

**Enumerating the bouncer window — YES.** `getWindows()` with `flagRetrieveInteractiveWindows`
returns all interactive windows, including the SystemUI keyguard, and the service keeps running
across lock (TalkBack reads the lock screen). `FLAG_SECURE` on the bouncer does **not** hide the
node tree — it only blocks the screenshot paths. Node content is retrieved through a separate path
(`getWindows()` / `getRootInActiveWindow()`), and Google even grants accessibility tools a Play
exemption to read FLAG_SECURE content, confirming the framework does not strip it.
`[CITED: developer.android.com/reference/android/accessibilityservice/AccessibilityService — getWindows / window content]`
`[CITED: developer.android.com/security/fraud-prevention/activities — FLAG_SECURE accessibility-tool exemption]`
Confidence: **HIGH**.
→ Corollary: `canTakeScreenshot` **will fail on the bouncer** ("window contains secure content").
Debug diagnostics must use node dumps (class / contentDescription / bounds / clickable), not
screenshots. `[CITED: AOSP accessibility screenshot secure-window error code]` HIGH.

**Keypad node shape (stock AOSP).** PIN digits are `com.android.keyguard.NumPadKey`, which extends
`Button`; accessibility logs report them as `android.widget.Button`, and the Enter/confirm key as
`android.widget.ImageButton`. AOSP added content descriptions to these buttons and "lift-to-type"
for TalkBack; the PIN area carries a `keyguard_accessibility_pin_area` label. Digit value comes
from an `androidprv:digit` attribute; visible text / description has historically been of the form
`"3 DEF"` etc. (localised).
`[CITED: pentestpartners.com/blog/key-sniffing-with-android]`
`[CITED: AOSP SystemUI keyguard_pin_view.xml / NumPadKey commits]`
Confidence: **HIGH for stock AOSP; MEDIUM for One UI** — Samsung ships a custom bouncer; exact
resource ids / class names / content descriptions and whether nodes are marked `clickable` must be
confirmed on-device. The published demo proves **reading** the keypad from a minimal non-screen-
reader service; it does not prove clicking.

**Clicking — not gated to the screen reader.** There is no API that restricts
`AccessibilityNodeInfo.performAction(ACTION_CLICK)` or `dispatchGesture` to the active/default
accessibility service. TalkBack is just an enabled service; a blind user entering a PIN is TalkBack
performing a click on a `NumPadKey`. Any enabled service with the capability can do the same. So if
One UI marks the digit nodes `clickable`, `ACTION_CLICK` should type them; if not, the
`dispatchGesture` tap at the node's screen bounds is the fallback — exactly the two-technique order
the owner chose. Confidence: **MEDIUM-HIGH** (mechanism is sound; One UI specifics unverified).

### 2. Gesture fallback: does the platform refuse dispatchGesture over the bouncer?

No documented platform refusal of `dispatchGesture` on the keyguard. Accessibility gestures are
dispatched to the touchscreen globally and work over the lock screen (explore-by-touch works
there); `FLAG_SECURE` does not block gesture injection (it is a display/screenshot flag). The one
well-documented cancel cause is a **concurrent real finger touch** on the screen, which fires
`onCancelled`. `[CITED: developer.android.com/.../AccessibilityService.GestureResultCallback — onCancelled]`
Confidence: **MEDIUM-HIGH**. Residual risk: an OEM could special-case gesture dispatch over secure
system windows — unverified for One UI 9, hence the on-device test. The existing
`PlatformGestureSink.dispatch()` already treats an unconfirmed/cancelled gesture as "did not
happen", which is the right conservative default here.

### 3. No-auth AndroidKeyStore key (`setUserAuthenticationRequired(false)`)

Create a **new, dedicated** alias (e.g. `fsb.phone.lockpin.aes`) — do **not** reuse the vault's
biometric alias `fsb.phone.vault.aes`. Spec:

```kotlin
KeyGenParameterSpec.Builder(alias, PURPOSE_ENCRYPT or PURPOSE_DECRYPT)
    .setBlockModes(BLOCK_MODE_GCM)
    .setEncryptionPaddings(ENCRYPTION_PADDING_NONE)
    .setKeySize(256)
    .setUserAuthenticationRequired(false)      // the whole point: no prompt, no presence
    // Do NOT call setUnlockedDeviceRequired(true) — that re-locks the key while the phone is
    // locked and would defeat decrypting the PIN during the wake-while-locked path.
    .build()
```

A key with `setUserAuthenticationRequired(false)` and without `setUnlockedDeviceRequired(true)` is
usable at any time, **including before the first unlock after boot** — `UnlockedDeviceRequired` is
a separate opt-in mechanism, which is exactly why it must be left off here.
`[CITED: source.android.com/docs/security/keystore/features — unlocked-device-required is a distinct key class]`
`[CITED: OWASP MASTG-DEMO-0091 — AES/GCM key with setUserAuthenticationRequired(false), 128-bit tag]`
Confidence: **HIGH**.

Differences vs the existing `BiometricPrompt.CryptoObject` path:
- No `CryptoObject` / no `BiometricPrompt`; init the `Cipher` and use it directly (the legacy
  `PhoneVault.decryptOperation` already shows the direct `Cipher.init(...GCMParameterSpec...)`
  shape — mirror that, just against the new no-auth alias).
- `KeyPermanentlyInvalidatedException` is effectively a non-issue for a no-auth key (it is tied to
  new biometric enrollment invalidating auth-bound keys), but still catch it defensively as the
  vault code does.
- Store the ciphertext with its own IV + AAD in the same vault prefs, keyed by a reserved id, so it
  is covered by the existing backup/transfer exclusions on `fsb-phone-vault`.

**StrongBox on the S24:** Knox Vault (StrongBox-backed KeyMint) has shipped since the Galaxy S21,
so the S24 has it, and StrongBox supports AES-128/256.
`[CITED: docs.samsungknox.com — Knox Vault since Galaxy S21]`
`[CITED: developer.android.com/privacy-and-security/keystore — FEATURE_STRONGBOX_KEYSTORE, AES 128/256]`
Recommendation: StrongBox is **not required** for this task and adds reliability edge cases
(key-count limits, `StrongBoxUnavailableException`, slower ops). A TEE-backed key is sufficient. If
StrongBox is used at all, gate on `packageManager.hasSystemFeature(FEATURE_STRONGBOX_KEYSTORE)` and
fall back to a non-StrongBox key on `StrongBoxUnavailableException`. Confidence: **HIGH** (that TEE
is enough); MEDIUM on S24 StrongBox AES-GCM reliability specifics (unverified on-device).

### 4. Unlock verification semantics / timing

- `isKeyguardLocked()` == "keyguard is **showing**", not "device is secured". It stays `true` while
  the bouncer is up and can remain `true` on a trivially-dismissible (swipe) keyguard even when not
  secure. The docs themselves say it "probably should be called `isKeyguardShowing()`".
- `isDeviceLocked()` == device currently requires a credential; **flips to false the moment the
  correct PIN is accepted**. This is the authoritative "credential satisfied" signal.
- `isDeviceSecure()` == config check (a secure lock is set); does not change on unlock. Use it once
  up front to confirm the device even has a PIN before attempting anything.
`[CITED: developer.android.com/reference/android/app/KeyguardManager]` Confidence: **HIGH**.

Recommended verification for going ACTIVE: after staging digits, poll `isDeviceLocked()` → `false`
as the primary success signal, then allow a short settle and confirm `isKeyguardLocked()` → `false`
(keyguard fully dismissed) before ACTIVE. The existing `deviceLocked()` / `keyguardLocked()` checks
at `ProtectedSessionController.kt:~547` are the right hooks. Prefer the listener APIs
(`addDeviceLockedStateListener`, `addKeyguardLockedStateListener`, API 34+) over a tight poll if a
clean event is wanted; a short poll is fine given the 20 s window. Note today's `locked()` helper
uses `isKeyguardLocked` — for the *success* check, read `isDeviceLocked` instead, or the bouncer
still showing momentarily could read as "not yet unlocked".
Confidence: **HIGH** on semantics; **MEDIUM** on exact S24 settle timing (test on-device).

### 5. Pitfalls

- **Lockout is hardware-enforced and escalating — the dominant risk.** Throttling runs in the
  TEE / Secure Element (Gatekeeper/Weaver), below the UI; a wrong attempt cannot be undone and the
  count persists. AOSP 16-QPR2+ schedule: 1–4 wrong = 0 s, **5 = 1 min**, 6 = 5 min, 7 = 15 min,
  8 = 30 min, 9 = 90 min, 10 = 4 h, 11 = 12 h, 12 = 36 h … **20+ = no more guesses (permanent)**.
  `[CITED: source.android.com/docs/security/features/authentication/rate-limiting]`
  **One UI 9 (the S24's policy) is stricter still:** 5 wrong → 1 min, escalating to 24 h at 12, and
  **13th wrong = permanent lock requiring a full factory reset (all local data erased).** A quirk:
  repeating the *same* wrong entry back-to-back is not counted as a new failure (do not rely on
  this). `[CITED: samsung.com/.../one-ui-9-lockscreen-security-policy]`
  `[CITED: notebookcheck.net — One UI 9 permanent lockout after 13 attempts]` Confidence: **HIGH**.
  → Mitigation: only ever submit a **full, correct-length** PIN, exactly once per wake; never enter
  partial/guessed digits; abort (fall back to manual) rather than retry on any ambiguity.

- **Fire only when the numeric keypad is actually present.** There is no public API for the
  credential *type* (`DevicePolicyManager.getPasswordComplexity()` gives only LOW/MEDIUM/HIGH, not
  PIN vs pattern vs password). Detect by the bouncer UI: require the digit `NumPadKey` /
  numeric-keypad nodes (0–9) to be present and the PIN entry field ready. If a pattern view
  (`*LockPatternView*`) or a full-keyboard password field is showing instead, do **not** enter —
  fall back to manual. This matches the owner's "enter only when the keypad is actually present"
  decision. Confidence: **HIGH** (approach); MEDIUM on exact One UI class names (test on-device).

- **Auto-confirm vs explicit Enter.** Fixed-length PIN screens may auto-submit at the last digit
  ("confirm PIN without tapping OK"), others need an Enter/OK/Done press. Enter digits, then check
  `isDeviceLocked()`; only press the confirm node if the device is still locked *and* a confirm
  node exists and is enabled. Never blind-press Enter on an already-dismissed keyguard.
  Confidence: MEDIUM.

- **Bouncer self-dim / timeout.** Confirmed on the owner's S24: the bouncer dims at ~10 s and
  cancels the pending unlock (the carry-over fix). Keep the screen on for the full auth wait.

- **SystemUI is filtered out of the agent's normal capture** — see Integration Notes. Routing the
  PIN entry through the agent's `LiveTree`/`PlatformGestureSink` would silently no-op on the
  bouncer.

- **Concurrent touch cancels gestures.** If the owner is physically holding the phone,
  `dispatchGesture` may be cancelled (`onCancelled`). Treat cancelled/unconfirmed as "did not
  happen" and do not re-fire blindly (ties back to lockout avoidance).

## Integration Notes (this codebase)

- **`WindowFilter.keep()` drops `com.android.systemui`** (via `AppAccess.NEVER_DEFAULT =
  {"com.android.systemui","android","com.android.intentresolver"}`). `WindowMapper.capture()` and
  the agent's `LiveTree` therefore never surface the keyguard bouncer. `KeyguardAutoUnlock` needs
  its **own** path: call `service.getWindows()` directly, select the window whose root package is
  `com.android.systemui` (the bouncer), walk it with `WindowMapper.tree(...)`/raw node recursion,
  and perform actions on those live nodes directly. Do not reuse the agent fill plumbing.
- **`PlatformGestureSink` is the wrong vehicle.** Its `performOn` and every dispatch path are gated
  by `surfaceProtected() = selfDisabled || deviceUiVisible()`, and its `pointRefused` refuses taps
  on any package with an `AppAccess.answer` (SystemUI is NEVER_DEFAULT ⇒ refused). Give
  `KeyguardAutoUnlock` a dedicated, minimal `performAction(ACTION_CLICK)` + `dispatchGesture` call
  (you can still reuse the `GestureDescription`/tap-building and the completion-wait pattern from
  `PlatformGestureSink` as a template). Note `surfaceProtected()` does **not** include `locked()`,
  so being locked alone does not block a direct dispatch.
- **No-auth key = new alias.** Mirror `VaultKeyWrap`'s structure but a separate object/alias
  (`fsb.phone.lockpin.aes`) with `setUserAuthenticationRequired(false)` and no
  `setUnlockedDeviceRequired`. The legacy `PhoneVault.decryptOperation` already demonstrates the
  direct `Cipher.init(DECRYPT_MODE, key, GCMParameterSpec(128, iv))` + `updateAAD` + `doFinal`
  shape to copy (no `CryptoObject`).
- **Node walk model** exists in `session/AutoLogin.kt` (not present in this checkout — it is j18
  work) per CONTEXT: same `keys()` / `MAX_NODES` bound, node recycling, find-all-before-pressing-
  any; retarget from FSB's own package to `com.android.systemui` and read the real PIN from vault.
- **Success check:** today's `locked()` uses `isKeyguardLocked`; for the unlock-succeeded signal
  read `isDeviceLocked()` going false (see Finding 4).
- **Diagnostics:** screenshots of the bouncer fail (FLAG_SECURE); log node class /
  contentDescription / bounds / clickable and gesture dispatched/cancelled — never any digit/PIN.

## Deviation to record in the summary

The PIN-at-rest key uses `setUserAuthenticationRequired(false)` — a conscious, owner-approved
deviation from CLAUDE.md's "Keystore plus biometric unlock on the phone" wording, scoped to this
debug-only, opt-in feature. The agent still never sees the PIN; the trade (anything driving the FSB
process could unlock unattended) was explicitly accepted.

## Open Questions (resolve on-device — this is the owner's planned feasibility test)

1. Does One UI 9's bouncer mark its PIN digit nodes `clickable` and expose them via `getWindows()`?
   Capture the node dump on first run. If `ACTION_CLICK` no-ops, the `dispatchGesture` fallback at
   node bounds is the path.
2. Exact One UI class/resource names for the numeric keypad and the confirm key (for the
   keypad-present gate and the Enter decision).
3. Whether One UI 9 special-cases gesture dispatch over the secure bouncer (no evidence it does).
4. S24 settle timing between PIN accepted (`isDeviceLocked()` false) and keyguard fully dismissed.

## Sources

### Primary (HIGH)
- developer.android.com/reference/android/app/KeyguardManager — isKeyguardLocked vs isDeviceLocked
  vs isDeviceSecure; state listeners.
- source.android.com/docs/security/features/authentication/rate-limiting — TEE/Weaver-enforced
  throttle table (5 wrong = 1 min … 20+ = no more guesses).
- source.android.com/docs/security/keystore/features — unlocked-device-required as a distinct key
  class (so a no-auth key alone works pre-unlock).
- developer.android.com/privacy-and-security/keystore — FEATURE_STRONGBOX_KEYSTORE, AES 128/256.
- developer.android.com/reference/android/accessibilityservice/AccessibilityService — getWindows /
  window content retrieval; GestureResultCallback.onCancelled.
- developer.android.com/security/fraud-prevention/activities — accessibility-tool FLAG_SECURE
  exemption (confirms node reads not stripped by FLAG_SECURE).
- docs.samsungknox.com — Knox Vault / StrongBox since Galaxy S21.
- samsung.com/.../one-ui-9-lockscreen-security-policy — One UI 9 lockout schedule + permanent lock.

### Secondary (MEDIUM)
- pentestpartners.com/blog/key-sniffing-with-android — a minimal non-screen-reader accessibility
  service reads keyguard PIN keypad events; NumPadKey extends Button, digits are
  android.widget.Button, Enter is android.widget.ImageButton. Demonstrates reading, not clicking;
  older Android + vanilla keyguard (OEM may differ).
- AOSP SystemUI keyguard commits (keyguard_pin_view.xml, NumPadKey, keyguard_accessibility_pin_area,
  lift-to-type) via e/OS mirror — keypad structure and content descriptions.
- notebookcheck.net — One UI 9 permanent lockout after 13 failed attempts (corroborates Samsung).
- OWASP MASTG-DEMO-0091 — AES/GCM key built with setUserAuthenticationRequired(false).

**Valid until:** ~30 days for the platform APIs; One UI 9 policy stable. Re-verify One UI bouncer
node specifics on the actual device at build time.
