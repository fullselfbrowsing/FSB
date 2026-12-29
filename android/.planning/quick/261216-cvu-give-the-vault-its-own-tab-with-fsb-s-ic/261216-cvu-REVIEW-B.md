---
phase: quick-261216-cvu (slice B: forms, credential rows, Edit, Show, groups and the index)
reviewed: 2026-12-16T19:51:09Z
depth: deep
files_reviewed: 18
files_reviewed_list:
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultEdit.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultGroups.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultIndex.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultSequence.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCards.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/AppIcons.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultCopy.kt
  - android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt
  - android/app/src/main/res/drawable/ic_eye.xml
  - android/app/src/main/res/drawable/ic_eye_off.xml
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEditTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultEntryRulesTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultGroupsTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultIndexTest.kt
  - android/app/src/test/java/com/fullselfbrowsing/phone/vault/VaultSequenceTest.kt
findings:
  critical: 1
  warning: 8
  info: 9
  total: 18
status: issues_found
---

# Quick task 261216-cvu, slice B: Code Review Report

**Reviewed:** 2026-12-16T19:51:09Z
**Depth:** deep
**Files Reviewed:** 18
**Status:** issues_found

Paths below are under `android/app/src/main/java/com/fullselfbrowsing/phone/` unless they start with `test:` (`android/app/src/test/java/com/fullselfbrowsing/phone/`) or `res/`.

## Summary

Scope: `git diff 27f507e..HEAD`, restricted to the slice B files listed in the frontmatter. Neighbouring code was read only where this slice calls into it: `VaultScreenOps`, `VaultLock.generation`, `VaultController`, `VaultFillCheck`, `ImportMerge`'s group rule, `AppAccess`, and kotpass's `modifyGroup` and `moveEntry`. FSB's `vault-page.js`, `vault-model.js` and `vault-service.js` at `83b9b3ba` were compared side by side.

These parts hold up:

- **FSB's form checks.** `loginForm` and `cardForm` follow FSB's order and copy (`CHOOSE_APP`, then cardRequired, badCardNumber, badExpiry only when the expiry changed, and badCvv).
- **needsHolder and needsExpiry.** They match `saveCardModal` exactly.
- **Blank secrets on edit.** A blank password, number or code on an edit maps to null, which keeps the saved value.
- **History.** It is pushed as `pushHistory` does it and trimmed as `trimHistory` does. `-1` keeps every copy, and `0` keeps none.
- **Forbidden modifiers.** Neither `modifyEntry` nor `removeGroup` is used.
- **The index.** It never holds a password, number, CVV, notes or billing value. `total` counts the Recycle Bin, and an index from before this change is rebuilt once.
- **Agent paths.** `list_credentials`, `list_payment_methods` and the fill re-check all apply `hidden`, `inDeniedGroup` and the app match (`VaultIndex.agentEntries`; `VaultFillCheck.kt:46`).
- **The root exception.** `GroupTicks`, `inDeniedGroup` and FSB's `groupPicker` agree on it.
- **Project rules.** The slice holds no emoji, no forbidden service-type word and no all-packages permission. It uses no `rememberSaveable`, `SelectionContainer`, clipboard API or Lazy list. The slice's five test classes pass (`./gradlew :app:testDebugUnitTest --rerun --tests ...`, exit 0).

The serious problems are in what reaches the screen and what persists:

- **Show's value.** It is exposed to every accessibility client, including `adb shell uiautomator dump`, which FLAG_SECURE does not stop. A source test pins that leaky form.
- **Groups agents can use.** Save replaces the whole denied set from a possibly stale index snapshot, where FSB applies a delta.
- **Group times.** Edit bumps the modification time of the parent group, and on a move of the root and the target too. That makes KeePass merges revert group renames.
- **Edit of imported entries.** Edit refuses imported entries whose unchanged fields break the phone-only length and control-character caps.

## Critical Issues

### B-CR-01: Show puts the password or card number in the accessibility tree, readable by any accessibility client and by `uiautomator dump`

**File:** `shell/VaultCards.kt:291` (pinned by `test:shell/VaultTabSourceTest.kt:140`)

