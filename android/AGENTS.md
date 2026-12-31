# FSB for Android: agent guide

Guidance for coding agents working in `android/`. The repository's own rules are in [`../AGENTS.md`](../AGENTS.md); where the two differ, this file wins for the app.

FSB for Android is the phone side of Full Self Browsing. An agent that already speaks FSB's MCP contract drives a nearby Android phone the way it drives a browser tab: text-first snapshots, `eN` refs, structural verification, and the same tool names. The phone replaces only the last hop, "extension to page". It is an AccessibilityService app, and the server in [`../mcp`](../mcp/README.md) is the one the browser uses.

**Core Value:** A coding agent completes a real cross-app task on the user's own Android phone over the existing FSB MCP contract, with the phone's accessibility tree as the snapshot and the agent's round trip as the slow part.

## What lives where

| Path | What it is |
|---|---|
| `app/` | The Kotlin app. `app/src/test` holds its unit tests |
| `design/` | The owner's screen designs, and the design tokens the app was built from ([where each comes from](design/PROVENANCE.md)) |
| `docs/` | [Install and pair](docs/android-distribution.md), [what the phone can do](docs/phone-capabilities.md), [releasing](docs/releasing.md) |
| `scripts/` | README and privacy screen checks, the Wi-Fi interop check, release signing setup |
| `spike/` | The first measurements. Not part of the app |
| `.planning/` | The app's GSD plans and history. Older notes use the paths of the repository the app came from |
| `../mcp/src/phone/` | The server's phone support |

## Commands

Run these from `android/`. The build needs JDK 17, SDK platform 36, build-tools 36.0.0 and `node` on the `PATH`.

- `./gradlew :app:testDebugUnitTest` runs the unit tests. They also read the live server in `../mcp`, `../extension/ai/tool-definitions.js` and the free trial's contract in `../showcase/server/src/trial/`, so a change there can fail them. The voice lock exists twice, here and in `../extension/offscreen/voice-lock.js`: `../tests/fixtures/voice-lock-parity.txt` holds the two to the same verdicts, and `VoiceLockParityTest.kt` says how to write it anew.
- `./gradlew :app:assembleRelease` builds the unsigned release APK.
- `node scripts/generate-autopilot-tools.mjs` writes the voice autopilot's tool table from FSB's registry. Run it when a tool changes; `AutopilotToolsTest` fails until then.
- `node scripts/check-readme.mjs` checks the 15 READMEs against each other. Change all 15 together.
- `node spike/check.mjs` checks that the app carries nothing from the spike.
- `npm --prefix ../mcp test` runs the server's tests, the phone's included.

CI runs the tests, the release build and the README check on every pull request that changes the app or a server file its tests read (`../.github/workflows/android-build.yml`). A tag `android-v*` on `main` starts a release: never push one, and never approve one, unless the owner asks.

## Constraints

