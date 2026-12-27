package com.fullselfbrowsing.phone.indicator

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Canvas
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.fullselfbrowsing.phone.autopilot.VoiceFace
import com.fullselfbrowsing.phone.record.RecordedPill
import com.fullselfbrowsing.phone.shell.FsbTokens
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.PhoneAppearance
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * What stands in for the pill while the agent works on a phone FSB woke: the touch-to-lock layer, whose tab says the
 * step. Called on the main thread.
 */
internal interface LockedFace {
    /** The app is hidden, so nothing under the layer is drawn and the layer marks where the agent acts. */
    val covers: Boolean

    /** The agent's step and how long its task has run, both empty while no session runs and once the agent went quiet. */
    fun show(status: String, time: String)

    /** An action starts on the element at [bounds] on screen, and has ended. */
    fun mark(bounds: Rect)
    fun unmark()

    /** The agent taps at ([x], [y]) on screen. */
    fun tap(x: Int, y: Int)
}

/**
 * The agent overlay: the status pill, the viewport glow and the action highlight, drawn the way the
 * Chrome extension draws them for an MCP visual session (design-system/surfaces/overlays.md), its
 * motion copied 1:1. Nothing is on screen, and no frame is drawn, unless a session or an action is
 * running. [VisualSession] decides what shows; [PillView] and [FeedbackView] draw it.
 *
 * Three windows: the glow and the highlight over the whole screen, the pill over the whole screen,
 * and a small window over the pill at rest that takes a drag. The first two take no touches. The
 * third stands aside while the agent's own input runs, as the extension's dock does
 * (`--fsb-pill-hit: none` in `pill-placement.js`).
 *
 * Calls come from the bridge thread and the main thread, so the session is changed under [lock] and
 * the views are touched on the main thread only.
 */
class OverlayBadge {
    /** The node an action works on: its bounds on screen, in pixels, and whether it takes text. */
    data class Target(val bounds: Rect, val editable: Boolean)

    private val lock = Any()
    private val session = VisualSession(now = { SystemClock.uptimeMillis() }, real = { SystemClock.elapsedRealtime() })
    @Volatile private var pill: PillView? = null
    @Volatile private var handle: HandleView? = null
    @Volatile private var glow: FeedbackView? = null
    private var manager: WindowManager? = null
    @Volatile private var suppressed = false
    /** Up while the agent works on a phone FSB woke: the pill and its drag window stand down for it. */
    @Volatile private var locked: LockedFace? = null
    /** Up while the voice autopilot is on, in the pill's place (main thread). */
    @Volatile private var voicePill: VoicePill? = null
    /** Where the voice pill takes a touch at rest, in screen pixels (main thread). */
    private var voiceTarget: Rect? = null
    /** Who hears of a touch on the voice pill. */
    internal var voiceTouches: VoiceTouches? = null
    /** Whether the call being handled is the voice autopilot's. */
    internal var byVoice: () -> Boolean = { false }
    /** Whether the session's last call was. Its pill is the voice pill, and no other comes up for it, not even after that one left. */
    @Volatile private var spoken = false
    @Volatile private var voiceAside = false
    @Volatile private var shadeOpen = false
    private var prefListener: SharedPreferences.OnSharedPreferenceChangeListener? = null
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private val wake = Runnable { render() }

    /** The agent's input in flight: one for a running action, and one for each gesture until it ends. */
    private val acting = AtomicBoolean(false)
    private val inputs = AtomicInteger(0)
    /** Where the pill takes a touch at rest, in screen pixels (main thread). */
    private var touchTarget: Rect? = null
    /** Where the drag window may take a touch: set before it can, cleared once a frame without it is up. */
    @Volatile private var cover: Rect? = null
    private var coverSerial = 0
    private val clearWaiters = CopyOnWriteArrayList<CountDownLatch>()

