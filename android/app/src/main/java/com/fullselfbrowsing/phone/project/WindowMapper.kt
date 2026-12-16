package com.fullselfbrowsing.phone.project

import android.accessibilityservice.AccessibilityService
import android.os.Build
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo

object WindowMapper {
    fun capture(service: AccessibilityService): List<UiNode> {
        val windows = service.getWindows() ?: return emptyList()
        return map(windows)
    }

    fun map(windows: List<AccessibilityWindowInfo>): List<UiNode> {
        val budget = CaptureBudget()
        val mapped = ArrayList<UiNode>()
        for (window in windows) {
            val root = window.root ?: continue
            try {
                if (!budget.includeRoot(root.packageName?.toString().orEmpty(), window.type)) continue
                mapped.add(copy(root, window.id, window.type, budget, 0, 0))
            } finally {
                root.recycle()
            }
        }
        return mapped
    }

    /** One window's tree, for walking a ref back to its live node. Throws [CaptureLimit] past the budget. */
    fun tree(root: AccessibilityNodeInfo, windowId: Int, windowType: Int): UiNode {
        val budget = CaptureBudget()
        budget.visit(0)
        return copy(root, windowId, windowType, budget, 0, 0)
    }

    fun identity(node: AccessibilityNodeInfo, windowId: Int, windowType: Int): UiNode {
        val bounds = android.graphics.Rect()
        node.getBoundsInScreen(bounds)
        val actions = node.actionList
        return UiNode(
            windowId = windowId,
            className = node.className?.toString().orEmpty(),
            resourceId = node.viewIdResourceName.orEmpty(),
            text = node.text?.toString().orEmpty(),
            hint = if (Build.VERSION.SDK_INT >= 26) node.hintText?.toString().orEmpty() else "",
            contentDescription = node.contentDescription?.toString().orEmpty(),
            uniqueId = if (Build.VERSION.SDK_INT >= 33) node.uniqueId else null,
            bounds = Bounds(bounds.left, bounds.top, bounds.right, bounds.bottom),
            enabled = node.isEnabled,
            clickable = node.isClickable,
            checkable = node.isCheckable,
            checked = node.isChecked,
            focused = node.isFocused,
            password = node.isPassword,
            editable = node.isEditable,
            scrollable = node.isScrollable,
            selected = node.isSelected,
            visible = node.isVisibleToUser,
            packageName = node.packageName?.toString().orEmpty(),
            windowType = windowType,
            longClickable = node.isLongClickable,
            focusable = node.isFocusable,
            heading = node.isHeading,
            stateDescription = node.stateDescription?.toString().orEmpty(),
            range = node.rangeInfo?.let { RangeValue(it.type, it.min, it.max, it.current) },
            canScrollForward = actions.any { it.id == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD },
            canScrollBackward = actions.any { it.id == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD },
            webRole = webRole(node),
        )
    }

    /** Chromium puts a web node's role in its extras; other frameworks leave it out. */
    private fun webRole(node: AccessibilityNodeInfo): String {
        return try {
            node.extras?.getCharSequence(CHROME_ROLE)?.toString().orEmpty()
        } catch (_: RuntimeException) {
            ""
        }
    }

    private const val CHROME_ROLE = "AccessibilityNodeInfo.chromeRole"

    internal class CaptureLimit : RuntimeException()
    internal class CaptureBudget {
        private var remaining = MAX_SCREEN_NODES

        fun includeRoot(pkg: String, windowType: Int): Boolean {
            if (!WindowFilter.keep(pkg, windowType)) return false
            visit(0)
            return true
        }

        fun visit(depth: Int) {
            if (remaining == 0 || depth > 128) throw CaptureLimit()
            remaining--
        }
    }

    private fun copy(
        node: AccessibilityNodeInfo,
        windowId: Int,
        windowType: Int,
        budget: CaptureBudget,
        depth: Int,
        position: Int,
    ): UiNode {
        val children = ArrayList<UiNode>()
        for (index in 0 until node.childCount) {
            budget.visit(depth + 1)
            val child = node.getChild(index) ?: continue
            try {
                children.add(copy(child, windowId, windowType, budget, depth + 1, index))
            } finally {
                child.recycle()
            }
        }
        return identity(node, windowId, windowType).copy(children = children, index = position)
    }
}
