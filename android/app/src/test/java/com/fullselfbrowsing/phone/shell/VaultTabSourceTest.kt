package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.IndexGroup
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultLock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Vault tab's wiring, read from the sources: the fourth tab and the Overview row that opens it, the capture
 * block and the surface count while it shows, the lock on leaving the app, VaultActivity's one remaining mode, the
 * 6-digit PIN (amendment 17), the optional fingerprint unlock (amendment 18), and the names a vault screen and the
 * PIN lock may never use.
 */
class VaultTabSourceTest {
    private val root = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun theVaultIsTheFourthTabAndTheOverviewRowOpensIt() {
        val panel = source("shell/ControlPanel.kt")
        for (expression in listOf(
            "listOf(\"Overview\", \"Sessions\", \"Rules\", \"Vault\", \"Settings\")",
            "listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_vault, R.drawable.ic_settings)",
            "\"Vault\" -> VaultTab(",
            "val openVault = { tab = \"Vault\" }",
            "Secondary(OverviewCopy.SAVED_LOGINS, onClick = openVault)",
        )) assertTrue(expression, panel.contains(expression))
        assertFalse(panel.contains("vault: () -> Unit"))
        // Before the Settings branch, which is the else.
        val branches = panel.substringAfter("when (tab) {")
        assertTrue(branches.indexOf("\"Vault\" -> VaultTab(") in 0 until branches.indexOf("else -> {"))
    }

    @Test fun noVaultScreenKeepsCopiesOrLogsAndTheLockLogsNothing() {
        val screens = File(repo(), "$root/shell").listFiles { file ->
            file.name.endsWith(".kt") && (file.name.startsWith("Vault") || file.name == "PinBoxes.kt")
        }!!.toList()
        val names = screens.map { it.name }.toSet()
        assertTrue("$names", names.containsAll(listOf("VaultTab.kt", "VaultScreenOps.kt", "VaultCopy.kt", "VaultSurface.kt",
            "VaultActivity.kt", "PinBoxes.kt", "VaultForms.kt", "VaultCards.kt")))
        val logging = listOf("Log.", "println", "printStackTrace", "AuditLog")
        for (file in screens) {
            val text = file.readText()
            for (name in listOf("rememberSaveable", "SelectionContainer", "Clipboard", "SecureOff", "LazyColumn") + logging) {
                assertFalse("${file.name} names $name", text.contains(name))
            }
        }
        val lock = source("vault/VaultLock.kt")
        for (name in logging) assertFalse("VaultLock.kt names $name", lock.contains(name))
    }

    @Test fun theTabBlocksCaptureCountsAsASurfaceAndClosesItsOperationsWhenItLocks() {
        val tab = source("shell/VaultTab.kt")
        for (expression in listOf(
            "DisposableEffect(",
            "addFlags(WindowManager.LayoutParams.FLAG_SECURE)",
            "clearFlags(WindowManager.LayoutParams.FLAG_SECURE)",
            "VaultSurface.enter()",
            "VaultSurface.leave()",
            "VaultLock.state.collectAsState()",
            "remember(activity, unlocked) { VaultScreenOps(activity) }",
            "ops.close()",
        )) assertTrue(expression, tab.contains(expression))
        // The flag is lifted on dispose, in the same effect that set it.
        val secure = tab.substringAfter("addFlags(WindowManager.LayoutParams.FLAG_SECURE)").substringBefore("\n    }\n")
        assertTrue(secure.contains("onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }"))
        val surface = tab.substringAfter("var counted = false").substringBefore("\n    }\n")
        assertTrue(surface.contains("Lifecycle.Event.ON_START && !counted"))
        assertTrue(surface.contains("Lifecycle.Event.ON_STOP && counted"))
        assertTrue(surface.contains("if (counted) VaultSurface.leave()"))
        assertTrue(tab.contains("DisposableEffect(ops) { onDispose { ops.close() } }"))
    }

    @Test fun vaultActivityKeepsOnlyItsAuthorizationMode() {
        val activity = source("shell/VaultActivity.kt")
        for (expression in listOf("if (authorizationId == null) { finish(); return }", "AUTH_ID", "VaultSurface.enter()",
            "VaultSurface.leave()")) {
            assertTrue(expression, activity.contains(expression))
        }
        for (gone in listOf("VaultSettings", "OutlinedTextField", "moveLegacy", "startNewVault", "visibleScreens")) {
            assertFalse(gone, activity.contains(gone))
        }
        // It closes before any content is set.
        val create = activity.substringAfter("override fun onCreate(").substringBefore("\n    }\n")
        assertTrue(create.indexOf("if (authorizationId == null) { finish(); return }") in 0 until create.indexOf("setContent"))
    }

