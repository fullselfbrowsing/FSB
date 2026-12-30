package com.fullselfbrowsing.phone.act

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.net.Uri
import android.graphics.Path
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.ScrollChoice
import com.fullselfbrowsing.phone.project.Scrollers
import com.fullselfbrowsing.phone.safety.AppAccess

class PlatformGestureSink(
    private val service: AccessibilityService,
) : GestureSink {
    var feedback: (android.graphics.Rect?, Int, Int, Boolean) -> Unit = { _, _, _, _ -> }
    var performOn: (String?, (AccessibilityNodeInfo) -> Boolean) -> Boolean = { _, _ -> false }
    var boundsOf: (String) -> android.graphics.Rect? = { null }
    // The list a scroll moves (LiveTree.scrollTarget), and running a scroll action on it (LiveTree.scrollWith).
    var scrollTargetOf: (String?, Boolean) -> ScrollChoice = { _, _ -> ScrollChoice.NoScroller }
    var scrollWith: (ScrollChoice.Target, (AccessibilityNodeInfo) -> Boolean) -> Boolean = { _, _ -> false }
    // The lists a scroll to an edge works through (LiveTree.scrollChain).
    var scrollChainOf: (ScrollChoice.Target, Boolean) -> List<Scrollers.ListState>? = { _, _ -> null }
    var surfaceProtected: () -> Boolean = { false }
    /**
     * [surfaceProtected] for what only leaves the app in front: Home, a launch and a web address. It lets them go from
     * FSB's own control panel once its owner has left it alone (quick task 261221-5vr).
     */
    var leaveProtected: () -> Boolean = { surfaceProtected() }
    /**
     * Asked before any gesture is sent: false refuses it, and the call answers gesture_blocked. A session FSB unlocked
     * itself sends none, and goes on (quick task 261221-5vr).
     */
    var beforeGesture: () -> Boolean = { true }
    // The platform's global actions (Back, Home, Recents). A seam, so which action each key name
    // asks for can be checked on the JVM without a running service.
    var globalAction: (Int) -> Boolean = { action -> service.performGlobalAction(action) }
    /**
     * A gesture is about to be sent, over these screen bounds, and it has ended. The overlay's drag
     * target stands aside in between, so the agent's own touches reach the app below the pill.
     */
    var inputStart: (android.graphics.Rect?) -> Unit = {}
    var inputDone: () -> Unit = {}
    /**
     * True when a touch starting at this point would reach a window of an app that is not Auto, or a window of one of
     * Android's two system screens other than [approvedScreen]. No tap or stroke starts there, whatever asked for it:
     * a ref's fallback tap or a swipe through the middle of the screen included (review CR-01 of quick task
     * 261216-600, review CR-02 of quick task 261216-pn4). A window that cannot be read yet is waited for briefly, which
     * only a drag may do: a tap is decided by what stands under it, and a dialog that opened since is not what was decided
     * on (quick task 261228-prh).
     */
    var pointRefused: (Int, Int) -> Boolean = { _, _ -> false }
    /**
     * [pointRefused] with one read of the windows and no wait, for a tap and for the check just before a gesture is sent. A
     * window that cannot be read there is refused. Until it is set, it is [pointRefused] (quick task 261216-pn4, round 3).
     */
    var pointRefusedNow: (Int, Int) -> Boolean = { x, y -> pointRefused(x, y) }
    // Set by the executor's thread around one approved dispatch, and read where each stroke starts.
    @Volatile
    override var approvedScreen: String? = null
    private val held = java.util.concurrent.ConcurrentHashMap.newKeySet<Runnable>()
    private var armedRef: String? = null
    private var armedX = 0
    private var armedY = 0
    private var dragStartX = 0
    private var dragStartY = 0
    private var dragEndX = 0
    private var dragEndY = 0
    private var dragSteps = 1
    // Written by a stop or a touch on the main thread and read by the thread that runs the action.
    @Volatile
    private var didPerform = false
    @Volatile
    private var generation = 0
    @Volatile
    private var inFlight: GestureWait? = null
    @Volatile
    private var edge = false
    @Volatile
    private var unsure = false
    @Volatile
    private var refused = false
    @Volatile
    private var shortNote: String? = null
    @Volatile
    private var safeRange: Bounds? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun arm(ref: String?, x: Int, y: Int) {
        armedRef = ref
        armedX = x
        armedY = y
        didPerform = false
        edge = false
        unsure = false
        refused = false
        shortNote = null
        safeRange = null
    }

    override fun atEdge(): Boolean = edge

    override fun unconfirmed(): Boolean = unsure

    override fun blocked(): Boolean = refused

    override fun note(): String? = shortNote

    override fun outside(): Bounds? = safeRange

    /** Whether a gesture may be sent now. One that may not is remembered for [blocked]. */
    private fun mayGesture(): Boolean = beforeGesture().also { if (!it) refused = true }

    override fun armDrag(startX: Int, startY: Int, endX: Int, endY: Int, steps: Int) {
        dragStartX = startX
        dragStartY = startY
        dragEndX = endX
        dragEndY = endY
        dragSteps = steps
    }

    override fun performed(): Boolean = didPerform

    override fun click() {
        didPerform = performOn(armedRef) { node ->
            val hit = node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            if (hit) {
                val bounds = android.graphics.Rect().also(node::getBoundsInScreen)
                feedback(bounds, bounds.centerX(), bounds.centerY(), true)
            }
            hit || tap(node)
        }
    }

    override fun longClick() {
        didPerform = performOn(armedRef) { node ->
            val hit = node.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)
            if (hit) {
                val bounds = android.graphics.Rect().also(node::getBoundsInScreen)
                feedback(bounds, bounds.centerX(), bounds.centerY(), true)
            }
            hit || hold(node)
        }
        if (!didPerform && (armedX != 0 || armedY != 0)) {
            didPerform = dispatchTap(armedX, armedY, longPressMs())
        }
    }

    override fun tapCentre() {
        didPerform = performOn(armedRef) { node -> tap(node) }
        if (!didPerform && (armedX != 0 || armedY != 0)) {
            didPerform = dispatchTap(armedX, armedY, 40)
        }
    }

    /** Both taps go in one gesture on one point, so the app reads a double tap and not two single taps. */
    override fun doubleTap() {
        didPerform = performOn(armedRef) { node ->
            val rect = android.graphics.Rect()
            node.getBoundsInScreen(rect)
            rect.width() > 0 && rect.height() > 0 && dispatchDoubleTap(rect.centerX(), rect.centerY())
        }
        if (!didPerform && armedRef.isNullOrBlank() && (armedX != 0 || armedY != 0)) {
            didPerform = dispatchDoubleTap(armedX, armedY)
        }
    }

    override fun doubleTapAt(x: Int, y: Int) {
        didPerform = dispatchDoubleTap(x, y)
    }

    override fun setText(text: String): Boolean {
        didPerform = performOn(armedRef) { node ->
            val args = Bundle()
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args).also { changed ->
                if (changed) {
                    val bounds = android.graphics.Rect().also(node::getBoundsInScreen)
                    feedback(bounds, bounds.centerX(), bounds.centerY(), false)
                }
            }
        }
        return didPerform
    }

    override fun imeCommit(text: String) {
        didPerform = commitIme(text)
    }

    override fun editorAction() {
        didPerform = performOn(armedRef) { node ->
            node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
        }
        if (!didPerform) didPerform = sendKey(KeyEvent.KEYCODE_ENTER)
    }

    override fun enterKey() {
        editorAction()
    }

    override fun focus() {
        didPerform = performOn(armedRef) { node ->
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS) ||
                node.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS)
        }
    }

    override fun setSelection(start: Int, end: Int) {
        didPerform = performOn(armedRef) { node ->
            val args = Bundle()
            args.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, start)
            args.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, end)
            node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, args)
        }
    }

    override fun scroll(forward: Boolean) = scrollBy(forward, 0)

    override fun scrollBy(forward: Boolean, amount: Int) {
        didPerform = !surfaceProtected() && scrollOnce(forward, amount, scrollTargetOf(armedRef, forward))
    }

    /**
     * Scrolls a list until it can move no further that way, or for [EDGE_MAX_MS]. The list is chosen once, with the
     * containers around it, so a list that reaches its end does not hand over to another one. A list already at that
     * end is left alone and reported as there. The loop stops when the person touches the screen or the agent is
     * stopped. The note says whether the edge was reached (quick task 261221-6gm).
     */
    override fun scrollToEdge(forward: Boolean) {
        if (surfaceProtected()) {
            didPerform = false
            return
        }
        val target = when (val choice = scrollTargetOf(armedRef, forward)) {
            is ScrollChoice.Target -> choice
            ScrollChoice.AtEdge -> {
                edge = true
                didPerform = false
                return
            }
            ScrollChoice.NoScroller -> {
                didPerform = swipeThrough(safeArea(), forward, 0, null)
                if (didPerform) shortNote = "swiped once: the phone sees no list here, so it cannot tell where the end is"
                return
            }
            ScrollChoice.Missing -> {
                didPerform = false
                return
            }
        }
        val seen = generation
        val until = SystemClock.uptimeMillis() + EDGE_MAX_MS
        val swiped = HashSet<String>()
        val jumped = HashSet<String>()
        val run = EdgeLoop.toEdge(
            maxSteps = EDGE_STEPS,
            stillOurs = { seen == generation && !surfaceProtected() },
            timeLeft = { SystemClock.uptimeMillis() < until },
            look = { scrollChainOf(target, forward) },
            push = { list ->
                val own = list.key !in swiped && scrollWith(list.target) { node ->
                    node.performAction(scrollAction(forward), if (jumped.add(list.key)) wholeWay(node) else null)
                }
                if (own) true else {
                    // The list refused its scroll action. A swipe moves it, while it says it can still move.
                    swiped += list.key
                    swipeThrough(areaOf(list.target.node), forward, 0, null)
                }
            },
            pause = ::pauseBetween,
        )
        val end = if (forward) "bottom" else "top"
        when (run.end) {
            EdgeLoop.End.EDGE -> if (run.moves == 0) edge = true else shortNote = "at the $end"
            EdgeLoop.End.CUT -> shortNote = "not at the $end yet: this call stops after ${EDGE_MAX_MS / 1000} seconds. Send it again to go on"
            EdgeLoop.End.STILL -> shortNote = "the list stopped moving but says there is more: read the screen to see whether this is the $end"
            EdgeLoop.End.STUCK, EdgeLoop.End.GONE -> shortNote = "not at the $end: the list stopped taking the scroll"
        }
        didPerform = run.moves > 0 && seen == generation
    }

    /** Asks a list that takes an amount (Android 15) to go all the way in one step. Null for any other list. */
    private fun wholeWay(node: AccessibilityNodeInfo): Bundle? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM || !node.isGranularScrollingSupported) return null
        return Bundle().apply {
            putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_SCROLL_AMOUNT_FLOAT, Float.POSITIVE_INFINITY)
        }
    }

    /** The wait between two steps of one scroll. False on the main thread, which may not wait. */
    private fun pauseBetween(): Boolean {
        if (Looper.myLooper() == Looper.getMainLooper()) return false
        SystemClock.sleep(EDGE_PAUSE_MS)
        return true
    }

    /**
     * Brings the armed ref fully into view. The list moves only as far as it needs to, and a node that is
     * already whole on screen does not move it, as the browser's scrollIntoView does.
     */
    override fun showOnScreen() {
        didPerform = performOn(armedRef) { node ->
            node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id) ||
                node.isVisibleToUser
        }
    }

    /**
     * One scroll: the list's own scroll action when it takes one, otherwise swipes through the middle of the
     * list, or of the screen when nothing on it scrolls. Swipes of [amount] pixels when the caller asked for
     * a distance. A list already at its end that way is not swiped: that would pull to refresh, or open the
     * notification shade or the app drawer. Where no gesture may be sent, a distance goes by [scrollWithoutSwipe].
     */
    private fun scrollOnce(forward: Boolean, amount: Int, choice: ScrollChoice): Boolean {
        return when (choice) {
            is ScrollChoice.Target -> when {
                amount > 0 && !beforeGesture() -> scrollWithoutSwipe(forward, amount, choice)
                else -> (amount <= 0 && scrollWith(choice) { node -> node.performAction(scrollAction(forward)) }) ||
                    swipeThrough(areaOf(choice.node), forward, amount, choice)
            }
            ScrollChoice.AtEdge -> {
                edge = true
                false
            }
            ScrollChoice.NoScroller -> swipeThrough(safeArea(), forward, amount, null)
            ScrollChoice.Missing -> false
        }
    }

    /**
     * Scrolls [list] by [amount] pixels with its own scroll action, in a session FSB unlocked itself. A list that takes
     * an amount (Android 15) moves that far. Any other moves a page for each screen height of it, and the result says
     * so. A list that takes no scroll action needs a gesture, so the call is refused as one.
     */
    private fun scrollWithoutSwipe(forward: Boolean, amount: Int, list: ScrollChoice.Target): Boolean {
        val action = scrollAction(forward)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            val height = areaOf(list.node).height.coerceAtLeast(1)
            val exact = scrollWith(list) { node ->
                node.isGranularScrollingSupported && node.performAction(
                    action,
                    Bundle().apply { putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_SCROLL_AMOUNT_FLOAT, amount.toFloat() / height) },
                )
            }
            if (exact) return true
        }
        val pages = ScrollPaths.pages(amount, service.resources?.displayMetrics?.heightPixels ?: 0)
        val seen = generation
        val moves = EdgeLoop.run(
            maxSteps = pages,
            stillOurs = { seen == generation && !surfaceProtected() },
            step = { scrollWith(list) { node -> node.performAction(action) } },
            pause = ::pauseBetween,
        )
        if (moves == 0) {
            refused = true
            return false
        }
        shortNote = "scrolled by pages, $moves of $pages: a session FSB unlocked sends no swipe"
        return seen == generation
    }

    /**
     * Swipes through [area]. Each swipe after the first runs only while the list still says it can move that
     * way. A long amount cut short by the swipe cap says how far it went.
     */
    private fun swipeThrough(area: Area, forward: Boolean, amount: Int, list: ScrollChoice.Target?): Boolean {
        if (!mayGesture()) return false
        val inside = area.inside(safeArea()) ?: return false
        val plan = ScrollPaths.swipes(inside, forward, amount, minTravel())
        if (plan.paths.isEmpty()) return false
        val seen = generation
        var done = 0
        for ((index, path) in plan.paths.withIndex()) {
            if (seen != generation) return false
            if (index > 0 && list != null && scrollTargetOf(armedRef, forward) !is ScrollChoice.Target) break
            if (!dragPath(path, DRAG_MS)) return done > 0
            done += 1
        }
        if (amount > 0 && (done < plan.paths.size || plan.moved < amount)) {
            shortNote = "moved about ${plan.moved * done / plan.paths.size} of $amount px"
        }
        return true
    }

    private fun scrollAction(forward: Boolean): Int =
        if (forward) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD

    private fun areaOf(node: com.fullselfbrowsing.phone.project.UiNode): Area =
        Area(node.bounds.left, node.bounds.top, node.bounds.right, node.bounds.bottom)

    /**
     * The screen in real pixels, the space every coordinate tool uses, without the edges where a swipe is a
     * system gesture: the status bar and shade at the top, Home at the bottom, Back at the sides. The edges
     * are at least a floor wide, for phones that report no gesture insets.
     */
    private fun safeArea(): Area {
        val density = service.resources?.displayMetrics?.density?.takeIf { it > 0f } ?: 1f
        val floorY = (EDGE_FLOOR_Y_DP * density).toInt()
        val floorX = (EDGE_FLOOR_X_DP * density).toInt()
        return try {
            val metrics = service.getSystemService(WindowManager::class.java).currentWindowMetrics
            val bounds = metrics.bounds
            val insets = metrics.windowInsets.getInsets(
                WindowInsets.Type.systemGestures() or WindowInsets.Type.mandatorySystemGestures() or
                    WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars(),
            )
            Area(
                bounds.left + maxOf(insets.left, floorX),
                bounds.top + maxOf(insets.top, floorY),
                bounds.right - maxOf(insets.right, floorX),
                bounds.bottom - maxOf(insets.bottom, floorY),
            )
        } catch (_: RuntimeException) {
            val metrics = service.resources.displayMetrics
            Area(floorX, floorY, metrics.widthPixels - floorX, metrics.heightPixels - floorY)
        }
    }

    /** Twice the touch slop: a finger that moves less than the slop is a tap to Android. */
    private fun minTravel(): Int {
        val slop = try {
            ViewConfiguration.get(service)?.scaledTouchSlop ?: 0
        } catch (_: RuntimeException) {
            0
        }
        val fallback = ((service.resources?.displayMetrics?.density ?: 1f) * DEFAULT_SLOP_DP).toInt()
        return 2 * (if (slop > 0) slop else fallback).coerceAtLeast(1)
    }

    override fun globalBack() {
        didPerform = !surfaceProtected() && globalAction(AccessibilityService.GLOBAL_ACTION_BACK)
    }

    /**
     * Stops the gesture in flight. Its wait ends at once, so a stop on the main thread does not sit out the
     * gesture's time while the action thread holds the session.
     */
    override fun cancelInFlight() {
        generation += 1
        didPerform = false
        inFlight?.abandon()
        mainHandler.removeCallbacksAndMessages(null)
        // A result callback cleared above would never end its hold on the overlay.
        held.toList().forEach { it.run() }
    }

    override fun stroke(x: Int, y: Int, durationMs: Long) {
        didPerform = dispatchTap(x, y, durationMs)
    }

    override fun drag(startX: Int, startY: Int, endX: Int, endY: Int) {
        didPerform = clearOfEdges(DragPath(startX, startY, endX, endY), safeArea()) &&
            dragPath(DragPath(startX, startY, endX, endY), DRAG_MS)
    }

    /**
     * Whether both ends of a drag keep off the edges where Android reads a system gesture: a drag that starts there is
     * Back, Home or the notification shade, and the app gets none of it. One that does not is not sent, and
     * [outside] gives the range that is clear (quick task 261221-6gm).
     */
    private fun clearOfEdges(path: DragPath, safe: Area): Boolean {
        if (safe.holds(path.fromX, path.fromY) && safe.holds(path.toX, path.toY)) return true
        safeRange = Bounds(safe.left, safe.top, safe.right - 1, safe.bottom - 1)
        return false
    }

    /**
     * A wheel scroll, as the browser reads it: a positive deltaY scrolls down, so the finger moves up.
     * Both ends stay inside the safe area, and a delta too small to be more than a tap is not sent.
     */
    override fun scrollAt(x: Int, y: Int, deltaX: Int, deltaY: Int) {
        val path = ScrollPaths.wheel(x, y, deltaX, deltaY, safeArea(), minTravel())
        didPerform = path != null && dragPath(path, DRAG_MS)
    }

    /**
     * drag_variable_speed: one stroke from the armed start to the armed end over [steps] slices. The browser
     * moves the mouse in steps with pauses between them; a phone stroke moves at one speed, so the steps set
     * how long the drag takes.
     */
    override fun continueStroke(steps: Int) {
        if (steps < 2 || steps > 20) {
            didPerform = false
            return
        }
        val path = DragPath(dragStartX, dragStartY, dragEndX, dragEndY)
        didPerform = clearOfEdges(path, safeArea()) && dragPath(path, STEP_MS * steps)
    }

    override fun home() {
        didPerform = !leaveProtected() && globalAction(AccessibilityService.GLOBAL_ACTION_HOME)
    }

    private fun recents() {
        didPerform = !surfaceProtected() && globalAction(AccessibilityService.GLOBAL_ACTION_RECENTS)
    }

    override fun openUrl(url: String, tab: String) {
        val parsed = try {
            Uri.parse(url)
        } catch (_: Exception) {
            null
        }
        if (leaveProtected() || parsed == null || (parsed.scheme != "https" && parsed.scheme != "http")) {
            didPerform = false
            return
        }
        // The backstop: no app to open it, or one the owner set to Off or Ask, and nothing opens.
        val handlers = UrlHandlers.of(service.packageManager, url)
        if (handlers.isEmpty() || AppAccess.refusingHandler(handlers) != null) {
            didPerform = false
            return
        }
        service.startActivity(UrlHandlers.viewIntent(parsed, tab))
        didPerform = true
    }

    override fun launch(packageName: String) {
        if (leaveProtected() || AppAccess.answerTarget(packageName) != null) {
            didPerform = false
            return
        }
        val intent = service.packageManager.getLaunchIntentForPackage(packageName)
        if (intent == null) {
            didPerform = false
            return
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        service.startActivity(intent)
        didPerform = true
    }

    override fun dragRefs(source: String, target: String) {
        val from = boundsOf(source)
        val to = boundsOf(target)
        if (from == null || to == null) {
            didPerform = false
            return
        }
        val safe = safeArea()
        // The finger goes down inside the element and off the system's edges. Only its start is a system gesture, so
        // an element that lies wholly on an edge can still be dropped on.
        val start = ScrollPaths.grip(Area(from.left, from.top, from.right, from.bottom), safe)
        if (start == null) {
            safeRange = Bounds(safe.left, safe.top, safe.right - 1, safe.bottom - 1)
            didPerform = false
            return
        }
        val end = ScrollPaths.grip(Area(to.left, to.top, to.right, to.bottom), safe) ?: (to.centerX() to to.centerY())
        didPerform = dragPath(DragPath(start.first, start.second, end.first, end.second), DRAG_MS)
    }

    override fun key(name: String): Boolean {
        val normalized = name.lowercase()
        didPerform = when (normalized) {
            "enter", "keycode_enter" -> {
                editorAction()
                didPerform
            }
            "back", "keycode_back" -> {
                globalBack()
                didPerform
            }
            "home", "keycode_home" -> {
                home()
                didPerform
            }
            "recents", "keycode_app_switch" -> {
                recents()
                didPerform
            }
            "dpad_down", "dpad_right" -> !surfaceProtected() && scrollKey(true)
            "dpad_up", "dpad_left" -> !surfaceProtected() && scrollKey(false)
            else -> {
                val code = keyCode(normalized) ?: return false
                sendKey(code)
            }
        }
        return didPerform
    }

    /** A direction key moves the list one step with its own action. A list already at that end takes the key and does not move. */
    private fun scrollKey(forward: Boolean): Boolean {
        return when (val choice = scrollTargetOf(armedRef, forward)) {
            is ScrollChoice.Target -> scrollWith(choice) { node -> node.performAction(scrollAction(forward)) }
            ScrollChoice.AtEdge -> true
            else -> false
        }
    }

    /**
     * Sends a gesture and, off the main thread, waits until the platform says it finished, so the result
     * is known before the screen is compared. A gesture that was cancelled, or that outlived the stop of
     * the agent, did not happen. One the platform took and never confirmed is marked unconfirmed: it may
     * have run, and the agent is told so instead of being invited to send it again.
     *
     * [start] is the point where the stroke goes down, checked again with [pointRefusedNow] once the pill has
     * stood aside: a window that came to the front during that wait gets no touch the check before it never
     * saw (quick task 261216-pn4, re-review WR-01). Null for a stroke's continuation, which stays in the window
     * its first part went down in. [seen] is the generation the caller read before its own first window check,
     * which may wait. A stop, a pause or the owner's touch in any of those waits changes it, and it and FSB's
     * own screens are read last, after every wait and just before the send (round 3 WR-01).
     */
    fun dispatch(gesture: GestureDescription, strokes: Int, durationMs: Long, start: Pair<Int, Int>?, seen: Int): Boolean {
        if (surfaceProtected() || strokes <= 0 || strokes > 20 || durationMs > 60_000L) return false
        if (!mayGesture()) return false
        val release = hold(gesture, durationMs)
        val wait = GestureWait()
        inFlight = wait
        val refused = start != null && pointRefusedNow(start.first, start.second)
        val stale = refused || seen != generation || surfaceProtected()
        val sent = !stale && try {
            service.dispatchGesture(
                gesture,
                object : AccessibilityService.GestureResultCallback() {
                    override fun onCompleted(gestureDescription: GestureDescription?) {
                        release.run()
                        if (seen == generation) wait.completed() else wait.cancelled()
                    }

                    override fun onCancelled(gestureDescription: GestureDescription?) {
                        release.run()
                        wait.cancelled()
                    }
                },
                mainHandler,
            )
        } catch (_: RuntimeException) {
            false
        }
        if (!sent) {
            release.run()
            if (inFlight === wait) inFlight = null
            return false
        }
        if (Looper.myLooper() == Looper.getMainLooper()) return true
        val end = wait.await(durationMs + GESTURE_GRACE_MS)
        if (inFlight === wait) inFlight = null
        if (end == GestureEnd.UNCONFIRMED) unsure = true
        return end == GestureEnd.DONE && seen == generation
    }

    /**
     * Holds the overlay's drag target out of the way for one gesture. The hold ends once: on the
     * gesture's result, a refused dispatch, [cancelInFlight], or a timer past the gesture's length.
     */
    private fun hold(gesture: GestureDescription, durationMs: Long): Runnable {
        inputStart(strokeBounds(gesture))
        val done = java.util.concurrent.atomic.AtomicBoolean(false)
        lateinit var release: Runnable
        release = Runnable {
            if (done.compareAndSet(false, true)) {
                held.remove(release)
                mainHandler.removeCallbacks(release)
                inputDone()
            }
        }
        held.add(release)
        mainHandler.postDelayed(release, durationMs + INPUT_GRACE_MS)
        return release
    }

    /** Every stroke's path inside one box. A tap or a straight swipe has no area, so RectF.union would skip it. */
    private fun strokeBounds(gesture: GestureDescription): android.graphics.Rect? {
        if (gesture.strokeCount <= 0) return null
        val bounds = android.graphics.RectF()
        var left = Float.MAX_VALUE
        var top = Float.MAX_VALUE
        var right = -Float.MAX_VALUE
        var bottom = -Float.MAX_VALUE
        for (i in 0 until gesture.strokeCount) {
            gesture.getStroke(i).path.computeBounds(bounds, true)
            left = minOf(left, bounds.left)
            top = minOf(top, bounds.top)
            right = maxOf(right, bounds.right)
            bottom = maxOf(bottom, bounds.bottom)
        }
        return android.graphics.Rect(
            kotlin.math.floor(left).toInt() - 1, kotlin.math.floor(top).toInt() - 1,
            kotlin.math.ceil(right).toInt() + 1, kotlin.math.ceil(bottom).toInt() + 1,
        )
    }

    /** A stroke, or null when the platform refuses its path (negative coordinates, for one). */
    private fun strokeOf(
        path: Path,
        startMs: Long,
        durationMs: Long,
        willContinue: Boolean = false,
    ): GestureDescription.StrokeDescription? {
        return try {
            GestureDescription.StrokeDescription(path, startMs, durationMs, willContinue)
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    private fun tap(node: AccessibilityNodeInfo): Boolean {
        val rect = android.graphics.Rect()
        node.getBoundsInScreen(rect)
        if (rect.width() <= 0 || rect.height() <= 0) return false
        return dispatchTap(rect.centerX(), rect.centerY(), 50)
    }

    private fun hold(node: AccessibilityNodeInfo): Boolean {
        val rect = android.graphics.Rect()
        node.getBoundsInScreen(rect)
        if (rect.width() <= 0 || rect.height() <= 0) return false
        return dispatchTap(rect.centerX(), rect.centerY(), longPressMs())
    }

    /** Past the phone's own Touch and hold delay, or the press would be read as a tap (quick task 261221-6gm). */
    private fun longPressMs(): Long =
        (ViewConfiguration.getLongPressTimeout() + LONG_PRESS_EXTRA_MS).coerceIn(MIN_LONG_PRESS_MS, MAX_LONG_PRESS_MS)

    private fun dispatchTap(x: Int, y: Int, durationMs: Long): Boolean {
        // Read before any check, so that a stop or the owner's touch during one is seen.
        val seen = generation
        if (durationMs <= 0 || durationMs > 60_000L || pointRefusedNow(x, y)) return false
        val path = Path()
        path.moveTo(x.toFloat(), y.toFloat())
        val stroke = strokeOf(path, 0, durationMs) ?: return false
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatch(gesture, 1, durationMs, x to y, seen).also { hit ->
            if (hit) feedback(armedRef?.let(boundsOf), x, y, true)
        }
    }

    private fun dispatchDoubleTap(x: Int, y: Int): Boolean {
        val seen = generation
        if (pointRefusedNow(x, y)) return false
        val path = Path()
        path.moveTo(x.toFloat(), y.toFloat())
        val first = strokeOf(path, 0, TAP_MS) ?: return false
        val second = strokeOf(path, TAP_MS + DOUBLE_TAP_GAP_MS, TAP_MS) ?: return false
        val gesture = GestureDescription.Builder().addStroke(first).addStroke(second).build()
        return dispatch(gesture, 2, 2 * TAP_MS + DOUBLE_TAP_GAP_MS, x to y, seen).also { hit ->
            if (hit) feedback(armedRef?.let(boundsOf), x, y, true)
        }
    }

    /**
     * Drags along [path] over [moveMs], then holds still at the end before lifting. A finger that lifts while
     * still moving flings the list on past where the drag ended; one that has stopped does not, so a scroll
     * moves the distance it was given. A path shorter than twice the touch slop is not sent: Android would
     * read it as a tap on whatever is under it.
     */
    private fun dragPath(path: DragPath, moveMs: Long): Boolean {
        // The window under the start takes every touch of the stroke. A stop from here on sends neither part.
        val seen = generation
        if (!path.travels(minTravel()) || pointRefused(path.fromX, path.fromY)) return false
        val line = Path()
        line.moveTo(path.fromX.toFloat(), path.fromY.toFloat())
        line.lineTo(path.toX.toFloat(), path.toY.toFloat())
        // The main thread cannot wait for the move to end, and a hold sent while it runs would cancel it.
        val onMain = Looper.myLooper() == Looper.getMainLooper()
        val move = strokeOf(line, 0, moveMs, willContinue = !onMain) ?: return false
        val first = GestureDescription.Builder().addStroke(move).build()
        if (!dispatch(first, 1, moveMs, path.fromX to path.fromY, seen)) return false
        if (onMain) return true
        val still = Path()
        still.moveTo(path.toX.toFloat(), path.toY.toFloat())
        val tail = try {
            move.continueStroke(still, 0, HOLD_MS, false)
        } catch (_: RuntimeException) {
            null
        } ?: return false
        return dispatch(GestureDescription.Builder().addStroke(tail).build(), 1, HOLD_MS, start = null, seen = seen)
    }

    private fun commitIme(text: String): Boolean {
        if (surfaceProtected() || Build.VERSION.SDK_INT < 33) return false
        val connection = service.inputMethod?.currentInputConnection ?: return false
        connection.commitText(text, 1, null)
        return true
    }

    private fun sendKey(code: Int): Boolean {
        if (surfaceProtected() || Build.VERSION.SDK_INT < 33) return false
        val connection = service.inputMethod?.currentInputConnection ?: return false
        connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        return true
    }

    private fun keyCode(name: String): Int? {
        return when (name) {
            "enter" -> KeyEvent.KEYCODE_ENTER
            "del", "delete", "backspace" -> KeyEvent.KEYCODE_DEL
            "tab" -> KeyEvent.KEYCODE_TAB
            "space" -> KeyEvent.KEYCODE_SPACE
            "escape", "esc" -> KeyEvent.KEYCODE_ESCAPE
            else -> name.removePrefix("keycode_").toIntOrNull()
        }
    }

    // Internal so ActionExecutor.longestRunMs counts a gesture's time from these same numbers (review A-WR-02).
    internal companion object {
        /** The most one scroll to an edge takes before it says how far it got. The step count is only a backstop. */
        const val EDGE_MAX_MS = 3_000L
        const val EDGE_STEPS = 40
        const val EDGE_PAUSE_MS = 150L
        const val LONG_PRESS_EXTRA_MS = 200L
        const val MIN_LONG_PRESS_MS = 600L
        const val MAX_LONG_PRESS_MS = 2_000L
        const val GESTURE_GRACE_MS = 500L
        const val DRAG_MS = 300L
        const val STEP_MS = 50L
        // Long enough that Android reads the finger as stopped (40 ms), so it lifts without a fling.
        const val HOLD_MS = 120L
        const val TAP_MS = 40L
        // Well inside the 300 ms double-tap window, and longer than its 40 ms minimum.
        const val DOUBLE_TAP_GAP_MS = 100L
        const val DEFAULT_SLOP_DP = 8f
        const val EDGE_FLOOR_Y_DP = 56f
        const val EDGE_FLOOR_X_DP = 32f
    }
}

/** How long past a gesture's own length its hold on the overlay can last if no result ever comes. */
private const val INPUT_GRACE_MS = 2_000L
