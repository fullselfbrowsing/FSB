# FSB for Android

## What This Is

FSB for Android is the phone twin of Full Self Browsing. A coding agent already speaking FSB's MCP contract drives a nearby Android phone, over the USB cable or the same Wi-Fi, the way it drives a browser tab: text-first snapshots, `eN` refs, structural verification, and the same tool names. The phone replaces only the last hop, "extension to page." It is an AccessibilityService app plus a device backend on the existing `fsb-mcp-server`, not a Chrome-extension port and not a separate product.

The audience is the one FSB already has: a person with a terminal open and an agent in it. Distribution is a signed APK and `install --phone` over ADB. Google Play will not carry the autonomous agent.

## Core Value

A coding agent completes a real cross-app task on the user's own Android phone over the existing FSB MCP contract, with the phone's accessibility tree as the snapshot and the agent's round trip as the slow part.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Nearby phone (topology C): `install --phone`, `pair --phone`, or the `pair_phone` tool pair a sideloaded AccessibilityService app to the local hub over `adb reverse`, and a coding agent drives it over stdio. Since Phase 10 the server takes no phone flag: one `fsb-mcp-server` serves browsers and phones, and a paired phone is a browser of kind `android` in `list_browsers`
- [ ] The phone projects `getWindows()` into FSB's markdown snapshot grammar and executes the phone-meaningful tools back through the existing `{id, type, payload}` envelope
- [ ] Safety rails ship with the first release: no-go packages, self-disable, pause on user touch, on-phone confirmation gates, human-entered OTPs, visible indicator, kill switch, untrusted tree text (since 2026-12-16, quick task 261216-pn4: the owner's Off and Ask per app replace the no-go packages. Nothing is refused out of the box, and no app in front stops the agent.)
- [ ] Parity layer: Keystore vault, live-observe triggers, package-keyed memory, intent/deep-link capabilities, replay, injection classifier
- [ ] Distribution: signed GitHub Release APK plus the ADB installer as the documented default
- [ ] Mirror-page spike produces the measurement table (tokens, fidelity, latency, ref stability) and is not the product
- [ ] Visual design follows the final designs in FSB PR #173, "While We Were Here", and since Phase 11 the phone app's screens follow the owner's own design of 2026-12-21 (`design/fsb/phone/`), and since Phase 12 the onboarding follows the owner's design of 2026-12-22 (`design/fsb/onboarding/`)

### Out of Scope

- iOS, in any form — no public API lets one app read or drive another; a tethered lab phone is not this release. Superseded on 2026-12-28: an on-phone XCUITest runner is planned in `ios/` (`ios/.planning/sources/architecture.md`).
- Google Play listing for the autonomous agent — Play policy prohibits an app that autonomously plans and executes via Accessibility
- Declaring `isAccessibilityTool` — a named enforcement trigger, and this app is not an accessibility tool
- A new Fly app — there is no relay at all (see the remote phone below)
- A fork of `fullselfbrowsing/FSB` as the product, and any pull request from this run onto that repo — the owner migrates and opens that PR after testing
- The dumb-pipe end-to-end-encrypted relay — there is no relay to harden
- AppFunctions / `EXECUTE_APP_FUNCTIONS` — internal permission; keep the catalog shaped so it can swap later
- The Play-compliant scripted SKU — a decision point once the autonomous product has users, not a build
- The ten tools with no phone meaning, implemented or faked — hide them from the phone surface
- The remote phone (topology B) — dropped by the owner on 2026-12-15: there is no relay server. The relay on `fsb-server`, its OAuth, both MCP wire shapes, the `/phone` page, the `remotes[]` entry, and FCM wake were removed in quick task 261215-v1r. A phone pairs over the USB cable or the same Wi-Fi only
- A task runner on the phone — dropped by the owner on 2026-12-15: there is no autopilot on the app. `run_task`, `stop_task`, and `get_task_status` are refused on every phone. On 2026-12-24 the owner brought an autopilot back by voice only (Phase 14): the person holding the phone starts it from the notification. The three stay refused, and there is no text input for a task on the phone
- WebRTC as the control channel
- Agents working in the background on a hidden screen — only system apps can run another app there. Left out by the owner on 2026-12-21, though the design draws it

## Context

The source architecture is `.planning/sources/architecture.md` (copied from the owner's feasibility document). It is the spec. Research may fill gaps. It may not reopen a locked decision below.

FSB today is a Chrome MV3 extension plus `fsb-mcp-server` plus an optional Fly relay. A tool call travels stdio or Streamable HTTP into Node, across a loopback WebSocket on `ws://127.0.0.1:7225`, into the extension, and back as `mcp:result`. The wire format is `{id, type, payload}`. The hub refuses a non-loopback bind. Perception is a markdown snapshot with inline refs like `` `e5: button "Submit" [disabled]` ``, region buckets, a 12,000-character default budget, and refs regenerated per snapshot. Actions return `hadEffect` and a `change_report`. `capture_screenshot` is the only pixel tool.

Of 72 MCP tools, 34 keep their contract, 28 are adapted, and 10 have no phone meaning (`hover`, `drop_file`, `upload_file`, `execute_js`, `set_attribute`, `fill_sheet`, `read_sheet`, `search`, `go_forward`, `refresh`). `run_task`, `stop_task`, and `get_task_status` are refused on every phone: no terminal can start a task runner on the phone (dropped 2026-12-15; the voice autopilot of Phase 14 starts on the phone only). Capabilities on the phone are intents, deep links, app shortcuts, and notification `RemoteInput`, not page-world `fetch`.

The accessibility tree is the DOM of the phone, with three blind spots that are designed around, not denied: framework-dependent fidelity (Views and WebView project well; Compose needs `testTagsAsResourceId`; Flutter, Unity, canvas, and maps may expose nothing), no platform-stable node id (refs are a per-session locator hash; stability is measured, not assumed), and login/payment fields hidden from non-tool services. Screenshot fallback is required. It fires mechanically: zero interactive nodes, target text visible but absent from the tree, unchanged tree after an action that should have changed the screen, or an explicit model request. Expect roughly a third of real-app steps to need it.

The mirror page (accessibility nodes rendered as ARIA DOM so unmodified FSB drives the phone) is a Phase 0 spike and a live-view harness. It is not the product. Exit criterion: a measured table of tokens, fidelity, and latency per framework, plus whether hashed refs survive a scroll-and-return on a RecyclerView.

**Repo boundary.** Everything this run builds stays in this repository (`fullselfbrowsing/FSB-for-Android`, local folder "Full Self Browsing"). Clone the MCP server into this repo and change it here. Do not modify `fullselfbrowsing/FSB`. Do not open a pull request to it. Do not push to it. When the build is done, the owner tests, then migrates or raises the MCP-server PR onto the main branch themselves.

**Design reference.** Visual language is a requirement, not a polish pass. The final designs live in the open work-in-progress PR [fullselfbrowsing/FSB#173](https://github.com/fullselfbrowsing/FSB/pull/173), branch `while-we-were-here`, title "v0.9.99 — While We Were Here." The PR is unfinished. The designs in it are final. Do not invent a generic Material skin. Do not treat the shipped extension's older UI as the reference when it conflicts with that PR.

**Relay.** Dropped on 2026-12-15. There is no remote phone and no relay on `fsb-server`; the code Phase 4 built for it was removed in quick task 261215-v1r. The phone holds its one outbound WebSocket inside the accessibility-service process, to the loopback hub over `adb reverse` or to the Wi-Fi listener. Foreground service type is `connectedDevice` or `specialUse`, not `dataSync`.

**Pairing.** A first pairing shows a QR code on any surface that already exists: `install --phone` and `pair --phone` print it in the terminal, and since Phase 10 the `pair_phone` tool shows it in the agent's chat. The server itself takes no phone flag; a client entry that still passes `--phone` is accepted and the flag is ignored. The phone app scans the code. The QR expires in about 60 seconds. The binding it creates is one-time and lasts 60 days, or until the owner revokes it, the pairing secret is wiped, or the local credential cache is cleared, whichever comes first.

**Safety, not optional, ships with the nearby-phone release.** No-go packages by default: banking, payments, authenticators, SMS, email, password managers, health, and children's apps. Self-disable on the phone when Advanced Protection is on, the device is locked, a no-go package is in the foreground, pairing is lost, or an injection classifier flags the screen. Pause on user touch. Confirmation gates for sends, purchases, deletions, account and security changes, installs, and permission grants are on-phone prompts a hijacked model cannot approve. The human enters OTPs. Persistent foreground notification, an overlay pill and glow while the agent works that behave as the extension's, distinct "agent acting" state, kill switch without the screen. Message bodies from messaging apps are not retained. Tree text is returned as datamarked untrusted content. Password nodes are masked from the first snapshot. Minimum SDK 30. Never `isAccessibilityTool`. Apps enumerated with `queryIntentActivities(MAIN/LAUNCHER)` and `<queries>`, not `QUERY_ALL_PACKAGES`. Screenshots are JPEG, about 720 px wide, on demand, stored with the existing 0600 / 7-day desktop policy. (Since 2026-12-16, quick task 261216-pn4: there are no no-go packages, and an app in the foreground no longer self-disables the phone. The permission controller and the package installer are open to the agent, and every tap there is an on-phone approval.)

**Operating mode for this run.** YOLO. One milestone covers the whole architecture, parity, and distribution. The remote phone was part of it until the owner dropped it on 2026-12-15. Standard phase size. Sequential execution. Agents inherit this session's model. After the owner said begin, do not stop for grey areas, plan approval, or checks only the owner can perform. Take the recommended decision. A check that needs the owner, a physical device, or an account this run cannot create is executed if an emulator or local SDK can do it; otherwise it is logged and the milestone continues. Stop only if the build cannot proceed at all.

## Constraints

- **Repo**: All code lands in this repository. The MCP server's phone support is going into FSB as [PR 226](https://github.com/fullselfbrowsing/FSB/pull/226), stacked on PR 212, at the owner's request (2026-12-21)
- **Reuse**: Speak the existing envelope, tool names, queue, ownership, recorder, memory, vault boundary, catalog format, and trigger engine — do not invent a second agent protocol
- **Hub**: The loopback hub stays loopback-only — reach it via `adb reverse`, or a separate authenticated LAN listener that injects device sockets
- **Policy**: Sideload and ADB only — no Play submission, no `isAccessibilityTool`
- **SDK**: Minimum 30, so `takeScreenshot` exists everywhere the app runs
- **Secrets**: Raw secrets never traverse the WebSocket bridge. The vault key is wrapped by a Keystore key usable only while the phone is unlocked, and the PIN or fingerprint guards the Vault tab. The model sees ids and masked metadata only.
- **Design**: PR #173 is the visual source of truth for tokens and the overlay. The phone app's screens follow the owner's design of 2026-12-21 in `design/fsb/phone/`
- **Tests**: Written beside the code — Nyquist and the verifier, no TDD gate
- **Review**: Deep code review after each phase, with fixes applied
- **Device checks**: Log and continue when a Pixel, a Samsung, or a logged-in third-party app is required and not available
- **Commits**: Planning docs are committed. No Co-Authored-By trailer, ever

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| One milestone contains the whole architecture | Owner: the milestone includes everything. Phases 0–4 of the architecture are this release, not a later version | — Pending |
| All build stays in this repo; clone `fsb-mcp-server` here | Owner will test, then migrate or PR the server onto the main FSB branch. This run does not touch `fullselfbrowsing/FSB` | — Pending |
| Phone replaces only the last hop | The MCP path, queue, ownership, recorder, memory, vault boundary, catalog format, and trigger engine are already contracts over "a device that can snapshot and act" | — Pending |
| Markdown snapshot grammar kept exactly | Reuse of the TypeScript side, prompts, and skill. Not because a different syntax would score better | — Pending |
| Hash-stable `eN` refs, measured not assumed | Android hides the platform node id. First-seen numbers persist within a session. `refStale:true` on a miss | — Pending |
| Screenshot fallback is mandatory and mechanical | About a third of real-app steps lack a usable tree. Text remains the primary perception | — Pending |
| Ten tools hidden, not faked | No phone meaning. Mobile action vocabularies converge on tap, long press, swipe, type, key, open app, wait, status | — Pending |
| Mirror page is a spike, not the product | Answers measurement questions, then the Kotlin projector emits the grammar directly | — Pending |
| Nearby phone is the first shippable slice; remote phone is still this milestone | ADB-installed local topology serves the existing audience. The relay is required by the architecture and is in scope | Superseded 2026-12-15: the owner dropped the remote phone |
| Terminated relay on existing `fsb-server` | Simplest reuse. Operator sees plaintext; mitigate with no persistence and short retention. No new Fly app | Superseded 2026-12-15: the relay was dropped and its code removed |
| QR pair from the terminal | Owner: show a QR wherever a surface exists; the app scans. QR ~60 seconds. Binding 60 days or until revoke, wipe, or cache clear | — Pending |
| Design language from PR #173 | Owner: aesthetics are a requirement. That PR's designs are final even though the PR is in progress | — Pending |
| Safety rails in the nearby-phone release | A phone collapses the separations a browser agent relies on. Rails are on-device, not prompt text | — Pending |
| Sequential execution, inherit model, deep review, tests beside code | Owner locked these before begin | — Pending |
| YOLO, no stop for owner-only checks | Owner said begin. Log what cannot be run here and continue | — Pending |
| Phase 10: the vendored server moves to upstream 0.95.0 at `1a9abc52` | PR #173 merged on 2026-12-07 and 0.95.0 became npm `latest`. It already has `list_browsers`, a `browser` argument, and a per-session browser router, so the phone fits into it as a browser. Pins follow upstream: SDK 1.32.2, `ws` 8.23.0, zod 3.25.76. This supersedes the 1.29.0 pin | Done in Phase 10. Not run on a phone. The stock-behaviour requirement (OS-BASE) was left open by plan 10-06 and ticked by plan 10-07 on the evidence named in REQUIREMENTS.md |
| Quick task 261215-udk: the vendored server follows upstream PR 212's head, 1.0.0 at `83b9b3ba` | The owner asked for the latest server from PR 212. That is the open upstream pull request the 1.0.0 installed on this Mac is built from. Its base is the 0.95.0 pin, so the change is the pull request's alone: three one-line conflicts with the phone edits, and no pin moved. A pull request head is not `main`, which this repository otherwise vendors from | Done 2026-12-15. Vendor again from `main` once PR 212 merges |
| Quick task 261221-3ya: the vendored server moves to PR 212's newer head, still 1.0.0, at `fd37a397` | The owner asked for the server to be up to date with PR 212, which had gained 39 commits. An attached phone does not count as a browser in upstream's new wait for a sleeping Safari, because a phone is never the default | Done 2026-12-21. Vendor again from `main` once PR 212 merges |
| The server's phone support goes into FSB as [PR 226](https://github.com/fullselfbrowsing/FSB/pull/226), stacked on PR 212 | The owner asked for it. One server for browsers and phones ends the hand merge each time FSB changes, and the published `npx fsb-mcp-server` can then drive a phone | Open 2026-12-21. Once it merges, vendor again from `main` |
| Phase 10: the phone is a browser slot of kind `android`, never the default | One server and one tool list instead of a second server started with `--phone`. A session names the phone once and stays there. The ten browser-only tools are refused with `TOOL_NOT_ON_PHONE` on the one server, where an earlier build left them out of a phone-only list. The remote relay, which kept its own list, was removed on 2026-12-15. The owner has not confirmed "never the default"; the alternative, the phone as the target when it is the only one attached, is a one-line change in `pickDefaultBrowser` | Done in Phase 10 with a fake phone. Waiting on the owner for the default |
| Phase 10: pairing from chat | The agent calls `pair_phone` and the QR appears in the conversation, so the owner does not need a second terminal. The code works once for 60 seconds and the phone still asks its owner to allow pairing | Done in Phase 10. Not called from a real MCP client |
| Phase 10: phone state in its own file, `~/.fsb/phone-auth.json` | A stock FSB server accepts `~/.fsb/bridge-auth.json` only with exactly its five keys, and a running server must see a session that another process stores later. Phone bindings, pairing codes, and the agent cap therefore leave that file, `bridge-auth.ts` and `native-host/bootstrap.ts` return to upstream's bytes, and a file that still holds phone keys from an earlier build is moved once, at the start of every command | Done in plan 10-07, shown by tests. No real stock FSB server was run; the step to run by hand is in `android/DEVICE-GAP.md` |
| Quick task 261215-v1r: no remote phone and no task runner on the phone | Owner, 2026-12-15: there is no relay server and no autopilot on the app. Asked what to do with the code Phase 4 built for them, the owner chose to remove it. A pairing code or a saved binding that names an internet address is refused, and `run_task`, `stop_task`, and `get_task_status` are refused on every phone | Done: the relay, its OAuth front door, the `/phone` page, `remotes[]`, the FCM wake policy, and the phone's placeholder task handles were removed |
| Phase 11: the phone app is rebuilt to the owner's design of 2026-12-21 | The owner redesigned the whole app, 459 screens in light and dark. It brings usage graphs, swipe to delete with undo, saving a session to the gallery, a Help page, Debug mode, a card scan and 14 languages. The Requests figures, "Kept from the agent", vault groups, the test lock screen and Auto-Login go | Done 2026-12-21, compared with the design on an emulator. Not on a phone yet; `android/DEVICE-GAP.md` has the list |
| Phase 11: waking and unlocking the phone ships in every build, off by default | The owner's choice. It was in debug builds only. The PIN copy, one try per wake and the switch-off after a failed unlock are unchanged | Done. Not run on a phone |
| Phase 11: the agent may use every saved login and card | The owner's choice, with the groups gone. The lock screen PIN alone is kept from it, matched by its `FSB_DevicePin` marker | Done, with tests that it is never listed or filled |
| Phase 11: ML Kit text recognition 16.0.1 joins the pinned stack | It reads a card on the phone. Same family as the QR scanner. It takes the release APK from about 60 to 106 MB with every ABI in it | Done. ML Kit may send Google performance and usage figures, as the QR scanner's library already could; the README says so |
| Quick task 261223-ns6: a tag `android-v<version>` on `main` publishes the signed APK | The owner asked for releases like the extension's in FSB. The prefix fits beside `extension-v*` and `mcp-v*` once the app moves there. GitHub signs, so a copy of the release key is in this repository's `android-release` environment, which only those tags may use. The owner makes the key, and no build script runs next to it | Done 2026-12-23: the key is made, and `android-v0.1.0` published the first release |
| Quick task 261223-uld: FSB updates itself from GitHub's releases | The owner asked how people who download the APK get updates without a store, and said yes to an updater in the app. Only a copy signed with the release key uses it. It never opens a dialog by itself, and it waits for an idle phone and for the agent | Done 2026-12-23 for 0.2.0, on emulators. A release now reaches phones by itself, so whoever can push an `android-v*` tag can put code on them |
| Quick task 261223-uld: no BETA badge | Owner, 2026-12-23. The splash shows the version alone. The design files still draw the badge and stay as the owner's copy | Done, held by `BrandFoldParityTest` |
| Quick task 261226-7ct: the app's first release is 0.1.0 | Owner, 2026-12-26. 0.2.0 was only ever an internal build, and this repository has no Android release yet. The app's old repository published a 0.1.0 on 2026-12-23; the owner made that repository private and archived it. A phone with an internal 0.2.0 has to uninstall it, since Android refuses a lower version code | Done in the app, the guides, the website, the server and the READMEs. The tag waits for the owner |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-24 after Phase 14 (the voice autopilot)*
