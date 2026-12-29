---
quick_id: 261214-f7j
status: complete
date: 2026-12-14
commits:
  - 852aea7
---

# Quick Task 261214-f7j: Keep the pairing and the vault on this phone

The pairing binding no longer moves to a new phone. The owner answered "whichever is easy", and removing it was chosen:

- A binding names one phone. Two phones with one device secret would take the same hub slot in turn.
- A new phone has to turn on the accessibility service and give consent again anyway.

The planning and edits were done inline, with no spawned agents.

## What changed

| Commit | Change | Files |
|--------|--------|-------|
| 852aea7 | Four excludes, in both sections of `data_extraction_rules.xml` (Android 12 and later) and in `backup_rules.xml` (Android 11). `PendingPair.FILE` is internal, and the vault's preferences file has the named constant `PhoneVault.PREFS`. `BackupRulesTest` builds every exclude from those names, and also checks the manifest attributes. The recordings check moved there from `RecordingPlayerTest`. | `res/xml/data_extraction_rules.xml`, `res/xml/backup_rules.xml`, `bridge/PendingPair.kt`, `vault/PhoneVault.kt`, `BackupRulesTest.kt`, `shell/RecordingPlayerTest.kt` |
| docs commit | `docs/android-distribution.md` gains a known-limits item: a new phone pairs again and saves its logins and cards again, and the old binding is removed with `pair --phone --forget`. Also a dated `android/DEVICE-GAP.md` entry and the `STATE.md` updates. | `docs/android-distribution.md`, `android/DEVICE-GAP.md`, `.planning/STATE.md` |

The four excludes:

- `file` `recordings`, which was already there;
- `file` `fsb-device-session`, the binding;
- `file` `fsb-pending-pair`, a one-time pairing code;
- `sharedpref` `fsb-phone-vault.xml`, the vault entries.

## Deviation from the request

The vault entries were added beside the two pairing files the request named. A phone-to-phone transfer would copy them without their Keystore key, which never leaves the phone. On a new phone, `list_credentials` would then list logins and cards that always fail with `vault_not_unlocked`. The vault already refused those fills safely; this keeps such entries off the new phone.

## Verification

- `./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintDebug`: exit 0. 202 tests, 0 failures, 1 skipped (`LanInteropTest`, which runs only from its script). `BackupRulesTest`: 3 of 3.
- Lint reports no issue in either rules file or the manifest. Its three warnings in `PhoneVault.kt` (`commit` and the KTX `edit`) predate this task.
- `node android/check-forbidden.mjs`: clean.

## Open

Whether a manufacturer's transfer tool honours the device-transfer rules was not checked, because that needs two phones. The by-hand check is in `android/DEVICE-GAP.md`.