    /** Captures holding the overlay clear right now (main thread). */
    private var holds = 0
    /** A render that came in while a capture held the overlay clear (main thread). */
    private var renderHeld = false
    /** Highlight and ripple work that came in while a capture held the overlay clear (main thread). */
    private val heldWork = ArrayList<(FeedbackView) -> Unit>()

    fun accentHex() = FsbTokens.overlayAccent
    fun currentHex() = if (synchronized(lock) { session.isActing }) FsbTokens.acting else accentHex()

    /** An action call's visual_reason and client, before the action runs. */
    internal fun tick(call: VisualCall) = called { session.tick(call) }

    /** A bridge frame started work of [form]: the pill's sweep or orbit runs for a minute from now, if the pill does. */
    internal fun noteActivity(form: IconActivity.Form) = called { session.noteActivity(form) }

    /** A capability the owner approved has run. Its frame has no line for the pill, so the last one stands. */
    internal fun noteWork() = called { session.noteWork() }

    /**
     * An action starts on the phone. [target] is the node it works on when the call names one by
     * ref; the extension highlights the element of a call with a ref or selector and nothing else.
     */
    fun setActing(target: Target? = null) {
        if (acting.compareAndSet(false, true)) inputs.incrementAndGet()
        called { session.actionStarted() }
        if (target != null) onMain { surface ->
            if (suppressed || !PhoneAppearance.read(surface.context).highlights) return@onMain
            val face = locked
            if (face?.covers == true) face.mark(target.bounds) else surface.showBox(target, SystemClock.uptimeMillis())
        }
    }

    /** The action ended. A call marked final ends the session with it. */
    fun clearActing(final: Boolean = false) {
        if (acting.compareAndSet(true, false)) release()
        change { session.actionEnded(final) }
        onMain {
            it.hideBox(SystemClock.uptimeMillis())
            locked?.unmark()
        }
    }

    fun setPaused(value: Boolean) = change { session.setPaused(value) }

    /** A task result: shown on a session that is up, then the pill leaves. */
    internal fun finish(outcome: VisualSession.Result, text: String = "") = called { session.finish(outcome, text) }

    /**
     * The pill for a session's recording, or null when no session runs. An overlay held back does not count: an
     * approved action runs while FSB's own card still covers the screen, and its step has a pill in playback too.
     */
    internal fun recorded(): RecordedPill? = synchronized(lock) { session.recorded() }

    /** Ends the session at once. */
    fun endSession() = change { session.clear() }

    /** The phone locked: the overlay leaves for good, not only while the lock screen is up. The next action brings it back. */
    internal fun rest() = change { session.rest() }

    /**
     * Holds the overlay back, as over FSB's own screens. The voice pill has the only Stop there, so it leaves only for
     * what [voice] names: the approval sheet and the lock screen.
     */
    fun suppress(value: Boolean, voice: Boolean = value) {
        suppressed = value
        voiceAside = voice
        refresh()
        main.post { voicePill?.standAside(voiceAside) }
    }

    /**
     * What the voice autopilot shows, or null once it is over. Its pill stands in for the status pill, which an agent's
     * calls would bring up, and the glow stays with those calls.
     */
    internal fun voice(face: VoiceFace?) {
        main.post {
            val pill = voicePill ?: (if (face == null) null else raiseVoice()) ?: return@post
            pill.show(face)
        }
    }

    /** The voice pill is up, so whoever opens the notifications gets a look at them ([shade]). */
    internal val voiceUp: Boolean get() = voicePill != null

    /** The notifications are open, or closed again. */
    internal fun shade(open: Boolean) {
        shadeOpen = open
        main.post { voicePill?.shade(shadeOpen) }
    }

    private fun raiseVoice(): VoicePill? {
        val wm = manager ?: return null
        val touches = voiceTouches ?: return null
        val made = VoicePill(pill?.context ?: return null, touches)
        made.standAside(voiceAside)
        made.shade(shadeOpen)
        made.onTarget = { rect ->
            voiceTarget = rect
            updateHandle()
        }
        made.onGone = { if (voicePill === made) lowerVoice() }
        wm.addView(made, overlay(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON))
        voicePill = made
        render()
        return made
    }

