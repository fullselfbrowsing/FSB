package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.vault.DevicePinHeld
import com.fullselfbrowsing.phone.vault.DevicePinUse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.Modifier
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** Quick task 261216-hhy, D-04 and answers 4, 5, 6 and 8: the Settings tab's words, and how SettingsTab.kt uses them. */
class SettingsCopyTest {
    private val hour = 3_600_000L
    private val day = 24 * hour
    private val now = 1_800_000_000_000L

    @Test
    fun theTerminalNameFollowsTheServersRule() {
        assertEquals("android-3f2a9c1d", SettingsCopy.terminalName("3F2A9C1D-77aa-4b1e-9d0c-5e6f7a8b9c0d"))
        // Punctuation goes before the 8 characters are taken.
        assertEquals("android-3f2a9c1d", SettingsCopy.terminalName("3f-2a_9c.1d:77aa"))
        assertEquals("android-abcdefgh", SettingsCopy.terminalName("ABCDEFGH"))
        // Too little to tell two phones apart, none at all, or longer than the server keys.
        assertEquals("android-legacy", SettingsCopy.terminalName("3f2a-9c1"))
        assertEquals("android-legacy", SettingsCopy.terminalName("abc-def-g"))
        assertEquals("android-legacy", SettingsCopy.terminalName(null))
        assertEquals("android-legacy", SettingsCopy.terminalName("a".repeat(129)))
        assertEquals("android-aaaaaaaa", SettingsCopy.terminalName("a".repeat(128)))
    }

    @Test
    fun theTransportAndTheAddressComeFromTheDial() {
        for (dial in listOf(null, PairingPayload.LOOPBACK)) {
            assertEquals("USB cable", SettingsCopy.transport(dial))
            assertEquals("127.0.0.1:7225", SettingsCopy.address(dial))
        }
        assertEquals("USB cable", SettingsCopy.transport(PairingPayload.LOCALHOST))
        assertEquals("Wi-Fi", SettingsCopy.transport("wss://192.168.1.20:7226"))
        assertEquals("192.168.1.20:7226", SettingsCopy.address("wss://192.168.1.20:7226"))
        // A dial the pairing would refuse is not called Wi-Fi.
        assertEquals("USB cable", SettingsCopy.transport("wss://8.8.8.8:7226"))
    }

    @Test
    fun bindingExpiresAgreesWithTheOverviewsBindingTile() {
        val utc: ZoneId = ZoneOffset.UTC
        val feb14 = LocalDate.of(2027, 2, 14).atTime(9, 30).toInstant(ZoneOffset.UTC).toEpochMilli()
        val beforeFeb14 = feb14 - 59 * day - hour
        // expires at, a secret, the panel's clock
        val cases = listOf(
            Triple(feb14, true, beforeFeb14),
            Triple(now + 5 * hour + hour / 2, true, now),
            Triple(now - 1, true, now),
            Triple(now + 10 * day, false, now),
            Triple(null, false, now),
            Triple(null, true, now),
        )
        for ((expiresAt, hasSecret, clock) in cases) {
            val value = OverviewCopy.bindingValue(expiresAt, hasSecret, clock)
            val caption = OverviewCopy.bindingCaption(expiresAt, hasSecret, clock, utc)
            val expected = if (caption.isEmpty()) value else "$caption ($value left)"
            assertEquals(expected, SettingsCopy.bindingExpires(expiresAt, hasSecret, clock, utc))
        }
        assertEquals("until 14 Feb (59 d left)", SettingsCopy.bindingExpires(feb14, true, beforeFeb14, utc))
        assertTrue(SettingsCopy.bindingExpires(now + 5 * hour + hour / 2, true, now, utc).endsWith(" (5 h left)"))
        assertEquals("Expired", SettingsCopy.bindingExpires(now - 1, true, now, utc))
        assertEquals("—", SettingsCopy.bindingExpires(now + 10 * day, false, now, utc))
        assertEquals("—", SettingsCopy.bindingExpires(null, false, now, utc))
    }

    @Test
    fun deleteAllSaysHowManySavedSessionsWent() {
        assertEquals("Nothing to delete", SettingsCopy.deletedRecordings(0))
        // -1: the journal could not be written, and the rows and their recordings were kept.
        assertEquals("Could not delete the recordings", SettingsCopy.deletedRecordings(-1))
        assertEquals("Deleted 1 saved session", SettingsCopy.deletedRecordings(1))
        assertEquals("Deleted 3 saved sessions", SettingsCopy.deletedRecordings(3))
    }

    @Test
    fun theChoicesReadAsTheyAreOffered() {
        assertEquals("7 days", SettingsCopy.retentionLabel(7))
        assertEquals(listOf("7 days", "30 days", "90 days"), PhoneSettings.RETENTION_CHOICES.map(SettingsCopy::retentionLabel))
        assertEquals("512 MB", SettingsCopy.storageLabel(512))
        assertEquals(listOf("128 MB", "256 MB", "512 MB"), PhoneSettings.STORAGE_CHOICES.map(SettingsCopy::storageLabel))
        assertEquals("10 s", SettingsCopy.approvalLabel(10))
        assertEquals(listOf("10 s", "15 s", "20 s"), PhoneSettings.APPROVAL_CHOICES.map(SettingsCopy::approvalLabel))
        // Review B-IN-08: short chips, so both fit one row on a 360 dp phone at a larger font; the hint has the sizes.
        assertEquals("Standard", SettingsCopy.screenshotLabel(720))
        assertEquals("Sharper", SettingsCopy.screenshotLabel(1080))
        assertEquals(listOf(720, 1080), PhoneSettings.SCREENSHOT_CHOICES)
        assertTrue(SettingsCopy.SCREENSHOT_HINT.startsWith("Standard is up to 720 px on the short edge, Sharper up to 1080 px."))
        // Each label maps back to one choice, so Choice's string selection is unambiguous.
        for (choices in listOf(PhoneSettings.RETENTION_CHOICES, PhoneSettings.STORAGE_CHOICES,
            PhoneSettings.APPROVAL_CHOICES, PhoneSettings.SCREENSHOT_CHOICES)) {
            assertEquals(choices.size, choices.toSet().size)
        }
    }

