package com.fullselfbrowsing.phone.session

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.graphics.Path
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Enters the phone's REAL PIN on the system lock-screen bouncer (quick task 261216-tr0), modelled on
 * [AutoLogin] but retargeted from FSB's own test window to the `com.android.systemui` bouncer. The agent's
 * normal capture filters SystemUI out, so this walks `service.windows` directly and acts on the live nodes;
 * it never routes through the agent's live-tree capture, its gesture sink, or its window filter, which would
 * drop the bouncer.
 *
 * Lockout safety is the whole point (One UI 9: the 13th wrong attempt is a permanent, factory-reset lock):
 *  - find EVERY digit 0-9 AND a clear node before pressing anything; a pattern/password screen has no numeric
 *    keypad, so nothing is pressed and it falls back to manual (NOT_READY);
 *  - clear the entry field before the first digit, so a hand-started or half-filled entry is never appended to;
 *  - press each digit by node ACTION_CLICK, then a dispatchGesture tap at the node bounds as fallback; on ANY
 *    per-digit failure (both techniques fail, or the gesture is cancelled by a concurrent real touch) clean up
 *    the partial entry and return NOT_READY WITHOUT submitting;
 *  - isDeviceLocked flips asynchronously, so after the digits it settles and re-reads before pressing a confirm
 *    key ONCE, and only if one exists and is enabled; an auto-submit keypad needs no confirm.
 *
 * Diagnostics are debug-only node metadata (window type/package, node class/description/bounds/clickable, and
 * how many keys were found) — never a digit, the PIN, or a screenshot (FLAG_SECURE blocks bouncer screenshots).
 * The PIN arrives as a CharArray from the on-phone vault, already decrypted, and is never logged or written here;
 * this object receives it, presses it on the bouncer, and hands nothing on.
 */
internal object KeyguardAutoUnlock {
    private const val TAG = "FsbKeyguardUnlock"
    private const val BOUNCER = "com.android.systemui"

    /** The bouncer is a shallow tree; this reuses AutoLogin's bounded-walk discipline with headroom for One UI. */
    private const val MAX_NODES = 600

    /** A full entry to clear before the first digit. A longer field is rare; extra backspaces on an empty field no-op. */
    private const val MAX_ENTRY = 16
    private const val TAP_MS = 60L

    /** The flag flips asynchronously after the PIN is accepted, so re-read after this before any confirm press. */
    private const val SETTLE_MS = 600L
    private const val GESTURE_WAIT_MS = 1_200L

    /**
     * One attempt on the bouncer for this frame. See [KeyguardAttempt]. The caller never retries a SUBMITTED wake.
     * [onAttempt] is invoked once, synchronously, the instant the first real digit is about to be pressed, so the
     * caller latches "a PIN was attempted this wake" before the physical key lands (tr0 BL-02).
     */
    fun attempt(service: PhoneAccessibilityService, pin: CharArray, onAttempt: () -> Unit): KeyguardAttempt {
        if (!BuildConfig.DEBUG) return KeyguardAttempt.UNAVAILABLE
        if (service.supervisor.selfDisabled) return KeyguardAttempt.NOT_READY
        val keyguard = service.getSystemService(KeyguardManager::class.java) ?: return KeyguardAttempt.NOT_READY
        val windows = runCatching { service.windows }.getOrNull() ?: return KeyguardAttempt.NOT_READY
        try {
            // Review WR-01: there are several com.android.systemui windows (status bar, nav bar, the keyguard host) and
            // service.windows order is not guaranteed to put the bouncer first. A NOT_READY on one systemui window does
            // NOT mean the keypad is absent — the bouncer may be a later window — so keep looking; only SUBMITTED stops.
            for (window in windows) {
                // The bouncer may be a system window, not TYPE_APPLICATION, so select by package, not type.
                val root = window.root ?: continue
                try {
                    if (root.packageName?.toString() != BOUNCER) continue
                    if (enter(service, keyguard, window, root, pin, onAttempt) == KeyguardAttempt.SUBMITTED) {
                        return KeyguardAttempt.SUBMITTED
                    }
                } finally {
                    root.recycle()
                }
            }
            // No systemui window held the full keypad this frame: normal in the first frames after wake. Retry.
            return KeyguardAttempt.NOT_READY
        } finally {
            windows.forEach { it.recycle() }
        }
    }