- **One repo**: The app, the server and the extension change together here. A change to the envelope or to a tool the phone answers goes into `../mcp` and the app in the same pull request.
- **Hub**: The loopback hub stays loopback-only. The phone reaches its own cable listener through `adb reverse tcp:7225 tcp:7228`, or the authenticated Wi-Fi listener on 7227. Never `adb reverse` to 7225 on the computer: any app on the phone could then reach the browsers.
- **No remote phone**: There is no relay, no OAuth and no push wake. The owner dropped them on 2026-12-15. A phone pairs over the USB cable or the same Wi-Fi only.
- **One autopilot, by voice only** (owner, 2026-12-24, Phase 14): a tap on the notification's waveform starts it, and there is no text input for a task anywhere on the phone. For a terminal nothing changed: `run_task`, `stop_task` and `get_task_status` are refused on every phone and never faked. Its rules are in [`14-CONTEXT.md`](.planning/phases/14-voice-autopilot/14-CONTEXT.md).
- **What is said stays off the phone's disk**: spoken words go to the pill and to OpenRouter, never into a log, a recording or the audit list. The OpenRouter key is sealed by its own Keystore key and goes to OpenRouter only.
- **The free trial** (owner, 2026-12-26, D-17): without an OpenRouter key, voice runs on the FSB free trial, which people see as "Complimentary Credits", and what is said and the screens go through FSB's server to OpenRouter. With a key nothing goes there, and the trial never steps in for a key that fails. The line under the switch names the way in force, and nobody is moved to the trial without turning voice on for it. What is left is shown as a percentage, and no text or page names an amount of money. It has no last day, and a pause names no date ([decision 0086](../design-system/decisions/0086-complimentary-credits-have-no-time-limit.md)).
- **Bypass permissions** (owner, 2026-12-27, quick task 261228-03e): a switch on Agent and safety, off by default, lets the agent act with no approval at all, also on a phone FSB unlocked itself. Apps set to Ask work as Auto. What stays blocked is an app set to Off, and an authenticator app the owner has not set. The agent can read the switch and never change it. New code that would ask the owner checks `SafetySupervisor.bypassing` first, and records what it lets through as `bypassed`.
- **What asks the owner** (quick task 261228-prh): a press is judged by the words on the control it lands on, wherever the app draws them. `EffectClassifier.of` is the one judge and `ControlText` finds the words: those in a control with the functions that name it in the snapshot, and those of a bare switch by the line it stands on. New code that sends a touch, or reads what one did, asks that judge and never the label alone. The run after the owner's yes does what they were asked about or nothing (`SafetySupervisor.stands`).
- **Reuse**: Speak the existing envelope, tool names, queue, ownership, recorder, memory, vault boundary, catalog format, and trigger engine — do not invent a second agent protocol
- **Policy**: Sideload and ADB only — no Play submission, no `isAccessibilityTool`
- **SDK**: Minimum 30, so `takeScreenshot` exists everywhere the app runs
- **Secrets**: Raw secrets never traverse the WebSocket bridge. The vault key is wrapped by a Keystore key usable only while the phone is unlocked, and the PIN or fingerprint guards the Vault tab. The model sees ids and masked metadata only.
- **Tests**: Written beside the code — Nyquist and the verifier, no TDD gate
- **Review**: Deep code review after each phase, with fixes applied
- **Device checks**: Log and continue when a Pixel, a Samsung, or a logged-in third-party app is required and not available
- **Commits**: Planning docs are committed. No Co-Authored-By trailer, ever

## Toolchain

The pins are deliberate. Change one only as its own change, with a reason.

| Technology | Version | Note |
|---|---|---|
| Kotlin, and its Compose plugin | 2.2.10 | AGP 9.5's own default. The two versions must be equal |
| Android Gradle Plugin | 9.5.3 | With Gradle 9.6.0, not 9.8 |
| JDK | 17 | |
| compileSdk / targetSdk | 36 | Not 37 while its SDK is a preview |
| minSdk | 30 | `AccessibilityService.takeScreenshot` starts there |
| Processor types | `arm64-v8a`, `armeabi-v7a` | The release build only: phones on Android 11 and later use ARM. A debug build has the two Intel ones too, for an emulator on an Intel computer |
| Compose BOM | 2026.11.01 | Do not pin single Compose artifacts |
| OkHttp | 5.5.1 | The phone's one socket. It speaks FSB's `{id, type, payload}` envelope, not MCP |
| CameraX | 1.7.0 | All four artifacts on one version |
| ML Kit barcode scanning | 17.3.0 | The bundled one, so a phone without Play Services can pair |
| ML Kit text recognition | 16.0.1 | The bundled Latin model, for the card scan. No picture is kept |
| AndroidX biometric | 1.1.0 | |
| AndroidX core-ktx | 1.19.1 | |
| kotpass | 0.13.0 | Reads and writes the vault's KDBX file |
| LiteRT | 1.4.2 | Runs the voice lock's model (owner, 2026-12-30, #250). 2.5.0 is built with Kotlin 2.4, which the app's Kotlin cannot read |
| JUnit | 4.13.2 | |

Ask the owner before adding a library. The reasons behind each pin, and what was turned down, are in [`.planning/research/STACK.md`](.planning/research/STACK.md).

## Do not use