    @Test fun leavingTheAppLocksTheTabButARotationDoesNot() {
        val consent = source("shell/ConsentActivity.kt")
        val stop = consent.substringAfter("override fun onStop() {").substringBefore("\n    }\n")
        assertTrue(stop.contains("if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())"))
        assertTrue(stop.indexOf("VaultLock.leave(") < stop.indexOf("super.onStop()"))
        val start = consent.substringAfter("override fun onStart() {").substringBefore("\n    }\n")
        assertTrue(start.contains("VaultLock.cameBack(SystemClock.elapsedRealtime())"))
        assertTrue(consent.contains("ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus)"))
    }

    @Test fun thePinLockNeverTouchesAKeyAndTheVaultNeverTouchesTheLock() {
        val lock = source("vault/VaultLock.kt")
        for (name in listOf("Cipher", "KeyStore", "SecretKeySpec", "VaultKeyWrap", "operationCipher", "VaultStore",
            "KeyGenParameterSpec", "VaultTabKey", "BiometricPrompt", "authenticateVault")) {
            assertFalse("VaultLock.kt names $name", lock.contains(name))
        }
        for (expression in listOf("MessageDigest.isEqual", "clearPassword()", "commit()", "Intent.ACTION_SCREEN_OFF",
            "RECEIVER_NOT_EXPORTED", "\"PBKDF2WithHmacSHA256\"", "\"fsb-vault-lock\"")) {
            assertTrue(expression, lock.contains(expression))
        }
        // The counted try is on disk before the derivation runs.
        val verify = lock.substringAfter("fun verify(pin: CharArray): PinResult {").substringBefore("\n    }\n")
        assertTrue(verify.indexOf(".putInt(FAILURES, counted)") in 0 until verify.indexOf("derive(pin, salt, count)"))
        for (name in listOf("VaultStore.kt", "VaultSequence.kt", "VaultFile.kt", "VaultKeyWrap.kt", "VaultController.kt")) {
            assertFalse("$name names VaultLock", source("vault/$name").contains("VaultLock"))
        }
    }

    @Test fun theDeniedGroupsAreStoredOnTheVaultThreadWithinTheirCap() {
        val store = source("vault/VaultStore.kt")
        val set = store.substringAfter("fun setDenied(").substringBefore("\n    }\n")
        for (expression in listOf("executor.execute", "GROUP_ID::matches", "MAX_DENIED", "VaultIndex.DENIED", ".commit()",
            "main.post { done(saved) }")) {
            assertTrue(expression, set.contains(expression))
        }
    }

    @Test fun showDisplaysOneValueForTenSecondsAndDropsItOnLeaveOrLock() {
        val cards = source("shell/VaultCards.kt")
        for (expression in listOf(
            "var shown by remember { mutableStateOf<Pair<String, String>?>(null) }",
            "delay(10_000)",
            "LaunchedEffect(lock) { if (lock != LockState.Unlocked) shown = null }",
            "DisposableEffect(Unit) { onDispose { shown = null } }",
            "ops.closed || VaultLock.generation != generation || VaultLock.state.value != LockState.Unlocked -> Unit",
            "VaultOps.reveal(entry.id)",
            "VaultOps.draft(entry.id)",
            "VaultOps.delete(doomed.id)",
            "ops.afterPromptCloses",
            "Text(value, fontFamily = mono",
            "EntryIcon(icon, title)",
            "GroupTicks.reachableAll(",
            "GroupTicks.deniedFrom(",
            "GroupTicks.ticksOf(",
            "VaultStore.setDenied(",
            "VaultStore.MAX_DENIED",
            "VaultModel.inDeniedGroup(entry.groupIds, denied)",
        )) assertTrue(expression, cards.contains(expression))
        // Reads only: Show and Edit's first prompt never write the file.
        assertTrue(cards.contains("\"shown\", write = false"))
        assertTrue(cards.contains("\"opened\", write = false"))
        // One row composable draws logins and cards alike, so both get the icon or letter tile.
        assertTrue(Regex("EntryIcon\\(").findAll(cards).count() == 1)
        assertFalse(cards.contains("kind == VaultKind.Login) EntryIcon"))
        // The value is never put where it outlives the row.
        for (name in listOf("prefs", "putString", "Intent(", "SharedPreferences")) assertFalse(name, cards.contains(name))
    }