    private fun enter(
        service: PhoneAccessibilityService,
        keyguard: KeyguardManager,
        window: AccessibilityWindowInfo,
        root: AccessibilityNodeInfo,
        pin: CharArray,
        onAttempt: () -> Unit,
    ): KeyguardAttempt {
        val keypad = Keypad.find(root)
        try {
            dump(window, keypad)
            // Find-all-before-press: every digit 0-9 and a clear node must be present, else a non-PIN lock or a
            // half-built keypad. Press nothing.
            val clear = keypad.clear
            if (!keypad.hasAllDigits() || clear == null) return KeyguardAttempt.NOT_READY
            val presses = pin.map { keypad.digit(it) }
            if (presses.any { it == null }) return KeyguardAttempt.NOT_READY

            // Clear-first: empty any partial entry before the first digit (mirror AutoLogin's delete-before-press).
            clearEntry(clear, MAX_ENTRY)

            // tr0 BL-02: latch "a real PIN is being entered this wake" BEFORE the first physical digit, so a screen-off,
            // stop or interruption that races the press still trips the breaker. The clear presses above do not count.
            onAttempt()

            // Enter the digits; on any per-digit failure, clean up the partial entry and abort without submitting.
            var entered = 0
            for (node in presses) {
                if (!press(service, node!!)) {
                    clearEntry(clear, entered)
                    return KeyguardAttempt.NOT_READY
                }
                entered += 1
            }

            // Settle-before-confirm: re-read isDeviceLocked after a brief settle, then press confirm ONCE if still locked.
            if (keyguard.isDeviceLocked) {
                SystemClock.sleep(SETTLE_MS)
                val confirm = keypad.confirm
                if (keyguard.isDeviceLocked && confirm != null && confirm.isEnabled) {
                    press(service, confirm)
                }
            }
            return KeyguardAttempt.SUBMITTED
        } finally {
            keypad.recycle()
        }
    }

