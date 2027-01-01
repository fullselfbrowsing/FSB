# FSB for iPhone

## What This Is

FSB for iPhone is the second phone side of Full Self Browsing. A coding agent that already speaks FSB's MCP contract drives a nearby iPhone, over the same Wi-Fi, the way it drives a browser tab or an Android phone: text-first snapshots, `eN` refs, structural verification, and the same tool names. The iPhone replaces only the last hop. It has two parts: FSB Runner, a UI-test bundle that stays running on the phone and does everything that touches the screen through Apple's UI-testing engine (XCUITest), and the FSB app, which holds setup, rules, the vault, sessions and voice. The server is the existing `fsb-mcp-server`, which gains a second phone kind, `ios`.

The audience is the one FSB already has: a person with a terminal open and an agent in it, who also owns an iPhone and a Mac. The first user is the owner. The app is sideloaded and development-signed. No App Store, TestFlight or ad hoc build can carry it, so everyone else signs it with their own Apple ID.

## Core Value

A coding agent completes a real cross-app task on the user's own iPhone over the existing FSB MCP contract, with the same tools, refs and guardrails as on Android.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Device test first: a throwaway runner on the owner's iPhone answers the sixteen questions in `sources/architecture.md` (start from the icon, survival, the system banner, read speed, web content, refs, gestures, typing, lock, notifications, shared storage, local network, battery, restart, the front app) and gives a go or no-go
- [ ] The server knows a second phone kind, `ios`: the phone states its kind when it pairs and authenticates, an absent kind means `android`, and a paired iPhone is a browser of kind `ios` in `list_browsers`, with no new protocol and no new tools
- [ ] FSB Runner stays alive on the phone, dials the computer over Wi-Fi with a pinned certificate, pairs, authenticates, pings, reconnects and answers diagnostics
- [ ] The runner projects the screen into FSB's markdown snapshot grammar with content-keyed refs, identical to Android's output for the same screen content, and executes the phone-meaningful tools through the existing `{id, type, payload}` envelope
- [ ] Safety rails ship before any use outside tests: the decision order, approvals bound to tool, app and ref, per-app Auto, Ask and Off, own-app refusal, one-time-code refusal, the injection check, the audit list, Pause, Stop, lock replies, and a standing notification
- [ ] The FSB app: onboarding, pairing by QR, Overview, Safeguard, Settings and the `settings` tool, in 14 languages, from FSB's tokens and the owner's designs
- [ ] Parity layer: the KDBX vault with fills typed on the phone, sessions with playback and MP4 export, triggers by polling, memory, guides, logs, and capabilities as links, URL schemes and Shortcuts
- [ ] Voice autopilot: the app records and transcribes, the runner runs the loop, and every step passes the same guardrails as a terminal's
- [ ] Android and iPhone stay in step: shared JSON vectors that a Kotlin test and the Swift tests both pass, and Swift tests that pin the server's waits and close codes
- [ ] Restart with no computer: after an iPhone restart FSB comes back through iOS 27's on-phone pairing and a disk image mount from the app
- [ ] Install, docs, site and release: build and sign-it-yourself scripts, READMEs in 14 languages, the site's page and wording, a release workflow

### Out of Scope

- An App Store, TestFlight, ad hoc or EU-notarized build — a UI-test runner must be development-signed, and notarization requires public APIs only
- Signing for other people with the owner's team — the Program licence limits development profiles to the owner and Authorized Developers, the cap is 100 iPhones a year, and Apple has closed accounts over it
- A cable path — iOS has no equivalent of `adb reverse`
- Touch to pause — iOS does not report the owner's touches to the runner; Pause is a notification action and a button in the app
- Unlocking with a saved passcode, Face ID, and the privacy screen — no API; a locked phone answers `locked`
- FSB's own glow, pill or approval sheet drawn over other apps — an iPhone app cannot draw over another app; iOS's own banner and FSB's notifications take their place
- Self-update — an installed build cannot replace itself; reinstall
- A Live Activity held by the runner — the runner cannot embed the extension one needs
- A relay, OAuth, push wake, or any remote phone — dropped for Android on 2026-12-15, and the same holds here
- Text input for an autopilot task on the phone, and `run_task`, `stop_task` and `get_task_status` on a phone — voice is the only autopilot, as on Android
- A second agent protocol, a second snapshot grammar, or tools only the iPhone has — reuse is the point
- A Mac-attached route through Xcode's own device service — kept only as the fallback to bring to the owner if the on-phone route fails in Phase 1
- Windows or Linux hosts, iPad layouts, and iOS versions before 26 — not this milestone
- Safari pages through a Safari extension — built only if Phase 1 finds web pages thin in the accessibility tree (roadmap Phase 12)

## Context

