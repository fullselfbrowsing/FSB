# FSB for iPhone: agent guide

Guidance for coding agents working in `ios/`. The repository's own rules are in [`../AGENTS.md`](../AGENTS.md); where the two differ, this file wins for the iPhone app. The Android app's guide, [`../android/AGENTS.md`](../android/AGENTS.md), is the model: the iPhone follows the Android app's behaviour wherever iOS allows it.

FSB for iPhone is the second phone side of Full Self Browsing. It answers the same server ([`../mcp`](../mcp/README.md)), the same tools and the same snapshot grammar as the Android phone, as a phone of kind `ios`. It has two parts. FSB Runner is a UI-test bundle that stays running on the phone and does everything that touches the screen. The FSB app holds setup, rules, the vault, sessions and voice.

**Status (2026-12-28):** planning only. No app code exists, and nothing has been run on an iPhone. The approved plan and its evidence are in [`.planning/sources/architecture.md`](.planning/sources/architecture.md). Phase 1 is a test on a real iPhone that decides whether the rest is built.

**Core Value:** A coding agent completes a real cross-app task on the user's own iPhone over the existing FSB MCP contract, with the same tools, refs and guardrails as on Android.

## What lives where

| Path | What it is |
|---|---|
| `.planning/` | The app's GSD plans and history. `sources/architecture.md` is the approved plan |
| `spike/` | Phase 1's throwaway runner, the harness on the Mac that drives it, and the table of measurements. Nothing outside it may import it |
| `DEVICE-GAP.md` | The checks that only the owner's iPhone can pass, P0 to P18, each with its state |
| `../mcp/src/phone/` | The server's phone support, shared with Android |
| `../android/` | The app this one follows. Its Kotlin logic is ported file by file, with its tests |

Planned, and not there yet: `FSB.xcodeproj`, `FSB/` (the app), `FSBRunner/` (the UI-test bundle), `Packages/FSBPhoneCore/` (logic that imports only Foundation), `Packages/FSBAutomation/` (the code that calls XCUITest), `scripts/`, `docs/`, `design/`. Add each to the table when it lands.

## Commands

Run from `ios/`. Add each command here in the change that makes it work.

- `node spike/check.mjs` fails when anything outside `spike/` and outside the docs names the spike, or when the spike holds a team id or an emoji or its results hold a device identifier.
- `node --test spike/test/*.test.mjs` tests the spike's harness, its table and that check. It needs no phone and no simulator.
- `node spike/harness/checks.mjs m3 m4 m5 m6` checks the spike's Xcode project, builds it for the simulator and for a device with signing off, and checks the products. It takes under a minute, needs no phone and signs with no team.
- `node spike/harness/checks.mjs m7` runs the spike's commands on a simulator, from Xcode's start to the results file. `m8` starts the runner without Xcode, from the generated config, and lets the harness come 20 seconds later. It then puts the runner through a dead connection, a closed one, a port where nobody listens, a fixture that dies, banners of messages, a prompt of Maps over the fixture, a long run that loses its connection, a connection that takes nothing any more, and a torn line in its own file. `m7` takes one to two minutes and `m8` about five. `m7 --script rehearsal` runs every command that is built and takes 23 to 30 minutes, so run it in the background. Both make and use only the simulator named `FSB Spike`, and shut it down. Their lines are not device evidence.
- `node spike/harness/run.mjs prepare --host <address of this Mac>` makes the harness's certificate and token, outside git, and writes the runner's config to `spike/Runner/Generated/`, which git ignores. Build the runner after it.
- `node spike/harness/run.mjs serve --script <file> --results <file> --sitting <name>` runs a script against the runner that dials in. It listens on `127.0.0.1` unless `--bind` names another address. The runner opens the harness's two fixed pages in Safari, on the same address and on the port that `prepare --pages-port` named (18080 when it named none). `serve --pages-port` overrides it for tests. `node spike/harness/run.mjs stop` ends it.
- `node spike/harness/run.mjs collect --journal <the runner's own file> --results <file>` brings the lines that never reached the Mac into a results file. A second call adds nothing.
- `node spike/harness/render.mjs --check` fails when the spike's table is not what the results give. Without `--check` it writes the table.