**Issue:** The revealed value is drawn as `Text(value, fontFamily = mono, fontSize = 16.sp)`. A plain Compose `Text` exports its string as the node's `text` semantics. Compose builds that accessibility tree whenever any accessibility service is on, and FSB's own service is always on.

FLAG_SECURE blocks screenshots, recording and casting. It does not block `AccessibilityNodeInfo` reads. For 10 s, each of these can read the plain password or card number:

- every other enabled accessibility service (a third-party automation app or OEM assistant services);
- `UiAutomation` clients. On the owner's phone, which is paired over Wireless debugging, a process on the paired Mac can run `adb shell uiautomator dump` and read it. That process could be a coding agent with shell access.

The bridge's `confirmation_pending` gate (`deviceUiVisible()`) protects only FSB's own MCP path. The brief for this slice says the value must never reach semantics or accessibility text, so this is a violation of a stated security property.

The source test makes it worse: it asserts the exact leaky call text, so it would fail a correct fix.

**Fix:** Keep the value out of semantics. Re-pin the test on the semantics clearing rather than on the bare `Text`.

```kotlin
if (value != null) Text(
    value,
    Modifier.clearAndSetSemantics { contentDescription = VaultCopy.VALUE_SHOWN }, // e.g. "Shown for 10 seconds"
    fontFamily = mono,
    fontSize = 16.sp,
)
```

Screen-reader users then cannot hear the value. If the owner wants TalkBack to speak it, that is an explicit owner decision to record. It is not the default.

## Warnings

### B-WR-01: The eye toggle in the forms exposes the typed password, number and CVV to semantics, and enables Copy and Cut

**File:** `shell/VaultForms.kt:276-302` (line 293)

**Issue:** `SecretField` uses `VisualTransformation.None` when the eye is on. Two things follow:

- The field's `editableText` semantics then carry the plain typed secret. B-CR-01's exposure applies to it: other accessibility services and `uiautomator dump`.
- Compose's text toolbar disables Copy and Cut only while the transformation is `PasswordVisualTransformation`. With the eye on, a long-press offers Copy, and the secret lands on the system clipboard. The hard rules say no password, card number or code goes to the clipboard. Clipboard managers and the IME's clipboard strip can then read it.

The build's deprecation warnings on `PasswordVisualTransformation` and `VisualTransformation` point to the same fix.

**Fix:** Move the three secret fields to the state-based secure field. It sets password semantics and never offers Copy or Cut, in either obfuscation mode.

```kotlin
val state = rememberTextFieldState()
OutlinedSecureTextField(state, label = { Text(label) },
    textObfuscationMode = if (visible) TextObfuscationMode.Visible else TextObfuscationMode.RevealLastTyped,
    keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = false))
```

Clear the state with `state.clearText()` where the code now assigns `""`.

### B-WR-02: Groups agents can use replaces the whole denied set from the index snapshot, so a denied group missing from a stale index is reopened to agents

**File:** `shell/VaultCards.kt:324, 374-381`; `vault/VaultStore.kt:200-212`

**Issue:** The screen builds its ticks from `status.groups` (the plaintext index) and `status.denied`, both read when the status loaded. Save stores `GroupTicks.deniedFrom(groups, on)`, and `setDenied` writes exactly that set. Any stored denied id that is not in the screen's `groups` is silently dropped.

FSB does the opposite on purpose. `setAgentGroups` applies only the changed choices to the stored set inside the operation: "Groups not named keep their setting" (`vault-service.js` 2086-2099). FSB also reads the tree from the opened database, not from a cache.

The phone's index can lag the file. `VaultSequence.run` commits an import's choices before the index, and "An index that did not commit is stale" (`VaultSequence.kt:164-172`). So a failed index commit after an import leaves a newly denied group G in prefs but missing from `status.groups`. The owner opens Groups, changes any tick, and saves. G is then removed from the denied set. On the next rebuild, G's entries appear in `list_credentials` and `list_payment_methods` and can be filled.

The same overwrite happens for anything committed between the status load and Save.

**Fix:** Store a delta, computed on the vault thread against the current stored set.

