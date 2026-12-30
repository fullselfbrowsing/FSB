package com.fullselfbrowsing.phone.session

import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult

/** Where a protected session is (quick task 261216-j18, D-03). [STOPPED] is the agent's stop, after which nothing wakes. */
internal enum class State {
    IDLE, WAKING, AWAITING_AUTHENTICATION, ACTIVE, RELOCKING, INTERRUPTED, STOPPED;

    /** From the wake to the phone locked again: FSB has the phone for an agent. */
    val live: Boolean get() = this == WAKING || this == AWAITING_AUTHENTICATION || this == ACTIVE || this == RELOCKING
}

/** What Android says about the screen and the lock. Each read is a cheap platform call. */
internal interface Device {
    fun interactive(): Boolean
    fun keyguardLocked(): Boolean
    fun deviceSecure(): Boolean
    fun deviceLocked(): Boolean
}

/** What the session does on the phone: the wake screen, the refs, the touch-to-lock layer and the lock. */
internal interface Platform {
    fun startWake()
    fun finishWake()
    fun clearRefs()

    /** False when the layer could not be put on the screen. */
    fun showLayer(): Boolean

    /** Takes the layer down once the display is dark, or a moment later if it never is: the app never shows on the way. */
    fun hideLayer()
    fun requestLock()

    /** Stops whatever the agent's call is doing on the screen, a gesture included. */
    fun cancelInFlight()
}

/** A call held while the phone wakes, run again once it is unlocked. [arrivedAt] is on the bridge's clock. */
internal data class HeldCall(
    val id: String,
    val raw: String,
    val type: String,
    val tool: String?,
    val generation: Long,
    val arrivedAt: Long,
    val agent: String,
    val run: String?,
)

/** Where the controller's answers go: the bridge. */
internal interface Outlet {
    /** The controller's own answer to [id], not passed through the result filter. True when the socket took it. */
    fun answer(id: String, generation: Long, result: HandleResult): Boolean

    /**
     * Runs [call] again now that the phone is unlocked, only while [wanted] is true: an interruption between the
     * unlock and the run has answered the call already, and the call must then not run at all (review A-WR-01).
     */
    fun replay(call: HeldCall, wanted: () -> Boolean)

    /** Runs [call] as if it had just arrived, on a phone its owner unlocked: it is no session's, and [before] sees it. */
    fun rerun(call: HeldCall)
    fun sendFrame(json: String): Boolean
}

/** FSB woke the phone and owes it a confirmed lock: the agent, connection and recording run it woke it for. */
internal data class Owed(val agent: String, val generation: Long, val run: String?, val startedAt: Long)

/** The persisted records. Every write is synchronous and says whether it landed. */
internal interface Ledger {
    fun owe(owed: Owed): Boolean
    fun owed(): Owed?
    fun settle(): Boolean
    fun keep(end: SessionEnd): Boolean
    fun kept(): SessionEnd?
    fun release(): Boolean
}

/** Runs [task] after [delayMs] on the session's own thread. Returns a cancel. */
internal fun interface Scheduler {
    fun post(delayMs: Long, task: () -> Unit): () -> Unit
}

/** The protected session as the service and the bridge see it. */
internal interface ProtectedSession {
    val state: State

    /** Whether FSB may wake this phone now ([WakeReady.On]). It may ask the Keystore, so ask it of a locked phone only. */
    val enabled: Boolean
    val active: Boolean

    /**
     * True while nothing may be recorded: the wake, the unlock, the relock, or an interruption (D-06). An interrupted
     * phone may be unlocked in the owner's hands, a lock that was not confirmed included.
     */
    val recordingBlocked: Boolean

    /** True while the screen may hold a lock screen or belongs to no agent call. */
    fun screenUnsafe(): Boolean

    /** The bridge's call filter: an answer, a hold, or null to pass. */
    fun before(raw: String, type: String, generation: Long, arrivedAt: Long): HandleResult?

    /** The bridge's result filter. */
    fun after(id: String, result: HandleResult): HandleResult
    fun interrupt(reason: Reason)

    /** Whether a raw gesture must not be sent now. Asking changes nothing: a session goes on (quick task 261221-5vr). */
    fun gestureRefused(): Boolean

    /** The approval gate is about to open. True when it must not. */
    fun approvalRequired(): Boolean
    fun authSocketOpened()
    fun connectionLost()
    fun recover(paired: Boolean)
    fun resume()
    fun stop()
}

