# Upstream

Pinned commit: fd37a397b57615ab6aac1486dd9a4a82f101f8b9

Version: fsb-mcp-server 1.0.0

Source:
- This pin is the head of upstream pull request 212, "fix(extension): keep agent tabs working in the background", on branch `LakshmanTurlapati/lakshmanturlapati/investigate-background-tab-issue`.
- It was taken on 2026-12-21 at the owner's request (quick task 261221-3ya). The pull request was open and not yet merged into `main`, and npm `latest` was still 0.95.0.
- It is 39 commits past the previous pin, the same pull request's head on 2026-12-15. It has `main` at 7117606a9bfd03070fc304d2585b7a3e0897c573 merged in. The version is still 1.0.0.
- When the pull request merges, vendor again from `main`.

Previous pins:
- 83b9b3bae898441ee134af7b9fc4cafd6fc0e512: fsb-mcp-server 1.0.0, pull request 212's head on 2026-12-15 (quick task 261215-udk).
- 1a9abc52db57d1365b9d6318aa908f20d24afc82: fsb-mcp-server 0.95.0, `main` on 2026-12-10.
- Before that, 39dc1941b3bfc28ce796c2fc23470765ae4c55e8: fsb-mcp-server 0.11.5.

`mcp/` (except `mcp/build/`, which is built here), `scripts/`, and `extension/ai/tool-definitions.js` are copies of the pinned commit. `mcp/src/phone/`, `mcp/src/lan-listener.ts`, and `mcp/test/` are ours. The relay that `mcp/src/relay/` held was removed on 2026-12-15, with the `remotes[]` entry it had added to `mcp/server.json`.

`mcp/src/bridge.ts` gained the phone client stamp on 2026-12-16 (quick task 261216-9nc): each agent's place against a phone keeps FSB's label for its MCP client (`AgentPlace.client`, from the clientInfo of `agent:register`), and every frame the agent sends a phone carries it as the top-level `client`. An agent that registers again without a client FSB knows keeps the label it had.

`mcp/src/bridge.ts` and `mcp/src/errors.ts` gained the protected-session interruption on 2026-12-16 (quick task 261216-j18). In `bridge.ts` (14 changed lines): the `./phone/interruption.js` import; `_handlePhoneMessage` keeps the frame's `payload` and, after the heartbeat, hands a `device:interruption` frame to `noteInterruption` when `_slotOf(ws)` is an android slot with a device id, then returns; and `_preparePhoneSend`, right after `const carried`, answers a frame with `takeInterruption(deviceId, carried, frame.type)` as a `refused` outcome when one is kept for that agent, before the unregistered check; and the frame's last step passes `carried` to `stampPhoneClient` as its new third argument, so every frame from an agent the hub found a place for names that agent at the top level, where the phone reads it first (review B-CR-01: `phoneWirePayload` narrows a phone-only tool's payload to its declared arguments and dropped the `agentId` the phone's protected session binds to), and a caller's own top-level `agentId` is removed. Three doc comments in `bridge.ts` were left as they were, to keep the diff to those lines; they are listed below. This deliberately narrows the Phase 10 rule that a phone sends only answers and its own ping: a phone may also send this one frame, and only from the socket its slot currently holds; nothing in it settles a pending call. In `errors.ts` (3 changed lines): the `protectedSessionTail` import, and two lines after `appendRawError` in `mapFSBError` that end a failure's text with the session's fixed keys (`status`, `reason`, `device_locked`, `resume_required`, and `lock_error` when the lock was not confirmed), read from the top level or from a task end's nested `protected_session`. The frame carries one key more than those, `agent`, so the alert is kept per phone and agent. `mcp/src/phone/interruption.ts` is ours.

The three `bridge.ts` doc comments the j18 lines left stale still describe the rule from before this change (review B-IN-02). Update them when this change goes upstream:

- The `_handlePhoneMessage` JSDoc lists only the heartbeat and an answer to a request, and says anything else is dropped. It should also list `device:interruption`, taken from the slot's own socket only.
- The `refused` line of the `PhoneSend` comment says the frame is of a type a phone is never sent. It is now also the outcome for a frame from an agent that has an interruption kept for it, and `refusal` is then that interruption.
- The `_preparePhoneSend` step list has no step for the kept interruption. It is answered after step 3 and before step 4, so it reaches an agent whose place went with the phone's old socket. Step 5 does not say that the frame is stamped with the agent the hub checked.

`mcp/src/browser-wake.ts` and `mcp/src/errors.ts` gained a phone's part in upstream's wait for a sleeping Safari on 2026-12-21 (quick task 261221-3ya). A phone is never chosen for a call that names no browser, so in `browser-wake.ts` (two conditions and one comment line) an attached phone neither stops such a call from waiting nor ends its wait. In `errors.ts` (4 changed lines) the failure after that wait also says how to name the phone when only phones are attached.

