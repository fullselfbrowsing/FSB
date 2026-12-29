---
quick_id: 261216-pn4
status: complete
verification: human_needed
date: 2026-12-16
subsystem: android-safety
tags: [app-access, rules, approval-sheet, permission-controller, package-installer, sensitive-apps, copy, docs]
commits: [20bede0, f93582b, 572a06b, 95e15e5, 854b8a0]
---

# Quick task 261216-pn4: every app Auto out of the box, with no blocked apps

## For the owner

- The approval sheet now covers both system screens (A-03). Every tap the agent makes in the permission dialog or the package installer asks first, whatever the button says. Snapshots, screenshots, scrolls and Back do not. A key press there also asks, so an agent should leave with `back`.
- A coordinate tap on a permission or installer window that is not the app in front, in split screen or a pop-up window, is refused as `system_screen_not_in_front`, a new code with words. A sheet there could never run.
- The suffix rule covers an OEM permission or installer screen whose package does not end in `.permissioncontroller` or `.packageinstaller` only through the label rules.
- A `cdpScrollAt` whose start lands on a permission or installer window that is not the app in front is not refused by the executor's new check (scrolls are never held there), but the gesture sink's backstop still refuses that start point, so the scroll is not performed. This fails closed, as the old `no_go` refusal at the same spot did. To be noted in Task 4's DEVICE-GAP section.
- Saved logins (A-01): a banking app can hold a login, and an app set to Off or Ask still can, as before. Fills there are still refused with `app_off` or `app_ask`.
- A mode stored before this update is kept. If you once tapped Off on Gmail while it showed Off by default, it stays Off. This could not be checked on the phone.
- For about the first moment after the service starts, before the access store loads, an app you set to Off answers as Auto. Plain Off apps already did this (RESEARCH Pitfall 2).
- The Rules tab now shows Permission controller and Package installer as ordinary switchable rows, Auto by default, with no Blocked badge. A choice on either row writes both package names of that screen (the `com.google.android.*` and `com.android.*` variants), and the row shows the mode of the name installed on the phone, then a stored one, then Auto. An OEM screen known by another name is not switchable from these rows, although every touch on it still asks first through the suffix rule.
- So the app can tell which of those four names is installed, the manifest gained four explicit `<package>` entries in `<queries>`. It still has no permission that sees every package.
- Sensitive is now a badge only: banking, wallet and payment apps and the ten named apps (Gmail, Messages, Authenticator and the rest). The two system screens are no longer on that list.
- Overview's "Kept from the agent" now says "Nothing, out of the box. Only the apps you set to Off or Ask under Rules."
- The agent's result words and the phone prompt no longer mention a blocked app (Task 4). The screenshot, screen-read and recording refusals name an app set to Off or Ask (or Off, where only Off refuses); the capability and vault words drop the blocked app as a cause. The `no_go` words stay word for word for old records, and the server's phone prompt now says "A confirmation, a pause, or an app the owner set to Off or Ask ends that attempt."
- The pairing facts, the Stopped page (its list of reasons FSB stops on its own lost "a blocked app comes to the front"), the playback slate ("an app you set to Off or Ask was in front") and the help comments around FSB's own camera and notification asks now say what the code does. Both asks still refuse agent requests while they are open.
- `android/DEVICE-GAP.md` has a new dated 261216-pn4 section with ten device checks, none run. Check 4 covers the run after you approve: the tap must reach the permission dialog or installer, not end as `confirmation_target_changed`. The section also records that a `cdpScrollAt` starting on a permission or installer window that is not in front is not performed.
- In the same file, 261216-600's checks 10 (Gmail at its default Off stops the agent) and 11 (the two system screens show as Blocked) are marked superseded, and 261216-cvu's check 14 is marked changed: a banking app now appears in the vault's app picker, and an app set to Off or Ask still does.
- The one known limit, that an app set to Off or Ask can still show its notifications to the agent in the notification shade, is stated once, in the README's Safety section. DEVICE-GAP check 10 points to it.

## Task 1

The approval-sheet net for the two system screens, added before they open (A-03). No access answer changed: at this commit both screens still answer `no_go` in production, so the net is in place before Task 2 opens them.

Base: `B=e65dc51`, the commit this branch started from. The branch was not rebased; HEAD before Task 1's commit was the plan commit `7776cf3` on top of `e65dc51`.

Commit:
- `20bede0` feat(quick-261216-pn4): ask the owner before any agent touch on the permission screen or package installer, and refuse a coordinate touch on one that is not in front