    private fun lowerVoice() {
        val gone = voicePill ?: return
        voicePill = null
        voiceTarget = null
        gone.onTarget = null
        gone.onGone = null
        manager?.removeView(gone)
        render()
        updateHandle()
    }

    /**
     * The touch-to-lock layer is up as [face], or down again with null. While it is up it says the step in the pill's
     * place, and the glow at the edges holds one strength, as its design draws it. Main thread.
     */
    internal fun lock(face: LockedFace?) {
        locked = face
        render()
    }

    /** The phone's tap ripple at ([x], [y]) on screen, behind the Ripples switch. */
    internal fun ripple(x: Int, y: Int) = onMain { surface ->
        if (suppressed || !PhoneAppearance.read(surface.context).ripples) return@onMain
        val face = locked
        if (face?.covers == true) face.tap(x, y) else surface.ripple(x, y, SystemClock.uptimeMillis())
    }

    /**
     * A gesture of the agent's starts over [bounds] on screen. The pill's drag window stands aside
     * until [endInput]. Off the main thread, when the gesture can land on that window, this waits up
     * to [INPUT_WAIT_MS] for the change to reach the display, so the gesture goes to the app below.
     */
    fun beginInput(bounds: Rect?) {
        inputs.incrementAndGet()
        if (handle == null) return
        val offMain = Looper.myLooper() != Looper.getMainLooper()
        val reach = cover
        if (!offMain || reach == null || (bounds != null && !Rect.intersects(reach, bounds))) {
            main.post { updateHandle() }
            return
        }
        val latch = CountDownLatch(1)
        clearWaiters.add(latch)
        main.post { updateHandle() }
        try {
            if (cover != null) latch.await(INPUT_WAIT_MS, TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        } finally {
            clearWaiters.remove(latch)
        }
    }

    /** The gesture [beginInput] announced has ended, or was never sent. */
    fun endInput() = release()

    /**
     * Something of the overlay is on screen: the pill, its exit included, the glow, the highlight or a ripple. A picture
     * is then taken from the windows under it where Android can, since clearing it for one is a blink the owner sees
     * (quick task 261224-3ps). Read from any thread. A reading a moment old does no harm: [quietly] still keeps the
     * overlay out of the picture.
     */
    internal val inView: Boolean get() = pill?.up == true || voiceUp || glow?.visibility == View.VISIBLE

    /**
     * Runs one screen capture with the glow and the pill cleared, so neither a recorded still nor the agent's
     * screenshot carries FSB's own overlay. Only for a picture of the whole screen: see [inView]. Call on the
     * main thread. [capture] runs once, on the main thread, and calls its argument when the screenshot has
     * been taken. The overlay comes back on a timer even if that never happens.
     */
    internal fun quietly(capture: (resume: () -> Unit) -> Unit) {
        val surface = glow?.takeIf { it.isShown }
        // Both pills draw their own fades inside, so the view alpha is free to clear a whole pill for one frame.
        val drawn = listOfNotNull(pill, voicePill).filter { it.isShown }
        if (surface == null && drawn.isEmpty()) {
            capture {}
            return
        }
        holds += 1
        var started = false
        var resumed = false
        val resume = Runnable {
            if (!resumed) {
                resumed = true
                surface?.let {
                    it.quiet = false
                    it.invalidate()
                }
                drawn.forEach {
                    it.alpha = 1f
                    it.invalidate()
                }
                endHold()
            }
        }
        val start = Runnable {
            if (!started) {
                started = true
                capture { main.post(resume) }
            }
        }
        // The cleared frames have to reach the display before the screenshot is asked for. The glow and
        // the pill are separate windows, so the request waits for both.
        val cleared = listOfNotNull(surface) + drawn
        var waiting = cleared.size
        for (view in cleared) {
            view.viewTreeObserver.registerFrameCommitCallback {
                waiting -= 1
                if (waiting == 0) main.postDelayed(start, QUIET_SETTLE_MS)
            }
        }
        surface?.let {
            it.quiet = true
            it.invalidate()
        }
        drawn.forEach {
            it.alpha = 0f
            it.invalidate()
        }
        main.postDelayed(start, QUIET_FALLBACK_MS)
        main.postDelayed(resume, QUIET_MAX_MS)
    }

    /**
     * A capture let the overlay back. What came in while it held the overlay clear starts now, in view:
     * a pill that spawned behind a slow capture would otherwise come back with its pop already run out.
     * Main thread.
     */
    private fun endHold() {
        holds = maxOf(0, holds - 1)
        if (holds > 0) return
        if (renderHeld) {
            renderHeld = false
            pill?.let(::renderNow)
        }
        val work = heldWork.toList()
        heldWork.clear()
        glow?.let { surface -> work.forEach { it(surface) } }
    }

    fun show(context: Context) {
        if (pill != null) return
        val wm = context.getSystemService(WindowManager::class.java)
        manager = wm
        val feedback = FeedbackView(context)
        glow = feedback
        wm.addView(feedback, overlay(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE))
        // The pill has no Stop: an MCP session's pill in the extension has none, and a Stop that sat
        // over a call banner once ended a pairing by accident. The notification's Stop and the volume
        // chord remain. Its window takes no touches; the drag window above it does.
        val drawn = PillView(context)
        pill = drawn
        wm.addView(drawn, overlay(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE))
        val target = HandleView(context, drawn) { voicePill }
        handle = target
        wm.addView(target, overlay(1, 1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE))
        drawn.onTarget = { rect ->
            touchTarget = rect
            updateHandle()
        }
        drawn.onDrop = { position -> PhoneAppearance.savePillPosition(context, position) }
        prefListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
            refresh()
            main.post { voicePill?.refresh() }
        }.also {
            PhoneAppearance.prefs(context).registerOnSharedPreferenceChangeListener(it)
        }
        refresh()
    }

