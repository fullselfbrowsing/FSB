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
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.fullselfbrowsing.phone.safety.NoGoList

class PlatformGestureSink(
    private val service: AccessibilityService,
) : GestureSink {
    var feedback: (android.graphics.Rect?, Int, Int, Boolean) -> Unit = { _, _, _, _ -> }
    var performOn: (String?, (AccessibilityNodeInfo) -> Boolean) -> Boolean = { _, _ -> false }
    var boundsOf: (String) -> android.graphics.Rect? = { null }
    var surfaceProtected: () -> Boolean = { false }
    // The platform's global actions (Back, Home, Recents). A seam, so which action each key name
    // asks for can be checked on the JVM without a running service.
    var globalAction: (Int) -> Boolean = { action -> service.performGlobalAction(action) }
    /**
     * A gesture is about to be sent, over these screen bounds, and it has ended. The overlay's drag
     * target stands aside in between, so the agent's own touches reach the app below the pill.
     */
    var inputStart: (android.graphics.Rect?) -> Unit = {}
    var inputDone: () -> Unit = {}
    private val held = java.util.concurrent.ConcurrentHashMap.newKeySet<Runnable>()
    private var armedRef: String? = null
    private var armedX = 0
    private var armedY = 0
    private var dragStartX = 0
    private var dragStartY = 0
    private var dragEndX = 0
    private var dragEndY = 0
    private var dragSteps = 1
    private var didPerform = false
    private var generation = 0
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun arm(ref: String?, x: Int, y: Int) {
        armedRef = ref
        armedX = x
        armedY = y
    }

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
            node.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK) || hold(node)
        }
        if (!didPerform && (armedX != 0 || armedY != 0)) {
            didPerform = dispatchTap(armedX, armedY, 400)
        }
    }

    override fun tapCentre() {
        didPerform = performOn(armedRef) { node -> tap(node) }
        if (!didPerform && (armedX != 0 || armedY != 0)) {
            didPerform = dispatchTap(armedX, armedY, 40)
        }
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

    override fun scroll(forward: Boolean) {
        val action = if (forward) {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        } else {
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        }
        didPerform = performOn(armedRef) { node -> node.performAction(action) }
    }

    override fun globalBack() {
        didPerform = !surfaceProtected() && globalAction(AccessibilityService.GLOBAL_ACTION_BACK)
    }

    override fun cancelInFlight() {
        generation += 1
        didPerform = false
        mainHandler.removeCallbacksAndMessages(null)
        // A result callback cleared above would never end its hold on the overlay.
        held.toList().forEach { it.run() }
    }

    override fun stroke(x: Int, y: Int, durationMs: Long) {
        didPerform = dispatchTap(x, y, durationMs)
    }

    override fun drag(startX: Int, startY: Int, endX: Int, endY: Int) {
        didPerform = dragBetween(startX, startY, endX, endY)
    }

    override fun scrollAt(x: Int, y: Int, deltaX: Int, deltaY: Int) {
        didPerform = dragBetween(x, y, x + deltaX, y + deltaY)
    }

    override fun continueStroke(steps: Int) {
        if (steps <= 0 || steps > 20) {
            didPerform = false
            return
        }
        val seen = generation
        val slice = 50L
        val duration = slice * steps
        if (duration > 60_000L) {
            didPerform = false
            return
        }
        val first = Path()
        first.moveTo(dragStartX.toFloat(), dragStartY.toFloat())
        var stroke = GestureDescription.StrokeDescription(first, 0, slice, steps > 1)
        for (step in 1 until steps) {
            if (seen != generation) {
                didPerform = false
                return
            }
            val x = dragStartX + (dragEndX - dragStartX) * step / steps
            val y = dragStartY + (dragEndY - dragStartY) * step / steps
            val next = Path()
            next.moveTo(x.toFloat(), y.toFloat())
            stroke = continued(stroke, next, slice)
        }
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        didPerform = dispatch(gesture, steps, duration)
    }

    override fun home() {
        didPerform = !surfaceProtected() && globalAction(AccessibilityService.GLOBAL_ACTION_HOME)
    }

    private fun recents() {
        didPerform = !surfaceProtected() && globalAction(AccessibilityService.GLOBAL_ACTION_RECENTS)
    }

    override fun openUrl(url: String) {
        val parsed = try {
            Uri.parse(url)
        } catch (_: Exception) {
            null
        }
        if (surfaceProtected() || parsed == null || (parsed.scheme != "https" && parsed.scheme != "http")) {
            didPerform = false
            return
        }
        val intent = Intent(Intent.ACTION_VIEW, parsed).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        service.startActivity(intent)
        didPerform = true
    }

    override fun launch(packageName: String) {
        if (surfaceProtected() || NoGoList.refuses(packageName)) {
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
        didPerform = dragBetween(from.centerX(), from.centerY(), to.centerX(), to.centerY())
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
            "dpad_down", "dpad_right" -> performOn(armedRef) { node ->
                node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            }
            "dpad_up", "dpad_left" -> performOn(armedRef) { node ->
                node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)
            }
            else -> {
                val code = keyCode(normalized) ?: return false
                sendKey(code)
            }
        }
        return didPerform
    }

    fun dispatch(gesture: GestureDescription, strokes: Int, durationMs: Long): Boolean {
        if (surfaceProtected() || strokes <= 0 || strokes > 20 || durationMs > 60_000L) return false
        val seen = generation
        val release = hold(gesture, durationMs)
        val sent = service.dispatchGesture(
            gesture,
            object : AccessibilityService.GestureResultCallback() {
                override fun onCompleted(gestureDescription: GestureDescription?) {
                    if (seen != generation) didPerform = false
                    release.run()
                }

                override fun onCancelled(gestureDescription: GestureDescription?) {
                    if (seen == generation) didPerform = false
                    release.run()
                }
            },
            mainHandler,
        )
        if (!sent) release.run()
        return sent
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

    fun continued(
        first: GestureDescription.StrokeDescription,
        next: Path,
        durationMs: Long,
    ): GestureDescription.StrokeDescription {
        if (durationMs > 60_000L) return first
        return first.continueStroke(next, 0, durationMs, false)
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
        return dispatchTap(rect.centerX(), rect.centerY(), 400)
    }

    private fun dispatchTap(x: Int, y: Int, durationMs: Long): Boolean {
        if (durationMs <= 0 || durationMs > 60_000L) return false
        val path = Path()
        path.moveTo(x.toFloat(), y.toFloat())
        val stroke = GestureDescription.StrokeDescription(path, 0, durationMs)
        return dispatch(GestureDescription.Builder().addStroke(stroke).build(), 1, durationMs).also { hit ->
            if (hit) feedback(armedRef?.let(boundsOf), x, y, true)
        }
    }

    private fun dragBetween(startX: Int, startY: Int, endX: Int, endY: Int): Boolean {
        val path = Path()
        path.moveTo(startX.toFloat(), startY.toFloat())
        path.lineTo(endX.toFloat(), endY.toFloat())
        val stroke = GestureDescription.StrokeDescription(path, 0, 300)
        return dispatch(GestureDescription.Builder().addStroke(stroke).build(), 1, 300)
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
}

/** How long past a gesture's own length its hold on the overlay can last if no result ever comes. */
private const val INPUT_GRACE_MS = 2_000L
