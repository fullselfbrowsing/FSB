package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.act.ActionExecutor
import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.SettledWait
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-hhy: the service reads the Settings choices where it acts, and Settings' actions touch only what
 * they name. Also the approval gate's margins against the server's wait (answer 1) and against the card and
 * capability controllers' own timers (amendment 17).
 */
class SettingsWiringTest {
    private val main = "android/app/src/main/java/com/fullselfbrowsing/phone"
    private val service by lazy { repoFile("$main/PhoneAccessibilityService.kt").readText() }

    @Test
    fun theServiceReadsEachSettingWhereItActs() {
        for (pin in listOf(
            "autoReconnect = { PhoneSettings.read(this).reconnect }",
            "client.onReconnectSkipped = {",
            "maxTotalBytes = { PhoneSettings.read(this).storageBytes }",
            "maxAgeMs = { PhoneSettings.read(this).retentionMs }",
            "maxRecordingBytes = { RecordingStore.limitFor(PhoneSettings.read(this).replayPx) }",
            "taken, ::captureMask,\n                    PhoneSettings.read(this).replayPx, underOverlay())",
            "return result.toHandle(PhoneSettings.read(this).changeReports)",
            "PhoneSettings.DEBUG_MODE -> debugLog.follow(PhoneSettings.read(this).debugMode)",
            "supervisor.gate.timeoutMs = { PhoneSettings.read(app).approvalMs }",
            "volumeKill.apply(PhoneSettings.read(this).volumeKill)",
            "volumeKill.apply(false)",
            ".registerOnSharedPreferenceChangeListener(settingsListener)",
            ".unregisterOnSharedPreferenceChangeListener(settingsListener)",
            "ScreenshotGrab.grab(this, if (overlays) layerOnly else quiet, ::captureMask, PhoneSettings.read(this).screenshotPx, part, underOverlay(kept = overlays))",
        )) {
            assertTrue(pin, service.contains(pin))
        }
        // The volume chord's MediaSession lives only in the holder, so Volume down x3 off creates none.
        assertFalse(service.contains("mediaSession"))
        assertTrue(service.contains("Attached({ VolumeChord { stopAgent() }.attach(this) }, MediaSession::release)"))
        // The listener is a field: SharedPreferences holds listeners weakly.
        assertTrue(service.contains("private val settingsListener = SharedPreferences.OnSharedPreferenceChangeListener"))
    }

    @Test
    fun theListenerIsRegisteredOnceTheHolderAppliesAndUnregisteredOnDestroy() {
        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        val applied = connected.indexOf("volumeKill.apply(PhoneSettings.read(this).volumeKill)")
        val registered = connected.indexOf("PhoneSettings.prefs(this).registerOnSharedPreferenceChangeListener(settingsListener)")
        assertTrue(applied >= 0 && applied < registered)
        // The first connect when the service starts still happens, whatever Reconnect automatically says.
        assertTrue(registered < connected.indexOf("client.openAuth(id, secret)"))
        val destroy = service.substringAfter("override fun onDestroy() {").substringBefore("\n    }\n")
        assertTrue(destroy.contains("volumeKill.apply(false)"))
        assertTrue(destroy.contains("PhoneSettings.prefs(this).unregisterOnSharedPreferenceChangeListener(settingsListener)"))
        // Review A-IN-10: once, counted over the whole service, and taken off once.
        assertEquals(1, service.split(".registerOnSharedPreferenceChangeListener(settingsListener)").size - 1)
        assertEquals(1, service.split(".unregisterOnSharedPreferenceChangeListener(settingsListener)").size - 1)
        // The gate reads the choice through the application context, not the service.
        assertTrue(connected.contains("val app = applicationContext"))
    }

