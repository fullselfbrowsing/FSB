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

### 2. `status` and `doctor` describe a phone as an extension

- **Where:** `vendor/fsb/mcp/src/bridge.ts` (the `topology` getter) and `vendor/fsb/mcp/src/diagnostics.ts`. Both are upstream text.
- **What is printed with only a phone attached** (scratch run: a temporary home, a hub on a system-picked port with a fake phone, and the diagnostics collected through a second bridge that joined as a relay, as the two commands do): `Mode: relay`, `Ext: yes`, `Hub: yes`, `Layer: config`, `Detected: Configuration`, `Why: extension_not_connected`, `Next action: Open the FSB extension settings, choose a provider and model, then rerun doctor.`, and the browser line `Browser android-<key>: extension version unknown, paired`. With `--browser android` the Why line is `config probe failed`.
- **Why it was left:** the fix is in upstream text, not in a line or two of this repository's own files.
- **Also, read from the code and not run:** `wait-for-extension` uses `bridge.isConnected`, which counts a phone, so with only a phone attached it would print `FSB extension connected.`

### 3. A pairing can be stored with no phone holding it

- **Where:** `vendor/fsb/mcp/src/bridge.ts` (the `device:pair` handler) and `vendor/fsb/mcp/src/lan-listener.ts`, around `consumePairingToken`.
- **What happens:** if the socket dies between the code being spent and the phone attaching, the binding is stored and `device:paired` is never sent. The machine then lists a paired phone that no phone can sign in as, until the binding runs out in 60 days.
- **What plan 10-05 changed:** nothing. `voidPairingToken` and `onPairingTokenConsumed` do not touch a binding. With `list_browsers` such a binding is now visible, in `otherDevices` with reason `not_connected`.

### 4. The top-level default names the phone when the session is on it

- **Where:** `vendor/fsb/mcp/src/tools/browsers.ts`, upstream's rule for the result's top-level `default`.
- **What is seen:** when the session is on the phone, the top-level `default` is the phone's key and the browser's entry has `default: false`, while the phone's own entry has `default: false` as D-29 requires. The entry is right. The top-level value follows upstream's rule that the session's browser is where an unnamed call goes, which is true for that session.
- **Why it was left:** changing it means editing upstream's rule in `tools/browsers.ts`, past the few lines the plan allows.

### 5. The text code in a `pair_phone` result carries terminal colour codes

- **Where:** `vendor/fsb/mcp/src/phone/pair-tool.ts`, the third content block.
- **What it is:** the half-height rendering from `renderTerminal`, as D-32 and the plan state. It sets its own colours with ANSI escape codes, so it is right on any terminal theme when it is written to a terminal as it is.
- **What is not known:** whether a given MCP client shows a tool result's text with those codes applied. A client that shows them as characters shows a code nobody can scan, and an agent cannot repeat the block in its own message. The image block and the saved file do not have this problem. This is for the device check with a real client.