```kotlin
fun setDenied(context: Context, shown: Set<String>, deniedShown: Set<String>, done: (Boolean) -> Unit) {
    executor.execute {
        val next = ((denied(app) - shown) + deniedShown).filter(GROUP_ID::matches).sorted()
        ...
    }
}
// GroupsScreen: setDenied(context, groups.map { it.id }.toSet(), GroupTicks.deniedFrom(groups, on)) { ... }
```

Add a JVM test: a stored id absent from `groups` survives a Save.

### B-WR-03: Edit and move bump group modification times, so KeePass merges revert group renames

**File:** `vault/VaultEdit.kt:188-193`

**Issue:** kotpass's private `Group.modifyGroup` stamps `lastModificationTime = now` on the group it rewrites. `moveEntry` calls `modifyParentGroup`, which stamps the root, and then `modifyGroup(target)`. So an edit stamps the parent, and a move stamps the root and the target as well.

The comment says this is "harmless: KeePassXC merges a group's data by that time, and the group's data is unchanged". That is the problem, not the reason it is safe. Both KeePassXC's `Merger::resolveGroupConflict` and this app's own `ImportMerge` (`vault/VaultImport.kt:1088`, `modTime(from) > modTime(found.group)`) copy a group's name, notes and icon from whichever side has the newer group time. A concrete case:

1. The owner exports from the phone.
2. The owner renames "Work" to "Job" in KeePassXC.
3. The owner edits any login in that group on the phone.
4. The owner merges the next phone export into KeePassXC.

The phone's "Work" is now newer, and the rename is reverted. Importing the KeePassXC file into the phone (Merge) loses the rename the same way.

FSB never touches group times on an entry edit; kdbxweb only edits the entry.

**Fix:** Replace the entry without restamping groups. `modifyContent` does not touch times. Do the same for the move: remove the entry from its parent, append it to the target, and set only the entry's `locationChanged` and `previousParentGroup`.

```kotlin
var next = db.modifyContent { copy(group = replaceEntry(group, uuid, updated)) }  // iterative, keeps every Group.times
```

Add a VaultEditTest assertion that the parent's and the root's `times` are unchanged after an edit and after a move. The same stamping exists in 4ct's `createWith`, which is outside this diff but worth the same fix.

### B-WR-04: Edit refuses imported entries whose unchanged fields exceed the phone-only caps

**File:** `vault/VaultStore.kt:467-469` (login), `vault/VaultStore.kt:554-556` (card)

**Issue:** On an edit, the form is pre-filled from the draft. `clean()` is then applied to every field, including the ones the edit will not send:

- the login's untouched `title` (at most 200 characters, no control characters) and `username` (at most 320);
- the card's nickname and all eight text fields (at most 200, no control characters).

Imported entries can exceed these: a KeePassXC address line with a newline, a long title, a tab in a username. FSB has no such caps; SUMMARY deviation 7 added them. So every edit of such an entry is refused with "FSB could not save that. Nothing changed." That includes edits that only change the password, the expiry or the group, and it comes after the owner already paid one biometric to open the form. VaultEntryRulesTest only tests new entries against the caps.

**Fix:** Check the caps only on values that will be written, which are the non-null fields of the built input.

```kotlin
val input = /* build as now */
val sent = listOfNotNull(input.title, input.username) // card: nickname, cardholderName, billing...
if (sent.any { !clean(it, cap) } || (input.password?.let { !clean(it, MAX_PASSWORD_LENGTH) } == true)) return Refused(NOT_SAVED)
```

Add tests: an edit of a draft whose untouched address holds "\n", and of one with a 300-character title, passes.

### B-WR-05: A shown value outlives its row: switching the Logins or Cards chip, or searching, hides it, and coming back re-displays it with no prompt

**File:** `shell/VaultCards.kt:123-132, 214-219`

**Issue:** `shown` is held by `EntryList`, not by the row. It is cleared only when the whole list leaves composition, on a lock, after 10 s, or on another Show, Edit or Delete. The owner can Show a password, tap "Cards" or type a search that filters the row out, then come back within the 10 s: the password is drawn again. The brief requires the value to be dropped when the row leaves composition.

**Fix:** Clear it whenever its row is not drawn.