    /** Draws the current state again: after a connection, appearance or visibility change. */
    fun refresh() {
        synchronized(lock) { session.setReconnecting(HandsetState.reconnecting.value) }
        render()
    }

    fun hide() {
        val drawn = pill ?: return
        val cleanup = Runnable {
            if (pill !== drawn) return@Runnable
            main.removeCallbacks(wake)
            prefListener?.let { PhoneAppearance.prefs(drawn.context).unregisterOnSharedPreferenceChangeListener(it) }
            prefListener = null
            drawn.onTarget = null
            drawn.onDrop = null
            renderHeld = false
            heldWork.clear()
            drawn.destroy()
            lowerVoice()
            val wm = manager
            handle?.let { wm?.removeView(it) }
            wm?.removeView(drawn)
            glow?.let { wm?.removeView(it) }
            pill = null
            handle = null
            glow = null
            manager = null
            touchTarget = null
            cover = null
            clearWaiters.forEach { it.countDown() }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) cleanup.run() else drawn.post(cleanup)
    }

    /** [change], for what a call of an agent's did. */
    private fun called(work: () -> Unit) {
        spoken = byVoice()
        change(work)
    }

    private fun change(block: () -> Unit) {
        synchronized(lock) { block() }
        render()
    }

    private fun release() {
        inputs.updateAndGet { maxOf(0, it - 1) }
        if (handle != null) main.post { updateHandle() }
    }

    private fun onMain(block: (FeedbackView) -> Unit) {
        val surface = glow ?: return
        surface.post {
            if (surface !== glow) return@post
            // A capture is holding the overlay clear: a box or a ripple drawn now would run out unseen.
            if (holds > 0) heldWork.add(block) else block(surface)
        }
    }

    private fun render() {
        val drawn = pill ?: return
        drawn.post { if (drawn === pill) renderNow(drawn) }
    }