    @Test fun theIconHelpersLiveInAppIconsAndTheTabWiresTheFormsAndGroups() {
        val panel = source("shell/ControlPanel.kt")
        val icons = source("shell/AppIcons.kt")
        for (name in listOf("fun loadIcons(", "fun AppIcon(", "const val APP_ROWS")) {
            assertFalse("ControlPanel declares $name", panel.contains(name))
            assertTrue("AppIcons declares $name", icons.contains(name))
        }
        assertTrue(icons.contains("internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)"))
        assertTrue(icons.contains("internal fun EntryIcon(icon: ImageBitmap?, letter: String)"))
        assertTrue(panel.contains("loadIcons(context, shown.map { it.pkg }, icons)"))
        val tab = source("shell/VaultTab.kt")
        for (expression in listOf("EntryList(", "LoginForm(", "CardForm(", "GroupsScreen(", "Secondary(VaultCopy.GROUPS)",
            "VaultOps.edit(draft.id, ok.value, null, groupId, draft.modified)",
            "VaultOps.edit(draft.id, null, ok.value, groupId, draft.modified)",
            "VaultOps.addLogin(input, groupId)", "VaultOps.addCard(input, groupId)", "groups = index.groups")) {
            assertTrue(expression, tab.contains(expression))
        }
        // The list, forms and groups screen are plain state: the mode is not saved with the screen.
        assertTrue(tab.contains("var mode by remember { mutableStateOf<EntryMode>(EntryMode.List) }"))
        val forms = source("shell/VaultForms.kt")
        for (expression in listOf("PasswordVisualTransformation()", "KeyboardType.NumberPassword", "autoCorrectEnabled = false",
            "VaultEntryRules.loginForm(", "VaultEntryRules.cardForm(", "AppCatalog().query(", "VaultEntryRules.appAllowed(",
            "VaultModel.detectBrand(number)", "DropdownMenu(", "onDispose {")) {
            assertTrue(expression, forms.contains(expression))
        }
    }

    @Test fun rowsSayFsbsWordsAndSearchTitlesUsernamesAndApps() {
        assertEquals("•••• 4242 · Exp 08/2029", VaultCopy.cardLine("4242", "08/2029"))
        assertEquals("•••• 4242", VaultCopy.cardLine("4242", ""))
        assertEquals("Exp 08/2029", VaultCopy.cardLine("", "08/2029"))
        assertEquals("", VaultCopy.cardLine("", ""))
        assertEquals("Visa", brandLabel("visa"))
        assertEquals("American Express", brandLabel("amex"))
        assertEquals("Unknown", brandLabel("unknown"))
        assertEquals("Unknown", brandLabel("nonsense"))
        val group = IndexGroup("a".repeat(32), "", "r".repeat(32), 1, binned = false, save = false, entries = 2)
        assertEquals("Not in a group", groupName(group.copy(name = "Root"), root = true))
        assertEquals("Unnamed group", groupName(group, root = false))
        assertEquals("Work", groupName(group.copy(name = "Work"), root = false))
        assertEquals("Entries: 2", VaultCopy.groupEntries(2))

        val entry = IndexEntry(id = "1", apps = listOf("com.example.mail"), kind = VaultKind.Login, title = "Work mail",
            username = "ada@example.com", group = "", groupId = "r", groupIds = listOf("r"), hidden = false)
        val labels = mapOf("com.example.mail" to "Mail")
        for (query in listOf("", "  ", "work", "ADA@", "mail", "Mail")) assertTrue(query, entryMatches(entry, labels, query))
        assertFalse(entryMatches(entry, labels, "bank"))
        // A package with no label is searched by its package.
        assertTrue(entryMatches(entry, emptyMap(), "example.mail"))
        assertFalse(entryMatches(entry, labels, "example.mail"))
    }

