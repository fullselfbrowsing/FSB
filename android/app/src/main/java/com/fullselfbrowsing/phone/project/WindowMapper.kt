package com.fullselfbrowsing.phone.project

import android.os.Build
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.safety.WebAddress

object WindowMapper {
    /** Every window the agent may read, each within the limits (ScreenCapture). An app set to Off or Ask is left out whole. */
    fun map(windows: List<AccessibilityWindowInfo>): CapturedScreen {
        val read = ArrayList<CapturedScreen>()
        for (window in windows) {
            val root = window.root ?: continue
            try {
                if (!WindowFilter.keep(root.packageName?.toString().orEmpty(), window.type)) continue
                read.add(window(root, window.id, window.type))
            } finally {
                root.recycle()
            }
        }
        return CapturedScreen(read.flatMap { it.nodes }, read.any { it.cut })
    }

    /** One window, whatever its app, read as [map] reads it. */
    fun window(root: AccessibilityNodeInfo, windowId: Int, windowType: Int, limit: Int = MAX_SCREEN_NODES): CapturedScreen =
        ScreenCapture(Live, limit).read(root, windowId, windowType)

    /** One window's tree, for walking a ref back to its live node, or the part of it under any other [root]. */
    fun tree(root: AccessibilityNodeInfo, windowId: Int, windowType: Int, limit: Int = MAX_SCREEN_NODES): UiNode =
        window(root, windowId, windowType, limit).nodes.single()

    private object Live : ScreenCapture.Source<AccessibilityNodeInfo> {
        override fun childCount(node: AccessibilityNodeInfo): Int = node.childCount
        override fun child(node: AccessibilityNodeInfo, index: Int): AccessibilityNodeInfo? = node.getChild(index)
        override fun read(node: AccessibilityNodeInfo, windowId: Int, windowType: Int): UiNode =
            identity(node, windowId, windowType)
        override fun release(node: AccessibilityNodeInfo) = node.recycle()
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
            targetUrl = targetUrl(node),
            horizontalOnly = node.isScrollable && horizontalOnly(
                node.className?.toString().orEmpty(),
                node.collectionInfo?.let { it.rowCount to it.columnCount },
                actions.map { it.id },
            ),
            drawingOrder = node.drawingOrder,
        )
    }

    /**
     * Whether a scroller only moves sideways: a pager (ViewPager, ViewPager2's page list), a carousel or a
     * horizontal list. A list that names up or down moves vertically; one that names only left, right or
     * the sideways pages does not; a one-row collection with several columns is a row; and the pager
     * classes say so in their name.
     */
    internal fun horizontalOnly(className: String, collection: Pair<Int, Int>?, actionIds: List<Int>): Boolean {
        if (actionIds.any { it in VERTICAL_ACTIONS }) return false
        if (actionIds.any { it in SIDEWAYS_ACTIONS }) return true
        if (collection != null && collection.first <= 1 && collection.second > 1) return true
        return className.endsWith("ViewPager") || className.endsWith("ViewPager2") ||
            className.endsWith("HorizontalScrollView")
    }

    private val VERTICAL_ACTIONS = setOf(
        android.R.id.accessibilityActionScrollUp,
        android.R.id.accessibilityActionScrollDown,
        android.R.id.accessibilityActionPageUp,
        android.R.id.accessibilityActionPageDown,
    )
    private val SIDEWAYS_ACTIONS = setOf(
        android.R.id.accessibilityActionScrollLeft,
        android.R.id.accessibilityActionScrollRight,
        android.R.id.accessibilityActionPageLeft,
        android.R.id.accessibilityActionPageRight,
    )

    /** Chromium puts a web node's role in its extras; other frameworks leave it out. */
    private fun webRole(node: AccessibilityNodeInfo): String {
        return try {
            node.extras?.getCharSequence(CHROME_ROLE)?.toString().orEmpty()
        } catch (_: RuntimeException) {
            ""
        }
    }

    /**
     * Chromium puts a link's, image's or video's address in its extras; other frameworks leave it out. One longer than
     * an agent is given is not kept: a picture written into its own address can be hundreds of kilobytes on every read.
     */
    private fun targetUrl(node: AccessibilityNodeInfo): String {
        return try {
            node.extras?.getCharSequence(TARGET_URL)?.takeIf { it.length <= WebAddress.MAX_CHARS }?.toString().orEmpty()
        } catch (_: RuntimeException) {
            ""
        }
    }

    private const val CHROME_ROLE = "AccessibilityNodeInfo.chromeRole"
    private const val TARGET_URL = "AccessibilityNodeInfo.targetUrl"
}