## Constraints

- **One repo**: The app, the server and the extension change together here. A change to the envelope or to a tool the phone answers goes into `../mcp` and both phone apps in the same pull request.
- **Reuse**: Speak the existing envelope, tool names, queue, ownership, recorder, memory, vault boundary, catalog format and trigger engine. Do not invent a second agent protocol, a second snapshot grammar, or tools only the iPhone has.
- **In step with Android**: Ported logic is checked by shared JSON vectors that a Kotlin test and the Swift tests both pass. Where the two phones differ on purpose, the difference is written down in the plan.
- **Hub**: The loopback hub stays loopback-only. The iPhone reaches the authenticated Wi-Fi listener on 7227. The runner dials out and never listens on the network.
- **No remote phone**: There is no relay, no OAuth and no push wake. An iPhone pairs over the same Wi-Fi only. It has no cable path.
- **One autopilot, by voice only**, as on Android. `run_task`, `stop_task` and `get_task_status` are refused on every phone.
- **Policy**: Sideload only. No App Store, TestFlight or ad hoc build: a UI-test runner must be development-signed. The owner's team signs the owner's own phones and never signs for the public. Everyone else signs with their own Apple ID.
- **Private Apple calls**: Allowed only where a public call cannot do the job, because the app is never submitted to Apple. Each one sits behind a check that names what is missing, has a fallback, and is listed in `docs/` once that folder exists.
- **Secrets**: Raw secrets never traverse the WebSocket bridge. The runner opens the vault and types the secret itself. The model sees ids and masked metadata only.
- **Guardrails first**: Nothing is used outside tests before the guardrail phase is done. While an approval prompt is open, the runner sends no touches at all.
- **Tests**: Written beside the code. Nyquist and the verifier, no TDD gate.
- **Review**: Deep code review after each phase, with fixes applied.
- **Device checks**: Every phase ends with numbered checks on a real iPhone. A simulator pass is not device evidence. Never run two device plans at once.
- **Commits**: Planning docs are committed. No Co-Authored-By trailer, ever.

## Toolchain

| Technology | Version | Note |
|---|---|---|
| Xcode | 27.3 | The version on the owner's Mac, and on the `xcode-27` hosted runner |
| Swift | 6 language mode | The UI-test target keeps nonisolated default isolation |
| Deployment target | iOS 26.0 | "Supported" means checked on a real phone, starting with iOS 27 |
| Signing | Development, team `36L722DZ7X` | The team the Safari project signs with |

No outside library is in use. Ask the owner before adding a library or copying outside code. iCTRL (Apache-2.0) is read for its techniques only, unless the owner approves a copy.

## Do not use

| Avoid | Use instead |
|---|---|
| An App Store, TestFlight, ad hoc or enterprise-certificate build | Development signing. Sideload only |
| Signing for other people with the owner's team | Each person signs with their own Apple ID |
| A listener on the network inside the runner | The outgoing socket to the computer |
| URLSession for the pinned socket | `NWConnection` with `NWProtocolWebSocket` and a TLS verify block |
| WebDriverAgent, Appium or Maestro as a dependency | Our own runner on XCUIAutomation |
| A JavaScript runtime for the voice loop | A Swift port of the Kotlin loop |
| XcodeGen, Tuist or another project generator | The checked-in Xcode project |
| App Group or Keychain group ids written into the code | Ids written at signing for the signer's team, and read at run time |
| An MCP SDK on the phone | FSB's `{id, type, payload}` envelope |

## Working here

- Track work with GSD, run with `ios/` as the working directory, so that it lands in `ios/.planning/`. From the repository root GSD writes to the root `.planning/` instead.
- Never install on, start anything on, or otherwise touch the owner's iPhone unless asked.
- No emoji in code, logs, copy or docs.
