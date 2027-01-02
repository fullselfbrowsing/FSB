package com.fullselfbrowsing.phone.project

/** The most nodes on screen that one window's read takes in, and the most a whole tree may have (ScreenCapture). */
internal const val MAX_SCREEN_NODES = 4_096

data class Bounds(
    val left: Int = 0,
    val top: Int = 0,
    val right: Int = 0,
    val bottom: Int = 0,
)

/** A node's AccessibilityNodeInfo.RangeInfo: a slider's or progress bar's position. */
data class RangeValue(
    val type: Int = 0,
    val min: Float = 0f,
    val max: Float = 0f,
    val current: Float = 0f,
)

data class UiNode(
    val windowId: Int = 0,
    val className: String = "",
    val resourceId: String = "",
    val text: String = "",
    val hint: String = "",
    val contentDescription: String = "",
    val uniqueId: String? = null,
    val bounds: Bounds = Bounds(),
    val enabled: Boolean = true,
    val clickable: Boolean = false,
    val checkable: Boolean = false,
    val checked: Boolean = false,
    val focused: Boolean = false,
    val password: Boolean = false,
    val scrollable: Boolean = false,
    val selected: Boolean = false,
    val visible: Boolean = true,
    val children: List<UiNode> = emptyList(),
    val packageName: String = "",
    val windowType: Int = 1,
    val editable: Boolean = false,
    val longClickable: Boolean = false,
    val focusable: Boolean = false,
    val heading: Boolean = false,
    val stateDescription: String = "",
    val range: RangeValue? = null,
    val canScrollForward: Boolean = false,
    val canScrollBackward: Boolean = false,
    /** A pager or carousel: it scrolls sideways and never up or down, so a plain scroll leaves it alone. */
    val horizontalOnly: Boolean = false,
    /** Chromium's role for web content, from the node's extras, such as "link". */
    val webRole: String = "",
    /** The node's child index in its live parent, so a ref can be walked back to the live node. */
    val index: Int = 0,
    /** On a window's root: its tree is not whole, so it does not hold every copy of what it shows (ScreenCapture). */
    val partial: Boolean = false,
    /** When a view is drawn among its siblings: a later one lies over an earlier one. 0 for all where nobody says. */
    val drawingOrder: Int = 0,
    /**
     * A web link's, image's or video's address, from the node's extras (Chromium only); "" for everything else and for
     * one too long to keep. What an agent is given of it is WebAddress's to say.
     */
    val targetUrl: String = "",
)

data class Fixture(
    val nodes: List<UiNode>,
    val packageName: String,
    val appLabel: String,
    val activity: String,
    val viewport: String = "",
    val windowId: Int = 0,
    /** Part of what is on screen is missing from [nodes] (CapturedScreen.cut). */
    val cut: Boolean = false,
)

data class SnapshotResult(
    val success: Boolean,
    val tool: String,
    val snapshot: String,
    val elementCount: Int,
    val url: String,
    val tabId: String,
)
