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

/** How much of a control is read for the words on it. A row is a few nodes, and what names a larger one stands at its top. */
private const val CONTROL_NODES = 200

/** How much of a window is read for what stands at a point, which on a long page can come after thousands of others. */
private const val POINT_NODES = 4 * MAX_SCREEN_NODES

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
                // The whole label decision, one-time codes included, is VaultFieldRules' and tested there.
                val numberClass = (node.inputType and InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_NUMBER
                if (!vaultFieldAccepts(field, label, node.isPassword, numberClass)) return@withRoots false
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
     * What a scroll moves. With a ref, the nearest list around it (Scrollers.around). Without one, or when
     * nothing around the ref scrolls, the list the person is looking at in the window in front: the active
     * window, which is the dialog or the open notification shade when one shows, as the snapshot does. Only
     * when that window has no list at all are the other app windows tried.
     */
    fun scrollTarget(ref: String?, forward: Boolean): ScrollChoice {
        if (!ref.isNullOrBlank()) {
            val key = refs.keyFor(ref) ?: return ScrollChoice.Missing
            var seen = false
            var around: ScrollChoice? = null
            withRoots { root, windowId, windowType ->
                if (!key.startsWith("uid:") && !key.startsWith("$windowId|")) return@withRoots false
                val tree = WindowMapper.tree(root, windowId, windowType)
                val path = refs.pathTo(tree, key) ?: return@withRoots false
                seen = true
                around = Scrollers.around(tree, path, forward, windowId)
                true
            }
            if (!seen) return ScrollChoice.Missing
            around?.let { return it }
        }
        return frontScroller(forward)
    }

    /**
     * Runs [action] on a scroll target, after checking that the node at its path is still the same list,
     * so a list that rebinds between the choice and the action is not mistaken for another. A list that is at another
     * path by now, as after a header left the screen, is looked for once (Scrollers.follow).
     */
    fun scrollWith(target: ScrollChoice.Target, action: (AccessibilityNodeInfo) -> Boolean): Boolean {
        return withRoots { root, windowId, windowType ->
            if (windowId != target.windowId) return@withRoots false
            onList(root, windowId, windowType, target.path, target.node, action)
                ?: Scrollers.follow(WindowMapper.tree(root, windowId, windowType), target)?.takeIf { it != target.path }
                    ?.let { onList(root, windowId, windowType, it, target.node, action) }
                ?: false
        }
    }

    /** What [action] answered on the list at [path], or null when the node there is not [list]. */
    private fun onList(
        root: AccessibilityNodeInfo,
        windowId: Int,
        windowType: Int,
        path: List<Int>,
        list: UiNode,
        action: (AccessibilityNodeInfo) -> Boolean,
    ): Boolean? {
        val node = descend(root, path) ?: return null
        return try {
            if (node.isScrollable && same(node, windowId, windowType, list)) action(node) else null
        } finally {
            if (node !== root) node.recycle()
        }
    }

    /** The lists around [base] as they are now (Scrollers.chain), or null when it is gone. */
    fun scrollChain(base: ScrollChoice.Target, forward: Boolean): List<Scrollers.ListState>? {
        var lists: List<Scrollers.ListState>? = null
        withRoots { root, windowId, windowType ->
            if (windowId != base.windowId) return@withRoots false
            lists = Scrollers.chain(WindowMapper.tree(root, windowId, windowType), base, forward, windowId)
            true
        }
        return lists
    }

    private fun frontScroller(forward: Boolean): ScrollChoice {
        val windows = service.getWindows() ?: return ScrollChoice.NoScroller
        try {
            val front = windows.firstOrNull {
                it.isActive && it.type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY &&
                    it.type != AccessibilityWindowInfo.TYPE_INPUT_METHOD
            }
            val order = listOfNotNull(front) +
                windows.filter { it !== front && it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            for (window in order) {
                val root = window.root ?: continue
                val choice = try {
                    Scrollers.largest(WindowMapper.tree(root, window.id, window.type), forward, window.id)
                } finally {
                    root.recycle()
                }
                if (choice != null && choice != ScrollChoice.NoScroller) return choice
            }
            return ScrollChoice.NoScroller
        } finally {
            windows.forEach { window -> window.recycle() }
        }
    }

    fun focusedMask(): MaskNode? = copyMask { root, _, _ -> focusedEditable(root) }

    /** What stands at a point, with the words on the control a touch there reaches, in the window that takes the touch. */
    fun maskAt(x: Int, y: Int): MaskNode? =
        maskAt(x, y) { window ->
            val area = Rect().also(window::getBoundsInScreen)
            ShownWindows.mayTake(window.type, Bounds(area.left, area.top, area.right, area.bottom), x, y)
        } ?: maskAt(x, y) { true }

    private fun maskAt(x: Int, y: Int, among: (AccessibilityWindowInfo) -> Boolean): MaskNode? {
        var found: MaskNode? = null
        withRoots(among) { root, windowId, windowType ->
            val tree = WindowMapper.tree(root, windowId, windowType, POINT_NODES)
            val node = ControlText.deepest(tree, x, y) ?: return@withRoots false
            val control = ControlText.at(tree, x, y)
            // An overlay with no control there may only dim the screen, and what is under it gets the touch.
            if (windowType == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && control == null) return@withRoots false
            found = MaskNode(node.text, node.hint, node.contentDescription, node.password, control = control)
            true
        }
        return found
    }

    /** The node [ref] names, with the words on what takes its press: itself, or the control around it. Null when it is not on screen. */
    fun mask(ref: String?): MaskNode? {
        if (ref.isNullOrBlank()) return null
        val key = refs.keyFor(ref) ?: return null
        var found: MaskNode? = null
        withRoots { root, windowId, windowType ->
            val node = find(root, windowId, windowType, key) ?: return@withRoots false
            try {
                val identity = WindowMapper.identity(node, windowId, windowType)
                val words = if (Projector.clickable(identity)) words(root, node, windowId, windowType, key) ?: return@withRoots false
                else around(node, windowId, windowType)
                found = MaskNode(
                    text = identity.text,
                    hint = identity.hint,
                    contentDescription = identity.contentDescription,
                    password = identity.password,
                    control = words,
                    takesClick = identity.clickable,
                    takesHold = identity.longClickable,
                )
                true
            } finally {
                if (node !== root) node.recycle()
            }
        }
        return found
    }

    /**
     * What the owner reads on [node]. Only its own part of the window is read for that, and the whole window for a switch
     * with no words in it, whose title stands beside it. Such a switch looks like any other, so the one [key] names is
     * looked for there, and without it the answer is null.
     */
    private fun words(root: AccessibilityNodeInfo, node: AccessibilityNodeInfo, windowId: Int, windowType: Int, key: String): ControlText? {
        val here = WindowMapper.tree(node, windowId, windowType, CONTROL_NODES)
        val own = ControlText.of(here)
        if (!ControlText.bare(here)) return own
        // Of a long page this one has only what shows, and words in the switch itself can be past the edge.
        val tree = WindowMapper.tree(root, windowId, windowType)
        return refs.pathTo(tree, key)?.let { ControlText.on(tree, it) }?.plus(own)
    }

    /**
     * The words on the nearest control around [node], which takes no press itself, or null when there is none. A web page
     * hands a press on a text to the link or card it is in, also when that is off the screen and no touch would reach it.
     */
    private fun around(node: AccessibilityNodeInfo, windowId: Int, windowType: Int): ControlText? {
        var at = node.parent
        repeat(ScreenCapture.MAX_DEPTH) {
            val here = at ?: return null
            try {
                if (ControlText.takes(WindowMapper.identity(here, windowId, windowType))) {
                    return ControlText.of(WindowMapper.tree(here, windowId, windowType, CONTROL_NODES))
                }
                at = here.parent
            } finally {
                here.recycle()
            }
        }
        return null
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

    /**
     * Whether a picture of the screen would show a secret (PasswordMask.shows). Every window counts, also one of an app
     * the agent may not read. One with too much on screen to read whole counts as showing one.
     */
    fun hasSecret(): Boolean = withRoots { root, windowId, windowType ->
        val window = WindowMapper.window(root, windowId, windowType)
        window.cut || PasswordMask.shows(window.nodes)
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
     * node and checks that the same node is still there, by the words in it when it has none of its own, so
     * a row that moved up is not taken for it. Otherwise the window is read once into a tree,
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
                if (same(quick, windowId, windowType, place.node) &&
                    ControlText.sameWords(place.node) { WindowMapper.tree(quick, windowId, windowType, CONTROL_NODES) }
                ) return quick
                if (quick !== root) quick.recycle()
            }
        }
        val tree = WindowMapper.tree(root, windowId, windowType)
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

    /** Shows [visit] the root of each window [among] the ones on screen, the top one first, until it answers true. */
    private fun withRoots(
        among: (AccessibilityWindowInfo) -> Boolean = { true },
        visit: (AccessibilityNodeInfo, Int, Int) -> Boolean,
    ): Boolean {
        val windows = service.getWindows() ?: return false
        try {
            for (window in windows) {
                if (!among(window)) continue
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
}
