---
quick_id: 261215-v1r
status: complete
date: 2026-12-15
commits:
  - 16472c5
  - 1ab9add
---

# Quick Task 261215-v1r: Drop the remote phone and the phone task runner, and remove their code

A phone now pairs over the USB cable or the same Wi-Fi only, and nothing on the phone runs tasks.

On 2026-12-15 the owner made two calls:
- "Did I not make a decision that we are not doing relay server at all?"
- "run_task and stop_task are also irrelavant cuz there will be no autopilot on the App."

Asked what should happen to the code Phase 4 built for the remote phone, the owner chose to remove it. The planning and edits were done inline, with no spawned agents, in a scratch worktree (`/private/tmp/fsb-261215-v1r`) that reached this branch as a fast-forward.

## What changed

| Commit | Change | Files |
|--------|--------|-------|
| 16472c5 | The app: pairing, the saved binding, the task tools, the consent copy. | 14 under `android/` |
| 1ab9add | The relay removed from the vendored server and the repo. | 32 files, 4,723 lines deleted |
| docs commit | The planning records and CLAUDE.md. | `.planning/`, `CLAUDE.md` |

### The app (16472c5)

- **Pairing codes.** `PairingPayload.dialAllowed` accepts two shapes only:
  - the cable: `fsb-device-pair` dialling `ws://127.0.0.1:7225` or `ws://localhost:7225`;
  - Wi-Fi: `fsb-device-lan` dialling `wss://` at a private IPv4 address.

  The relay purpose `fsb-device-relay` is gone, with the Fly and site addresses and the code's `name` field. A relay code no longer parses.
- **A saved binding is checked before anything dials it.**
  - `TokenStore.forgetDisallowed()` deletes a binding whose purpose and address `dialAllowed` refuses.
  - It runs when the accessibility service starts, before a pending code is taken. It also runs at the head of `BridgeClient.openAuth`, so a reconnect never dials such a binding.
  - A binding an earlier build saved without a purpose still reads as the cable.
- **A pending code from an earlier build.**
  - It loads only for the cable or Wi-Fi, because `PendingPair` applies the same `dialAllowed` check when it loads. A pending relay code is refused.
  - Unknown keys such as `displayName` are ignored, so older files still load.
- **The task tools.**
  - The relay branch in `BridgeClient` is removed. It answered `mcp:start-task` and kept placeholder task handles.
  - On every pairing, `run_task`, `stop_task` and `get_task_status` now reach `SafetySupervisor.ABSENT_TOOLS` and are answered `TOOL_ABSENT`.
  - `Perception` no longer names `get_task_status` outside that set.
- **The consent screen.** `ConsentCopy.labelFor` is removed, with the sentence "A remote coding agent over the relay.". Every pairing shows `agentLabel` and the nearby-terminal wording. Wi-Fi keeps its own sentence.
- **FCM.** `indicator/WakePolicy.kt` and its test are deleted. FCM was never wired.
- **The guard.** `android/check-forbidden.mjs` gains two needles, the Fly host and the site's `/device` path, so a relay address cannot come back unnoticed.

### The server and the repo (1ab9add)

- **`vendor/fsb/mcp/src/relay/` is deleted:** device-hub, dispatch, idempotency and long-action.
  - Its only users were `deploy/fsb-server` and the last block of `test/protocol-error.test.ts`, "on the relay that faces the internet".
  - That block is deleted with its imports.
- **Also deleted:** `deploy/fsb-server/` (20 tracked files) and `docs/hardening/dumb-pipe.md`, whose only test was in `deploy/`.
- **`src/phone/tool-surface.ts`:**
  - `remoteLong` and `isRemoteAdvertised` had no caller (10-REVIEW), and are deleted.
  - `LATER_PHONE_TOOLS` is renamed `UNOFFERED_PHONE_TOOLS`, since the task tools are never coming. It still holds `run_task`, `stop_task`, `get_task_status` and `get_site_guides`.
  - `test/phone-surface.test.ts` and `test/phone-adapt.test.ts` follow the rename.
- **`server.json`** loses the `remotes[]` entry Phase 4 added (6145816). It now differs from upstream 0.95.0's text only in its two version lines.
- **`vendor/fsb/UPSTREAM.md`** no longer lists `mcp/src/relay/` as ours, and records its removal.
- **`docs/android-distribution.md`** says the three task tools are refused on every phone, and that a phone pairs over the cable or Wi-Fi only.

### The records

- **REQUIREMENTS.md:**
  - RD-REMOTE, RD-LONGACTION and TOOL-A16 to TOOL-A18 are rewritten as what is now true, and stay checked.
  - Eight rows leave v1 for Out of Scope: RD-OAUTH, RD-WIRES, RD-DISCONNECT, RD-IDEMPOTENT, RD-FCM, RD-DASHBOARD, RD-DIRECTORY and RD-DUMBPIPE-DOC. The traceability table marks each one "Dropped 2026-12-15".
  - 137 of the 145 written requirements are in scope. RD-PLAYBACK-FPS is the only one open.
