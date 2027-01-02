package com.fullselfbrowsing.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.session.MediaSession
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Toast
import com.fullselfbrowsing.phone.act.AppNames
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.act.StaleRef
import com.fullselfbrowsing.phone.act.TextTarget
import com.fullselfbrowsing.phone.act.ActionEnvironment
import com.fullselfbrowsing.phone.act.ActionExecutor
import com.fullselfbrowsing.phone.act.ActionResult
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.act.Behind
import com.fullselfbrowsing.phone.act.Bypassed
import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.act.UrlHandlers
import com.fullselfbrowsing.phone.act.RecentApps
import com.fullselfbrowsing.phone.act.GestureSink
import com.fullselfbrowsing.phone.act.Perception
import com.fullselfbrowsing.phone.act.PerceptionResult
import com.fullselfbrowsing.phone.act.PictureWay
import com.fullselfbrowsing.phone.act.PlatformGestureSink
import com.fullselfbrowsing.phone.act.RealSettle
import com.fullselfbrowsing.phone.act.ScreenshotGrab
import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.WindowPart
import com.fullselfbrowsing.phone.act.WindowParts
import com.fullselfbrowsing.phone.act.WindowTrail
import com.fullselfbrowsing.phone.autopilot.OpenRouterAccount
import com.fullselfbrowsing.phone.autopilot.VoiceAutopilot
import com.fullselfbrowsing.phone.autopilot.VoiceFace
import com.fullselfbrowsing.phone.autopilot.VoicePhone
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.ClickTarget
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.bridge.PairingEnd
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.capability.CapabilityController
import com.fullselfbrowsing.phone.capability.CapabilityForeground
import com.fullselfbrowsing.phone.capability.ReplyGrant
import com.fullselfbrowsing.phone.indicator.AgentNotifier
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.indicator.RequestNotifier
import com.fullselfbrowsing.phone.indicator.ResumeAsk
import com.fullselfbrowsing.phone.indicator.VisualSession
import com.fullselfbrowsing.phone.indicator.VoiceTouches
import com.fullselfbrowsing.phone.indicator.VolumeChord
import com.fullselfbrowsing.phone.indicator.Attached
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.CapturedScreen
import com.fullselfbrowsing.phone.project.CaptureMask
import com.fullselfbrowsing.phone.project.Element
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.LiveTree
import com.fullselfbrowsing.phone.project.MAX_SCREEN_NODES
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.ShownWindow
import com.fullselfbrowsing.phone.project.ShownWindows
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.project.WindowMapper
import com.fullselfbrowsing.phone.record.PackageGuides
import com.fullselfbrowsing.phone.record.DebugLog
import com.fullselfbrowsing.phone.record.PackageMemory
import com.fullselfbrowsing.phone.record.Box
import com.fullselfbrowsing.phone.record.DisplayInfo
import com.fullselfbrowsing.phone.record.RecordedPill
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.RecordingTimeline
import com.fullselfbrowsing.phone.record.RecordingTools
import com.fullselfbrowsing.phone.record.RunFollower
import com.fullselfbrowsing.phone.record.SessionGrace
import com.fullselfbrowsing.phone.record.SessionJournal
import com.fullselfbrowsing.phone.record.SessionRecording
import com.fullselfbrowsing.phone.record.SessionRecorder
import com.fullselfbrowsing.phone.record.StillWorker
import com.fullselfbrowsing.phone.record.UsageMeter
import com.fullselfbrowsing.phone.safety.AdvancedProtectionProbe
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AdvancedProtectionQueryFailed
import com.fullselfbrowsing.phone.safety.AuditLog
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.EffectClassifier
import com.fullselfbrowsing.phone.safety.InjectionHook
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.PauseLatch
import com.fullselfbrowsing.phone.safety.PillTouches
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets
import com.fullselfbrowsing.phone.session.AndroidProtectedSession
import com.fullselfbrowsing.phone.session.ProtectedSessionController
import com.fullselfbrowsing.phone.session.Reason
import com.fullselfbrowsing.phone.session.WakeReady
import com.fullselfbrowsing.phone.shell.AgentSettings
import com.fullselfbrowsing.phone.shell.ConfirmationActivity
import com.fullselfbrowsing.phone.shell.ConsentActivity
import com.fullselfbrowsing.phone.shell.NoticeCopy
import com.fullselfbrowsing.phone.shell.OnboardingFlow
import com.fullselfbrowsing.phone.shell.OwnScreen
import com.fullselfbrowsing.phone.shell.ReplyGrantActivity
import com.fullselfbrowsing.phone.shell.ShellCopy
import com.fullselfbrowsing.phone.shell.VaultSurface
import com.fullselfbrowsing.phone.shell.Words
import com.fullselfbrowsing.phone.telemetry.Telemetry
import com.fullselfbrowsing.phone.trigger.LiveTriggers
import com.fullselfbrowsing.phone.vault.LockState
import com.fullselfbrowsing.phone.vault.VaultController
import com.fullselfbrowsing.phone.vault.VaultForeground
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.voice.Used
import com.fullselfbrowsing.phone.voice.VoiceRecording
import com.fullselfbrowsing.phone.voice.VoiceService
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import com.fullselfbrowsing.phone.shell.PhoneSettings
import com.fullselfbrowsing.phone.shell.ConsentCopy
import com.fullselfbrowsing.phone.shell.RulesCopy
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import java.io.File

class PhoneAccessibilityService : AccessibilityService() {
    val badge = OverlayBadge()
    val pauseLatch = PauseLatch {
        HandsetState.paused.value = it
        badge.setPaused(it)
        voiceLazy.value.paused(it)
        refreshNotification()
    }
    val supervisor = SafetySupervisor(ConfirmationGate.process, pauseLatch, bypass = { PhoneSettings.bypass(this) })
    val refs = com.fullselfbrowsing.phone.project.RefTable()
    val secrets = TypedSecrets()
    val platformSink = PlatformGestureSink(this)
    val gestureSink: GestureSink = platformSink
    private val liveTree = LiveTree(this, refs)
    private val projector = Projector(refs, secrets)
    private val recorder by lazy { SessionRecorder(secrets, File(filesDir, SessionJournal.FILE)) }
    /** Its storage limit, its retention and what one recording may take follow the owner's Settings choices. */
    private val recordings by lazy {
        RecordingStore(
            File(filesDir, RecordingStore.DIRECTORY),
            maxRecordingBytes = { RecordingStore.limitFor(PhoneSettings.read(this).replayPx) },
            maxTotalBytes = { PhoneSettings.read(this).storageBytes },
            maxAgeMs = { PhoneSettings.read(this).retentionMs },
        )
    }
    private val recording by lazy {
        RecordingTools(checkNotNull(recorder.journal), supervisor.gate, ::recordingBlocked) { recordings.stats(it).wire() }
    }
    private val stillThread = HandlerThread("fsb-session-stills")
    /** Keeps a still of the screen at each agent action, for look-only playback on this phone. */
    private val stills: SessionRecording by lazy {
        stillThread.start()
        val handler = Handler(stillThread.looper)
        SessionRecording(
            store = recordings,
            capture = { taken ->
                ScreenshotGrab.still(this, { asked -> val request = protectedSession.quietly(asked); mainExecutor.execute { badge.quietly(request) } }, taken, ::captureMask,
                    PhoneSettings.read(this).replayPx, underOverlay())
            },
            refusal = ::stillRefusal,
            display = { resources.displayMetrics.let { DisplayInfo(it.widthPixels, it.heightPixels, it.density) } },
            worker = object : StillWorker {
                override fun post(delayMs: Long, task: () -> Unit): () -> Unit {
                    val posted = Runnable(task)
                    handler.postDelayed(posted, delayMs)
                    return { handler.removeCallbacks(posted) }
                }
            },
            now = SystemClock::elapsedRealtime,
        )
    }
    /** Debug mode's log. It keeps nothing while the switch is off. */
    private val debugLog by lazy { DebugLog.of(this) }
    private val memory by lazy { PackageMemory(File(filesDir, PackageMemory.FILE)) }
    private val triggers = LiveTriggers(refs, secrets)
    /** The settings tool. The app rules it reads cover every app with a launcher icon, as the Safeguard tab does. */
    private val agentSettings by lazy {
        AgentSettings(this, rules = {
            catalog.refreshIfOlder(packageManager, SystemClock.elapsedRealtime())
            feedLaunchable()
            AppAccess.rules(catalog.list().map { it.packageName })
        })
    }
    private val changedPackages = PendingContentChanges()
    private val observationThread = HandlerThread("fsb-screen-observation")
    private lateinit var observationHandler: Handler

    private val catalog = AppCatalog(emptyList())