```kotlin
LaunchedEffect(kind, query) { shown = null }
LaunchedEffect(visible) { if (shown != null && visible.none { it.id == shown?.first }) shown = null }
```

The other way is to hold the value in a `remember` inside `EntryRow`, with a `DisposableEffect` that clears it on dispose.

### B-WR-06: The month select cannot be cleared, so one stray tap blocks the edit of an imported card with no expiry

**File:** `shell/VaultForms.kt:445-458`

**Issue:** FSB's month select has `<option value="">Month</option>` (control_panel.html, the payment modal). The phone's DropdownMenu lists only 01 to 12. On an imported card with no expiry, picking any month turns on `needsExpiry` (`month.isNotEmpty()`). The save then demands a year and a future expiry (cardRequired or badExpiry), and the owner cannot return to "no expiry". The only way out is Cancel, which loses every other change. Opening Edit again costs another biometric.

**Fix:** Add FSB's empty choice.

```kotlin
DropdownMenuItem(text = { Text(VaultCopy.MONTH_PLACEHOLDER) }, onClick = { open = false; select("") })
```

### B-WR-07: A blanked billing field stored under an alias is not cleared, and fills keep typing it

**File:** `vault/VaultModel.kt:171` (`BILLING_POSTAL_CODE` aliases) and `vault/VaultModel.kt:625-629` (`setOrDelete`), reached from `vault/VaultStore.kt` `cardForm` edit branch

**Issue:** The draft reads each billing value with `firstText(aliases)`. For example, a card from an older FSB stores the postal code as `BillingZIP`. When the owner blanks that field, `cardForm` sends `postalCode = ""`, and `writeCard` deletes only the canonical `BillingPostalCode`, which was never there. `BillingZIP` survives. The next draft shows the postal code again, and `VaultModel.cardValue(view, BillingPostalCode)` still returns it, so an agent's fill still types the postal code the owner removed. FSB's writer has the same gap (parity), but the brief requires that "a blanked billing field is cleared".

**Fix:** When a plain card field is blanked, delete every alias for it.

```kotlin
if (value != null) fields = if (jsTrim(value).isEmpty()) fields - aliasesOf(name) else setOrDelete(fields, name, value, false)
```

Add a VaultEditTest that a `BillingZIP` card loses its postal code when the edit sends "".

### B-WR-08: Tests that pass without proving what they claim

**File:** `test:shell/VaultTabSourceTest.kt:119-157`; `test:vault/VaultIndexTest.kt:20-37, 292`; `test:vault/VaultEditTest.kt`; `test:vault/VaultEntryRulesTest.kt`

**Issue:**

- **Source greps instead of behaviour.** `theDeniedGroupsAreStoredOnTheVaultThreadWithinTheirCap` and `showDisplaysOneValueForTenSecondsAndDropsItOnLeaveOrLock` only grep the source text. Neither checks that an invalid id is dropped, that more than `MAX_DENIED` writes nothing, or that the value really clears. One grep pins the leaky `Text(value, fontFamily = mono` (B-CR-01).
- **The index secret scan misses the new JSON.** `theIndexHoldsNoSecretFromTheKeePassXcFixture` builds its index with `keepassxcIndex()`, which passes no `groups`. The new `groups` JSON and the top-level keys are therefore never scanned.
- **Missing cases.** No test asserts that group times are unchanged by an edit (B-WR-03). None covers an edit of an entry whose untouched field breaks a cap (B-WR-04), a Groups save that keeps denied ids it does not show (B-WR-02), or alias clearing (B-WR-07).

**Fix:**

- Extract the pure part of `setDenied` (`deniedJson(current, shown, deniedShown): String?`) and test it with `MemoryPrefs`.
- Build the secret-scan index with `VaultIndex.groupsOf(db)`, and assert the top-level key set.
- Add the missing behavioural cases above.
- Replace the `Text(value, ...` grep with one for `clearAndSetSemantics` on the shown value.

## Info

### B-IN-01: `loadVaultStatus` reads the index twice

**File:** `shell/VaultTab.kt:108-109`

**Issue:** `entries` comes from one read, and `groups` and `total` from a second. A commit between the two mixes snapshots. For example, the Groups screen or the form's group select can come from a newer index than the list. The plan and SUMMARY say "from the same index read".