    /** Presses [node] by node action, then a dispatchGesture tap at its bounds as fallback. False when neither lands. */
    private fun press(service: PhoneAccessibilityService, node: AccessibilityNodeInfo): Boolean {
        if (node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        val rect = Rect().also(node::getBoundsInScreen)
        if (rect.width() <= 0 || rect.height() <= 0) return false
        return tap(service, rect.centerX(), rect.centerY())
    }

    /** Best-effort clear: press the backspace node [times]. A press on an empty field no-ops; the return is ignored. */
    private fun clearEntry(clear: AccessibilityNodeInfo, times: Int) {
        repeat(times) { clear.performAction(AccessibilityNodeInfo.ACTION_CLICK) }
    }

    /**
     * A single tap gesture at a screen point, dedicated and minimal (not the agent's gesture sink, which refuses SystemUI).
     * A cancelled or unconfirmed gesture is treated as "did not happen", so a concurrent real touch never leaves a
     * half-entered digit the caller mistakes for a press.
     */
    private fun tap(service: PhoneAccessibilityService, x: Int, y: Int): Boolean {
        val path = Path().apply { moveTo(x.toFloat(), y.toFloat()) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, TAP_MS)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        val done = CountDownLatch(1)
        val landed = AtomicBoolean(false)
        val sent = runCatching {
            service.dispatchGesture(
                gesture,
                object : AccessibilityService.GestureResultCallback() {
                    override fun onCompleted(gestureDescription: GestureDescription?) {
                        landed.set(true)
                        done.countDown()
                    }

                    override fun onCancelled(gestureDescription: GestureDescription?) {
                        landed.set(false)
                        done.countDown()
                    }
                },
                null,
            )
        }.getOrDefault(false)
        if (!sent) return false
        val finished = done.await(GESTURE_WAIT_MS, TimeUnit.MILLISECONDS)
        return finished && landed.get()
    }

    /** Debug-only node metadata. No digit, no PIN, no screenshot: the on-device test reads this to see the bouncer. */
    private fun dump(window: AccessibilityWindowInfo, keypad: Keypad) {
        if (!BuildConfig.DEBUG) return
        Log.d(TAG, "bouncer window type=${window.type} pkg=$BOUNCER")
        Log.d(TAG, "keypad keys found=${keypad.digitCount} clear=${keypad.clear != null} confirm=${keypad.confirm != null}")
        keypad.describe().forEach { Log.d(TAG, it) }
    }

    /**
     * The bouncer's keys, collected before anything is pressed. Matches defensively by contentDescription, text and
     * resource id, since One UI's exact class/description/id is the on-device gate; the dump makes any miss explainable.
     */
    private class Keypad(
        private val digits: Map<Char, AccessibilityNodeInfo>,
        val clear: AccessibilityNodeInfo?,
        val confirm: AccessibilityNodeInfo?,
        private val shapes: List<String>,
    ) {
        val digitCount: Int get() = digits.size

        fun hasAllDigits(): Boolean = (0..9).all { digits.containsKey('0' + it) }

        fun digit(c: Char): AccessibilityNodeInfo? = digits[c]

        fun describe(): List<String> = shapes

        fun recycle() {
            digits.values.forEach { it.recycle() }
            clear?.recycle()
            confirm?.recycle()
        }

        companion object {
            fun find(root: AccessibilityNodeInfo): Keypad {
                val digits = HashMap<Char, AccessibilityNodeInfo>()
                var clear: AccessibilityNodeInfo? = null
                var confirm: AccessibilityNodeInfo? = null
                val shapes = ArrayList<String>()
                val queue = ArrayDeque<AccessibilityNodeInfo>()
                for (i in 0 until root.childCount) root.getChild(i)?.let(queue::addLast)
                var read = 0
                while (queue.isNotEmpty()) {
                    val node = queue.removeFirst()
                    if (++read > MAX_NODES) {
                        node.recycle()
                        continue
                    }
                    for (i in 0 until node.childCount) node.getChild(i)?.let(queue::addLast)
                    val desc = node.contentDescription?.toString()
                    val text = node.text?.toString()
                    val id = node.viewIdResourceName
                    val digit = digitOf(desc, text, id)
                    var kept = false
                    when {
                        digit != null && !digits.containsKey(digit) -> {
                            digits[digit] = node
                            kept = true
                        }
                        clear == null && isClear(desc, text, id) -> {
                            clear = node
                            kept = true
                        }
                        confirm == null && isConfirm(desc, text, id) -> {
                            confirm = node
                            kept = true
                        }
                    }
                    if (kept && shapes.size < MAX_SHAPES) {
                        val bounds = Rect().also(node::getBoundsInScreen)
                        shapes += "node cls=${node.className} role=${roleOf(digit, clear === node, confirm === node)} " +
                            "bounds=$bounds clickable=${node.isClickable} enabled=${node.isEnabled}"
                    }
                    if (!kept) node.recycle()
                }
                return Keypad(digits, clear, confirm, shapes)
            }

            private const val MAX_SHAPES = 16

            private fun roleOf(digit: Char?, isClear: Boolean, isConfirm: Boolean): String = when {
                digit != null -> "key"
                isClear -> "clear"
                isConfirm -> "confirm"
                else -> "other"
            }

            /** A single 0-9 from a key's description/text ("3" or the localised "3 DEF"), or its resource id. */
            private fun digitOf(desc: String?, text: String?, id: String?): Char? {
                for (source in listOf(desc, text)) {
                    val s = source?.trim().orEmpty()
                    if (s.isNotEmpty() && s[0] in '0'..'9' && (s.length == 1 || s[1] !in '0'..'9')) return s[0]
                }
                val match = Regex("""(?:key|digit|num|pin)_?([0-9])$""", RegexOption.IGNORE_CASE).find(id.orEmpty())
                return match?.groupValues?.get(1)?.get(0)
            }

            private fun isClear(desc: String?, text: String?, id: String?): Boolean {
                val hay = haystack(desc, text, id)
                return "delete" in hay || "backspace" in hay || "clear" in hay
            }

            private fun isConfirm(desc: String?, text: String?, id: String?): Boolean {
                val hay = haystack(desc, text, id)
                return "enter" in hay || "confirm" in hay || "done" in hay
            }

            private fun haystack(desc: String?, text: String?, id: String?): String =
                (desc.orEmpty() + " " + text.orEmpty() + " " + id.orEmpty()).lowercase()
        }
    }
}
