package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.Diagnostics
import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.indicator.IconActivity
import com.fullselfbrowsing.phone.indicator.VisualCall
import com.fullselfbrowsing.phone.safety.PhoneAction
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.session.DriverLease
import com.fullselfbrowsing.phone.shell.OwnScreen
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** A click with its text turned into the ref it names, or [refusal] when the text names none or several. */
class ClickTarget(val raw: String, val refusal: HandleResult? = null)

class ActionContext(
    val packageName: String? = null,
    val nodeLabel: String? = null,
    val node: com.fullselfbrowsing.phone.safety.MaskNode? = null,
    val locked: Boolean = false,
    val pairingLost: Boolean = false,
    /** The app in front. [packageName] is the ref's own app, which in split screen or a pop-up window may differ. */
    val foreground: String? = packageName,
)

class BridgeClient(
    val store: TokenStore,
    val supervisor: SafetySupervisor,
    private val sockets: DeviceSocket = OkHttpDeviceSocket(),
    /** Stamps when an agent request arrives. The service passes SystemClock.elapsedRealtime, the clock it compares with. */
    private val clock: () -> Long = { System.nanoTime() / 1_000_000L },
    /**
     * An internal test seam, never passed by the service. When false, [startPing] records its [pingPlan] and schedules
     * nothing on the fsb-phone thread, so a test drives every tick itself with [pingNow] against its own [clock] and no
     * zero-delay tick races it.
     */
    private val autoPing: Boolean = true,
) {
    private val incomingFrames = Any()
    var supervisorSawActionBeforeResult: Boolean = false
        private set
    var snapshotProvider: (() -> HandleResult)? = null
    var actionHandler: ((String, Long) -> HandleResult)? = null
    var perceptionHandler: ((String) -> HandleResult)? = null
    var phoneToolHandler: ((String) -> HandleResult?)? = null
    /** Answers the server's question about this phone. It is asked before [screenGuard], which it must never run. */
    var diagnosticsHandler: ((String) -> HandleResult?)? = null
    /** What this phone is called ([com.fullselfbrowsing.phone.DeviceName]), read anew at each sign-in. Null says nothing. */
    var deviceName: () -> String? = { null }
    var privateSurfaceVisible: () -> Boolean = { false }
    /** The words for a call [privateSurfaceVisible] refused: the FSB screen's, unless the service names another cause. */
    var privateSurfaceWords: () -> ResultWords.Words = { ResultWords.OWN_SCREEN }

    /**
     * The phone is locked and FSB may not wake it (quick task 261223-30e): the words that say why, or null when a call
     * may go on. Such a call is refused as `locked`, and nothing is read, run or stopped.
     */
    var lockedOut: () -> ResultWords.Words? = { null }
    /**
     * How a Wi-Fi binding's computer is looked for when its saved address stops answering (quick task 261226-0b3,
     * LanFinder.kt). Null, as in a test, and nothing is ever asked: the saved address is dialled, as before.
     */
    var finder: ComputerFinder? = null
    /** A Wi-Fi binding's computer answered at another address, and that address is saved by now. */
    var onDialMoved: () -> Unit = {}
    /** The keyguard is up, so the screen is the lock screen, which [screenGuard] never reads (quick task 261223-4ut). */
    var keyguardUp: () -> Boolean = { false }
    /** What the FSB screen [privateSurfaceVisible] saw allows a call that only leaves it (quick task 261221-5vr). */
    internal var ownScreen: () -> OwnScreen = { OwnScreen.CLOSED }
    /** Which agent drives the phone. Asked about every agent frame but the ping, before the protected session. */
    internal val lease = DriverLease()
    var screenGuard: () -> String? = { null }
    var onAuthSocketOpened: () -> Unit = {}
    /**
     * The round trip in ms of each answered timed ping, the first `mcp:pong` after it (D-15), or null when the measure
     * resets: a new connection, a drop, an unbind or a stop. An answer comes on OkHttp's reader thread; a reset on
     * whichever thread ended the connection (the main thread, the observation thread, the fsb-phone thread or OkHttp's),
     * under the client's lock. Both are called inside the round trip's own lock, so they reach it in the order they
     * happened (review IN-03). It must not block, and must never take the client's lock or the ping's.
     */
    var onRoundTrip: (Long?) -> Unit = {}
    var onPaired: () -> Unit = {}
    /**
     * A pairing attempt ended without device:paired and without the computer's refusal: unreachable, or the wrong
     * certificate. A code the computer turned away is [onPairRefused].
     */
    var onPairFailed: () -> Unit = {}
    /**
     * The computer closed a pairing socket with [PAIR_REFUSED]: a code already spent, used by another phone, or sent
     * to a way in it was not issued for (review IN-54). The computer answered, so this is never [onPairFailed] too.
     */
    var onPairRefused: () -> Unit = {}
    /**
     * The computer ended this phone's binding while the phone was connected (review VG-01). It closed the binding's own
     * open socket with [BINDING_ENDED_CODE] and [BINDING_ENDED_REASON], as it does once `pair --phone --forget` has
     * removed the binding or the binding has run out. The session has ended as at any close. Nothing is retried, and
     * nothing is sent: the computer already ended the binding, and the socket is closed. Called once, under this
     * client's lock on the socket's thread, as [onPairRefused] is. Every other close of that socket is a drop, and is
     * retried.
     */
    var onBindingEnded: () -> Unit = {}
    /** The binding has dropped and [STALLED_AFTER] reconnects in a row have not opened a socket. */
    var onReconnectStalled: () -> Unit = {}
    /**
     * Read at every drop: false when the owner turned Reconnect automatically off in Settings, and then no retry is
     * scheduled. The first connect when the service starts, and [reconnectNow], are not retries and always dial.
     */
    var autoReconnect: () -> Boolean = { true }
    /**
     * A drop left the stored binding undialled because [autoReconnect] said no, so it waits for the Reconnect button.
     * Called whenever a stored binding is there to wait for: after its own socket drops, after a failed re-pair over
     * it, and when [cancelRetry] stops a retry already queued. A failed first pairing, with no binding, never calls it.
     */
    var onReconnectSkipped: () -> Unit = {}
    var onDisconnected: () -> Unit = {}
    var onConfirmation: ((String) -> Unit)? = null
    /**
     * A refusal the phone acts on, such as a lost pairing, which stops the agent. A frame's refusal runs it only after the
     * frame's reply is written: the stop shuts the socket, and the agent would otherwise read a dropped connection
     * instead of the reason.
     */
    var onRefusal: ((String) -> Unit)? = null
    /** An agent request frame received: its id, type, length in characters, and the client the hub named. */
    var onInbound: ((id: String?, type: String, chars: Int, client: String?) -> Unit)? = null
    /** A result written to the socket: only when [WebSocket.send] enqueued it, with the JSON that was sent. */
    var onResultSent: ((id: String, result: HandleResult, json: String) -> Unit)? = null
    /**
     * The same result with what was asked: the frame's type, its tool, and the names of its arguments, never their
     * values, and how long the phone took over it. For the anonymous failure counts (quick task 261221-8yq) and the
     * debug log.
     */
    var onAnswered: ((type: String, tool: String?, argKeys: Set<String>, result: HandleResult, tookMs: Long) -> Unit)? = null
    /** An agent frame [onAnswered] will name when it is answered. */
    var onAsked: ((type: String, tool: String?) -> Unit)? = null
    private class Asked(val type: String, val tool: String?, val argKeys: Set<String>, val at: Long)
    /** What each unanswered frame asked, by its id, for [onAnswered]. The oldest goes past 256. */
    private val asked = object : LinkedHashMap<String, Asked>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Asked>?): Boolean = size > MAX_ASKED
    }
    /** The client each agent last named on this socket, by the agent's id, for [clientOf]. The oldest goes past 64. */
    private val agentClients = object : LinkedHashMap<String, String>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > MAX_AGENT_CLIENTS
    }
    /**
     * Asked about every agent frame but the ping, before anything else reads it (quick task 261216-j18): a protected
     * session answers it, holds it with a `hold` result, or passes it with null. [replay] does not ask it again.
     */
    @Volatile var callFilter: ((raw: String, type: String, generation: Long, arrivedAt: Long) -> HandleResult?)? = null
    /**
     * Every answer passes through it before it is written, unless the protected session wrote the answer itself: it
     * returns the answer, another one, or a `hold` result, which is not sent.
     */
    @Volatile var resultFilter: ((id: String, result: HandleResult) -> HandleResult)? = null
    /** The generation whose socket opened with the binding's auth. A pairing socket never sets it. */
    @Volatile private var authOpenGeneration = -1L
    /**
     * The generation of the pairing socket whose device:paired has not been read yet, or -1: the one socket
     * [cancelPair] withdraws. Read and written under this client's lock.
     */
    private var pairingGeneration = -1L
    /** Set while [accept] handles a frame, under its lock: the refusals that wait for the frame's reply. */
    private var refusalsAfterReply: MutableList<String>? = null
    /** What kind of work a frame starts, for the pill's motion (`_noteIconActivity`). Never gates the frame. */
    internal var onActivity: (IconActivity.Form) -> Unit = {}
    var contextProvider: (String) -> ActionContext = { ActionContext() }
    /**
     * Turns a click by text into a click on the ref the text names (quick task 261221-6gm). Asked before the call is
     * decided, so the approval, the app rules, the journal and a held call all see the element that will be pressed.
     */
    var targetResolver: (String) -> ClickTarget = { ClickTarget(it) }
    var sessionPurpose: String = PairingPayload.PURPOSE
    var pendingDial: String = PairingPayload.LOOPBACK
    /** The certificate fingerprint from the Wi-Fi code being paired. */
    var pendingFingerprint: String? = null
    @Volatile var dropped: Boolean = false
        private set
    @Volatile var connectionGeneration: Long = 0
        private set
    /** Takes the answers of the autopilot's held calls while a task of its own runs, or null (Phase 14). */
    @Volatile private var local: ((id: String, result: HandleResult) -> Unit)? = null
    /** A task of the phone's own autopilot runs. It has no socket, and no terminal's agent works meanwhile. */
    val localOpen: Boolean get() = local != null
    /** The link of whoever drives the phone now: [LOCAL] for the autopilot, else the socket's generation. */
    val driver: Long get() = if (localOpen) LOCAL else connectionGeneration
    /** Whether whoever drives the phone now is gone. */
    val linkLost: Boolean get() = if (localOpen) terminated else dropped

    /** Whether the link a call came on is still there. */
    fun linkUp(generation: Long): Boolean =
        !terminated && if (generation == LOCAL) localOpen else !dropped && generation == connectionGeneration
    /**
     * When the agent request being handled reached the phone, on [clock], stamped before it waited for the request
     * lock. Read while that request is handled, as a held action is recorded: the server's wait for it started then,
     * not when the phone got to it (review A-WR-02).
     */
    @Volatile var requestArrivedAt: Long = 0L
        private set
    private var lastActionId: String? = null
    @Volatile private var socket: WebSocket? = null
    @Volatile private var terminated = false

    /** True once [shutDown] has run: the agent was stopped, not a dropped socket or an Unpair ([unbind]). */
    val isShutDown: Boolean get() = terminated
    private var backoffIndex = 0
    private var failedReconnects = 0
    /** When the network may be asked for the computer. On [clock], like everything else this client times. */
    private val findSchedule = FindSchedule(clock)
    /**
     * Where the network last said the computer is: the networks the phone was on ([ComputerFinder.networks]) and the
     * dial. Kept in memory only, since nothing has proved it yet, and guarded by [findSchedule]'s lock.
     */
    private var told: Pair<String, String>? = null
    /** Flips at every dial that was not asked about, so [told] and the saved address take turns. */
    private var toldTurn = false
    private var reconnectTask: ScheduledFuture<*>? = null
    /** A retry after a drop is waiting to run. */
    internal val reconnectScheduled: Boolean get() = reconnectTask?.isDone == false
    /**
     * Guards [pingTask] and [pingPlan]. The client's lock may be held when it is taken, never the other way round, and
     * it is never held together with [roundTripLock].
     */
    private val pingLock = Any()
    private var pingTask: ScheduledFuture<*>? = null
    /** When the ping runs: the delay before its first tick and the interval after it, in ms. */
    internal data class PingPlan(val firstDelay: Long, val every: Long)
    /** The plan of the ping [startPing] last set, or null once [stopPing] ran. Set with or without [autoPing]. */
    @Volatile internal var pingPlan: PingPlan? = null
        private set
    /** The ping interval: [PING_MS], or [FAST_PING_MS] while the Settings screen watches the round trip. */
    @Volatile private var pingMs = PING_MS
    /**
     * The ping path's copy of the socket that opened with the binding's auth, so a tick never takes the client's lock:
     * set beside `authOpenGeneration`, cleared by [resetRoundTrip] wherever `authedSocket()` stops returning it.
     */
    @Volatile private var authedPingSocket: WebSocket? = null
    /**
     * The current socket once its first frame, `device:auth` or `device:pair`, went out: [SocketEvents.onOpen] ran for
     * it. No tick, at any rate, sends to another socket, since the hub closes one whose first frame is anything else
     * (review WR-01). Cleared by [resetRoundTrip], beside [authedPingSocket].
     */
    @Volatile private var openedSocket: WebSocket? = null
    /**
     * Guards [inFlight] and [sentAt], the one timed ping (D-15), and every [onRoundTrip] call. The client's lock may be
     * held when it is taken, never the other way round, and it is never held together with [pingLock].
     */
    private val roundTripLock = Any()
    /** A timed ping waits for its `mcp:pong`. */
    private var inFlight = false
    /** When the timed ping was marked, on [clock], just before it was sent. */
    private var sentAt = 0L
    val backoffMs = listOf(2_000L, 4_000L, 8_000L, 16_000L, 30_000L)
    private val schedulerLazy = lazy {
        Executors.newSingleThreadScheduledExecutor { runnable ->
            Thread(runnable, "fsb-phone").apply { isDaemon = true }
        }
    }
    private val scheduler by schedulerLazy

    /** The retry and ping thread was never started, or has been stopped. */
    internal val schedulerStopped: Boolean get() = !schedulerLazy.isInitialized() || scheduler.isShutdown

    fun noteAction(id: String) {
        lastActionId = id
    }

    fun reconnectPlan(): List<String> {
        lastActionId = null
        return listOf("device:auth")
    }

    fun reconnectAuth(): AuthResult {
        val secret = store.readSecret() ?: return AuthResult(false)
        if (secret.isEmpty()) return AuthResult(false)
        val expires = store.readExpiresAt()
        if (expires != null && System.currentTimeMillis() > expires) return AuthResult(false)
        return AuthResult(true)
    }

    fun handle(raw: String, generation: Long = connectionGeneration, filtered: Boolean = true): HandleResult {
        val type = EnvelopeCodec.field(raw, "type") ?: ""
        val tool = EnvelopeCodec.field(raw, "tool")
        if (type == "mcp:ping") {
            return HandleResult(success = true, errorCode = null, payload = mapOf("pong" to true))
        }
        // Before the protected session, which would lock the phone on a second agent's call. A replayed call was asked
        // about when it arrived.
        if (filtered && lease.refuses(type, tool, EnvelopeCodec.field(raw, "agentId"), clock())) {
            return HandleResult(false, "phone_in_use")
        }
        // Before the own-screen check: the wake screen is FSB's own, and a call meanwhile is the
        // session's to answer.
        if (filtered) callFilter?.invoke(raw, type, generation, requestArrivedAt)?.let { return it }
        // As the extension's router does before its switch: whatever the frame's outcome.
        IconActivity.of(type, tool)?.let { form -> runCatching { onActivity(form) } }
        // Nothing was asked of the owner here, so the words say what is in the way instead of an approval.
        if (privateSurfaceVisible()) {
            // The control panel, once its owner has left it alone, lets go of a call that only leaves it.
            val own = if (OwnScreen.leaves(type, tool, EnvelopeCodec.field(raw, "key"))) ownScreen() else OwnScreen.CLOSED
            if (own != OwnScreen.LEAVABLE) {
                val words = if (own == OwnScreen.IN_USE) ResultWords.OWNER_IN_APP else privateSurfaceWords()
                return HandleResult(false, "confirmation_pending", ResultWords.fieldsOf(words))
            }
        }
        if (supervisor.selfDisabled) return HandleResult(false, "self_disabled")
        // The question about the phone itself carries no screen content, so it reads no
        // screen: the guard would read every window and can stop the agent and unpair.
        if (type == Diagnostics.TYPE) {
            return withSession(generation) { diagnosticsHandler?.invoke(raw) } ?: HandleResult(false, "not-ready")
        }
        // Before the guard, which never runs with the keyguard up: it would read the lock screen, and a notification on it
        // could stop the agent. With waking off a locked phone refuses the call here. A task may still end: that reads no
        // screen, and it closes the agent's session. With waking on the protected session has answered every call that
        // needs the screen by now, and the ones it let through read none of it (quick task 261223-4ut).
        val locked = lockedOut()
        if (locked != null && type != "mcp:task-status") return HandleResult(false, "locked", ResultWords.fieldsOf(locked))
        if (locked == null && !keyguardUp()) {
            val refused = screenGuard()
            // Nothing of a screen the check is unsure about reaches the agent, but it may leave it, list the apps and
            // end its task.
            if (refused != null && !(refused == SafetySupervisor.UNSURE && passesUnsure(type, tool, raw))) {
                return HandleResult(false, refused)
            }
        }
        withSession(generation) { phoneToolHandler?.invoke(raw) }?.let { return it }
        // There is no task runner on the phone: run_task, stop_task and get_task_status are among these.
        if (tool in SafetySupervisor.ABSENT_TOOLS) return HandleResult(false, "TOOL_ABSENT")
        if (type == "mcp:execute-action") return handleAction(raw, tool, generation)
        if (type == "mcp:get-page-snapshot" || type == "mcp:read-page" || type == "mcp:get-dom" || type == "mcp:capture-screenshot") {
            val guarded = guardRead(raw, type)
            if (guarded != null) return guarded
            if (type == "mcp:get-page-snapshot") {
                return snapshotProvider?.invoke() ?: HandleResult(success = false, errorCode = "not-ready")
            }
            return perceptionHandler?.invoke(raw) ?: HandleResult(success = false, errorCode = "not-ready")
        }
        if (type == "mcp:task-status" || type in ROUTED) {
            return perceptionHandler?.invoke(raw) ?: HandleResult(success = false, errorCode = "not-ready")
        }
        return HandleResult(success = false, errorCode = "not-ready")
    }

    /** The calls that pass a screen refused as [SafetySupervisor.UNSURE]: none of them reads or touches it. */
    private fun passesUnsure(type: String?, tool: String?, raw: String): Boolean =
        type == "mcp:get-tabs" || type == "mcp:task-status" || type == "mcp:execute-action" &&
            SafetySupervisor.leavesScreen(tool, EnvelopeCodec.field(raw, "key"), EnvelopeCodec.field(raw, "ref"))

    private fun handleAction(asked: String, tool: String?, generation: Long): HandleResult {
        val disconnected = HandleResult(false, "device_disconnected")
        val target = targetResolver(asked)
        target.refusal?.let { return it }
        val raw = target.raw
        val context = contextProvider(raw)
        val permission = withSession(generation) session@{
            supervisorSawActionBeforeResult = true
            val wasPending = supervisor.gate.refresh()
            val action = PhoneAction(
                tool = tool.orEmpty(),
                frameType = "mcp:execute-action",
                packageName = context.packageName,
                nodeLabel = context.nodeLabel,
                node = context.node,
                params = mapOf(
                    "confirmed" to EnvelopeCodec.field(raw, "confirmed"),
                    "text" to EnvelopeCodec.field(raw, "text"),
                    "key" to EnvelopeCodec.field(raw, "key"),
                    "locked" to context.locked,
                    "pairingLost" to context.pairingLost,
                ),
            )
            // A ref in Android's permission screen or package installer while that screen is not the app in front,
            // in split screen or a pop-up window: the approved run needs the screen in front, so its sheet could never
            // run. It is refused before any sheet opens. A locked phone and a lost pairing go on to decide, so the lock
            // is what the agent reads, and the lost pairing's stop still fires (review WR-01).
            if (!context.locked && !context.pairingLost && context.packageName != context.foreground &&
                supervisor.holdsForScreen(action)
            ) return@session HandleResult(false, "system_screen_not_in_front")
            val decision = supervisor.decide(action)
            if (decision.success) {
                lastActionId = EnvelopeCodec.field(raw, "id")
                HandleResult(true, null)
            } else if (decision.code == "confirmation_pending" && !wasPending) {
                onConfirmation?.invoke(raw)
                HandleResult(false, decision.code, hold = true)
            } else {
                if (decision.code != "confirmation_pending") refused(decision.code)
                HandleResult(false, decision.code)
            }
        } ?: return disconnected
        if (!permission.success) return permission
        val result = actionHandler?.invoke(raw, generation) ?: return HandleResult(false, "not-ready")
        return withSession(generation) {
            if (result.errorCode == "confirmation_pending" && supervisor.gate.isPending) {
                onConfirmation?.invoke(raw)
                HandleResult(false, result.errorCode, hold = true)
            } else result
        } ?: disconnected
    }

    private fun refused(code: String) {
        val waiting = refusalsAfterReply
        if (waiting != null) waiting += code else onRefusal?.invoke(code)
    }

    private fun guardRead(raw: String, type: String): HandleResult? {
        val context = contextProvider(raw)
        val decision = supervisor.decide(
            PhoneAction(
                tool = if (type == "mcp:capture-screenshot") "capture_screenshot" else "get_page_snapshot",
                frameType = type,
                packageName = context.packageName,
                params = mapOf("locked" to context.locked, "pairingLost" to context.pairingLost),
            ),
        )
        if (!decision.success) {
            refused(decision.code)
            return HandleResult(success = false, errorCode = decision.code)
        }
        return null
    }

    /**
     * Answers a call that was not answered when it arrived. [filtered] false is the protected session's own answer,
     * which skips [resultFilter]. True only when the socket took the answer.
     */
    @Synchronized
    fun sendResult(id: String, result: HandleResult, generation: Long = connectionGeneration, filtered: Boolean = true): Boolean {
        if (generation == LOCAL) {
            val taker = local ?: return false
            if (result.hold || (supervisor.selfDisabled && result.success)) return false
            taker(id, result)
            return true
        }
        if (dropped || generation != connectionGeneration) return false
        val answer = if (filtered) resultFilter?.invoke(id, result) ?: result else result
        if (answer.hold || (supervisor.selfDisabled && answer.success)) return false
        val open = socket ?: return false
        val json = resultJson(id, answer)
        val sent = open.send(json)
        if (sent) noteSent(id, answer, json)
        return sent
    }

    /** A result went out: the usage meter's hook, then the failure counts'. Neither can fail the call. */
    private fun noteSent(id: String, answer: HandleResult, json: String) {
        runCatching { onResultSent?.invoke(id, answer, json) }
        val was = synchronized(asked) { asked.remove(id) } ?: return
        runCatching { onAnswered?.invoke(was.type, was.tool, was.argKeys, answer, clock() - was.at) }
    }

    private fun noteAsked(type: String, text: String, arrivedAt: Long) {
        if (onAnswered == null) return
        runCatching {
            val frame = org.json.JSONObject(text)
            val id = EnvelopeCodec.field(text, "id") ?: return
            val payload = frame.optJSONObject("payload")
            val args = payload?.optJSONObject("params") ?: payload
            val keys = args?.keys()?.asSequence()?.toSet().orEmpty()
            val tool = payload?.opt("tool") as? String
            synchronized(asked) { asked[id] = Asked(type, tool, keys, arrivedAt) }
            onAsked?.invoke(type, tool)
        }
    }

    /**
     * Runs a frame the protected session held until the phone woke (quick task 261216-j18), as [accept] would have run
     * it, without asking [callFilter] again, and answers it through [sendResult]. Nothing runs when the socket it came
     * on has dropped or been replaced since, or when [wanted], asked inside the request lock, says the session no
     * longer waits for it: an interruption already answered it (review A-WR-01). A call that could no longer answer
     * inside the server's wait is refused as wake_expired instead of run (review A-IN-04). [filtered] true asks the
     * session after all: the owner unlocked the phone, so the call is as any other, and a phone they locked again
     * meanwhile is woken for it again.
     */
    fun replay(raw: String, generation: Long, arrivedAt: Long, filtered: Boolean = false, wanted: () -> Boolean = { true }) {
        val type = EnvelopeCodec.field(raw, "type") ?: return
        val refusals = mutableListOf<String>()
        val result = serializeRequest {
            if (generation != connectionGeneration || terminated || dropped || !wanted()) return@serializeRequest null
            // Held up behind other frames past the server's wait: the agent was or is about to be told the call
            // timed out, and its retry would open the app or run the action a second time.
            if (HeldStart.lateToRun(arrivedAt, clock(), raw)) return@serializeRequest HandleResult(false, "wake_expired")
            requestArrivedAt = arrivedAt
            refusalsAfterReply = refusals
            try {
                route(type, raw, generation, filtered)
            } finally {
                refusalsAfterReply = null
            }
        }
        try {
            if (result == null || result.hold) return
            val id = EnvelopeCodec.field(raw, "id") ?: return
            sendResult(id, result, generation)
        } finally {
            refusals.forEach { code -> onRefusal?.invoke(code) }
        }
    }

    /**
     * Sends a frame of the phone's own, the protected session's `device:interruption`, on the socket that opened
     * with the binding's auth. False before that socket opened, after it dropped or was replaced, after [shutDown],
     * on a pairing socket, and when the socket refused it.
     */
    @Synchronized
    fun sendFrame(json: String): Boolean {
        return authedSocket()?.send(json) == true
    }

    /** The live socket that opened with the binding's auth, or null: none, a pairing one, one dropped or shut down. */
    private fun authedSocket(): WebSocket? =
        if (terminated || dropped || authOpenGeneration != connectionGeneration) null else socket

    /** Returns null when the dial is a Wi-Fi address and there is no fingerprint to pin. */
    fun openPair(token: String): WebSocket? {
        val frame = pairFrame(token)
        val dial = pendingDial
        return connect(dial, origin = null, firstFrame = frame.json, pin = pinFor(dial, pendingFingerprint), pairingPurpose = sessionPurpose)
    }

    /**
     * Returns null when the stored dial is a Wi-Fi address and its fingerprint is missing,
     * and when the stored binding is one this build does not dial. That binding is deleted.
     * With [found], that address is dialled in place of the stored one, and is stored only once it has answered with
     * the pinned certificate ([signedInOverWifi]).
     */
    fun openAuth(deviceId: String, secret: String, found: String? = null): WebSocket? {
        if (store.forgetDisallowed()) return null
        val frame = authFrame(deviceId, secret, deviceName())
        val saved = activeDial()
        // [found] is where the network said the computer is now (lookForComputer). It stands in for the saved address
        // of a Wi-Fi binding only, and only when it is a Wi-Fi address itself. The pin below is the same either way.
        val dial = found?.takeIf { PairingPayload.lanHost(saved) != null && PairingPayload.lanHost(it) != null } ?: saved
        return connect(dial, origin = frame.origin, firstFrame = frame.json, pin = pinFor(dial, store.readFingerprint()))
    }

    private fun activeDial(): String = store.readDial() ?: pendingDial

    /** Only a Wi-Fi dial is pinned. The cable dials loopback, which has no TLS. */
    private fun pinFor(dial: String, fingerprint: String?): String? {
        return if (PairingPayload.lanHost(dial) != null) fingerprint.orEmpty() else null
    }

    @Synchronized
    private fun connect(
        url: String,
        origin: String?,
        firstFrame: String,
        pin: String?,
        pairingPurpose: String? = null,
    ): WebSocket? {
        // A stopped client dials nothing: its retry and ping thread is gone.
        if (terminated) return null
        if (pin != null && !PairingPayload.fingerprintAllowed(pin)) {
            // A Wi-Fi address with no fingerprint has nothing to prove the computer's identity.
            if (pairingPurpose != null && !terminated) onPairFailed()
            return null
        }
        stopPing()
        reconnectTask?.cancel(false)
        // Another terminal may answer this time, and its agents name themselves.
        synchronized(agentClients) { agentClients.clear() }
        if (socket != null && !dropped) endSession()
        if (pairingPurpose != null) failedReconnects = 0
        connectionGeneration += 1
        // A new socket forgets the ping the last one had in flight (D-15).
        resetRoundTrip()
        val generation = connectionGeneration
        pairingGeneration = if (pairingPurpose != null) generation else -1L
        val previous = socket
        val events = object : SocketEvents {
            override fun onOpen(webSocket: WebSocket) {
                withSession(generation) {
                    if (webSocket !== socket) return@withSession
                    // Its first frame is on the wire, so a ping may follow it now, and never before (review WR-01).
                    openedSocket = webSocket
                    if (pairingPurpose == null) {
                        failedReconnects = 0
                        authOpenGeneration = generation
                        authedPingSocket = webSocket
                        onAuthSocketOpened()
                        // At the rate current now, whatever it was at the dial: at once while watched (D-15).
                        stopPing()
                        startPing(webSocket, if (pingMs < PING_MS) 0 else pingMs)
                        if (pin != null) signedInOverWifi(webSocket, url)
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (webSocket === socket && !terminated) accept(webSocket, text, url, pin, pairingPurpose, generation)
            }

            override fun onClosed(webSocket: WebSocket, code: Int?, reason: String?) {
                synchronized(this@BridgeClient) {
                    if (webSocket !== socket || terminated || dropped) return
                    endSession()
                    // A pairing socket that is still current never received device:paired. The computer's own refusal
                    // says the code will not pair; anything else is a computer that did not answer it (review IN-54).
                    if (pairingPurpose != null) {
                        if (code == PAIR_REFUSED) onPairRefused() else onPairFailed()
                    } else if (authOpenGeneration == generation && code == BINDING_ENDED_CODE &&
                        reason == BINDING_ENDED_REASON
                    ) {
                        // The computer ended this socket's binding: it is not dialled again (review VG-01).
                        bindingEnded()
                        return
                    }
                    scheduleReconnect()
                }
            }
        }
        val opened = sockets.open(url, origin, firstFrame, events, pin)
        socket = opened
        previous?.close(1000, "replaced")
        dropped = false
        backoffIndex = 0
        startPing(opened)
        return opened
    }

    private fun accept(
        webSocket: WebSocket,
        text: String,
        dial: String,
        pin: String?,
        pairingPurpose: String?,
        generation: Long,
    ) {
        val arrivedAt = clock()
        val type = EnvelopeCodec.field(text, "type") ?: return
        if (type == "device:paired") {
            if (pairingPurpose == null) return
            val deviceId = EnvelopeCodec.field(text, "deviceId") ?: return
            val secret = EnvelopeCodec.field(text, "secret") ?: return
            val expires = EnvelopeCodec.field(text, "expiresAt")?.toLongOrNull() ?: return
            withSession(generation) {
                // Read: the pairing is over, and there is nothing left for cancelPair to withdraw.
                pairingGeneration = -1L
                store.write(secret, deviceId, expires, dial, pairingPurpose, pin.orEmpty())
                sessionPurpose = pairingPurpose
                onPaired()
                openAuth(deviceId, secret)
            }
            return
        }
        if (type == LAN_NAME_FRAME) {
            // The computer's answer to this socket's own question (signedInOverWifi). It is kept for a Wi-Fi binding
            // only, and only when it is a name: TokenStore.writeHost refuses anything else. It goes no further.
            if (pairingPurpose == null && pin != null) {
                val name = EnvelopeCodec.field(text, "name")
                if (name != null) withSession(generation) { if (webSocket === socket) store.writeHost(name) }
            }
            return
        }
        if (type == "mcp:pong" && pairingPurpose == null) {
            // The first pong after the timed ping is its answer, however long it took; a pong nobody waits for is
            // ignored (D-15). It goes no further than the return below, as before. The answer is published inside the
            // lock a reset publishes its null in, and only while this socket is still the connection, so a reset on
            // another thread is never followed by this socket's late answer (review IN-03).
            synchronized(roundTripLock) {
                if (inFlight && generation == connectionGeneration) {
                    inFlight = false
                    val ms = clock() - sentAt
                    runCatching { onRoundTrip(ms) }
                }
            }
        }
        if (pairingPurpose != null || type == "mcp:pong") return
        val metered = type.startsWith("mcp:") && type != "mcp:ping"
        if (metered) {
            runCatching { onInbound?.invoke(EnvelopeCodec.field(text, "id"), type, text.length, clientOf(text)) }
            noteAsked(type, text, arrivedAt)
        }
        val refusals = mutableListOf<String>()
        val result = serializeRequest {
            if (webSocket !== socket || terminated || dropped) return@serializeRequest null
            requestArrivedAt = arrivedAt
            refusalsAfterReply = refusals
            try {
                route(type, text, generation, filtered = true)
            } finally {
                refusalsAfterReply = null
            }
        }
        try {
            if (result == null || result.hold || webSocket !== socket || dropped) return
            val id = EnvelopeCodec.field(text, "id") ?: return
            val answer = resultFilter?.invoke(id, result) ?: result
            if (answer.hold || (supervisor.selfDisabled && answer.success)) return
            val json = resultJson(id, answer)
            if (webSocket.send(json) && metered) noteSent(id, answer, json)
        } finally {
            refusals.forEach { code -> onRefusal?.invoke(code) }
        }
    }

    /**
     * The voice autopilot goes on, as [agent] (Phase 14): it holds the phone until [releaseLocal], and the terminals'
     * agents wait. False when the client was stopped, or while one of them has the phone or waits for the owner.
     */
    fun holdLocal(agent: String): Boolean = !terminated && !supervisor.gate.isPending && lease.pin(agent, clock())

    /** The voice autopilot is off. */
    fun releaseLocal() = lease.unpin()

    /**
     * A task of the voice autopilot begins. [answered] gets the answers of its calls that waited for the owner. False
     * when the autopilot does not hold the phone, or its last task has not let go yet.
     */
    fun openLocal(answered: (id: String, result: HandleResult) -> Unit): Boolean = serializeRequest {
        if (terminated || localOpen || !lease.pinned) return@serializeRequest false
        local = answered
        true
    }

    /** The task is over. Nothing it still waits for is answered. */
    fun closeLocal() = serializeRequest { local = null }

    /**
     * One call of the autopilot's, handled as a terminal's is, by the same routing and under the same lock. Null when
     * its task is over. It is asked neither who holds the phone, which is the autopilot itself, nor the protected
     * session: the autopilot works only on a phone its owner has unlocked, and never wakes or unlocks one.
     */
    fun runLocal(raw: String): HandleResult? {
        val type = EnvelopeCodec.field(raw, "type") ?: return null
        val refusals = mutableListOf<String>()
        val result = serializeRequest {
            if (!linkUp(LOCAL)) return@serializeRequest null
            if (type != "mcp:task-status" && keyguardUp()) return@serializeRequest HandleResult(false, "locked")
            requestArrivedAt = clock()
            refusalsAfterReply = refusals
            try {
                route(type, raw, LOCAL, filtered = false)
            } finally {
                refusalsAfterReply = null
            }
        }
        refusals.forEach { code -> onRefusal?.invoke(code) }
        return result
    }

    /** How a frame is handled, the one routing [accept], [replay] and [runLocal] share so that they cannot drift. */
    private fun route(type: String, text: String, generation: Long, filtered: Boolean): HandleResult? = when (type) {
        "mcp:execute-action", "mcp:capture-screenshot" -> handle(text, generation, filtered)
        else -> withSession(generation) { handle(text, generation, filtered) }
    }

    /**
     * The client the hub named on a frame, read at the top level only: `payload.params` is the agent's own text.
     * Without one, the visual-session sidecar's client, which the server allowlists. Only an action carries that, so a
     * read counts as the client its agent last named on this socket, as `resolveMcpClientLabel` of FSB's
     * `extension/ws/mcp-tool-dispatcher.js` has it. Null when the agent named none, or the frame names no agent.
     */
    private fun clientOf(text: String): String? = runCatching {
        val stamped = (org.json.JSONObject(text).opt("client") as? String)?.trim()?.takeIf { it.isNotEmpty() }
        val named = stamped?.take(VisualCall.MAX_CLIENT) ?: VisualCall.of(text)?.client
        val agent = EnvelopeCodec.field(text, "agentId") ?: return@runCatching named
        synchronized(agentClients) {
            if (named == null) agentClients[agent] else named.also { agentClients[agent] = it }
        }
    }.getOrNull()

    /**
     * Pings [webSocket] every [pingMs], the first after [initialDelay]. Any task it replaces is cancelled first, so a
     * [restartPing] landing between a caller's [stopPing] and this call cannot leave a periodic task nothing cancels.
     * Every read and write of [pingTask] goes through this and [stopPing].
     */
    private fun startPing(webSocket: WebSocket, initialDelay: Long = pingMs) {
        synchronized(pingLock) {
            pingTask?.cancel(false)
            pingTask = null
            val every = pingMs
            pingPlan = PingPlan(initialDelay, every)
            if (autoPing) {
                pingTask = scheduler.scheduleAtFixedRate({ tick(webSocket) }, initialDelay, every, TimeUnit.MILLISECONDS)
            }
        }
    }

    private fun stopPing() {
        synchronized(pingLock) {
            pingTask?.cancel(false)
            pingTask = null
            pingPlan = null
        }
    }

    /**
     * One ping, on the fsb-phone thread (or a test's, through [pingNow]). It never takes the client's lock: the hub
     * drops a phone after 90 s without an `mcp:ping`, and that lock is held for the length of a phone tool call.
     * No tick, at any rate, goes to a socket still in its handshake: OkHttp would put the ping on the wire ahead of
     * the first frame, and the hub closes the socket (review WR-01). A fast tick goes only to the authenticated socket,
     * never a pairing one (Pitfall 1), and sends nothing while the timed ping waits. A slow tick always sends, so the
     * hub's liveness never changes; while a timed ping waits, it goes untimed. The ping is marked before the send, so a
     * pong that arrives while the send returns still answers it.
     */
    private fun tick(webSocket: WebSocket) {
        if (webSocket !== openedSocket) return
        val fast = pingMs < PING_MS
        val authed = webSocket === authedPingSocket
        if (fast) {
            if (!authed) return
        } else if (webSocket !== socket) {
            return
        }
        var marked = false
        var markedAt = 0L
        if (authed) {
            synchronized(roundTripLock) {
                val now = clock()
                // A ping unanswered after PING_MS counts as lost, and the next one is timed instead.
                val waiting = inFlight && now - sentAt < PING_MS
                if (fast && waiting) return
                if (!waiting) {
                    inFlight = true
                    sentAt = now
                    marked = true
                    markedAt = now
                }
            }
        }
        val frame = EnvelopeCodec.encode(
            "ping-${System.currentTimeMillis()}",
            "mcp:ping",
            """{"ts":${System.currentTimeMillis()}}""",
        )
        val sent = try {
            webSocket.send(frame)
        } catch (_: Exception) {
            webSocket.cancel()
            false
        }
        if (marked && !sent) {
            // Nothing went out, so nothing is waiting; unless a pong already took this one.
            synchronized(roundTripLock) { if (inFlight && sentAt == markedAt) inFlight = false }
        }
    }

    /** Runs a tick for the current socket on the calling thread, with the scheduled tick's rules. For tests. */
    internal fun pingNow() {
        val current = synchronized(this) { socket } ?: return
        tick(current)
    }

    /**
     * Pings every [ms] from now on: [FAST_PING_MS] while a screen watches the round trip, [PING_MS] otherwise. Called
     * on the main thread, so it never takes the client's lock: it stores the interval and posts the restart to the
     * fsb-phone thread. A client that never dialled has no ping to restart, and its next handshake reads the interval.
     */
    fun pingEvery(ms: Long) {
        pingMs = ms
        if (!schedulerLazy.isInitialized() || scheduler.isShutdown) return
        // A stop racing the check rejects the job, and there is then nothing to restart.
        runCatching { scheduler.execute { restartPing() } }
    }

    /**
     * On the fsb-phone thread: restarts the authenticated socket's ping at the interval current when it runs, at once
     * when fast. A socket still in its handshake, or a pairing one, is put on the current interval a full one away, so
     * the fast task scheduled at its dial does not go on once the watch ends (review WR-01). It takes no client lock.
     * Reading the sockets inside [pingLock] lets a [connect] that replaced them win: its own [startPing] cancels
     * whatever this scheduled.
     */
    private fun restartPing() {
        synchronized(pingLock) {
            val authed = authedPingSocket
            if (authed != null) {
                stopPing()
                startPing(authed, if (pingMs < PING_MS) 0 else pingMs)
                return
            }
            val current = socket ?: return
            if (dropped || terminated) return
            stopPing()
            startPing(current, pingMs)
        }
    }

    /**
     * Forgets the ping in flight, the authenticated copy and the opened socket, and tells [onRoundTrip] null (D-15).
     * Called wherever `authedSocket()` stops returning a socket: a new connection, a drop, an unbind and a stop.
     */
    private fun resetRoundTrip() {
        authedPingSocket = null
        openedSocket = null
        synchronized(roundTripLock) {
            inFlight = false
            runCatching { onRoundTrip(null) }
        }
    }

    /**
     * The computer ended the binding whose open socket has just closed (review VG-01). Its session has ended, as at any
     * close. Unlike [scheduleReconnect], nothing is retried, and the binding does not wait for the Reconnect button
     * either. Nothing is sent, as the socket is closed. [onBindingEnded] then lets the service unpair.
     */
    private fun bindingEnded() {
        stopPing()
        reconnectTask?.cancel(false)
        reconnectTask = null
        backoffIndex = 0
        failedReconnects = 0
        onBindingEnded()
    }

    private fun scheduleReconnect() {
        dropped = true
        resetRoundTrip()
        stopPing()
        if (!autoReconnect()) {
            // Reconnect automatically is off: nothing is retried, and a skipped retry is neither counted toward a
            // stall nor reported as unreachable. Only a stored binding has anything to wait for.
            reconnectTask?.cancel(false)
            reconnectTask = null
            if (reconnectAuth().ok) runCatching { onReconnectSkipped() }
            return
        }
        failedReconnects += 1
        if (failedReconnects == STALLED_AFTER && reconnectAuth().ok) onReconnectStalled()
        val delay = backoffMs[backoffIndex.coerceAtMost(backoffMs.lastIndex)]
        backoffIndex = (backoffIndex + 1).coerceAtMost(backoffMs.lastIndex)
        reconnectPlan()
        val generation = connectionGeneration
        reconnectTask = scheduler.schedule({
            // Before the lock is taken: the search waits on the network, and a frame must not wait for it.
            val found = if (generation == connectionGeneration && !terminated) lookForComputer(asked = false) else null
            synchronized(this) {
                if (generation != connectionGeneration || terminated || !reconnectAuth().ok) return@schedule
                // Turned off while this retry waited: the binding waits for the Reconnect button instead (review
                // A-IN-05). cancelRetry usually got here first; the hook is safe to run twice.
                if (!autoReconnect()) {
                    runCatching { onReconnectSkipped() }
                    return@schedule
                }
                val deviceId = store.readDeviceId() ?: return@schedule
                val secret = store.readSecret() ?: return@schedule
                // After a failed pairing the stored binding is the one being resumed.
                store.readPurpose()?.let { sessionPurpose = it }
                openAuth(deviceId, secret, found)
            }
        }, delay, TimeUnit.MILLISECONDS)
    }

    /**
     * Asks the network where a Wi-Fi binding's computer is now, and returns the dial to try in place of the saved one.
     * Null, and the saved address is dialled as before, when:
     *
     *  - nothing can ask ([finder] is null), the binding is over the cable, or the computer never said its name;
     *  - Reconnect automatically is off and the owner did not ask ([asked]);
     *  - the phone is on no local network;
     *  - nothing answered, or the answer is the saved address.
     *
     * The network is asked only as often as [FindSchedule] allows. Between two questions, what it said last is tried
     * again at every other dial, for as long as the phone stays on the same networks: the computer's system answers
     * for its name as soon as the computer is on the network, which can be minutes before an agent is started there
     * and the server listens. The saved address takes the dials in between, so an answer that was wrong never keeps
     * the phone from the address it knows.
     *
     * It reads the stored binding and nothing of the client's sockets, and it may wait on the network for a couple
     * of seconds, so it is never called with the client's lock held. It never throws.
     */
    internal fun lookForComputer(asked: Boolean): String? = runCatching {
        val look = finder ?: return null
        if (!asked && !autoReconnect()) return null
        if (store.readPurpose() != PairingPayload.LAN) return null
        val saved = store.readDial() ?: return null
        val port = PairingPayload.lanPort(saved) ?: return null
        val name = store.readHost() ?: return null
        val here = look.networks()
        if (!findSchedule.due(here)) {
            return synchronized(findSchedule) {
                val known = told?.takeIf { it.first == here && it.second != saved }
                if (known == null) told = null
                toldTurn = !toldTurn
                if (toldTurn) null else known?.second
            }
        }
        val addresses = look.find(name)
        // The computer is where it was, so there is nothing to try in its place.
        val there = if (PairingPayload.lanHost(saved) in addresses) null
        else addresses.firstNotNullOfOrNull { PairingPayload.lanDial(it, port) }
        synchronized(findSchedule) {
            // No answer at all leaves what an earlier one said: a question is easily lost.
            if (addresses.isNotEmpty()) told = there?.let { here to it }
            toldTurn = false
        }
        there
    }.getOrNull()

    /**
     * A sign-in socket over Wi-Fi opened at [dial], so the computer there showed the pinned certificate. Called with
     * the client's lock held, by the socket that is the connection.
     *
     *  - The computer was reached, so the next time it is away it is looked for as at first.
     *  - When [dial] is not the saved address, the network found it ([lookForComputer]): it is saved, and it is what
     *    is dialled from now on. A found address that did not answer, or answered with another certificate, never
     *    gets here and is never saved.
     *  - The computer is asked what it is called on the network, for the next time its address changes. A server
     *    from before this drops the question, and the phone then goes on as it did before.
     */
    private fun signedInOverWifi(webSocket: WebSocket, dial: String) {
        findSchedule.reset()
        synchronized(findSchedule) { told = null }
        if (dial != store.readDial() && store.writeDial(dial)) runCatching { onDialMoved() }
        webSocket.send(EnvelopeCodec.encode("lan-name", LAN_NAME_FRAME, "{}"))
    }

    /**
     * The owner opened FSB while the computer was away: it is looked for as at first, at the next dial. Nothing is
     * dialled or asked here.
     */
    fun lookAgain() = findSchedule.reset()

    internal fun <T> serializeRequest(block: () -> T): T = synchronized(incomingFrames, block)

    @Synchronized
    internal fun <T> withSession(generation: Long, block: () -> T): T? {
        if (!linkUp(generation)) return null
        return block()
    }

    private fun endSession() {
        dropped = true
        resetRoundTrip()
        lease.clear()
        onDisconnected()
    }

    /**
     * Reconnect automatically was turned off in Settings: a retry already waiting is cancelled, and a dropped binding
     * waits for the Reconnect button at once, as after a skipped retry (review A-IN-05). A live socket is left alone.
     */
    @Synchronized
    fun cancelRetry() {
        if (!reconnectScheduled) return
        reconnectTask?.cancel(false)
        reconnectTask = null
        if (dropped && !terminated && reconnectAuth().ok) runCatching { onReconnectSkipped() }
    }

    /**
     * Dials the stored binding once, as the Reconnect button asks. False after [shutDown], while a socket is live, or
     * when there is no binding to dial: no secret, an expired one, or no device id. The owner's dial counts toward a
     * stall from the start, so [onReconnectStalled] is called again when this one and the next ones fail too.
     *
     * The owner asked, so a Wi-Fi binding's computer is looked for on the network first, as at the first dial after a
     * drop and whatever Reconnect automatically says ([lookForComputer]). That waits on the network, so it comes
     * before the client's lock is taken, and only when there is something to dial.
     */
    fun reconnectNow(): Boolean {
        if (terminated || (socket != null && !dropped) || !reconnectAuth().ok) return false
        findSchedule.reset()
        return redial(lookForComputer(asked = true))
    }

    /** [reconnectNow] without the search: [found] is where the network said the computer is, or null. */
    @Synchronized
    private fun redial(found: String?): Boolean {
        if (terminated || (socket != null && !dropped) || !reconnectAuth().ok) return false
        val deviceId = store.readDeviceId() ?: return false
        val secret = store.readSecret() ?: return false
        store.readPurpose()?.let { sessionPurpose = it }
        failedReconnects = 0
        return openAuth(deviceId, secret, found) != null
    }

    /**
     * Withdraws the pairing still in flight, as Don't pair asks (review CR-51, D-24): only the socket [openPair] opened,
     * before its device:paired was read. [unbind] moves the generation on, so a device:paired that lands later is not
     * read and writes nothing (the A-IN-01 fence), and nothing is sent, as a pairing socket has no binding's auth. A
     * binding stored before the pairing, whose socket the pairing ended, dials again through [reconnectNow]. False, and
     * nothing is touched, when there is no such pairing: none was opened, it closed, its device:paired was read, or the
     * client was stopped.
     */
    @Synchronized
    fun cancelPair(): Boolean {
        if (terminated || dropped || pairingGeneration != connectionGeneration) return false
        pairingGeneration = -1L
        unbind()
        // Without the search [reconnectNow] makes: the lock is held here, and nothing changed where the computer is.
        redial(null)
        return true
    }

    /**
     * Ends the binding's socket and keeps the client usable for the next pairing. Unlike shutDown, nothing here is
     * terminal: the scheduler stays, and a later [openPair] or [openAuth] opens a new socket. A live session ends
     * once, through [onDisconnected], and the old socket's close schedules no retry. The server is told the pairing is
     * over just before the close, so its agent asks to pair again instead of waiting for this phone.
     */
    @Synchronized
    fun unbind() {
        if (terminated) return
        val leaving = authedSocket()
        reconnectTask?.cancel(false)
        reconnectTask = null
        stopPing()
        if (socket != null && !dropped) endSession()
        dropped = true
        connectionGeneration += 1
        resetRoundTrip()
        val old = socket
        socket = null
        leaving?.send(PairingEnd.OWNER_UNPAIRED.frameJson(System.currentTimeMillis()))
        old?.close(1000, "unpaired")
        backoffIndex = 0
        failedReconnects = 0
    }

    /**
     * Stops the client for good. With an [end], the live socket is given it as its last frame and then closed, which
     * lets that frame and the answers before it leave. Neither call waits, and nothing that arrives after this is
     * read. Without one, or when the socket does not take the frame, the socket is cut off at once.
     */
    @Synchronized
    fun shutDown(end: PairingEnd? = null) {
        if (terminated) return
        val told = end?.let { authedSocket() }
        terminated = true
        resetRoundTrip()
        if (socket != null && !dropped) endSession()
        dropped = true
        reconnectTask?.cancel(false)
        stopPing()
        socket?.let {
            socket = null
            if (end != null && told?.send(end.frameJson(System.currentTimeMillis())) == true) it.close(1000, "stopped") else it.cancel()
        }
        // Also with no socket, as after an Unpair: the thread would otherwise outlive the service (review A-IN-03).
        if (schedulerLazy.isInitialized()) scheduler.shutdownNow()
    }

    companion object {
        /** The generation of the autopilot's calls, which come on no socket. */
        const val LOCAL = -2L
        const val PING_MS = 25_000L
        /** The ping interval while a screen watches the round trip (D-15). OkHttp's own pingInterval stays [PING_MS]. */
        const val FAST_PING_MS = 2_000L
        const val STALLED_AFTER = 5
        /**
         * The phone's question to the computer over Wi-Fi, and the computer's answer: what the computer is called on
         * the local network (mcp/src/phone/lan-name.ts `LAN_NAME_FRAME`).
         */
        const val LAN_NAME_FRAME = "device:lan-name"
        /**
         * The computer's close code for a pairing it refused, "Pairing token rejected", on the hub and on the Wi-Fi
         * listener alike (mcp/src/bridge.ts `_closeDeviceUnauthenticated`, lan-listener.ts `_reject`).
         */
        const val PAIR_REFUSED = 1008
        /**
         * The computer's close of a phone whose binding it no longer holds: removed by `pair --phone --forget`, or run
         * out, and found at its next send to the phone (mcp/src/bridge.ts `_closeUnpairedPhone`, from
         * `_preparePhoneSend`). A secret the computer does not take is closed with the same code and "authentication
         * failed", so only [BINDING_ENDED_REASON], on the binding's own open socket, says the binding has ended (review
         * VG-01).
         */
        const val BINDING_ENDED_CODE = 1008
        /** The reason that comes with [BINDING_ENDED_CODE] when the computer ended the binding, word for word. */
        const val BINDING_ENDED_REASON = "Pairing ended"
        private const val MAX_ASKED = 256
        private const val MAX_AGENT_CLIENTS = 64
        private val ROUTED = setOf(
            "mcp:read-page",
            "mcp:get-dom",
            "mcp:get-tabs",
            "mcp:capture-screenshot",
            "mcp:get-page-snapshot",
            "mcp:go-back",
            "mcp:start-visual-session",
            "mcp:end-visual-session",
        )

        fun pairFrame(token: String): Outbound {
            return Outbound(
                type = "device:pair",
                json = EnvelopeCodec.encode("pair", "device:pair", """{"token":"$token"}"""),
                origin = null,
            )
        }

        /** [name] is what the computer lists this phone as, also while it is away. A server from before it reads past it. */
        fun authFrame(deviceId: String, secret: String, name: String? = null): Outbound {
            val called = if (name.isNullOrEmpty()) "" else ",\"name\":\"${EnvelopeCodec.escape(name)}\""
            return Outbound(
                type = "device:auth",
                json = EnvelopeCodec.encode(
                    "auth",
                    "device:auth",
                    """{"secret":"$secret","origin":"fsb-device://$deviceId"$called}""",
                ),
                origin = "fsb-device://$deviceId",
            )
        }

        /**
         * The result frame. A refusal also carries `error` and `recoveryHint` from [ResultWords], since the server
         * knows almost none of the phone's codes and prints a generic "page state" refusal for the rest. Words the
         * result already has are kept.
         */
        fun resultJson(id: String, result: HandleResult): String {
            val fields = LinkedHashMap(result.payload)
            if (!result.success) {
                for ((key, value) in ResultWords.fields(result.errorCode)) if (fields[key] == null) fields[key] = value
            }
            val payload = buildString {
                append("{\"success\":").append(result.success)
                result.errorCode?.let { append(",\"errorCode\":\"").append(EnvelopeCodec.escape(it)).append('"') }
                for ((key, value) in fields) {
                    if (value == null) continue
                    append(",\"").append(EnvelopeCodec.escape(key)).append("\":")
                    append(jsonValue(value))
                }
                append('}')
            }
            return EnvelopeCodec.encode(id, "mcp:result", payload)
        }

        private fun jsonValue(value: Any?): String {
            return when (value) {
                null -> "null"
                is Boolean -> value.toString()
                is Number -> value.toString()
                is String -> "\"${EnvelopeCodec.escape(value)}\""
                is Map<*, *> -> value.entries.joinToString(prefix = "{", postfix = "}") { (key, entry) ->
                    "\"${EnvelopeCodec.escape(key.toString())}\":${jsonValue(entry)}"
                }
                is List<*> -> value.joinToString(prefix = "[", postfix = "]") { jsonValue(it) }
                else -> "\"${EnvelopeCodec.escape(value.toString())}\""
            }
        }
    }
}

class Outbound(val type: String, val json: String, val origin: String?) {
    val originPresent: Boolean = origin != null
}

class AuthResult(val ok: Boolean)

class HandleResult(
    val success: Boolean,
    val errorCode: String?,
    val payload: Map<String, Any?> = emptyMap(),
    val hold: Boolean = false,
)

interface SocketEvents {
    fun onOpen(webSocket: WebSocket) {}
    fun onMessage(webSocket: WebSocket, text: String)

    /** The socket closed with the computer's [code] and [reason], or failed with neither, as when nothing answered. */
    fun onClosed(webSocket: WebSocket, code: Int? = null, reason: String? = null)
}

interface DeviceSocket {
    /** [pin] is the certificate fingerprint a Wi-Fi server must present. Null means no pinning. */
    fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String? = null): WebSocket
}

class OkHttpDeviceSocket : DeviceSocket {
    private val client = OkHttpClient.Builder()
        .pingInterval(BridgeClient.PING_MS, TimeUnit.MILLISECONDS)
        .build()
    private var pinned: Pair<String, OkHttpClient>? = null

    @Synchronized
    private fun clientFor(pin: String?): OkHttpClient {
        if (pin == null) return client
        pinned?.takeIf { it.first == pin }?.let { return it.second }
        return PinnedTls.client(client, pin).also { pinned = pin to it }
    }

    override fun open(url: String, origin: String?, firstFrame: String, events: SocketEvents, pin: String?): WebSocket {
        val request = Request.Builder().url(url).apply {
            if (origin != null) header("Origin", origin)
        }.build()
        return clientFor(pin).newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (webSocket.send(firstFrame)) events.onOpen(webSocket)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                events.onMessage(webSocket, text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                events.onClosed(webSocket, code, reason)
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                events.onClosed(webSocket, code, reason)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                events.onClosed(webSocket, null, null)
            }
        })
    }
}
