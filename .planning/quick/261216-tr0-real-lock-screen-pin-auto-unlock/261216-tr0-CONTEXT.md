# Quick Task 261216-tr0: Real lock-screen PIN auto-unlock for protected agent sessions - Context

**Gathered:** 2026-12-17
**Status:** Ready for planning

<domain>
## Task Boundary

Let a protected agent session (quick task 261216-j18) unlock the owner's own Android
phone by entering the real device PIN into the system lock-screen keypad when the
session wakes the phone, so a coding agent can work unattended. Owner's own device,
own PIN, own authorized sideloaded prototype. The agent never sees the PIN — it is
read from the on-phone vault and entered on-device.

Debug build only. Opt-in. Off by default. Separate from j18, which lands independently.

Out of scope: Play submission; any path where the PIN crosses the WebSocket bridge or
reaches the model; changing j18's own simulated test-lock / Auto-Login behavior.
</domain>

<decisions>
## Implementation Decisions (locked by owner — do not revisit)

### PIN at rest — auto, no fingerprint
The device PIN is stored in the existing phone vault as a reserved, agent-invisible
entry, encrypted under an AndroidKeyStore key created with
`setUserAuthenticationRequired(false)`, so the wake path can decrypt it with no one
present. The owner has explicitly accepted the trade: anything that can drive the FSB
process could unlock the phone unattended. This is a conscious deviation from the
CLAUDE.md "Keystore plus biometric unlock" wording, for this debug-only opt-in feature
only. Record it as a deviation in the summary. The agent still never sees the PIN.

### Build order — build it all, then test on-device
No separate on-device feasibility probe. KeyguardAutoUnlock implements BOTH entry
techniques and tries them in order:
  1. node `ACTION_CLICK` on the bouncer's digit nodes (the TalkBack path, exactly as
     `session/AutoLogin.kt` does on FSB's own test window);
  2. fallback `dispatchGesture` taps at the digit node bounds if the nodes are not
     clickable.
If neither lands within the auth window, fall back cleanly to today's manual-unlock
path (`authentication_timeout`). The end-to-end on-device test is the feasibility check.
Emit debug-only, no-value diagnostics (node class / contentDescription / bounds /
clickable, gesture dispatched/failed) so a failed test is explainable — never the PIN.

### PIN storage location
Reuse the existing vault file (VaultStore / VaultModel). The entry must never be
returned by `fillCheck` for agent fills, never listed by `list_credentials`, never
cross the bridge. Agent-invisible by construction (reserved app id such as
`device://lockscreen`, or an explicit agent-invisible flag). Backup/transfer exclusions
already cover the vault file; add any new store to the exclude lists if it lands
outside the vault file.

### Secrecy discipline
PIN must never appear in: the WebSocket bridge envelope, logcat, the session recording,
the audit log, or the usage meter. Follow the discipline of `session/TestLockPin.kt`
and `safety/TypedSecrets.kt` redaction.

### Settings
New debug-only switch "Let the agent unlock with the saved PIN", off by default,
distinct from `wakeForAgent` / `testLock` / `autoLogin`, effective only when
`wakeForAgent` is on. In `shell/PhoneSettings` + `shell/SettingsTab`.

### Session wiring
In `ProtectedSessionController` `AWAITING_AUTHENTICATION`: when auto-unlock is on, drive
KeyguardAutoUnlock; on verified unlock (existing `deviceLocked()` / `keyguardLocked()`
checks ~`ProtectedSessionController.kt:547`) go ACTIVE; on failure within the window,
fall back to the existing `authentication_timeout` path. Relock path unchanged
(`GLOBAL_ACTION_LOCK_SCREEN`, already verified on-device for j18).

### Carry-over fix
Keep the screen on for the full auth wait. On the owner's S24 the bouncer self-dims at
10s and cancels the pending unlock (found in the j18 spin). Moot when auto-unlock fires
in the first second, but the manual fallback still needs the full 20s window.

### Commits
No Co-Authored-By trailer, ever (project CLAUDE.md). Planning docs are committed.
</decisions>

<specifics>
## Specific Ideas