- **ROADMAP.md:** Phase 4 is marked dropped. Its plans and summaries stay as history.
- **Also updated:** PROJECT.md, STATE.md, v1.0-MILESTONE-AUDIT.md and CLAUDE.md.

### What stays

- **The Fly app `fsb-server`.** Nothing was ever deployed to it.
- **Upstream's browser autopilot** in `vendor/fsb/mcp/src/tools/autopilot.ts`.
- **Phase 10's local hub relay** (`test/phone-relay.test.ts`), where a second local server reaches the phone through the hub.
- **The `connectedDevice` foreground service** (RD-FGS). Cable and Wi-Fi pairings also start it.

## Deviations from the plan

1. **CLAUDE.md was edited by hand, and `research/STACK.md` was left as it is.**
   - The plan said to edit STACK.md and regenerate CLAUDE.md, and to hand-edit CLAUDE.md if the generated diff went beyond the relay.
   - It went beyond the relay. `gsd-sdk query generate-claude-md`, run to a temporary file, would have rolled the pins back to 0.11.5 and SDK 1.29.0. Since Phase 10, CLAUDE.md's stack section has been kept ahead of STACK.md by hand.
   - STACK.md stays the research snapshot it was.
2. **No new server test.** The plan asked for one only if nothing already covered a phone's task-tool refusal. Two tests already do:
   - `phone-browser.test.ts` refuses `run_task`, `stop_task` and `get_task_status` on a phone through the registered tools. It checks that neither the phone nor the extension was sent anything.
   - `phone-relay.test.ts` refuses `run_task` through the hub relay.
3. **The first Android commit picked up the staged deletions.** `git commit` takes the whole index. The commit was redone on the scratch branch before anything was merged: 16472c5 holds only the 14 Android files, and 1ab9add holds the deletions.

## Checks

- **Android** (`./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintDebug`): BUILD SUCCESSFUL.
  - 203 tests, 0 failures, 0 errors, and 1 skipped by design (`LanInteropTest`).
  - That is the earlier 202, less 5 removed and plus 6 new:
    - removed: the 3 WakePolicy tests, `aPendingRelayPairKeepsTheDial` and `relayConsentNamesTheClientAndNearbyStaysNearby`;
    - new: `thereIsNoRemotePhone`, `aPendingPairFromAnEarlierBuildLoadsOnlyForTheCableOrWifi`, `aSavedRelayBindingIsDeletedAndNeverDialled`, `aFailedWifiPairDoesNotResumeASavedRelayBinding`, `onlyABindingThisBuildWouldNotDialIsForgotten` and `everyPairingIsWithANearbyTerminal`.
  - `theCableAndTheRelayAreNeverPinned` is now `theCableIsNeverPinned`.
  - The rewritten tests:
    - every QR-shape relay case now expects a refusal;
    - the task-tool test expects `TOOL_ABSENT` for all three tools on the cable, Wi-Fi and relay purposes;
    - `aFailedWifiPairResumesTheOlderBindingWithItsOwnPurpose` now resumes a cable binding.
  - Lint: 20 warnings, the same 20 as before.
- **Forbidden scan** (`node android/check-forbidden.mjs`): clean, with 12 needles.
- **Server build** (`npm run build --prefix vendor/fsb/mcp`): exit 0.
- **Vendored suite** (`node --import tsx --test vendor/fsb/mcp/test/*.test.ts`): 437 of 437 pass. None failed, was cancelled or was skipped.
  - The count at 581f809 was 438. The one removed test is the relay block in `protocol-error.test.ts`.
  - The relay suite's 34 tests went with `deploy/fsb-server`.
- **Repo boundary** (`node scripts/check-repo-boundary.mjs`): exit 0.
- **The plan's grep for relay names** (`fsb-device-relay`, the Fly host, `src/relay/`, `deploy/fsb-server`, `isRemoteAdvertised`, `WakePolicy`, `needs_provider`) finds only two kinds of hit:
  - the refusal tests, which keep relay addresses on purpose;
  - the removal note in `vendor/fsb/UPSTREAM.md`.
- **`server.json`** (`git diff b2bde96 -- vendor/fsb/mcp/server.json`): only the two version lines.
- **Review:** the whole code diff was read before committing, because the pairing path is security-relevant.

## Not run, and what follows

- **No phone was needed.** Cable and Wi-Fi pairing are unchanged, apart from refusing relay codes and relay bindings, and the JVM tests cover that. One pairing on the owner's Samsung, after the app is rebuilt and installed, would be a useful smoke check.
- **The owner's global server install was not refreshed.** It is `/opt/homebrew/lib/node_modules/fsb-mcp-server`, packed from 581f809. Its behaviour does not change:
  - the removed relay modules had no caller in the server;
  - the task tools were already refused on a phone;
  - `remotes[]` is registry metadata.
- **The signed release candidate** in `.context/release/` predates this task, and still accepts a relay code. It needs a rebuild; see STATE.md.
- **PR #1** still mentions remote task stops in its title and description. Changing them is public, so new text is offered to the owner instead.