    @Test
    fun aSocketThatOpensAndAStartingServiceClearTheWait() {
        val opened = service.substringAfter("client.onAuthSocketOpened = {").substringBefore("client.onDisconnected = {")
        assertTrue(opened.contains("HandsetState.waiting.value = false"))
        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        assertTrue(connected.contains("HandsetState.waiting.value = false"))
        val skipped = service.substringAfter("client.onReconnectSkipped = {").substringBefore("\n            }\n")
        assertTrue(skipped.contains("HandsetState.waiting.value = HandsetState.bound.value"))
        assertTrue(skipped.contains("refreshNotification()"))
        // Review A-WR-01: with nothing retrying, the pill's session ends before it is drawn again, so it never says
        // "Reconnecting to terminal" while the header says Disconnected.
        val ended = skipped.indexOf("if (HandsetState.waiting.value) badge.endSession()")
        assertTrue(ended > skipped.indexOf("HandsetState.waiting.value = HandsetState.bound.value"))
        assertTrue(ended in 0 until skipped.indexOf("badge.refresh()"))
    }

    /** Quick task 261225-x79: once the reconnects stall the phone is away, over the cable as over Wi-Fi, until a socket opens. */
    @Test
    fun aPhoneIsAwayFromTheStallUntilASocketOpens() {
        val stalled = service.substringAfter("client.onReconnectStalled = {").substringBefore("\n            }\n")
        val wifiOnly = stalled.substringAfter("PairingPayload.LAN) {").substringBefore("}")
        assertTrue(wifiOnly.contains("HandsetState.unreachable.value = true"))
        assertFalse(wifiOnly.contains("HandsetState.away"))
        assertTrue(stalled.indexOf("HandsetState.away.value = true") in 0 until stalled.indexOf("refreshNotification()"))
        val opened = service.substringAfter("client.onAuthSocketOpened = {").substringBefore("client.onDisconnected = {")
        assertTrue(opened.indexOf("HandsetState.away.value = false") in 0 until opened.indexOf("refreshNotification()"))
        // A start says Reconnecting first, unless the binding cannot be dialled at all.
        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        assertTrue(connected.indexOf("HandsetState.away.value = false") in 0 until connected.indexOf("client.openAuth(id, secret)"))
        assertTrue(connected.substringAfter("if (client.openAuth(id, secret) == null) {").substringBefore("}").contains("HandsetState.away.value = true"))
    }

    @Test
    fun aChangedSettingActsOnlyOnWhatItNames() {
        val changed = service.substringAfter("private fun settingChanged(key: String?) {").substringBefore("\n    }\n")
        assertTrue(changed.contains("PhoneSettings.VOLUME_KILL ->"))
        assertTrue(changed.contains("if (active === this && !supervisor.selfDisabled) volumeKill.apply(PhoneSettings.read(this).volumeKill)"))
        assertTrue(changed.contains("PhoneSettings.RETENTION_DAYS, PhoneSettings.STORAGE_MB -> stills.sweep { recorder.journal?.ids().orEmpty() }"))
        val reconnect = changed.substringAfter("PhoneSettings.RECONNECT ->")
        assertTrue(reconnect.contains("if (PhoneSettings.read(this).reconnect) {\n                    if (HandsetState.waiting.value) reconnectNow()"))
        // Review A-IN-05: turned off, a retry already queued is cancelled, off the main thread.
        assertTrue(reconnect.contains("observationHandler.post { bridge.cancelRetry() }"))
        // Quick task 261228-03e: this read drops the requests that no longer wait, with their notifications.
        assertTrue(changed.contains("PhoneSettings.BYPASS_PERMISSIONS ->\n" +
            "                if (::observationHandler.isInitialized) observationHandler.post { AppAccess.current?.pending() }"))
    }