    /**
     * An app installed or updated while the service runs joins the launcher set at once, so the default covers it
     * before the agent reads it (review CR-02). Runs on the observation thread, not the main one.
     */
    private val packageChanges = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            catalog.refresh(packageManager, SystemClock.elapsedRealtime())
            feedLaunchable()
        }
    }
    private val recentApps = RecentApps()
    /** Each agent's recording run. A new run from the same agent ends the open session. */
    private val runs = RunFollower()
    /**
     * Ends a session whose socket dropped and did not come back within a minute. It closes under the
     * request lock, so it never interleaves with an action, and only while the bridge is still down.
     */
    private val grace = SessionGrace(
        schedule = { task, delay -> if (::observationHandler.isInitialized) observationHandler.postDelayed(task, delay) },
        cancel = { task -> if (::observationHandler.isInitialized) observationHandler.removeCallbacks(task) },
        expire = {
            bridge.serializeRequest {
                // Not under a task of the voice autopilot's: the session is its own, and ends with it.
                if (bridge.dropped && !bridge.localOpen) {
                    closeSession()
                    recentApps.clear()
                }
            }
        },
    )
    private val capabilities by lazy {
        CapabilityController(
            this,
            { foregroundInfo().let { CapabilityForeground(it.packageName, it.windowId) } },
            ::locked,
            ::showGate,
        )
    }
    internal val vault by lazy {
        VaultController(
            service = this,
            tree = liveTree,
            foreground = { foregroundInfo().let { VaultForeground(it.packageName, it.windowId) } },
            locked = ::locked,
            showGate = ::showGate,
        )
    }
    /** A held agent action. [arrivedAt] is when its frame reached the phone, on SystemClock.elapsedRealtime. */
    private data class PendingAction(
        val raw: String,
        val generation: Long,
        val targetPackage: String?,
        val effect: Effect?,
        val arrivedAt: Long,
    )
    @Volatile private var pendingAction: PendingAction? = null
    @Volatile private var approvedAction: PendingAction? = null
    @Volatile private var gateVisible = false
    /** Wakes a locked phone for the agent and locks it again (quick task 261216-j18). Off unless the owner allows it. */
    private val protectedSessionLazy = lazy { AndroidProtectedSession(this) }
    internal val protectedSession by protectedSessionLazy
    private lateinit var notifier: AgentNotifier
    /** The voice autopilot (Phase 14): it listens, works on this phone with the owner's own model, and has no terminal. */
    private val voiceLazy = lazy { VoiceAutopilot(ForVoice()) }
    internal val voice by voiceLazy
    /** A touch on the voice pill is a word to FSB, and no hand on the phone. */
    private val pillTouches = PillTouches(pauseLatch)
    /** Held here, as [settingsListener] is. */
    private val accountListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> voiceReady() }

    /** The language the notification is in. */
    private var spoken: Locale? = null
    /** The volume chord's MediaSession, which exists only while Volume down x3 is on in Settings. */
    private val volumeKill = Attached({ VolumeChord { stopAgent() }.attach(this) }, MediaSession::release)
    /** Anonymous usage and failure counts (quick task 261221-8yq). It sends on a thread of its own, never on a caller's. */
    private val telemetryLazy = lazy {
        Telemetry(applicationContext) { if (bridge.lease.heldByTerminal(SystemClock.elapsedRealtime()) > 0) 1 else 0 }
    }
    private val telemetry by telemetryLazy
    /** Held here: SharedPreferences keeps its listeners weakly, and a listener in a local would stop firing. */
    private val settingsListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key -> settingChanged(key) }

    val bridge: BridgeClient by lazy {
        BridgeClient(TokenStore(filesDir), supervisor, clock = SystemClock::elapsedRealtime).also { client ->
            client.snapshotProvider = { projectSnapshot() }
            client.contextProvider = { raw -> actionContext(raw) }
            client.targetResolver = ::clickTarget
            client.actionHandler = ::dispatchAction
            client.perceptionHandler = { raw -> dispatchPerception(raw) }
            // Asked by the bridge before its screen guard: this answer reads no screen.
            client.diagnosticsHandler = { raw -> diagnostics(raw) }
            client.deviceName = {
                val chosen = runCatching { Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME) }.getOrNull()
                DeviceName.of(chosen, Build.MODEL.orEmpty())
            }
            client.phoneToolHandler = { raw ->
                vault.handle(raw) ?: capabilities.handle(raw) ?: recording.handle(raw)
                    ?: dispatchObservation(raw)
            }
            client.privateSurfaceVisible = {
                deviceUiVisible() || capabilities.busy || approvedAction != null
            }
            // A login fill shows nothing, so it is not worded as the FSB app's screen in front (review IN-06).
            client.privateSurfaceWords = { privateSurfaceWords() }
            client.ownScreen = { ownScreen() }
            client.screenGuard = { screenRefusal() }
            client.lockedOut = ::lockedOut
            client.keyguardUp = ::locked
            // The protected session sees every call but the ping first, and every answer it did not write itself.
            client.callFilter = { raw, type, generation, arrivedAt -> protectedSession.before(raw, type, generation, arrivedAt) }
            client.resultFilter = { id, result -> protectedSession.after(id, result) }
            client.onPairFailed = {
                debugLog.event("pairing failed")
                // The sentence is about Wi-Fi. The cable keeps its own status.
                if (client.sessionPurpose == com.fullselfbrowsing.phone.bridge.PairingPayload.LAN) {
                    HandsetState.pairFailed.value = true
                }
            }
            // The computer answered and turned the code away, over the cable or Wi-Fi: the onboarding's Allow shows
            // This code expired, not a computer it could not find (review IN-54).
            client.onPairRefused = {
                debugLog.event("pairing refused")
                HandsetState.pairRefused.value = true
            }
            // The computer ended this binding while the phone was connected: removed with pair --phone --forget, or run
            // out (review VG-01). The phone unpairs as its own Unpair does, so the panel lands on Overview. Nothing is
            // sent: the bridge has dropped the socket the computer closed, so the unbind finds no session to tell.
            client.onBindingEnded = {
                debugLog.event("unpaired by the computer")
                unpair()
            }
            // A Wi-Fi binding's computer is looked for on the phone's local networks when its saved address stops
            // answering: another network, or a new address from the router (quick task 261226-0b3).
            client.finder = com.fullselfbrowsing.phone.bridge.ComputerFinder.System
            client.onDialMoved = {
                // The address is in Settings, and nowhere in the log.
                debugLog.event("computer found at another address")
                HandsetState.dialMoved()
            }
            client.onReconnectStalled = {
                debugLog.event("terminal still not reached")
                // The Overview's card is about Wi-Fi. That the phone is away is said over the cable too.
                if (client.sessionPurpose == com.fullselfbrowsing.phone.bridge.PairingPayload.LAN) {
                    HandsetState.unreachable.value = true
                }
                HandsetState.away.value = true
                refreshNotification()
            }
            // Settings, read at every drop. Off, nothing is retried and the Overview offers Reconnect.
            client.autoReconnect = { PhoneSettings.read(this).reconnect }
            client.onReconnectSkipped = {
                debugLog.event("waiting for Reconnect")
                HandsetState.waiting.value = HandsetState.bound.value
                // Nothing retries, so the pill must not go on saying "Reconnecting to terminal" while the header and
                // the notification say Disconnected (answer 8, review A-WR-01). Its session ends; the agent's next
                // call after a Reconnect starts a new one.
                if (HandsetState.waiting.value) badge.endSession()
                badge.refresh()
                refreshNotification()
            }
            client.onPaired = {
                debugLog.event("paired")
                // A new pairing may be another computer: nothing the last one's agents did carries over.
                recentApps.clear()
                runs.clear()
                HandsetState.paired(this, ConsentCopy.agentLabel)
                badge.refresh()
                refreshNotification()
            }
            client.onAuthSocketOpened = {
                // Back within the grace period: the session goes on. A new run id still ends it.
                grace.back()
                debugLog.event("connected", if (client.sessionPurpose == com.fullselfbrowsing.phone.bridge.PairingPayload.LAN) "over Wi-Fi" else "over USB")
                HandsetState.reconnecting.value = false
                HandsetState.unreachable.value = false
                HandsetState.away.value = false
                HandsetState.waiting.value = false
                badge.refresh()
                refreshNotification()
                telemetry.connected()
                protectedSession.authSocketOpened()
            }
            // The round trip for the Settings card and trace, and nothing else: pings and pongs stay out of the debug
            // log, telemetry, the badge and the notification (D-15).
            client.onRoundTrip = { ms -> HandsetState.answered(ms, SystemClock.elapsedRealtime()) }
            client.onDisconnected = {
                debugLog.event("disconnected")
                HandsetState.reconnecting.value = HandsetState.bound.value
                badge.refresh()
                refreshNotification()
                // While the voice autopilot works, what waits here is its own: no terminal's agent could have asked for it.
                // A phone whose computer is off reports a drop at every retry, twice a minute.
                if (!client.localOpen || client.isShutDown) {
                    dropWaiting()
                    // A dropped socket usually comes back, and the session goes on when it does. A stop or an
                    // unpair ends it now. A failed reconnect reports the drop again without restarting the minute.
                    if (client.isShutDown || !::observationHandler.isInitialized) closeSession() else grace.dropped()
                }
                changedPackages.clear()
                triggers.clear()
                telemetry.disconnected()
                protectedSession.connectionLost()
            }
            client.onConfirmation = { raw ->
                if (pendingAction == null) {
                    pendingAction = PendingAction(
                        raw, client.driver, supervisor.gate.pendingPackage, supervisor.gate.pendingEffect,
                        client.requestArrivedAt,
                    )
                }
                showGate()
            }
            client.onActivity = { form -> badge.noteActivity(form) }
            // The usage meter: counts characters and screenshot sizes only, never what a request or result says.
            client.onInbound = { id, type, chars, label -> UsageMeter.current?.inbound(id, type, chars, label) }
            client.onResultSent = { id, result, json ->
                UsageMeter.current?.resultSent(id, result.success, json, result.payload["image"] as? String)
            }
            client.onAsked = { type, tool -> debugLog.asked(type, tool) }
            client.onAnswered = { type, tool, argKeys, result, tookMs ->
                debugLog.answered(type, tool, result.success, result.errorCode, tookMs)
                telemetry.answered(type, tool, argKeys, result)
            }
            client.onRefusal = { code ->
                if (code == "pairing_lost" || code == "advanced_protection") {
                    stopAgent(if (code == "advanced_protection") KillSwitch.PROTECTION else KillSwitch.LOST)
                }
            }
        }
    }

    val executor: ActionExecutor by lazy {
        ActionExecutor(
            supervisor = supervisor,
            sink = gestureSink,
            refs = refs,
            badge = badge,
            sdk = Build.VERSION.SDK_INT,
            tree = { snapshotText() },
            catalog = catalog,
            nodeLookup = { ref -> liveTree.mask(ref) },
            nodeAt = { x, y -> liveTree.maskAt(x, y) },
            focusedNode = { liveTree.focusedMask() },
            packageLookup = { ref -> liveTree.packageOf(ref) },
            environment = {
                // A window in front with no tree yet is waited for briefly. One still unreadable is no app at all,
                // never FSB's own, whose package passes every access check (quick task 261216-pn4, re-review CR-01).
                val info = settledForeground()
                ActionEnvironment(
                    locked = lockedOut() != null,
                    pairingLost = bridge.linkLost,
                    packageName = info.packageName.takeUnless { info.rootless },
                    unreadable = info.rootless,
                )
            },
            windowPackage = ::packageForWindow,
            secrets = secrets,
            clock = RealSettle(),
            targetLookup = { ref -> liveTree.highlight(ref)?.let { (bounds, editable) -> OverlayBadge.Target(bounds, editable) } },
            urlHandlers = { UrlHandlers.of(packageManager, it) },
            windowPackageAt = { x, y -> ShownWindows.at(shownWindows(), x, y)?.pkg },
            unreadableAt = { x, y, wait ->
                ShownWindows.unreadableAt(if (wait) settledWindows(x, y) else shownWindows(), x, y)
            },
            treeNow = { snapshotText(settle = false) },
            installed = { pkg -> runCatching { packageManager.getPackageInfo(pkg, 0) }.isSuccess },
            elements = ::shownElements,
        )
    }

    val perception: Perception by lazy {
        Perception(
            supervisor = supervisor,
            fixture = Fixture(emptyList(), packageName, "Phone", ".Service"),
            projector = projector,
            recorder = recorder,
            live = { currentFixture() },
            secrets = secrets,
            refs = refs,
        )
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        active = this
        AuditLog.install(filesDir).warm()
        HandsetState.restore(this)
        HandsetState.paused.value = false
        HandsetState.waiting.value = false
        HandsetState.away.value = false
        if (!observationThread.isAlive) observationThread.start()
        observationHandler = Handler(observationThread.looper)
        // The access prefs load off the main thread. feedLaunchable below takes the same store, waiting only if the
        // load is still running, so it is in place before any event or agent call is handled (review IN-02).
        observationHandler.post { AppAccess.install(this) }
        observationHandler.post {
            UsageMeter.install(this).onCounted = telemetry.counted
            telemetry.started()
        }
        // Quick task 261216-tr0 (D2, D5, D6): the Lock screen PIN's locked-usable copy is dropped at start when the
        // switch is off, the phone has no secure lock, or an older build wrote it. So are the groups an earlier build let
        // the owner turn off. On the vault thread; no vault opens.
        VaultStore.tidy(this)
        runCatching {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_PACKAGE_ADDED)
                addAction(Intent.ACTION_PACKAGE_REPLACED)
                addDataScheme("package")
            }
            androidx.core.content.ContextCompat.registerReceiver(
                this, packageChanges, filter, null, observationHandler, androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED,
            )
        }
        if (Build.VERSION.SDK_INT >= 33) {
            val info = serviceInfo
            if (info != null) {
                info.flags = info.flags or AccessibilityServiceInfo.FLAG_INPUT_METHOD_EDITOR
                serviceInfo = info
            }
        }
        platformSink.performOn = { ref, action -> !platformSink.surfaceProtected() && liveTree.perform(ref, action) }
        platformSink.surfaceProtected = {
            supervisor.selfDisabled || deviceUiVisible() || protectedSession.screenUnsafe() || lockHolds()
        }
        // The same, but for FSB's own control panel once its owner has left it alone: the agent may leave that.
        platformSink.leaveProtected = {
            supervisor.selfDisabled || ownUiHolds() || protectedSession.screenUnsafe() || lockHolds()
        }
        // A raw gesture is refused from the wake of a protected session until it is over, and the session goes on.
        platformSink.beforeGesture = { !protectedSession.gestureRefused() }
        platformSink.pointRefused = { x, y ->
            ShownWindows.touchRefused(settledWindows(x, y), x, y, AppAccess::answer, platformSink.approvedScreen)
        }
        // The check just before the send reads once and never waits: a window not readable there is refused.
        platformSink.pointRefusedNow = { x, y ->
            ShownWindows.touchRefused(shownWindows(), x, y, AppAccess::answer, platformSink.approvedScreen)
        }
        perception.screenGuard = { fixture -> screenRefusal(fixture.nodes) }
        platformSink.feedback = { bounds, x, y, tapped ->
            // The highlight follows the action (setActing); a tap adds the phone's ripple.
            if (tapped) badge.ripple(x, y)
            stills.mark(bounds?.let { Box(it.left, it.top, it.right, it.bottom) }, x, y, tapped)
        }
        platformSink.inputStart = { bounds -> badge.beginInput(bounds) }
        platformSink.inputDone = { badge.endInput() }
        recorder.onClosed = { saved, status ->
            // Before a result reaches the pill, so a pill still up is seen here as the session left it.
            stills.finish(status, keep = saved != null, pill = recordedPill()) { recorder.journal?.ids().orEmpty() }
        }
        stills.sweep { recorder.journal?.ids().orEmpty() }
        platformSink.boundsOf = { ref -> liveTree.bounds(ref) }
        platformSink.scrollTargetOf = { ref, forward -> liveTree.scrollTarget(ref, forward) }
        platformSink.scrollChainOf = { target, forward -> liveTree.scrollChain(target, forward) }
        platformSink.scrollWith = { target, action ->
            !platformSink.surfaceProtected() && liveTree.scrollWith(target, action)
        }
        perception.screenBounds = ::screenBounds
        perception.boundsOf = { ref -> liveTree.bounds(ref)?.let { Bounds(it.left, it.top, it.right, it.bottom) } }
        perception.captureSink = { overlays, part ->
            if (deviceUiVisible() || vault.containsFilledSecrets) null else {
                // The extension hides its overlays unless include_fsb_overlays is set, so the phone does too. While one is
                // up, the picture comes from the windows under it where Android can, and [quiet] is what is left otherwise.
                // The touch-to-lock layer is cleared from every screenshot, the overlays asked for or not.
                val quiet: ((resume: () -> Unit) -> Unit) -> Unit = { asked -> val request = protectedSession.quietly(asked); mainExecutor.execute { badge.quietly(request) } }
                // With the switch off and no layer up there is nothing to clear, so the capture is today's (review A-IN-08).
                val layerOnly: (((resume: () -> Unit) -> Unit) -> Unit)? = if (protectedSession.enabled || protectedSession.layerShown) {
                    { asked -> mainExecutor.execute { protectedSession.layerQuietly(asked) } }
                } else null
                ScreenshotGrab.grab(this, if (overlays) layerOnly else quiet, ::captureMask, PhoneSettings.read(this).screenshotPx, part, underOverlay(kept = overlays)).takeUnless {
                    val now = readWindows()
                    deviceUiVisible() || vault.containsFilledSecrets || now.cut || screenRefusal(now.nodes) != null
                }
            }
        }
        perception.sheetVisible = { gateVisible || deviceUiVisible() }
        perception.windowsRefusal = { (captureMask() as? CaptureMask.Refuse)?.code }
        perception.coverRefusal = {
            ResultWords.COVERED.takeIf { protectedSession.covering && Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE }
        }
        perception.beforeCapture = {
            val info = foregroundInfo()
            perception.packageName = info.packageName
            perception.passwordVisible = vault.containsFilledSecrets || liveTree.hasSecret()
        }
        // The process-wide gate reads the owner's approval timeout at each prompt, through the application context so
        // it never keeps a destroyed service.
        val app = applicationContext
        supervisor.gate.timeoutMs = { PhoneSettings.read(app).approvalMs }
        supervisor.gate.onResolved = resolved@{ approved ->
            gateVisible = false
            ConfirmationActivity.finishIfShowing()
            if (vault.resolvePayment(approved)) return@resolved
            if (capabilities.resolveApproval(approved)) return@resolved
            val pending = pendingAction ?: return@resolved
            pendingAction = null
            val id = EnvelopeCodec.field(pending.raw, "id") ?: return@resolved
            if (!approved) {
                // Declined, or not answered before the sheet closed: the held call is over, not still waiting.
                // The row says which: declined, timeout or cancelled (review IN-04).
                bridge.sendResult(id, HandleResult(false, "confirmation_denied"), pending.generation)
                auditHeld(pending, supervisor.gate.closedAs, "confirmation_denied")
                return@resolved
            }
            approvedAction = pending
            observationHandler.post {
                bridge.serializeRequest {
                    if (approvedAction !== pending) return@serializeRequest
                    try {
                        // The server stops waiting for the frame 30 s after it was sent. An action that could no
                        // longer answer inside that wait, counting the foreground wait, its own longest run and the
                        // settle wait, does not start: the agent was or is about to be told it timed out, and a retry
                        // would run it twice (review A-WR-02).
                        val late = HeldStart.late(pending.arrivedAt, SystemClock.elapsedRealtime(), pending.raw)
                        // FSB's own screen in front is the sheet, on its way out. For an address the control panel may
                        // stay there, so that one waits only for the sheet.
                        val opens = HeldStart.opens(pending.raw)
                        val deadline = SystemClock.elapsedRealtime() + HeldStart.FOREGROUND_WAIT_MS
                        while (!late && approvedAction === pending && foregroundInfo().packageName == packageName &&
                            (!opens || ConfirmationActivity.isShowing()) &&
                            SystemClock.elapsedRealtime() < deadline) Thread.sleep(30)
                        val ready = !late && approvedAction === pending && !locked() && bridge.linkUp(pending.generation) &&
                            HeldStart.inPlace(pending.raw, pending.targetPackage, foregroundInfo().packageName)
                        val result = when {
                            late -> HandleResult(false, "approval_expired")
                            ready -> dispatchAction(pending.raw, pending.generation, held = pending)
                            else -> HandleResult(false, "confirmation_target_changed")
                        }
                        bridge.sendResult(id, result, pending.generation)
                        auditHeld(pending, ConfirmationGate.APPROVED, result.errorCode ?: "ok")
                    } finally {
                        bridge.withSession(pending.generation) {
                            supervisor.gate.clearApproval()
                            approvedAction = null
                        }
                    }
                }
            }
        }
        badge.byVoice = { bridge.localOpen }
        badge.voiceTouches = object : VoiceTouches {
            override fun touched() = pillTouches.touched(SystemClock.uptimeMillis())
            override fun stop() = voice.stop()
            override fun everyone() = voice.everyone()
            override fun read() = voice.read()
        }
        notifier = AgentNotifier(this, badge) { bridge.lease.heldByTerminal(SystemClock.elapsedRealtime()) > 0 }
        bridge.lease.onHolder = {
            refreshNotification()
            observationHandler.removeCallbacks(leaseEnds)
            observationHandler.post(leaseEnds)
        }
        OpenRouterAccount.prefs(this).registerOnSharedPreferenceChangeListener(accountListener)
        voiceReady()
        spoken = Words.locale
        notifier.startBound()
        supervisor.onInjectionBlocked = {
            mainExecutor.execute {
                if (active === this) {
                    runCatching { Toast.makeText(this, ShellCopy.stoppedBecause(KillSwitch.INSTRUCTIONS), Toast.LENGTH_LONG).show() }
                    stopAgent(KillSwitch.INSTRUCTIONS)
                }
            }
        }
        catalog.refresh(packageManager, SystemClock.elapsedRealtime())
        feedLaunchable()
        // A saved binding this build does not dial, such as one an earlier build made with
        // the relay, is deleted before anything reads it: the recovery below asks whether a pairing is left.
        TokenStore(filesDir).forgetDisallowed()
        // A session the last instance left unlocked is locked before anything dials or answers (D-03, OQ2).
        protectedSession.recover(TokenStore(filesDir).let { it.readDeviceId() != null && it.readSecret() != null })
        try {
            if (AdvancedProtectionProbe.enabled(this) == true) {
                stopAgent(KillSwitch.PROTECTION)
                return
            }
        } catch (failed: AdvancedProtectionQueryFailed) {
            stopAgent(KillSwitch.PROTECTION_UNKNOWN)
            return
        }
        volumeKill.apply(PhoneSettings.read(this).volumeKill)
        PhoneSettings.prefs(this).registerOnSharedPreferenceChangeListener(settingsListener)
        debugLog.event("service on")
        val client = bridge
        val pending = PendingPair.take(filesDir)
        if (pending != null) {
            beginPair(pending.token, pending.dial, pending.purpose, pending.fingerprint)
        } else if (client.reconnectAuth().ok) {
            val store = TokenStore(filesDir)
            val id = store.readDeviceId()
            val secret = store.readSecret()
            if (id != null && secret != null) {
                client.sessionPurpose = store.readPurpose() ?: com.fullselfbrowsing.phone.bridge.PairingPayload.PURPOSE
                HandsetState.reconnecting.value = true
                HandsetState.bound.value = true
                badge.refresh()
                refreshNotification()
                // A Wi-Fi binding with no fingerprint cannot be dialled. Only a fresh code repairs it.
                if (client.openAuth(id, secret) == null) {
                    HandsetState.unreachable.value = true
                    HandsetState.away.value = true
                }
            }
        }
    }

    /** Each recorded session with whether it can be watched on this phone. */
    internal fun sessionRows() = recorder.journal?.summaries().orEmpty().map { it to recordings.stats(it.id) }

    /**
     * Sends the pairing request for [token]. False when nothing was sent: a dial this build does not allow, or a token
     * already used, which the onboarding's Allow shows as an expired code (D-16). The owner's Pause ends once the
     * request goes out, for the onboarding's Allow and for a code saved for this service alike, so a code that was not
     * sent resumes no agent (review IN-56).
     */
    fun beginPair(
        token: String,
        dial: String = com.fullselfbrowsing.phone.bridge.PairingPayload.LOOPBACK,
        purpose: String = com.fullselfbrowsing.phone.bridge.PairingPayload.PURPOSE,
        fingerprint: String = "",
    ): Boolean {
        if (!com.fullselfbrowsing.phone.bridge.PairingPayload.dialAllowed(purpose, dial)) return false
        if (!com.fullselfbrowsing.phone.bridge.PairingPayload.consume(token)) return false
        HandsetState.pairFailed.value = false
        HandsetState.pairRefused.value = false
        bridge.pendingDial = dial
        bridge.sessionPurpose = purpose
        // The Wi-Fi socket trusts only the certificate this fingerprint names.
        bridge.pendingFingerprint = fingerprint.takeIf { it.isNotEmpty() }
        if (bridge.openPair(token) != null) pauseLatch.clearFromResumeControl()
        return true
    }

    internal fun acceptReplyGrant(reply: ReplyGrant): Boolean {
        if (!capabilities.accept(reply)) return false
        pauseLatch.clearFromResumeControl()
        return true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == KillSwitch.ACTION) stopAgent()
        if (intent?.action == KillSwitch.REPOST) {
            repostNotification()
            // The swipe started this instance only to post the notification again, so the started state ends with
            // it, as for Grant and Deny (review WR-03). A bound instance stays bound; an unbound one goes away.
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (intent?.action == KillSwitch.RESUME) {
            // An instance started only for the tap, with no accessibility binding, has no agent to resume and goes away.
            if (active === this) resumeAgent()
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (intent != null && (intent.action == AppAccess.ACTION_GRANT || intent.action == AppAccess.ACTION_DENY)) {
            answerRequest(intent)
            // Started only for the answer, so the started state ends with it. An instance with no accessibility
            // binding goes away. The bound one stays bound, and turning FSB off in Accessibility still destroys it
            // (review WR-03).
            stopSelf(startId)
            return START_NOT_STICKY
        }
        return START_STICKY
    }

    /**
     * Resume agent from the notification (quick task 261223-30e): it ends an interruption and the owner's pause, as the
     * Overview's button does. The agent can never press it: while either holds, the phone refuses all it would need to.
     * On a locked phone it changes nothing yet, since anyone can reach a notification there: it opens the app, which asks
     * Android for the unlock and then calls [resumeUnlocked]. The shade closes, or the owner's next touch on it would
     * pause the agent again.
     */
    private fun resumeAgent() {
        if (locked()) {
            resumeAsk.asked()
            askUnlock()
            return
        }
        protectedSession.resume()
        pauseLatch.clearFromResumeControl()
        closeShade()
    }

    private fun askUnlock() {
        runCatching {
            startActivity(
                Intent(this, ConsentActivity::class.java)
                    .putExtra(ConsentActivity.EXTRA_UNLOCK, true)
                    .addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
                    ),
            )
        }
    }

    private val resumeAsk = ResumeAsk(SystemClock::elapsedRealtime)

    /** The waveform, tapped over the lock screen, waits for the unlock as Resume agent does. */
    private val voiceAsk = ResumeAsk(SystemClock::elapsedRealtime)

    /** Whether the waveform may open the microphone now. On a locked phone it asks for the unlock first. */
    internal fun voiceMayStart(): Boolean = !locked()

    internal fun askUnlockForVoice() {
        voiceAsk.asked()
        askUnlock()
    }

    /**
     * Whether the notification offers the waveform: the switch is on, for the owner's OpenRouter account or for the free
     * trial, and the microphone allowed.
     * Asked again when any of them can have changed. Off the main thread: it asks the Keystore.
     */
    internal fun voiceReady() {
        if (!::observationHandler.isInitialized) return
        observationHandler.post {
            val wanted = OpenRouterAccount.of(this).state().voice
            // Turned off, or disconnected, under a voice that is on: that is a stop.
            if (!wanted) voice.stop()
            val ready = wanted &&
                checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            if (HandsetState.voiceReady.value == ready) return@post
            HandsetState.voiceReady.value = ready
            refreshNotification()
        }
    }

    /** A terminal's agent that went quiet lets go of the phone without a word, and the waveform comes back then. */
    private val leaseEnds = object : Runnable {
        override fun run() {
            val left = bridge.lease.heldByTerminal(SystemClock.elapsedRealtime())
            if (left > 0) observationHandler.postDelayed(this, left) else refreshNotification()
        }
    }

    /** The screen went dark: the overlay leaves it, and the voice autopilot stops (D-07). */
    internal fun screenWentOff() {
        badge.rest()
        voice.cut()
    }

    /** What the voice autopilot asks of this service. */
    private inner class ForVoice : VoicePhone {
        override val context: Context get() = this@PhoneAccessibilityService
        override val bridge: BridgeClient get() = this@PhoneAccessibilityService.bridge

        override fun front(): String {
            val info = foregroundInfo()
            if (info.rootless || AppAccess.answer(info.packageName) != null) return ""
            return if (info.label == info.packageName) info.label else "${info.label} (${info.packageName})"
        }

        override fun secretAt(ref: String?): Boolean = bridge.serializeRequest {
            val field = if (ref != null) liveTree.mask(ref) ?: return@serializeRequest false else liveTree.focusedMask() ?: return@serializeRequest false
            PasswordMask.secretField(field)
        }

        override fun paused(): Boolean = pauseLatch.paused
        override fun goOn() {
            if (pauseLatch.paused) pauseLatch.clearFromResumeControl()
        }

        override fun taskBegins() {
            bridge.serializeRequest { closeSession() }
            uncover()
        }

        override fun taskEnds() = bridge.serializeRequest {
            dropWaiting()
            closeSession()
        }

        override fun letGo() = mainExecutor.execute {
            gestureSink.cancelInFlight()
            dropApproval()
        }

        override fun changed() = refreshNotification()
        override fun show(face: VoiceFace?) {
            badge.voice(face)
            if (!BuildConfig.VOICE_TEST) return
            val now = "pill " + (face?.run { "look=$look line=${line.javaClass.simpleName} moves=$heard locked=$locked" } ?: "gone")
            if (now != shown) tested(now)
            shown = now
        }
        override fun log(line: String) {
            debugLog.event("voice", line)
            tested(line)
        }
        private var shown = ""
        /** The build that tries the voice lock (issue 250) says over USB too whom it heard and what the pill showed. No word is in it. */
        private fun tested(line: String) {
            if (BuildConfig.VOICE_TEST) Log.i("fsb-voice", line)
        }

        override fun used(what: Used) {
            UsageMeter.current?.voiceReply(what.input.toLong(), what.output.toLong(), what.usd)
        }
        override fun acted(ok: Boolean) {
            UsageMeter.current?.voiceCall(ok)
        }
        override fun taskUsed(tokens: Long, cached: Long, whole: Boolean) = telemetry.taskEnded(tokens, cached, whole)
    }

    /** The agent notification, for the voice service to stand in the foreground with. */
    internal fun agentNotification() = notifier.current()

    /**
     * The owner unlocked the phone for a Resume agent, or a waveform, tapped over its lock screen. False when none was, or
     * it is locked.
     */
    internal fun resumeUnlocked(): Boolean {
        if (locked()) return false
        val speaks = voiceAsk.take()
        val resumes = resumeAsk.take()
        // From the app's own screen, which is still in front: Android gives the microphone to nobody else here.
        if (speaks) runCatching { startService(VoiceService.intent(this, VoiceService.START)) }
        if (resumes) resumeAgent()
        return speaks || resumes
    }

    /**
     * The notification shade closed. Android 11 has no such action, and lets any app send the broadcast: the permission
     * lint asks for came with Android 12.
     */
    @SuppressLint("MissingPermission")
    internal fun closeShade() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
        else @Suppress("DEPRECATION") runCatching { sendBroadcast(Intent(Intent.ACTION_CLOSE_SYSTEM_DIALOGS)) }
    }

    /**
     * Grant or Deny from a request notification. Only the access store, the audit log and the notification are
     * touched: never the bridge's frames, the badge or the approval gate. Deny acts at once; a Deny the agent
     * sends only clears its own request. A Grant grants only with no live agent session or a tripped pause
     * latch, which only a real touch trips. Otherwise it grants nothing and opens Safeguard, where the agent cannot
     * act, so a Grant there is the owner's.
     */
    private fun answerRequest(intent: Intent) {
        val pkg = AppAccess.requestPackage(intent.data?.schemeSpecificPart)
        val pending = pkg != null && AppAccess.install(this).pending().any { it.pkg == pkg }
        when (AppAccess.routeRequest(intent.action, pkg, pending, agentSessionLive(), pauseLatch.paused)) {
            AppAccess.RequestAnswer.Ignore -> Unit
            AppAccess.RequestAnswer.OpenRules -> openRules()
            AppAccess.RequestAnswer.Deny -> if (pkg != null) {
                if (!AppAccess.deny(this, pkg)) noLongerPending()
                RequestNotifier.cancel(this, pkg)
            }
            AppAccess.RequestAnswer.Grant -> if (pkg != null) {
                if (!AppAccess.grant(this, pkg)) noLongerPending()
                RequestNotifier.cancel(this, pkg)
            }
            AppAccess.RequestAnswer.Stale -> if (pkg != null) {
                RequestNotifier.cancel(this, pkg)
                noLongerPending()
            }
        }
    }

    /** A Grant or Deny that met an expired or answered request did nothing, and says so (review WR-08). */
    private fun noLongerPending() {
        runCatching { Toast.makeText(applicationContext, RulesCopy.NO_LONGER_PENDING, Toast.LENGTH_SHORT).show() }
    }

    /** Checks [active] first, so an instance started only for a Grant never builds the bridge. */
    private fun agentSessionLive(): Boolean =
        active === this && !bridge.isShutDown && !supervisor.selfDisabled &&
            (bridge.localOpen || (bridge.connectionGeneration > 0L && !bridge.dropped))

    /**
     * Whether an agent is at work, so that an update, which restarts FSB, waits for it (quick task 261223-uld): it called
     * in the last two minutes, a read included, and has not said its task is over, or FSB is waking the phone for it, or
     * it works on one FSB woke, waits for the owner's approval, or watches a screen, or the voice autopilot is on. An open recording is not asked: one
     * stays open for as long as the terminal does when an agent never says that its task is over.
     */
    internal fun agentAtWork(): Boolean = active === this && (bridge.lease.inUse(SystemClock.elapsedRealtime()) ||
        (protectedSessionLazy.isInitialized() && protectedSession.state.live) || supervisor.gate.isPending || triggers.watching() ||
        HandsetState.voiceOn.value)

    private fun openRules() {
        runCatching {
            startActivity(
                Intent(this, ConsentActivity::class.java)
                    .putExtra(AppAccess.EXTRA_OPEN_RULES, true)
                    .addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
                    ),
            )
        }
        // The shade would hide the Safeguard tab behind it.
        if (Build.VERSION.SDK_INT >= 31 && active === this) {
            performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val type = event?.eventType ?: return
        // A touch in a dialog of the control panel, or on the keyboard, reaches no activity (quick task 261221-5vr).
        if (ConsentActivity.showing && (type == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START ||
                type in OWNER_INPUT && event.packageName?.toString() == packageName)) ConsentActivity.touched()
        // During a protected session the touch-to-lock layer takes the touch, so it is not a pause too.
        if (type == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START && !protectedSession.active) {
            val app = foregroundInfo().packageName
            // The Vault tab's own prompts are the vault's only prompts: its unlock, the switch, the one-time update,
            // the legacy move, and an operation on a vault not yet updated. A fill opens none. Over the tab, which
            // already refuses the agent, a touch on systemui does not pause it only while one of them is open. The one
            // before a change of whom voice listens to is over FSB's own page too (confirmOwner).
            val tabPrompt = VaultSurface.prompting && (VaultSurface.visible || ConsentActivity.showing) && app == "com.android.systemui"
            // The approval sheet stays exempt until its window is gone: gateVisible drops when the owner answers, and
            // a further tap on Fill card while the sheet leaves must not pause the agent and drop the fill (review WR-01).
            val localApproval = app == packageName &&
                (gateVisible || ConfirmationActivity.isShowing() || ReplyGrantActivity.isShowing() ||
                    ConsentActivity.showing)
            val now = SystemClock.uptimeMillis()
            val onPill = pillTouches.onPill(now)
            if (!tabPrompt && !localApproval && !onPill) {
                pillTouches.pauses(now)
                PhoneEventWiring.onAccessibilityEvent(type, gestureSink, pauseLatch)
            }
        }
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val locked = locked()
            // By FSB's own screens too, not only by the window in front: while Android draws one again for a new theme,
            // no window of FSB's can be read, and the pill came back over it. Each asks again as it closes.
            badge.suppress(ownInFront() || gateVisible || ConfirmationActivity.isShowing() ||
                ConsentActivity.showing || locked, voice = approvalShowing() || locked)
            // What the lock screen hid does not come back with the unlock, only with the agent's next action. The
            // screen-off receiver misses a phone switched off and on again at once (quick task 261223-jov).
            if (locked) screenWentOff()
        }
        if ((type == AccessibilityEvent.TYPE_WINDOWS_CHANGED || type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) && badge.voiceUp) {
            badge.shade(shadeOpen())
        }
        if ((type == AccessibilityEvent.TYPE_WINDOWS_CHANGED || type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) &&
            ::observationHandler.isInitialized && protectedSessionLazy.isInitialized() && followsWindows()
        ) {
            observationHandler.removeCallbacks(followWindows)
            observationHandler.post(followWindows)
        }
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
            // The status pill's own clock ticks every second and is not a change to the screen being driven.
            if (event.packageName?.toString() != packageName) stills.screenChanged()
            if (!::observationHandler.isInitialized || !canObserveScreen()) return
            if (type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
                event.packageName?.toString()?.let { changedPackages.add(it, bridge.connectionGeneration) }
            }
            if (!observationHandler.hasCallbacks(observeScreen)) observationHandler.postDelayed(observeScreen, observePauseMs)
        }
    }

    /**
     * How long a change waits before the screen is read for the watches and the injection check. Reading a very long page
     * takes a while and keeps the app that draws it busy, so the next read waits four times as long as the last one took.
     */
    @Volatile private var observePauseMs = OBSERVE_MS

    private val observeScreen = Runnable {
        val generation = bridge.connectionGeneration
        val sources = changedPackages.drain(generation)
        if (!canObserveScreen()) return@Runnable
        val pkg = foregroundInfo().packageName
        val from = SystemClock.elapsedRealtime()
        val nodes = readWindows().nodes
        observePauseMs = ((SystemClock.elapsedRealtime() - from) * 4).coerceIn(OBSERVE_MS, OBSERVE_MOST_MS)
        if (!canObserveScreen() || generation != bridge.connectionGeneration || screenRefusal(nodes) != null) return@Runnable
        if (pkg in sources && triggers.hasActive(pkg) && foregroundInfo().packageName == pkg) {
            bridge.withSession(generation) {
                if (canObserveScreen() && !pauseLatch.paused && !supervisor.gate.isPending) {
                    triggers.onContentChanged(pkg, nodes)
                }
            }
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        languageChanged()
    }

    /** The notification follows a new language at once, the phone's or the app's own. */
    internal fun languageChanged() {
        val now = Words.locale
        if (now == spoken) return
        spoken = now
        synchronized(notificationLock) { if (active === this && ::notifier.isInitialized && !supervisor.selfDisabled) notifier.renew() }
    }

    override fun onInterrupt() {
        if (protectedSessionLazy.isInitialized()) protectedSession.interrupt(Reason.PROTECTION_UNAVAILABLE)
    }

    override fun onDestroy() {
        if (::observationHandler.isInitialized) runCatching { unregisterReceiver(packageChanges) }
        if (::observationHandler.isInitialized) observationHandler.removeCallbacksAndMessages(null)
        observationThread.quitSafely()
        // Halting first makes the last recording write at once, so it is done before the thread stops.
        // Before the socket closes: shutting down a live session closes the recording through onDisconnected.
        if (stillThread.isAlive) stills.halt()
        voice.close()
        bridge.shutDown()
        if (protectedSessionLazy.isInitialized()) protectedSession.close()
        vault.disconnect()
        // Also when the socket had already dropped: the session and what memory keeps of it are written now.
        closeSession()
        if (stillThread.isAlive) stillThread.quitSafely()
        capabilities.disconnect()
        volumeKill.apply(false)
        PhoneSettings.prefs(this).unregisterOnSharedPreferenceChangeListener(settingsListener)
        OpenRouterAccount.prefs(this).unregisterOnSharedPreferenceChangeListener(accountListener)
        debugLog.event("service off")
        if (telemetryLazy.isInitialized()) {
            // Only its own: the next instance of the service may have put its own there.
            UsageMeter.current?.let { if (it.onCounted === telemetry.counted) it.onCounted = null }
            telemetry.close()
        }
        badge.hide()
        if (active === this) {
            active = null
            HandsetState.bound.value = false
            // The pending rows stay, and the Safeguard tab still offers Grant. An instance started only for a Grant or
            // a Deny leaves the other requests' notifications alone.
            RequestNotifier.cancelAll(this)
        }
        super.onDestroy()
    }

    private fun readWindows(): CapturedScreen {
        val windows = getWindows()
        return try {
            WindowMapper.map(windows ?: emptyList())
        } finally {
            windows?.forEach { window -> window.recycle() }
        }
    }

    /**
     * The snapshot of the screen. Only the agent's own call, [note] true, queues an Ask or writes an audit row for an
     * app in front that is not Auto. The executor's reads around an action pass false (review WR-01). With [settle]
     * false, a window in front with no tree yet is read as it is: the executor's reads before a gesture, which come
     * right after its own wait for that window (round 3, IN-02).
     */
    private fun projectSnapshot(note: Boolean = true, settle: Boolean = true): HandleResult {
        val info = if (settle) settledForeground() else foregroundInfo()
        AppAccess.answer(info.packageName)?.let { code ->
            if (note) AppAccess.noteRefusal(info.packageName, "get_page_snapshot", code, "read")
            return HandleResult(false, code)
        }
        val screen = readWindows()
        screenRefusal(screen.nodes)?.let { return HandleResult(false, it) }
        refs.publish(screen.nodes)
        val result = projector.project(
            Fixture(
                nodes = screen.nodes,
                packageName = info.packageName,
                appLabel = info.label,
                activity = info.activity,
                viewport = viewport(),
                windowId = info.windowId,
                cut = screen.cut,
            ),
        )
        return HandleResult(
            success = result.success,
            errorCode = null,
            payload = mapOf(
                "tool" to result.tool,
                "snapshot" to result.snapshot,
                "elementCount" to result.elementCount,
                "url" to result.url,
                "tabId" to result.tabId,
            ),
        )
    }

    /** The screen as text. With [settle] false, a window in front with no tree yet is not waited for (round 3). */
    private fun snapshotText(settle: Boolean = true): String {
        return projectSnapshot(note = false, settle = settle).payload["snapshot"]?.toString() ?: ""
    }

    private fun currentFixture(info: Foreground = settledForeground()): Fixture {
        val screen = readWindows()
        refs.publish(screen.nodes)
        return Fixture(
            nodes = screen.nodes,
            packageName = info.packageName,
            appLabel = info.label,
            activity = info.activity,
            viewport = viewport(),
            windowId = info.windowId,
            cut = screen.cut,
        )
    }

    /**
     * Every line the screen in front lists now, for a click by text, for the option select_option chooses and for what
     * stands where a tap went. None when that screen may not be read: its app is not Auto, its window has no tree yet, or
     * the screen guard refuses it.
     */
    private fun shownElements(): List<Element> {
        val info = settledForeground()
        if (info.rootless || AppAccess.answer(info.packageName) != null) return emptyList()
        val fixture = currentFixture(info)
        if (screenRefusal(fixture.nodes) != null) return emptyList()
        return projector.collect(fixture, MAX_SCREEN_NODES).elements
    }

    /**
     * A click by text as a click on the ref it names (quick task 261221-6gm), before the call is decided. A stop, a
     * lock, a pause, an open approval and an app that is not Auto come first and answer in their own words, so the
     * call goes on as it came and the screen is not read for it.
     */
    private fun clickTarget(raw: String): ClickTarget {
        val text = EnvelopeCodec.field(raw, "text")
        val named = listOf("ref", "selector").any { !EnvelopeCodec.field(raw, it).isNullOrBlank() }
        if (EnvelopeCodec.field(raw, "tool") != "click" || named || text.isNullOrBlank()) return ClickTarget(raw)
        if (supervisor.selfDisabled || lockedOut() != null || bridge.linkLost || pauseLatch.paused || supervisor.gate.isPending) return ClickTarget(raw)
        val info = settledForeground()
        if (info.rootless || AppAccess.answer(info.packageName) != null) return ClickTarget(raw)
        return TextTarget.resolve(raw, text, shownElements())
    }

    /** The screen in real pixels, the space click_at, scroll_at and a screenshot's region use. */
    private fun screenBounds(): Bounds? = try {
        val bounds = getSystemService(WindowManager::class.java).currentWindowMetrics.bounds
        Bounds(0, 0, bounds.width(), bounds.height())
    } catch (_: RuntimeException) {
        null
    }

    private fun viewport(): String = screenBounds()?.let { "${it.right}x${it.bottom}" }.orEmpty()

    /**
     * The app in front, waiting briefly when its window has no tree yet. Right after a launch, Back or
     * Recents, the window in front can exist before its content does, and a read then would see only the
     * system bars.
     */
    private fun settledForeground(): Foreground {
        var info = foregroundInfo()
        var tries = 0
        while (info.rootless && tries < ROOTLESS_RETRIES && Looper.myLooper() != Looper.getMainLooper()) {
            SystemClock.sleep(ROOTLESS_WAIT_MS)
            info = foregroundInfo()
            tries += 1
        }
        return info
    }

    /** Runs one call. [held] is given for one the owner has said yes to, and is over as soon as that yes is taken back. */
    private fun dispatchAction(raw: String, generation: Long, held: PendingAction? = null): HandleResult {
        if (runs.follow(EnvelopeCodec.field(raw, "agentId"), EnvelopeCodec.field(raw, "recordingRunId"))) closeSession()
        val tool = EnvelopeCodec.field(raw, "tool")
        if (tool == "getText" || tool == "getAttribute") return perception.handle(raw).toHandle()
        val ref = EnvelopeCodec.field(raw, "ref")
        val pkg = liveTree.packageOf(ref) ?: foregroundInfo().packageName
        val node = liveTree.mask(ref)
        val label = node?.let { listOf(it.text, it.hint, it.contentDescription).joinToString(" ") }
        val journal = recorder.journal?.takeIf { PhoneAppearance.read(this).recording }
        val session = journal?.session()
        // An approved action runs under this app's approval card. Its picture was taken when it was first asked for.
        val pictureFrom = SystemClock.uptimeMillis()
        if (session != null) stills.beforeAction(session, picture = held == null)
        val pictureMs = SystemClock.uptimeMillis() - pictureFrom
        val backWaitMs = held?.let { HeldStart.backWaitMs(it.arrivedAt, SystemClock.elapsedRealtime(), raw) }
        val result = executor.execute(raw, backWaitMs = backWaitMs, timed = { readMs, sendMs, settleMs ->
            debugLog.acted(tool, pictureMs, readMs, sendMs, settleMs)
        }, onDispatched = { dispatched ->
            if (dispatched.success && !supervisor.selfDisabled) {
                val launchPackage = EnvelopeCodec.field(raw, "url")?.takeIf { it.startsWith("app://") }
                    ?.removePrefix("app://")?.substringBefore('/')
                // Opening or switching to an app is something done in that app, not in the one left behind.
                val switched = if (dispatched.tool == "switch_tab") {
                    EnvelopeCodec.field(raw, "tabId")?.toIntOrNull()?.let(::packageForWindow)
                } else null
                // Leaving FSB's own app is nothing done in it.
                (launchPackage ?: switched ?: pkg).takeIf { it != packageName }?.let { memory.observed(it, dispatched.tool) }
                if (journal != null && session != null) {
                    journal.record(pkg, dispatched.tool, EffectClassifier.of(label, node?.control, dispatched.tool), launchPackage)
                        ?.let { stills.afterAction(session, dispatched.tool, it.summary, it.packageName, recordedPill()) }
                }
            }
        }) { operation ->
            bridge.withSession(generation) {
                // The owner can end a spoken task before an approved press, which may wait for what they approved to be back.
                if (held != null && approvedAction !== held) return@withSession ActionResult(false, "confirmation_denied", tool.orEmpty())
                val outcome = operation()
                if (outcome.errorCode == "confirmation_pending" && supervisor.gate.isPending && pendingAction == null) {
                    // An approved action that asks again keeps its own frame's arrival.
                    pendingAction = PendingAction(
                        raw, generation, supervisor.gate.pendingPackage, supervisor.gate.pendingEffect,
                        held?.arrivedAt ?: bridge.requestArrivedAt,
                    )
                }
                outcome
            }
        }
        result.bypassed?.let { auditBypassed(it, tool, if (supervisor.selfDisabled) "self_disabled" else result.errorCode ?: "ok") }
        if (supervisor.selfDisabled) return HandleResult(false, "self_disabled")
        noteRecent(result.success)
        return result.toHandle(PhoneSettings.read(this).changeReports)
    }

    /**
     * The audit row of a held agent action the owner answered. Capability and vault calls write their own. Only the
     * package, the tool, the effect kind, the answer and the outcome: never a ref, a label or typed text. An access
     * refusal was written where it was noted, so it is not written twice (review IN-04).
     */
    private fun auditHeld(pending: PendingAction, consent: String, outcome: String) {
        if (outcome in AppAccess.ACCESS_CODES) return
        AuditLog.current?.record(
            pending.targetPackage.orEmpty(),
            EnvelopeCodec.field(pending.raw, "tool") ?: "other",
            pending.effect?.name?.lowercase() ?: "unsure",
            consent = consent,
            outcome = outcome,
        )
    }

    /**
     * The audit row of an action that would have asked the owner and that Bypass permissions let run. One for a call,
     * written once it is over, since both the bridge and the executor decide it. It holds what [auditHeld]'s row does.
     */
    private fun auditBypassed(bypassed: Bypassed, tool: String?, outcome: String) {
        if (outcome in AppAccess.ACCESS_CODES) return
        AuditLog.current?.record(
            bypassed.packageName.orEmpty(),
            tool ?: "other",
            bypassed.effect.name.lowercase(),
            consent = AuditLog.BYPASSED,
            outcome = outcome,
        )
    }

    /** The app in front after the agent's action goes on the recent list, for a later open_tab. */
    private fun noteRecent(succeeded: Boolean) {
        if (!succeeded) return
        catalog.refreshIfOlder(packageManager, SystemClock.elapsedRealtime())
        feedLaunchable()
        val pkg = foregroundInfo().packageName
        val launchable = catalog.list().map { it.packageName }
        if (RecentApps.worthNoting(succeeded, pkg, packageName, launchable, AppAccess::hidden)) recentApps.note(pkg)
    }

    @Volatile private var fedCatalog: List<Launchable>? = null

    /**
     * Gives the access store the launcher apps its default covers, without the home app and the keyboards, and which
     * of them are authenticator apps. The catalog keeps one list until it reads again, so the home and keyboard
     * lookups run once per refresh.
     */
    private fun feedLaunchable() {
        val list = catalog.list()
        if (list === fedCatalog) return
        AppAccess.install(this).setLaunchable(AppAccess.launchableFrom(this, list))
        fedCatalog = list
    }

    /** What an agent waits for ends with its link: an approved action, an open approval, a fill and a capability. */
    private fun dropWaiting() {
        dropApproval()
        vault.disconnect()
        capabilities.disconnect()
    }

    /** Takes back a yes that has not been used yet, and closes an open approval. */
    private fun dropApproval() {
        approvedAction = null
        supervisor.gate.clearApproval()
        // The link closed the prompt, not the owner: its audit row says cancelled (review IN-04).
        if (supervisor.gate.promptId != null) supervisor.gate.cancel()
    }

    /**
     * Ends the agent's session as partial: its journal row, its recording and what memory keeps of it. Safe to
     * call again: with nothing open, nothing is written.
     */
    private fun closeSession() {
        grace.back()
        recorder.close("partial_task")
        memory.finish(null, "partial")
    }

    internal fun recordManualStep(pkg: String, tool: String) {
        val journal = recorder.journal?.takeIf { PhoneAppearance.read(this).recording } ?: return
        val session = journal.session()
        journal.record(pkg, tool, Effect.Unsure, null)
            ?.let { stills.afterAction(session, tool, it.summary, it.packageName, recordedPill()) }
    }

    /** The overlay's pill for the recording, its line cleared of quoted text and of every secret known here. */
    private fun recordedPill(): RecordedPill? =
        badge.recorded()?.let { it.copy(status = PasswordMask.redactStatus(it.status, secrets)) }

    /**
     * Why the screen must not be kept as a still right now, or null when it may be. These are the
     * conditions under which the agent's own screenshot is refused. This only answers: it never stops
     * the agent, so a recording cannot trip the injection guard by itself.
     */
    private fun stillRefusal(): String? {
        if (locked()) return RecordingTimeline.LOCKED
        if (protectedSession.recordingBlocked) return RecordingTimeline.LOCKED
        if (pauseLatch.paused) return RecordingTimeline.PAUSED
        val pkg = foregroundInfo().packageName
        return when {
            AppAccess.answer(pkg) != null || captureMask() is CaptureMask.Refuse -> RecordingTimeline.BLOCKED_APP
            pkg == packageName || gateVisible || deviceUiVisible() || capabilities.busy || approvedAction != null ||
                ConfirmationActivity.isShowing() -> RecordingTimeline.FSB
            vault.containsFilledSecrets || liveTree.hasSecret() -> RecordingTimeline.SECRET
            else -> null
        }
    }

    /** Removes a session's row and its recording from this phone. */
    internal fun deleteSession(id: String) {
        recorder.journal?.delete(id)
        recordings.delete(id)
    }

    /**
     * A Settings choice changed, on the main thread. Volume down x3 attaches or releases the chord's MediaSession, a
     * retention or storage change sweeps the recordings at once. Reconnect automatically turned back on while the
     * binding waits dials it, and turned off cancels a retry already queued. A reporting switch clears what was counted
     * before it and cancels a report in flight. Debug mode starts its log, or deletes it. Bypass permissions turned on
     * lets every app that waits for a Grant through, so those requests and their notifications go. It never touches the
     * pairing, the vault, the recordings' rows or app memory.
     */
    private fun settingChanged(key: String?) {
        when (key) {
            PhoneSettings.VOLUME_KILL ->
                if (active === this && !supervisor.selfDisabled) volumeKill.apply(PhoneSettings.read(this).volumeKill)
            PhoneSettings.RETENTION_DAYS, PhoneSettings.STORAGE_MB -> stills.sweep { recorder.journal?.ids().orEmpty() }
            PhoneSettings.RECONNECT ->
                if (PhoneSettings.read(this).reconnect) {
                    if (HandsetState.waiting.value) reconnectNow()
                } else if (::observationHandler.isInitialized) {
                    // Turned off: a retry already queued does not dial, and the binding waits for Reconnect at once
                    // (review A-IN-05). Off the main thread, as the bridge's lock may be held by a frame.
                    observationHandler.post { bridge.cancelRetry() }
                }
            PhoneSettings.USAGE_REPORTS, PhoneSettings.FAILURE_REPORTS -> telemetry.switched()
            PhoneSettings.DEBUG_MODE -> debugLog.follow(PhoneSettings.read(this).debugMode)
            // The read drops every request that no longer waits, with its notification.
            PhoneSettings.BYPASS_PERMISSIONS ->
                if (::observationHandler.isInitialized) observationHandler.post { AppAccess.current?.pending() }
        }
    }

    /**
     * Unpair this phone, from Settings, or because the computer ended the binding while the phone was connected (review
     * VG-01). On the caller's thread, the main one from Settings and the socket's from the bridge, it ends a gesture in
     * flight, and it does the rest on the observation thread: the secret and a pending pair are files, and closing the
     * session writes the journal and app memory (reviews A-IN-09 and B-IN-11). Only the stored secret and a pending
     * pair are deleted. The socket closes through the bridge's unbind, which keeps the bridge for the next pairing.
     * After the computer's end that socket has already closed, so the unbind sends nothing. The open session's journal
     * row is written as partial under the request lock, as the grace expiry does, so the close never interleaves with
     * an action (review A-IN-02). FSB stays on in Accessibility, and the agent is not stopped. It never deletes the
     * vault, the recordings, app memory or usage. Once the secret is gone, the control panel returns to Overview
     * through [HandsetState.unpairs] (D-02).
     */
    internal fun unpair() {
        // At once, on the caller's thread: an action waiting on its gesture lets go of the bridge and the request lock.
        gestureSink.cancelInFlight()
        val work = Runnable {
            // Before the secret goes: unbind moves the bridge to a new generation under its lock, so a device:paired
            // already on its way writes no new secret after the revoke, and a queued retry dials nothing (review
            // A-IN-01).
            bridge.unbind()
            // A secret that cannot be stripped from its file goes with the file: no binding outlives an Unpair.
            if (runCatching { KillSwitch.revoke(filesDir) }.isFailure) File(filesDir, KillSwitch.SESSION_FILE).delete()
            File(filesDir, PendingPair.FILE).delete()
            bridge.serializeRequest {
                closeSession()
                runs.clear()
                recentApps.clear()
            }
            // After unbind, whose drop marked the binding as reconnecting.
            HandsetState.unpaired()
            badge.endSession()
            badge.refresh()
            refreshNotification()
        }
        if (::observationHandler.isInitialized) observationHandler.post(work) else Thread(work, "fsb-unpair").start()
    }

    /**
     * Don't pair, or any other way from the onboarding's Allow back to Pair while its pairing is not done: in flight,
     * or its code expired, refused or lost (review CR-51 and X-01, D-24). Called on the main thread. A code saved for
     * the service to send is deleted at once, so no later start pairs with it. Then, on the observation thread as
     * Unpair's work is, the bridge withdraws the pairing's socket and a binding from before dials again. When there was
     * nothing to withdraw and a binding has landed since Allow sent the pairing at [sentVersion], that binding is ended
     * as Unpair ends one, with its owner_unpaired frame.
     */
    internal fun cancelPair(sentVersion: Long) {
        File(filesDir, PendingPair.FILE).delete()
        val work = Runnable {
            if (!bridge.cancelPair() && OnboardingFlow.paired(HandsetState.bound.value, HandsetState.bindingVersion.value, sentVersion)) unpair()
        }
        if (::observationHandler.isInitialized) observationHandler.post(work) else Thread(work, "fsb-cancel-pair").start()
    }

    /**
     * The owner opened FSB. A computer that is away is looked for on the network as at first, from the next dial on
     * (quick task 261226-0b3): the phone had stopped asking, and the owner opening the app is them asking. Nothing is
     * dialled or sent here.
     */
    internal fun lookAgain() {
        if (::observationHandler.isInitialized) bridge.lookAgain()
    }

    /**
     * The Overview's Reconnect button, with Reconnect automatically off: dials the stored binding once, off the main
     * thread. It never pairs and never changes a setting. When no dial starts, a dial already under way, as after a
     * second tap, leaves the wait alone; otherwise the phone waits again only while it has a binding it can dial, so
     * an expired or forgotten one does not keep offering a button that cannot work (review A-IN-04).
     */
    internal fun reconnectNow() {
        if (!::observationHandler.isInitialized) return
        HandsetState.waiting.value = false
        // The owner asked, so the phone says "Reconnecting" again, whatever its earlier dials came to.
        HandsetState.away.value = false
        refreshNotification()
        observationHandler.post {
            if (!bridge.reconnectNow()) {
                if (bridge.dropped) HandsetState.waiting.value = HandsetState.bound.value && bridge.reconnectAuth().ok
                // No dial started, so nothing is reconnecting.
                if (bridge.dropped) HandsetState.away.value = true
                refreshNotification()
            }
        }
    }

    /** How many screens hold [watchRoundTrip]. */
    private val roundTripWatchers = java.util.concurrent.atomic.AtomicInteger()

    /**
     * Pings every 2 s while held, the first at once, so the Settings card shows a live round trip (D-15); back to every
     * 25 s when the last holder closes it. A count, not a flag: the home and the Nearby terminal page can both be
     * composed for a moment during a page change. The screen holds it only while the activity is started (13-07's
     * LifecycleStartEffect). Both edges run on the main thread, which is why [BridgeClient.pingEvery] takes no lock.
     * Closing twice counts once.
     */
    internal fun watchRoundTrip(): AutoCloseable {
        if (roundTripWatchers.incrementAndGet() == 1) bridge.pingEvery(BridgeClient.FAST_PING_MS)
        val closed = java.util.concurrent.atomic.AtomicBoolean(false)
        return AutoCloseable {
            if (closed.compareAndSet(false, true) && roundTripWatchers.decrementAndGet() == 0) {
                bridge.pingEvery(BridgeClient.PING_MS)
            }
        }
    }

    /**
     * Delete all recordings, from Settings, off the main thread: every saved session row and recording. Returns the
     * larger of the rows and the recordings removed, so a recording with no row still counts, or -1 when the journal
     * could not be written. The rows go first, and a recording whose row is still there stays with it: one the
     * write could not remove, or a session that ended meanwhile. The session being recorded goes on. It never
     * touches the pairing, the vault or app memory.
     */
    internal fun deleteAllSessions(): Int {
        val journal = recorder.journal
        val rows = journal?.deleteAll() ?: 0
        val recordings = stills.deleteAll { journal?.ids().orEmpty() }
        return if (rows < 0) rows else maxOf(rows, recordings)
    }

    /**
     * Clear app memory, from Settings, off the main thread: only what memory keeps of each app. It never touches the
     * pairing, the vault or the recordings.
     */
    internal fun clearMemory() {
        memory.clear()
    }

    private fun recordingBlocked(
        foregroundPackage: String = foregroundInfo().packageName,
        ownUi: Boolean = deviceUiVisible(),
    ): Boolean =
        supervisor.selfDisabled || locked() || bridge.linkLost || ownUi || AppAccess.hidden(foregroundPackage)

    private fun dispatchPerception(raw: String): HandleResult {
        val type = EnvelopeCodec.field(raw, "type")
        if (type == "mcp:get-tabs") return listAppWindows()
        val result = perception.handle(raw)
        if (type == "mcp:task-status") {
            result.status?.let {
                memory.finish(foregroundInfo().packageName, it)
                when (it) {
                    "completed" -> badge.finish(VisualSession.Result.DONE)
                    "partial" -> badge.finish(VisualSession.Result.PARTIAL, NoticeCopy.PILL_PARTIAL)
                    "failed" -> badge.finish(VisualSession.Result.ERROR, NoticeCopy.PILL_FAILED)
                }
            }
        }
        return result.toHandle()
    }

    private fun listAppWindows(): HandleResult {
        if (locked() && protectedSession.enabled) return HandleResult(false, ProtectedSessionController.PHONE_ASLEEP)
        // The listing names no window of FSB's, so it may be read from the control panel to leave it.
        if (recordingBlocked(ownUi = ownUiHolds())) return HandleResult(false, "observation_unavailable")
        val tabs = appWindows().map { window ->
            tabRow(window.id, window.pkg, window.active, AppAccess.answer(window.pkg) == AppAccess.APP_ASK) {
                val label = runCatching {
                    AppNames.of(packageManager, window.pkg)
                }.getOrDefault(window.pkg)
                DataMark.wrap(secrets.redactVault(label))
            }
        }
        catalog.refreshIfOlder(packageManager, SystemClock.elapsedRealtime())
        feedLaunchable()
        val launchable = catalog.list().filter { it.packageName != packageName && !AppAccess.hidden(it.packageName) }
        val labels = launchable.associate { it.packageName to it.label }
        // Newest first, for open_tab. These are not windows, so they carry no tab id.
        val recent = recentApps.list().mapNotNull { pkg ->
            val label = labels[pkg] ?: return@mapNotNull null
            mapOf("package" to pkg, "title" to DataMark.wrap(secrets.redactVault(label)), "url" to "app://$pkg")
        }
        val block = AppCatalog.block(launchable.map { it.copy(label = secrets.redactVault(it.label)) })
        return HandleResult(
            true,
            null,
            mapOf("tabs" to tabs, "recentApps" to recent, "launchableApps" to DataMark.wrap(block)),
        )
    }

    /**
     * Answers the server's question about this phone. Nothing from a window's content leaves here,
     * and the bridge asks it before its screen guard, so a listing never reads the screen.
     */
    private fun diagnostics(raw: String): HandleResult? {
        if (EnvelopeCodec.field(raw, "type") != Diagnostics.TYPE) return null
        // Read once: the app that is checked against the owner's modes is the app that is named.
        val foreground = foregroundInfo()
        if (recordingBlocked(foreground.packageName)) return HandleResult(false, "observation_unavailable")
        // An Ask app in front is not named until the owner grants it.
        val asked = AppAccess.answer(foreground.packageName) == AppAccess.APP_ASK
        val version = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull().orEmpty()
        return HandleResult(
            true,
            null,
            Diagnostics.payload(
                model = Build.MODEL.orEmpty(),
                appVersion = version,
                foregroundPackage = foreground.packageName.takeUnless { asked }.orEmpty(),
                foregroundLabel = secrets.redactVault(foreground.label).takeUnless { asked }.orEmpty(),
                windowCount = appWindows().size,
            ),
        )
    }

    /**
     * Every window on screen, as the snapshot projector reads them, with its app and its bounds. With [overview], an
     * application window also says whether it is the home app showing Recents, whose cards are other apps' pictures.
     */
    private fun shownWindows(overview: Boolean = false): List<ShownWindow> {
        val windows = getWindows() ?: return emptyList()
        return try {
            windows.map { window ->
                val root = window.root
                val pkg = root?.packageName?.toString()?.takeIf { it.isNotEmpty() }
                val recents = try {
                    overview && pkg != null && window.type == AccessibilityWindowInfo.TYPE_APPLICATION &&
                        showsOverview(root, pkg)
                } finally {
                    root?.recycle()
                }
                val bounds = runCatching { android.graphics.Rect().also(window::getBoundsInScreen) }.getOrNull()
                ShownWindow(pkg, window.type, window.layer, bounds?.let { Bounds(it.left, it.top, it.right, it.bottom) }, recents)
            }
        } finally {
            windows.forEach { it.recycle() }
        }
    }

    /**
     * The windows a picture is taken from while FSB's overlay is up, or null for Android's own screenshot, which would
     * show it. Clearing the privacy screen for one would show the app to the room (quick task 261222-me6), and clearing
     * the pill, the glow or the line is a blink at every step the agent takes (quick task 261224-3ps). [kept] is a
     * screenshot the agent wants the overlays in.
     */
    private fun underOverlay(kept: Boolean = false): Behind? = when (val way = pictureWay(kept)) {
        PictureWay.SCREEN -> null
        else -> Behind(way == PictureWay.COVERED, ::screenBounds, ::windowParts, ::windowsUnder)
    }

    private fun pictureWay(kept: Boolean = false): PictureWay =
        WindowParts.way(Build.VERSION.SDK_INT, protectedSession.covering, protectedSession.layerShown, badge.inView, kept)

    /**
     * Every window to draw, with the place of its content. An app that is not Auto, or cannot be read, is left out here
     * as well as painted black after: [captureMask] decides about it. The place is its root's, since a window's own
     * bounds are only what the windows over it leave.
     */
    private fun windowParts(): List<WindowPart> = listedWindows().also(::follow).filter { AppAccess.answer(it.app) == null }

    /** What the app's menu or dialog stands over, as far as it is Auto. One that is not hides what is behind it. */
    private fun windowsUnder(): List<WindowPart> =
        windowTrail.under(listedWindows().filter(::isAppWindow)).takeLastWhile { AppAccess.answer(it.app) == null }

    private fun follow(listed: List<WindowPart>) = windowTrail.note(listed.filter(::isAppWindow))

    private fun isAppWindow(part: WindowPart) = part.type == AccessibilityWindowInfo.TYPE_APPLICATION && part.app != packageName

    private val windowTrail = WindowTrail()

    /** Keeps [windowTrail] up to date: which windows were in front and where, never what they show. */
    private val followWindows = Runnable { if (followsWindows()) follow(listedWindows()) }

    /**
     * Followed under the privacy screen and whenever FSB watches the screen anyway, not only while the overlay is up: the
     * agent often starts on a page whose menu or dialog is already open, and what is behind it would be black.
     */
    private fun followsWindows(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && (protectedSession.covering || canObserveScreen())

    private fun listedWindows(): List<WindowPart> {
        val windows = getWindows() ?: return emptyList()
        return try {
            windows.mapNotNull { window ->
                if (!WindowParts.drawn(window.type)) return@mapNotNull null
                val root = window.root ?: return@mapNotNull null
                try {
                    val pkg = root.packageName?.toString().orEmpty()
                    if (pkg.isEmpty()) return@mapNotNull null
                    val at = android.graphics.Rect().also(root::getBoundsInScreen)
                    if (at.isEmpty) return@mapNotNull null
                    WindowPart(window.id, window.layer, Bounds(at.left, at.top, at.right, at.bottom), window.type, pkg)
                } finally {
                    root.recycle()
                }
            }
        } finally {
            windows.forEach { it.recycle() }
        }
    }

    /** Launcher3's Recents panel, which the Pixel launcher and One UI Home both show, visible in this window. */
    private fun showsOverview(root: android.view.accessibility.AccessibilityNodeInfo, pkg: String): Boolean {
        val found = runCatching { root.findAccessibilityNodeInfosByViewId("$pkg:id/overview_panel") }.getOrNull().orEmpty()
        return try {
            found.any { it.isVisibleToUser }
        } finally {
            found.forEach { it.recycle() }
        }
    }

    /**
     * What a screenshot or a still must paint black, or why it may not be taken: every window on screen is checked,
     * not only the one in front (review CR-01). A window whose tree is not there yet, right after a launch, is waited
     * for briefly off the main thread, as [settledForeground] does.
     */
    private fun captureMask(): CaptureMask {
        var mask = ShownWindows.mask(shownWindows(overview = true), AppAccess::answer)
        var tries = 0
        while (mask == CaptureMask.Refuse(ShownWindows.UNREADABLE) && tries < ROOTLESS_RETRIES &&
            Looper.myLooper() != Looper.getMainLooper()
        ) {
            SystemClock.sleep(ROOTLESS_WAIT_MS)
            mask = ShownWindows.mask(shownWindows(overview = true), AppAccess::answer)
            tries += 1
        }
        return mask
    }

    /**
     * The windows on screen once the one a touch at ([x], [y]) reaches can be read. A window with no tree yet, as a
     * dialog has right after it opens, is waited for briefly off the main thread, as [settledForeground] and
     * [captureMask] wait (quick task 261216-pn4, re-review CR-01).
     */
    private fun settledWindows(x: Int, y: Int): List<ShownWindow> =
        ShownWindows.settled({ shownWindows() }, x, y, ROOTLESS_RETRIES) {
            if (Looper.myLooper() == Looper.getMainLooper()) {
                false
            } else {
                SystemClock.sleep(ROOTLESS_WAIT_MS)
                true
            }
        }

    /** The app of one window, or null when the id names none or its app has two. A window of FSB's own app is FSB's. */
    private fun packageForWindow(id: Int): String? {
        if (ownWindow(id)) return packageName
        val windows = appWindows()
        val target = windows.firstOrNull { it.id == id } ?: return null
        return target.pkg.takeIf { pkg -> windows.count { it.pkg == pkg } == 1 }
    }

    private fun ownWindow(id: Int): Boolean {
        val current = getWindows().orEmpty()
        return try {
            val root = current.firstOrNull { it.id == id && it.type == AccessibilityWindowInfo.TYPE_APPLICATION }?.root ?: return false
            try { root.packageName?.toString() == packageName } finally { root.recycle() }
        } finally {
            current.forEach { it.recycle() }
        }
    }

    private fun appWindows(): List<AppWindow> {
        val current = getWindows().orEmpty()
        return try {
            current.mapNotNull { window ->
                if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) return@mapNotNull null
                val root = window.root ?: return@mapNotNull null
                val pkg = try { root.packageName?.toString() } finally { root.recycle() }
                if (pkg.isNullOrBlank() || pkg == packageName || AppAccess.hidden(pkg)) return@mapNotNull null
                AppWindow(window.id, pkg, window.isActive)
            }
        } finally {
            current.forEach { it.recycle() }
        }
    }

    private fun dispatchObservation(raw: String): HandleResult? {
        val type = EnvelopeCodec.field(raw, "type")
        if (type !in observationTypes) return null
        val payload = runCatching { JSONObject(raw).getJSONObject("payload") }.getOrNull()
            ?: return HandleResult(false, "invalid_arguments")
        val pkg = foregroundInfo().packageName
        if (supervisor.selfDisabled) return HandleResult(false, "self_disabled")
        val answer = AppAccess.answer(pkg)
        if (locked() && protectedSession.enabled) return HandleResult(false, ProtectedSessionController.PHONE_ASLEEP)
        lockedOut()?.let { return HandleResult(false, "locked", ResultWords.fieldsOf(it)) }
        if (bridge.linkLost) {
            mainExecutor.execute { stopAgent(KillSwitch.LOST) }
            return HandleResult(false, "observation_unavailable")
        }
        if (gateVisible || supervisor.gate.isPending) return HandleResult(false, "confirmation_pending")
        val domain = payload.optString("domain").ifBlank { null }
        // With no domain, the app in front is the default only while it is Auto (review WR-04).
        val front = pkg.takeIf { answer == null }
        val requested = domain ?: front
        return when (type) {
            "mcp:trigger" -> {
                if (answer != null) {
                    AppAccess.noteRefusal(pkg, "trigger", answer, "read")
                    return HandleResult(false, answer)
                }
                if (pauseLatch.paused) return HandleResult(false, "paused")
                val nodes = readWindows().nodes
                screenRefusal(nodes)?.let { return HandleResult(false, it) }
                triggers.arm(pkg, nodes, payload)
            }
            "mcp:stop-trigger" -> triggers.stop(payload.optString("trigger_id"))
            "mcp:get-trigger-status" -> triggers.status(payload.optString("trigger_id"))
            "mcp:list-triggers" -> triggers.list(payload)
            "mcp:search-memory" -> {
                val matches = if (payload.optString("type", "task") == "task") {
                    // No domain searches every app, the one in front first.
                    memory.search(domain, payload.optString("query"), payload.optInt("topN", 5), prefer = front)
                } else emptyList()
                HandleResult(true, null, mapOf("memories" to matches))
            }
            "mcp:get-memory" -> HandleResult(true, null, mapOf("stats" to memory.stats(domain)))
            AgentSettings.READ -> agentSettings.handle(type, payload)
            AgentSettings.WRITE ->
                if (pauseLatch.paused) HandleResult(false, "paused") else agentSettings.handle(type, payload)
            else -> {
                val named = requested ?: return HandleResult(false, "guide_not_found")
                val guide = PackageGuides.text[named] ?: return HandleResult(false, "guide_not_found")
                HandleResult(true, null, mapOf("package" to named, "guide" to DataMark.wrap(guide)))
            }
        }
    }

    private fun actionContext(raw: String): com.fullselfbrowsing.phone.bridge.ActionContext {
        val ref = EnvelopeCodec.field(raw, "ref")
        val node = liveTree.mask(ref)
        val info = foregroundInfo()
        // A window in front that cannot be read is no app, never FSB's own (quick task 261216-pn4, re-review CR-01).
        val front = info.packageName.takeUnless { info.rootless }
        return com.fullselfbrowsing.phone.bridge.ActionContext(
            packageName = liveTree.packageOf(ref) ?: front,
            nodeLabel = node?.text?.ifBlank { node.contentDescription },
            node = node,
            locked = lockedOut() != null,
            pairingLost = bridge.linkLost,
            foreground = front,
        )
    }

    private fun showGate() {
        // A protected session locks the phone before any approval: the held call is the session's to answer.
        if (protectedSession.approvalRequired()) { pendingAction = null; supervisor.gate.cancel(); return }
        if (gateVisible) return
        gateVisible = true
        ConfirmationActivity.left = false
        badge.suppress(true)
        val intent = Intent(this, ConfirmationActivity::class.java)
            .putExtra(ConfirmationActivity.PROMPT_ID, supervisor.gate.promptId)
            .putExtra(ConfirmationActivity.GENERATION, bridge.driver)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(intent)
        // The sheet's own timer goes with its window. Without this one, a sheet left as it came up waited for good.
        val asked = supervisor.gate.promptId
        android.os.Handler(mainLooper).postDelayed({ if (supervisor.gate.promptId == asked) supervisor.gate.refresh() },
            supervisor.gate.remainingMs() + GATE_SLACK_MS)
    }

    /** One of FSB's own screens closed: the pill may come back, if the app behind it is another. */
    internal fun ownScreenClosed() {
        mainExecutor.execute {
            badge.suppress(gateVisible || deviceUiVisible() || ownInFront() || locked(),
                voice = approvalShowing() || locked())
        }
    }

    /** The owner is asked something that the voice pill must not lie over. */
    private fun approvalShowing(): Boolean =
        !ConfirmationActivity.left && (gateVisible || ConfirmationActivity.isShowing()) || ReplyGrantActivity.isShowing()

    /** Whether the notifications are open: a window of the system over more than half the screen. */
    private fun shadeOpen(): Boolean {
        val windows = getWindows() ?: return false
        val bounds = android.graphics.Rect()
        val half = resources.displayMetrics.heightPixels / 2
        return windows.any { window ->
            window.type == AccessibilityWindowInfo.TYPE_SYSTEM && run { window.getBoundsInScreen(bounds); bounds.height() > half }
        }
    }

    /**
     * The notifications are closed before a spoken task first looks at the screen: the tap on the waveform left them
     * closing, and what they say is no part of the task. Waits for that on the task's own thread, and not for long.
     */
    private fun uncover() {
        if (!shadeOpen()) return
        closeShade()
        val until = SystemClock.elapsedRealtime() + UNCOVER_MS
        while (shadeOpen() && SystemClock.elapsedRealtime() < until) SystemClock.sleep(50)
    }

    /**
     * A window of FSB's own is in front. One that cannot be read yet, as right after a launch, has FSB's name only as a
     * stand-in ([Foreground.rootless]): taken for FSB's, it sent the pill away in the middle of a task (quick task
     * 261224-3ps).
     */
    private fun ownInFront(): Boolean = foregroundInfo().let { it.packageName == packageName && !it.rootless }

    private fun locked(): Boolean {
        val manager = getSystemService(KeyguardManager::class.java) ?: return false
        return manager.isKeyguardLocked
    }

    /**
     * The phone is locked and FSB may not wake it (quick task 261223-30e): the words that refuse the call and say why.
     * Null on an unlocked phone, and with waking on, when the protected session answers. The agent and the pairing stay as
     * they are: the owner unlocks the phone and the agent goes on.
     */
    private fun lockedOut(): ResultWords.Words? {
        if (!locked() || protectedSession.enabled) return null
        return when (WakeReady.read(this)) {
            WakeReady.NeedsPin -> ResultWords.LOCKED_NO_PIN
            WakeReady.PinFailed -> ResultWords.LOCKED_PIN_FAILED
            WakeReady.Off, WakeReady.On -> ResultWords.wordsFor("locked")
        }
    }

    /** The screen is off, or the keyguard is up. A power manager that cannot be read counts as asleep. */
    private fun asleepOrLocked(): Boolean = locked() || getSystemService(PowerManager::class.java)?.isInteractive != true

    /** Nothing acts on a locked screen, or, while FSB may wake the phone, on a dark one: that is the session's to wake. */
    private fun lockHolds(): Boolean = locked() || (asleepOrLocked() && protectedSession.enabled)

    private fun foregroundInfo(): Foreground {
        val windows = getWindows() ?: return Foreground(packageName, "Phone", ".Service", 0, rootless = true)
        try {
            val candidates = windows.filter { it.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY }
            // With no active window, the first window listed is usually the status bar; prefer an app's.
            val active = candidates.firstOrNull { it.isActive }
                ?: candidates.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && hasRoot(it) }
                ?: candidates.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
                ?: candidates.firstOrNull()
            val root = active?.root
            val pkg = root?.packageName?.toString()?.takeIf { it.isNotEmpty() } ?: packageName
            val activity = root?.className?.toString()?.substringAfterLast('.')?.let { ".$it" } ?: ".Unknown"
            val label = try {
                AppNames.of(packageManager, pkg)
            } catch (_: PackageManager.NameNotFoundException) {
                pkg
            }
            // No tree or package to read, or no window at all: the package above is then only a stand-in.
            val rootless = root?.packageName.isNullOrEmpty()
            root?.recycle()
            return Foreground(pkg, label, activity, active?.id ?: 0, rootless)
        } finally {
            windows.forEach { window -> window.recycle() }
        }
    }

    /**
     * Orders the agent notification's posts against a stop (review IN-07). A refresh or a re-post checks the stop
     * and posts under this lock, and a stop marks the service disabled under it before it leaves the foreground. A
     * post already past its check finishes first, and the stop's stopForeground removes it; a later post sees the
     * stop and posts nothing.
     */
    private val notificationLock = Any()

    internal fun refreshNotification() {
        mainExecutor.execute {
            synchronized(notificationLock) {
                if (active === this && ::notifier.isInitialized && !supervisor.selfDisabled) notifier.refresh()
            }
        }
    }

    /** Only the live, connected instance re-posts, and never after a stop: a swipe cannot bring the agent back. */
    private fun repostNotification() = synchronized(notificationLock) { if (active === this && ::notifier.isInitialized && !supervisor.selfDisabled) notifier.repost() }

    internal fun stopAgent(reason: String = KillSwitch.BY_OWNER) {
        debugLog.event("agent stopped:", reason)
        HandsetState.stop(this, reason)
        mainExecutor.execute { if (::notifier.isInitialized) notifier.showStopped(reason) }
        synchronized(notificationLock) { supervisor.selfDisabled = true }
        recentApps.clear()
        gestureSink.cancelInFlight()
        // Before the bridge closes: the microphone, the task and what it was told are gone at once.
        voice.close()
        // One lock request when a protected session is live (C9). What FSB owes stays for the next start.
        if (protectedSessionLazy.isInitialized()) protectedSession.stop()
        // Before the socket closes, so the session it ends is written without waiting for another picture.
        stills.halt()
        // The server hears why, as the socket's last frame, and tells the agent the phone has to pair again.
        bridge.shutDown(PairingEnd.ofStop(reason))
        // Also when the socket had already dropped and the grace minute was running.
        closeSession()
        runs.clear()
        vault.disconnect()
        capabilities.disconnect()
        badge.endSession()
        badge.hide()
        // The pending rows stay, and the Safeguard tab still offers Grant.
        RequestNotifier.cancelAll(this)
        // Turning itself off takes FSB's windows down at once. A live session's layer hides the app until the lock has made
        // the screen dark, so that alone waits for it, a second at most. Everything the agent could use is gone already.
        KillSwitch.revoke(filesDir) {
            if (protectedSessionLazy.isInitialized()) protectedSession.whenDark(::disableSelf) else disableSelf()
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun vaultSurfaceProtected(): Boolean = vault.busy || VaultSurface.visible

    /**
     * The words for a call privateSurfaceVisible refused. A vault fill with no FSB screen, permission dialog or approved
     * action in front has its own words: a login fill shows nothing on the phone (review IN-06). A card fill's sheet
     * is that fill's own, and the fill answers once the owner chooses.
     */
    private fun privateSurfaceWords(): ResultWords.Words {
        val fillAlone = vault.busy && !VaultSurface.visible && !capabilities.busy && approvedAction == null &&
            !ReplyGrantActivity.isShowing() && !ConsentActivity.showing &&
            !ConsentActivity.awaitingCameraPermission && !ConsentActivity.awaitingNotificationPermission
        return when {
            fillAlone -> ResultWords.VAULT_FILL
            ownScreen() != OwnScreen.CLOSED -> ResultWords.CONTROL_PANEL
            else -> ResultWords.OWN_SCREEN
        }
    }

    /**
     * What FSB's own screens allow a call that only leaves them (quick task 261221-5vr). A Vault tab behind its PIN
     * shows nothing of the vault, so it counts as the control panel it is part of. An open one, a picker it opened, and
     * a prompt of its own do not. [sent]: what runs is an address the owner has just approved, so neither that approval
     * nor their tap on its sheet keeps the agent here (quick task 261228-prh).
     */
    private fun ownScreen(sent: Boolean = false): OwnScreen {
        val vaultHolds = vault.busy || VaultSurface.prompting ||
            (VaultSurface.visible && VaultLock.state.value != LockState.Locked)
        val held = vaultHolds || gateVisible || ConfirmationActivity.isShowing() || approvedAction != null && !sent ||
            capabilities.busy || ReplyGrantActivity.isShowing() ||
            ConsentActivity.awaitingCameraPermission || ConsentActivity.awaitingNotificationPermission ||
            protectedSession.ownScreenShowing || VoiceRecording.on
        // The onboarding is FSB's own screen and not the panel, so while it shows the agent's calls are refused (D-20).
        // Who asked the voice autopilot for a task has left the panel by asking: it need not be left alone first.
        val quietMs = if (bridge.localOpen || sent) Long.MAX_VALUE else ConsentActivity.quietMs
        return OwnScreen.of(ConsentActivity.showing && ConsentActivity.panelShown, held, quietMs)
    }

    /** An FSB screen is up that the agent may not leave now. */
    private fun ownUiHolds(): Boolean = deviceUiVisible() &&
        ownScreen(sent = approvedAction?.let { HeldStart.opens(it.raw) } == true) != OwnScreen.LEAVABLE

    private fun deviceUiVisible(): Boolean =
        vaultSurfaceProtected() || ReplyGrantActivity.isShowing() || ConsentActivity.showing ||
            ConsentActivity.awaitingCameraPermission ||
            ConsentActivity.awaitingNotificationPermission || protectedSession.ownScreenShowing ||
            // The phone's own page for its PIN stands in front of FSB's app then, and not over it.
            VaultSurface.prompting || VoiceRecording.on

    /** Why the agent gets nothing of the screen in [nodes], or null. A clear attack in its text also stops the agent. */
    internal fun screenRefusal(nodes: List<UiNode> = readWindows().nodes): String? {
        if (supervisor.selfDisabled) return "self_disabled"
        return supervisor.textRefusal(InjectionHook.classifyScreen(nodes))
    }

    // A protected session that is waking, relocking or interrupted watches nothing: an interruption leaves the pause
    // latch alone (OQ1), and the owner may be using the phone (review A-IN-01).
    private fun canObserveScreen(): Boolean =
        !supervisor.selfDisabled && !bridge.dropped && bridge.connectionGeneration > 0 &&
            !gateVisible && !deviceUiVisible() && !locked() && !protectedSession.screenUnsafe()

    companion object {
        private const val OBSERVE_MS = 100L
        private const val OBSERVE_MOST_MS = 5_000L

        private val observationTypes = setOf(
            "mcp:trigger", "mcp:stop-trigger", "mcp:get-trigger-status", "mcp:list-triggers",
            "mcp:search-memory", "mcp:get-memory", "mcp:get-site-guides", AgentSettings.READ, AgentSettings.WRITE,
        )

        /** The service ends an unanswered question this long after its sheet should have. */
        private const val GATE_SLACK_MS = 250L
        /** How long a spoken task waits for the notifications to close. */
        private const val UNCOVER_MS = 1_500L

        /** What the owner does in a dialog or on the keyboard, as events of FSB's own package. */
        private val OWNER_INPUT = setOf(
            AccessibilityEvent.TYPE_VIEW_CLICKED, AccessibilityEvent.TYPE_VIEW_LONG_CLICKED,
            AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED,
        )
        private val connected = MutableStateFlow<PhoneAccessibilityService?>(null)

        /**
         * The connected service, as state a screen can collect: set in onServiceConnected, cleared in onDestroy.
         * The control panel shows the Kill Switch from it, so the button follows the service while the panel is
         * open, not only when the panel resumes (review WR-01).
         */
        internal val activeState: StateFlow<PhoneAccessibilityService?> = connected.asStateFlow()

        var active: PhoneAccessibilityService?
            get() = connected.value
            private set(value) {
                connected.value = value
            }
    }
}

internal class PendingContentChanges {
    private val packages = mutableMapOf<String, Long>()

    @Synchronized
    fun add(pkg: String, generation: Long) {
        packages[pkg] = generation
    }

    @Synchronized
    fun drain(generation: Long): Set<String> {
        val sources = packages.filterValues { it == generation }.keys
        packages.entries.removeAll { it.value <= generation }
        return sources
    }

    @Synchronized
    fun clear() = packages.clear()
}

private data class AppWindow(val id: Int, val pkg: String, val active: Boolean)

/**
 * One window as list_tabs names it. A window of an app set to Ask is not named, and never marked active, until the
 * owner grants it, as the diagnostics blank it (binding answer 6, review WR-04). Its id stays, so switch_tab to it
 * is refused as app_ask and queues the request. [title] is read only for a window that is named.
 */
internal fun tabRow(id: Int, pkg: String, active: Boolean, asked: Boolean, title: () -> String): Map<String, Any?> =
    if (asked) {
        mapOf("id" to id, "tabId" to id, "package" to "", "title" to "", "url" to "", "active" to false)
    } else {
        mapOf("id" to id, "tabId" to id, "package" to pkg, "title" to title(), "url" to "app://$pkg", "active" to active)
    }

object PhoneEventWiring {
    fun onAccessibilityEvent(eventType: Int, sink: GestureSink, latch: PauseLatch) {
        if (eventType == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {
            sink.cancelInFlight()
            latch.trip()
        }
    }
}

private class Foreground(
    /** The app in front, or FSB's own package standing in when [rootless]. */
    val packageName: String,
    val label: String,
    val activity: String,
    val windowId: Int,
    /** No tree or package could be read for the window in front, or no window was listed. */
    val rootless: Boolean = false,
)

private fun hasRoot(window: AccessibilityWindowInfo): Boolean {
    val root = window.root ?: return false
    root.recycle()
    return true
}

private const val ROOTLESS_RETRIES = 3
private const val ROOTLESS_WAIT_MS = 100L
/** How long a dropped socket may stay away before its session ends. The server's own idle rule is a minute. */



/** [changes] false leaves `change_report` out, as Action change reports off asks. The result says the rest as always. */
internal fun ActionResult.toHandle(changes: Boolean): HandleResult {
    return HandleResult(
        success = success,
        errorCode = errorCode,
        payload = mapOf(
            "tool" to tool,
            "status" to status,
            "hadEffect" to hadEffect,
            "errorCode" to errorCode,
            "change_report" to changeReport.takeIf { changes },
        ) + ResultWords.fields(errorCode) + detail,
    )
}

private fun PerceptionResult.toHandle(): HandleResult {
    return HandleResult(
        success = success,
        errorCode = errorCode,
        payload = mapOf(
            "status" to status,
            "text" to text,
            "image" to image,
            "mimeType" to mimeType,
            "elementCount" to elementCount,
            // The server reads a fail_task result as the task's outcome only when it names the tool.
            "tool" to tool,
        ) + StaleRef.fields(errorCode) + detail,
    )
}