The `settings` tool reaches a phone since 2026-12-21 (quick task 261221-5vr). Upstream's `mcp/src/tools/settings.ts` is unchanged: only our own `mcp/src/phone/tool-surface.ts` gained `'settings'` in `PHONE_ALLOWLIST`, and the phone answers in the extension's shapes.

The server learns that a phone was unpaired or stopped since 2026-12-21 (quick task 261221-i8r). The words and the rules are in our own `mcp/src/phone/pairing-end.ts`, and the pairing's `endedBy` in our `mcp/src/phone/phone-auth.ts`. The upstream files changed are:

- `mcp/src/bridge.ts` (13 lines added, 3 removed, comments included): the import; `_deviceBindingLive` also asks that the phone did not end the binding; and `_handlePhoneMessage`, right after the interruption, hands a `device:unpaired` frame from the socket the phone's slot holds to `notePairingEnd` and closes that slot.
- `mcp/src/errors.ts` (5 added, 1 removed): the import; `extension_not_connected` names the phone before the browser's advice when a phone is paired, since with only a phone attached every tool stops there once it leaves; and `BROWSER_NOT_CONNECTED` for a phone gets the phone's own words. With no phone paired both read as upstream's.
- `mcp/src/agent-bridge.ts` (8 added, 1 removed): the import, and in `sendBrowserMessage` and `sendBridgeAttempt` a call that failed because its phone left becomes a `BROWSER_NOT_CONNECTED` result. A blocking `trigger` still gets the thrown error for a phone that only dropped, because its recovery waits for that error.
- `mcp/src/tools/browsers.ts` (9 added, 5 removed): the import, one clause of the `list_browsers` description, and the hint for a session whose phone is away.

`android/app/src/main/assets/mcp-pricing-data.json` is upstream `extension/utils/mcp-pricing-data.json` at the pinned commit (sha256 082ec7a979d838907ac217578ea766204dbfb60fe1f14c8d166485a14dafcb12, the same bytes as `mcp/data/mcp-pricing-data.json`), with one `client_default_model` key removed: the second `OpenClaw` key, whose name ends in an emoji character, because the owner's rule is no emoji. The key it duplicated, `OpenClaw`, maps to the same model and stays. Nothing else is changed. `mcp/data/mcp-pricing-data.json` itself is unchanged.

The files under `skills/fsb/` (`SKILL.md`, `USAGE.md`, `.mcp.json`, `.claude-plugin/plugin.json`, and `references/*.md`) were fetched read-only at the pinned commit. The build's last step, `scripts/stage-claude-skill.mjs`, reads them. No other path of that directory is vendored.

## The phone work's pull request upstream

On 2026-12-21 the owner asked for the phone support to go into FSB itself. It is [PR 226](https://github.com/fullselfbrowsing/FSB/pull/226), stacked on PR 212, from the branch `LakshmanTurlapati/android-phone-mcp`. That branch was made in a checkout of FSB, not from this repository, and differs from this tree in these ways:

- `package.json` has no `"private": true`, and a `test` script runs the phone suite in FSB's `npm test`.
- `install --phone` needs `--apk`, because FSB does not hold the app. Commands an agent is shown use `npx -y fsb-mcp-server@latest`.
- `pair_phone` has an entry in `tools/annotations.ts`, titled "Pair Phone", and `pair-tool.ts` reads it.
- The tests that read the app's Kotlin files read a copy of its words in `test/phone-words.ts`. Update that copy when `ResultWords.kt` or `SessionEnd.kt` changes.
- Comments name no quick task, and the three stale `bridge.ts` comments above are corrected.

PR 226 merged into [PR 212](https://github.com/fullselfbrowsing/FSB/pull/212)'s branch on 2026-12-21, at `b51e9574f`. The change this tree got after that, the `settings` tool for a phone with the refusal words of quick tasks 261221-5q5, 261221-5vr and 261221-6gm, is `9933a1707` on the same branch, pushed at the owner's request.

PR 212 merged into `main` on 2026-12-21, at `e6c2de67d`, and npm's `fsb-mcp-server` 1.0.0 is that server. Vendor again from `main`: the phone work is then upstream's own. Until that is done this tree is still what the app is built and tested against, and it lacks two server fixes that `main` has: `672dec232` and `e7c43e94c`.

A server change made here now needs a pull request of its own against `main`; ask the owner before opening one. Quick task 261221-i8r is such a change and is not upstream yet. A published server drops the phone's `device:unpaired` frame unread, so the app works with it as before.

Do not push this tree itself to fullselfbrowsing/FSB.