/**
 * The protected session (quick task 261216-j18): the owner's plan "Protected agent sessions and Auto-Login prototype",
 * with CONTEXT.md D-03 and D-04 and the decisions after research, C2 and C5 to C11, OQ1 and OQ2.
 *
 * With waking on ([WakeReady]) and the phone asleep or locked, a call that needs the screen ([CallClass.WAKE]) is held:
 * FSB records that it owes a lock, wakes the phone, types the owner's PIN, and waits up to [AUTH_WAIT_MS] for the unlock.
 * It then clears the refs, puts the touch-to-lock layer up, finishes its wake screen, and runs the held call. An owner
 * who unlocks the phone themselves first has it: no session starts, and the held call runs as on any unlocked phone
 * ([handOver], quick task 261223-30e). A PIN that does not open the phone ends the wake after [PIN_VERDICT_MS].
 *
 * Any interruption, and any clean end, cancels what is running, locks the phone and checks that it locked, takes the
 * layer down, and answers. Only a confirmed lock clears what FSB owes. The layer goes up before anything of FSB's leaves
 * the screen and comes down after the lock, so the app under it is not seen in between (quick task 261222-me6).
 *
 * Pure: no Android, no sleeping. Every wait is a [Scheduler] poll. All state sits under one lock, and no port is called
 * while it is held. [onState] is the only log, and it receives a state and a reason only.
 */