    /**
     * Puts the session's current view on the pill and the glow. Main thread. While a capture holds the
     * overlay clear this waits for [endHold], so a spawn, a fade or a new line starts in view.
     */
    private fun renderNow(drawn: PillView) {
        if (holds > 0) {
            renderHeld = true
            return
        }
        val view = synchronized(lock) {
            session.advance()
            session.view()
        }
        val appearance = PhoneAppearance.read(drawn.context)
        val face = locked
        face?.show(view.status, view.time)
        // The extension's pill motion follows its animations setting, which is the Highlights switch here.
        drawn.apply(view, view.pill && !suppressed && face == null && voicePill == null && !spoken, PillPosition.of(appearance.pillPosition), appearance.highlights)
        glow?.let { surface ->
            if (surface.settings != appearance) {
                // A glow held still by reduced motion draws no frame of its own to pick this up.
                surface.settings = appearance
                surface.invalidate()
            }
            val now = SystemClock.uptimeMillis()
            val glow = if (face == null) view.glow else VisualSession.Glow.THINKING.takeUnless { face.covers }
            val state = glow.takeIf { !suppressed && (appearance.highlights || appearance.ripples) }
            if (state == null) surface.dismiss(now) else surface.show(state, now)
            // Held back (the app's own screen, a confirmation, the lock screen): the highlight goes too.
            if (suppressed) surface.hideBox(now)
        }
        updateHandle()
        main.removeCallbacks(wake)
        if (view.wakeAt >= 0) main.postAtTime(wake, view.wakeAt)
    }

    /**
     * Puts the drag window over the pill at rest, or takes it out of the way: no pill, a pill on
     * its way out, an overlay held back, or the agent's input running. Main thread.
     */
    private fun updateHandle() {
        val view = handle ?: return
        val wm = manager ?: return
        val params = view.layoutParams as? WindowManager.LayoutParams ?: return
        val spoken = voicePill
        val rect = (if (spoken != null) voiceTarget else touchTarget?.takeIf { !suppressed })?.takeIf { inputs.get() == 0 }
        view.importantForAccessibility =
            if (spoken != null && rect != null) View.IMPORTANT_FOR_ACCESSIBILITY_YES else View.IMPORTANT_FOR_ACCESSIBILITY_NO
        val aside = params.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE != 0
        if (rect == null) {
            // Already aside: its clear is pending or done, and a repeat must not put it off.
            if (aside) return
            params.flags = params.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            wm.updateViewLayout(view, params)
            val serial = ++coverSerial
            // Out of the way once a frame drawn after the change is on screen, or after the wait at most.
            afterFrame(view, INPUT_WAIT_MS) {
                if (serial == coverSerial) {
                    cover = null
                    clearWaiters.forEach { it.countDown() }
                }
            }
            return
        }
        val moved = params.x != rect.left || params.y != rect.top || params.width != rect.width() || params.height != rect.height()
        if (!aside && !moved) return
        val serial = ++coverSerial
        // Known before the window can take a touch there, so a gesture checks it first. A window that
        // moves can take touches where it was until the move is on screen, so that place stays covered.
        val was = cover.takeIf { !aside && moved }
        cover = Rect(rect).apply { was?.let { union(it) } }
        // A touch anywhere else folds the voice pill's Stop away.
        val watch = WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
        params.flags = params.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv() and watch.inv() or (if (spoken != null) watch else 0)
        params.x = rect.left
        params.y = rect.top
        params.width = rect.width()
        params.height = rect.height()
        wm.updateViewLayout(view, params)
        if (was != null) afterFrame(view, INPUT_WAIT_MS) { if (serial == coverSerial) cover = Rect(rect) }
    }

    /** Runs [block] once, on the main thread, after the next frame of [view] is on screen, or after [maxMs]. */
    private fun afterFrame(view: View, maxMs: Long, block: () -> Unit) {
        var ran = false
        val once = Runnable {
            if (!ran) {
                ran = true
                block()
            }
        }
        view.viewTreeObserver.registerFrameCommitCallback { main.postDelayed(once, QUIET_SETTLE_MS) }
        view.invalidate()
        main.postDelayed(once, maxMs)
    }