    @Test
    fun everyStringIsSentenceCaseWithNoExclamationAndNoEmoji() {
        val fields = SettingsCopy::class.java.declaredFields.filter {
            Modifier.isStatic(it.modifiers) && it.type == String::class.java
        }
        assertTrue("found ${fields.size}", fields.size >= 50)
        for (field in fields) {
            field.isAccessible = true
            val text = field.get(null) as String
            assertTrue(field.name, text.isNotEmpty())
            assertFalse(field.name, text.contains("!"))
            assertTrue(field.name, text.first().isUpperCase())
            assertFalse(field.name, hasEmoji(text))
        }
        val unpairs = listOf(true, false).flatMap { on -> listOf(true, false).map { SettingsCopy.unpairBody("android-3f2a9c1d", on, it) } }
        for (text in unpairs + listOf(SettingsCopy.deletedRecordings(2), OverviewCopy.DISCONNECTED, OverviewCopy.RECONNECT,
            OverviewCopy.KILL_SWITCH_CAPTION_NO_CHORD, PlaybackCopy.kept(7))) {
            assertFalse(text, text.contains("!"))
            assertTrue(text, text.first().isUpperCase())
            assertFalse(text, hasEmoji(text))
        }
    }

    @Test
    fun aSaveBeforePriceAsIsReadLeavesTheStoredModelAlone() {
        // Review B-WR-02: Price as is read off the main thread, so a draft can be saved before it is known.
        val files = HashMap<String, MemoryPrefs>()
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
        }
        val before = UsageMeter.current
        UsageMeter.use(null)
        try {
            val usage = context.getSharedPreferences(UsageMeter.PREFS, 0)
            usage.edit().putString(UsageMeter.PRICE_AS, "claude-opus-5-5").apply()
            val unread = SettingsDraft(PhoneAppearance(), PhoneSettings(reconnect = false), null, priceAsRead = false)
            unread.save(context) { _, _ -> }
            assertEquals("claude-opus-5-5", usage.getString(UsageMeter.PRICE_AS, null))
            // The rest of the draft is saved all the same.
            assertFalse(PhoneSettings.read(context).reconnect)
            // Once read, the draft's model is the one saved, a cleared one included.
            unread.copy(priceAsRead = true).save(context) { _, _ -> }
            assertEquals(null, usage.getString(UsageMeter.PRICE_AS, null))
            assertTrue(SettingsDraft(PhoneAppearance(), PhoneSettings(), null).priceAsRead)
        } finally {
            UsageMeter.use(before)
        }
    }

    @Test
    fun theVolumeHintNamesTheNotificationsKillOnlyWhileItCanShow() {
        // Review B-WR-01: with the chord off, the notification's Kill is there only while notifications are allowed
        // and the Agent channel is not blocked. Kill Switch on Overview is the one kill the hint always names.
        val hints = listOf(null, false, true).map(SettingsCopy::volumeHint)
        for (hint in hints) {
            assertTrue(hint, hint.startsWith("Kill Switch on Overview always works"))
            assertFalse(hint, hint.contains("always work."))
            assertFalse(hint, Regex("notification.s Kill always").containsMatchIn(hint))
        }
        assertEquals("Kill Switch on Overview always works.", SettingsCopy.volumeHint(null))
        assertFalse(SettingsCopy.volumeHint(false).contains("Kill in the notification works"))
        assertTrue(SettingsCopy.volumeHint(false).contains("Notifications are off"))
        assertTrue(SettingsCopy.volumeHint(true).contains("Kill in the notification works while notifications stay on."))
        // Notifications allowed and the Agent channel not blocked; a channel not made yet is made when FSB starts.
        assertTrue(agentNotificationAllowed(true, null))
        assertTrue(agentNotificationAllowed(true, 3))
        assertFalse(agentNotificationAllowed(true, 0))
        assertFalse(agentNotificationAllowed(false, 3))
        assertFalse(agentNotificationAllowed(false, null))

        val tab = repoFile("$shell/SettingsTab.kt")
        assertTrue(tab.contains("Hint(SettingsCopy.volumeHint(notificationShows), warn = !draft.phone.volumeKill && notificationShows == false)"))
        assertFalse(tab.contains("SettingsCopy.VOLUME_HINT"))
        // The Notifications switch reads the same state, and both system reads happen off the main thread.
        assertTrue(tab.contains("NotificationsRow(notificationShows)"))
        assertTrue(tab.contains("Toggle(SettingsCopy.NOTIFICATIONS, shows == true)"))
        val io = blocks(tab, "withContext(Dispatchers.IO) {")
        for (read in listOf("areNotificationsEnabled()", "getNotificationChannel(AgentNotifier.CHANNEL)")) {
            val at = Regex(Regex.escape(read)).findAll(tab).map { it.range.first }.toList()
            assertEquals(read, 1, at.size)
            assertTrue("$read is inside withContext(Dispatchers.IO)", io.any { at.single() in it })
        }
    }

    @Test
    fun theGroupsComeInTheOrderTheOwnerChose() {
        assertEquals(listOf("Appearance", "Connection", "Sessions and storage", "Agent and safety", "Privacy and telemetry", "Data and about"),
            SettingsCopy.GROUPS)
    }

    /**
     * Quick task 261221-8yq: the two reporting switches. Both go through the draft, and diagnostics shows off and cannot
     * be moved while usage is off, with its own choice kept under it.
     */
    @Test
    fun thePrivacyGroupHasTheTwoReportingSwitchesAndThePolicy() {
        assertEquals("Send anonymous usage data", SettingsCopy.USAGE_REPORTS)
        assertEquals("Share failure diagnostics", SettingsCopy.FAILURE_REPORTS)
        assertEquals("Disabled while usage reporting is off", SettingsCopy.FAILURE_REPORTS_OFF)
        assertEquals("Read full policy", SettingsCopy.POLICY)
        assertTrue(SettingsCopy.USAGE_REPORTS_HINT.startsWith("Tokens used, MCP client name, active agent count."))
        assertTrue(SettingsCopy.USAGE_REPORTS_HINT.contains("No screen content, app names, prompts or typed text."))
        assertTrue(SettingsCopy.FAILURE_REPORTS_HINT.endsWith("These reports exclude screen content, transcripts and tool inputs."))
        val tab = repoFile("$shell/SettingsTab.kt")
        val group = tab.substringAfter("Group(SettingsCopy.PRIVACY) {").substringBefore("\n        }\n")
        val steps = listOf(
            "val usage = draft.phone.usageReports",
            "Toggle(SettingsCopy.USAGE_REPORTS, usage) { setPhone(draft.phone.copy(usageReports = it)) }",
            "Hint(SettingsCopy.USAGE_REPORTS_HINT)",
            "Toggle(SettingsCopy.FAILURE_REPORTS, usage && draft.phone.failureReports, enabled = usage) {",
            "setPhone(draft.phone.copy(failureReports = it))",
            "Hint(if (usage) SettingsCopy.FAILURE_REPORTS_HINT else SettingsCopy.FAILURE_REPORTS_OFF)",
            "InstallIdRow()",
            "Secondary(SettingsCopy.POLICY) {",
            "openPage(context, Intent(Intent.ACTION_VIEW, Uri.parse(POLICY_URL)), SettingsCopy.NO_BROWSER)",
        )
        val at = steps.map { group.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertTrue(tab.contains("const val POLICY_URL = \"https://full-selfbrowsing.com/privacy#telemetry-disclosure\""))
        // The switch itself takes the state, not only its colours.
        val toggle = repoFile("$shell/ControlPanel.kt").substringAfter("internal fun Toggle(").substringBefore("\n}\n")
        assertTrue(toggle.contains(".toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = change)"))
        assertTrue(toggle.contains("Switch(checked, null, enabled = enabled)"))
        // The install ID is only read, shown whatever the switches say, and never given to an agent's settings tool.
        val row = tab.substringAfter("private fun InstallIdRow() {").substringBefore("\n}\n")
        assertTrue(row.contains("InstallIdentity(TelemetryGate.storeOf(context)).stored()"))
        assertTrue(row.contains("ClipData.newPlainText(SettingsCopy.INSTALL_ID, id)"))
        assertFalse(row.contains("getOrCreate"))
        assertFalse(repoFile("$shell/AgentSettings.kt").contains("nstallId"))
        // The save applies a flip itself, after it is stored: the service may be off.
        val save = tab.substringAfter("    fun save(\n        context: Context,").substringBefore("\n    }\n")
        assertTrue(save.indexOf("phone.save(context)") in 0 until save.indexOf("TelemetryGate.of(context).check()"))
    }

    @Test
    fun eachConfirmSaysWhatGoesAndWhatStays() {
        // Review B-WR-03: Unpair's confirm says what happens in the case it is in.
        val name = "android-3f2a9c1d"
        // FSB on in Accessibility and bound: the connection closes, and FSB stays on.
        val live = SettingsCopy.unpairBody(name, serviceOn = true, bound = true)
        assertTrue(live.startsWith("This phone forgets its pairing and disconnects from the terminal. FSB stays on in Accessibility."))
        assertTrue(live.contains("To use the agent again, scan a new code."))
        // FSB on, not bound: no connection is claimed.
        val idle = SettingsCopy.unpairBody(name, serviceOn = true, bound = false)
        assertTrue(idle.startsWith("This phone forgets its stored pairing. It is not connected to the terminal now. FSB stays on in Accessibility."))
        // FSB off in Accessibility, the case amendment 16 names: nothing is connected, and nothing is said to be on.
        for (bound in listOf(true, false)) {
            val off = SettingsCopy.unpairBody(name, serviceOn = false, bound = bound)
            assertFalse(off, off.contains("disconnects"))
            assertFalse(off, off.contains("stays on in Accessibility"))
            assertFalse(off, off.contains("Accessibility stays on"))
            assertTrue(off, off.contains("It is not connected to the terminal now."))
            assertTrue(off, off.contains("FSB stays off in Accessibility."))
            assertTrue(off, off.contains("To use the agent again, turn FSB on and scan a new code."))
        }
        // Every case says what stays, and names the terminal's forget command (answer 4).
        for (on in listOf(true, false)) for (bound in listOf(true, false)) {
            val body = SettingsCopy.unpairBody(name, on, bound)
            assertTrue(body, body.contains("Your recordings, saved logins and app memory stay on this phone."))
            assertTrue(body, body.endsWith(" The terminal lists this phone as $name, or a longer form of it, until you run pair --phone --forget $name there."))
        }
        assertTrue(SettingsCopy.DELETE_ALL_BODY.contains("A session being recorded right now, your pairing, saved logins and app memory stay."))
        assertTrue(SettingsCopy.CLEAR_MEMORY_BODY.contains("Your recordings, pairing and saved logins stay."))
        assertTrue(SettingsCopy.RESET_BODY.contains("Price as, recordings and app memory stay."))
        for (body in listOf(SettingsCopy.DELETE_ALL_BODY, SettingsCopy.CLEAR_MEMORY_BODY, SettingsCopy.RESET_BODY)) {
            assertTrue(body, body.endsWith("This cannot be undone."))
        }
    }

    /**
     * Quick task 261216-tr0, plan 2 (R3, W2, I-e): Settings shows the Lock screen PIN's status only. Its line sends the
     * owner to the Vault tab to add the PIN, or, after a failed unlock, to check it before saving it there again.
     */
    @Test
    fun theLockScreenPinRowShowsItsStatusAndSendsTheOwnerToTheVaultTab() {
        val none = DevicePinHeld.None
        val usable = DevicePinHeld.Usable
        fun use(copy: Boolean, tripped: Boolean = false) = DevicePinUse(copy = copy, tripped = tripped)
        assertEquals(SettingsCopy.LOCK_PIN_ADD to false, SettingsCopy.lockPinLine(none, use(copy = false), on = true))
        // Review 2A IN-02: the breaker's line comes first, whatever the vault holds, the copy and the switch say.
        for (held in DevicePinHeld.entries) for (copy in listOf(true, false)) for (on in listOf(true, false)) {
            assertEquals(SettingsCopy.LOCK_PIN_DISABLED to true, SettingsCopy.lockPinLine(held, use(copy, tripped = true), on))
        }
        assertEquals(null, SettingsCopy.lockPinLine(usable, use(copy = true), on = true))
        // D2: with the switch off FSB keeps no copy, and says so rather than asking for one.
        for (held in DevicePinHeld.entries) for (copy in listOf(true, false)) {
            assertEquals(SettingsCopy.LOCK_PIN_OFF to false, SettingsCopy.lockPinLine(held, use(copy), on = false))
        }
        assertTrue(SettingsCopy.LOCK_PIN_OFF.contains("keeps no copy"))
        // Review 2B WR-05: an entry FSB would not type says why, and never sends the owner to add one they have.
        assertEquals(SettingsCopy.LOCK_PIN_MANY to true, SettingsCopy.lockPinLine(DevicePinHeld.Many, use(copy = false), on = true))
        assertEquals(SettingsCopy.LOCK_PIN_UNUSABLE to true, SettingsCopy.lockPinLine(DevicePinHeld.Unusable, use(copy = false), on = true))
        // D1: a usable entry no owner's action armed (an import, a desktop edit, a fail-closed removal) is not in use yet.
        assertEquals(SettingsCopy.LOCK_PIN_NOT_IN_USE to true, SettingsCopy.lockPinLine(usable, use(copy = false), on = true))
        assertTrue(SettingsCopy.LOCK_PIN_NOT_IN_USE.contains("save it again in the Vault tab"))
        assertTrue(SettingsCopy.LOCK_PIN_UNUSABLE.contains("4 to 16 digits"))
        // Saved is the vault's one usable PIN, as the Vault tab's entry says Saved; not one it would not type.
        assertTrue(SettingsCopy.lockPinSaved(usable, use(copy = false)))
        assertTrue(SettingsCopy.lockPinSaved(usable, use(copy = true)))
        for (held in listOf(DevicePinHeld.Many, DevicePinHeld.Unusable)) for (copy in listOf(true, false)) {
            assertFalse(SettingsCopy.lockPinSaved(held, use(copy)))
        }
        assertFalse(SettingsCopy.lockPinSaved(none, use(copy = false)))
        assertEquals("Lock screen PIN", SettingsCopy.LOCK_PIN)
        assertEquals("Not saved", SettingsCopy.LOCK_PIN_NOT_SAVED)
        assertTrue(SettingsCopy.LOCK_PIN_ADD.contains("Vault tab"))
        assertTrue(SettingsCopy.LOCK_PIN_DISABLED.contains("matches your current lock screen PIN"))
        assertTrue(SettingsCopy.LOCK_PIN_DISABLED.contains("Vault tab"))
        assertTrue(SettingsCopy.LOCK_PIN_HINT.contains("hidden from agents"))
        // D2: the copy that works while locked exists only while the switch is on, and the hint says so.
        assertTrue(SettingsCopy.LOCK_PIN_HINT.contains("While this is on, FSB also keeps one encrypted copy"))
        assertTrue(SettingsCopy.AUTO_UNLOCK_HINT.contains("FSB enters your lock screen PIN"))
        assertFalse(SettingsCopy.AUTO_UNLOCK_HINT.contains("real device PIN"))
        // The row only reads, on the vault thread behind anything queued before it: no field, no save, no clear, nothing
        // written. It reads again when the saved switch moves the copy, and each time the app comes back.
        val row = repoFile("$shell/LockPinRow.kt")
        assertTrue(row.contains("SettingsCopy.lockPinLine(status.held, status.use, on)?.let { (text, warn) -> Hint(text, warn = warn) }"))
        assertTrue(row.contains("if (SettingsCopy.lockPinSaved(status.held, status.use)) SettingsCopy.LOCK_PIN_SAVED else SettingsCopy.LOCK_PIN_NOT_SAVED"))
        assertTrue(row.contains("Hint(SettingsCopy.LOCK_PIN_HINT)"))
        assertTrue(row.contains("val on = phoneSettings().autoUnlock"))
        assertTrue(row.contains("val moved by VaultStore.devicePinChanged.collectAsState()"))
        assertTrue(row.contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }"))
        assertTrue(row.contains("DisposableEffect(on, moved, resumes) {"))
        assertTrue(row.contains("VaultStore.devicePinStatus(context) { held, use -> if (live) state = LockPinState(held, use) }"))
        for (never in listOf("OutlinedTextField", "TextButton", ".edit()", "LockPinVault", "autoUnlockSwitched",
            "rememberCoroutineScope", "LocalActivity")) {
            assertFalse(never, row.contains(never))
        }
    }

    /**
     * Review 2 fix pass 1, D1 and D2: Settings' save is where the switch acts on the Lock screen PIN's locked-usable
     * copy. Off clears it at once, with no vault opened, and again behind any run in flight; turning it on opens the
     * vault once, unprompted, as an Arm. The status line reads it again after either.
     */
    @Test
    fun theSwitchClearsTheCopyWhenOffAndWritesItOnlyWhenTurnedOn() {
        val tab = repoFile("$shell/SettingsTab.kt")
        val save = tab.substringAfter("    fun save(\n        context: Context,").substringBefore("\n    }\n")
        assertTrue(save.contains("switched: (Context, Boolean) -> Unit = { into, on -> VaultStore.autoUnlockSwitched(into, on) },"))
        assertTrue(save.indexOf("val wasOn = PhoneSettings.read(context).autoUnlock") in 0 until save.indexOf("phone.save(context)"))
        assertTrue(save.indexOf("phone.save(context)") < save.indexOf("switched(context, false)"))

        // Behaviourally: every save with it off clears, only a save that turns it on writes, and one that keeps it on
        // does nothing.
        val files = HashMap<String, MemoryPrefs>()
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
        }
        val calls = mutableListOf<Boolean>()
        fun saved(on: Boolean) = SettingsDraft(PhoneAppearance(), PhoneSettings(autoUnlock = on), null, priceAsRead = false)
            .save(context) { _, turned -> calls += turned }
        saved(false)
        assertEquals(listOf(false), calls)
        saved(true)
        assertEquals(listOf(false, true), calls)
        saved(true)
        assertEquals("kept on: nothing", listOf(false, true), calls)
        saved(false)
        saved(false)
        assertEquals(listOf(false, true, false, false), calls)

        val store = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt")
        val switched = store.substringAfter("    fun autoUnlockSwitched(context: Context, on: Boolean) {").substringBefore("\n    }\n")
        val off = switched.substringAfter("if (!on) {").substringBefore("return")
        assertTrue(off.indexOf("dropCopy(app)") in 0 until off.indexOf("executor.execute"))
        assertTrue(off.contains("executor.execute { dropCopy(app); main.post { moved() } }"))
        assertFalse("turning it off opens no vault", off.contains("runUnprompted"))
        assertTrue(switched.contains("runUnprompted(app, write = false, op = { OpResult(Unit, devicePin = DevicePinAction.Arm) }) { moved() }"))
        // The service's start drops a copy the switch, the screen lock or its version no longer allows (D2, D5, D6).
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt")
        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        assertTrue(connected.contains("VaultStore.tidyDevicePin(this)"))
        val tidy = store.substringAfter("    fun tidyDevicePin(context: Context) {").substringBefore("\n    }\n")
        assertTrue(tidy.contains("executor.execute { LockPinVault.tidy(app, copyAllowed(app)) }"))
    }

    @Test
    fun theHintsSayWhatTheOwnerWasPromised() {
        assertTrue(SettingsCopy.SCREENSHOT_HINT.contains("about twice the tokens on models that read high-resolution images"))
        assertEquals("Applies to calls from now on.", SettingsCopy.PRICE_AS_HINT)
        // Amendment 17: card payments and capabilities keep their own 40 s, so no single wait is claimed.
        assertFalse(SettingsCopy.APPROVAL_HINT.contains("30 s"))
        assertFalse(SettingsCopy.APPROVAL_HINT.contains("waits"))
        assertEquals("At most 30 sessions are kept.", SettingsCopy.KEEP_HINT)
        // Review B-IN-09: the storage hint says MB are MiB, and why the largest limit is never reached, from the
        // recorder's own caps.
        val mib = 1024L * 1024L
        assertEquals(512 * mib, PhoneSettings(storageMb = 512).storageBytes)
        assertTrue(SettingsCopy.STORAGE_HINT.startsWith("The oldest recordings go first. Sizes are in MiB."))
        val caps = "At most ${RecordingStore.MAX_RECORDINGS} recordings of up to ${RecordingStore.MAX_RECORDING_BYTES / mib} MiB each are kept"
        assertTrue(SettingsCopy.STORAGE_HINT, SettingsCopy.STORAGE_HINT.contains(caps))
        val largest = PhoneSettings.STORAGE_CHOICES.max()
        assertTrue(SettingsCopy.STORAGE_HINT.endsWith("so $largest MB is never reached."))
        assertTrue(RecordingStore.MAX_RECORDINGS * RecordingStore.MAX_RECORDING_BYTES < largest * mib)
        assertTrue(SettingsCopy.KEEP_HINT.contains("${RecordingStore.MAX_RECORDINGS} sessions"))
        assertEquals("Off: after a drop, the phone waits until you tap Reconnect on Overview.", SettingsCopy.RECONNECT_HINT)
        assertEquals("Each agent’s default model", SettingsCopy.EACH_AGENT_DEFAULT)
        assertEquals("Volume down ×3 kills the agent", SettingsCopy.VOLUME)
    }

    @Test
    fun theTabUsesTheCopyAndKeepsTheSecretAndTheMainThreadOutOfIt() {
        val tab = repoFile("$shell/SettingsTab.kt")
        // The six groups, in order, and the version line after the last of them.
        val groups = listOf("APPEARANCE", "CONNECTION", "SESSIONS", "AGENT", "PRIVACY", "DATA").map { tab.indexOf("Group(SettingsCopy.$it)") }
        assertTrue(groups.toString(), groups.all { it >= 0 })
        assertEquals(groups.sorted(), groups)
        assertTrue(tab.indexOf("Text(\"▽\"") > groups.last())
        // The secret and the Wi-Fi fingerprint are never read here.
        assertFalse(tab.contains("readSecret"))
        assertFalse(tab.contains("readFingerprint"))
        // Amendment 19: the Connection rows are the tab's own, with the name and the address in monospace.
        assertTrue(tab.contains("private fun ConnectionRow(label: String, value: String, monospace: Boolean)"))
        val row = tab.substringAfter("private fun ConnectionRow(").substringBefore("\n}\n")
        assertTrue(row.contains("fontFamily = if (monospace) mono else null"))
        // Review B-WR-05: each call is cut at its own closing parenthesis, so its monospace argument is inside it.
        for (label in listOf("LISTED_AS", "ADDRESS")) {
            val call = call(tab, "ConnectionRow(SettingsCopy.$label,")
            assertTrue(call, call.endsWith(", monospace = true)"))
        }
        for (label in listOf("PAIRED_OVER", "BINDING_EXPIRES")) {
            val call = call(tab, "ConnectionRow(SettingsCopy.$label,")
            assertTrue(call, call.endsWith(", monospace = false)"))
            assertFalse(call, call.contains("monospace = true"))
        }
        assertEquals(4, Regex(Regex.escape("ConnectionRow(SettingsCopy.")).findAll(tab).count())
        // Unpair runs on the main thread; the other three off it, each called once.
        assertTrue(tab.contains("SettingsActions.unpair(context)"))
        // Review B-WR-03: Unpair is offered once the binding's record is read, so its confirm always has the name,
        // and the confirm follows whether FSB is on and bound.
        assertTrue(tab.contains("if (paired && name != null) {"))
        assertTrue(tab.contains("SettingsCopy.unpairBody(name, serviceOn, bound)"))
        assertTrue(tab.contains("val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null"))
        assertTrue(tab.contains("val bound by HandsetState.bound.collectAsState()"))
        for (call in listOf("SettingsActions.deleteAllRecordings(context)", "SettingsActions.clearAppMemory(context)",
            "SettingsActions.resetUsage(context)")) {
            assertEquals(call, 1, Regex(Regex.escape(call)).findAll(tab).count())
            assertTrue(call, tab.contains("withContext(Dispatchers.IO) { $call }"))
            // Review B-IN-01: the action and its toast are not cancelled when the tab leaves the screen.
            val at = tab.indexOf(call)
            val held = blocks(tab, "withContext(NonCancellable) {").singleOrNull { at in it }
            assertTrue("$call runs inside withContext(NonCancellable)", held != null)
            assertTrue(call, tab.substring(held!!.first, held.last + 1).contains("toast("))
        }
        assertEquals(3, Regex(Regex.escape("withContext(NonCancellable) {")).findAll(tab).count())
        assertTrue(tab.contains("Toast.makeText(context.applicationContext, text, Toast.LENGTH_SHORT)"))
        // The Notifications switch asks through the activity's open-ask path, otherwise opens the system page.
        assertTrue(tab.contains("NotificationAsk.askFromSettings("))
        assertTrue(tab.contains("askForNotificationsFromSettings()"))
        assertTrue(tab.contains("LocalActivity.current as? ConsentActivity"))
        assertTrue(tab.contains("Settings.ACTION_APP_NOTIFICATION_SETTINGS"))
        assertTrue(tab.contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME)"))
        assertTrue(tab.contains("Settings.ACTION_ACCESSIBILITY_SETTINGS"))
        // Review B-IN-05: both system pages and the policy open through one guarded call, never a bare startActivity.
        assertTrue(tab.contains("openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)"))
        assertTrue(tab.contains("openPage(context, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)"))
        assertEquals(1, Regex(Regex.escape("startActivity(")).findAll(tab).count())
        val open = tab.substringAfter("private fun openPage(").substringBefore("\n}\n")
        assertTrue(open.contains("runCatching { context.startActivity(intent) }.onFailure {"))
        assertTrue(open.contains("SettingsCopy.NO_SETTINGS_PAGE"))
        // Pitfall 5: the usage file changes on every agent call; only Price as, or a clear, reaches the draft.
        assertTrue(tab.contains("if (key == UsageMeter.PRICE_AS || key == null)"))
        // Review B-WR-02: that file holds every usage bucket, so it is opened and first read only off the main thread.
        val io = blocks(tab, "withContext(Dispatchers.IO) {")
        val opens = Regex(Regex.escape("getSharedPreferences(UsageMeter.PREFS")).findAll(tab).map { it.range.first }.toList()
        assertEquals(1, opens.size)
        for (open in opens) assertTrue("the usage prefs open at $open is inside withContext(Dispatchers.IO)", io.any { open in it })
        val priceAs = tab.substringAfter("private fun savedPriceAs(").substringBefore("\n}\n")
        assertTrue(priceAs.contains("context.getSharedPreferences(UsageMeter.PREFS, Context.MODE_PRIVATE).also { storedPriceAs(it) }"))
        assertFalse(priceAs.contains("remember(context) { context.getSharedPreferences"))
        // An installed meter gives the value at once; otherwise the row waits for the read.
        assertTrue(priceAs.contains("UsageMeter.current?.let { true to it.priceAs() } ?: (false to null)"))
        assertTrue(tab.contains("PriceAsRow(draft.priceAs, draft.priceAsRead)"))
        assertTrue(tab.contains(".clickable(enabled = read, role = Role.Button)"))
        // The meter reads its store when it installs, so only ever off the main thread.
        val installs = Regex("UsageMeter\\.install\\(").findAll(tab).count()
        assertTrue(installs >= 1)
        assertEquals(installs, Regex(Regex.escape("withContext(Dispatchers.IO) { UsageMeter.install(")).findAll(tab).count())
        // One draft through the panel's Save bar: every choice goes through change.
        assertTrue(tab.contains("internal data class SettingsDraft(val look: PhoneAppearance, val phone: PhoneSettings, val priceAs: String?,\n    val priceAsRead: Boolean = true)"))
        assertTrue(tab.contains("if (priceAsRead) UsageMeter.savePriceAs(context, priceAs)"))
        // No clock of its own: the panel's now is passed in.
        assertFalse(tab.contains("System.currentTimeMillis()"))
    }

    @Test
    fun theProtectedSessionsBlockShowsOnlyInDebugBuilds() {
        // Quick task 261216-j18, D-01: the block sits in Agent and safety, after Price as, in debug builds only.
        val tab = repoFile("$shell/SettingsTab.kt")
        val agent = tab.substringAfter("Group(SettingsCopy.AGENT) {").substringBefore("Group(SettingsCopy.DATA)")
        val call = "if (BuildConfig.DEBUG) ProtectedSessions(draft.phone) { setPhone(it) }"
        assertTrue(agent.indexOf("PriceAsRow(") in 0 until agent.indexOf(call))
        assertEquals(1, Regex(Regex.escape("ProtectedSessions(draft.phone)")).findAll(tab).count())
        assertEquals(1, Regex(Regex.escape("BuildConfig.DEBUG")).findAll(tab).count())
        // The three switches in order, each through the draft and each with its hint, then the PIN's row.
        val block = tab.substringAfter("private fun ProtectedSessions(phone: PhoneSettings, set: (PhoneSettings) -> Unit) {")
            .substringBefore("\n}\n")
        val steps = listOf(
            "Text(SettingsCopy.PROTECTED)",
            "Toggle(SettingsCopy.WAKE, phone.wakeForAgent) { set(phone.copy(wakeForAgent = it)) }",
            "Hint(SettingsCopy.WAKE_HINT)",
            "Toggle(SettingsCopy.TEST_LOCK, phone.testLock) { set(phone.copy(testLock = it)) }",
            "Hint(SettingsCopy.TEST_LOCK_HINT)",
            "Toggle(SettingsCopy.AUTO_LOGIN, phone.autoLogin) { set(phone.copy(autoLogin = it)) }",
            "Hint(SettingsCopy.AUTO_LOGIN_HINT)",
            "TestPinRow()",
            // Quick task 261216-tr0: the real lock-screen auto-unlock switch and the Lock screen PIN's status row follow.
            "Toggle(SettingsCopy.AUTO_UNLOCK, phone.autoUnlock) { set(phone.copy(autoUnlock = it)) }",
            "Hint(SettingsCopy.AUTO_UNLOCK_HINT)",
            "LockPinRow()",
        )
        val at = steps.map { block.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertEquals(4, Regex(Regex.escape("Toggle(")).findAll(block).count())
        assertFalse(block.contains("startActivity("))
        assertFalse(block.contains("Group("))
        // The groups and the one guarded page open.
        assertEquals(6, Regex(Regex.escape("Group(SettingsCopy.")).findAll(tab).count())
        assertEquals(1, Regex(Regex.escape("startActivity(")).findAll(tab).count())

        // The PIN is made on the first save with Test lock screen on, after the switch itself is stored, and only there.
        assertEquals(1, Regex(Regex.escape("TestLockPin.ensure(context)")).findAll(tab).count())
        val save = tab.substringAfter("    fun save(\n        context: Context,").substringBefore("\n    }\n")
        assertTrue(save.indexOf("phone.save(context)") in 0 until save.indexOf("if (phone.testLock) TestLockPin.ensure(context)"))
        // The row reads it off the main thread, once, and never makes one.
        val row = repoFile("$shell/TestPinRow.kt")
        assertEquals(1, Regex(Regex.escape("withContext(Dispatchers.IO) { TestLockPin.read(context) }")).findAll(row).count())
        assertFalse(row.contains("ensure"))
        // Plan check W-H: it reads again on the saved switch and after every write of the PIN, which the save makes
        // after it stores the switch.
        assertTrue(row.contains("val testLock = phoneSettings().testLock"))
        assertTrue(row.contains("val written by TestLockPin.written.collectAsState()"))
        assertTrue(row.contains("produceState<Pair<Boolean, String?>>(false to null, testLock, written)"))
        val ensure = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/session/TestLockPin.kt")
            .substringAfter("fun ensure(context: Context): String {").substringBefore("\n    }\n")
        assertTrue(ensure.indexOf("ensure(prefs(context))") in 0 until ensure.indexOf("writes.value = writes.value + 1"))
        // No PIN: the hint only. A PIN: the digits only while shown, and only once the window is FLAG_SECURE.
        assertTrue(row.contains("Hint(SettingsCopy.NO_PIN)"))
        assertTrue(row.contains("Toggle(SettingsCopy.SHOW_PIN, shown) { shown = it }"))
        assertTrue(row.contains("var shown by remember { mutableStateOf(false) }"))
        assertFalse(row.contains("rememberSaveable"))
        // True only while the flag is on: set after the flag is added, and cleared before it goes (review B-IN-04).
        assertTrue(row.contains("var secured by remember { mutableStateOf(false) }"))
        assertTrue(row.indexOf("secured = false") in 0 until row.indexOf("activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        assertTrue(row.indexOf("secured = true") > row.indexOf("activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
        assertTrue(row.contains("if (shown && secured) {"))
        assertTrue(row.contains("Text(stored, fontFamily = mono"))

        assertEquals("Protected sessions", SettingsCopy.PROTECTED)
        assertEquals("Allow agent to wake phone", SettingsCopy.WAKE)
        assertEquals("Test lock screen", SettingsCopy.TEST_LOCK)
        assertEquals("Enable Auto-Login", SettingsCopy.AUTO_LOGIN)
        assertTrue(SettingsCopy.AUTO_LOGIN_HINT.startsWith("When enabled, FSB will detect"))
        assertTrue(SettingsCopy.AUTO_LOGIN_HINT.endsWith("It never fills your phone’s real lock screen."))
        // Review B-IN-06: Auto-Login fills only the test lock, so it does nothing with Test lock screen off.
        assertTrue(SettingsCopy.AUTO_LOGIN_HINT.contains("It works only with Test lock screen on."))
        assertTrue(SettingsCopy.WAKE_HINT.contains("waits 20 seconds"))
        assertTrue(SettingsCopy.WAKE_HINT.contains("after 60 seconds without a call"))
        assertTrue(SettingsCopy.WAKE_HINT.endsWith("Off, a call on a locked phone stops the agent and removes its pairing."))
        assertTrue(SettingsCopy.TEST_LOCK_HINT.endsWith("Saving with this on creates the test PIN."))
        assertEquals("Save with Test lock screen on to create the test PIN.", SettingsCopy.NO_PIN)
    }

    @Test
    fun aSaveWithTheTestLockOnMakesThePinOnceAndKeepsIt() {
        val files = HashMap<String, MemoryPrefs>()
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
        }
        val pinFile = com.fullselfbrowsing.phone.session.TestLockPin.PREFS
        // Off: no PIN is made.
        SettingsDraft(PhoneAppearance(), PhoneSettings(), null, priceAsRead = false).save(context) { _, _ -> }
        assertEquals(null, files[pinFile]?.getString("pin", null))
        // On: one is made, after the switch is stored, and the row is told.
        val before = com.fullselfbrowsing.phone.session.TestLockPin.written.value
        SettingsDraft(PhoneAppearance(), PhoneSettings(testLock = true), null, priceAsRead = false).save(context) { _, _ -> }
        val pin = files.getValue(pinFile).getString("pin", null)
        assertTrue("$pin", pin != null && Regex("[0-9]{6}").matches(pin))
        assertEquals(before + 1, com.fullselfbrowsing.phone.session.TestLockPin.written.value)
        // Kept on every later save, with the switch on or off.
        SettingsDraft(PhoneAppearance(), PhoneSettings(testLock = true, autoLogin = true), null, priceAsRead = false).save(context) { _, _ -> }
        SettingsDraft(PhoneAppearance(), PhoneSettings(), null, priceAsRead = false).save(context) { _, _ -> }
        assertEquals(pin, files.getValue(pinFile).getString("pin", null))
        assertEquals(pin, com.fullselfbrowsing.phone.session.TestLockPin.read(context))
    }

    /** Pictographs, symbols and dingbats, and the emoji presentation selector, built from code points. */
    private fun hasEmoji(text: String): Boolean = text.codePoints().anyMatch { cp ->
        cp in 0x1F000..0x1FAFF || cp in 0x2600..0x27BF || cp == 0xFE0F || cp in 0x1F1E6..0x1F1FF
    }

    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    /**
     * The one call that starts with [start], from its name to its own closing parenthesis, with the parentheses
     * inside it matched, so an argument on a later line is part of it.
     */
    private fun call(source: String, start: String): String {
        val at = source.indexOf(start)
        assertTrue(start, at >= 0)
        assertEquals(start, -1, source.indexOf(start, at + 1))
        val open = source.indexOf('(', at)
        var depth = 0
        var end = open
        while (end < source.length) {
            if (source[end] == '(') depth++
            if (source[end] == ')' && --depth == 0) break
            end++
        }
        assertTrue("$start is closed", end < source.length)
        return source.substring(at, end + 1)
    }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts, as LicencesTest finds them. */
    private fun blocks(source: String, opener: String): List<IntRange> {
        val found = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = source.indexOf(opener, from)
            if (at < 0) break
            val open = at + opener.length - 1
            var depth = 0
            var end = open
            while (end < source.length) {
                if (source[end] == '{') depth++
                if (source[end] == '}' && --depth == 0) break
                end++
            }
            found += open..end
            from = open + 1
        }
        return found
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
