package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.VaultIndex
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Vault tab's wiring, read from the sources: the fourth tab, the capture
 * block and the surface count while it shows, the lock on leaving the app, the 6-digit PIN (amendment 17), the
 * optional fingerprint unlock (amendment 18), and the names a vault screen and the PIN lock may never use. The
 * tab is the only vault screen: an agent's fill opens none (quick task 261216-pn6).
 */
class VaultTabSourceTest {
    private val root = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun theVaultIsTheFourthTab() {
        val panel = source("shell/ControlPanel.kt")
        for (expression in listOf(
            "private val TABS = listOf(\"Overview\", \"Sessions\", \"Safeguard\", \"Vault\", \"Settings\")",
            "listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_vault, R.drawable.ic_settings)",
            "\"Vault\" -> VaultTab(",
        )) assertTrue(expression, panel.contains(expression))
        assertFalse(panel.contains("vault: () -> Unit"))
        // In the other tabs' column, after the Settings branch, which draws its own pages before that column.
        val vault = panel.indexOf("\"Vault\" -> VaultTab(")
        val settings = panel.indexOf("else if (tab == \"Settings\") SettingsHost(")
        assertTrue(settings >= 0)
        assertTrue(vault > panel.indexOf("when (tab) {"))
        assertTrue(vault > settings)
    }