    /** A window in screen coordinates: no insets fitted, and over the cutout and the system bars. */
    private fun overlay(width: Int, height: Int, extra: Int) = WindowManager.LayoutParams(
        width, height, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or extra,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.START
        fitInsetsTypes = 0
        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
    }
}

/** Two display frames: long enough for the compositor to show a changed window. */
private const val QUIET_SETTLE_MS = 34L
private const val QUIET_FALLBACK_MS = 120L
private const val QUIET_MAX_MS = 1500L
/** The longest a gesture waits for the drag window to stand aside. */
private const val INPUT_WAIT_MS = 150L
private const val NONE = -1L
private const val NOW = 0L
private const val HELD = Long.MAX_VALUE

/**
 * The pill's touch target: an empty window over the pill at rest. A drag on it moves the pill, as a
 * drag on the extension's dock does; the Settings position picker is the way to move it without one.
 */
// Built in code only, never inflated; a drag surface, not a click target.
@SuppressLint("ClickableViewAccessibility", "ViewConstructor")
private class HandleView(context: Context, private val pill: PillView, private val spoken: () -> VoicePill?) : View(context) {
    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onTouchEvent(event: MotionEvent): Boolean = spoken()?.touch(event) ?: pill.touch(event)

    // The status pill has nothing to press. The voice pill's Stop has to be in reach of a screen reader.
    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        spoken()?.describe(info)
    }

    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean =
        (spoken()?.perform(action, arguments) == true).also { if (it) sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) } ||
            super.performAccessibilityAction(action, arguments)
}

/**
 * The viewport glow (`ViewportGlow`), the action highlight (`ActionGlowOverlay` in box mode) and the
 * phone's tap ripple, in one full-screen window that takes no touches. Main thread only.
 */
private class FeedbackView(context: Context) : View(context) {
    var settings = PhoneAppearance.read(context)
    /** Set for one screen capture so no glow is frozen into a recorded still. */
    var quiet = false
    private val painter = FeedbackPainter()
    private val density = resources.displayMetrics.density
    private val origin = IntArray(2)

    /** The look the overlay is drawn in, or null when nothing is left to draw: no glow, highlight or ripple. */
    private var drawn: VisualSession.Glow? = null

    // ViewportGlow: its state, `vgIn`, the root's 0.5 s opacity transition, and the ambient colours' 0.5 s ease.
    private var glowState: VisualSession.Glow? = null
    private var glowAt = 0L
    /**
     * A new glow not drawn in view yet. `vgIn` starts on its first frame that is not quiet, as the pill's
     * spawn does ([FirstFrameClock]). This window comes up from GONE, which took about 130 ms on the S24.
     */
    private var glowUnseen = false
    private var still = false
    private var fadeEndsAt = NONE
    private val opacity = FloatTransition(1f)
    private val inner = ColorTransition(0)
    private val outer = ColorTransition(0)

    // ActionGlowOverlay: the box, `fsbActionGlow` from its creation, `.active` from the next frame.
    private var box: GlowMath.Box? = null
    private var boxAt = 0L
    private var activeAt = NONE
    private var boxStill = false
    private val boxOpacity = FloatTransition(0f)
    private var boxEndsAt = NONE

