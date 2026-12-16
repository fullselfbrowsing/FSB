package com.fullselfbrowsing.phone.project

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask

internal enum class VaultField { Password, Username, CardNumber }

class LiveTree(
    private val service: AccessibilityService,
    private val refs: RefTable,
) {
    internal fun vaultField(ref: String, app: String, window: Int, field: VaultField, value: String? = null): Boolean {
        val key = refs.keyFor(ref) ?: return false
        return withRoots { root, windowId, windowType ->
            if (windowId != window || windowType != AccessibilityWindowInfo.TYPE_APPLICATION) return@withRoots false
            val node = find(root, windowId, windowType, key) ?: return@withRoots false
            try {
                if (node.packageName?.toString() != app || !node.isVisibleToUser || !node.isEnabled || !node.isEditable ||
                    node.actionList.none { it.id == AccessibilityNodeInfo.ACTION_SET_TEXT } ||
                    (Build.VERSION.SDK_INT >= 34 && node.isAccessibilityDataSensitive)
                ) return@withRoots false
                val label = listOf(
                    node.hintText,
                    node.contentDescription,
                    node.viewIdResourceName,
                    if (node.isShowingHintText) node.text else null,
                )
                    .filterNotNull().joinToString(" ")
                if (PasswordMask.matchesOtp(MaskNode(label))) return@withRoots false
                val validField = when (field) {
                    VaultField.Password -> node.isPassword &&
                        (node.inputType and InputType.TYPE_MASK_CLASS) != InputType.TYPE_CLASS_NUMBER
                    VaultField.Username -> !node.isPassword && loginLabel.containsMatchIn(label)
                    VaultField.CardNumber -> !node.isPassword && cardLabel.containsMatchIn(label)
                }
                if (!validField) return@withRoots false
                if (value == null) return@withRoots true
                val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value) }
                node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            } finally {
                if (node !== root) node.recycle()
            }
        }
    }

    fun perform(ref: String?, action: (AccessibilityNodeInfo) -> Boolean): Boolean {
        return withRoots { root, windowId, windowType ->
            val node = if (ref.isNullOrBlank()) {
                focusedEditable(root)
            } else {
                val key = refs.keyFor(ref) ?: return@withRoots false
                find(root, windowId, windowType, key)
            }
            if (node == null) {
                false
            } else {
                try {
                    action(node)
                } finally {
                    if (node !== root) node.recycle()
                }
            }
        }
    }

    /**
     * Runs [action] on the container a scroll should move. With a ref, that is the ref's nearest
     * scrollable ancestor, or the ref itself. Without one, it is the largest visible list in an app window
     * that can still move that way, so a plain scroll moves the page the person is looking at.
     */
    fun scroll(ref: String?, forward: Boolean, action: (AccessibilityNodeInfo) -> Boolean): Boolean {
        if (!ref.isNullOrBlank()) {
            val key = refs.keyFor(ref) ?: return false
            return withRoots { root, windowId, windowType ->
                val node = find(root, windowId, windowType, key) ?: return@withRoots false
                val climbed = ArrayList<AccessibilityNodeInfo>()
                var target = node
                while (!target.isScrollable) {
                    val parent = target.parent ?: break
                    climbed.add(parent)
                    target = parent
                }
                if (!target.isScrollable) target = node
                try {
                    action(target)
                } finally {
                    climbed.forEach { it.recycle() }
                    if (node !== root) node.recycle()
                }
            }
        }
        var best: Triple<Int, List<Int>, Long>? = null
        withRoots { root, windowId, windowType ->
            if (windowType != AccessibilityWindowInfo.TYPE_APPLICATION) return@withRoots false
            val tree = try {
                WindowMapper.tree(root, windowId, windowType)
            } catch (_: WindowMapper.CaptureLimit) {
                return@withRoots false
            }
            largestScroller(tree, forward)?.let { (path, area) ->
                if (area > (best?.third ?: -1L)) best = Triple(windowId, path, area)
            }
            false
        }
        val chosen = best ?: return false
        return withRoots { root, windowId, _ ->
            if (windowId != chosen.first) return@withRoots false
            val node = descend(root, chosen.second) ?: return@withRoots false
            try {
                node.isScrollable && action(node)
            } finally {
                if (node !== root) node.recycle()
            }
        }
    }

    /** Where a scroll would land, for a swipe when the container takes no scroll action. */
    fun scrollArea(ref: String?, forward: Boolean): Rect? {
        var area: Rect? = null
        scroll(ref, forward) { node ->
            area = Rect().also(node::getBoundsInScreen)
            true
        }
        return area ?: ref?.takeIf { it.isNotBlank() }?.let(::bounds)
    }

    /** The largest visible scrollable node in a window that can move [forward], and its path. */
    private fun largestScroller(tree: UiNode, forward: Boolean): Pair<List<Int>, Long>? {
        var best: Pair<List<Int>, Long>? = null
        val path = ArrayList<Int>()
        fun visit(node: UiNode) {
            val can = if (forward) node.canScrollForward else node.canScrollBackward
            if (node.scrollable && node.visible && can) {
                val width = (node.bounds.right - node.bounds.left).coerceAtLeast(0).toLong()
                val height = (node.bounds.bottom - node.bounds.top).coerceAtLeast(0).toLong()
                if (width * height > (best?.second ?: -1L)) best = path.toList() to width * height
            }
            for (child in node.children) {
                path.add(child.index)
                visit(child)
                path.removeAt(path.size - 1)
            }
        }
        visit(tree)
        return best
    }

    fun focusedMask(): MaskNode? = copyMask { root, _, _ -> focusedEditable(root) }

    fun maskAt(x: Int, y: Int): MaskNode? = copyMask { root, windowId, windowType ->
        nodeAt(root, windowId, windowType, x, y)
    }

    fun mask(ref: String?): MaskNode? {
        if (ref.isNullOrBlank()) return null
        val key = refs.keyFor(ref) ?: return null
        var found: MaskNode? = null
        withRoots { root, windowId, windowType ->
            val node = find(root, windowId, windowType, key) ?: return@withRoots false
            try {
                val identity = WindowMapper.identity(node, windowId, windowType)
                found = MaskNode(
                    text = identity.text,
                    hint = identity.hint,
                    contentDescription = identity.contentDescription,
                    password = identity.password,
                )
                true
            } finally {
                if (node !== root) node.recycle()
            }
        }
        return found
    }

    fun bounds(ref: String): Rect? {
        val key = refs.keyFor(ref) ?: return null
        var rect: Rect? = null
        withRoots { root, windowId, windowType ->
            val node = find(root, windowId, windowType, key) ?: return@withRoots false
            try {
                val next = Rect()
                node.getBoundsInScreen(next)
                rect = next
                true
            } finally {
                if (node !== root) node.recycle()
            }
        }
        return rect
    }

    /** Where [ref] is on screen and whether it takes text: what the action highlight frames. */
    fun highlight(ref: String): Pair<Rect, Boolean>? {
        val key = refs.keyFor(ref) ?: return null
        var found: Pair<Rect, Boolean>? = null
        withRoots { root, windowId, windowType ->
            val node = find(root, windowId, windowType, key) ?: return@withRoots false
            try {
                val rect = Rect()
                node.getBoundsInScreen(rect)
                found = rect to node.isEditable
                true
            } finally {
                if (node !== root) node.recycle()
            }
        }
        return found
    }

    fun packageOf(ref: String?): String? {
        if (ref.isNullOrBlank()) return null
        val key = refs.keyFor(ref) ?: return null
        var pkg: String? = null
        withRoots { root, windowId, windowType ->
            val node = find(root, windowId, windowType, key) ?: return@withRoots false
            try {
                pkg = node.packageName?.toString()
                true
            } finally {
                if (node !== root) node.recycle()
            }
        }
        return pkg
    }

    fun hasSecret(): Boolean {
        var labeled = false
        var digits = false
        var secret = false
        withRoots { root, windowId, windowType ->
            val scan = scanSecret(root, windowId, windowType)
            secret = secret || scan.secret
            labeled = labeled || scan.labeled
            digits = digits || scan.digits
            false
        }
        return secret || (labeled && digits)
    }

    private class SecretScan(val secret: Boolean, val labeled: Boolean, val digits: Boolean)

    private fun scanSecret(node: AccessibilityNodeInfo, windowId: Int, windowType: Int): SecretScan {
        val identity = WindowMapper.identity(node, windowId, windowType)
        val mask = MaskNode(identity.text, identity.hint, identity.contentDescription, identity.password)
        var secret = identity.password || PasswordMask.matchesOtp(mask)
        var labeled = PasswordMask.matchesOtp(mask)
        var digits = PasswordMask.looksLikeCode(identity.text)
        for (index in 0 until node.childCount) {
            val child = node.getChild(index) ?: continue
            try {
                val nested = scanSecret(child, windowId, windowType)
                secret = secret || nested.secret
                labeled = labeled || nested.labeled
                digits = digits || nested.digits
            } finally {
                child.recycle()
            }
        }
        return SecretScan(secret, labeled, digits)
    }

    private fun focusedEditable(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (node.isFocused && node.isEditable) return node
        for (index in 0 until node.childCount) {
            val child = node.getChild(index) ?: continue
            val found = focusedEditable(child)
            if (found != null) {
                if (found !== child) child.recycle()
                return found
            }
            child.recycle()
        }
        return null
    }

    private fun nodeAt(
        node: AccessibilityNodeInfo,
        windowId: Int,
        windowType: Int,
        x: Int,
        y: Int,
    ): AccessibilityNodeInfo? {
        var found: AccessibilityNodeInfo? = null
        val identity = WindowMapper.identity(node, windowId, windowType)
        val bounds = identity.bounds
        val hit = x in bounds.left..bounds.right && y in bounds.top..bounds.bottom
        for (index in 0 until node.childCount) {
            val child = node.getChild(index) ?: continue
            val nested = nodeAt(child, windowId, windowType, x, y)
            if (nested != null) {
                if (found != null && found !== node) found.recycle()
                found = nested
                if (nested !== child) child.recycle()
            } else {
                child.recycle()
            }
        }
        if (found != null) return found
        return if (hit) node else null
    }

    private fun copyMask(
        pick: (AccessibilityNodeInfo, Int, Int) -> AccessibilityNodeInfo?,
    ): MaskNode? {
        var found: MaskNode? = null
        withRoots { root, windowId, windowType ->
            val node = pick(root, windowId, windowType) ?: return@withRoots false
            try {
                val identity = WindowMapper.identity(node, windowId, windowType)
                found = MaskNode(
                    text = identity.text,
                    hint = identity.hint,
                    contentDescription = identity.contentDescription,
                    password = identity.password,
                )
                true
            } finally {
                if (node !== root) node.recycle()
            }
        }
        return found
    }

    /**
     * The live node a ref names. The quick way walks the child indexes where the last snapshot saw the
     * node and checks that the same node is still there. Otherwise the window is read once into a tree,
     * the ref table finds the node in that tree the same way the snapshot named it, and the live tree is
     * walked down to it. A node that no longer matches is not returned.
     */
    private fun find(
        root: AccessibilityNodeInfo,
        windowId: Int,
        windowType: Int,
        key: String,
    ): AccessibilityNodeInfo? {
        if (!key.startsWith("uid:") && !key.startsWith("$windowId|")) return null
        refs.placeOf(key)?.takeIf { it.windowId == windowId }?.let { place ->
            val quick = descend(root, place.path)
            if (quick != null) {
                if (same(quick, windowId, windowType, place.node)) return quick
                if (quick !== root) quick.recycle()
            }
        }
        val tree = try {
            WindowMapper.tree(root, windowId, windowType)
        } catch (_: WindowMapper.CaptureLimit) {
            return null
        }
        val path = refs.pathTo(tree, key) ?: return null
        var expected = tree
        for (index in path) expected = expected.children.firstOrNull { it.index == index } ?: return null
        val current = descend(root, path) ?: return null
        if (!same(current, windowId, windowType, expected)) {
            if (current !== root) current.recycle()
            return null
        }
        return current
    }

    /** Walks [path] down from [root]. Every node passed on the way is recycled; the root never is. */
    private fun descend(root: AccessibilityNodeInfo, path: List<Int>): AccessibilityNodeInfo? {
        var current = root
        for (index in path) {
            val child = if (index in 0 until current.childCount) current.getChild(index) else null
            if (current !== root) current.recycle()
            current = child ?: return null
        }
        return current
    }

    /** Whether the live node is the one captured as [expected]: same class, id, text, description and place. */
    private fun same(node: AccessibilityNodeInfo, windowId: Int, windowType: Int, expected: UiNode): Boolean {
        val live = WindowMapper.identity(node, windowId, windowType)
        return live.className == expected.className && live.resourceId == expected.resourceId &&
            live.text == expected.text && live.contentDescription == expected.contentDescription &&
            live.uniqueId == expected.uniqueId
    }

    private fun withRoots(visit: (AccessibilityNodeInfo, Int, Int) -> Boolean): Boolean {
        val windows = service.getWindows() ?: return false
        try {
            for (window in windows) {
                val root = window.root ?: continue
                try {
                    // The overlay's own windows, the pill's drag target among them, are never the
                    // agent's to act on, hit-test or read for secrets.
                    if (window.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY &&
                        root.packageName?.toString() == WindowFilter.OWN_PACKAGE
                    ) continue
                    if (visit(root, window.id, window.type)) return true
                } finally {
                    root.recycle()
                }
            }
            return false
        } finally {
            windows.forEach { window -> window.recycle() }
        }
    }

    fun secureWindow(): Boolean {
        val windows = service.getWindows() ?: return false
        try {
            return windows.any { window ->
                if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) return@any false
                val root = window.root
                if (root == null) {
                    true
                } else {
                    root.recycle()
                    false
                }
            }
        } finally {
            windows.forEach { window -> window.recycle() }
        }
    }

    private companion object {
        val cardLabel = Regex("card[\\s_-]*(?:number|no\\b)|\\bcc[\\s_-]*number", RegexOption.IGNORE_CASE)
        val loginLabel = Regex("user[\\s_-]*(?:name|id)|e[\\s_-]*mail|account|login", RegexOption.IGNORE_CASE)
    }
}