**Fix:** `val index = VaultStore.index(context); val entries = index.ownerEntries()`.

### B-IN-02: The live brand badge detects only complete numbers

**File:** `shell/VaultForms.kt:192`

**Issue:** `VaultModel.detectBrand` matches full-length patterns. FSB's form uses the prefix-based `brandOf` (`vault-page.js` about line 1965: `^4` is visa, `^(5[1-5]|2[2-7])` is mastercard, and so on). The badge therefore reads "Unknown" until the last digit, while the help line says "Card brand is detected automatically as you type."

**Fix:** Port FSB's prefix `brandOf` for the badge only.

### B-IN-03: The vault package depends on the UI copy object

**File:** `vault/VaultStore.kt:13`

**Issue:** `VaultEntryRules` (in `vault/`, which describes itself as pure model code) imports `shell.VaultCopy`. That inverts the layering, and the rules cannot be reused without the UI strings. This is SUMMARY deviation 6.

**Fix:** Return a refusal enum such as `Refused(Reason.CardRequired)`, and map it to `VaultCopy` in the shell.

### B-IN-04: An untitled login shows a blank title and an empty-quoted delete confirm

**File:** `shell/VaultCards.kt:263, 228`

**Issue:** An imported login with no Title renders an empty bold line and a "?" tile, and the confirm reads `Delete saved credential for ""?`. FSB falls back to the domain.

**Fix:** Fall back to the first app's label, then the username, then `VaultCopy.UNTITLED`.

### B-IN-05: Clearing a login's title on edit stores the package name, where a new login stores the app's label

**File:** `vault/VaultStore.kt:481` with `vault/VaultModel.kt:649-653`

**Issue:** An edit sends `title = ""`, and `writeLogin` then falls back to `appsOf(...).first()`, a package name such as "com.example.mail". A new login falls back to the app's label.

**Fix:** Give the edit path the same label fallback.

### B-IN-06: Edit always sends a group and never sees a move as a conflict

**File:** `shell/VaultTab.kt:986, 994`; `vault/VaultEdit.kt:173-178`

**Issue:** The form passes the draft's `groupId` even when it was not touched. `edit` compares it with the entry's current parent, and the conflict check reads only `lastModificationTime`. Neither `moveEntry` nor ImportMerge's moves change that time. A move made after the draft was read is therefore silently reverted by the next save.

The current UI closes the form before an import opens, so this cannot be reached today, but the contract of `VaultOps.edit` is unsafe.

**Fix:** Send `groupId.takeIf { it != draft.groupId }`. In `edit`, treat `found` with a parent other than the draft's group as a Conflict, or compare `locationChanged` as well.

### B-IN-07: The group select labels an unknown group "Not in a group"

**File:** `shell/VaultForms.kt:422-423`

**Issue:** When the draft's `groupId` is missing from a stale index, the button reads `VaultCopy.TOP_LEVEL`, although the entry sits in a named group. Saving keeps the entry where it is, so only the label is wrong.

**Fix:** Fall back to `VaultCopy.UNNAMED_GROUP`, or to the draft's group path, when `selected` is not null and is not found.

### B-IN-08: No re-entrancy guard on operations

**File:** `shell/VaultCards.kt:133, 151, 172`; `shell/VaultScreenOps.kt:50-60`

**Issue:** `reveal` and `edit` test `idle`, which was captured at composition, and the forms rely on the button's `enabled`. `operate` itself never refuses while `busy`. Two taps that land in the same frame start two prompts, and the second overwrites `cancel`. The likelihood is low.

**Fix:** Read `ops.busy` live in the handlers, and start `operate` with `if (busy) return done(null, ...)`.

### B-IN-09: A new card's nickname goes to the biometric prompt unguarded

**File:** `shell/VaultTab.kt:974`

**Issue:** The prompt detail is `input.nickname ?: VaultCopy.CARD`. If the owner typed the number into Nickname, it is drawn in SystemUI's biometric dialog, which is outside the tab's window. `draftOf` and the index both blank such titles with `holdsCardNumber`; this path does not.