    @Test fun thePinIsSixDigitsWithNoLengthToChoose() {
        val shell = File(repo(), "$root/shell")
        val screens = shell.listFiles { file ->
            file.name.endsWith(".kt") && (file.name.startsWith("Vault") || file.name == "PinBoxes.kt")
        }!!.toList()
        for (file in screens) {
            val text = file.readText()
            for (name in listOf("EIGHT_DIGITS", "CHOOSE_LENGTH", "SIX_DIGITS", "6 or 8", "LengthChoice", "LENGTHS", "8 digits")) {
                assertFalse("${file.name} names $name", text.contains(name))
            }
        }
        // Every row of boxes anywhere in the app is six: each call passes VaultLock.LENGTH.
        val calls = shell.listFiles { file -> file.name.endsWith(".kt") }!!
            .flatMap { file -> Regex("(?<!fun )PinBoxes\\(([^)]*)\\)").findAll(file.readText()).map { file.name to it.groupValues[1] }.toList() }
        assertTrue("$calls", calls.isNotEmpty())
        for ((name, arguments) in calls) assertTrue("$name: $arguments", arguments.contains("VaultLock.LENGTH"))
        val tab = source("shell/VaultTab.kt")
        val change = tab.substringAfter("private fun ChangePinPanel(").substringBefore("\n}\n")
        assertTrue(change.contains("val length = VaultLock.LENGTH"))
        assertTrue(source("vault/VaultLock.kt").contains("const val LENGTH = 6"))
    }

    @Test fun theLockedTabOffersTheFingerprintWithUsePinAndUnlocksOnlyInItsGeneration() {
        val tab = source("shell/VaultTab.kt")
        val locked = tab.substringAfter("private fun LockedState(").substringBefore("\n}\n")
        assertTrue(locked.contains("if (status.biometric) FingerprintUnlock(say, reload)"))
        // The PIN boxes are never disabled by the fingerprint: they follow only the PIN's own work and wait.
        assertTrue(locked.contains("PinRow(VaultCopy.UNLOCK_LABEL, pin, !working && waiting == 0L, onFull = ::submit)"))
        val unlock = tab.substringAfter("private fun FingerprintUnlock(").substringBefore("\n}\n")
        for (expression in listOf(
            "negative = VaultCopy.USE_PIN",
            "val started = VaultLock.generation",
            "VaultLock.unlockByBiometric(context, started)",
            "Lifecycle.Event.ON_RESUME && VaultLock.generation != TabPrompt.settled",
            "TabPrompt.settled = started",
            "Secondary(VaultCopy.BIOMETRIC_UNLOCK)",
            "say(VaultCopy.BIOMETRIC_CHANGED)",
            "VaultLock.setBiometric(context, false)",
            "VaultTabKey.deleteLater()",
        )) assertTrue(expression, unlock.contains(expression))
        // The generation is read before the prompt, and the proof comes before the unlock.
        assertTrue(unlock.indexOf("val started = VaultLock.generation") in 0 until unlock.indexOf("tabKeyPrompt("))
        assertTrue(unlock.indexOf("VaultTabKey.proved(step.cipher)") in 0 until unlock.indexOf("unlockByBiometric("))
        // A switch just turned off is read from the prefs before any prompt opens.
        assertTrue(unlock.indexOf("VaultLock.biometricOn(context)") in 0 until unlock.indexOf("tabKeyPrompt("))
        // One prompt at a time, each after the gap the vault's operations keep, and only in its generation.
        val prompt = tab.substringAfter("private suspend fun tabKeyPrompt(").substringBefore("\n}\n")
        for (expression in listOf("withContext(VaultTabKey.thread)", "VaultTabKey.invalidated()", "awaitPromptGap(activity, since)",
            "VaultLock.generation != started || VaultLock.state.value != expected", "TabPrompt.closedAt = SystemClock.uptimeMillis()")) {
            assertTrue(expression, prompt.contains(expression))
        }
        assertTrue(prompt.indexOf("awaitPromptGap(") < prompt.indexOf("prompt(activity, title, detail, cipher, negative)"))
        assertTrue(prompt.indexOf("VaultLock.generation != started") < prompt.indexOf("prompt(activity, title, detail, cipher, negative)"))
        val gap = tab.substringAfter("private suspend fun awaitPromptGap(").substringBefore("\n}\n")
        assertTrue(gap.contains("PromptGap.ready(activity.hasWindowFocus(), SystemClock.uptimeMillis() - since)"))
        assertTrue(gap.contains("delay(PromptGap.POLL_MS)"))
        // Lock Vault by hand settles its own generation, so the prompt does not open by itself right after it.
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        assertTrue(unlocked.indexOf("VaultLock.lock()") in 0 until unlocked.indexOf("TabPrompt.settled = VaultLock.generation"))
    }

