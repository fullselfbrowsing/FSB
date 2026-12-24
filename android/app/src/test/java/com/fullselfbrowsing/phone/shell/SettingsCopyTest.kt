package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.Modifier
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Quick task 261216-hhy, D-04 and answers 4, 5, 6 and 8: the Settings tab's words, and how the Settings files use them
 * since the redesign (Phase 13): a home and its pages, with every choice saved as it is tapped.
 */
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
            val day = expiresAt?.let { Dates.day(java.time.Instant.ofEpochMilli(it).atZone(utc).toLocalDate()) }
            val expected = if (caption.isEmpty()) value else "$day ($value left)"
            assertEquals(expected, SettingsCopy.bindingExpires(expiresAt, hasSecret, clock, utc))
        }
        // The facts card draws the day with no "until" (SettingsTerminalUsb.html line 78: "14 Feb (55 d left)"), found
        // in the 13-14 emulator check; the Overview tile's caption keeps its own "until 14 Feb".
        assertEquals("14 Feb (59 d left)", SettingsCopy.bindingExpires(feb14, true, beforeFeb14, utc))
        assertEquals("until 14 Feb", OverviewCopy.bindingCaption(feb14, true, beforeFeb14, utc))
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
        assertEquals("Standard", SettingsCopy.detailLabel(720))
        assertEquals("Sharper", SettingsCopy.detailLabel(1080))
        assertEquals(listOf(720, 1080), PhoneSettings.SCREENSHOT_CHOICES)
        assertEquals(PhoneSettings.SCREENSHOT_CHOICES, PhoneSettings.REPLAY_CHOICES)
        assertTrue(SettingsCopy.SCREENSHOT_HINT.startsWith("Standard is up to 720 px on the short edge, Sharper up to 1080 px."))
        // Each label maps back to one choice, so Choice's string selection is unambiguous.
        for (choices in listOf(PhoneSettings.RETENTION_CHOICES, PhoneSettings.STORAGE_CHOICES,
            PhoneSettings.APPROVAL_CHOICES, PhoneSettings.SCREENSHOT_CHOICES)) {
            assertEquals(choices.size, choices.toSet().size)
        }
    }

    @Test
    fun everyStringIsSentenceCaseWithNoExclamationAndNoEmoji() {
        val texts = TestWords.english.text.filterKeys { it.startsWith("settings_") }
        assertTrue("found ${texts.size}", texts.size >= 100)
        for ((name, text) in texts) {
            assertTrue(name, text.isNotEmpty())
            assertFalse(name, text.contains("!"))
            // Two start with a figure of their own: "59 d", "10 s".
            assertTrue(name, text.first().isUpperCase() || text.startsWith("%1$"))
            assertFalse(name, hasEmoji(text))
        }
        val unpairs = listOf(true, false).flatMap { on -> listOf(true, false).map { SettingsCopy.unpairBody("android-3f2a9c1d", on, it) } }
        for (text in unpairs + listOf(SettingsCopy.deletedRecordings(2), OverviewCopy.DISCONNECTED, OverviewCopy.RECONNECT,
            OverviewCopy.KILL_CAPTION)) {
            assertFalse(text, text.contains("!"))
            assertTrue(text, text.first().isUpperCase())
            assertFalse(text, hasEmoji(text))
        }
    }

    @Test
    fun aChoiceLeavesThePriceAsModelAlone() {
        // Review B-WR-02, with no Save bar (D-28): each choice writes only its own store, so a choice made before Price
        // as is read, or while another page holds it, never clears or replaces the stored model.
        val files = HashMap<String, MemoryPrefs>()
        val context = object : ContextWrapper(null) {
            override fun getSharedPreferences(name: String, mode: Int): SharedPreferences = files.getOrPut(name) { MemoryPrefs() }
        }
        val before = UsageMeter.current
        UsageMeter.use(null)
        try {
            val usage = context.getSharedPreferences(UsageMeter.PREFS, 0)
            usage.edit().putString(UsageMeter.PRICE_AS, "claude-opus-5-5").apply()
            SettingsWrites.phone(context) { it.copy(reconnect = false) }
            SettingsWrites.look(context) { it.copy(theme = "Dark") }
            assertEquals("claude-opus-5-5", usage.getString(UsageMeter.PRICE_AS, null))
            // Each choice is saved all the same.
            assertFalse(PhoneSettings.read(context).reconnect)
            assertEquals("Dark", PhoneAppearance.read(context).theme)
        } finally {
            UsageMeter.use(before)
        }
    }

    @Test
    fun theVolumeHintNamesTheNotificationsKillOnlyWhileItCanShow() {
        // Review B-WR-01: with the chord off, the notification's Kill is there only while notifications are allowed
        // and the Agent channel is not blocked. Kill on Overview is the one kill the hint always names.
        val hints = listOf(null, false, true).map(SettingsCopy::volumeHint)
        for (hint in hints) {
            assertTrue(hint, hint.startsWith("Kill on Overview always works"))
            assertFalse(hint, hint.contains("always work."))
            assertFalse(hint, Regex("notification.s Kill always").containsMatchIn(hint))
        }
        assertEquals("Kill on Overview always works.", SettingsCopy.volumeHint(null))
        assertFalse(SettingsCopy.volumeHint(false).contains("Kill in the notification works"))
        assertTrue(SettingsCopy.volumeHint(false).contains("Notifications are off"))
        assertTrue(SettingsCopy.volumeHint(true).contains("Kill in the notification works while notifications stay on."))
        // Notifications allowed and the Agent channel not blocked; a channel not made yet is made when FSB starts.
        assertTrue(agentNotificationAllowed(true, null))
        assertTrue(agentNotificationAllowed(true, 3))
        assertFalse(agentNotificationAllowed(true, 0))
        assertFalse(agentNotificationAllowed(false, 3))
        assertFalse(agentNotificationAllowed(false, null))

        // Agent and safety's Kill note follows the notification; muted and in warning when nothing but Overview kills.
        val agent = repoFile("$shell/AgentPages.kt")
        assertTrue(agent.contains("volumeHint(notificationShows)"))
        assertTrue(agent.contains("notificationShows == false"))
        assertFalse(agent.contains("SettingsCopy.VOLUME_HINT"))
        // The home's Notifications switch reads the same state, and both system reads happen off the main thread.
        val tab = repoFile("$shell/SettingsTab.kt")
        assertTrue(tab.contains("SwitchRow(SettingsCopy.NOTIFICATIONS, shows == true, R.drawable.ic_ob_bell, DpSize(15.8.dp, 18.dp)) { notificationsTapped(context, activity) }"))
        val io = blocks(tab, "withContext(Dispatchers.IO) {")
        for (read in listOf("areNotificationsEnabled()", "getNotificationChannel(AgentNotifier.CHANNEL)")) {
            val at = Regex(Regex.escape(read)).findAll(tab).map { it.range.first }.toList()
            assertEquals(read, 1, at.size)
            assertTrue("$read is inside withContext(Dispatchers.IO)", io.any { at.single() in it })
        }
    }

    /**
     * D-14: the home is the connection card, then card one (Appearance, Language, Agent and safety, Session replay and
     * the Notifications switch), then card two (Privacy and data, Help, Legal, Developer), then the version line. Each
     * row opens its own page, and Developer reads "On" while debug mode is on.
     */
    @Test
    fun theHomeListsComeInTheOwnersOrder() {
        val home = repoFile("$shell/SettingsTab.kt").substringAfter("internal fun SettingsTab(").substringBefore("\n}\n")
        val steps = listOf("ConnectionCard(", "SettingsCopy.APPEARANCE", "SettingsCopy.LANGUAGE", "SettingsCopy.AGENT",
            "SettingsCopy.SESSIONS", "SwitchRow(SettingsCopy.NOTIFICATIONS", "SettingsCopy.PRIVACY_DATA", "UpdatesCopy.TITLE", "HelpCopy.TITLE",
            "SettingsCopy.LEGAL_TITLE", "SettingsCopy.DEVELOPER", "VersionLine(")
        val at = steps.map { home.indexOf(it) }
        assertTrue("$at", at.all { it >= 0 })
        assertEquals(at.sorted(), at)
        assertTrue(home.contains("if (debug) OnBadge()"))
        assertTrue(home.contains("stateText = if (debug) SettingsCopy.ON else null"))
        assertFalse(home.contains("Group("))
        // Each row opens its page, once, and the card opens Nearby terminal.
        for (route in listOf("Terminal", "Appearance", "Language", "Agent", "Replay", "Privacy", "Updates", "Help", "Legal", "Developer")) {
            assertEquals(route, 1, Regex("open\\(SettingsRoute\\.$route\\)").findAll(home).count())
        }
        // The card's Reconnect is Overview's, and its Pair is the panel's scan (D-13).
        assertTrue(home.contains("reconnect = { PhoneAccessibilityService.active?.reconnectNow() }, pair = scan)"))
        // The home only opens pages: nothing on it is saved.
        assertFalse(home.contains("settingsWrite"))
        assertFalse(home.contains("SettingsWrites."))
    }

    /**
     * Quick task 261221-8yq: the two reporting switches' words, and the install ID, which is only read. PrivacyPagesTest
     * holds the page's order and the Install ID's rules; Debug mode's note is the design's one note (D-37).
     */
    @Test
    fun theReportingWordsAndTheInstallIdStayAsPromised() {
        assertEquals("Send anonymous usage data", SettingsCopy.USAGE_REPORTS)
        assertEquals("Share failure diagnostics", SettingsCopy.FAILURE_REPORTS)
        assertEquals("Disabled while usage reporting is off", SettingsCopy.FAILURE_REPORTS_OFF)
        assertEquals("Tokens used, MCP client name, active agent count. No URLs, prompts or screen content.",
            SettingsCopy.USAGE_REPORTS_HINT)
        assertEquals("Counts of failed actions and their causes. No browsing history, transcripts or tool inputs.",
            SettingsCopy.FAILURE_REPORTS_HINT)
        assertEquals("Writes detailed logs for troubleshooting.", SettingsCopy.DEBUG_HINT)
        // The switch other tabs still use takes the state, not only its colours.
        val toggle = repoFile("$shell/ControlPanel.kt").substringAfter("internal fun Toggle(").substringBefore("\n}\n")
        assertTrue(toggle.contains(".toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = change)"))
        assertTrue(toggle.contains("Switch(checked, null, enabled = enabled)"))
        // The install ID is never given to an agent's settings tool.
        assertFalse(repoFile("$shell/AgentSettings.kt").contains("nstallId"))
        // A write applies a flip itself, after it is stored: the service may be off.
        val writes = repoFile("$shell/SettingsWrites.kt")
        assertTrue(writes.contains("fun phone("))
        val phone = writes.substringAfter("fun phone(").substringBefore("\n    }\n")
        val saved = phone.indexOf(".save(context)")
        assertTrue(phone, saved in 0 until phone.indexOf("TelemetryGate.of(context).check()"))
        assertTrue(phone, phone.indexOf("TelemetryGate.of(context).check()") < phone.indexOf("DebugLog.of(context).follow("))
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
     * Phase 11, step 8: Let the agent unlock this phone and the lock screen PIN's status moved to the Vault tab, which acts
     * at once, so no Settings page has anything to do with either.
     */
    @Test
    fun settingsNeverTouchesTheUnlockSwitchOrTheSavedPin() {
        for (file in settingsFiles + "SettingsCopy.kt") {
            val source = repoFile("$shell/$file")
            for (never in listOf("autoUnlock", "saveAutoUnlock", "LockPin", "DevicePin", "stopUnlocking", "BuildConfig")) {
                assertFalse("$file names $never", source.contains(never))
            }
        }
        // The service's start drops a copy the switch, the screen lock or its version no longer allows (D2, D5, D6).
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt")
        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        assertTrue(connected.contains("VaultStore.tidy(this)"))
        val store = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultStore.kt")
        val tidy = store.substringAfter("    fun tidy(context: Context) {").substringBefore("\n    }\n")
        assertTrue(tidy.contains("LockPinVault.tidy(app, copyAllowed(app))"))
        // Turning it off clears the copy at once, and again behind any run in flight, with no vault opened.
        val off = store.substringAfter("    fun stopUnlocking(context: Context, done: () -> Unit) {").substringBefore("\n    }\n")
        assertTrue(off.indexOf("PhoneSettings.saveAutoUnlock(app, false)") in 0 until off.indexOf("dropCopy(app)"))
        assertTrue(off.indexOf("dropCopy(app)") < off.indexOf("executor.execute"))
        assertTrue(off.contains("executor.execute { dropCopy(app); main.post { done() } }"))
        assertFalse(off.contains("runUnprompted"))
        // Turning it on stores the switch and makes no copy: only the owner's save, or an Arm run after it, does (D1).
        val on = store.substringAfter("    fun allowUnlocking(context: Context, done: (Boolean) -> Unit) {").substringBefore("\n    }\n")
        assertTrue(on.contains("executor.execute {"))
        assertTrue(on.contains("PhoneSettings.saveAutoUnlock(app, true)"))
        assertFalse(on.contains("LockPinVault"))
    }

    @Test
    fun theHintsSayWhatTheOwnerWasPromised() {
        assertTrue(SettingsCopy.SCREENSHOT_HINT.contains("about twice the tokens on models that read high-resolution images"))
        assertEquals("Applies to calls from now on.", SettingsCopy.PRICE_AS_HINT)
        // Amendment 17: card payments and capabilities keep their own 40 s, so no single wait is claimed.
        assertFalse(SettingsCopy.APPROVAL_HINT.contains("30 s"))
        assertFalse(SettingsCopy.APPROVAL_HINT.contains("waits"))
        assertEquals("At most 30 sessions are kept.", SettingsCopy.KEEP_HINT)
        assertEquals(512 * 1024L * 1024L, PhoneSettings(storageMb = 512).storageBytes)
        assertEquals("The oldest recordings go first.", SettingsCopy.STORAGE_HINT)
        assertTrue(SettingsCopy.KEEP_HINT.contains("${RecordingStore.MAX_RECORDINGS} sessions"))
        assertEquals("Off: after a drop, the phone waits until you tap Reconnect on Overview.", SettingsCopy.RECONNECT_HINT)
        assertEquals("Each agent’s default model", SettingsCopy.EACH_AGENT_DEFAULT)
        assertEquals("Volume down ×3 kills the agent", SettingsCopy.VOLUME)
    }

    /**
     * Every Settings file, the home, the host, the pages and their parts, keeps the secret and the main thread out:
     * the four actions are called once each, behind their confirms, and the three that touch the disk run off the main
     * thread and are not cancelled when their page leaves.
     */
    @Test
    fun theSettingsFilesKeepTheSecretAndTheMainThreadOutOfThem() {
        val sources = settingsFiles.associateWith { repoFile("$shell/$it") }
        val joined = sources.values.joinToString("\n")
        // The secret and the Wi-Fi fingerprint are never read here, and there is no draft to save.
        for (never in listOf("readSecret", "readFingerprint", "SettingsDraft", "savedSettings")) assertFalse(never, joined.contains(never))
        // Each action is called from one place. Unpair runs on the main thread; the other three off it.
        for (call in listOf("SettingsActions.unpair(", "SettingsActions.deleteAllRecordings(", "SettingsActions.clearAppMemory(",
            "SettingsActions.resetUsage(")) {
            assertEquals(call, 1, Regex(Regex.escape(call)).findAll(joined).count())
        }
        for (call in listOf("SettingsActions.deleteAllRecordings(", "SettingsActions.clearAppMemory(", "SettingsActions.resetUsage(")) {
            val (file, source) = sources.entries.single { it.value.contains(call) }
            val at = source.indexOf(call)
            assertTrue("$call is inside withContext(Dispatchers.IO) in $file", blocks(source, "withContext(Dispatchers.IO) {").any { at in it })
            // Review B-IN-01: the action and its toast are not cancelled when the page leaves the screen.
            val held = blocks(source, "withContext(NonCancellable) {").singleOrNull { at in it }
            assertTrue("$call runs inside withContext(NonCancellable) in $file", held != null)
            assertTrue(call, source.substring(held!!.first, held.last + 1).contains("toast("))
        }
        // Review B-WR-03: the Unpair confirm follows whether FSB is on and bound.
        val terminal = sources.getValue("SettingsPages.kt")
        assertTrue(terminal.contains("SettingsCopy.unpairBody("))
        assertTrue(terminal.contains("val bound") || terminal.contains("bound: Boolean"))
        // The Notifications switch asks through the activity's open-ask path, otherwise opens the system page.
        val tab = sources.getValue("SettingsTab.kt")
        for (pin in listOf("NotificationAsk.askFromSettings(", "askForNotificationsFromSettings()", "LocalActivity.current as? ConsentActivity",
            "Settings.ACTION_APP_NOTIFICATION_SETTINGS", "LifecycleEventEffect(Lifecycle.Event.ON_RESUME)")) {
            assertTrue(pin, tab.contains(pin))
        }
        assertTrue(sources.getValue("AgentPages.kt").contains("openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)"))
        // Review B-IN-05: system pages and the policies open through one guarded call, never a bare startActivity.
        assertEquals(1, Regex(Regex.escape("startActivity(")).findAll(joined).count())
        assertEquals(1, Regex(Regex.escape("startActivity(")).findAll(tab).count())
        val open = tab.substringAfter("internal fun openPage(").substringBefore("\n}\n")
        assertTrue(open.contains("runCatching { context.startActivity(intent) }.onFailure {"))
        assertTrue(open.contains("SettingsCopy.NO_SETTINGS_PAGE"))
        // Pitfall 5: the usage file changes on every agent call; only Price as, or a clear, reaches the page.
        val priceAs = tab.substringAfter("internal fun savedPriceAs(").substringBefore("\n}\n")
        assertTrue(priceAs.contains("context.getSharedPreferences(UsageMeter.PREFS, Context.MODE_PRIVATE).also { storedPriceAs(it) }"))
        assertTrue(priceAs.contains("UsageMeter.current?.let { true to it.priceAs() } ?: (false to null)"))
        assertTrue(priceAs.contains("if (key == UsageMeter.PRICE_AS || key == null)"))
        assertFalse(priceAs.contains("remember(context) { context.getSharedPreferences"))
        // Review B-WR-02: that file holds every usage bucket, so it is opened, once, and first read only off the main thread.
        assertEquals(1, Regex(Regex.escape("getSharedPreferences(UsageMeter.PREFS")).findAll(joined).count())
        for ((file, source) in sources) {
            val io = blocks(source, "withContext(Dispatchers.IO) {")
            for (open in Regex(Regex.escape("getSharedPreferences(UsageMeter.PREFS")).findAll(source).map { it.range.first }) {
                assertTrue("the usage prefs open in $file is inside withContext(Dispatchers.IO)", io.any { open in it })
            }
        }
        // The meter reads its store when it installs, so only ever off the main thread.
        val installs = Regex("UsageMeter\\.install\\(").findAll(joined).count()
        assertTrue(installs >= 1)
        assertEquals(installs, Regex(Regex.escape("withContext(Dispatchers.IO) { UsageMeter.install(")).findAll(joined).count())
        // No clock of their own: the panel's now is passed in, and the trace uses the elapsed clock. Only an exported
        // log's name asks for the day.
        assertEquals(1, Regex(Regex.escape("System.currentTimeMillis()")).findAll(joined).count())
        assertTrue(joined.contains("DebugLog.fileName(System.currentTimeMillis())"))
    }

    @Test
    fun agentAndSafetyWordsAreTheOwners() {
        // AgentPagesTest holds the page's order.
        assertEquals("Allow agent to wake phone", SettingsCopy.WAKE)
        // Quick task 261223-30e: the owner reads that waking takes the PIN before turning it on, and why it is off.
        assertTrue(SettingsCopy.WAKE_HINT.contains("unlocks it with your lock screen PIN"))
        assertTrue(SettingsCopy.WAKE_HINT.contains("after 60 seconds without a call"))
        assertTrue(SettingsCopy.WAKE_HINT.endsWith("Off, a call on a locked phone is refused until you unlock it."))
        assertEquals("Off until your lock screen PIN is saved", SettingsCopy.WAKE_NO_PIN)
        assertEquals("Off: the saved PIN didn’t unlock the phone", SettingsCopy.WAKE_PIN_FAILED)
        assertEquals("FSB needs your lock screen PIN", SettingsCopy.WAKE_ASK_TITLE)
        for (said in listOf("kept in your vault", "agents never see it", "not a pattern or a password")) {
            assertTrue(said, SettingsCopy.WAKE_ASK.contains(said))
        }
        assertEquals(listOf("Add PIN", "Open vault", "Not now"),
            listOf(SettingsCopy.WAKE_ADD_PIN, SettingsCopy.WAKE_OPEN_VAULT, SettingsCopy.WAKE_NOT_NOW))
        assertEquals("Action change reports", SettingsCopy.CHANGES)
        // The design's two rows the owner left out, and the sentence that says what is blocked: nothing is (D-03).
        for (absent in listOf("Background agents", "Blocked services")) {
            assertFalse(absent, TestWords.english.every().any { it.contains(absent) })
        }
    }

    /** Help and Legal: what stays in the app, and what opens in the browser. */
    @Test
    fun helpAndLegalOpensHelpTheTwoPoliciesAndTheLicences() {
        val links = HelpLinks::class.java.declaredFields.filter { Modifier.isStatic(it.modifiers) && it.type == String::class.java }
            .associate { it.isAccessible = true; it.name to it.get(null) as String }
        assertEquals(19, links.size)
        for ((name, url) in links) {
            // Updates alone carries a search: FSB's releases page also lists the extension's and the server's.
            val address = if (name == "UPDATES") url.removeSuffix("?q=FSB+for+Android") else url
            assertTrue("$name $url", Regex("https://(full-selfbrowsing\\.com|github\\.com/fullselfbrowsing/|x\\.com/fsb0804)[A-Za-z0-9/.-]*").matches(address))
        }
        assertEquals("https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android", HelpLinks.UPDATES)
        // Each opens from one place: Help's tiles are gone, so the policy is Legal's alone (D-25, D-26).
        val help = repoFile("$shell/HelpPage.kt")
        val pages = help + repoFile("$shell/PrivacyPages.kt") + repoFile("$shell/UpdatesPage.kt")
        for (name in links.keys) {
            assertEquals(name, 1, Regex("HelpLinks\\.$name\\b").findAll(pages).count())
        }
        // Guided setup opens the onboarding at Welcome over the panel, and Discord opens nothing yet.
        assertTrue(help.contains("onClick = guide"))
        assertFalse(help.contains("discord.g"))
        assertTrue(repoFile("$shell/ConsentActivity.kt").contains("open(ObStep.Welcome, panelBehind = true)"))
        val texts = TestWords.english.text.filterKeys { it.startsWith("help_") }
        assertTrue("found ${texts.size}", texts.size >= 30)
        for ((name, text) in texts) {
            assertTrue(name, text.isNotEmpty() && text.first().isUpperCase() && !text.contains("!") && !hasEmoji(text))
        }
    }

    /** Pictographs, symbols and dingbats, and the emoji presentation selector, built from code points. */
    private fun hasEmoji(text: String): Boolean = text.codePoints().anyMatch { cp ->
        cp in 0x1F000..0x1FAFF || cp in 0x2600..0x27BF || cp == 0xFE0F || cp in 0x1F1E6..0x1F1FF
    }

    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"

    /** Every file the Settings tab is drawn from, under [shell]: the home, the host, the pages and their parts. */
    private val settingsFiles = listOf("SettingsTab.kt", "SettingsHost.kt", "SettingsPages.kt", "AgentPages.kt", "PriceAsPage.kt",
        "PrivacyPages.kt", "HelpPage.kt", "LicencePages.kt", "ConnectionCard.kt", "ConnectionTrace.kt", "SettingsParts.kt",
        "SettingsMenu.kt", "SettingsWrites.kt", "SettingsStack.kt", "SettingsPalette.kt")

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