| Avoid | Use instead |
|---|---|
| `isAccessibilityTool="true"`, a Play listing, Play App Signing | Omit the attribute. Sideload only |
| `QUERY_ALL_PACKAGES` | `queryIntentActivities(MAIN/LAUNCHER)` and `<queries>` |
| The `dataSync` foreground type | `connectedDevice`, or `specialUse` if a device rejects that |
| Screen recording through `MediaProjection` | `takeScreenshot`. A consent prompt on every use is not acceptable |
| The Play Services variants of ML Kit | The bundled ones |
| `androidx.security:security-crypto` | `AndroidKeyStore` AES/GCM with `BiometricPrompt.CryptoObject` |
| An MCP SDK or MCP's WebSocket transport on the phone | The OkHttp socket and FSB's envelope |
| A second snapshot grammar, or tools only the phone has | The existing names and formats |
| Appium, UI Automator, scrcpy, Shizuku, `adbkit` | The accessibility service. `adb` only installs and reverses |
| Material You, dynamic color, a new Material theme | `FsbTokens`, with `dynamicColor = false` |
| Google Fonts at runtime, Space Mono, Font Awesome | System sans, `Typeface.MONOSPACE`, and Poppins for the wordmark |
| Alpha, beta or RC versions | The pins above |

## Design

The app's tokens come from FSB's design system, as it was on the `while-we-were-here` branch ([`design/`](design/PROVENANCE.md)). The screens follow the owner's own designs, below. Decision numbers refer to [`design/decisions/`](design/decisions/).

| Phone surface | Palette | Why |
|---------------|---------|-----|
| Consent, pairing, settings, confirmation | Product. Light first (`#fffdfb` / `#1f1a17`), dark is near-black (`#050505` / `#f6efe9`). Accent `#ff6b35`, hover `#e55a2b`. | These are the side panel and control panel, not the marketing site. Decision 0002. |
| Overlay badge and agent-acting state | Overlay. Accent `#ff8c00`, not `#ff6b35`. Pill surface `#000000`, text `#f1f5f9`. Acting `#ff6600`, done `#34d399`, guarded `#f5a524`. | Decision 0003. `#ff6b35` inside an overlay is explicitly forbidden. |
| Site palette (`#000000` / slate `#f1f5f9`) | Do not use for the app | That palette is the showcase. |