internal class ProtectedSessionController(
    private val device: Device,
    private val platform: Platform,
    private val outlet: Outlet,
    private val ledger: Ledger,
    private val scheduler: Scheduler,
    private val clock: () -> Long,
    private val wallClock: () -> Long,
    private val enabledSetting: () -> Boolean,
    private val onState: (State, Reason?) -> Unit = { _, _ -> },
    /** Real lock-screen auto-unlock (quick task 261216-tr0). [KeyguardUnlock.OFF] by default: j18 behaviour is unchanged. */
    private val keyguard: KeyguardUnlock = KeyguardUnlock.OFF,
    /** Bypass permissions: a call that would need the owner needs nobody, so it does not end a session (261228-03e). */
    private val bypass: () -> Boolean = { false },
) : ProtectedSession {
    /** A call the session answers, or answered: its agent decides whether the frame is also needed. */
    private class Tracked(
        val id: String,
        val generation: Long,
        /** Null for a call that named no agent (review B-CR-01): never the session's. */
        val agent: String?,
        val arrivedAt: Long,
        val cls: CallClass,
        val tool: String?,
        /** How long the server waits for this call's answer (review A-IN-03). */
        val wait: Long,
    )

    /** A call an end answers. [own] is a task end's own result, which keeps its fields and nests the session's. */
    private class Owing(val call: Tracked, val own: HandleResult?)

    /**
     * An end under way: the [epoch] it owns, why, the session's agent, and the calls it answers. [failedSubmission] is
     * true when the wake pressed a real PIN that never unlocked, so [startEnd] trips the cross-wake breaker once (tr0 BL-01).
     */
    private class Ending(
        val epoch: Long,
        val reason: Reason,
        val agent: String?,
        val owing: List<Owing>,
        val idle: (() -> Unit)?,
        val failedSubmission: Boolean,
    )

    private val lock = Any()
    private var current = State.IDLE

    /** Moves on at every wake, end, recovery and stop. A scheduled step of an earlier one then does nothing. */
    private var epoch = 0L
    private var claiming = false
    private var held: HeldCall? = null
    private var agent: String? = null
    private var generation = 0L
    private var run: String? = null
    private val inFlight = LinkedHashMap<String, Tracked>()

    /** Ids an end answered, or a stop gave up: their own late answer is held, not sent. */
    private val closed = LinkedHashSet<String>()
    private var lastCallAt = 0L
    private var interruption: SessionEnd? = null

    /** A full PIN was submitted once this wake (or auto-unlock was found unavailable): no more tries this wake (tr0). */
    private var submittedThisWake = false

    /**
     * A real PIN digit was pressed (or is about to be) this wake (tr0 BL-02). Set under the lock by the port's pre-press
     * callback BEFORE the first physical key lands, so every terminal path — timeout, screen-off, connection loss,
     * interruption or stop — sees it and trips the breaker, even one racing the in-flight submission. Reaching ACTIVE
     * (the phone actually unlocked) is the only exit that does not trip. All access is under [lock] for visibility.
     */
    private var pinAttemptedThisWake = false

    /** When FSB had pressed what it presses of the PIN this wake, or null. The phone answers it within [PIN_VERDICT_MS]. */
    private var pressedAt: Long? = null

    /**
     * The phone read locked, behind its PIN, pattern or password, at some point of this wake. An unlock then took a hand:
     * FSB's, which [pinAttemptedThisWake] says, or the owner's. A phone inside its own unlock window never reads so.
     */
    private var lockedThisWake = false
    private var lastUnlockAt: Long? = null
    private var idleToken = 0L
    private var idleCancel: (() -> Unit)? = null

    override val state: State get() = synchronized(lock) { current }

    override val enabled: Boolean get() = enabledSetting()

    override val active: Boolean get() = state == State.ACTIVE

    override val recordingBlocked: Boolean
        get() {
            val now = state
            // Review A-IN-02: INTERRUPTED too, where the phone may be unlocked and in the owner's hands.
            return now == State.WAKING || now == State.AWAITING_AUTHENTICATION || now == State.RELOCKING ||
                now == State.INTERRUPTED
        }

    override fun screenUnsafe(): Boolean = state in UNSAFE

    override fun before(raw: String, type: String, generation: Long, arrivedAt: Long): HandleResult? {
        val tool = EnvelopeCodec.field(raw, "tool")
        val cls = CallClass.of(type, tool)
        if (cls == CallClass.PASS) return null
        val kept: SessionEnd?
        val now: State
        synchronized(lock) {
            now = current
            kept = interruption
        }
        return when (now) {
            State.STOPPED -> null
            State.INTERRUPTED -> kept?.result() ?: waking()
            State.WAKING, State.AWAITING_AUTHENTICATION, State.RELOCKING -> waking()
            State.IDLE -> beforeIdle(raw, type, tool, cls, generation, arrivedAt)
            State.ACTIVE -> beforeActive(raw, type, tool, cls, generation, arrivedAt)
        }
    }

    private fun beforeIdle(raw: String, type: String, tool: String?, cls: CallClass, generation: Long, arrivedAt: Long): HandleResult? {
        // The phone first, two cheap reads: the setting decrypts the PIN's copy to know that FSB can unlock the phone,
        // which an awake phone's calls need not wait for.
        if (!asleepOrLocked()) return null
        if (!enabledSetting()) return null
        when (cls) {
            CallClass.TASK_END, CallClass.OTHER -> return null
            CallClass.REF_ACTION, CallClass.OWNER -> return asleep()
            else -> Unit
        }
        val id = EnvelopeCodec.field(raw, "id")
        val caller = EnvelopeCodec.field(raw, "agentId")?.takeIf { it.isNotEmpty() }
        if (id == null || caller == null) return asleep()
        val callerRun = EnvelopeCodec.field(raw, "recordingRunId")
        synchronized(lock) {
            if (current != State.IDLE) return if (current == State.STOPPED) null else waking()
            if (claiming) return waking()
            claiming = true
        }
        // Before the wake: an owner's finger on the power key can unlock the phone before the first poll.
        val behindLock = behindLock()
        // Before the wake, and on disk: a restart from here on still locks the phone.
        val owed = runCatching { ledger.owe(Owed(caller, generation, callerRun, clock())) }.getOrDefault(false)
        val call = HeldCall(id, raw, type, tool, generation, arrivedAt, caller, callerRun)
        var undo = false
        val wake: Long? = synchronized(lock) {
            claiming = false
            if (!owed || current != State.IDLE) {
                undo = owed
                null
            } else {
                current = State.WAKING
                held = call
                agent = caller
                this.generation = generation
                run = callerRun
                submittedThisWake = false
                pinAttemptedThisWake = false
                pressedAt = null
                lockedThisWake = behindLock
                lastUnlockAt = null
                ++epoch
            }
        }
        if (wake == null) {
            if (undo) ledger.settle()
            return asleep()
        }
        onState(State.WAKING, null)
        platform.startWake()
        // Review A-WR-02: a stop or an end that came after the move to WAKING has finished the wake screen already,
        // and this start would bring it back with nothing left to finish it. Finish it again.
        if (synchronized(lock) { epoch != wake }) platform.finishWake() else poll(wake, POLL_MS)
        return HOLD
    }

    private fun beforeActive(raw: String, type: String, tool: String?, cls: CallClass, generation: Long, arrivedAt: Long): HandleResult? {
        // The hub gives every frame an id. A frame with none gets no answer, so there is nothing to hold or track.
        val id = EnvelopeCodec.field(raw, "id") ?: return null
        val caller = EnvelopeCodec.field(raw, "agentId")?.takeIf { it.isNotEmpty() }
        // Review B-CR-01: the server names the agent at the frame's top level whenever it knows it, so a call that
        // names none is not the session's. One that reads the screen, acts on a ref, needs the owner or ends a task,
        // such as a read of the browser://dom/snapshot resource, is a takeover (fail closed). A listing that names
        // none, such as get_logs, a recorded session or a vault list, reads nothing on the screen and passes.
        if (caller == null && cls !in NAMED) return null
        val callerRun = EnvelopeCodec.field(raw, "recordingRunId")
        val needsOwner = cls == CallClass.OWNER && !bypass()
        var live = true
        var listing = false
        var ending: Ending? = null
        synchronized(lock) {
            if (current != State.ACTIVE) {
                live = false
                return@synchronized
            }
            // Quick task 261221-5vr: list_tabs is every agent's while one of them drives the phone (DriverLease), so
            // another agent's neither ends this session nor counts as a call of it.
            if (type == DriverLease.LIST_TABS && caller != agent && generation == this.generation) {
                listing = true
                return@synchronized
            }
            val call = Tracked(id, generation, caller, arrivedAt, cls, tool, HeldStart.serverWaitMs(raw))
            val reason = when {
                caller != agent || generation != this.generation -> Reason.ANOTHER_AGENT
                arrivedAt - lastCallAt >= IDLE_MS -> Reason.IDLE_TIMEOUT
                // The server starts a new recording run after a minute of quiet: the same agent, not a takeover (C7).
                callerRun != null && run != null && callerRun != run -> Reason.IDLE_TIMEOUT
                needsOwner -> Reason.APPROVAL_REQUIRED
                else -> null
            }
            if (reason == null) {
                if (run == null && callerRun != null) run = callerRun
                inFlight[id] = call
                if (arrivedAt > lastCallAt) lastCallAt = arrivedAt
            } else {
                ending = beginEnd(reason, Owing(call, null))
            }
        }
        // The session ended between the two reads: answer as the state it is in now.
        if (!live) return before(raw, type, generation, arrivedAt)
        if (listing) return null
        val started = ending
        if (started != null) {
            startEnd(started)
            return HOLD
        }
        armIdle()
        return null
    }

    override fun after(id: String, result: HandleResult): HandleResult {
        val now = clock()
        val ending: Ending?
        synchronized(lock) {
            val tracked = inFlight[id]
            if (tracked == null) return if (closed.remove(id)) HOLD else result
            inFlight.remove(id)
            if (current != State.ACTIVE) return HOLD
            if (now > lastCallAt) lastCallAt = now
            ending = if (tracked.cls == CallClass.TASK_END) {
                beginEnd(if (tracked.tool == "fail_task") Reason.TASK_FAILED else Reason.TASK_COMPLETE, Owing(tracked, result))
            } else null
        }
        if (ending != null) {
            startEnd(ending)
            return HOLD
        }
        armIdle()
        return result
    }

    override fun interrupt(reason: Reason) {
        val ending = synchronized(lock) { beginEnd(reason, null) } ?: return
        startEnd(ending)
    }

    /**
     * True from the wake until the session is over. The touch-to-lock layer takes every touch in between, so a gesture
     * of the agent's would lock the phone as the owner's touch does. Until 2026-12-21 a gesture ended the session as
     * [Reason.GESTURE_REQUIRED] (D-04 of quick task 261216-j18). Now the call alone is refused.
     */
    override fun gestureRefused(): Boolean = state.let { it != State.IDLE && it != State.STOPPED }

    override fun approvalRequired(): Boolean {
        var ending: Ending? = null
        val refused = synchronized(lock) {
            when (current) {
                State.ACTIVE -> {
                    ending = beginEnd(Reason.APPROVAL_REQUIRED, null)
                    true
                }
                State.WAKING, State.AWAITING_AUTHENTICATION, State.RELOCKING, State.INTERRUPTED -> true
                else -> false
            }
        }
        ending?.let { startEnd(it) }
        return refused
    }

    override fun connectionLost() = interrupt(Reason.CONNECTION_LOST)

    /**
     * The screen went off (review A-WR-03): the power key, the screen timeout, or a relock of FSB's own. The screen is
     * read again now, so a late broadcast from an earlier relock, with the screen on again, does nothing. An active
     * session ends as [Reason.SCREEN_OFF]. While FSB waits for the owner's unlock, the screen going off ends the wait
     * as [Reason.AUTHENTICATION_TIMEOUT], which needs no Resume. The dark screen before a wake turns it on is not one.
     */
    fun screenOff() {
        val now = state
        if (now != State.ACTIVE && now != State.AWAITING_AUTHENTICATION) return
        if (device.interactive()) return
        val ending = synchronized(lock) {
            when (current) {
                State.ACTIVE -> beginEnd(Reason.SCREEN_OFF, null)
                // tr0: the screen going off during the wait is an authentication_timeout; beginEnd/startEnd trip the
                // breaker if a PIN was pressed this wake (BL-01), so no terminal path special-cases it.
                State.AWAITING_AUTHENTICATION -> beginEnd(Reason.AUTHENTICATION_TIMEOUT, null)
                else -> null
            }
        } ?: return
        startEnd(ending)
    }

    override fun authSocketOpened() {
        scheduler.post(0L) {
            val kept = synchronized(lock) { interruption.takeIf { current == State.INTERRUPTED } }
            kept?.frameJson()?.let { outlet.sendFrame(it) }
        }
    }

    override fun recover(paired: Boolean) {
        val owed = ledger.owed()
        val kept = ledger.kept()
        if (owed != null) {
            val mine = synchronized(lock) {
                if (current != State.IDLE) return
                current = State.RELOCKING
                agent = owed.agent
                generation = owed.generation
                run = owed.run
                ++epoch
            }
            onState(State.RELOCKING, Reason.SERVICE_RESTART)
            scheduler.post(0L) {
                if (!relocking(mine)) return@post
                platform.requestLock()
                verify(mine, clock() + VERIFY_MS) { verified -> recovered(mine, owed, paired, verified) }
            }
            return
        }
        if (kept == null) return
        if (!paired) {
            ledger.release()
            return
        }
        synchronized(lock) {
            if (current != State.IDLE) return
            current = State.INTERRUPTED
            interruption = kept
            agent = kept.agent
        }
        onState(State.INTERRUPTED, kept.reason)
    }

    private fun recovered(mine: Long, owed: Owed, paired: Boolean, verified: Boolean) {
        if (!paired) {
            // OQ2: no pairing is left, as after a Kill: nobody is owed an interruption. What FSB owes the phone is still
            // cleared only after a lock it confirmed (D-03, review A-IN-05), so the next start locks it again.
            if (verified) ledger.settle()
            ledger.release()
            synchronized(lock) {
                if (epoch != mine || current != State.RELOCKING) return
                current = State.IDLE
                agent = null
            }
            onState(State.IDLE, Reason.SERVICE_RESTART)
            return
        }
        val end = SessionEnd(Reason.SERVICE_RESTART, verified, wallClock(), owed.agent)
        ledger.keep(end)
        if (verified) ledger.settle()
        synchronized(lock) {
            if (epoch != mine || current != State.RELOCKING) return
            current = State.INTERRUPTED
            interruption = end
        }
        onState(State.INTERRUPTED, Reason.SERVICE_RESTART)
        // Usually before the socket opens; the open sends it again.
        end.frameJson()?.let { outlet.sendFrame(it) }
    }

    override fun resume() {
        scheduler.post(0L) {
            if (synchronized(lock) { current } != State.INTERRUPTED) return@post
            ledger.release()
            ledger.settle()
            synchronized(lock) {
                if (current != State.INTERRUPTED) return@post
                current = State.IDLE
                interruption = null
                agent = null
            }
            onState(State.IDLE, null)
        }
    }

    override fun stop() {
        val live: Boolean
        val idle: (() -> Unit)?
        val failedSubmission: Boolean
        synchronized(lock) {
            val was = current
            if (was == State.STOPPED) return
            // tr0 BL-01: a stop that ends a wake which pressed a real PIN that never unlocked must trip the breaker too
            // (stop() does not go through beginEnd). ACTIVE/RELOCKING already unlocked, so only a live WAKE/AWAIT counts.
            failedSubmission = (was == State.WAKING || was == State.AWAITING_AUTHENTICATION) && pinAttemptedThisWake
            current = State.STOPPED
            ++epoch
            ++idleToken
            idle = idleCancel
            idleCancel = null
            held?.let { close(it.id) }
            held = null
            inFlight.keys.forEach { close(it) }
            inFlight.clear()
            live = was.live
        }
        idle?.invoke()
        if (failedSubmission) keyguard.submissionFailed()
        onState(State.STOPPED, null)
        // C9: one lock request, not verified, and what FSB owes stays for the next start to verify.
        if (live) {
            platform.requestLock()
            platform.hideLayer()
            platform.finishWake()
        }
    }

    /** The wake's poll: the screen on, then the unlock. */
    private fun poll(wake: Long, delayMs: Long) {
        scheduler.post(delayMs) { step(wake) }
    }

    private fun step(wake: Long) {
        val call = synchronized(lock) {
            if (epoch != wake || (current != State.WAKING && current != State.AWAITING_AUTHENTICATION)) return
            held
        } ?: return
        val now = clock()
        if (now >= call.arrivedAt + AUTH_WAIT_MS) {
            // A wake that pressed a full PIN that never unlocked trips the cross-wake breaker — centralized in
            // beginEnd/startEnd (tr0 BL-01), so the plain end() below carries the trip.
            end(wake, Reason.AUTHENTICATION_TIMEOUT)
            return
        }
        if (!device.interactive()) {
            poll(wake, POLL_MS)
            return
        }
        val awaiting = synchronized(lock) {
            if (epoch != wake) return
            if (current == State.WAKING) {
                current = State.AWAITING_AUTHENTICATION
                true
            } else false
        }
        if (awaiting) onState(State.AWAITING_AUTHENTICATION, null)
        val unlocked = !device.keyguardLocked() && (!device.deviceSecure() || !device.deviceLocked())
        // tr0: a secure, still-locked phone (not a swipe keyguard) is the only case auto-unlock enters the real PIN.
        if (!unlocked && device.deviceLocked()) {
            synchronized(lock) { if (epoch == wake) lockedThisWake = true }
            tryKeyguardUnlock(wake, now, call.arrivedAt + AUTH_WAIT_MS)
        }
        if (!unlocked) {
            // The PIN did not open the phone, and FSB types it once: nobody is left to wait for. An owner's own unlock
            // from here on would start a session on the phone in their hand (quick task 261223-30e).
            val refused = synchronized(lock) { epoch == wake && pressedAt.let { it != null && now - it >= PIN_VERDICT_MS } }
            if (refused) end(wake, Reason.AUTHENTICATION_TIMEOUT) else poll(wake, POLL_MS)
            return
        }
        // Any digit FSB pressed counts as its unlock: a session that locks again is the safe reading of a tie.
        val byOwner = synchronized(lock) { epoch == wake && lockedThisWake && !pinAttemptedThisWake }
        if (byOwner) handOver(wake, call) else activate(wake, call)
    }

    /**
     * The owner unlocked the phone before FSB pressed a digit, with a fingerprint for one: the phone is theirs, in their
     * hand, so there is no session on it (quick task 261223-30e). Nothing covers the app, a touch locks nothing, and FSB
     * owes no lock. The held call runs as any call on an unlocked phone does, where a touch pauses the agent.
     */
    private fun handOver(wake: Long, call: HeldCall) {
        platform.clearRefs()
        synchronized(lock) {
            if (epoch != wake || current != State.AWAITING_AUTHENTICATION) return
            current = State.IDLE
            held = null
            agent = null
            ++epoch
            // Until the ledger is settled below, a call that would wake the phone again waits: its own debt would go too.
            claiming = true
        }
        runCatching { ledger.settle() }
        synchronized(lock) { claiming = false }
        platform.finishWake()
        onState(State.IDLE, null)
        outlet.rerun(call)
    }

    /**
     * One real-lock auto-unlock attempt for this poll (tr0). It honours the class invariant "no port call while holding
     * the lock": the throttle and the one-submission guard are read under the lock, and [keyguard] is called outside it.
     * At most one full PIN is submitted per wake — once [attempt][KeyguardUnlock.attempt] returns SUBMITTED or
     * UNAVAILABLE, [submittedThisWake] stops every further try this wake; NOT_READY simply retries next poll.
     */
    private fun tryKeyguardUnlock(wake: Long, now: Long, deadline: Long) {
        // tr0 IN-01: an attempt sleeps through a ~600ms settle (and possibly gesture waits) on this single poll thread.
        // Do not start one whose settle would land past the auth-wait deadline — let the wait time out cleanly rather
        // than overshoot AUTH_WAIT_MS by roughly one attempt's duration.
        if (now + KEYGUARD_ATTEMPT_BUDGET_MS > deadline) return
        val due = synchronized(lock) {
            if (epoch != wake) return
            // Stop once a PIN was submitted (clean outcome) OR once a real digit was pressed this wake (BL-02): either
            // way at most one full PIN is pressed per wake.
            if (submittedThisWake || pinAttemptedThisWake) return
            val last = lastUnlockAt
            val due = last == null || now - last >= UNLOCK_RETRY_MS
            if (due) lastUnlockAt = now
            due
        }
        if (!due || !keyguard.enabled) return
        val outcome = keyguard.attempt {
            // tr0 BL-02: the port is about to press the first real digit. Latch it NOW, under the lock, before the
            // physical key lands, so a screen-off / stop / interruption racing the press still trips the breaker. If
            // the wake has ALREADY ended (one raced in before this latch), no terminal path will trip for us, so trip
            // here. Fail-closed: "about to press" always counts, whatever happens next.
            val orphaned = synchronized(lock) {
                pinAttemptedThisWake = true
                epoch != wake || (current != State.WAKING && current != State.AWAITING_AUTHENTICATION)
            }
            if (orphaned) keyguard.submissionFailed()
        }
        synchronized(lock) {
            if (epoch != wake) return
            if (outcome == KeyguardAttempt.SUBMITTED || outcome == KeyguardAttempt.UNAVAILABLE) submittedThisWake = true
            if (pinAttemptedThisWake) pressedAt = clock()
        }
    }

    private fun activate(wake: Long, call: HeldCall) {
        // The refs named the screen before the lock: an old ref reads stale on the new one.
        platform.clearRefs()
        if (!platform.showLayer()) {
            // Its relock finishes the wake screen, once the phone is locked.
            end(wake, Reason.PROTECTION_UNAVAILABLE)
            return
        }
        platform.finishWake()
        val now = clock()
        val entered = synchronized(lock) {
            if (epoch != wake || current != State.AWAITING_AUTHENTICATION) false
            else {
                current = State.ACTIVE
                held = null
                inFlight[call.id] = Tracked(call.id, call.generation, call.agent, call.arrivedAt, CallClass.WAKE, call.tool, HeldStart.serverWaitMs(call.raw))
                lastCallAt = now
                true
            }
        }
        if (!entered) {
            // An end began meanwhile, and its relock may already have taken the layer down.
            platform.hideLayer()
            return
        }
        onState(State.ACTIVE, null)
        armIdle()
        outlet.replay(call) { owns(call.id) }
    }

    /** The session is live and still waits for [id]'s own answer: nothing has ended it or answered it. */
    private fun owns(id: String): Boolean = synchronized(lock) { current == State.ACTIVE && inFlight.containsKey(id) }

    /** Ends the wake [wake] began, if it is still the one under way. */
    private fun end(wake: Long, reason: Reason) {
        val ending = synchronized(lock) { if (epoch != wake) null else beginEnd(reason, null) } ?: return
        startEnd(ending)
    }

    /**
     * Under the lock: moves a live session to [State.RELOCKING] and takes every call it owes an answer: the held call,
     * the calls in flight, and [extra]. Null when no session is live.
     */
    private fun beginEnd(reason: Reason, extra: Owing?): Ending? {
        if (current != State.WAKING && current != State.AWAITING_AUTHENTICATION && current != State.ACTIVE) return null
        // tr0 BL-01: a wake that pressed a real PIN and never reached ACTIVE (the phone never unlocked) must trip the
        // breaker however it ends — timeout, screen-off, connection loss, interruption or stop — so wrong attempts
        // cannot accumulate across wakes toward the permanent lock. ACTIVE is excluded: the unlock succeeded.
        val failedSubmission = (current == State.WAKING || current == State.AWAITING_AUTHENTICATION) && pinAttemptedThisWake
        val owing = ArrayList<Owing>()
        held?.let {
            owing += Owing(Tracked(it.id, it.generation, it.agent, it.arrivedAt, CallClass.of(it.type, it.tool), it.tool, HeldStart.serverWaitMs(it.raw)), null)
        }
        inFlight.values.forEach { owing += Owing(it, null) }
        extra?.let { owing += it }
        held = null
        inFlight.clear()
        owing.forEach { close(it.call.id) }
        current = State.RELOCKING
        ++idleToken
        val idle = idleCancel
        idleCancel = null
        return Ending(++epoch, reason, agent, owing, idle, failedSubmission)
    }

    /** Outside the lock: cancels what runs at once, then locks, verifies and answers on the session's thread. */
    private fun startEnd(ending: Ending) {
        ending.idle?.invoke()
        // tr0 BL-01: trip the cross-wake breaker once, outside the lock, for a wake that submitted a PIN that never
        // unlocked. Centralized here so no terminal path (timeout, screen-off, connection loss, interrupt) can bypass it.
        if (ending.failedSubmission) keyguard.submissionFailed()
        onState(State.RELOCKING, ending.reason)
        platform.cancelInFlight()
        scheduler.post(0L) {
            if (!relocking(ending.epoch)) return@post
            platform.requestLock()
            verify(ending.epoch, clock() + VERIFY_MS) { verified ->
                // Also when the lock was not confirmed: the owner is never kept out of the phone.
                platform.hideLayer()
                platform.finishWake()
                finish(ending, verified)
            }
        }
    }

    /** Polls the lock until it reads locked, or [deadline] passes. */
    private fun verify(mine: Long, deadline: Long, done: (Boolean) -> Unit) {
        scheduler.post(POLL_MS) {
            if (!relocking(mine)) return@post
            when {
                lockVerified() -> done(true)
                clock() >= deadline -> done(false)
                else -> verify(mine, deadline, done)
            }
        }
    }

    private fun finish(ending: Ending, verified: Boolean) {
        val end = SessionEnd(ending.reason, verified, wallClock(), ending.agent)
        val interrupted = end.status == SessionEnd.INTERRUPTED
        if (!relocking(ending.epoch)) return
        if (!interrupted) {
            ledger.settle()
        } else {
            ledger.keep(end)
            // C6: an unconfirmed lock keeps what FSB owes, for the next start to lock again.
            if (verified) ledger.settle()
        }
        val next = if (interrupted) State.INTERRUPTED else State.IDLE
        synchronized(lock) {
            if (epoch != ending.epoch || current != State.RELOCKING) return
            current = next
            if (interrupted) interruption = end else agent = null
        }
        onState(next, ending.reason)
        var agentOwing = 0
        var agentReached = 0
        for (owing in ending.owing) {
            val result = owing.own?.let { nested(it, end) } ?: pinRefused(ending, end) ?: end.result()
            val sent = outlet.answer(owing.call.id, owing.call.generation, result)
            if (owing.call.agent == ending.agent) {
                agentOwing += 1
                // Sent while the server still waited for it: the agent reads the end on that call.
                // Review A-IN-03: against the server's wait for that call, 45 s for a snapshot, not a flat 30 s.
                if (sent && clock() <= owing.call.arrivedAt + owing.call.wait - HeldStart.MARGIN_MS) agentReached += 1
            }
        }
        // C10: only an interruption is sent as a frame, and only when the session's agent did not read it on a call.
        if (interrupted && (agentOwing == 0 || agentReached < agentOwing)) end.frameJson()?.let { outlet.sendFrame(it) }
    }

    /**
     * The answer to the held call when FSB's PIN did not open the phone: the words of every later refusal, since the
     * breaker is on by now, instead of "nobody unlocked the phone". An unconfirmed lock is the more urgent news.
     */
    private fun pinRefused(ending: Ending, end: SessionEnd): HandleResult? =
        if (!ending.failedSubmission || end.reason != Reason.AUTHENTICATION_TIMEOUT || !end.lockVerified) null
        else HandleResult(false, LOCKED, ResultWords.fieldsOf(ResultWords.LOCKED_PIN_FAILED))

    /** A task end keeps its own result and nests the session's (C5). It is never a success on an unconfirmed lock. */
    private fun nested(own: HandleResult, end: SessionEnd): HandleResult {
        val payload = own.payload + ("protected_session" to end.fields())
        return if (end.lockVerified) HandleResult(own.success, own.errorCode, payload)
        else HandleResult(false, SessionEnd.LOCK_NOT_CONFIRMED, payload)
    }

    private fun relocking(mine: Long): Boolean = synchronized(lock) { epoch == mine && current == State.RELOCKING }

    /** C11: on a phone with no lock screen this reads as the screen being off. */
    private fun lockVerified(): Boolean =
        (!device.interactive() || device.keyguardLocked()) && (!device.deviceSecure() || device.deviceLocked())

    private fun asleepOrLocked(): Boolean = !device.interactive() || device.keyguardLocked()

    /** Locked behind a PIN, pattern or password. */
    private fun behindLock(): Boolean = device.deviceSecure() && device.deviceLocked()

    /** Re-arms the idle timer from now. */
    private fun armIdle() {
        val token: Long
        val old: (() -> Unit)?
        synchronized(lock) {
            if (current != State.ACTIVE) return
            token = ++idleToken
            old = idleCancel
            idleCancel = null
        }
        old?.invoke()
        val cancel = scheduler.post(IDLE_MS) { idleFired(token) }
        val stale = synchronized(lock) {
            if (idleToken == token) {
                idleCancel = cancel
                false
            } else true
        }
        if (stale) cancel()
    }

    private fun idleFired(token: Long) {
        val now = clock()
        val ending = synchronized(lock) {
            if (idleToken != token || current != State.ACTIVE) return
            idleCancel = null
            // A call the server stopped waiting for no longer keeps the phone unlocked. Its own late answer is held,
            // as one an end answered is (review A-IN-03).
            val gone = inFlight.values.filter { now - it.arrivedAt >= it.wait }
            gone.forEach {
                inFlight.remove(it.id)
                close(it.id)
            }
            if (inFlight.isEmpty() && now - lastCallAt >= IDLE_MS) beginEnd(Reason.IDLE_TIMEOUT, null) else null
        }
        if (ending != null) startEnd(ending) else armIdle()
    }

    /** Under the lock. */
    private fun close(id: String) {
        closed.remove(id)
        closed.add(id)
        while (closed.size > MAX_CLOSED) closed.remove(closed.first())
    }

    private fun waking() = HandleResult(false, PHONE_WAKING)

    private fun asleep() = HandleResult(false, PHONE_ASLEEP)

    companion object {
        /** How long the phone has to be unlocked, by FSB or its owner, from the held call's arrival. */
        const val AUTH_WAIT_MS = 20_000L

        /** How long a phone that takes the PIN has to open. One still locked after it did not take it. */
        const val PIN_VERDICT_MS = 5_000L

        /** A session with no agent call for this long ends cleanly. */
        const val IDLE_MS = 60_000L

        /** How long the relock has to read as locked. */
        const val VERIFY_MS = 5_000L
        const val POLL_MS = 100L

        /** How often FSB looks for the lock screen's keypad again until the PIN is in. */
        const val UNLOCK_RETRY_MS = 500L

        /** Headroom a real-PIN auto-unlock attempt needs for its settle before the auth-wait deadline (tr0 IN-01). */
        const val KEYGUARD_ATTEMPT_BUDGET_MS = 1_000L
        const val PHONE_ASLEEP = "phone_asleep"
        const val PHONE_WAKING = "phone_waking"

        /** The refusal's code on a phone FSB cannot unlock, as `PhoneAccessibilityService.lockedOut` gives it. */
        private const val LOCKED = "locked"

        private const val MAX_CLOSED = 64
        private val HOLD = HandleResult(false, null, hold = true)
        private val UNSAFE = setOf(State.WAKING, State.AWAITING_AUTHENTICATION, State.RELOCKING, State.INTERRUPTED)

        /** The calls a session never runs for a frame that names no agent (review B-CR-01). */
        private val NAMED = setOf(CallClass.WAKE, CallClass.REF_ACTION, CallClass.OWNER, CallClass.TASK_END)
    }
}
