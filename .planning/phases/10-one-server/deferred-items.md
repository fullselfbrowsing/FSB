# Phase 10: deferred items

Things found while executing a plan that are outside that plan's scope. Nothing here was changed. Each item says where it was found, what was seen, and how it was checked.

## From plan 10-05

### 1. A running server keeps the first bridge session it reads, and writes it back

- **Where:** `vendor/fsb/mcp/src/bridge-auth.ts` (`pinSession`, `withLocalRecords`, `readBridgeAuthState`) and `vendor/fsb/mcp/src/phone/pair-qr.ts` (`persist`). This is this repository's code from Phase 2, not upstream's.
- **What happens:** `readBridgeAuthState()` keeps the first session a process reads for the life of that process. A running server therefore does not see `fsb-mcp-server pair --reset`, or a session another process stored later, until it restarts.
- **What makes it worse:** every write through `persist` writes the kept session back to `~/.fsb/bridge-auth.json`. So after `pair --reset` in a terminal, a running server that pairs a phone, issues a code, or cancels one puts the old session secret and the old extension binding back into the file. The reset is undone without a word, and it stays undone after a restart.
- **How it was checked:** a scratch run in a temporary home. One process made a session, the file was then rewritten with another session as `pair --reset` would, and the process called `issuePairingToken`. The file held the first session again afterwards.
- **What plan 10-05 did about it:** `list_browsers` and the listener start read the pairing file through `readPhonePairings()`, which keeps nothing and returns no credential (commit `c6b58c2`), so those two stock paths do not adopt a session. The write-back was left alone.
- **Why it matters more now:** before plan 10-05 only a phone finishing a pairing through a running server reached `persist` there. `pair_phone` now issues and cancels codes inside the running server, so an agent's tool call is one more way to reach it.
- **Suggested direction, for the code review to decide:** make `persist` change the two lists only and leave the session fields of the file as they are on disk. That changes what a hub does after another process replaces the session, which is an auth decision and was not made here.
- **Resolved in plan 10-07:** commit `e0682da`. `bridge-auth.ts` is upstream's text again, so a read returns what the file holds and no session is kept, and every phone write goes to `~/.fsb/phone-auth.json` through `phone/phone-auth.ts`, so none of them writes a session. The test is `shared-file.test.ts`, "a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file".

### 2. `status` and `doctor` describe a phone as an extension

- **Where:** `vendor/fsb/mcp/src/bridge.ts` (the `topology` getter) and `vendor/fsb/mcp/src/diagnostics.ts`. Both are upstream text.
- **What is printed with only a phone attached** (scratch run: a temporary home, a hub on a system-picked port with a fake phone, and the diagnostics collected through a second bridge that joined as a relay, as the two commands do): `Mode: relay`, `Ext: yes`, `Hub: yes`, `Layer: config`, `Detected: Configuration`, `Why: extension_not_connected`, `Next action: Open the FSB extension settings, choose a provider and model, then rerun doctor.`, and the browser line `Browser android-<key>: extension version unknown, paired`. With `--browser android` the Why line is `config probe failed`.
- **Why it was left:** the fix is in upstream text, not in a line or two of this repository's own files.
- **Also, read from the code and not run:** `wait-for-extension` uses `bridge.isConnected`, which counts a phone, so with only a phone attached it would print `FSB extension connected.`

- **Resolved in the code review:** WR-05, commit `84c3b0a`: `topology.extensionConnected` no longer counts a phone, so `status` and `doctor` agree with what the hub tells its relays.

### 3. A pairing can be stored with no phone holding it

- **Where:** `vendor/fsb/mcp/src/bridge.ts` (the `device:pair` handler) and `vendor/fsb/mcp/src/lan-listener.ts`, around `consumePairingToken`.
- **What happens:** if the socket dies between the code being spent and the phone attaching, the binding is stored and `device:paired` is never sent. The machine then lists a paired phone that no phone can sign in as, until the binding runs out in 60 days.
- **What plan 10-05 changed:** nothing. `voidPairingToken` and `onPairingTokenConsumed` do not touch a binding. With `list_browsers` such a binding is now visible, in `otherDevices` with reason `not_connected`.

- **Resolved in the code review:** WR-03, commit `398c6b1`: capacity is asked before a code is spent on every way in, and a binding whose phone did not attach is removed. Bindings that expire are dropped a day later at every write, and `pair --phone --forget <name>` removes one by hand (WR-58, `1bf7271`).

### 4. The top-level default names the phone when the session is on it