    /** Quick task 261228-03e: whatever waits for the owner reads the one switch, at the moment it would wait. */
    @Test
    fun everythingThatWaitsForTheOwnerReadsTheOneBypassSwitch() {
        assertTrue(service.contains("SafetySupervisor(ConfirmationGate.process, pauseLatch, bypass = { PhoneSettings.bypass(this) })"))
        assertTrue(repoFile("$main/safety/AppAccess.kt").readText().contains("bypass = { PhoneSettings.bypass(app) },"))
        assertTrue(repoFile("$main/session/AndroidProtectedSession.kt").readText().contains("bypass = { PhoneSettings.bypass(service) },"))
        // The sheet opens from these places and no others. Each asks the supervisor's bypass first, so a new one must too.
        val opening = Regex("""\bgate\.open\(""")
        val sources = repoFile(main).walkTopDown().filter { it.extension == "kt" }.associate { it.name to it.readText() }
        assertEquals(setOf("ActionExecutor.kt", "SafetySupervisor.kt", "VaultController.kt"),
            sources.filterValues { opening.containsMatchIn(it) }.keys)
        assertEquals(3, sources.values.sumOf { opening.findAll(it).count() })
    }

    @Test
    fun unpairStripsTheSecretAndKeepsFsbOnAndEverythingElse() {
        val unpair = service.substringAfter("internal fun unpair()").substringBefore("\n    }\n")
        // Review A-IN-01: the bridge unbinds before the secret goes, so a pairing that completes in between cannot
        // leave a fresh secret on disk after the revoke.
        val steps = listOf(
            "gestureSink.cancelInFlight()",
            "bridge.unbind()",
            "KillSwitch.revoke(filesDir)",
            "File(filesDir, PendingPair.FILE).delete()",
            "closeSession()",
            "runs.clear()",
            "recentApps.clear()",
            "HandsetState.unpaired()",
            "badge.endSession()",
            "badge.refresh()",
            "refreshNotification()",
        )
        var last = -1
        for (step in steps) {
            val at = unpair.indexOf(step)
            assertTrue(step, at > last)
            last = at
        }
        // Review A-IN-11: one Unpair moves the unpair counter on exactly once, as the offline path does.
        assertEquals(1, unpair.split("HandsetState.unpaired()").size - 1)
        // D-05 and Pitfall 1: not the Kill path, and nothing stored is deleted.
        for (forbidden in listOf(
            "disableSelf", "stopSelf", "stopForeground", "shutDown", "stills.halt", "selfDisabled",
            "vault.", "recordings.", "memory.", "UsageMeter",
        )) {
            assertFalse(forbidden, unpair.contains(forbidden))
        }
        // The open session's row is still written as partial.
        val close = service.substringAfter("private fun closeSession() {").substringBefore("\n    }\n")
        assertTrue(close.contains("recorder.close(\"partial_task\")"))
        // Reviews A-IN-02, A-IN-09 and B-IN-11: only the gesture in flight is ended on the caller's thread. The files
        // are written on the observation thread, and the session closes under the request lock, as the grace expiry
        // does, so it never interleaves with an action.
        val caller = unpair.substringBefore("val work = Runnable {")
        assertTrue(caller.contains("gestureSink.cancelInFlight()"))
        for (step in steps.drop(1)) assertFalse(step, caller.contains(step))
        assertTrue(unpair.contains("if (::observationHandler.isInitialized) observationHandler.post(work) else Thread(work, \"fsb-unpair\").start()"))
        val locked = unpair.substringAfter("bridge.serializeRequest {").substringBefore("\n            }\n")
        for (step in listOf("closeSession()", "runs.clear()", "recentApps.clear()")) assertTrue(step, locked.contains(step))
        assertTrue(unpair.indexOf("bridge.unbind()") < unpair.indexOf("bridge.serializeRequest {"))
        // A secret that cannot be stripped goes with its file.
        assertTrue(unpair.contains("if (runCatching { KillSwitch.revoke(filesDir) }.isFailure) File(filesDir, KillSwitch.SESSION_FILE).delete()"))
    }