- Model `session/KeyguardAutoUnlock.kt` on `session/AutoLogin.kt`: the same node walk
  (`keys()` / MAX_NODES bound, node recycling, find-all-before-pressing-any), but
  targeting the `com.android.systemui` bouncer window instead of FSB's own package, and
  reading the real PIN from the vault instead of the synthetic TestLockPin.
- Reuse the existing poll loop that already retries `AutoLogin` every `FILL_RETRY_MS`.
- Approved human plan: /Users/lakshmanturlapati/.claude/plans/lexical-snacking-lerdorf.md
</specifics>

<canonical_refs>
## Canonical References

- Approved plan: `/Users/lakshmanturlapati/.claude/plans/lexical-snacking-lerdorf.md`
- j18 context/plan: `.planning/quick/261216-j18-protected-agent-sessions-wake-the-phone-/`
- Project CLAUDE.md constraints (vault, Keystore, no bridge secrets, no trailer)
</canonical_refs>

<decisions_revision date="2026-12-19">
## Revised decisions (owner, 2026-12-19) — supersede "PIN storage location" above

Context: the branch was rebased onto bilbao `2ea94e4`, which carries quick tasks 261216-pn4 and 261216-pn6.
Since pn6 the vault key `fsb.phone.vault.key` has `setUnlockedDeviceRequired(true)` and no user auth: fills
need no prompt, the fingerprint or tab PIN guards only the Vault tab, and the `.kdbx` opens only while the
phone is unlocked. `VaultActivity` is gone.

### R1 — The device PIN is a vault entry
The owner rejected the reserved prefs slot (`vault.lockpin` as the source of truth). The owner's model, in
their words: a fingerprint or lock is needed only to modify or view passwords; with an auto toggle on
(auto-login, autosave, autofill cards, auto-unlock), the agent uses the vault with no authentication.
- The lock-screen PIN is an ordinary `.kdbx` entry. The owner adds, views, edits and deletes it in the Vault
  tab, behind the tab's PIN or fingerprint, like any entry.
- The entry carries KeePassXC's `BrowserHideEntry` = `true` (`VaultModel.HIDE_ENTRY_KEY`), so
  `isAgentVisible` is false: it is never in `list_credentials`, never filled by `fill_credential`, and FSB on
  the desktop hides it from its agents too after an export.
- It is found by its own marker in the entry's customData (one FSB-namespaced key), not by its title.

### R2 — One copy that works while the phone is locked
The vault file opens only while the phone is unlocked, and auto-unlock needs the PIN while the phone is locked.
So FSB keeps one copy of the PIN under tr0's existing key `fsb.phone.lockpin.aes` (no user auth, no
unlocked-device requirement), in the `fsb-phone-vault` prefs that backup and transfer already exclude.
- The wake path reads only the copy.
- The copy is written or cleared whenever FSB opens the vault file while unlocked and reads the marked entry:
  after every vault write FSB commits (tab add, edit, delete, move, import), when the Vault tab opens the file,
  and on a fill's unprompted open. Present and valid entry: copy updated. No entry: copy cleared.
- Starting a new vault, resetting it, or losing its key clears the copy.
- Saving or editing the entry resets the circuit breaker (`vault.lockpin.tripped`, unchanged).
- This is the one owner-approved key that works while the phone is locked (memory: phone-vault-is-kdbx).

### R3 — Settings keeps the toggle only
`LockPinRow`'s PIN field moves out of Settings. The PIN is entered in the Vault tab. Settings keeps "Let the
agent unlock with the saved PIN" with a status line: saved / not saved, add it in the Vault tab / turned off
after a failed unlock, re-save it in the Vault tab. Auto-unlock's `enabled` keeps its gate
(debug && wakeForAgent && autoUnlock && a valid copy && !tripped).

### Unchanged
All lockout safety (one submission per wake, the breaker on every non-unlock exit, clear-before-press, strict
digit gating, settle before confirm), the no-auth copy key's spec, PIN secrecy (bridge, logcat, recording,
audit log, usage meter), debug-only, off by default. The deviation "reserved-prefs storage path" is withdrawn;
the deviation "no-auth key" stands, now scoped to the copy.
</decisions_revision>