- **Where:** `vendor/fsb/mcp/src/tools/browsers.ts`, upstream's rule for the result's top-level `default`.
- **What is seen:** when the session is on the phone, the top-level `default` is the phone's key and the browser's entry has `default: false`, while the phone's own entry has `default: false` as D-29 requires. The entry is right. The top-level value follows upstream's rule that the session's browser is where an unnamed call goes, which is true for that session.
- **Why it was left:** changing it means editing upstream's rule in `tools/browsers.ts`, past the few lines the plan allows.

- **Resolved in the code review:** WR-59, commit `954d2a6`: the top-level `default` names the browser the routing rule picks and never a phone, and the phone's entry shows `current: true` when the session is on it.

### 5. The text code in a `pair_phone` result carries terminal colour codes

- **Where:** `vendor/fsb/mcp/src/phone/pair-tool.ts`, the third content block.
- **What it is:** the half-height rendering from `renderTerminal`, as D-32 and the plan state. It sets its own colours with ANSI escape codes, so it is right on any terminal theme when it is written to a terminal as it is.
- **What is not known:** whether a given MCP client shows a tool result's text with those codes applied. A client that shows them as characters shows a code nobody can scan, and an agent cannot repeat the block in its own message. The image block and the saved file do not have this problem. This is for the device check with a real client.

- **Resolved in the code review:** WR-60, commit `f8f6aa1`: the text code is drawn with Unicode block characters and carries no escape codes.

## From plan 10-06

### 6. A stock FSB server rejects the shared state file once it holds a phone's keys

- **Where:** the upstream snapshot, read and not run: `.context/one-server/upstream-fsb-1a9abc52/mcp/src/bridge-auth.ts` lines 56 to 72 (`isBridgeAuthState`), `bridge.ts` lines 2116 to 2123 (`_isCurrentExtAuthority`), and `index.ts` line 501 (`prepareBridgeAuth` for `serve`). This build's own check is `vendor/fsb/mcp/src/bridge-auth.ts` lines 36 and 108 to 110.
- **What was read:** upstream accepts `~/.fsb/bridge-auth.json` only when it holds exactly five keys. This build writes up to three more: `devices`, `pairingTokens`, and `fsbAgentCap`. Upstream's `readBridgeAuthState` then returns null for the whole file. `_isCurrentExtAuthority` is false on a null read, and `serve` rotates the session on a null read, which writes a five-key file with no extension binding and no phone binding.
- **What it means:** a stock FSB server and this build under one home directory disturb each other's pairing as soon as a phone is paired or a code is issued. This has been in `docs/android-distribution.md` since the Wi-Fi work, with a separate home directory as the way round it. Phase 10 does not change it, and it is the reason OS-RELAY's second sentence is left open.
- **What survives in this build:** a phone paired by the running process stays known to that process when the file loses its list (`rememberLocalDevice` in `pair-qr.ts`). A binding from an earlier run is only in the file, so it is lost.
- **Not run:** no stock server was started. The separate home directory arrangement, with a browser extension paired to this build under it, has not been run either.
- **Suggested direction:** keep the phone's state in a file of its own, so the shared file stays in upstream's shape. That is a change to where pairing state lives, which is a decision for the owner or the code review.
- **Resolved in plan 10-07:** commit `e0682da`. Phone bindings, pairing codes, and the agent cap are in `~/.fsb/phone-auth.json`, this build leaves `~/.fsb/bridge-auth.json` with upstream's five keys, and a file that still holds phone keys from an earlier build is moved once at the start of a command. No stock server was started for this either. The step to run by hand is in `android/DEVICE-GAP.md`.

### 7. The stack research file still has the old pins

- **Where:** `.planning/research/STACK.md`, twelve lines that name 0.11.5, 1.29.0, or 8.19.0.
- **What it means:** the stack block in `CLAUDE.md` is marked as generated from that file. Plan 10-06 corrected the block in `CLAUDE.md`, as D-40 asks, and left the research file as the record of what was researched on 2026-12-02. If the block is generated again from that file, the old rows come back.

### 8. The roadmap has one emoji that the workflow tooling reads

- **Where:** `.planning/ROADMAP.md` line 11, the in-progress marker on the milestone line. It was there before Phase 10.
- **Why it was left:** `get-shit-done/bin/lib/core.cjs` (lines 1020 to 1021 and 1699) finds the milestone in progress by that character. Removing it could change what the tooling reports. No line plan 10-06 added to any document has an emoji.

### 9. The design-token rows in `CLAUDE.md` still call PR #173 open

- **Where:** `CLAUDE.md`, the design-token source table and the row "The PR's designs are final even though the PR is open".
- **What is known:** the PR merged on 2026-12-07 (`.context/one-server/one-server-CONTEXT.md`). The rows were true when they were researched. D-40 names the server rows of the stack table only, so these were not edited.