    @Test fun noVaultScreenKeepsCopiesOrLogsAndTheLockLogsNothing() {
        val screens = File(repo(), "$root/shell").listFiles { file ->
            file.name.endsWith(".kt") && (file.name.startsWith("Vault") || file.name in setOf("PinBoxes.kt", "CardScanScreen.kt"))
        }!!.toList()
        val names = screens.map { it.name }.toSet()
        assertTrue("$names", names.containsAll(listOf("VaultTab.kt", "VaultScreenOps.kt", "VaultCopy.kt", "VaultSurface.kt",
            "PinBoxes.kt", "VaultForms.kt", "VaultCards.kt", "VaultTransfer.kt", "CardScanScreen.kt")))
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
            "remember(activity, unlocked) { VaultScreenOps(activity, VaultLock.generation) }",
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

    @Test fun leavingTheAppLocksTheTabButARotationDoesNot() {
        val consent = source("shell/ConsentActivity.kt")
        val stop = consent.substringAfter("override fun onStop() {").substringBefore("\n    }\n")
        assertTrue(stop.contains("if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())"))
        assertTrue(stop.indexOf("VaultLock.leave(") < stop.indexOf("super.onStop()"))
        val start = consent.substringAfter("override fun onStart() {").substringBefore("\n    }\n")
        assertTrue(start.contains("VaultLock.cameBack(SystemClock.elapsedRealtime())"))
        assertTrue(consent.contains("ControlPanel(scan, stop, rulesRequest, unpairs, updatesRequest) { open(ObStep.Welcome, panelBehind = true) }"))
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
        for (name in listOf("VaultStore.kt", "VaultSequence.kt", "VaultFile.kt", "VaultKeyWrap.kt", "VaultController.kt", "VaultRewrap.kt")) {
            assertFalse("$name names VaultLock", source("vault/$name").contains("VaultLock"))
        }
    }

    /** Phase 11, step 8, the owner's choice: no group is kept from the agent, and the choices stored before are cleared. */
    @Test fun noGroupScreenIsLeftAndTheStoredGroupChoicesAreCleared() {
        for (file in File(repo(), "$root/shell").listFiles { file -> file.name.startsWith("Vault") }!!) {
            for (gone in listOf("GroupTicks", "IndexGroup", "setDenied", "GroupSelect", "GroupsScreen", "VaultCopy.GROUPS")) {
                assertFalse("${file.name} names $gone", file.readText().contains(gone))
            }
        }
        val old = MemoryPrefs()
        assertTrue(VaultStore.forgetDenied(old))
        old.edit().putString(VaultIndex.DENIED, "[\"${"a".repeat(32)}\"]").putBoolean(VaultIndex.AGENT_CARDS, false).commit()
        assertTrue(VaultStore.forgetDenied(old))
        // Only that one: the owner's two switches stay as they set them.
        assertEquals(setOf(VaultIndex.AGENT_CARDS), old.all.keys)
    }

    @Test fun showDisplaysOneValueForTenSecondsAndDropsItOnLeaveOrLock() {
        val cards = source("shell/VaultCards.kt")
        for (expression in listOf(
            "var shown by remember { mutableStateOf<Shown?>(null) }",
            // SHOW_MS, the one Show time (review 2B IN-10); ShowRulesTest runs the hold and the drops.
            "LaunchedEffect(shown) { if (shown != null) ShowRules.hideAfter { shown = null } }",
            "LaunchedEffect(lock, visibleIds, shown) {\n" +
                "        if (shown != null && !ShowRules.stays(shown, lock, VaultLock.generation, visibleIds)) shown = null\n",
            "DisposableEffect(Unit) { onDispose { shown = null } }",
            "ops.closed || VaultLock.generation != generation || VaultLock.state.value != LockState.Unlocked -> Unit",
            "VaultOps.reveal(entry.id)",
            // The lock screen PIN reads through its own op, never the saved entries' (review 2B IN-07).
            "reveal(id, VaultCopy.SHOW_DEVICE_PIN, VaultCopy.DEVICE_PIN_TITLE, VaultOps.revealDevicePin(id))",
            "VaultOps.draft(entry.id)",
            "VaultOps.delete(doomed.id)",
            "ops.afterPromptCloses",
            "EntryIcon(icon, title)",
        )) assertTrue(expression, cards.contains(expression))
        // Reads only: Show and Edit's first prompt never write the file.
        assertTrue(cards.contains("VaultAct.Show, write = false"))
        assertTrue(cards.contains("VaultAct.Open, write = false"))
        // One row composable draws logins and cards alike, so both get the icon or letter tile.
        assertTrue(Regex("EntryIcon\\(").findAll(cards).count() == 1)
        assertFalse(cards.contains("kind == VaultKind.Login) EntryIcon"))
        // The ids the row check reads are the rows drawn, after the chip, the search and Show more.
        assertTrue(cards.indexOf("val visible = matches.take(rows)") in 0 until cards.indexOf("val visibleIds = visiblePins + visible.map { it.id }"))
        // The shown value never reaches semantics: its only accessibility text is the label (B-CR-01).
        assertTrue(cards.contains("Text(if (login) value else groupedNumber(value), Modifier.clearAndSetSemantics { contentDescription = heard },"))
        assertTrue(cards.contains("val heard = if (login) VaultCopy.PASSWORD_SHOWN else VaultCopy.CARD_NUMBER_SHOWN"))
        assertEquals(0, Regex("Text\\(value\\b").findAll(cards).count())
        for (label in listOf(VaultCopy.PASSWORD_SHOWN, VaultCopy.CARD_NUMBER_SHOWN)) assertFalse(label, label.any { it.isDigit() })
        // The value is never put where it outlives the row.
        for (name in listOf("prefs", "putString", "Intent(", "SharedPreferences")) assertFalse(name, cards.contains(name))
    }

    @Test fun theIconHelpersLiveInAppIconsAndTheTabWiresTheForms() {
        val panel = source("shell/ControlPanel.kt")
        val icons = source("shell/AppIcons.kt")
        for (name in listOf("fun loadIcons(", "fun AppIcon(", "const val APP_ROWS")) {
            assertFalse("ControlPanel declares $name", panel.contains(name))
            assertTrue("AppIcons declares $name", icons.contains(name))
        }
        assertTrue(icons.contains("internal suspend fun loadIcons(context: Context, packages: List<String>, icons: MutableMap<String, ImageBitmap>)"))
        assertTrue(icons.contains("internal fun EntryIcon(icon: ImageBitmap?, letter: String)"))
        assertTrue(source("shell/SafeguardTab.kt").contains("loadIcons(context, shown.map { it.pkg }, icons)"))
        val tab = source("shell/VaultTab.kt")
        for (expression in listOf("EntryList(", "LoginForm(", "CardForm(",
            "VaultOps.edit(draft.id, ok.value, null, draft.modified)", "VaultOps.edit(draft.id, null, ok.value, draft.modified)",
            "VaultOps.addLogin(input)", "VaultOps.addCard(input)")) {
            assertTrue(expression, tab.contains(expression))
        }
        // The list and the forms are plain state: the mode is not saved with the screen.
        assertTrue(tab.contains("var mode by remember { mutableStateOf<EntryMode>(EntryMode.List) }"))
        val forms = source("shell/VaultForms.kt")
        for (expression in listOf("PasswordVisualTransformation()", "KeyboardType.NumberPassword", "autoCorrectEnabled = false",
            "VaultEntryRules.loginForm(", "VaultEntryRules.cardForm(", "AppCatalog().query(", "VaultEntryRules.appAllowed(",
            "brandAsTyped(number)", "DropdownMenu(", "onDispose {")) {
            assertTrue(expression, forms.contains(expression))
        }
        // The secret fields are password fields whatever the eye says (B-WR-01): bullets in semantics, and no Copy or
        // Cut, which Compose offers only on a field that is not a PasswordVisualTransformation.
        assertFalse(forms.contains("VisualTransformation.None"))
        assertFalse(forms.contains("import androidx.compose.ui.text.input.VisualTransformation\n"))
        val secret = forms.substringAfter("internal fun SecretField(").substringBefore("\n}\n")
        assertTrue(secret.contains("visualTransformation = PasswordVisualTransformation(),"))
        assertFalse(secret.contains("if (visible) VisualTransformation"))
        // The eye's preview is a line whose only semantics is the label: the typed value reaches no accessibility node.
        assertTrue(secret.contains("if (visible && value.isNotEmpty()) {"))
        assertTrue(secret.contains("Text(shown, Modifier.padding(horizontal = 4.dp).clearAndSetSemantics { contentDescription = heard },"))
        assertEquals(1, secret.split("Text(shown").size - 1)
        assertFalse(secret.contains("Text(value"))
        // Each secret field says which value is shown, never the value: the password, the card number, the security code,
        // and the lock screen PIN's in its own dialog (quick task 261216-tr0, plan 2).
        for (heard in listOf("VaultCopy.PASSWORD_SHOWN,", "VaultCopy.CARD_NUMBER_SHOWN,", "VaultCopy.CODE_SHOWN,")) {
            assertTrue(heard, forms.contains(heard))
        }
        assertEquals(3, Regex("(?<!fun )SecretField\\(").findAll(forms).count())
    }

    /**
     * Phase 11, step 9: a card is read inside the Vault tab, over the panel and in its window, so the tab's capture block and
     * its lock hold. What was read only fills the form in; nothing is stored, logged or handed to another screen.
     */
    @Test fun aCardIsScannedInsideTheTabAndOnlyFillsTheFormIn() {
        val forms = source("shell/VaultForms.kt")
        val card = forms.substringAfter("internal fun CardForm(").substringBefore("\n}\n")
        assertTrue(card.contains("if (scanning) OverPanel {\n        CardScanScreen("))
        assertTrue(card.contains("if (draft == null && hasCamera(context)) {"))
        val filled = card.substringAfter("onRead = { card ->").substringBefore("}, onClose")
        assertTrue(filled.contains("number = card.number"))
        assertFalse(filled.contains("onSave"))
        assertFalse(filled.contains("cvv = card"))
        // The field keeps digits only, and the note says to check what the camera read.
        assertTrue(card.contains("number = typed.filter { it in '0'..'9' }.take(CARD_DIGITS)"))
        assertTrue(card.contains("if (scanned) Text(VaultCopy.SCAN_FILLED"))

        val scan = source("shell/CardScanScreen.kt")
        for (never in listOf("Activity::class", "setResult", "putExtra", "File(", "Bitmap", "MediaStore", "FLAG_SECURE", "ImageCapture",
            "SharedPreferences", "PhoneSettings", "Diagnostics", "HttpURL", "OkHttp")) {
            assertFalse("CardScanScreen.kt names $never", scan.contains(never))
        }
        // The one screen it opens is this app's page in Android's settings, under the pickers' hold.
        assertEquals(1, Regex("""\bIntent\(""").findAll(scan).count())
        val settings = scan.substringAfter("private fun openCameraSettings(").substringBefore("\n}\n")
        assertTrue(settings.indexOf("VaultLock.holdForPicker(") in 0 until settings.indexOf("startActivity("))
        assertTrue(settings.contains("VaultLock.releaseHold()"))
        // The camera, the reader and its thread end with the screen, and a frame that comes later is dropped.
        val camera = scan.substringAfter("private fun CardCamera(").substringBefore("\n}\n")
        val end = camera.substringAfter("onDispose {")
        for (call in listOf("gone = true", "release?.invoke()", "reader.close()", "executor.shutdown()")) assertTrue(call, end.contains(call))
        assertTrue(camera.contains("if (gone || media == null) return image.close()"))
        assertTrue(camera.contains(".addOnCompleteListener { image.close() }"))
        // Each frame is upright before it is read, so a word's place in it is its place on the screen.
        assertTrue(camera.contains(".setOutputImageRotationEnabled(true)"))
        // The bundled reader works without Google Play services and sends no picture anywhere.
        val build = File(repo(), "android/app/build.gradle.kts").readText()
        assertTrue(build.contains("implementation(\"com.google.mlkit:text-recognition:16.0.1\")"))
        assertFalse(build.contains("play-services-mlkit"))

        // The cover belongs to what drew it: when the form leaves, by a save, another tab or a lock, so does the camera.
        val cover = source("shell/PanelCover.kt")
        assertTrue(cover.contains("onDispose { if (cover.content === mine) cover.content = null }"))
        val panel = source("shell/ControlPanel.kt")
        assertTrue(panel.contains("LocalPanelCover provides cover"))
        assertTrue(panel.contains("if (over != null) Modifier.clearAndSetSemantics {} else Modifier"))
    }

    /**
     * Import and Export take the agent switches off the screen, and Cancel only closes the screen. They come back drawn
     * from the status, so a save reloads it: an old status showed a switch the owner had turned off as on, and saving the
     * other switch then stored it on.
     */
    @Test fun aSavedAgentSwitchReloadsTheStatusItIsDrawnFrom() {
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        val closed = unlocked.substringAfter("if (canTransfer && transfer != null) {").substringBefore("AgentSwitches(")
        assertTrue(closed.contains("return\n"))
        assertTrue(unlocked.contains("AgentSwitches(status.switches, say, reload)"))

        val switches = tab.substringAfter("private fun AgentSwitches(").substringBefore("\n}\n")
        assertTrue(switches.contains("var switches by remember(saved) { mutableStateOf(saved) }"))
        val saved = switches.substringAfter("VaultStore.setSwitches(context, next) { ok ->").substringBefore("\n        }\n")
        assertTrue(saved.contains("if (ok) {\n                reload()\n            } else {\n                switches = before"))
    }

    /**
     * Phase 11, step 8: Let the agent unlock this phone is the third switch of the Vault tab's card, in every build. It is
     * drawn from the one answer DevicePinStatus gives, acts at once, and never leaves the stored switch on with nothing
     * to type.
     */
    @Test fun theUnlockSwitchIsDrawnFromOneAnswerAndActsAtOnce() {
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        val card = unlocked.substringAfter("AgentSwitches(status.switches, say, reload)").substringBefore("if (canTransfer) {")
        // Gone with the vault's key, as the PIN's row is: nothing in that vault is used again.
        assertTrue(card.contains("if (!keyGone) {"))
        assertTrue(card.contains("UnlockSwitch(status, ops, asked, back, { pinDialog = it }, say, reload)"))
        assertTrue(unlocked.contains("EntrySection(status, if (keyGone) emptyList() else status.devicePins, ops,"))
        assertTrue(unlocked.contains("PinDialogs(pinDialog, { pinDialog = it }, { pinDialog = null; if (asked) back() }, ops, say, reload)"))
        // The status takes the ids and the one Boolean from the same index read, and keeps the last when that read fails.
        assertTrue(tab.contains("devicePins = index?.devicePins ?: last?.devicePins.orEmpty(),"))
        assertTrue(tab.contains("devicePinUsable = if (index != null) index.devicePinUsable else last?.devicePinUsable,"))
        assertTrue(tab.contains("devicePinUse = read(last?.devicePinUse ?: DevicePinUse()) { readers.devicePinUse() },"))
        // Each unlock of the tab opens the file once, unprompted, so the copy follows the file.
        assertTrue(tab.contains("LaunchedEffect(unlocked) { if (unlocked) VaultStore.reconcileDevicePin(context) { reload() } }"))
        assertEquals(1, Regex("VaultStore\\.reconcileDevicePin\\(").findAll(tab).count())
        assertTrue(tab.indexOf("val reload: () -> Unit = { version++ }") in 0 until tab.indexOf("VaultStore.reconcileDevicePin("))

        val switch = source("shell/VaultDevicePin.kt").substringAfter("internal fun UnlockSwitch(").substringBefore("\n}\n")
        assertTrue(switch.contains("Toggle(VaultCopy.SWITCH_UNLOCK, asked ?: on,"))
        assertTrue(switch.contains("val on = DevicePinStatus.on(held, use)"))
        assertTrue(switch.contains("val line = DevicePinStatus.line(held, use)"))
        assertTrue(switch.contains("color = if (line == UnlockLine.Plain) colors.onSurfaceVariant else warningHue())"))
        val on = switch.substringAfter("fun turnOn() {").substringBefore("\n    }\n")
        // Asked for when none is saved, and nothing at all while the saved ones need fixing.
        assertTrue(on.contains("if (held == DevicePinHeld.None) return open(PinDialog.Enter(null))"))
        assertTrue(on.contains("if (held != DevicePinHeld.Usable) return"))
        assertTrue(on.indexOf("VaultStore.allowUnlocking(context)") in 0 until on.indexOf("VaultOps.useDevicePin()"))
        assertTrue(on.contains("PinArm.FailedBefore, PinArm.Tripped -> {\n                        asked = null\n                        open(PinDialog.KeptOff(arm))"))
        // No copy, or a run that never happened: the stored switch goes back off.
        assertTrue(on.contains("PinArm.NotArmed, null -> VaultStore.stopUnlocking(context) {"))
        assertTrue(switch.contains("asked = false\n            VaultStore.stopUnlocking(context) { reload() }"))
    }

    /**
     * Quick task 261223-30e: turning waking on in Settings leads here. The tab says what comes first, turns its own switch
     * on once, and goes back when it is on, or when the owner does not enter the PIN.
     */
    @Test fun settingsSendsTheOwnerForThePinAndTheTabSendsThemBack() {
        val tab = source("shell/VaultTab.kt")
        assertTrue(tab.contains("if (asked && lock == LockState.NotSetUp) Text(VaultCopy.WAKE_SET_UP)"))
        assertTrue(tab.contains("if (asked && lock == LockState.Locked) Text(VaultCopy.WAKE_UNLOCK)"))
        val pin = source("shell/VaultDevicePin.kt")
        val switch = pin.substringAfter("internal fun UnlockSwitch(").substringBefore("\n}\n")
        val effect = switch.substringAfter("LaunchedEffect(wanted, on, ops.busy) {").substringBefore("\n    }\n")
        val steps = listOf("!wanted -> Unit", "on -> back()", "!begun && !ops.busy -> {", "begun = true", "turnOn()").map(effect::indexOf)
        assertTrue("$steps", steps.all { it >= 0 })
        assertEquals(steps.sorted(), steps)
        // Only the first PIN's dialog, not entered, goes back. A change of a saved PIN, or a failed one's question, stays.
        assertTrue(pin.contains("EnterPin(dialog.id, open, if (dialog.id == null) refuse else ({ open(null) }), ops, say, reload)"))
        assertEquals(1, Regex("\\brefuse else\\b").findAll(pin).count())
        // A save closes the dialog through open, so it is the switch being on that goes back, never a failed save.
        val enter = pin.substringAfter("private fun EnterPin(").substringBefore("\n}\n")
        assertFalse(enter.substringAfter("fun store(value: String) {").substringBefore("fun save()").contains("refuse"))
        assertTrue(VaultCopy.WAKE_SET_UP.contains("the vault’s own, not your phone’s"))
        val panel = source("shell/ControlPanel.kt")
        assertTrue(panel.contains("LaunchedEffect(tab) { if (tab != \"Vault\") pinAsked = false }"))
        assertTrue(panel.contains("addPin = { pinAsked = true; tab = \"Vault\" }"))
        assertTrue(panel.contains("\"Vault\" -> VaultTab(pinAsked) { tab = \"Settings\" }"))
        assertTrue(panel.contains("BackHandler(pinAsked && watching == null) { tab = \"Settings\" }"))
    }

    /**
     * The lock screen PIN is a vault entry the owner adds, shows, changes and deletes in the Vault tab, behind the tab's
     * own door and its window-wide capture block. Its row and dialogs say what a saved entry's do; Show is the list's own.
     */
    @Test fun theLockScreenPinsDialogsOpenBlankAndKeepNothing() {
        val pin = source("shell/VaultDevicePin.kt")
        val row = pin.substringAfter("internal fun DevicePinRow(").substringBefore("\n}\n")
        // The shown PIN never reaches semantics: its only accessibility text is the label (B-CR-01).
        assertTrue(row.contains("Text(value, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.DEVICE_PIN_SHOWN }, fontFamily = mono"))
        assertEquals(1, Regex("Text\\(value\\b").findAll(pin).count())

        val enter = pin.substringAfter("private fun EnterPin(").substringBefore("\n}\n")
        for (expression in listOf(
            "VaultEntryRules.devicePinForm(pin, again)",
            "VaultEntryRules.devicePinTyping(pin, again)",
            "PinField(pin, VaultCopy.DEVICE_PIN_FIELD, !busy) { pin = it; problem = \"\" }",
            "PinField(again, VaultCopy.DEVICE_PIN_AGAIN, !busy) { again = it; problem = \"\" }",
            "TextButton(::save, enabled = !busy && ready)",
            "var pin by remember { mutableStateOf(\"\") }",
            "var again by remember { mutableStateOf(\"\") }",
            "op = VaultOps.saveDevicePin(id, value)) { saved, stop ->",
            // Only the first save turns the switch on, and one that left no copy turns it back off.
            "if (id != null) return store(check.value)",
            "if (id == null && (arm == null || arm == PinArm.NotArmed)) VaultStore.stopUnlocking(context, ::finish) else finish()",
            "EditResult.Conflict -> VaultCopy.DEVICE_PIN_EXISTS",
        )) assertTrue(expression, enter.contains(expression))
        // Review 2A WR-03, IN-07: the PIN is typed twice, and neither field filters or cuts what was typed or pasted.
        assertFalse(enter.contains(".filter"))
        assertFalse(enter.contains(".take("))
        // Both typed values leave the form with every save, and when it closes. It takes no saved value at all.
        val saving = enter.substringAfter("is FormCheck.Ok -> {").substringBefore("VaultStore.allowUnlocking")
        val closing = enter.substringAfter("onDispose {").substringBefore("}")
        for (part in listOf(saving, closing)) {
            assertTrue(part.contains("pin = \"\""))
            assertTrue(part.contains("again = \"\""))
        }
        assertFalse(enter.contains("draft"))
        assertEquals(1, Regex("VaultOps\\.saveDevicePin\\(").findAll(pin).count())
        val field = pin.substringAfter("private fun PinField(").substringBefore("\n}\n")
        assertTrue(field.contains("VaultCopy.DEVICE_PIN_SHOWN, kept = null,"))
        assertTrue(field.contains("keyboard = KeyboardType.NumberPassword"))
        // The tab's window-wide block covers the dialogs, which add none and never name the copy's keeper.
        for (never in listOf("FLAG_SECURE", "LockPinVault", "lockpin", "prefs", "putString", "Intent(", "SharedPreferences",
            "rememberSaveable", "SelectionContainer", "Clipboard", "Log.", "println")) {
            assertFalse("VaultDevicePin.kt names $never", pin.contains(never))
        }
        for (name in listOf("VaultTab.kt", "VaultForms.kt", "VaultCards.kt")) {
            assertFalse("$name names LockPinVault", source("shell/$name").contains("LockPinVault"))
        }
        // Deleting it asks first, and turns the switch off with it.
        val delete = pin.substringAfter("private fun DeletePin(").substringBefore("\n}\n")
        assertTrue(delete.contains("Text(VaultCopy.DEVICE_PIN_DELETE_BODY)"))
        assertTrue(delete.contains("VaultAct.Delete, write = true, op = VaultOps.delete(id)"))
        assertTrue(delete.contains("if (gone == true) VaultStore.stopUnlocking(context) { reload() } else reload()"))

        // I5: no label carries a digit; only the rule names its lengths. One owner-facing name.
        for (label in listOf(VaultCopy.DEVICE_PIN_TITLE, VaultCopy.DEVICE_PIN_WHERE, VaultCopy.CHANGE_DEVICE_PIN,
            VaultCopy.DEVICE_PIN_FIELD, VaultCopy.DEVICE_PIN_AGAIN, VaultCopy.SHOW_DEVICE_PIN, VaultCopy.HIDE_DEVICE_PIN,
            VaultCopy.DEVICE_PIN_SHOWN)) {
            assertFalse(label, label.any { it.isDigit() })
        }
        assertEquals("Lock screen PIN", VaultCopy.DEVICE_PIN_TITLE)
        assertTrue(VaultCopy.DEVICE_PIN_SAVED.startsWith("Lock screen PIN"))
        assertTrue(VaultCopy.DEVICE_PIN_DELETED.startsWith("Lock screen PIN"))
        // Its row is searched by its two lines.
        for (query in listOf("", " ", "lock", "PIN", "this phone")) assertTrue(query, pinMatches(query))
        assertFalse(pinMatches("bank"))
    }

    /**
     * Quick task 261216-tr0, review 2 fix pass 1 (D3): the PIN that failed, or one FSB cannot compare, asks before FSB
     * uses it again. Use it anyway is a read-only run, the only reset besides a save of a different PIN.
     */
    @Test fun aPinTheBreakerKeptOffAsksBeforeUseItAnyway() {
        val pin = source("shell/VaultDevicePin.kt")
        assertTrue(pin.contains("private val KEPT_OFF = setOf(PinArm.FailedBefore, PinArm.Tripped)"))
        val kept = pin.substringAfter("private fun KeptOff(").substringBefore("\n}\n")
        for (expression in listOf(
            "text = { Text(if (arm == PinArm.FailedBefore) VaultCopy.DEVICE_PIN_FAILED_BEFORE else VaultCopy.DEVICE_PIN_CANNOT_TELL) },",
            "ops.operate(VaultCopy.SAVE_PROMPT, VaultCopy.DEVICE_PIN_TITLE, VaultAct.Change, write = false,",
            "op = VaultOps.useDevicePinAnyway()) { now, stop ->",
            "say(stop ?: if (now == PinArm.Armed) VaultCopy.DEVICE_PIN_IN_USE else VaultCopy.DEVICE_PIN_STILL_OFF)",
            "}, enabled = !ops.busy) { Text(VaultCopy.USE_DEVICE_PIN_ANYWAY) }",
            // A PIN FSB could not compare is not kept for the next look to compare with itself.
            "if (arm == PinArm.Tripped) VaultStore.stopUnlocking(context) { reload() }",
            "onDismissRequest = ::leave,",
            "dismissButton = { TextButton(::leave) { Text(VaultCopy.CANCEL) } },",
        )) assertTrue(expression, kept.contains(expression))
        assertEquals(1, Regex("VaultOps\\.useDevicePinAnyway\\(").findAll(pin).count())
        assertTrue(VaultCopy.DEVICE_PIN_FAILED_BEFORE.startsWith("This is the PIN that failed"))
        for (text in listOf(VaultCopy.DEVICE_PIN_FAILED_BEFORE, VaultCopy.DEVICE_PIN_CANNOT_TELL)) {
            assertTrue(text, text.contains("Check it matches your lock screen PIN"))
        }
        assertEquals("Use it anyway", VaultCopy.USE_DEVICE_PIN_ANYWAY)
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

        val entry = IndexEntry(id = "1", apps = listOf("com.example.mail"), kind = VaultKind.Login, title = "Work mail",
            username = "ada@example.com", group = "")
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
            file.name.endsWith(".kt") && (file.name.startsWith("Vault") || file.name in setOf("PinBoxes.kt", "CardScanScreen.kt"))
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
        // The proof is a Keystore call, so it runs on the tab key's own thread, never on main.
        assertTrue(unlock.contains("withContext(VaultTabKey.thread) { VaultTabKey.proved(step.cipher) }"))
        // A success the Keystore will not prove says so; only a success for a lock that has passed is silent.
        val authorized = unlock.substringAfter("is KeyPrompt.Authorized -> {").substringBefore("\n                    }\n")
        assertTrue(authorized.contains("proved && VaultLock.unlockByBiometric(context, started) -> say(VaultCopy.VAULT_UNLOCKED)"))
        assertTrue(authorized.contains("VaultLock.generation != started || VaultLock.state.value != LockState.Locked -> Unit"))
        assertTrue(authorized.contains("else -> say(VaultCopy.BIOMETRIC_NOT_NOW)"))
        assertTrue(authorized.indexOf("-> Unit") < authorized.indexOf("else -> say(VaultCopy.BIOMETRIC_NOT_NOW)"))
        // A prompt that showed while the generation moved settles the new one, so a stop the prompt itself caused
        // cannot reopen it in a loop; a Stale, which never showed, settles nothing.
        val settle = "if ((step is KeyPrompt.Authorized || step == KeyPrompt.Cancelled) && VaultLock.generation != started) {\n" +
            "                    TabPrompt.settled = VaultLock.generation"
        assertTrue(unlock.indexOf(settle) in unlock.indexOf("tabKeyPrompt(") until unlock.indexOf("when (step) {"))
        // A return that found a prompt in flight gets its own prompt once that one ends, only while Locked and in front.
        assertTrue(unlock.contains("prompting = false\n            }\n"))
        val owed = unlock.substringAfter("prompting = false\n            }\n").substringBefore("\n        }\n    }\n")
        assertTrue(owed.length < 600)
        for (expression in listOf("VaultLock.generation != TabPrompt.settled", "VaultLock.state.value == LockState.Locked",
            "activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)", "open(SystemClock.uptimeMillis())")) {
            assertTrue(expression, owed.contains(expression))
        }
        // open settles the generation before anything suspends, so that reopening runs at most once per generation.
        val open = unlock.substringAfter("fun open(since: Long) {").substringBefore("scope.launch {")
        assertTrue(open.indexOf("if (prompting || changed) return") < open.indexOf("TabPrompt.settled = started"))
        // A switch just turned off is read from the prefs before any prompt opens.
        assertTrue(unlock.indexOf("VaultLock.biometricOn(context)") in 0 until unlock.indexOf("tabKeyPrompt("))
        // One prompt at a time, each after the gap the vault's operations keep, and only in its generation.
        val prompt = tab.substringAfter("private suspend fun tabKeyPrompt(").substringBefore("\n}\n")
        for (expression in listOf("withContext(VaultTabKey.thread)", "VaultTabKey.cipher()", "awaitPromptGap(activity, since)",
            "VaultLock.generation != started || VaultLock.state.value != expected", "VaultScreenOps.promptClosedAt = SystemClock.uptimeMillis()")) {
            assertTrue(expression, prompt.contains(expression))
        }
        assertTrue(prompt.indexOf("awaitPromptGap(") < prompt.indexOf("prompt(activity, title, detail, cipher, negative)"))
        // One Keystore operation per prompt: no invalidated() probe begins another and drops it.
        assertFalse(prompt.contains("invalidated()"))
        assertEquals(1, prompt.split("VaultTabKey.cipher()").size - 1)
        assertTrue(prompt.indexOf("VaultLock.generation != started") < prompt.indexOf("prompt(activity, title, detail, cipher, negative)"))
        val gap = tab.substringAfter("private suspend fun awaitPromptGap(").substringBefore("\n}\n")
        assertTrue(gap.contains("PromptGap.ready(activity.hasWindowFocus(), SystemClock.uptimeMillis() - since)"))
        assertTrue(gap.contains("delay(PromptGap.POLL_MS)"))
        // Lock Vault by hand settles its own generation, so the prompt does not open by itself right after it.
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        assertTrue(unlocked.indexOf("VaultLock.lock()") in 0 until unlocked.indexOf("TabPrompt.settled = VaultLock.generation"))
    }

    @Test fun aNewCardsPromptNeverDrawsANicknameHoldingItsNumber() {
        val tab = source("shell/VaultTab.kt")
        val add = tab.substringAfter("EntryMode.AddCard -> CardForm(").substringBefore("}, onCancel")
        assertTrue(add.contains("?.takeUnless { VaultModel.holdsCardNumber(it, VaultModel.cardDigits(input.cardNumber.orEmpty())) }"))
        assertTrue(add.contains("ops.operate(VaultCopy.SAVE_PROMPT, detail, VaultAct.Save"))
        assertFalse(tab.contains("input.nickname ?: VaultCopy.CARD"))
        // The guard catches a nickname that is the number, typed in either shape.
        val number = com.fullselfbrowsing.phone.vault.VaultModel.cardDigits("4242 4242 4242 4242")
        assertTrue(com.fullselfbrowsing.phone.vault.VaultModel.holdsCardNumber("4242 4242 4242 4242", number))
        assertTrue(com.fullselfbrowsing.phone.vault.VaultModel.holdsCardNumber("Card 4242424242424242", number))
        assertFalse(com.fullselfbrowsing.phone.vault.VaultModel.holdsCardNumber("Everyday", number))
    }

    @Test fun aLineUnderTheStatusShowsOnlyInTheLockGenerationItWasSaidIn() {
        val tab = source("shell/VaultTab.kt")
        val screen = tab.substringAfter("internal fun VaultTab(asked: Boolean = false, back: () -> Unit = {}) {").substringBefore("\n}\n")
        assertTrue(screen.contains("val say = { text: String -> said = Said(text, VaultLock.generation) }"))
        assertTrue(screen.contains("val message = said.text.takeIf { said.generation == VaultLock.generation }.orEmpty()"))
        assertTrue(screen.indexOf("val message = said.text") in 0 until screen.indexOf("if (message.isNotEmpty()) Text(message)"))
        assertFalse(screen.contains("message = text"))
        // A leave while already Locked moves only the generation, so a return drops the line from before it.
        assertTrue(screen.contains("Lifecycle.Event.ON_START && said.generation != VaultLock.generation"))
        // Lock Vault speaks after it locked, so its own line shows.
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        assertTrue(unlocked.indexOf("VaultLock.lock()") in 0 until unlocked.indexOf("say(VaultCopy.VAULT_LOCKED)"))
    }

    @Test fun theSwitchTurnsOnOnlyAfterTheProofAndEveryResetDeletesTheTabKey() {
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        assertTrue(unlocked.contains("if (status.pinLength > 0) FingerprintSwitch(status, ops, say, reload)"))
        val switch = tab.substringAfter("private fun FingerprintSwitch(").substringBefore("\n}\n")
        val on = switch.substringAfter("fun turnOn() {").substringBefore("\n    fun turnOff()")
        assertTrue(on.contains("fresh = true"))
        // The switch's prompt holds the operations' busy for its whole run, and waits on the one prompt clock.
        assertTrue(on.trimStart().startsWith("// The switch's prompt holds the operations' busy"))
        assertTrue(on.indexOf("if (!ops.claim()) return") in 0 until on.indexOf("tabKeyPrompt("))
        assertTrue(on.contains("tabKeyPrompt(activity, started, LockState.Unlocked, VaultScreenOps.promptClosedAt, fresh = true"))
        assertTrue(on.indexOf("} finally {\n                ops.release()") > on.indexOf("VaultTabKey.proved("))
        assertTrue(switch.contains("Toggle(VaultCopy.BIOMETRIC_SWITCH, on, !working && !ops.busy && (on || status.biometricAvailable))"))
        assertFalse(tab.contains("TabPrompt.closedAt"))
        assertTrue(on.contains("title = VaultCopy.BIOMETRIC_ENABLE_TITLE"))
        assertTrue(on.indexOf("VaultTabKey.proved(") in 0 until on.indexOf("VaultLock.setBiometric(context, true)"))
        assertTrue(on.contains("withContext(VaultTabKey.thread) { VaultTabKey.proved(step.cipher) }"))
        // Every proof in the tab, the unlock's and the switch's, is on that thread.
        assertEquals(2, tab.split("VaultTabKey.proved(").size - 1)
        assertEquals(2, tab.split("withContext(VaultTabKey.thread) { VaultTabKey.proved(step.cipher) }").size - 1)
        assertTrue(on.contains("VaultLock.generation == started && VaultLock.state.value == LockState.Unlocked"))
        // A cancel, a failure or the tab locking deletes the new key.
        assertTrue(Regex("VaultTabKey\\.deleteLater\\(\\)").findAll(on).count() >= 3)
        val off = switch.substringAfter("fun turnOff() {").substringBefore("\n    Panel {")
        assertTrue(off.indexOf("VaultLock.setBiometric(context, false)") in 0 until off.indexOf("VaultTabKey.deleteLater()"))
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
        val readers = tab.substringAfter("internal fun statusReaders(").substringBefore("\n}\n")
        assertTrue(readers.contains("override fun biometric(): Boolean = VaultLock.biometricOn(context)"))
        assertTrue(readers.contains("override fun biometricAvailable(): Boolean = VaultTabKey.available(context)"))
        val load = tab.substringAfter("internal fun loadVaultStatus(").substringBefore("\n}\n")
        assertTrue(load.contains("biometric = read(last?.biometric ?: false) { readers.biometric() }"))
        assertTrue(load.contains("biometricAvailable = read(last?.biometricAvailable ?: false) { readers.biometricAvailable() }"))
    }

    /**
     * D-04 and A-06: a vault not yet updated gets a card at the top of the tab that opens the update's one prompt by
     * itself once per unlock and again from its button, and goes once the vault is updated. With no screen lock the
     * card says to set one (A-03). The earlier key is swept at tab load and after a move (A-01).
     */
    @Test fun theTabOffersTheOneTimeUpdateOncePerUnlock() {
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter("private fun UnlockedState(").substringBefore("\n}\n")
        // First in the tab, before anything else is drawn.
        assertTrue(unlocked.indexOf("KeyUpdate(status, ops, say, reload)") in 0 until unlocked.indexOf("Panel {"))
        // Above the transfer branch, so an open import or export screen still shows it.
        assertTrue(unlocked.indexOf("KeyUpdate(status, ops, say, reload)") < unlocked.indexOf("if (canTransfer && transfer != null) {"))
        assertEquals(1, Regex("(?<!fun )KeyUpdate\\(").findAll(tab).count())
        val card = tab.substringAfter("private fun KeyUpdate(").substringBefore("\n}\n")
        // No screen lock: one line, and no update.
        val noLock = card.substringAfter("if (!status.screenLock) {").substringBefore("\n    }\n")
        assertTrue(noLock.contains("Panel { Text(VaultCopy.NO_SCREEN_LOCK) }"))
        assertTrue(noLock.contains("return"))
        assertTrue(card.indexOf("if (!status.screenLock) {") in 0 until card.indexOf("ops.updateKey {"))
        // Only a vault not yet updated whose key still opens it.
        val pending = "val pending = status.wrapKind == WrapKind.Biometric && status.recovery != VaultRecovery.Step.OfferNewVault"
        assertTrue(card.contains(pending))
        assertTrue(card.indexOf("if (!pending) return") in card.indexOf(pending) until card.indexOf("ops.updateKey {"))
        // Once per unlock by itself, settled before it is asked for, after the tab's own prompt's gap through ops.
        val effect = card.substringAfter("LaunchedEffect(ops) {").substringBefore("\n    }\n")
        assertTrue(effect.contains("if (UpdatePrompt.settled != VaultLock.generation) {"))
        assertTrue(effect.indexOf("UpdatePrompt.settled = VaultLock.generation") in 0 until effect.indexOf("update()"))
        assertTrue(tab.contains("private object UpdatePrompt {\n    @Volatile var settled = -1\n}"))
        // And from its button, while no other prompt or operation is in flight.
        assertTrue(card.contains("Primary(VaultCopy.UPDATE_BUTTON, enabled = !updating && !ops.busy) { update() }"))
        assertTrue(card.contains("Panel(border = orange) {"))
        assertTrue(card.contains("Text(VaultCopy.UPDATE_TITLE, fontWeight = FontWeight.SemiBold)"))
        val update = card.substringAfter("fun update() {").substringBefore("\n    }\n")
        assertTrue(update.trimStart().startsWith("if (updating || ops.busy) return"))
        assertTrue(update.contains("ops.updateKey { sentence ->"))
        assertTrue(update.indexOf("say(sentence)") in 0 until update.indexOf("reload()"))
        // Review WR-03: whatever the prompt came to, the generation it returned in is settled, so a prompt whose window
        // stopped the screen, and so locked the tab, does not open by itself again on the unlock after that lock.
        val returned = update.substringAfter("ops.updateKey { sentence ->")
        assertTrue(returned.indexOf("UpdatePrompt.settled = VaultLock.generation") in 0 until returned.indexOf("say(sentence)"))
        // The sweep at tab load, on the vault thread.
        assertEquals(1, tab.split("VaultStore.sweepOldKey(context)").size - 1)
        assertTrue(tab.substringAfter("internal fun VaultTab(asked: Boolean = false, back: () -> Unit = {}) {").substringBefore("\n}\n")
            .contains("LaunchedEffect(Unit) { VaultStore.sweepOldKey(context) }"))

        val ops = source("shell/VaultScreenOps.kt")
        val start = ops.substringAfter("fun updateKey(done: (String) -> Unit) {").substringBefore("\n    }\n")
        assertTrue(start.trimStart().startsWith("if (stale()) return done("))
        assertTrue(start.indexOf("if (busy) return done(") in 0 until start.indexOf("busy = true"))
        assertTrue(start.indexOf("offMain {") in 0 until start.indexOf("VaultStore.updateCipher(activity)"))
        assertTrue(start.indexOf("VaultStore.updateCipher(activity)") < start.indexOf("onMain { whenGapAllows(promptClosedAt) { promptUpdate("))
        val prompt = ops.substringAfter("private fun promptUpdate(").substringBefore("\n    }\n")
        assertTrue(prompt.contains("authenticateVault(activity, VaultCopy.UPDATE_TITLE, VaultCopy.CARD_TITLE, cipher, signal)"))
        assertTrue(prompt.indexOf("stale() || activity.isFinishing || activity.isDestroyed") in 0 until prompt.indexOf("authenticateVault("))
        // Review IN-09: a prompt the tab's lock cancelled says the screen closed, and leaves no offer of the update on
        // the Locked tab; a success already queued then updates nothing.
        val answered = prompt.substringAfter("{ authenticated ->")
        assertTrue(answered.indexOf("if (stale()) return@authenticateVault finish(closed(VaultAct.Update))") in
            0 until answered.indexOf("if (authenticated == null)"))
        assertTrue(answered.indexOf("if (authenticated == null)") in 0 until answered.indexOf("VaultStore.updateKey(activity, authenticated)"))
        assertTrue(prompt.contains("if (authenticated == null) return@authenticateVault finish(VaultCopy.UPDATE_CANCELLED)"))
        assertTrue(prompt.contains("VaultStore.updateKey(activity, authenticated) { result -> finish(VaultCopy.updateResult(result)) }"))
        // Every refusal the cipher can meet says why, and an error it does not name says nothing changed.
        val arms = prompt.substringAfter("prepared.getOrElse { error ->").substringBefore("})")
        for (arm in listOf("is KeyPermanentlyInvalidatedException -> invalidated(VaultAct.Update)",
            "is UnrecoverableKeyException -> invalidated(VaultAct.Update)", "is VaultKeyLostException -> invalidated(VaultAct.Update)",
            "is NoScreenLockException -> VaultCopy.NO_SCREEN_LOCK",
            "else -> VaultCopy.updateResult(VaultRewrap.Result.Failed)")) {
            assertTrue(arm, arms.contains(arm))
        }
        assertTrue(prompt.contains("?: return finish(VaultCopy.updateResult(VaultRewrap.Result.NotPending))"))
        // The earlier key is swept once a move ends.
        val move = ops.substringAfter("private inner class LegacyMove(").substringBefore("\n    }\n")
        val finish = move.substringAfter("private fun finish(sentence: String) {").substringBefore("\n        }\n")
        assertTrue(finish.indexOf("busy = false") in 0 until finish.indexOf("VaultStore.sweepOldKey(activity)"))
        assertTrue(finish.indexOf("VaultStore.sweepOldKey(activity)") < finish.indexOf("done(sentence)"))

        assertEquals("Update the vault to work without a fingerprint", VaultCopy.UPDATE_TITLE)
        assertEquals("Update vault", VaultCopy.UPDATE_BUTTON)
        assertEquals("Not updated. The tab offers the update again.", VaultCopy.UPDATE_CANCELLED)
        assertEquals("Vault updated. It works without a fingerprint now.",
            VaultCopy.updateResult(com.fullselfbrowsing.phone.vault.VaultRewrap.Result.Updated))
        assertEquals("The vault could not be updated. Nothing changed.",
            VaultCopy.updateResult(com.fullselfbrowsing.phone.vault.VaultRewrap.Result.Failed))
        assertEquals(VaultCopy.NO_SCREEN_LOCK, VaultCopy.updateResult(com.fullselfbrowsing.phone.vault.VaultRewrap.Result.NoScreenLock))
        for (result in com.fullselfbrowsing.phone.vault.VaultRewrap.Result.entries) {
            assertTrue(result.name, VaultCopy.updateResult(result).isNotBlank())
        }
        // Review IN-02: a stored key this version cannot read gets one line of its own, before the screen-lock line and
        // the update, and no import, export or nudge; Delete vault stays.
        val unknown = card.substringAfter("if (status.wrapKind == WrapKind.Unknown) {").substringBefore("\n    }\n")
        assertTrue(unknown.contains("Panel { Text(VaultCopy.UNKNOWN_VERSION) }"))
        assertTrue(unknown.contains("return"))
        assertTrue(card.indexOf("if (status.wrapKind == WrapKind.Unknown) {") in 0 until card.indexOf("if (!status.screenLock) {"))
        assertTrue(unlocked.contains("val keyGone = status.recovery == VaultRecovery.Step.OfferNewVault"))
        assertTrue(unlocked.contains("val canTransfer = !keyGone && status.wrapKind != WrapKind.Unknown"))
        assertTrue(unlocked.contains("if (!keyGone) {\n        TextButton({ say(\"\"); confirmDelete = true }"))
        assertTrue(VaultCopy.UNKNOWN_VERSION.startsWith("This version of FSB cannot read the vault on this phone"))
        assertTrue(VaultCopy.UNKNOWN_VERSION.contains("update FSB on this phone"))
        assertTrue(VaultCopy.UNKNOWN_VERSION.endsWith("Otherwise Delete vault starts again."))
        assertFalse(VaultCopy.UNKNOWN_VERSION.contains("no key"))
        // The lines a vault not yet updated still reads stay true for it (A-06).
        assertTrue(VaultCopy.MOVE_BODY.contains("a vault not yet updated asks once more to save them"))
    }

    @Test fun theFingerprintCopyIsTheOwners() {
        assertEquals("Unlock with fingerprint or face", VaultCopy.BIOMETRIC_SWITCH)
        assertEquals("Set up a fingerprint in Android settings to use this.", VaultCopy.BIOMETRIC_UNAVAILABLE)
        assertEquals("Unlock with fingerprint", VaultCopy.BIOMETRIC_UNLOCK)
        assertEquals("Use PIN", VaultCopy.USE_PIN)
        assertEquals("Your fingerprints changed. Enter your PIN, then turn on fingerprint unlock again.", VaultCopy.BIOMETRIC_CHANGED)
        assertEquals("Enter all 6 digits", VaultCopy.allDigits(VaultLock.LENGTH))
    }

    /**
     * The import and export screens (D-06, D-07): pickers for any type, each launched only under a picker hold
     * (binding answer 8) that a failed launch releases, and each answer dropped once the tab locked.
     */
    @Test fun everyPickerOpensUnderAHoldAndTheExportDeletesAFailedDocument() {
        val transfer = source("shell/VaultTransfer.kt")
        assertEquals(2, Regex("rememberLauncherForActivityResult\\(ActivityResultContracts\\.OpenDocument\\(\\)\\)").findAll(transfer).count())
        assertTrue(transfer.contains("databasePicker.launch(arrayOf(\"*/*\"))"))
        assertTrue(transfer.contains("keyFilePicker.launch(arrayOf(\"*/*\"))"))
        assertTrue(transfer.contains("rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(\"application/octet-stream\"))"))
        // Named, so a coroutine's scope.launch( does not count.
        for (launcher in listOf("databasePicker", "keyFilePicker", "exportPicker")) {
            val call = "$launcher.launch("
            assertEquals(call, 1, Regex(Regex.escape(call)).findAll(transfer).count())
            val at = transfer.indexOf(call)
            val hold = transfer.lastIndexOf("VaultLock.holdForPicker(SystemClock.elapsedRealtime())", at)
            assertTrue(call, hold >= 0)
            // In the same block: no brace closes the hold's block before the launch, and nothing else launches between.
            var depth = 0
            for (char in transfer.substring(hold, at)) {
                if (char == '{') depth++
                if (char == '}') depth--
                assertTrue(call, depth >= 0)
            }
            val between = transfer.substring(hold, at)
            assertFalse(call, between.contains(".launch("))
            assertFalse(call, between.contains("fun "))
            // A launch that throws gives the hold back.
            val handler = transfer.substring(at).substringAfter("catch (").substringBefore("}")
            assertTrue(call, handler.contains("VaultLock.releaseHold()"))
        }
        // Every answer gives the hold back first, and is dropped after a lock.
        assertEquals(3, Regex("\\{ uri ->\\s+VaultLock\\.releaseHold\\(\\)").findAll(transfer).count())
        assertTrue(transfer.contains("if (uri == null || pending != VaultLock.generation) {"))
        assertTrue(transfer.contains("if (uri == null || pending != VaultLock.generation) return@rememberLauncherForActivityResult"))
        assertTrue(transfer.contains("val taken = ExportHolder.take(VaultLock.generation)"))
        // The import's files are read capped and off the main thread.
        assertTrue(transfer.contains("readCapped(it, max)"))
        assertTrue(transfer.contains("read(context, file, KdbxHeaderCheck.Limits.MAX_FILE_BYTES)"))
        assertTrue(transfer.contains("read(context, key, KdbxHeaderCheck.Limits.MAX_KEY_FILE_BYTES)"))
        assertTrue(transfer.contains("withContext(Dispatchers.IO)"))
        // The export is written whole or deleted, and its bytes are zeroed either way.
        val writer = transfer.substringAfter("private object ExportWriter {").substringBefore("\n}\n")
        assertTrue(writer.contains("context.contentResolver.openOutputStream(uri, \"wt\")"))
        assertTrue(writer.contains("if (!written) {"))
        assertTrue(writer.substringAfter("if (!written) {").contains("DocumentsContract.deleteDocument(context.contentResolver, uri)"))
        assertTrue(writer.substringAfter("} finally {").substringBefore("}").contains("file?.wipe()"))
    }

    /**
     * Amendment 16: the screen stays on while a database opens, and every way out clears the flag. Not at the
     * consent question, where nothing runs and the screen must still time out and lock the tab.
     */
    @Test fun theScreenStaysOnOnlyWhileTheDatabaseOpens() {
        val transfer = source("shell/VaultTransfer.kt")
        val effect = transfer.substringAfter("DisposableEffect(activity, opening) {").substringBefore("\n    }\n")
        assertTrue(effect.contains("if (opening) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)"))
        assertTrue(effect.substringAfter("onDispose {").contains("clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)"))
        val opening = transfer.substringAfter("val opening = ").substringBefore("\n    DisposableEffect")
        for (stage in listOf("Checking", "Opening", "Reading")) assertTrue(stage, opening.contains("ImportStage.$stage"))
        for (stage in listOf("NeedsConsent", "Preview", "Idle", "Failed")) assertFalse(stage, opening.contains("ImportStage.$stage"))
        // Nowhere else: one add and one clear.
        assertEquals(2, Regex("FLAG_KEEP_SCREEN_ON").findAll(transfer).count())
    }

    /** A transfer the tab cannot show while recovery offers a new vault is dropped, so it never opens later unasked. */
    @Test fun aTransferTheTabCannotShowIsDroppedNotKeptForLater() {
        val tab = source("shell/VaultTab.kt")
        val unlocked = tab.substringAfter(
            "val canTransfer = status.recovery != VaultRecovery.Step.OfferNewVault && status.wrapKind != WrapKind.Unknown\n")
        assertTrue(unlocked.substringBefore("\n    if (canTransfer && transfer != null) {")
            .contains("LaunchedEffect(canTransfer) { if (!canTransfer) setTransfer(null) }"))
    }

    /** A file within the size limit whose contents are too large is told so, not that the file is over 25 MB. */
    @Test fun contentsTooLargeHaveTheirOwnSentence() {
        val contents = importFailure(com.fullselfbrowsing.phone.vault.ImportRunner.CONTENT_TOO_LARGE, twofish = false)
        assertEquals("This database's contents are too large to open on this phone.", contents)
        assertFalse(contents.contains("25"))
        assertEquals(VaultCopy.openFailure("too_large", false), importFailure("too_large", twofish = false))
        assertEquals(VaultCopy.openFailure("cipher", true), importFailure("cipher", twofish = true))
        assertTrue(source("shell/VaultTransfer.kt").contains("val failure = if (stage == ImportStage.Failed) importFailure(ImportRunner.failure, twofish) else \"\""))
    }

    /** Only an import that changed the vault arms the backup nudge; one that changed nothing leaves it as it was. */
    @Test fun anImportArmsTheBackupNudgeOnlyWhenItChangedTheVault() {
        val transfer = source("shell/VaultTransfer.kt")
        val done = transfer.substringAfter("ImportRunner.finish()").substringBefore("say(VaultCopy.importDone(")
        assertTrue(done.contains("if (stats.changedVault) BackupNudge.armed = true"))
        assertEquals(1, Regex("BackupNudge\\.armed = true").findAll(transfer).count())
    }

    /**
     * The sentence that the phone finishes the work in the background shows only while the key derivation runs, not at
     * the consent question, where Cancel drops a job that never started; a job queued behind a dropped one says so.
     */
    @Test fun theBackgroundSentenceShowsOnlyWhileTheKeyDerivationRuns() {
        val transfer = source("shell/VaultTransfer.kt")
        val consent = transfer.substringAfter("stage == ImportStage.NeedsConsent -> {").substringBefore("\n            }\n")
        assertTrue(consent.contains("VaultCopy.slowOpen(minutes)"))
        assertFalse(consent.contains("SLOW_CANCEL"))
        val running = transfer.substringAfter("stage == ImportStage.Opening || stage == ImportStage.Reading -> {").substringBefore("\n            }\n")
        assertTrue(running.contains("Text(VaultCopy.SLOW_CANCEL"))
        assertEquals(1, Regex("VaultCopy\\.SLOW_CANCEL").findAll(transfer).count())
        assertTrue(transfer.contains("val behind by ImportRunner.behind.collectAsState()"))
        assertTrue(transfer.contains("behind && (stage == ImportStage.Checking || stage == ImportStage.Opening) ->\n                Text(WAITING_FOR_EARLIER"))
    }

    /**
     * The export asks for the password first, then the PIN as a counted try and never a fingerprint, then calibrates,
     * makes the file, with no fingerprint once the vault is updated and one biometric before that, and only then opens
     * the save picker. The passphrase is monospace.
     */
    @Test fun theExportChecksThePasswordThenThePinThenMakesTheFileBeforeThePicker() {
        val transfer = source("shell/VaultTransfer.kt")
        val panel = transfer.substringAfter("internal fun ExportPanel(").substringBefore("\n}\n")
        assertTrue(panel.contains(
            "Text(passphrase, Modifier.clearAndSetSemantics { contentDescription = VaultCopy.PASSPHRASE_SHOWN },\n                fontFamily = mono"))
        // The passphrase is drawn once, and never as a plain text node another service could read.
        assertEquals(1, Regex("Text\\(passphrase").findAll(panel).count())
        for (name in listOf("unlockByBiometric", "FingerprintUnlock", "tabKeyPrompt", "VaultTabKey", "authenticateVault")) {
            assertFalse(name, panel.contains(name))
        }
        val submit = panel.substringAfter("fun submit(typed: String) {").substringBefore("\n    }\n")
        val short = submit.indexOf("VaultCopy.passwordTooShort(MIN_EXPORT_PASSWORD_LENGTH)")
        assertTrue(submit.contains("if (password.length < MIN_EXPORT_PASSWORD_LENGTH || password.length > MAX_EXPORT_PASSWORD_LENGTH) {"))
        val differ = submit.indexOf("VaultCopy.PASSWORDS_DIFFER")
        val saveFirst = submit.indexOf("VaultCopy.EXPORT_SAVE_FIRST")
        val check = submit.indexOf("VaultLock.check(context, chars)")
        assertTrue(submit, short in 0 until differ && differ < check && saveFirst in 0 until check)
        assertTrue(submit.contains("PinResult.Ok -> if (alive.get()) exportWith(chosen, started)"))
        assertEquals(2, Regex("exportWith\\(").findAll(panel).count())
        val export = panel.substringAfter("fun exportWith(").substringBefore("\n    }\n")
        val measure = export.indexOf("calibrateIterations(measureOneIteration())")
        val operate = export.indexOf("ops.operate(VaultCopy.EXPORT_PROMPT")
        val held = export.indexOf("ExportHolder.hold(made, started, changes)")
        // The changes the export holds are read before it is made, and the record subtracts them.
        assertTrue(export.indexOf("val changes = withContext(Dispatchers.IO) { VaultStore.backupChanges(context) }") in 0 until operate)
        assertTrue(transfer.contains("VaultStore.recordBackup(context, System.currentTimeMillis(), exported) { recorded ->"))
        val launch = export.indexOf("exportPicker.launch(exportFileName(LocalDate.now()))")
        assertTrue(export, measure in 0 until operate && operate < held && held < launch)
        assertTrue(export.contains("write = false"))
        assertTrue(export.contains("op = VaultOps.export(chosen, iterations)"))
        // The import's Replace asks first.
        val preview = transfer.substringAfter("private fun ImportPreview(").substringBefore("\n}\n")
        assertTrue(preview.contains("ops.operate(VaultCopy.IMPORT_PROMPT"))
        assertTrue(preview.contains("if (mode == ImportMode.Replace) confirmReplace = true else runImport()"))
        assertTrue(preview.contains("write = true"))
    }

    private fun source(name: String): String = File(repo(), "$root/$name").readText()

    private fun repo(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
}