Files:
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/EffectClassifier.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ActionExecutor.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` (only `platformSink.pointRefused`)
- `android/app/src/test/java/com/fullselfbrowsing/phone/SystemScreenWiringTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/safety/EffectClassifierTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/AppAccessActionsTest.kt`

Public names as committed:
- `EffectClassifier.systemScreen(packageName: String?): Effect?`: lowercases the name; `PermissionGrant` for a name ending in `.permissioncontroller`, `Install` for one ending in `.packageinstaller`, else null (and null for null).
- `SafetySupervisor`: private `screenEffect(action: PhoneAction): Effect?`, which returns `EffectClassifier.systemScreen(action.packageName)` only when `action.frameType == "mcp:execute-action"`, the tool is mutating, it does not only leave, and it is not in the private companion set `SCREEN_QUIET` (`capture_screenshot`, `focus`, `selectTextRange`, `scroll`, `scrollToTop`, `scrollToBottom`, `scrollToElement`, `cdpScrollAt`). The effect chain in `decide` and in `effectName` is `action.effect ?: screenEffect(action) ?: EffectClassifier.classify(...)`. A screen-derived `Install` has the details "Allow this install, update or uninstall?"; `PermissionGrant` keeps "Allow this permission change?"; `action.confirmationDetails` still wins. Both `no_go` branches and the Off and Ask refusal are unchanged and still ahead of the effect.
- `ActionExecutor`: private `systemScreenBehind(tool: String, raw: String, active: String?): Boolean`. In `run`, inside the `whileConnected` lambda (now labelled `connected@`) and before `supervisor.decide`, a phone that is neither locked nor unpaired answers `ActionResult(success = false, errorCode = "system_screen_not_in_front", tool = tool)` without calling `decide`. `pointRefusal` is unchanged.
- `PhoneAccessibilityService.platformSink.pointRefused`: `ShownWindows.at(shownWindows(), x, y)?.pkg?.let { AppAccess.answer(it) != null || (EffectClassifier.systemScreen(it) != null && it != foregroundInfo().packageName) } == true`.
- `ResultWords`: new entry `"system_screen_not_in_front" to Words(...)` directly after `app_ask`; no other line changed, and the `no_go` entry is untouched.
- New tests: `EffectClassifierTest.systemScreenNamesBothScreensByTheirSuffix`; `SafetySupervisorTest.aTouchInEitherSystemScreenAsksTheOwner`, `readsScrollsAndLeavingAreNotHeldInASystemScreen`, `onlyAnExecutedActionIsHeldInASystemScreen`, `anApprovedSystemScreenTouchRunsOnce`; `AppAccessActionsTest.aTouchOnASystemScreenThatIsNotInFrontIsRefused` (plus the harness's bottom-left permission-controller window); `SystemScreenWiringTest` (3 source pins).

Checks (from the XML files in `android/app/build/test-results/testDebugUnitTest`, full `--rerun-tasks` run):
- 101 suites, 1028 tests, 0 failures, 0 errors, 1 skipped.
- Task 1's classes: `SystemScreenWiringTest` 3, `EffectClassifierTest` 2, `SafetySupervisorTest` 18, `AppAccessActionsTest` 14, `ResultWordsTest` 13; no failures.
- `:app:assembleDebug` built.
- Server: `node --import tsx --test test/*.test.ts` 461 tests, 461 pass (including `phone-refusal-words`, which reads `ResultWords.kt`); `npx tsc --noEmit -p .` clean.
- Task 1's full `<automated>` verify line passed (exit 0), after the commit and with this SUMMARY in place.
- Self-check passed: commit `20bede0` exists, and every file listed above exists.

Deviations:
- `return@whileConnected` was not used for the early answer inside the `whileConnected { ... }` lambda; the lambda carries an explicit label, `connected@`, and returns with `return@connected`. `whileConnected` is a function-typed parameter, and an explicit label avoids relying on an implicit label for it. Behaviour is as the plan describes.
- None of the verify gates contradicted the plan's action.

## Task 2

Every app Auto, Off and Ask only refuse, and no app stops the agent (D-01, D-03, D-05, D-06 as amended by A-01, D-09 as amended by A-04, D-10's model cases, A-05, A-06). Base is still `B=e65dc51`; the branch was not rebased.

Commit:
- `f93582b` feat(quick-261216-pn4): make every app Auto out of the box, so Off and Ask only refuse and no app coming to the front stops the agent

Files:
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/AppAccess.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SafetySupervisor.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` (only `client.onRefusal`, the window-state block, the `diagnostics` comment and `dispatchObservation`)
- `android/app/src/test/java/com/fullselfbrowsing/phone/AppAccessStopsTest.kt` (new)
- `android/app/src/test/java/com/fullselfbrowsing/phone/safety/AppAccessTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/safety/SafetySupervisorTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/safety/AccessSitesTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/AppAccessActionsTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/AdaptedToolsTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/ActionReviewTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/PerceptionTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/act/ResultWordsTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/project/ProjectorReviewTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEntryRulesTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/NotificationAskTest.kt`

Public names as committed:
- `AppAccess` KDoc rewritten: 600 gave each app a mode, pn4 made every app Auto out of the box; Off is `app_off` and Ask is `app_ask` for every app, sensitive or not, and neither stops the agent; `no_go` is no longer produced; the default covers launcher apps only, and the two system screens are Auto unless the owner sets them, with every agent touch there asking first through `EffectClassifier.systemScreen`. It names neither the old list object nor the old word for the two screens.
- `AppAccess.NO_GO`, `APP_OFF`, `APP_ASK`, `ACCESS_CODES` unchanged; `NO_GO` has a one-line KDoc saying why it is kept (A-05). `consentFor(NO_GO) == "blocked"` kept.
- `AppAccess.modeOf(pkg, policy, launchable)`: the stored mode, else the default for a launchable app, else Auto. The sensitive-list arm is gone.
- `AppAccess.refusal(pkg, policy, launchable)`: `Mode.Off -> APP_OFF`; the system-screen `NO_GO` line is gone.
- `AppAccess.hidden(pkg) = answer(pkg) == APP_OFF`.
- `AppAccessStore.setMode`: false only for an invalid package or this app. `readPolicy` reads back a mode for any valid package (D-01, never migrated).
- `AppAccess.locked()`, `AppAccess.sensitive()` and `NoGoList.kt` are unchanged, as the plan says; their only remaining callers are the badge and the Rules tab, which Task 3 rewrites. Nothing on the access-answer path calls them.
- `SafetySupervisor`: the `access` KDoc is "The app's access answer: app_off, app_ask, or null for Auto. Any code is a plain refusal; none stops the agent."; both `no_go` branches are gone; `approvedPackage`, `approvedCode` and `code` kept. `screenEffect` untouched.
- `PhoneAccessibilityService`: `client.onRefusal` stops only for `code == "locked" || code == "pairing_lost" || code == "advanced_protection"`; the window-state block keeps only `val pkg` and `badge.suppress(...)`; the `diagnostics` comment says "the owner's modes"; `dispatchObservation` is `if (locked() || bridge.dropped)` with `locked() -> "The phone was locked."` and `else -> "The pairing connection was lost."`, and `val answer = AppAccess.answer(pkg)` kept. Both permission-ask flags and `deviceUiVisible()` are byte-identical; the touch block is untouched.
- New and renamed tests: `AppAccessTest.theTwoSystemScreensArePlainAutoRows`, `sensitiveAppsAreAutoOutOfTheBoxAndOffIsAPlainRefusal`, `aModeStoredBeforeThisTaskIsKept`, `withNoStoreEveryAppIsAuto`, `hiddenCoversOffOnly`; `SafetySupervisorTest.outOfTheBoxNoAppIsRefusedOrStopsTheAgent`, `theAgentCanLeaveAnOffOrAskApp`, `aSensitiveAppOrASystemScreenSetToOffIsAPlainRefusal`, `anyAccessCodeIsAPlainRefusal`, `anOffAppThroughTheInstalledStoreNeverStopsTheAgent`; `AppAccessActionsTest.aTouchOnASystemScreenInFrontAsksTheOwner`; `AccessSitesTest.anInvokeAnswersTheTargetsMode`, `theVaultAnswersTheAppsMode`, `appAccessNeverRefusesASave`; `AdaptedToolsTest.navigateRefusesAnOffAppAndCloseTabGoesHome`; `AppAccessStopsTest` (5 source pins: `aWindowComingToTheFrontOnlySuppressesTheBadge`, `aRefusalStopsTheAgentOnlyForTheThreeStopCodes`, `theServiceNoLongerStopsForABlockedApp`, `theSupervisorHasNoNoGoBranch`, `appAccessNeverAnswersNoGo`).

Checks (from the XML files in `android/app/build/test-results/testDebugUnitTest`, full `--rerun-tasks` run inside the verify line):
- 102 suites, 1037 tests, 0 failures, 0 errors, 1 skipped.
- Task 2's classes: `AppAccessStopsTest` 5, `AppAccessTest` 31, `SafetySupervisorTest` 20, `AccessSitesTest` 5, `AppAccessActionsTest` 15, `AdaptedToolsTest` 5, `ActionReviewTest` 10, `PerceptionTest` 7, `ResultWordsTest` 13, `ProjectorTest` 4, `ProjectorReviewTest` 11, `VaultEntryRulesTest` 17, `NotificationAskTest` 8; no failures.
- `:app:assembleDebug` built.
- Server tests were not rerun: no server test reads a file this task changed (the only Kotlin file the server tests read is `ResultWords.kt`, untouched here).
- Task 2's full `<automated>` verify line passed (exit 0), after the commit and with this SUMMARY in place.
- Self-check passed: commit `f93582b` exists, and every file listed above exists.

Between commits:
- At this commit the Rules tab still draws the permission controller and the package installer as Blocked rows that cannot be switched (`RulesCopy.badge`, `ControlPanel.kt` through `AppAccess.locked`), while both answer Auto, so the Rules tab is wrong about them until Task 3 replaces those rows. The sheet from Task 1 already holds every touch there.
- Sensitive apps still show their badge; it no longer means anything but a hint.

Deviations:
- `NotificationAskTest`: besides the two comments the plan names (:26 and :151-152), the comment in `theSettingsAskIsMarkedOpenBeforeItStartsAndFallsBackToTheSystemPage` that said "the exemption covers it before it can show" now says "the service refuses agent requests before it can show". It is a comment only, in a file this task owns, and the exemption it named is gone.
- `AppAccessStopsTest` pins a little more than the plan lists: the `onRefusal` block holds the exact three-code condition and one `stopAgent(`, and the `refusal` body holds `Mode.Off -> APP_OFF`. Additive.
- `AppAccessStore.readPolicy` has a one-line comment saying a stored mode is read back as it was, never migrated.
- None of the verify gates contradicted the plan's action.

## Task 3

The Sensitive badge list, the Rules tab's system rows, and the dead `no_go` checks (D-02 as amended by A-02, D-04, D-06's code as amended by A-01, D-07, D-08's Overview summary). No server file changed. Base is still `B=e65dc51`; the branch was not rebased.

Commit:
- `572a06b` feat(quick-261216-pn4): make Sensitive a badge list only, give the Rules tab switchable rows for the permission controller and package installer, and drop the dead no_go checks

Files:
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/NoGoList.kt` renamed (`git mv`) to `android/app/src/main/java/com/fullselfbrowsing/phone/safety/SensitiveApps.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/safety/AppAccess.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityController.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/capability/CapabilityCatalog.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt` (only `appAllowed` and the `AppAccess` import)
- `android/app/src/main/java/com/fullselfbrowsing/phone/project/ShownWindows.kt` (one KDoc phrase)
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/RulesCopy.kt`
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ControlPanel.kt`
- `android/app/src/main/AndroidManifest.xml`
- `android/app/src/test/java/com/fullselfbrowsing/phone/shell/RulesCopyTest.kt`
- `android/app/src/test/java/com/fullselfbrowsing/phone/PackageVisibilityTest.kt`

Public names as committed:
- `object SensitiveApps` (KDoc: "The apps the Rules tab marks Sensitive: a hint only (quick task 261216-pn4). Each follows its mode like any other app."): `internal val nameFragments` (bank, wallet, payment), `internal val exact` (the ten named apps; the four system-screen names are gone), `fun matches(packageName: String): Boolean` (an exact name, or a fragment in the lowercased name). `systemSuffixes`, `locked` and `refuses` are gone.
- `AppAccess.sensitive(pkg: String): Boolean = SensitiveApps.matches(pkg)`, with the KDoc the plan gives. `AppAccess.locked` is deleted. Nothing under `android/app/src` names `NoGoList` or calls `AppAccess.locked`.
- `CapabilityController.handle`: the search no longer refuses a `no_go` origin. `prepare`: the source check is `source.packageName == service.packageName || source.windowId == 0`.
- `CapabilityCatalog.shortcuts`: `if (!packageNamePattern.matches(service) || service == context.packageName) return emptyList()`. `CapabilityCatalog.targetRefusal(definition) = AppAccess.answerTarget(definition.service)`, with the KDoc "Why the agent may not reach [definition]'s app: app_off or app_ask, or null when it may." `unavailableCode` kept.
- `VaultEntryRules.appAllowed(app) = VaultModel.PACKAGE.matches(app) && app != WindowFilter.OWN_PACKAGE` (A-01); the `AppAccess` import is gone. Nothing else in `VaultStore.kt` changed.
- `RulesCopy`:
  - `data class SystemRow(val label: String, val packages: List<String>)`;
  - `val systemRows`: `SystemRow("Permission controller", listOf("com.google.android.permissioncontroller", "com.android.permissioncontroller"))` and `SystemRow("Package installer", listOf("com.google.android.packageinstaller", "com.android.packageinstaller"))`;
  - `const val SYSTEM_HINT = "Android's own screen, with no app icon. Every tap the agent makes here waits for your approval on the phone."` (written as two concatenated literals to keep the line short; same value);
  - `fun systemMode(row: SystemRow, policy: AppAccess.Policy, installed: Set<String>): AppAccess.Mode`: the first name both installed and stored, else the first stored name, else the row's first name, through `AppAccess.modeOf(pick, policy, launchable = false)`;
  - `DEFAULT_HINT` = "Apps marked Sensitive, such as banking, email and password managers, follow this default like any other app. Set one to Off or Ask below to keep it from the agent.";
  - `badge(pkg) = if (AppAccess.sensitive(pkg)) "Sensitive" else null`;
  - `BLOCKED_HINT` and `lockedRows` are deleted.
- `ControlPanel.kt`:
  - `blockedSummary` = "Nothing, out of the box. Only the apps you set to Off or Ask under Rules." (name, `internal const val` and the `"Kept from the agent" to blockedSummary` line unchanged);
  - `RulesLoaded`: `installedSystem`, a `produceState(emptySet<String>())` that keeps the `systemRows` names for which `getApplicationInfo(pkg, 0)` succeeds inside `runCatching`, on `Dispatchers.IO`; `labels` (still `remember(rows)`) also maps each system row's packages to its label;
  - the Apps panel draws each `RulesCopy.systemRows` row (filtered by `query.trim()` on the label) as `AccessRow(null, row.label, null, warning, RulesCopy.SYSTEM_HINT, RulesCopy.systemMode(row, policy, installedSystem).name)`, whose select runs `row.packages.forEach { access.setMode(it, AppAccess.Mode.valueOf(mode)) }`, then `revision++`; `val danger` is gone;
  - app rows call `AccessRow(icons[row.pkg], row.label, badge, warning, null, AppAccess.modeOf(row.pkg, policy).name)`;
  - `AccessRow` has no `locked` parameter, no `alpha` and no `enabled = !locked`. The "Always asks you" fact, j18's region, Settings and the Save bar are untouched.
- `AndroidManifest.xml`: four `<package android:name="..." />` lines right after `com.android.settings`, in `systemRows` order. Nothing else.
- Tests: `RulesCopyTest.badgesNameOnlyTheSensitiveApps`, `theSystemRowsNameBothPackagesOfEachScreen`, `theRulesTabNamesNoBlockedApp` (new, reads `ControlPanel.kt` through `fsb.repo.root`); `theCopyIsPlainSentencesWithNoEmoji` and `theConsentFactsDescribePerAppAccess` updated as the plan says; `PackageVisibilityTest.theTwoSystemScreensAreVisibleByName` (builds the all-packages permission name from three pieces).

Checks (from the XML files in `android/app/build/test-results/testDebugUnitTest`, full `--rerun-tasks` run inside the verify line):
- 102 suites, 1039 tests, 0 failures, 0 errors, 1 skipped (Task 2 left 1037; Task 3 adds 2 test methods).
- Task 3's classes: `RulesCopyTest` 12, `PackageVisibilityTest` 4; no failures. Neighbours that pin the touched files still pass: `AppAccessTest` 31, `AccessSitesTest` 5, `VaultEntryRulesTest` 17, `ConsentShellTest` 12, `ShellScreenTest` 17, `RulesLoadTest` 4, `AppAccessStopsTest` 5, `SystemScreenWiringTest` 3.
- `:app:assembleDebug` built; the build's forbidden scan reported "forbidden scan clean (12 needles)". No new compiler warning in a file this task touched.
- Server tests were not rerun: no server file changed, and no server test reads a file this task changed (the only Kotlin file they read is `ResultWords.kt`, untouched here).
- Task 3's full `<automated>` verify line passed (exit 0), after the commit and with this SUMMARY in place.
- Self-check passed: commit `572a06b` exists, `SensitiveApps.kt` exists, `NoGoList.kt` does not, and every other file listed above exists.

Between commits:
- At this commit the owner-facing copy outside the Rules tab and Overview (the pairing consent facts, the Stopped page, the playback slate, the result words and the server's phone prompt) still names blocked apps. Task 4 rewrites those.

Deviations:
- `CapabilityController.prepare` and `CapabilityCatalog.shortcuts`: after the plan's term was dropped, each condition was folded onto one line (`if (source.packageName == service.packageName || source.windowId == 0) {` and `if (!packageNamePattern.matches(service) || service == context.packageName) return emptyList()`). Same logic; no test pins the old layout.
- `RulesCopy.SYSTEM_HINT` and `DEFAULT_HINT` are written as two concatenated string literals so the lines stay near the file's width. Each value is exactly the plan's sentence.
- `RulesCopy.systemRows`' `labels` merge in `RulesLoaded` puts the system rows' labels after the launcher rows' (`rows ... associate ... + systemRows ...`), so a system screen always shows its row label even if a phone ever gave it a launcher entry.
- `RulesCopyTest.theSystemRowsNameBothPackagesOfEachScreen` checks a little more than the plan lists: the installer row is Auto out of the box, both-Off holds with an installed name, and a single stored name is read whatever is installed. Additive.
- None of the verify gates contradicted the plan's action.

## Task 4

Every word: the owner's copy, the agent's words, the phone prompt, and dated notes in the docs and DEVICE-GAP (D-08 but the Overview summary, D-09's help comments as amended by A-04, D-11, A-01's DEVICE-GAP note). Base is still `B=e65dc51`; the branch was not rebased.

Commits:
- `95e15e5` docs(quick-261216-pn4): note in the README, docs, DEVICE-GAP, REQUIREMENTS and PROJECT that every app is Auto out of the box and nothing is blocked, with dated notes and ten device checks still to make
- `854b8a0` feat(quick-261216-pn4): say in the pairing facts, the Stopped page, the playback slate, the agent's result words and the phone prompt that nothing is kept from the agent until the owner sets an app to Off or Ask

Files:
- docs commit: `README.md`, `docs/phone-capabilities.md`, `docs/android-distribution.md`, `android/DEVICE-GAP.md`, `.planning/REQUIREMENTS.md`, `.planning/PROJECT.md` (the only `.planning` files committed by this task)
- feat commit:
  - `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt`
  - `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt`
  - `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PairScanActivity.kt`
  - `android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt`
  - `android/app/src/main/java/com/fullselfbrowsing/phone/shell/PlaybackCopy.kt`
  - `android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt`
  - `vendor/fsb/mcp/src/phone/phone-prompts.ts`
  - `vendor/fsb/mcp/test/phone-surface.test.ts`
  - `android/app/src/test/java/com/fullselfbrowsing/phone/shell/RecordingPlayerTest.kt`
  - `android/app/src/test/java/com/fullselfbrowsing/phone/shell/ConsentShellTest.kt`

What changed, as committed:
- `ConsentCopy.allowedPackages` = "Apps set to Auto under Rules, which is every app until you change it. Nothing is kept from the agent until you set an app to Off or Ask." (two concatenated literals, same value).
- `ConsentActivity`: the Stopped page lists four reasons, in their old order, without "a blocked app comes to the front". The help comments of `AskForNotificationsOnce`, `askForNotificationsFromSettings` and `awaitingNotificationPermission` no longer claim the dialog stops the agent or that an exemption covers the permission controller; they keep that agent requests are refused while FSB's own ask shows. No code changed.
- `PairScanActivity.awaitingCameraPermission`'s help comment keeps only that agent requests are refused while it is set. No code changed.
- `NotificationAsk`: the object's and `askFromSettings`' help comments say the permission dialog belongs to the permission controller, which since 261216-pn4 is an ordinary app for the agent that no longer stops it; the pairing page still asks only while the service is off and the Settings switch may ask with it on; while FSB's own ask is open the service counts a device screen as visible and refuses agent requests, as for the camera ask; the ask is open from the launch until its answer and for `OPEN_MS` at most. `due`'s service-off guard is unchanged (A-04).
- `PlaybackCopy.slate(BLOCKED_APP)` = "an app you set to Off or Ask was in front". `RecordingTimeline.BLOCKED_APP = "blocked_app"` is unchanged.
- `ResultWords`, sentences edited in place only, no line added, moved or reordered:
  - `capture_refused`: "an app set to Off or Ask";
  - `observation_unavailable` and `recording_unavailable`: "an app set to Off is in front" and "leave any app set to Off";
  - `capability_unavailable`: "the FSB app is in front";
  - `vault_unavailable`: "the phone is locked, or the agent is off or disconnected." The "unlock" step stays.
  - The `no_go` entry and Task 1's `system_screen_not_in_front` entry are byte-identical. "blocked app" now appears once in the file, in the `no_go` words.
- `PHONE_PROMPT_TEXT`'s second sentence = "A confirmation, a pause, or an app the owner set to Off or Ask ends that attempt."
- README: the "Your rules for each app" bullet keeps its first sentences and the Ask, Grant and log sentences. The two old sentences are replaced, and the bullet ends with "(Changed on 2026-12-16, quick task 261216-pn4: those apps used to start Off and stop the agent when they came to the front, and the two system screens were always blocked.)". It names the notification shade once, the only place in README that does. :225, :269, :305 and the lines after :308 are untouched.
- `.planning/REQUIREMENTS.md`: four `  - 2026-12-16 note (quick 261216-pn4): ...` sub-bullets, under TS-SCREENSHOT, TS-NOGO, TS-SELF-DISABLE and TOOL-A11. No requirement line edited; RD-VAULT, TOOL-A24 and the :241 row untouched.
- `.planning/PROJECT.md`: one parenthetical dated note at the end of :23 and one at the end of :64. No Key Decisions row.
- `docs/phone-capabilities.md`: the slate reason reads "an app you set to Off or Ask in front", followed by "(Before 2026-12-16 and quick task 261216-pn4 this reason named a blocked app; no app is blocked now.)".
- `docs/android-distribution.md`: "or while an app you set to Off is in front. While one set to Ask is in front it is listed without that app's name" (checked against `diagnostics()` in the service, which blanks the foreground app's name for an Ask app), and "Since 2026-12-16 (quick task 261216-pn4) no app in front stops the agent; before, a blocked app did."
- `android/DEVICE-GAP.md`: 261216-600 checks 10 and 11 end with "Superseded on 2026-12-16 by quick task 261216-pn4: ...", 261216-cvu check 14 ends with "Changed on 2026-12-16 by quick task 261216-pn4: ...", and a new end-of-file paragraph ("On 2026-12-16, quick task 261216-pn4 made every app Auto out of the box ...") with ten checks, none run. The paragraph records the `system_screen_not_in_front` refusal and that a `cdpScrollAt` starting on a system screen that is not in front is not performed (the sink's backstop refuses its start point). Check 4 covers the run after approval and names `confirmation_target_changed` (`PhoneAccessibilityService.kt:470-476`, still the right lines). Only three existing lines changed, each by an appended sentence.
- Tests: `RecordingPlayerTest.eachSlateNamesItsReason` pins the new slate; `ConsentShellTest.theBlockedSummarysLabelPromisesOnlyWhatTheRulesDo` keeps every assertion and adds the README, `allowedPackages`, Stopped-page and `NotificationAsk.kt` pins the plan lists; `phone-surface.test.ts` has a new test, "the phone prompt names no blocked app, only the owner's Off or Ask" (no "no-go", no "blocked", has "Off or Ask").

Checks (from the XML files in `android/app/build/test-results/testDebugUnitTest`, full `--rerun-tasks` run inside the verify line):
- 102 suites, 1039 tests, 0 failures, 0 errors, 1 skipped (Task 4 added assertions to existing methods, no new Kotlin test method).
- Task 4's classes: `ConsentShellTest` 12, `RecordingPlayerTest` 9; neighbours that read the touched files: `ResultWordsTest` 13, `RulesCopyTest` 12, `NotificationAskTest` 8, `ShellScreenTest` 17, `PairCopyTest` 3; no failures.
- `:app:assembleDebug` built; "forbidden scan clean (12 needles)".
- Server: `node --import tsx --test test/*.test.ts` 462 tests, 462 pass (Task 1 had 461; the new prompt test is the one more), including `phone-refusal-words`, which reads `ResultWords.kt`; `npx tsc --noEmit -p .` clean.
- Task 4's full `<automated>` verify line passed (exit 0), after both commits and with this SUMMARY in place.
- Self-check passed: commits `95e15e5` and `854b8a0` exist, and every file listed above exists.

Deviations:
- Commit order: the docs commit comes before the feat commit. ConsentShellTest's new README pins (no "always blocked" sentence, exactly one "shade" line) would fail at a feat commit made before the README changed, and no commit may hold a failing test. At the docs commit the code is Task 3's, and the only tests that read these docs are ConsentShellTest's old README pins (both still hold) and `install-phone.test.ts`, which compares DEVICE-GAP's bytes before and after a run and not its content.
- `vault_unavailable`: deleting ", or a blocked app is in front" alone left "the phone is locked, the agent is off or disconnected."; an "or" was added ("the phone is locked, or the agent is off or disconnected.") so the list reads as a sentence. Still an in-place edit of the same line.
- `ConsentShellTest.cameraSettingsAreOpenedUnderTheSamePermissionFlagAsThePrompt`: its comment said the permission controller "would otherwise stop the agent"; it now says agent requests are refused while it shows. Comment only, in a file this task owns.
- The DEVICE-GAP paragraph does not restate the shade limit; check 10 names it and points to the README, so the limit is stated once, in README.
- None of the verify gates contradicted the plan's action.

## Overall status

Complete. All four tasks are committed on `quick-261216-pn4` (`20bede0`, `f93582b`, `572a06b`, `95e15e5`, `854b8a0`), each green on its own, with no trailer on any commit. Device verification is still needed: DEVICE-GAP's ten 261216-pn4 checks were not run, since no phone, emulator or `adb` was used. This SUMMARY, the PLAN and STATE are left uncommitted for the orchestrator.

## Review fixes

Both deep-review slices were fixed on 2026-12-17, in 16 commits from `854b8a0` to `22d65a5`. Each finding, its commit and the change are in `261216-pn4-REVIEW-FIX.md`. Slice A had 2 critical, 2 warning and 4 info findings; slice B had 4 warning and 8 info findings. 19 are fixed, 1 is recorded and none was skipped.

Commits:
- `95e0526` A-CR-02 (and part of A-IN-01): a touch lands on the permission screen or package installer only while the action the owner approved there is dispatched, whichever window is in front.
- `d78f5b8` A-CR-01 (and part of A-IN-01): a `cdpScrollAt` on such a screen asks the owner when the screen is in front, and is refused `system_screen_not_in_front` when it is not.
- `8bf63ef` A-IN-04: no leave tool is held on such a screen, whatever its ref, and neither is a key press of Back, Home or Recents; opening the installer raises no sheet. A key that can press a control, and an unknown tool, are still held.
- `2481372` A-WR-01: a ref on such a screen that is not in front is refused before any sheet opens, in the bridge and the executor.
- `72dfe3a` A-WR-02: a trigger stops at its next evaluation once its app is set to Off or Ask, with `stopped_reason` and a note.
- `0bbd4d3` A-IN-01: a weak string pin and a redundant assertion are dropped.
- `6c8f92d` A-IN-02: CapabilityController notes the code it already has.
- `cd4b3b2` B-WR-01, B-IN-03, B-IN-08: a system row shows what the phone applies to the name it has, and is drawn only once those names are read.
- `b0f6983` B-WR-03, B-IN-02, B-IN-06, B-IN-08: the Rules copy and the README say the system rows stay Auto whatever the default, the sheet is promised only while a row is Auto, and the badge list is described as it is.
- `d110068` B-WR-02: the `blocked_app` slate names an app set to Off or Ask, the recent apps screen, or a window the phone could not read.
- `e3fd29a` B-IN-01: the Overview summary and the pairing facts mention a default set to Off or Ask.
- `1f05e09` B-IN-07: four result words name every real cause.
- `4889234` B-IN-04, B-IN-08: the notes say "every tap", two note sentences are no longer ambiguous, and the window-state pin is stronger. This commit includes `.planning/PROJECT.md` and `.planning/REQUIREMENTS.md`, as Task 4 did.
- `850c343` B-WR-04, B-IN-05, and checks for the slice A fixes: dated continuation lines on 261216-9nc check 11, the Blocked-badge bullet and the IN-64 item; precise checks 1, 2, 4, 5 and 6; new checks 11 to 17.
- `00a58f8` B-IN-04: the `AppAccess` help says "every tap".
- `22d65a5`: two long lines added above are re-wrapped.

What changed for the owner:
- On the permission screen or the package installer, a coordinate scroll now asks first, like a tap.
- A touch meant for another app can no longer land there.
- A tap on such a screen that is not in front is refused at once, with no sheet that could never run.
- Back, Home, Recents and opening the installer no longer ask.
- A list scroll there moves the list with its own scroll action and never swipes over a button.
- A trigger stops once its app is set to Off or Ask.
- The Rules tab and the README say the two system rows stay Auto whatever the default.

Known limits, recorded rather than fixed:
- A-IN-03. An OEM-named permission screen or installer, such as `com.samsung.android.packageinstaller`, `com.samsung.android.permissioncontroller` or `com.miui.packageinstaller`, is covered by the approval sheet's suffix rule, but it cannot be set Off or Ask from the Rules rows. Those rows write only the `com.android.*` and `com.google.android.*` names. On a phone that has neither name, the row's choice has no effect, and the row shows the stored mode only when the stored names agree. DEVICE-GAP check 2 gives the owner's `adb shell pm list packages | grep -E 'permissioncontroller|packageinstaller'` to record which names the S24 Ultra has. A screen without either suffix, such as `com.lbe.security.miui`, falls back to the label rules.
- A-IN-02, VaultController half. The dead `no_go` handling in `VaultController` (`:54`, `:366-374`) is left for Unit B's landing.

Choices made where the review decisions left room (detailed in REVIEW-FIX):
- The list scrolls are not held. They sit in a separate `SCREEN_SCROLLS` set, and the sink refuses their swipe.
- A-WR-01 refuses only an action the screen rule would hold.
- Recents is let through with Back and Home.
- Two installed system names that disagree show the more open mode.

Checks after all fixes:
- `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` exited 0, with 104 suites, 1052 tests, 0 failures, 0 errors and 1 skipped. `app-debug.apk` was built, and the forbidden scan was clean.
- `node --import tsx --test test/*.test.ts` gave 462 tests, 462 passed. `npx tsc --noEmit -p .` was clean.
- The diff adds no forbidden literal and no emoji, and no commit has a trailer.
- The Unit B regions, `OverlayBadge.kt`, `ShownWindowsTest.kt` and `RulesLoadTest.kt` are untouched, and the D-05 stops are unchanged.
- DEVICE-GAP's 261216-pn4 section now has 17 checks, none run on a phone.

### Round 2

The re-review (`261216-pn4-REVIEW-2.md`) found 1 critical, 2 warning and 3 info findings in the round-1 commits. They were handled on 2026-12-17 in 5 commits, from `22d65a5` to `d9e90a4`, with no trailer. 3 are fixed and 3 are recorded, as the coordinator decided. Details are in `261216-pn4-REVIEW-FIX.md`, under "Round 2".

Commits:
- `d06ab7f` WR-01: the gesture sink checks a touch's start point again once the pill has stood aside, and sends nothing after a stop during that wait.
- `9cf63f4` CR-01: a touch on a window the phone cannot read yet waits briefly, up to the same 0.3 s used for the window in front, and is then refused. An app in front that cannot be read is never passed as FSB's own. A coordinate point there, or a touch with no ref of its own on such an app, is refused `system_screen_not_in_front`, whose words now name a window the phone could not read yet. A ref's fallback tap or a scroll's swipe refused by the sink answers `not-ready`.
- `4e15195` WR-02: a system row under Rules is hidden when the phone has neither of its names, rather than showing a stored Off or Ask that its own screen does not answer.
- `8aba6a4`: DEVICE-GAP checks 18 to 20 cover CR-01 and WR-01. Check 16 says that `navigate` to the installer answers `not-ready` on a phone (IN-02).
- `d9e90a4`: a held action's time budget counts the new window waits, including a drag's start and end.

What changed for the owner:
- A permission dialog or installer that has just opened, and whose content the phone cannot read yet, gets no agent tap until it can be read. Then it raises the approval sheet like any tap there.
- A dialog that appears while the pill steps aside gets no tap.
- On a phone whose permission screen or installer has the maker's own name, that row is not shown under Rules. The screen itself still asks for approval on every tap.

Recorded rather than fixed:
- IN-02. On a phone, `navigate` to `app://com.google.android.packageinstaller` answers `not-ready`. The installer has no launcher entry, so nothing opens. This is harmless: no sheet opens and nothing is touched. Commit `8bf63ef`'s message, "open the installer", overstated it, and history is left unrewritten. Check 16 and the test's comment now say so.
- IN-03, a known limit that predates pn4. A sheet that `navigate` or `open_tab` opens for an effect, such as an `app://` name or a web address with an effect word, can never run. The held run needs the target app already in front, or, for a web address, a null package that the foreground never has. So the owner's Allow ends as `confirmation_target_changed`. It is left for a follow-up.
- IN-01, for the j18 landing. The conflicts are the same two the re-review found: `dispatchObservation` and the DEVICE-GAP appends. Two j18 pins need pn4's text: `ProtectedSessionWiringTest.kt:31` and `:39`. This round's sink re-check sits after `hold()`, beside j18's `beforeGesture()`, and merges cleanly. A refused gesture in a protected session answers `not-ready` and does not end the session.

Checks after round 2:
- `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` exited 0, with 104 suites, 1060 tests, 0 failures, 0 errors and 1 skipped. `app-debug.apk` was built, and the forbidden scan was clean.
- `node --import tsx --test test/*.test.ts` gave 462 tests, 462 passed. `npx tsc --noEmit -p .` was clean.
- No added forbidden literal and no emoji, and no commit has a trailer. The Unit B regions, `OverlayBadge.kt`, `ShownWindowsTest.kt` and `RulesLoadTest.kt` are untouched, and so are the D-05 stops.
- DEVICE-GAP's 261216-pn4 section now has 20 checks, none run on a phone.

### Round 3

The final re-review (`261216-pn4-REVIEW-3.md`) found 0 critical, 1 warning and 5 info findings in round 2. They were handled on 2026-12-17 in 6 commits, from `d9e90a4` to `2b61176`, with no trailer. 5 are fixed and 1 is recorded. Details are in `261216-pn4-REVIEW-FIX.md`, under "Round 3".

Commits:
- `77c15f8` WR-01: a touch reads the stop generation before its first window check, which may wait. It reads the generation again, and checks FSB's own screens, after the last check, just before the send. The check after the pill's wait reads the windows once with no wait, and refuses an unreadable window.
- `8a97a32` IN-02: only a stroke's start waits for its window, and the window in front is waited for once a call. A held action's time budget counts 3 waits, down from 5.
- `e800687` IN-01: the executor waits for an unreadable point before its system-screen check reads it. DEVICE-GAP check 18 now also accepts `not-ready`.
- `f6552df` IN-04: the `system_screen_not_in_front` next step tells the agent to wait, read the screen again and ask the user, rather than rely on the snapshot naming the app.
- `8f5edc4` IN-05: the Rules intro names the two system screens "where this phone has them". A known limit is recorded in the KDoc and on DEVICE-GAP check 2.
- `2b61176`: DEVICE-GAP check 21. A touch or a Kill switch press during a window wait sends no swipe.

What changed for the owner:
- Touching the screen, pressing the Kill switch, pausing or unpairing while the agent waits for a window to be readable now always stops the touch it was about to send.
- An agent tap no longer waits twice for the same window, so a held action has a little more room before it counts as late.
- The Rules intro no longer names rows the phone does not show.

Known limits, recorded rather than fixed:
- IN-03, a window the phone has not listed yet. The input system and the accessibility window list update separately. A permission dialog that already takes touches, but is not yet in the window list, is invisible to every window check, so a touch can reach it with no sheet. How long that gap lasts on the S24 Ultra is unknown. DEVICE-GAP check 18 asks for the time between the two calls if a permission is ever granted with no sheet.
- IN-03, a double tap's second tap. The sink checks one point once, then sends both taps 140 ms apart. The second touch-down goes to whatever window is under the point at that moment.
- IN-05, a row name that is installed while its screen runs under another name. The row shows that name's mode, which the screen itself does not answer. The approval sheet still covers the screen by the ending of its name. DEVICE-GAP check 2 says how to spot such a phone. No code change, as decided.
- For the j18 landing: `PlatformGestureSink.dispatch` now conflicts in one hunk. Keep j18's `if (!beforeGesture()) return false` and drop `val seen = generation`, which is now a parameter. The other conflicts and the two j18 pins are as recorded in round 2.

Checks after round 3:
- `./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` exited 0, with 104 suites, 1062 tests, 0 failures, 0 errors and 1 skipped. `app-debug.apk` was built, and the forbidden scan was clean.
- The server tests ended at 462 tests, 462 passed. `npx tsc --noEmit -p .` was clean.
  - The first full run had one timing failure in `phone-relay.test.ts`, whose code this task never touches.
  - That file alone passed 45 of 45, and a second full run passed all 462.
- No added forbidden literal and no emoji, and no commit has a trailer. The Unit B regions, `OverlayBadge.kt`, `ShownWindowsTest.kt` and `RulesLoadTest.kt` are untouched, and so are the D-05 stops.
- DEVICE-GAP's 261216-pn4 section now has 21 checks, none run on a phone.
