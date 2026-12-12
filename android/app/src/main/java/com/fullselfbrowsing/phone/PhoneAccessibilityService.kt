package com.fullselfbrowsing.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.app.KeyguardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.media.session.MediaSession
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.HandlerThread
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Toast
import com.fullselfbrowsing.phone.act.ActionEnvironment
import com.fullselfbrowsing.phone.act.ActionExecutor
import com.fullselfbrowsing.phone.act.ActionResult
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.act.GestureSink
import com.fullselfbrowsing.phone.act.Perception
import com.fullselfbrowsing.phone.act.PerceptionResult
import com.fullselfbrowsing.phone.act.PlatformGestureSink
import com.fullselfbrowsing.phone.act.RealSettle
import com.fullselfbrowsing.phone.act.ScreenshotGrab
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.capability.CapabilityController
import com.fullselfbrowsing.phone.capability.CapabilityForeground
import com.fullselfbrowsing.phone.capability.ReplyGrant
import com.fullselfbrowsing.phone.indicator.AgentNotifier
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.indicator.OverlayBadge
import com.fullselfbrowsing.phone.indicator.VolumeChord
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.LiveTree
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.ReplayClick
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.project.WindowMapper
import com.fullselfbrowsing.phone.record.PackageGuides
import com.fullselfbrowsing.phone.record.PackageMemory
import com.fullselfbrowsing.phone.record.RecordingTools
import com.fullselfbrowsing.phone.record.ReplayStep
import com.fullselfbrowsing.phone.record.SessionRecorder
import com.fullselfbrowsing.phone.safety.AdvancedProtectionProbe
import com.fullselfbrowsing.phone.safety.AdvancedProtectionQueryFailed
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.EffectClassifier
import com.fullselfbrowsing.phone.safety.InjectionHook
import com.fullselfbrowsing.phone.safety.HookResult
import com.fullselfbrowsing.phone.safety.NoGoList
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.PauseLatch
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets
import com.fullselfbrowsing.phone.shell.ConfirmationActivity
import com.fullselfbrowsing.phone.shell.ConsentActivity
import com.fullselfbrowsing.phone.shell.PairScanActivity
import com.fullselfbrowsing.phone.shell.ReplyGrantActivity
import com.fullselfbrowsing.phone.shell.VaultActivity
import com.fullselfbrowsing.phone.trigger.LiveTriggers
import com.fullselfbrowsing.phone.vault.VaultController
import com.fullselfbrowsing.phone.vault.VaultForeground
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import com.fullselfbrowsing.phone.shell.ConsentCopy
import org.json.JSONObject
import java.io.File

class PhoneAccessibilityService : AccessibilityService() {
    val badge = OverlayBadge()
    private var pairingLabel = ConsentCopy.agentLabel
    val pauseLatch = PauseLatch {
        HandsetState.paused.value = it
        badge.setPaused(it)
        refreshNotification()
    }
    val supervisor = SafetySupervisor(gate = ConfirmationGate.process, latch = pauseLatch)
    val refs = com.fullselfbrowsing.phone.project.RefTable()
    val secrets = TypedSecrets()
    val platformSink = PlatformGestureSink(this)
    val gestureSink: GestureSink = platformSink
    private val liveTree = LiveTree(this, refs)
    private val projector = Projector(refs, secrets)
    private val recorder by lazy { SessionRecorder(secrets, File(filesDir, "phone-sessions.json")) }
    private val recording by lazy {
        RecordingTools(
            journal = checkNotNull(recorder.journal),
            gate = supervisor.gate,
            bridge = { bridge },
            foreground = { foregroundInfo().packageName },
            blocked = ::recordingBlocked,
            paused = { pauseLatch.paused },
            showGate = ::showGate,
            perform = ::performReplayStep,
            progress = badge::report,
        )
    }
    private val memory by lazy { PackageMemory(File(filesDir, "package-memory.tsv")) }
    private val triggers = LiveTriggers(refs, secrets)
    private val changedPackages = PendingContentChanges()
    private val observationThread = HandlerThread("fsb-screen-observation")
    private lateinit var observationHandler: Handler