    private var rippleAt = NONE
    private var rippleX = 0f
    private var rippleY = 0f

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility = GONE
    }

    /** `show(state)`: a glow on its way out comes back; a new one fades in over 0.6 s; then the state is set. */
    fun show(state: VisualSession.Glow, now: Long) {
        cancelFade(now)
        if (glowState == null) {
            glowState = state
            glowAt = now
            glowUnseen = true
            still = reduced()
            opacity.snap(1f)
            val look = look(state)
            inner.snap(look.inner)
            outer.snap(look.outer)
            live(state)
            return
        }
        setState(state, now)
    }

    /** `dismiss()`: the glow fades out over 0.5 s and is removed; with reduced motion it goes at once. */
    fun dismiss(now: Long) {
        if (glowState == null || fadeEndsAt != NONE) return
        if (reduced()) {
            endGlow()
            invalidate()
            return
        }
        // The fade starts from the opacity on screen, `vgIn` included.
        if (!opacity.running(now)) opacity.snap(glowOpacity(now))
        opacity.set(0f, now, FeedbackPainter.GLOW_OUT_MS, 0L, CssMotion.EASE)
        fadeEndsAt = now + FeedbackPainter.GLOW_OUT_MS
        invalidate()
    }

    /** `ActionGlowOverlay.show()`: any highlight goes at once, and this one fades in from the next frame. */
    fun showBox(target: OverlayBadge.Target, now: Long) {
        val next = GlowMath.highlight(
            target.bounds.left.toFloat(), target.bounds.top.toFloat(), target.bounds.right.toFloat(),
            target.bounds.bottom.toFloat(), target.editable, screenW(), screenH(), density,
        ) ?: return
        box = next
        boxAt = now
        activeAt = NONE
        boxEndsAt = NONE
        boxStill = reduced()
        boxOpacity.snap(0f)
        live(drawn ?: VisualSession.Glow.ACTING)
        postOnAnimation {
            if (box !== next) return@postOnAnimation
            val at = SystemClock.uptimeMillis()
            activeAt = at
            if (boxStill) boxOpacity.snap(1f) else boxOpacity.set(1f, at, FeedbackPainter.BOX_FADE_MS, 0L, CssMotion.EASE_OUT)
            invalidate()
        }
    }

    /** `ActionGlowOverlay.hide()`: the highlight fades out over 0.25 s and is removed 250 ms from now. */
    fun hideBox(now: Long) {
        if (box == null || boxEndsAt != NONE) return
        activeAt = NONE
        if (boxStill) boxOpacity.snap(0f) else boxOpacity.set(0f, now, FeedbackPainter.BOX_FADE_MS, 0L, CssMotion.EASE_OUT)
        boxEndsAt = now + FeedbackPainter.BOX_FADE_MS
        invalidate()
    }

    fun ripple(x: Int, y: Int, now: Long) {
        rippleAt = now
        rippleX = x.toFloat()
        rippleY = y.toFloat()
        live(drawn ?: VisualSession.Glow.ACTING)
    }

    override fun onDraw(canvas: Canvas) {
        val current = drawn ?: return
        val now = drawingTime
        val animate = ValueAnimator.areAnimatorsEnabled()
        if (fadeEndsAt != NONE && now >= fadeEndsAt) endGlow()
        if (boxEndsAt != NONE && now >= boxEndsAt) box = null
        if (rippleAt != NONE && now - rippleAt >= FeedbackPainter.MARK_MS) rippleAt = NONE
        // The motion setting changed under a running glow: `vgIn` stops, or stays stopped.
        if (glowState != null && still != reduced()) still = reduced()
        if (!quiet) {
            if (glowUnseen && glowState != null) {
                glowAt = now
                glowUnseen = false
            }
            drawGlow(canvas, now)
            getLocationOnScreen(origin)
            canvas.save()
            canvas.translate(-origin[0].toFloat(), -origin[1].toFloat())
            box?.let { b ->
                val pulse = if (boxStill) 0f else GlowMath.pulse(now - boxAt)
                val scale = if (boxStill || activeAt == NONE) 1f else GlowMath.appear(now - activeAt)
                painter.box(canvas, density, b, pulse, scale, boxOpacity.value(now), !boxStill)
            }
            if (rippleAt != NONE) {
                painter.ripple(canvas, density, maxOf(0L, now - rippleAt), animate,
                    current == VisualSession.Glow.ACTING, rippleX, rippleY)
            }
            canvas.restore()
        }
        // Frames run only while something moves; the loop stops with the last glow, highlight or ripple.
        when (val next = nextFrame(now, animate)) {
            NOW -> postInvalidateOnAnimation()
            NONE -> post { retire() }
            HELD -> Unit
            else -> postInvalidateDelayed(maxOf(1L, next - now))
        }
    }

    private fun drawGlow(canvas: Canvas, now: Long) {
        if (glowState == null || !settings.highlights) return
        val alpha = glowOpacity(now)
        if (alpha <= 0f) return
        painter.edge(canvas, width, height, density, FeedbackPainter.Edge(inner.value(now), outer.value(now), alpha))
    }

    /** `setState`: a glow on its way out stays on its way out; otherwise its ambient shadow eases to the new state over 0.5 s. */
    private fun setState(state: VisualSession.Glow, now: Long) {
        val current = glowState ?: return
        if (fadeEndsAt != NONE || current == state) return
        val look = look(state)
        glowState = state
        drawn = state
        inner.set(look.inner, now, FeedbackPainter.GLOW_EASE_MS, 0L, CssMotion.EASE)
        outer.set(look.outer, now, FeedbackPainter.GLOW_EASE_MS, 0L, CssMotion.EASE)
        invalidate()
    }

    /** `_cancelFade()`: `.out` comes off and the opacity heads back to 1. */
    private fun cancelFade(now: Long) {
        if (fadeEndsAt == NONE) return
        fadeEndsAt = NONE
        if (reduced()) opacity.snap(1f) else opacity.set(1f, now, FeedbackPainter.GLOW_OUT_MS, 0L, CssMotion.EASE)
    }

    /** The glow root's opacity: `vgIn` from 0 over 0.6 s, under any transition `.out` started. */
    private fun glowOpacity(now: Long): Float {
        val base = opacity.value(now)
        if (opacity.running(now) || still) return base
        val entering = CssMotion.once(now - glowAt, FeedbackPainter.GLOW_IN_MS, CssMotion.EASE) ?: return base
        return CssMotion.lerp(0f, base, entering).coerceIn(0f, 1f)
    }

    private fun endGlow() {
        glowState = null
        fadeEndsAt = NONE
        opacity.snap(1f)
    }

    private fun live(look: VisualSession.Glow) {
        drawn = look
        if (visibility != VISIBLE) visibility = VISIBLE
        invalidate()
    }

    /** Nothing is left to draw: the window shows nothing and no frame is asked for until the next show. */
    private fun retire() {
        if (glowState != null || box != null || rippleAt != NONE) return
        drawn = null
        visibility = GONE
    }

    /**
     * [NOW] while anything moves; else the time of the next change, [HELD] when something stays up
     * unchanged until it is told otherwise, or [NONE] when nothing is left.
     */
    private fun nextFrame(now: Long, animate: Boolean): Long {
        var next = NONE
        fun at(time: Long) {
            if (next == NONE || time < next) next = time
        }
        if (glowState != null) {
            // The ambient glow holds still between changes: it asks for frames only while it fades or eases.
            val easing = opacity.running(now) || inner.running(now) || outer.running(now)
            val entering = !still && now - glowAt < FeedbackPainter.GLOW_IN_MS
            if (settings.highlights && (easing || entering)) return NOW
            at(if (fadeEndsAt != NONE) fadeEndsAt else HELD)
        }
        if (box != null) {
            if (!boxStill || boxOpacity.running(now)) return NOW
            at(if (boxEndsAt != NONE) boxEndsAt else HELD)
        }
        if (rippleAt != NONE) {
            if (animate) return NOW
            at(rippleAt + FeedbackPainter.MARK_MS)
        }
        return next
    }

    private fun look(state: VisualSession.Glow) =
        if (state == VisualSession.Glow.ACTING) FeedbackPainter.ACTING_STATE else FeedbackPainter.THINKING_STATE

    private fun reduced() = !ValueAnimator.areAnimatorsEnabled()

    private fun screenW() = (width.takeIf { it > 0 } ?: resources.displayMetrics.widthPixels).toFloat()

    private fun screenH() = (height.takeIf { it > 0 } ?: resources.displayMetrics.heightPixels).toFloat()
}
