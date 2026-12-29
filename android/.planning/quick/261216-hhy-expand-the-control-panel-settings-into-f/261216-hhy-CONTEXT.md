# Quick task 261216-hhy: expand the control panel's Settings tab

Unit 5 of the owner's plan of 2026-12-16 (`/Users/lakshmanturlapati/.claude/plans/system-instruction-you-are-working-greedy-brook.md`, section "Unit 5: Settings").

## The ask (owner, 2026-12-16, verbatim)

"exapnd settings.. (they are so few.. list out everything we can have there?"

The owner picked every proposed group. Today the Settings tab has five controls (`shell/ControlPanel.kt`) and a draft Save bar.

## Decisions (binding)

- **D-01. Groups and items, in this order.** These come from the approved plan.
  1. **Appearance.** The existing controls, unchanged in behaviour: Theme, Pill position, Animated highlights, Tap ripples, and any other control the tab has today.
  2. **Connection.**
     - Paired terminal and its address, in monospace.
     - "Binding expires": the date and the days left, using the same source as the Overview Binding tile (`TokenStore.readExpiresAt()`).
     - "Reconnect automatically", on by default. When it is off, `BridgeClient` does not retry with backoff after a drop, and Overview shows a "Reconnect" button.
     - "Unpair this phone". It strips the stored secret, shuts the bridge, and marks the phone unbound. Accessibility stays on. The app routes to the pairing page, since it is no longer bound.
  3. **Sessions and storage.**
     - Record sessions.
     - Keep recordings for 7, 30 or 90 days. This replaces `RecordingStore.MAX_AGE_MS`, and the Rules tab copy shows N days.
     - Storage limit: 128, 256 or 512 MB.
     - Delete all recordings.
     - Clear app memory.
  4. **Agent and safety.**
     - "Volume down x3 kills the agent", on by default. When it is off, the service creates no `MediaSession`. The Kill Switch button and the notification's Kill action are unaffected.
     - Approval timeout. Offer only values that fit within the server's wait for a held phone action. That wait is 30 s by default at `vendor/fsb/mcp/src/tools/manual.ts:185`. Check whether the phone path overrides it. If today's 60 s approval gate already outlives the server's wait, record that as a pre-existing finding, and offer only values the server waits for.
     - Screenshot detail: two sizes, the current default and a larger one ("costs about twice the tokens"). Research what size the capture uses now and what "720 or 1080 px" should mean (short edge or long edge), and keep the Overview meter's token maths true for both.
     - "Price as": the model used to price usage. `UsageMeter` already has the hook (`PRICE_AS`, `priceAs()`, and the list of every priced model). The default is "Each agent's default model", FSB's mapping. Unknown models still cost $0.
  5. **Data and about.**
     - Reset usage metrics.
     - Notifications On/Off. If the permission was never asked, ask; otherwise open the app's notification settings. Reuse Unit 1's `NotificationAsk` exemption, so the permission screen never stops the agent.
     - Accessibility settings.
     - Open-source licences: OkHttp, AndroidX, CameraX, ML Kit barcode scanning, Kotlin, kotpass (with Okio, and any bundled library kotpass carries), Poppins (OFL), and the Font Awesome Free 6.6.0 vault glyph (CC BY 4.0).
     - The centred version line, which Unit 1 added. Keep it as the last line.
- **D-02. Storage and saving.** A new `PhoneSettings` object, with prefs `phone-settings`, sits beside the unchanged `PhoneAppearance`. Every choice goes through the existing draft and Save bar, as the tab works today and as FSB's control panel saves its settings form. The actions (Unpair, Delete all recordings, Clear app memory, Reset usage metrics) run at once after a confirm dialog, and their outcome is shown. The `phone-settings` prefs file is excluded from cloud backup and device transfer, as the other app prefs are; follow what `BackupRulesTest` expects.
- **D-03. Unit 4 is in flight.** The Vault tab (quick task 261216-cvu) is being built in other worktrees. It changes `shell/ControlPanel.kt`'s tab list, moves the icon helpers into `shell/AppIcons.kt`, and adds the vault files. To keep the later rebase small:
  - put the new Settings UI in a new file, `shell/SettingsTab.kt`;
  - in `ControlPanel.kt`, change only the Settings tab's call site and remove the old settings body;
  - leave the vault's own settings (PIN, fingerprint unlock, the agent switches, groups) in the Vault tab, not here;
  - do not touch any `shell/Vault*.kt`, `vault/*` or `PinBoxes.kt`.
- **D-04. Copy.** Short, sentence case, no emoji, FSB's control-panel wording where FSB has the same setting, and phone wording otherwise. Each action's confirm states exactly what is deleted and what stays.
- **D-05. Safety.**
  - Unpair never disables the accessibility service, and never deletes the vault or the recordings.
  - Clear app memory never touches the vault, the pairing or the recordings.
  - Delete all recordings never touches the session list the agent is recording right now in a way that crashes it; research how `RecordingStore` handles a live session.
- **D-06. Tests.**
  - JUnit beside the code: `PhoneSettings` defaults and round trip, the retention and storage-limit choices reaching `RecordingStore`, reconnect off skipping the backoff in `BridgeClient`, Volume down off creating no `MediaSession`, and Price as reaching `UsageMeter`.
  - Update `PhoneDesignTest` (it pins `PhoneSettings` defaults per the approved plan), `RecordingPlayerTest` (N days), and `BackupRulesTest`.
  - Add a `node --test` only if a server file changes.