**Why now.** The Android planning ruled iOS out in 13 places because no route worked without a computer attached. A UI-test runner can now be kept running on the phone itself, started from a Home Screen icon, once Developer Mode is on and the developer disk image is mounted. The open-source iCTRL project (Apache-2.0) does this on iOS 27.2, and two other projects do the same. The owner asked for a plan on 2026-12-28, said a paid Apple Developer Program account is available, and approved the plan the same day.

**What is known and what is not.** Nothing has been run on an iPhone. Every claim about device behaviour in `sources/architecture.md` comes from Apple's documentation and headers, other projects' source, or other people's reports, some of them single reports. The Android spike measured only fixtures, and its phases later failed on a real phone, so Phase 1 here runs on the owner's iPhone.

**What already exists.** The server's phone support (`mcp/src/phone/`), the wire contract, the tool surface (55 live tools on a phone) and the whole Android app, of which about 36% is platform-free Kotlin that ports by translation. Android's two seams, a screen source for reading and a gesture sink for acting, are the seams the iPhone keeps.

**Known faults on iOS 27 to test first.** Typing through XCTest may drop characters on a physical phone (Apple forum thread 849249). Installed apps cannot be listed since iOS 26. The app in front has no direct lookup on iOS 27. The public call that opens an app is reported to throw.

**What a restart costs.** After each iPhone restart the developer disk image must be mounted again, the runner started by an icon tap, and the passcode entered when iOS asks. The Mac mounts the image when it sees the phone.

**Where things live.** The plan and its evidence: `sources/architecture.md`. The rules: `../AGENTS.md` in `ios/`. The app this one follows: `android/`, with its planning in `android/.planning/`.

## Constraints

- **One repo**: The app, the server and the extension change together. A change to the envelope or to a tool the phone answers goes into `mcp` and both phone apps in the same pull request
- **Reuse**: The existing envelope, tool names, queue, ownership, recorder, memory, vault boundary, catalog format and trigger engine
- **Policy**: Sideload only, development signing only; the owner's team signs the owner's own phones
- **Platform**: Xcode 27.3, Swift 6 language mode, deployment target iOS 26.0; "supported" means checked on a real phone, starting with iOS 27
- **Libraries**: None assumed. Ask the owner before adding a library or copying outside code. iCTRL is read for its techniques only
- **Private Apple calls**: Only where a public call cannot do the job, each behind a check that names what is missing, with a fallback
- **Network**: The runner dials out to the authenticated Wi-Fi listener on 7227 and never listens on the network. The loopback hub stays loopback-only
- **Secrets**: Raw secrets never traverse the WebSocket bridge. The runner opens the vault and types the secret itself
- **Guardrails first**: Nothing is used outside tests before the guardrail phase is done
- **Device**: Every phase ends with numbered checks on a real iPhone. A simulator pass is not device evidence. One device plan at a time. Never touch the owner's iPhone unless asked
- **Tests**: Written beside the code — Nyquist and the verifier, no TDD gate
- **Review**: Deep code review after each phase, with fixes applied
- **Commits**: Planning docs are committed. No Co-Authored-By trailer, ever

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| An XCUITest runner that lives on the phone, beside a normal app | The only route that reads and drives other apps with no computer attached | — Pending (Phase 1 decides) |
| A second phone kind, `ios`, on the one server | A separate phone mode was built and undone on Android; a browser kind needs no new protocol | — Pending |
| The runner owns everything that touches the screen, and the socket | It is the process that stays alive; the app is suspended when not in front | — Pending |
| Public API and a private fast path behind each seam | Sideloading permits private calls, but they change between iOS releases | — Pending (Phase 1 measures both) |
| Approvals as notifications with Allow and Decline | The runner cannot draw over other apps; while a prompt is open it sends no touches, so only a person can press Allow | — Pending (Phase 1, S11) |
| Shared state through an App Group and a shared Keychain group, else the runner owns all state | Depends on whether the runner can be signed with them | — Pending (Phase 1, S12) |
| Our own KDBX codec, no library | FSB's own vault file uses AES-KDF; the Swift libraries are one-maintainer or GPL | — Pending |
| Port the logic from Kotlin, not from the extension's JavaScript | No JIT for third-party apps; a JavaScript runtime would be a second runtime in the runner | — Pending |
| Shared JSON vectors between Kotlin and Swift | `Verifier` parses the snapshot text back, so the two outputs must match exactly | — Pending |
| Deployment target iOS 26.0, checked first on iOS 27 | One code path for speech and Live Activity buttons | — Pending |
| Sign-it-yourself distribution only | No Apple channel can carry a development-signed runner | — Pending (the owner decides before the release phase whether to publish an unsigned build) |
| GSD settings copied from Android | The owner's choice in the approved plan | Done |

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
*Last updated: 2026-12-28 after initialization*