    /**
     * Review A-IN-11: the agent's picture is scaled to the Settings short edge and the recording's still keeps its
     * own size. Swapped, every pure size test would still pass.
     */
    @Test
    fun theAgentsPictureAndTheRecordingsStillEachUseTheirOwnSize() {
        val grabber = repoFile("$main/act/ScreenshotGrab.kt").readText()
        val grab = grabber.substringAfter("    internal fun grab(").substringBefore("    internal fun still(")
        val still = grabber.substringAfter("    internal fun still(").substringBefore("\n    }\n")
        // A part of the screen is cut from the full-size picture and then scaled the same way (quick task 261221-6gm).
        assertTrue(grab.contains("val size = { w: Int, h: Int -> if (part == null) ScreenshotPolicy.agentSize(w, h, shortEdge) else w to h }"))
        assertTrue(grab.contains("val (width, height) = ScreenshotPolicy.agentSize(piece.width, piece.height, shortEdge)"))
        assertEquals(2, grab.split("send(service, ").size - 1)
        assertTrue(grab.contains("send(service, service.mainExecutor, size, pending::deliver)"))
        assertTrue(grab.contains("send(service, direct, size) {"))
        assertFalse(grab.contains("stillSize"))
        assertTrue(still.contains("val size = { w: Int, h: Int -> ScreenshotPolicy.stillSize(w, h, wide) }"))
        assertTrue(still.contains("send(service, direct, size) {"))
        // Under the privacy screen each keeps its own size too (quick task 261222-me6).
        assertTrue(grab.contains("sendBehind(service, under, size, pending::deliver)"))
        assertTrue(still.contains("sendBehind(service, behind, size) {"))
        assertFalse(still.contains("agentSize"))
    }

    @Test
    fun theClearsTouchOnlyWhatTheyName() {
        val sessions = service.substringAfter("internal fun deleteAllSessions(): Int {").substringBefore("\n    }\n")
        // Review A-IN-08 and B-IN-02: the rows go first, a recording whose row stayed stays with it, and the count
        // is the larger of rows and recordings, or the journal's -1 when it could not be written.
        val rows = sessions.indexOf("val rows = journal?.deleteAll() ?: 0")
        val recordings = sessions.indexOf("val recordings = stills.deleteAll { journal?.ids().orEmpty() }")
        assertTrue(rows >= 0 && recordings > rows)
        assertTrue(sessions.contains("return if (rows < 0) rows else maxOf(rows, recordings)"))
        val offlineDelete = repoFile("$main/shell/SettingsActions.kt").readText()
            .substringAfter("fun deleteAllRecordings(context: Context): Int {").substringBefore("\n    }\n")
        assertTrue(offlineDelete.indexOf("journal.deleteAll()") in 0 until offlineDelete.indexOf(".deleteAll(journal.ids())"))
        assertTrue(offlineDelete.contains("return if (rows < 0) rows else maxOf(rows, recordings)"))
        for (forbidden in listOf("memory.", "KillSwitch", "bridge.")) assertFalse(forbidden, sessions.contains(forbidden))
        val memory = service.substringAfter("internal fun clearMemory() {").substringBefore("\n    }\n")
        assertEquals("memory.clear()", memory.trim())
        val reconnect = service.substringAfter("internal fun reconnectNow() {").substringBefore("\n    }\n")
        assertTrue(reconnect.contains("bridge.reconnectNow()"))
        assertFalse(reconnect.contains("PhoneSettings"))
        // Review A-IN-04: a refused dial leaves a live dial's wait alone, and waits again only with a binding it can
        // dial, never because the header still says reconnecting.
        val refused = reconnect.substringAfter("if (!bridge.reconnectNow()) {")
        assertTrue(refused.contains("if (bridge.dropped) HandsetState.waiting.value = HandsetState.bound.value && bridge.reconnectAuth().ok"))
        assertFalse(reconnect.contains("HandsetState.reconnecting.value"))
        // Quick task 261225-x79: the owner asked, so the phone says Reconnecting again, unless no dial started.
        assertTrue(reconnect.indexOf("HandsetState.away.value = false") in 0 until reconnect.indexOf("refreshNotification()"))
        assertTrue(refused.contains("if (bridge.dropped) HandsetState.away.value = true"))

        val actions = repoFile("$main/shell/SettingsActions.kt").readText()
        val unpair = actions.substringAfter("fun unpair(context: Context) {").substringBefore("\n    }\n")
        assertTrue(unpair.contains("service.unpair()"))
        // Off the main thread (review B-IN-11): the offline path's files are written inside offMain.
        val offline = unpair.substringAfter("offMain(Runnable {")
        assertTrue(offline.contains("KillSwitch.revoke(files)"))
        assertTrue(offline.contains("File(files, PendingPair.FILE).delete()"))
        assertTrue(offline.contains("HandsetState.unpaired()"))
        assertFalse(unpair.contains("disableSelf"))
        assertFalse(unpair.contains("VaultFile"))
    }