- **D-07. Docs.** Add a README paragraph listing the Settings groups. In `android/DEVICE-GAP.md`, add a dated section with the checks still to make on a phone.
- **D-08. Rules.**
  - Commit messages: `feat|fix|test|docs(quick-261216-hhy): <plain sentence>`.
  - No Co-Authored-By or any other trailer.
  - Never write the substring made of "data" followed by "Sync". No emoji. No QUERY_ALL_PACKAGES.
  - Do not touch `indicator/OverlayBadge.kt`.
  - Never `git add -A`.
  - Nothing is run on a phone, and no adb.
  - Gradle can report the test task as up to date when only files the tests read from the repo change. Use `--rerun-tasks` for any run you rely on.
- **D-09. Size.** Three self-contained tasks, each run by its own fresh executor. The research suggests the split.

## Answers to the research's open questions (orchestrator, 2026-12-16)

These answers are binding.

1. **Approval timeout.**
   - Offer 10, 15 or 20 s, and default to 20 s. The server stays unchanged.
   - This fixes a pre-existing bug. The phone's 60 s gate outlives the server's 30 s wait, so an approval given between about 30 and 60 s runs the action after the agent was already told it timed out.
   - The gate must never outlive the server's wait. Pin that with a test that reads `manual.ts`'s default and asserts every offered value is lower, with margin.
   - Record the bug, and the change from 60 s to 20 s, in the SUMMARY's "For the owner".
2. **Delete all recordings** also removes the session rows, as the per-row Delete does. It never touches the session being recorded.
3. **ML Kit notices.** Copy its third-party licences file into the app's assets, and record where it came from in the provenance notes.
4. **Connection details.**
   - Show the name the terminal lists the phone under.
   - The Unpair confirm names the terminal's `pair --phone --forget` hint, so the owner can also remove the phone on the terminal side.
5. **Price as** applies to calls from now on. The copy says "Applies to calls from now on." Past usage is not repriced.
6. **Screenshot size.**
   - 720 or 1080 means the short edge. Never upscale.
   - It applies to the agent's capture only; recording stills stay at 720 width.
   - The copy says the larger size "costs about twice the tokens on models that read high-resolution images".
7. **Licences.**
   - Add RE2/J and kotlinx-coroutines, plus the indirect AndroidX and Play Services libraries.
   - Name kotpass's bundled libraries: Bouncy Castle, Apache Commons Lang 3, with its NOTICE, and Kotlin Xml Builder.
   - A test checks that the list matches `build.gradle.kts`.
8. **Wording with Reconnect off.**
   - "Disconnected" in the header and the notification.
   - On Overview, "Reconnect automatically is off" and a "Reconnect" button.
9. **Font Awesome credit.**
   - The licence list includes the Font Awesome vault glyph entry only when `res/drawable/ic_vault.xml` exists. The test asserts exactly that, so the list is right whether Unit 4 lands before or after this task.
   - This task adds no Font Awesome files.
10. **Reconnect off** applies only to retries after a drop. The first connect at service start still happens.
11. **The 2 s retry bug.** `connect()` resets the backoff on every attempt. Leave it for a separate quick task, and do not change retry timing here beyond the on/off switch. Record it in the SUMMARY.
12. **Unpair.**
    - Add a new `BridgeClient.unbind()` that keeps the client usable for the next pairing. Do not reuse `shutDown()` or `stopAgent()`.
    - Add the `LaunchedEffect(bound)` routing line in `ConsentActivity`, so Unpair lands on the pairing page.
13. **Backup.** Exclude `phone-settings` from cloud backup and device transfer even though the other plain settings files are not excluded. The app has backup turned off anyway.
14. **Size.** Follow the research's split into three tasks:
    1. the store and plumbing, with tests;
    2. the Settings tab UI;
    3. licences and docs.

    Each task is run by its own fresh executor.

## Amendments after the plan check (orchestrator, 2026-12-16)

These are binding.

15. **Four tasks, overriding answer 14's three.** Task 1 is split as the checker's Q7 proposes. The tasks run in this order, in the same worktree.
    - **1a: the stores.** Steps 1 to 4 and 12. It creates the SUMMARY.
    - **1b: the rest of the plumbing.** The bridge, the gate, the screenshot, the volume holder, the service wiring and `SettingsActions`. Steps 5 to 11.
    - **2: the Settings tab.**
    - **3: licences and docs.**
16. **Unpair always lands on the pairing page.** This holds even after Rules was opened from a request, and even with FSB off in Accessibility.
    - `HandsetState` gains a one-shot `unpairs` counter, which `unpaired()` increments.
    - `ConsentActivity.Shell()` consumes it and sets `panel = false`. Use the checker's blocker 1 fix, as insertions only.
17. **Vault card and capability approvals keep their own deadlines.**
    - In the gate's `open()`, `use_payment_method` and `invoke_capability` prompts get a fixed own deadline of 40 s. Their own 40 s and 35 s timers then close them first, both under their server waits, so an unanswered card approval still ends as `vault_timed_out`, not "declined".
    - Only the other approval prompts use the Settings timeout.
    - Pin this with a `ConfirmationGateTest` case.
    - `APPROVAL_HINT` must not claim a single 30 s wait for every prompt.
18. **Provenance.** Licence-text provenance goes in a new "Licence texts in the app" section appended to `design/fsb/PROVENANCE.md`, not in a new file. The merge conflict with Unit 4's append is a keep-both. Narrow the Task 3 gate to allow that one file.
19. **Connection rows** use a private `ConnectionRow` in `SettingsTab.kt` with the monospace font. `ProductUi.kt` stays untouched, and the "Disconnected" header dot stays grey.