    @Test fun theSwitchTurnsOnOnlyAfterTheProofAndEveryResetDeletesTheTabKey() {
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        assertTrue(unlocked.contains("if (status.pinLength > 0) FingerprintSwitch(status, say, reload)"))
        val switch = tab.substringAfter("private fun FingerprintSwitch(").substringBefore("\n}\n")
        val on = switch.substringAfter("fun turnOn() {").substringBefore("\n    fun turnOff()")
        assertTrue(on.contains("fresh = true"))
        assertTrue(on.contains("title = VaultCopy.BIOMETRIC_ENABLE_TITLE"))
        assertTrue(on.indexOf("VaultTabKey.proved(") in 0 until on.indexOf("VaultLock.setBiometric(context, true)"))
        assertTrue(on.contains("VaultLock.generation == started && VaultLock.state.value == LockState.Unlocked"))
        // A cancel, a failure or the tab locking deletes the new key.
        assertTrue(Regex("VaultTabKey\\.deleteLater\\(\\)").findAll(on).count() >= 3)
        val off = switch.substringAfter("fun turnOff() {").substringBefore("\n    Panel {")
        assertTrue(off.indexOf("VaultLock.setBiometric(context, false)") in 0 until off.indexOf("VaultTabKey.deleteLater()"))
        assertTrue(switch.contains("SwitchRow(VaultCopy.BIOMETRIC_SWITCH, on, !working && (on || status.biometricAvailable))"))
        assertTrue(switch.contains("VaultCopy.BIOMETRIC_UNAVAILABLE"))
        // Change PIN always asks for the PIN, whatever the switch.
        val change = tab.substringAfter("private fun ChangePinPanel(").substringBefore("\n}\n")
        for (name in listOf("FingerprintUnlock", "unlockByBiometric", "tabKeyPrompt", "VaultTabKey")) assertFalse(name, change.contains(name))
        assertTrue(change.contains("VaultLock.change(context, old, fresh)"))
        // Forgot PIN and Delete vault forget the PIN and the setting, then delete the key. Start a new vault keeps the
        // PIN, and turns the setting off and deletes the key.
        val wipe = tab.substringAfter("private fun wipeVault(").substringBefore("\n}\n")
        assertTrue(wipe.indexOf("VaultLock.forget(context)") in 0 until wipe.indexOf("VaultTabKey.deleteLater()"))
        val recovery = tab.substringAfter("private fun RecoveryPanel(").substringBefore("\n}\n")
        assertTrue(recovery.contains("VaultLock.setBiometric(context, false)"))
        assertTrue(recovery.contains("VaultTabKey.deleteLater()"))
        assertTrue(recovery.indexOf("VaultStore.startNewVault(") < recovery.indexOf("VaultTabKey.deleteLater()"))
        // The status reads the setting and whether a strong biometric is enrolled, off the main thread.
        val load = tab.substringAfter("internal fun loadVaultStatus(").substringBefore("\n}\n")
        assertTrue(load.contains("biometric = VaultLock.biometricOn(context)"))
        assertTrue(load.contains("biometricAvailable = VaultTabKey.available(context)"))
    }

    @Test fun theFingerprintCopyIsTheOwners() {
        assertEquals("Unlock with fingerprint or face", VaultCopy.BIOMETRIC_SWITCH)
        assertEquals("Set up a fingerprint in Android settings to use this.", VaultCopy.BIOMETRIC_UNAVAILABLE)
        assertEquals("Unlock with fingerprint", VaultCopy.BIOMETRIC_UNLOCK)
        assertEquals("Use PIN", VaultCopy.USE_PIN)
        assertEquals("Your fingerprints changed. Enter your PIN, then turn on fingerprint unlock again.", VaultCopy.BIOMETRIC_CHANGED)
        assertEquals("Enter all 6 digits", VaultCopy.allDigits(VaultLock.LENGTH))
    }

    private fun source(name: String): String = File(repo(), "$root/$name").readText()

    private fun repo(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
}