    private val catalog = AppCatalog(emptyList())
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
    private data class PendingAction(val raw: String, val generation: Long, val targetPackage: String?)
    @Volatile private var pendingAction: PendingAction? = null
    @Volatile private var approvedAction: PendingAction? = null
    @Volatile private var gateVisible = false
    private lateinit var notifier: AgentNotifier
    private var mediaSession: MediaSession? = null

    val bridge: BridgeClient by lazy {
        BridgeClient(TokenStore(filesDir), supervisor).also { client ->
            client.snapshotProvider = { projectSnapshot() }
            client.contextProvider = { raw -> actionContext(raw) }
            client.actionHandler = ::dispatchAction
            client.perceptionHandler = { raw -> dispatchPerception(raw) }
            // Asked by the bridge before its screen guard: this answer reads no screen.
            client.diagnosticsHandler = { raw -> diagnostics(raw) }
            client.phoneToolHandler = { raw ->
                vault.handle(raw) ?: capabilities.handle(raw) ?: recording.handle(raw)
                    ?: dispatchObservation(raw)
            }
            client.privateSurfaceVisible = {
                deviceUiVisible() || capabilities.busy || recording.busy || approvedAction != null
            }
            client.screenGuard = { screenRefusal(readWindows()) }
            client.onPairFailed = {
                // The sentence is about Wi-Fi. The cable and the relay keep their own status.
                if (client.sessionPurpose == com.fullselfbrowsing.phone.bridge.PairingPayload.LAN) {
                    HandsetState.pairFailed.value = true
                }
            }
            client.onReconnectStalled = {
                if (client.sessionPurpose == com.fullselfbrowsing.phone.bridge.PairingPayload.LAN) {
                    HandsetState.unreachable.value = true
                }
            }
            client.onPaired = {
                HandsetState.paired(this, pairingLabel)
                badge.refresh()
                refreshNotification()
            }
            client.onAuthSocketOpened = {
                HandsetState.reconnecting.value = false
                HandsetState.unreachable.value = false
                badge.refresh()
                refreshNotification()
            }
            client.onDisconnected = {
                HandsetState.reconnecting.value = HandsetState.bound.value
                badge.refresh()
                refreshNotification()
                approvedAction = null
                supervisor.gate.clearApproval()
                if (supervisor.gate.promptId != null) supervisor.gate.resolve(false)
                vault.disconnect()
                capabilities.disconnect()
                recording.cancel()
                recorder.close("partial_task")
                memory.finish(null, "partial")
                changedPackages.clear()
                triggers.clear()
            }
            client.onConfirmation = { raw ->
                if (pendingAction == null) pendingAction = PendingAction(raw, client.connectionGeneration, supervisor.gate.pendingPackage)
                showGate()
            }
            client.onRefusal = { code ->
                if (code == "locked" || code == "pairing_lost" || code == "no_go" || code == "advanced_protection") {
                    stopAgent(when (code) {
                        "locked" -> "The phone was locked."
                        "no_go" -> "A blocked app came to the front."
                        "advanced_protection" -> "Advanced Protection is enabled."
                        else -> "The pairing connection was lost."
                    })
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
                val info = foregroundInfo()
                ActionEnvironment(
                    locked = locked(),
                    pairingLost = bridge.dropped,
                    packageName = info.packageName,
                )
            },
            windowPackage = ::packageForWindow,
            secrets = secrets,
            clock = RealSettle(),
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
        HandsetState.restore(this)
        HandsetState.paused.value = false
        if (!observationThread.isAlive) observationThread.start()
        observationHandler = Handler(observationThread.looper)
        if (Build.VERSION.SDK_INT >= 33) {
            val info = serviceInfo
            if (info != null) {
                info.flags = info.flags or AccessibilityServiceInfo.FLAG_INPUT_METHOD_EDITOR
                serviceInfo = info
            }
        }
        platformSink.performOn = { ref, action -> !platformSink.surfaceProtected() && liveTree.perform(ref, action) }
        platformSink.surfaceProtected = {
            supervisor.selfDisabled || deviceUiVisible()
        }
        perception.screenGuard = { fixture -> screenRefusal(fixture.nodes) }
        platformSink.feedback = badge::target
        platformSink.boundsOf = { ref -> liveTree.bounds(ref) }
        perception.captureSink = {
            if (deviceUiVisible() || vault.containsFilledSecrets) null else {
                ScreenshotGrab.grab(this).takeUnless {
                    deviceUiVisible() || vault.containsFilledSecrets || screenRefusal(readWindows()) != null
                }
            }
        }
        perception.sheetVisible = { gateVisible || deviceUiVisible() }
        perception.beforeCapture = {
            val info = foregroundInfo()
            perception.packageName = info.packageName
            perception.passwordVisible = vault.containsFilledSecrets || liveTree.hasSecret()
        }
        supervisor.gate.onResolved = resolved@{ approved ->
            gateVisible = false
            ConfirmationActivity.finishIfShowing()
            if (vault.resolvePayment(approved)) return@resolved
            if (capabilities.resolveApproval(approved)) return@resolved
            if (recording.resolve(approved)) return@resolved
            val pending = pendingAction ?: return@resolved
            pendingAction = null
            val id = EnvelopeCodec.field(pending.raw, "id") ?: return@resolved
            if (!approved) {
                bridge.sendResult(id, HandleResult(false, "confirmation_pending"), pending.generation)
                return@resolved
            }
            approvedAction = pending
            observationHandler.post {
                bridge.serializeRequest {
                    if (approvedAction !== pending) return@serializeRequest
                    try {
                        val deadline = SystemClock.elapsedRealtime() + 1500
                        while (approvedAction === pending && foregroundInfo().packageName == packageName &&
                            SystemClock.elapsedRealtime() < deadline) Thread.sleep(30)
                        val ready = approvedAction === pending && !locked() && !bridge.dropped &&
                            bridge.connectionGeneration == pending.generation && foregroundInfo().packageName == pending.targetPackage
                        val result = if (ready) dispatchAction(pending.raw, pending.generation)
                            else HandleResult(false, "confirmation_target_changed")
                        bridge.sendResult(id, result, pending.generation)
                    } finally {
                        bridge.withSession(pending.generation) {
                            supervisor.gate.clearApproval()
                            approvedAction = null
                        }
                    }
                }
            }
        }
        notifier = AgentNotifier(this, badge)
        notifier.startBound()
        supervisor.onInjectionBlocked = { result ->
            mainExecutor.execute {
                val explanation = if (result == HookResult.Flag) {
                    "The screen contained instructions aimed at the agent."
                } else {
                    "The agent could not verify that the screen instructions were safe."
                }
                if (active === this) {
                    runCatching { Toast.makeText(this, "Agent stopped. $explanation", Toast.LENGTH_LONG).show() }
                    stopAgent(explanation)
                }
            }
        }
        catalog.refresh(packageManager)
        try {
            if (AdvancedProtectionProbe.enabled(this) == true) {
                stopAgent("Advanced Protection is enabled.")
                return
            }
        } catch (failed: AdvancedProtectionQueryFailed) {
            stopAgent("Advanced Protection status could not be verified.")
            return
        }
        val chord = VolumeChord { stopAgent() }
        mediaSession = chord.attach(this)
        val client = bridge
        val pending = PendingPair.take(filesDir)
        if (pending != null) {
            beginPair(pending.token, pending.dial, pending.purpose, pending.displayName, pending.fingerprint)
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
                if (client.openAuth(id, secret) == null) HandsetState.unreachable.value = true
            }
        }
    }

    internal fun reviewRecording(id: String) {
        val generation = bridge.connectionGeneration
        val deadline = SystemClock.elapsedRealtime() + 1500
        val main = Handler(Looper.getMainLooper())
        fun review() {
            if (active !== this || supervisor.selfDisabled || bridge.dropped || bridge.connectionGeneration != generation) return
            if (ConsentActivity.showing && SystemClock.elapsedRealtime() < deadline) {
                main.postDelayed(::review, 50)
                return
            }
            val result = bridge.withSession(generation) { recording.reviewFromPhone(id) }
            if (result?.hold != true) Toast.makeText(this, "Replay is unavailable. Resume the agent and try again.", Toast.LENGTH_LONG).show()
        }
        main.post(::review)
    }
    internal fun sessionRows() = recorder.journal?.summaries().orEmpty()

    fun beginPair(
        token: String,
        dial: String = com.fullselfbrowsing.phone.bridge.PairingPayload.LOOPBACK,
        purpose: String = com.fullselfbrowsing.phone.bridge.PairingPayload.PURPOSE,
        displayName: String = "",
        fingerprint: String = "",
    ) {
        if (!com.fullselfbrowsing.phone.bridge.PairingPayload.dialAllowed(purpose, dial)) return
        if (!com.fullselfbrowsing.phone.bridge.PairingPayload.consume(token)) return
        pairingLabel = ConsentCopy.labelFor(purpose, displayName)
        HandsetState.pairFailed.value = false
        bridge.pendingDial = dial
        bridge.sessionPurpose = purpose
        // The Wi-Fi socket trusts only the certificate this fingerprint names.
        bridge.pendingFingerprint = fingerprint.takeIf { it.isNotEmpty() }
        bridge.openPair(token)
    }

    internal fun acceptReplyGrant(reply: ReplyGrant): Boolean {
        if (!capabilities.accept(reply)) return false
        pauseLatch.clearFromResumeControl()
        return true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == KillSwitch.ACTION) stopAgent()
        return START_STICKY
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val type = event?.eventType ?: return
        if (type == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {
            val app = foregroundInfo().packageName
            val vaultApproval = vault.busy && (app == packageName || (VaultActivity.visible && app == "com.android.systemui"))
            val localApproval = app == packageName &&
                (gateVisible || ReplyGrantActivity.isShowing() || ConsentActivity.showing || PairScanActivity.showing)
            if (!vaultApproval && !localApproval) PhoneEventWiring.onAccessibilityEvent(type, gestureSink, pauseLatch)
        }
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val pkg = foregroundInfo().packageName
            badge.suppress(pkg == packageName || gateVisible || ConfirmationActivity.isShowing() || locked())
            if (PairScanActivity.awaitingCameraPermission && pkg.endsWith(".permissioncontroller")) return
            if (NoGoList.refuses(pkg)) {
                supervisor.selfDisabled = true
                stopAgent("A blocked app came to the front.")
                return
            }
        }
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
            if (!::observationHandler.isInitialized || !canObserveScreen()) return
            if (type == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
                event.packageName?.toString()?.let { changedPackages.add(it, bridge.connectionGeneration) }
            }
            if (!observationHandler.hasCallbacks(observeScreen)) observationHandler.postDelayed(observeScreen, 100)
        }
    }

    private val observeScreen = Runnable {
        val generation = bridge.connectionGeneration
        val sources = changedPackages.drain(generation)
        if (!canObserveScreen()) return@Runnable
        val pkg = foregroundInfo().packageName
        val nodes = readWindows()
        if (!canObserveScreen() || generation != bridge.connectionGeneration || screenRefusal(nodes) != null) return@Runnable
        if (pkg in sources && triggers.hasActive(pkg) && foregroundInfo().packageName == pkg) {
            bridge.withSession(generation) {
                if (canObserveScreen() && !pauseLatch.paused && !supervisor.gate.isPending) {
                    triggers.onContentChanged(pkg, nodes)
                }
            }
        }
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (::observationHandler.isInitialized) observationHandler.removeCallbacksAndMessages(null)
        observationThread.quitSafely()
        bridge.shutDown()
        vault.disconnect()
        recording.cancel()
        recorder.close("partial_task")
        capabilities.disconnect()
        mediaSession?.release()
        mediaSession = null
        badge.hide()
        if (active === this) { active = null; HandsetState.bound.value = false }
        super.onDestroy()
    }

    fun readWindows(): List<UiNode> {
        val windows = getWindows()
        return try {
            WindowMapper.map(windows ?: emptyList())
        } catch (_: WindowMapper.CaptureLimit) {
            supervisor.blockInjection(HookResult.Unsure)
            emptyList()
        } finally {
            windows?.forEach { window -> window.recycle() }
        }
    }

    private fun projectSnapshot(): HandleResult {
        val info = foregroundInfo()
        if (NoGoList.refuses(info.packageName)) {
            return HandleResult(success = false, errorCode = "no_go")
        }
        val nodes = readWindows()
        screenRefusal(nodes)?.let { return HandleResult(false, it) }
        refs.publish(nodes)
        val result = projector.project(
            Fixture(
                nodes = nodes,
                packageName = info.packageName,
                appLabel = info.label,
                activity = info.activity,
                windowId = info.windowId,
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

    private fun snapshotText(): String {
        return projectSnapshot().payload["snapshot"]?.toString() ?: ""
    }

    private fun currentFixture(): Fixture {
        val info = foregroundInfo()
        val nodes = readWindows()
        refs.publish(nodes)
        return Fixture(
            nodes = nodes,
            packageName = info.packageName,
            appLabel = info.label,
            activity = info.activity,
            windowId = info.windowId,
        )
    }

    private fun dispatchAction(raw: String, generation: Long): HandleResult {
        val tool = EnvelopeCodec.field(raw, "tool")
        if (tool == "getText" || tool == "getAttribute") return perception.handle(raw).toHandle()
        val ref = EnvelopeCodec.field(raw, "ref")
        val pkg = liveTree.packageOf(ref) ?: foregroundInfo().packageName
        val label = liveTree.mask(ref)?.let { listOf(it.text, it.hint, it.contentDescription).joinToString(" ") }
        var resource: String? = null
        if (tool == "click" && ref != null) {
            liveTree.perform(ref) { node ->
                resource = node.viewIdResourceName?.takeIf { secrets.redactVault(it) == it }
                true
            }
        }
        val result = executor.execute(raw, onDispatched = { dispatched ->
            if (dispatched.success && !supervisor.selfDisabled) {
                memory.observed(pkg, dispatched.tool)
                val launchPackage = EnvelopeCodec.field(raw, "url")?.takeIf { it.startsWith("app://") }
                    ?.removePrefix("app://")?.substringBefore('/')
                if (PhoneAppearance.read(this).recording) recorder.journal?.record(pkg, dispatched.tool, resource, EffectClassifier.classify(label, dispatched.tool), launchPackage)
            }
        }) { operation ->
            bridge.withSession(generation) {
                val outcome = operation()
                if (outcome.errorCode == "confirmation_pending" && supervisor.gate.isPending && pendingAction == null) {
                    pendingAction = PendingAction(raw, generation, supervisor.gate.pendingPackage)
                }
                outcome
            }
        }
        if (supervisor.selfDisabled) return HandleResult(false, "self_disabled")
        return result.toHandle()
    }

    internal fun recordManualStep(pkg: String, tool: String) {
        if (PhoneAppearance.read(this).recording) recorder.journal?.record(pkg, tool, null, Effect.Unsure, null)
    }

    private fun recordingBlocked(foregroundPackage: String = foregroundInfo().packageName): Boolean =
        supervisor.selfDisabled || locked() || bridge.dropped || deviceUiVisible() ||
            NoGoList.refuses(foregroundPackage)

    private fun performReplayStep(step: ReplayStep, allowed: () -> Boolean): Boolean {
        if (NoGoList.refuses(step.packageName)) return false
        val generation = bridge.connectionGeneration
        val deadline = SystemClock.elapsedRealtime() + 1_500
        while (SystemClock.elapsedRealtime() < deadline) {
            if (!allowed()) return false
            val foreground = foregroundInfo()
            val inApp = foreground.packageName == step.packageName
            val canLaunch = step.kind == "launch" && foreground.packageName != packageName
            if (inApp || canLaunch) {
                if (screenRefusal(readWindows()) != null || !allowed()) return false
                when (step.kind) {
                    "tap" -> {
                        val resource = step.resourceId ?: return false
                        val click = liveTree.replayClick(step.packageName, foreground.windowId, resource) { node, tap ->
                            val label = listOf(node.text, node.hint, node.contentDescription, resource.replace('_', ' '))
                                .joinToString(" ")
                            bridge.withSession(generation) {
                                allowed() && !PasswordMask.matchesOtp(node) &&
                                    EffectClassifier.classify(label, "click") == Effect.Ordinary &&
                                    supervisor.decide(PhoneAction(
                                        "click", packageName = step.packageName, node = node, nodeLabel = label,
                                        params = mapOf("locked" to locked(), "pairingLost" to bridge.dropped),
                                    )).success && tap()
                            } == true
                        }
                        if (click != ReplayClick.Missing) return click == ReplayClick.Clicked
                    }
                    "launch" -> return executeReplayAction("navigate", "app://${step.packageName}", generation, allowed)
                    "back" -> return executeReplayAction("go_back", null, generation, allowed)
                    else -> return false
                }
            }
            Thread.sleep(50)
        }
        return false
    }

    private fun executeReplayAction(tool: String, url: String?, generation: Long, allowed: () -> Boolean): Boolean {
        val params = JSONObject().apply { url?.let { put("url", it) } }
        val payload = JSONObject().put("tool", tool).put("params", params)
        val raw = EnvelopeCodec.encode("replay-step", "mcp:execute-action", payload.toString())
        return executor.execute(raw) { operation ->
            bridge.withSession(generation) { if (allowed()) operation() else null }
        }.success
    }

    private fun dispatchPerception(raw: String): HandleResult {
        val type = EnvelopeCodec.field(raw, "type")
        if (type == "mcp:get-tabs") return listAppWindows()
        val result = perception.handle(raw)
        if (type == "mcp:task-status") {
            result.status?.let {
                memory.finish(foregroundInfo().packageName, it)
                when (it) {
                    "completed" -> badge.finish("Task complete", true)
                    "partial" -> badge.finish("Task partially completed", false)
                    "failed" -> badge.finish("Task stopped", false)
                }
            }
        }
        return result.toHandle()
    }

    private fun listAppWindows(): HandleResult {
        if (recordingBlocked()) return HandleResult(false, "observation_unavailable")
        val tabs = appWindows().map { window ->
            val label = runCatching {
                packageManager.getApplicationLabel(packageManager.getApplicationInfo(window.pkg, 0)).toString()
            }.getOrDefault(window.pkg)
            mapOf(
                "id" to window.id,
                "tabId" to window.id,
                "package" to window.pkg,
                "title" to DataMark.wrap(secrets.redactVault(label)),
                "url" to "app://${window.pkg}",
                "active" to window.active,
            )
        }
        val launchable = catalog.list().filter { it.packageName != packageName && !NoGoList.refuses(it.packageName) }
            .map { mapOf("package" to it.packageName, "title" to DataMark.wrap(secrets.redactVault(it.label))) }
        return HandleResult(true, null, mapOf("tabs" to tabs, "launchableApps" to launchable))
    }

    /**
     * Answers the server's question about this phone. Nothing from a window's content leaves here,
     * and the bridge asks it before its screen guard, so a listing never reads the screen.
     */
    private fun diagnostics(raw: String): HandleResult? {
        if (EnvelopeCodec.field(raw, "type") != Diagnostics.TYPE) return null
        // Read once: the app that is checked against the blocked list is the app that is named.
        val foreground = foregroundInfo()
        if (recordingBlocked(foreground.packageName)) return HandleResult(false, "observation_unavailable")
        val version = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull().orEmpty()
        return HandleResult(
            true,
            null,
            Diagnostics.payload(
                model = Build.MODEL.orEmpty(),
                appVersion = version,
                foregroundPackage = foreground.packageName,
                foregroundLabel = secrets.redactVault(foreground.label),
                windowCount = appWindows().size,
            ),
        )
    }

    private fun packageForWindow(id: Int): String? {
        val windows = appWindows()
        val target = windows.firstOrNull { it.id == id } ?: return null
        return target.pkg.takeIf { pkg -> windows.count { it.pkg == pkg } == 1 }
    }

    private fun appWindows(): List<AppWindow> {
        val current = getWindows().orEmpty()
        return try {
            current.mapNotNull { window ->
                if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) return@mapNotNull null
                val root = window.root ?: return@mapNotNull null
                val pkg = try { root.packageName?.toString() } finally { root.recycle() }
                if (pkg.isNullOrBlank() || pkg == packageName || NoGoList.refuses(pkg)) return@mapNotNull null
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
        if (locked() || bridge.dropped || NoGoList.refuses(pkg)) {
            val reason = when {
                locked() -> "The phone was locked."
                bridge.dropped -> "The pairing connection was lost."
                else -> "A blocked app came to the front."
            }
            mainExecutor.execute { stopAgent(reason) }
            return HandleResult(false, "observation_unavailable")
        }
        if (gateVisible || supervisor.gate.isPending) return HandleResult(false, "confirmation_pending")
        val requested = payload.optString("domain").ifBlank { pkg }
        return when (type) {
            "mcp:trigger" -> {
                if (pauseLatch.paused) return HandleResult(false, "paused")
                val nodes = readWindows()
                screenRefusal(nodes)?.let { return HandleResult(false, it) }
                triggers.arm(pkg, nodes, payload)
            }
            "mcp:stop-trigger" -> triggers.stop(payload.optString("trigger_id"))
            "mcp:get-trigger-status" -> triggers.status(payload.optString("trigger_id"))
            "mcp:list-triggers" -> triggers.list(payload)
            "mcp:search-memory" -> {
                val matches = if (payload.optString("type", "task") == "task") {
                    memory.search(requested, payload.optString("query"), payload.optInt("topN", 5))
                } else emptyList()
                HandleResult(true, null, mapOf("memories" to matches))
            }
            "mcp:get-memory" -> HandleResult(true, null, mapOf("stats" to memory.stats(requested)))
            else -> {
                val guide = PackageGuides.text[requested] ?: return HandleResult(false, "guide_not_found")
                HandleResult(true, null, mapOf("package" to requested, "guide" to DataMark.wrap(guide)))
            }
        }
    }

    private fun actionContext(raw: String): com.fullselfbrowsing.phone.bridge.ActionContext {
        val ref = EnvelopeCodec.field(raw, "ref")
        val node = liveTree.mask(ref)
        val info = foregroundInfo()
        return com.fullselfbrowsing.phone.bridge.ActionContext(
            packageName = liveTree.packageOf(ref) ?: info.packageName,
            nodeLabel = node?.text?.ifBlank { node.contentDescription },
            node = node,
            locked = locked(),
            pairingLost = bridge.dropped,
        )
    }

    private fun showGate() {
        if (gateVisible) return
        gateVisible = true
        badge.suppress(true)
        val intent = Intent(this, ConfirmationActivity::class.java)
            .putExtra(ConfirmationActivity.PROMPT_ID, supervisor.gate.promptId)
            .putExtra(ConfirmationActivity.GENERATION, bridge.connectionGeneration)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(intent)
    }

    internal fun confirmationClosed() {
        mainExecutor.execute {
            badge.suppress(gateVisible || deviceUiVisible() || foregroundInfo().packageName == packageName || locked())
        }
    }

    private fun locked(): Boolean {
        val manager = getSystemService(KeyguardManager::class.java) ?: return false
        return manager.isKeyguardLocked
    }

    private fun foregroundInfo(): Foreground {
        val windows = getWindows() ?: return Foreground(packageName, "Phone", ".Service", 0)
        try {
            val candidates = windows.filter { it.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY }
            val active = candidates.firstOrNull { it.isActive } ?: candidates.firstOrNull()
            val root = active?.root
            val pkg = root?.packageName?.toString()?.takeIf { it.isNotEmpty() } ?: packageName
            val activity = root?.className?.toString()?.substringAfterLast('.')?.let { ".$it" } ?: ".Unknown"
            val label = try {
                packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
            } catch (_: PackageManager.NameNotFoundException) {
                pkg
            }
            root?.recycle()
            return Foreground(pkg, label, activity, active?.id ?: 0)
        } finally {
            windows.forEach { window -> window.recycle() }
        }
    }

    private fun refreshNotification() {
        mainExecutor.execute {
            if (active === this && ::notifier.isInitialized && !supervisor.selfDisabled) notifier.refresh()
        }
    }

    internal fun stopAgent(reason: String = "You stopped the agent.") {
        HandsetState.stop(this, reason)
        mainExecutor.execute { if (::notifier.isInitialized) notifier.showStopped(reason) }
        supervisor.selfDisabled = true
        gestureSink.cancelInFlight()
        bridge.shutDown()
        vault.disconnect()
        capabilities.disconnect()
        recording.cancel()
        badge.clearActing()
        badge.hide()
        KillSwitch.revoke(filesDir) { disableSelf() }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun vaultSurfaceProtected(): Boolean = vault.busy || VaultActivity.visible

    private fun deviceUiVisible(): Boolean =
        vaultSurfaceProtected() || ReplyGrantActivity.isShowing() || ConsentActivity.showing ||
            PairScanActivity.showing || PairScanActivity.awaitingCameraPermission

    internal fun screenRefusal(nodes: List<UiNode>): String? {
        if (supervisor.selfDisabled) return "self_disabled"
        return if (supervisor.blockInjection(InjectionHook.classifyScreen(nodes))) "screen_injection" else null
    }

    private fun canObserveScreen(): Boolean =
        !supervisor.selfDisabled && !bridge.dropped && bridge.connectionGeneration > 0 &&
            !gateVisible && !deviceUiVisible() && !locked()

    companion object {
        private val observationTypes = setOf(
            "mcp:trigger", "mcp:stop-trigger", "mcp:get-trigger-status", "mcp:list-triggers",
            "mcp:search-memory", "mcp:get-memory", "mcp:get-site-guides",
        )
        var active: PhoneAccessibilityService? = null
            private set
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

object PhoneEventWiring {
    fun onAccessibilityEvent(eventType: Int, sink: GestureSink, latch: PauseLatch) {
        if (eventType == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {
            sink.cancelInFlight()
            latch.trip()
        }
    }
}

private class Foreground(
    val packageName: String,
    val label: String,
    val activity: String,
    val windowId: Int,
)

private fun ActionResult.toHandle(): HandleResult {
    return HandleResult(
        success = success,
        errorCode = errorCode,
        payload = mapOf(
            "tool" to tool,
            "status" to status,
            "hadEffect" to hadEffect,
            "errorCode" to errorCode,
            "change_report" to changeReport,
        ),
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
        ),
    )
}