    @Test
    fun ordinaryApprovalsEndBeforeTheServerStopsWaiting() {
        val manual = repoFile("mcp/src/tools/manual.ts").readText()
        val serverWaitMs = Regex("""\? 150_000 : ([0-9_]+)""").find(manual)?.groupValues?.get(1)?.replace("_", "")?.toLong()
        assertEquals("the server's default wait in tools/manual.ts", 30_000L, serverWaitMs)
        // Up to 1 s for the prompt to open, then after an approval the service's foreground wait, the action's own
        // longest run (a tap here, not 0 ms) and the settle wait (review A-WR-02).
        val tap = """{"id":"a","type":"mcp:execute-action","payload":{"tool":"click","params":{"ref":"e4"}}}"""
        val margin = 1_000L + HeldStart.FOREGROUND_WAIT_MS + ActionExecutor.longestRunMs(tap) + SettledWait.MAX_MS
        assertTrue(ActionExecutor.longestRunMs(tap) > 0)
        assertTrue(ConfirmationGate.TIMEOUT_MS + margin <= serverWaitMs!!)
        assertFalse(HeldStart.late(0L, 1_000L + ConfirmationGate.TIMEOUT_MS, tap))
    }

    @Test
    fun anApprovedActionThatCouldNoLongerAnswerInTimeDoesNotStart() {
        // Review A-WR-02: each held action keeps when its frame reached the phone, on the clock the check reads.
        assertTrue(service.contains("BridgeClient(TokenStore(filesDir), supervisor, clock = SystemClock::elapsedRealtime)"))
        val held = service.substringAfter("private data class PendingAction(").substringBefore("\n    )\n")
        assertTrue(held.contains("val arrivedAt: Long,"))
        val confirmation = service.substringAfter("client.onConfirmation = { raw ->").substringBefore("\n            }\n")
        assertTrue(confirmation.contains("client.requestArrivedAt,"))
        val dispatch = service.substringAfter("private fun dispatchAction(raw: String, generation: Long, held: PendingAction? = null): HandleResult {")
            .substringBefore("\n    }\n")
        assertTrue(dispatch.contains("held?.arrivedAt ?: bridge.requestArrivedAt,"))
        // The approved branch checks before the foreground wait and before the action, and refuses as
        // approval_expired, which ResultWords explains to the agent.
        val approved = service.substringAfter("approvedAction = pending\n").substringBefore("auditHeld(pending, ConfirmationGate.APPROVED")
        val late = approved.indexOf("val late = HeldStart.late(pending.arrivedAt, SystemClock.elapsedRealtime(), pending.raw)")
        assertTrue(late >= 0)
        assertTrue(late < approved.indexOf("SystemClock.elapsedRealtime() + HeldStart.FOREGROUND_WAIT_MS"))
        assertTrue(late < approved.indexOf("dispatchAction(pending.raw, pending.generation, held = pending)"))
        assertTrue(approved.contains("late -> HandleResult(false, \"approval_expired\")"))
        assertTrue(approved.contains("val ready = !late && "))
        assertFalse(Regex("""elapsedRealtime\(\) \+ [0-9]""").containsMatchIn(approved))
        // Quick task 261228-prh: an address needs no app in front, so it waits for the sheet to go and for nothing else.
        assertTrue(approved.contains("(!opens || ConfirmationActivity.isShowing()) &&"))
        assertTrue(approved.contains("HeldStart.inPlace(pending.raw, pending.targetPackage, foregroundInfo().packageName)"))
        assertTrue(approved.contains("!locked() && bridge.linkUp(pending.generation) &&"))
        val words = repoFile("$main/act/ResultWords.kt").readText()
        assertTrue(words.contains("\"approval_expired\" to Words("))
    }