- One brand orange, four appearances only: flat, 135° gradient to `#ff8c42`, and the four washes at 8 / 12 / 24 / 40%. Decision 0018.
- Status hues on product surfaces: success `#10b981`, warning `#d97706`, danger `#dc2626`, info `#0891b2`. Dark mode softens them to `#81c784`, `#e6b844`, `#e57373`, `#4dd0e1`. Decisions 0014 and 0015.
- Radii 8 / 12 / 18 / 24 px, pill 999 px. Spacing on a 4 px grid. Motion 150 / 250 / 400 ms, eased. No bounce, spring, or scale-in. Honor reduced motion.
- The agent overlay copies the extension's overlay motion 1:1, its pop, overshoot and scale-in included (owner, 2026-12-16). The no-bounce rule covers the app's own screens. How long it stays is the phone's own (owner, 2026-12-23): it leaves 18 seconds after the agent's last call, where the extension's stays 60, and at once when the phone locks. Only the agent's next action or its task's result brings it back. On a phone FSB woke, the layer stays until the lock, and what stops after 18 seconds is the tab's step and the letters' motion.
- The launch splash copies the showcase's Home brand fold 1:1 (decision 0023): its S overshoot and scale-in, and its own 22–330 ms timings and curves, included (owner, 2026-12-16). Every other app screen keeps the no-bounce rule. The version stands at its foot, with no BETA badge, which `android/design/phone/` still draws (owner, 2026-12-23).
- Body is the system sans. Technical text is the platform monospace (`Typeface.MONOSPACE`). Decision 0012 retired Space Mono. Do not bundle it.
- Poppins 100 and 900 are the wordmark only. Those two weights are in the app (OFL). Do not load Google Fonts at runtime. Do not add Font Awesome; the phone UI is not the showcase's icon set.
- Cards are flat at rest, hairline border, no shadow until hover. Sentence case. No emoji.
- The phone app's screens follow the owner's own design of 2026-12-21, vendored in `android/design/phone/` (Phase 11). Where it and the PR's older app mockups differ, it wins.
- The Overview does not scroll: all of it, Kill included, shows at once on any phone (owner, 2026-12-21). `OneScreen.kt` shortens the graph and the spacing first, then draws the page smaller, to 60%. Only a screen too small for that scrolls. The other tabs scroll.
- The line on Settings' connection card shows the connection (owner, 2026-12-23, quick task 261223-ryv). Whenever a pairing is stored and the phone is not connected, for any reason, it is flat and red, also where the design in `android/design/settings/` has grey blips (reconnecting) or no picture (FSB off). While connected, each answered ping draws its own beat: a low, smooth wave up to 40 ms, the design's beat at about 125 ms, and a taller, more frequent one above that, up to 400 ms. With no pairing there is only the grid.
- The onboarding, the app's first screens and every pairing after them, follows the owner's design of 2026-12-22, vendored in `android/design/onboarding/` (Phase 12). It has its own light palette (`#ffffff` with `#0f172a`, hot `#c04418`), and its motion is copied 1:1: the extension onboarding's flights between steps, the finder's recoil, the pairing's accept and the name glitch. Only its step changes are faster than the design's, in 65% of its time (`ObMotion.PACE`; owner, 2026-12-22): the pauses, the hints and the motion inside a step keep its time. One step is not in the design: Voice, which takes Allow's place for somebody without a computer (owner, 2026-12-26). It is made of Allow's parts. Pair's agent bar shows each agent's own mark, where the design has two letters (owner, 2026-12-26). The no-bounce rule covers the app's other screens. No step scrolls: each shrinks to fit. Where it and `android/design/phone/` differ, it wins.
- An agent on a phone FSB woke shows the owner's design of 2026-12-22, vendored in `android/design/locked/` (quick task 261222-me6): a steady orange line around the screen that rises into a tab, or the privacy screen, a cover of glowing pixels that spells F, S, B. Its colours and its loop are copied 1:1, except that everything behind the lit pixels is pitch black (`#000000`), with no faint grid, lights or blur, and only the glow at the edges stays (owner, 2026-12-22). What moves on it asks for the display's highest refresh rate. With animations removed it holds still on the F.
- FSB updates itself from this repository's `android-v*` releases (owner, 2026-12-23, quick task 261223-uld): once a day on Wi-Fi, installed while the phone is idle and no agent works, and only in a copy signed with the release key. No dialog opens by itself. An installed FSB finds its next version by the tag's form, the APK's name, the version code and the key, so none of them changes without a version in between that knows the new one.
- Continuous voice, its pill and the notification's waveform follow the owner's design of 2026-12-24, vendored in `android/design/voice/` (Phase 14). The pill copies the design's motion 1:1, its pop and overshoot included. It keeps the screen on, and stands aside for the approval sheet, the lock screen and the open notifications.
- That no terminal is there is said quietly (owner, 2026-12-25, quick task 261225-x79). "Reconnecting" is for the first moments of a drop. Once the reconnects have stalled (`BridgeClient.onReconnectStalled`), the notification and the app's header both read "Away" (owner, 2026-12-26), the header with the grey dot, though the phone goes on dialling. While voice can be started and no terminal is connected, for whatever reason, the notification reads "FSB is ready". Settings' connection card keeps its red line.
- Every word the app shows is in `android/app/src/main/res/values/strings.xml` and in 14 more languages, and `LanguagesTest` fails when one is missing. What the agent receives, audit codes and logs stay in English. The clips on the website and in the READMEs show some of these words: `node scripts/build-android-clips.mjs --list`, at the repository root, names the clips to record again.
- Compose Material3 is allowed as click and layout behavior only. `dynamicColor` is false. Colors, type, shape, and elevation come from `FsbTokens`. There is no Material You theme to invent.

## Working here

- Track work with GSD, run from `android/`, so that it lands in `android/.planning/`: `/gsd-quick` for small fixes, `/gsd-debug` for bugs, `/gsd-execute-phase` for planned phases. Edit outside it only when the owner asks.
- Never run the app or an emulator, or touch the owner's phone, unless asked.
- No emoji in code, logs, copy or docs.
