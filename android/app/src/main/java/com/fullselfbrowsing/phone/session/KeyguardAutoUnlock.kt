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

    /** Mask glyphs a bouncer may show for entered digits; a run of these (or plain digits) is a length signal only. */
    private const val MASK_GLYPHS = "•●·∙∗*▪⚫⬤"

    /** The leading integer of a content-description count like "4 characters". */
    private val LEADING_INT = Regex("""^(\d+)""")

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

            // tr0 BL-03: where the bouncer exposes entry progress to accessibility, read a baseline AFTER the clear. If
            // the field still reports characters, the clear did not take — abort before pressing or latching anything,
            // so nothing is appended to a non-empty field. A null baseline means no progress signal (a masked secure
            // bouncer); then we keep the other guards and rely on the on-device step-0 observation as the final check.
            val baseline = progressOf(keypad.entry)
            if (baseline != null && baseline != 0) return KeyguardAttempt.NOT_READY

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
                // tr0 BL-03: a dispatched click or a completed gesture is NOT proof a digit landed (a hardened keyguard
                // may accept-and-ignore the click, or the tap may have missed). Where progress is readable, require it to
                // grow by exactly one; on any mismatch clear the field and abort WITHOUT submitting.
                if (baseline != null && progressOf(keypad.entry) != baseline + entered) {
                    clearEntry(clear, MAX_ENTRY)
                    return KeyguardAttempt.NOT_READY
                }
            }

            // Settle-before-confirm: re-read isDeviceLocked after a brief settle, then press confirm ONCE if still
            // locked AND (where progress is readable) the field still holds the full-length entry — so confirm is never
            // pressed on a field that already auto-submitted and cleared (WR-02). An auto-submit keypad needs no confirm.
            if (keyguard.isDeviceLocked) {
                SystemClock.sleep(SETTLE_MS)
                val stillEntered = baseline == null || progressOf(keypad.entry) == baseline + pin.size
                if (keyguard.isDeviceLocked && stillEntered) {
                    val upfront = keypad.confirm?.takeIf { it.isEnabled }
                    if (upfront != null) {
                        press(service, upfront)
                    } else {
                        // Device finding 1: Samsung reveals the OK/confirm key only AFTER input, so the up-front scan
                        // missed it. Re-scan a FRESH view of the same bouncer window and press it, re-checking that the
                        // field still holds the full-length entry on that fresh tree first. An auto-submit keypad has no
                        // confirm key and needs none, so a still-null confirm just means nothing to press.
                        val freshRoot = runCatching { window.root }.getOrNull()
                        if (freshRoot != null) {
                            val after = Keypad.find(freshRoot)
                            try {
                                dump(window, after)
                                val confirm = after.confirm
                                val fullOnFresh = baseline == null || progressOf(after.entry) == baseline + pin.size
                                if (keyguard.isDeviceLocked && fullOnFresh && confirm != null && confirm.isEnabled) {
                                    press(service, confirm)
                                }
                            } finally {
                                after.recycle()
                                freshRoot.recycle()
                            }
                        }
                    }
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
     * How many characters the bouncer reports as entered in [entry], read FRESH (the node is refreshed first), or null
     * when no usable progress signal is exposed — a secure bouncer often masks its entry entirely, which is the
     * readback-unavailable case the caller falls back from. This returns only a COUNT; the entered value is never
     * returned, logged, or otherwise surfaced (tr0 BL-03 secrecy).
     */
    private fun progressOf(entry: AccessibilityNodeInfo?): Int? {
        if (entry == null) return null
        runCatching { entry.refresh() }
        val text = entry.text?.toString()
        if (text != null) {
            if (text.isEmpty()) return 0
            // Only a run of mask glyphs or digits is a length signal; a label such as "Enter PIN" is not a count.
            if (text.all { it.isDigit() || it in MASK_GLYPHS }) return text.length
        }
        // A content description like "4" or "4 characters": the leading integer is the count. Best-effort only.
        val desc = entry.contentDescription?.toString()?.trim()
        return desc?.let { LEADING_INT.find(it)?.groupValues?.get(1)?.toIntOrNull() }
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

    /**
     * Debug-only node metadata. No digit value, no entered text, no PIN, no screenshot: the on-device step-0 test reads
     * this to learn the real bouncer's node shapes (class, role, bounds, clickable, enabled) and tune the strict gate.
     */
    private fun dump(window: AccessibilityWindowInfo, keypad: Keypad) {
        if (!BuildConfig.DEBUG) return
        Log.d(TAG, "bouncer window type=${window.type} pkg=$BOUNCER")
        Log.d(
            TAG,
            "keypad keys found=${keypad.digitCount} clear=${keypad.clear != null} " +
                "confirm=${keypad.confirm != null} entry=${keypad.entry != null}",
        )
        keypad.describe().forEach { Log.d(TAG, it) }
    }

    /**
     * The bouncer's keys, collected before anything is pressed. A digit is accepted ONLY from a CLICKABLE key (never the
     * entry field) whose digit is EITHER on the key itself (stock NumPadKey = `android.widget.Button`) OR on exactly one
     * single-ASCII-digit `TextView` enclosed in it (One UI: the key is a `ViewGroup` and the glyph is a non-clickable
     * TextView child; tr0 device finding 1). The clock, notifications and battery are never clickable keypad cells, so
     * they can never win a digit slot (tr0 BL-03). The entry field is captured for the landed-digit read-back. The dump
     * makes any miss explainable.
     */
    private class Keypad(
        private val digits: Map<Char, AccessibilityNodeInfo>,
        val clear: AccessibilityNodeInfo?,
        val confirm: AccessibilityNodeInfo?,
        val entry: AccessibilityNodeInfo?,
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
            entry?.recycle()
        }

        companion object {
            /** The most descendants scanned under one clickable key when its digit sits on a child (tr0 device finding 1). */
            private const val MAX_SUBTREE = 16

            fun find(root: AccessibilityNodeInfo): Keypad {
                val digits = HashMap<Char, AccessibilityNodeInfo>()
                var clear: AccessibilityNodeInfo? = null
                var confirm: AccessibilityNodeInfo? = null
                var entry: AccessibilityNodeInfo? = null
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
                    val cls = node.className?.toString()
                    val clickable = node.isClickable
                    val isEntryNode = isEntry(node, cls, id)
                    // BL-03(a): a digit is accepted ONLY from a CLICKABLE key, never the entry field. The glyph is read
                    // from the key itself (stock Button) or, failing that, from exactly one single-ASCII-digit TextView
                    // enclosed in it (One UI's ViewGroup key with a TextView child; tr0 device finding 1). Non-clickable
                    // text (the clock "9:41", notifications, the battery) can never win a digit slot.
                    val digit = if (clickable && !isEntryNode) (digitOf(desc, text) ?: enclosedSingleDigit(node)) else null
                    var kept = false
                    when {
                        digit != null && !digits.containsKey(digit) -> {
                            digits[digit] = node
                            kept = true
                        }
                        // WR-02: clear/confirm must be clickable and matched EXACTLY, never a loose substring of the
                        // "Enter PIN" label or the entry field.
                        clear == null && clickable && isClear(desc, text, id) -> {
                            clear = node
                            kept = true
                        }
                        confirm == null && clickable && isConfirm(desc, text, id) -> {
                            confirm = node
                            kept = true
                        }
                        // BL-03(b): the entry field, for the landed-digit read-back. First match wins.
                        entry == null && isEntryNode -> {
                            entry = node
                            kept = true
                        }
                    }
                    // Diagnostics (debug only): shape every kept node, every clickable node, and every rejected
                    // single-digit-looking node, so step-0 can see e.g. the clock being correctly rejected AND the
                    // identity of a key the strict gate missed (device finding 1: the Samsung OK/confirm key). The id
                    // and a safe label (letters only, no digit, <=24 chars) are logged — never a digit glyph, the
                    // entered value or the PIN. A masked entry is dots, so it never passes safeLabel either.
                    if (shapes.size < MAX_SHAPES && (kept || clickable || looksNumeric(desc, text))) {
                        val bounds = Rect().also(node::getBoundsInScreen)
                        val role = roleOf(digit, clear === node, confirm === node, entry === node)
                        shapes += "node cls=$cls id=$id label=${safeLabel(desc, text)} role=$role " +
                            "bounds=$bounds clickable=$clickable enabled=${node.isEnabled} kept=$kept"
                    }
                    if (!kept) node.recycle()
                }
                return Keypad(digits, clear, confirm, entry, shapes)
            }

            private const val MAX_SHAPES = 48

            private fun roleOf(digit: Char?, isClear: Boolean, isConfirm: Boolean, isEntry: Boolean): String = when {
                digit != null -> "key"
                isClear -> "clear"
                isConfirm -> "confirm"
                isEntry -> "entry"
                else -> "other"
            }

            /**
             * The single digit a clickable key carries on an enclosed TextView, when the key itself has no digit text
             * (One UI's ViewGroup keycap with a non-clickable TextView child; tr0 device finding 1). Scans up to
             * [MAX_SUBTREE] descendants. Null unless EXACTLY ONE distinct single-ASCII-digit TextView is found: a subtree
             * with two different digits, or too many nodes to be one keycap, is rejected so a grid container enclosing
             * several keys can never be mapped to one digit. Reads text only; recycles its own node copies.
             */
            private fun enclosedSingleDigit(node: AccessibilityNodeInfo): Char? {
                var found: Char? = null
                val queue = ArrayDeque<AccessibilityNodeInfo>()
                for (i in 0 until node.childCount) node.getChild(i)?.let(queue::addLast)
                var seen = 0
                try {
                    while (queue.isNotEmpty()) {
                        val child = queue.removeFirst()
                        try {
                            if (++seen > MAX_SUBTREE) return null
                            if (child.className?.toString()?.endsWith("TextView") == true) {
                                digitOf(child.contentDescription?.toString(), child.text?.toString())?.let { d ->
                                    if (found != null && found != d) return null
                                    found = d
                                }
                            }
                            for (i in 0 until child.childCount) child.getChild(i)?.let(queue::addLast)
                        } finally {
                            child.recycle()
                        }
                    }
                } finally {
                    queue.forEach { it.recycle() }
                }
                return found
            }

            /** Exactly one ASCII digit from a key's description or text, trimmed; nothing else (tr0 BL-03). */
            private fun digitOf(desc: String?, text: String?): Char? {
                for (source in listOf(desc, text)) {
                    val s = source?.trim().orEmpty()
                    if (s.length == 1 && s[0] in '0'..'9') return s[0]
                }
                return null
            }

            /** A node whose trimmed description/text is a single digit: a candidate worth shaping for step-0, kept or not. */
            private fun looksNumeric(desc: String?, text: String?): Boolean = digitOf(desc, text) != null

            /**
             * A diagnostics-only label for a shaped node: the trimmed description or text, but ONLY when it is safe to
             * log — it holds no digit (so never a digit glyph or a numeric PIN) and is short. A masked entry (dots) and
             * anything with a digit return null. Used to reveal a non-digit key's wording, e.g. the Samsung OK button.
             */
            private fun safeLabel(desc: String?, text: String?): String? {
                for (source in listOf(desc, text)) {
                    val s = source?.trim().orEmpty()
                    if (s.isEmpty() || s.length > 24) continue
                    if (s.any { it.isDigit() }) continue
                    return s
                }
                return null
            }

            /** The backspace/delete key: an exact word match on description or text, or a known delete resource id. */
            private fun isClear(desc: String?, text: String?, id: String?): Boolean {
                if (exactWord(desc, text, CLEAR_WORDS)) return true
                val i = id.orEmpty().substringAfterLast('/').lowercase()
                return i == "delete" || i.endsWith("delete_button") || i.endsWith("backspace") || i == "key_delete"
            }

            /** The confirm/OK/enter key: an exact word match, or a known enter resource id. Never the "Enter PIN" label. */
            private fun isConfirm(desc: String?, text: String?, id: String?): Boolean {
                if (exactWord(desc, text, CONFIRM_WORDS)) return true
                val i = id.orEmpty().substringAfterLast('/').lowercase()
                return i == "key_enter" || i.endsWith("ok_button") || i == "key_ok"
            }

            /** The PIN entry field, by editability or a password/entry class/id. Not a key, so it is never pressed. */
            private fun isEntry(node: AccessibilityNodeInfo, cls: String?, id: String?): Boolean {
                if (node.isEditable) return true
                val c = cls.orEmpty()
                if (c.endsWith("EditText") || c.contains("PasswordTextView") || c.contains("PinShapeInput")) return true
                val i = id.orEmpty().substringAfterLast('/').lowercase()
                return i.endsWith("pinentry") || i.endsWith("password_entry") || i.endsWith("passwordentry") || i == "pinentry"
            }

            /** True when the trimmed, lowercased description OR text equals one of [words] exactly. */
            private fun exactWord(desc: String?, text: String?, words: Set<String>): Boolean {
                for (source in listOf(desc, text)) {
                    val s = source?.trim()?.lowercase().orEmpty()
                    if (s in words) return true
                }
                return false
            }

            private val CLEAR_WORDS = setOf("delete", "backspace", "clear")
            private val CONFIRM_WORDS = setOf("enter", "confirm", "done", "ok", "unlock", "submit")
        }
    }
}