    @Test
    fun cardAndCapabilityPromptsOutlastTheirControllersTimers() {
        val vault = repoFile("$main/vault/VaultController.kt").readText()
        val capability = repoFile("$main/capability/CapabilityController.kt").readText()
        val fill = constant(vault, "FILL_TIMEOUT_MS")
        val approval = constant(capability, "APPROVAL_MS")
        assertEquals(40_000L, fill)
        assertEquals(35_000L, approval)
        assertTrue(ConfirmationGate.OWN_DEADLINE_MS >= fill)
        assertTrue(ConfirmationGate.OWN_DEADLINE_MS >= approval)
        // These are the two tools whose prompts keep their own deadline.
        assertTrue(vault.contains("gate.open(\"use_payment_method\""))
        assertTrue(capability.contains("const val TOOL = \"invoke_capability\""))
        // What the server waits for those two: frames of their own, not mcp:execute-action, with a longer wait than
        // their controllers' own deadlines, which refuse a late start there (review A-WR-02).
        val parity = repoFile("mcp/src/phone/parity-tools.ts").readText()
        val capabilityTools = repoFile("mcp/src/phone/capability-tools.ts").readText()
        val (paymentType, paymentWait) = phoneTool(parity, "use_payment_method")
        val (invokeType, invokeWait) = phoneTool(capabilityTools, "invoke_capability")
        assertEquals("mcp:use-payment-method", paymentType)
        assertEquals("mcp:capabilities-invoke", invokeType)
        assertEquals(42_000L, paymentWait)
        assertEquals(40_000L, invokeWait)
        assertTrue(fill < paymentWait)
        assertTrue(approval < invokeWait)
        assertTrue(vault.contains("SystemClock.elapsedRealtime() < fill.deadline"))
        assertTrue(capability.contains("SystemClock.elapsedRealtime() >= approval.expiresAt"))
        // The fill's 40 s counts the card's sheet and the file's open only: after the sheet the fill opens the file
        // with no fingerprint step (quick task 261216-pn6).
        assertFalse(vault.contains("authenticateVault"))
        assertTrue(vault.contains("open(fill)"))
    }

    /** A phone tool's message type and its timeoutMs, from its entry in a phone tool list. */
    private fun phoneTool(source: String, name: String): Pair<String, Long> {
        val entry = source.substringAfter("name: '$name',").substringBefore("\n  },")
        val type = Regex("""type: '([^']+)'""").find(entry)?.groupValues?.get(1) ?: error("no type for $name")
        val wait = Regex("""timeoutMs: ([0-9_]+)""").find(entry)?.groupValues?.get(1)?.replace("_", "")?.toLong()
            ?: error("no timeoutMs for $name")
        return type to wait
    }

    /** A private `const val NAME = 12_345L` line's value. */
    private fun constant(source: String, name: String): Long {
        val match = Regex("""const val $name = ([0-9_]+)L""").find(source) ?: error("no $name")
        return match.groupValues[1].replace("_", "").toLong()
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