**Fix:** `input.nickname?.takeUnless { VaultModel.holdsCardNumber(it, VaultModel.cardDigits(input.cardNumber.orEmpty())) } ?: VaultCopy.CARD`.

---

_Reviewed: 2026-12-16T19:51:09Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_

## Fixes

Applied on 2026-12-16 on branch `quick-261216-cvu`, in the worktree `/private/tmp/fsb-261216-cvu`, after `6424c86`. Every commit is `fix(quick-261216-cvu): ...` with no trailer. Slice C's files were not touched. In `VaultStore.kt` only `setDenied` and `VaultEntryRules` changed.

| Finding | Result | Commits |
|---------|--------|---------|
| B-CR-01 | Fixed | `d0eb7df` |
| B-WR-01 | Fixed | `52bb8c2` |
| B-WR-02 | Fixed | `25c0c55` |
| B-WR-03 | Fixed | `f27d81f` |
| B-WR-04 | Fixed | `2d178e0` |
| B-WR-05 | Fixed | `405d250` |
| B-WR-06 | Fixed | `94134b7` |
| B-WR-07 | Fixed | `375d060` |
| B-WR-08 | Fixed | `60ad11a`, with the tests in `25c0c55`, `f27d81f`, `2d178e0`, `375d060` and `d0eb7df` |
| B-IN-01 | Fixed (with A-CR-01) | `ac6d56b` |
| B-IN-02 | Fixed | `685712d` |
| B-IN-03 | Skipped | none |
| B-IN-04 | Fixed | `1949703` |
| B-IN-05 | Fixed | `629d42b` |
| B-IN-06 | Partly fixed | `a162911` |
| B-IN-07 | Fixed | `ebd2591` |
| B-IN-08 | Fixed (with A-IN-01) | `a494eea` |
| B-IN-09 | Fixed | `82b054e` |

### B-CR-01 (fixed, `d0eb7df`)

- The shown value is `Text(value, Modifier.clearAndSetSemantics { contentDescription = heard }, ...)`. `heard` is `VaultCopy.PASSWORD_SHOWN` ("Password shown") or `VaultCopy.CARD_NUMBER_SHOWN` ("Card number shown").
- The value no longer reaches the accessibility tree. No other accessibility service and no `uiautomator dump` can read it.
- TalkBack can no longer read a shown value aloud. That is the owner's deliberate security choice.
- The source pin on `Text(value, fontFamily = mono` was replaced by one on the semantics clearing.

### B-WR-01 (fixed, `52bb8c2`)

- **The field.** `SecretField` is always a `PasswordVisualTransformation` field, and `VisualTransformation.None` is gone. On the legacy field, bytecode shows that:
  - the semantics carry bullets;
  - Copy and Cut are guarded on every path.
- **The eye.** The eye draws the typed value on a separate line, whose only semantics are `PASSWORD_SHOWN`, `CARD_NUMBER_SHOWN` or `CODE_SHOWN`.
- **Why not the review's fix.** The state-based `OutlinedSecureTextField` was rejected. Its bytecode puts the plain text into `editableText`, and the accessibility delegate copies that to `info.text` unmasked.

### B-WR-02 (fixed, `25c0c55`)

- **The port.** `GroupTicks.choices` and `GroupTicks.withChoices` port FSB's picker `choices()` and the service's `withChoices`.
- **The screen.** Groups agents can use sends only the changed ticks.
- **The store.** `VaultStore.setDenied(context, choices)` applies them to the stored set on the vault thread through `applyDenied(prefs, choices)`. It answers Saved, TooMany or Failed, and TooMany shows `TOO_MANY_GROUPS_OFF`.
- **Tests.** `VaultDeniedSaveTest` uses MemoryPrefs to prove three things:
  - a denied group the screen did not show survives;
  - a non-hex id is never stored;
  - going past the cap writes nothing.

### B-WR-03 (fixed, `f27d81f`)

- **The helpers.** The new `GroupTree.rewrite` and `GroupTree.moveEntry` go through `modifyContent` and rebuild only the path to the changed group, without recursion.
- **What uses them.** Edit-in-place, the move, `createWith` and `saveGroup`'s root append. None of them stamps a group's time.
- **The move.** It sets only the entry's `locationChanged` and `previousParentGroup`, as kotpass's moveEntry does.
- **The test.** `VaultEditTest` asserts that the root's, the save group's and Work's times are unchanged after an edit, a move, a new login and a new card.

