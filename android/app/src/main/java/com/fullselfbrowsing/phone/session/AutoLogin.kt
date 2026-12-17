package com.fullselfbrowsing.phone.session

import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.PhoneAccessibilityService

/**
 * Enable Auto-Login on FSB's own test lock screen (quick task 261216-j18, D-07): presses the test PIN's keys and then
 * Unlock, by accessibility node actions, in this process. The agent's path leaves FSB's own windows out by design, so
 * this is FSB acting on its own screen; the agent never sees or sends the digits.
 *
 * It acts only on a window of FSB's own package that holds the test lock's keypad, never on another app and never on
 * the phone's real lock screen. It sends no gesture, reads nothing but the keys' descriptions, and writes nothing down.
 */
internal object AutoLogin {
    /** The most nodes one search reads: the test lock has about twenty. */
    private const val MAX_NODES = 400

    /**
     * True when every key of [pin] and then Unlock were pressed. False, with nothing pressed, when FSB has stopped
     * itself or the keypad is not on the screen yet, which is normal for the first frames after the screen starts:
     * the session tries again.
     */
    fun fill(service: PhoneAccessibilityService, pin: String): Boolean {
        if (service.supervisor.selfDisabled) return false
        if (pin.length != TestLockActivity.LENGTH || !pin.all { it in '0'..'9' }) return false
        val windows = runCatching { service.windows }.getOrNull() ?: return false
        try {
            for (window in windows) {
                if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
                val root = window.root ?: continue
                try {
                    if (root.packageName?.toString() != service.packageName) continue
                    val keys = keys(root)
                    try {
                        // Every key is found before any is pressed, so a keypad not fully there presses nothing.
                        val unlock = keys[TestLockActivity.UNLOCK]
                        val delete = keys[TestLockActivity.DELETE]
                        val presses = pin.mapNotNull { digit -> keys[TestLockActivity.DIGIT + digit] }
                        if (unlock == null || delete == null || presses.size != pin.length) continue
                        // An entry begun by hand, or by a fill cut short, is cleared first.
                        repeat(TestLockActivity.LENGTH) { delete.performAction(AccessibilityNodeInfo.ACTION_CLICK) }
                        for (key in presses) {
                            if (!key.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return false
                        }
                        return unlock.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                    } finally {
                        keys.values.forEach { it.recycle() }
                    }
                } finally {
                    root.recycle()
                }
            }
            return false
        } finally {
            windows.forEach { it.recycle() }
        }
    }

    /** The test lock's keys under [root], by their description: "Digit 0" to "Digit 9", "Delete" and "Unlock". */
    private fun keys(root: AccessibilityNodeInfo): Map<String, AccessibilityNodeInfo> {
        val wanted = (0..9).map { TestLockActivity.DIGIT + it }.toSet() + TestLockActivity.DELETE + TestLockActivity.UNLOCK
        val found = HashMap<String, AccessibilityNodeInfo>()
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
            val description = node.contentDescription?.toString()
            if (description != null && description in wanted && description !in found) found[description] = node
            else node.recycle()
        }
        return found
    }
}
