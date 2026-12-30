package com.fullselfbrowsing.phone.session

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.Display
import android.view.accessibility.AccessibilityWindowInfo
import androidx.core.content.ContextCompat
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.act.HeldStart
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.PhoneSettings
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * The protected session on Android (quick task 261216-j18): the pure [ProtectedSessionController] with its ports
 * filled in. The power manager and the keyguard are the [Device]; the wake screen, the refs, the touch-to-lock layer
 * and the global lock action are the [Platform]; the bridge is the [Outlet]; the `protected-session` prefs file,
 * written with commit, is the [Ledger].
 *
 * Its own thread runs the controller's waits, and a second one runs each held call once the phone is unlocked, so a
 * long action never holds up a lock. Nothing here waits on the main thread or inside the bridge's locks: the wake
 * screen, the layer and the lock are posted to the main thread, and only the layer's show is waited for, from the
 * session's own thread.
 *
 * The log names a state and a reason, and nothing else.
 */
internal class AndroidProtectedSession(
    private val service: PhoneAccessibilityService,
) : ProtectedSession {
    private val thread = HandlerThread("fsb-protected-session").apply { start() }
    private val handler = Handler(thread.looper)
    private val replays: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "fsb-session-replay").apply { isDaemon = true }
    }
    private val main = Handler(Looper.getMainLooper())
    private val power: PowerManager? = service.getSystemService(PowerManager::class.java)
    private val keyguard: KeyguardManager? = service.getSystemService(KeyguardManager::class.java)
    private val layer: TouchToLockLayer = TouchToLockLayer(
        service,
        touched = { interrupt(Reason.UNEXPECTED_TOUCH) },
        lost = { interrupt(Reason.PROTECTION_UNAVAILABLE) },
    )

    /** Moves on at every show and hide of the layer, so a hide still waiting for the dark gives way to a newer show. */
    private val turns = AtomicInteger()

    /** Serializes the Overview's interrupted flag, so the last state written is the controller's latest. */
    private val flagLock = Any()

    private val controller: ProtectedSessionController = ProtectedSessionController(
        device = object : Device {
            override fun interactive(): Boolean = power?.isInteractive == true
            override fun keyguardLocked(): Boolean = keyguard?.isKeyguardLocked != false
            override fun deviceSecure(): Boolean = keyguard?.isDeviceSecure != false
            override fun deviceLocked(): Boolean = keyguard?.isDeviceLocked != false
        },
        platform = object : Platform {
            override fun startWake() {
                // Wanted at once: a finish that comes before the screen starts still ends it.
                WakeActivity.wanted = true
                main.post {
                    if (!WakeActivity.wanted) return@post
                    runCatching {
                        service.startActivity(
                            Intent(service, WakeActivity::class.java)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
                        )
                    }
                }
            }

            override fun finishWake(): Unit = WakeActivity.finishIfShowing()

            override fun clearRefs() {
                service.bridge.serializeRequest { service.refs.clear() }
            }

            override fun showLayer(): Boolean {
                val done = CountDownLatch(1)
                val up = AtomicBoolean(false)
                val cover = PhoneSettings.read(service).coversApp
                turns.incrementAndGet()
                main.post {
                    up.set(runCatching { layer.show(cover) }.getOrDefault(false))
                    if (up.get()) service.badge.lock(layer)
                    done.countDown()
                }
                return done.await(LAYER_WAIT_MS, TimeUnit.MILLISECONDS) && up.get()
            }

            override fun hideLayer() {
                val turn = turns.incrementAndGet()
                untilDark { if (turns.get() == turn) takeDown() }
            }

            // Synchronous: a stop calls it just before FSB turns itself off, and a post would come too late.
            override fun requestLock() {
                runCatching { service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN) }
            }

            override fun cancelInFlight(): Unit = service.gestureSink.cancelInFlight()
        },
        outlet = object : Outlet {
            override fun answer(id: String, generation: Long, result: HandleResult): Boolean =
                service.bridge.sendResult(id, result, generation, filtered = false)

            override fun replay(call: HeldCall, wanted: () -> Boolean) {
                replays.execute {
                    leaveFront(wanted)
                    // Asked again inside the bridge's request lock: an interruption meanwhile answered the call.
                    service.bridge.replay(call.raw, call.generation, call.arrivedAt, wanted = wanted)
                }
            }

            override fun rerun(call: HeldCall) {
                replays.execute {
                    leaveFront { true }
                    service.bridge.replay(call.raw, call.generation, call.arrivedAt, filtered = true)
                }
            }

            /** Waits, while [wanted], for FSB's own wake screen to leave the front first, as an approved action waits. */
            private fun leaveFront(wanted: () -> Boolean) {
                val deadline = SystemClock.elapsedRealtime() + HeldStart.FOREGROUND_WAIT_MS
                while (wanted() && (ownScreenShowing || ownWindowInFront()) && SystemClock.elapsedRealtime() < deadline) {
                    SystemClock.sleep(REPLAY_POLL_MS)
                }
            }

            override fun sendFrame(json: String): Boolean = service.bridge.sendFrame(json)
        },
        ledger = ProtectedSessionStore(service.getSharedPreferences(ProtectedSessionStore.PREFS, Context.MODE_PRIVATE)),
        scheduler = Scheduler { delayMs, task ->
            val posted = Runnable(task)
            handler.postDelayed(posted, delayMs)
            val cancel: () -> Unit = { handler.removeCallbacks(posted) }
            cancel
        },
        clock = SystemClock::elapsedRealtime,
        wallClock = System::currentTimeMillis,
        // No power manager or keyguard to read: waking reads off, and a call on a locked phone is refused.
        enabledSetting = { power != null && keyguard != null && WakeReady.read(service) == WakeReady.On },
        onState = { state, reason ->
            // The state read under the controller's lock, not the one passed in: two ends that race could otherwise
            // leave Resume agent on the Overview for a stopped session (review A-IN-11).
            val changed = synchronized(flagLock) {
                val now = controller.state == State.INTERRUPTED
                (HandsetState.interrupted.value != now).also { HandsetState.interrupted.value = now }
            }
            // The agent notification offers Resume agent while the session waits for the owner.
            if (changed) service.refreshNotification()
            Log.i("FsbProtectedSession", state.name + " " + (reason?.wire ?: "-"))
        },
        // tr0: the real lock-screen auto-unlock port. Reads its own switches and breaker; off by default.
        keyguard = AndroidKeyguardUnlock(service),
        bypass = { PhoneSettings.bypass(service) },
    )

    /**
     * The power key or the screen timeout. The controller reads the screen again: during a session it locks the phone
     * as screen_off, during the unlock wait it ends the wait, and a late one from the session's own relock does nothing.
     * The overlay leaves with the screen in every state, so that nothing of it is there when the owner opens the phone
     * (quick task 261223-jov). A late one finds the screen on, and maybe the agent at work again.
     */
    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            controller.screenOff()
            if (power?.isInteractive == false) service.screenWentOff()
        }
    }
    private val receiving = runCatching {
        ContextCompat.registerReceiver(service, screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
    }.isSuccess

    /** FSB's own wake screen is up. */
    val ownScreenShowing: Boolean get() = WakeActivity.showing

    /** The touch-to-lock layer is on the screen. */
    val layerShown: Boolean get() = layer.shown

    /** The privacy screen hides the app, so a picture of it is taken from its own windows. */
    val covering: Boolean get() = layer.covers

    override val state: State get() = controller.state
    override val enabled: Boolean get() = controller.enabled
    override val active: Boolean get() = controller.active
    override val recordingBlocked: Boolean get() = controller.recordingBlocked
    override fun screenUnsafe(): Boolean = controller.screenUnsafe()
    override fun before(raw: String, type: String, generation: Long, arrivedAt: Long): HandleResult? =
        controller.before(raw, type, generation, arrivedAt)
    override fun after(id: String, result: HandleResult): HandleResult = controller.after(id, result)
    override fun interrupt(reason: Reason): Unit = controller.interrupt(reason)
    override fun gestureRefused(): Boolean = controller.gestureRefused()
    override fun approvalRequired(): Boolean = controller.approvalRequired()
    override fun authSocketOpened(): Unit = controller.authSocketOpened()
    override fun connectionLost(): Unit = controller.connectionLost()
    override fun recover(paired: Boolean): Unit = controller.recover(paired)
    override fun resume(): Unit = controller.resume()
    override fun stop(): Unit = controller.stop()

    /**
     * The badge's quiet request with the layer cleared too, for a screenshot or a still: the badge clears, then the
     * layer, then [asked] runs, and its resume brings both back. Whether the layer is up is read when it runs.
     */
    fun quietly(asked: (resume: () -> Unit) -> Unit): (resume: () -> Unit) -> Unit = { resume ->
        if (!layer.shown) asked(resume)
        else layer.quietly { layerResume -> asked { layerResume(); resume() } }
    }

    /** The layer alone cleared, for a screenshot that keeps FSB's overlays. Main thread. The badge is left as it is. */
    fun layerQuietly(asked: (resume: () -> Unit) -> Unit) {
        if (layer.shown) layer.quietly(asked) else asked {}
    }

    /**
     * Runs [then] at once with no layer up. With one, on the main thread once the display is dark: a lock is confirmed
     * while the screen still fades, and the app would show in that fade. A display that stays on is waited for no longer
     * than [DARK_WAIT_MS].
     */
    fun whenDark(then: () -> Unit) = if (layer.shown) untilDark(then) else then()

    private fun untilDark(then: () -> Unit) {
        val deadline = SystemClock.uptimeMillis() + DARK_WAIT_MS
        main.post(object : Runnable {
            override fun run() {
                if (layer.shown && displayOn() && SystemClock.uptimeMillis() < deadline) main.postDelayed(this, DARK_POLL_MS) else then()
            }
        })
    }

    private fun displayOn(): Boolean =
        service.getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)?.state == Display.STATE_ON

    private fun takeDown() {
        if (!layer.shown) return
        layer.hide()
        // The pill would otherwise be back over the lock screen until Android's next window event.
        if (keyguard?.isKeyguardLocked == true) service.badge.suppress(true)
        // However the session ended, and also when the lock was not confirmed. Holding the pill back is not enough: that
        // ends with the owner's unlock, and the pill and the glow came back over an agent that was paused.
        service.badge.rest()
        service.badge.lock(null)
    }

    /** The service is going away: one lock if a session is live, then the receiver, the layer and both threads. */
    fun close() {
        stop()
        if (receiving) runCatching { service.unregisterReceiver(screenOff) }
        turns.incrementAndGet()
        if (Looper.myLooper() == Looper.getMainLooper()) takeDown() else main.post { takeDown() }
        thread.quitSafely()
        replays.shutdown()
    }

    /** An FSB window is the active one: the wake screen's window can outlive its finish by a few frames. */
    private fun ownWindowInFront(): Boolean {
        val windows = runCatching { service.windows }.getOrNull() ?: return false
        return try {
            windows.any { window ->
                window.isActive && window.type == AccessibilityWindowInfo.TYPE_APPLICATION &&
                    window.root?.let { root -> try { root.packageName?.toString() == service.packageName } finally { root.recycle() } } == true
            }
        } finally {
            windows.forEach { it.recycle() }
        }
    }

    private companion object {
        const val LAYER_WAIT_MS = 1_000L
        const val REPLAY_POLL_MS = 50L

        /** How long the layer waits for a dark screen on a display that stays on. */
        const val DARK_WAIT_MS = 1_000L
        const val DARK_POLL_MS = 16L
    }
}