### B-WR-04 (fixed, `2d178e0`)

- **The rule.** On an edit, the caps apply only to the fields the edit sends. A new login or card keeps the old typed-value checks.
- **Tests.** Edits now pass for:
  - an imported login with a 300-character title and a tab in its username;
  - an imported card whose untouched address holds a newline.
- **What is still refused.** A changed field that breaks a cap.

### B-WR-05 (fixed, `405d250`)

`LaunchedEffect(visibleIds, shown)` clears the shown value whenever its row is not drawn. That covers a chip switch, a search and a shorter list.

### B-WR-06 (fixed, `94134b7`)

The month select offers FSB's empty "Month" first. A test shows that taking a stray month back saves with no expiry sent.

### B-WR-07 (fixed, `375d060`)

- `writeCard` deletes every alias of a blanked plain field. A typed value still goes under the canonical name.
- `VaultEditTest` shows that a `BillingZIP` card loses its postal code when the edit sends "".

### B-WR-08 (fixed)

- **`60ad11a`.** The index secret scan now builds with `VaultIndex.groupsOf(db)`. It asserts the top-level key set and each group's keys.
- **Missing cases.** These came with their fixes:
  - group times (`f27d81f`);
  - untouched caps (`2d178e0`);
  - the denied delta with MemoryPrefs (`25c0c55`);
  - alias clearing (`375d060`).
- **The grep.** The `Text(value, ...` grep became a `clearAndSetSemantics` pin (`d0eb7df`).

### B-IN-01 (fixed, `ac6d56b`)

`loadVaultStatus` reads the index once. `entries` and `groups` come from that one read.

### B-IN-02 (fixed, `685712d`)

`brandAsTyped` ports FSB's prefix `brandOf` for the form's badge only. What is stored is still `detectBrand`'s.

### B-IN-03 (skipped)

The fix moves `VaultEntryRules`' copy behind a refusal enum. `VaultImport.kt` also imports `VaultCopy`, and it is slice C's file. It is a layering-only refactor with no behaviour change, and it is already recorded as SUMMARY deviation 6.

### B-IN-04 (fixed, `1949703`)

- `shownTitle` falls back for an untitled login in this order:
  1. the first app's label;
  2. the username;
  3. `VaultCopy.UNTITLED`.
- A card with no title is `VaultCopy.CARD`.
- The name is used on the row, in the delete confirm, and in the Show, Edit and Delete prompts.

### B-IN-05 (fixed, `629d42b`)

A title cleared on edit takes a label, as a new login's does: the picked app's label, or the label of the first app the entry keeps. Control characters are dropped from the label. With no label, "" leaves the fallback to the writer, as before.

### B-IN-06 (partly fixed, `a162911`)

**Fixed.**
- The edit forms send `groupId?.takeIf { it != draft.groupId }`, so an untouched select never moves an entry back.
- `VaultEditTest` shows that a move made since the draft survives an edit.

**Not done.** The `expectedGroupId` conflict check. It would change `VaultOps.edit`'s signature in `VaultStore.kt`, outside the parts of that file this pass was cleared to change. The path is unreachable today, because the form closes before an import opens.

### B-IN-07 (fixed, `ebd2591`)

`groupSelectLabel` labels a group the index does not list as "Unnamed group", not "Not in a group".

### B-IN-08 (fixed, `a494eea`)

- `operate` refuses while `busy`.
- The card handlers read `ops.busy` live.

### B-IN-09 (fixed, `82b054e`)

A new card's prompt detail drops a nickname that `holdsCardNumber` flags, and uses `VaultCopy.CARD` instead.

### Final test run

`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug --rerun-tasks` gave BUILD SUCCESSFUL in 34 s, with the forbidden scan clean (12 needles).
- **Unit tests.** 882 tests in 91 classes: 0 failures, 0 errors, 1 skipped. The baseline before these fixes was 849 tests, 0 failures, 1 skipped.
- **APK.** `app-debug.apk` was built.

Nothing was run on a phone, and adb was not used.
