package com.fullselfbrowsing.phone.project

import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.TypedSecrets
import kotlin.math.roundToInt

/** One line of the snapshot: a ref with its role, name, flags and value, as the extension writes it. */
data class Element(
    val ref: String,
    val role: String,
    val name: String,
    val flags: List<String>,
    val value: String?,
    val region: String,
    val bounds: Bounds,
    val enabled: Boolean,
    val checked: Boolean,
) {
    fun line(): String = buildString {
        append('`').append(ref).append(": ").append(role)
        if (name.isNotEmpty()) append(" \"").append(name).append('"')
        flags.forEach { append(' ').append(it) }
        if (value != null) append(" = \"").append(value).append('"')
        append('`')
    }
}

/** What one pass over the windows found: the lines, the header facts, and what did not fit. */
class Collected(
    val elements: List<Element>,
    val hidden: Int,
    val keyboard: Boolean,
    val focus: String,
    val scroll: String,
)

/**
 * Projects the phone's windows into FSB's snapshot grammar, the lines the extension writes:
 * `` `e12: switch "Adaptive brightness" [checked]` ``. Only nodes that can be acted on or that carry a
 * name get a line. A clickable row speaks for the text inside it, and a row whose only control is a
 * switch or radio is one line with that control's state, the way TalkBack reads it. The status bar and
 * other system windows are left out unless one of them is the window in front.
 */
class Projector(
    private val refs: RefTable = RefTable(),
    private val secrets: TypedSecrets = TypedSecrets(),
) {
    val logSink = StringBuilder()

    fun project(fixture: Fixture, charCap: Int = 12_000, elementCap: Int = 150): SnapshotResult {
        val found = collect(fixture, elementCap.coerceAtMost(250))
        val regions = linkedMapOf(
            "Dialog" to ArrayList<String>(),
            "Navigation" to ArrayList<String>(),
            "Header" to ArrayList<String>(),
            "Main Content" to ArrayList<String>(),
            "Sidebar" to ArrayList<String>(),
            "Footer" to ArrayList<String>(),
        )
        found.elements.forEach { regions.getValue(it.region).add(it.line()) }
        if (found.hidden > 0) regions.getValue("Main Content").add("[${found.hidden} more elements not shown]")
        val keyboard = if (found.keyboard) "visible" else "hidden"
        val app = secrets.redactVault(fixture.packageName)
        val label = secrets.redactVault(fixture.appLabel)
        val activity = secrets.redactVault(fixture.activity)
        val header = buildString {
            append("# ").append(label.ifBlank { app }).append('\n')
            append("> App: ").append(app)
            append(" (").append(label).append(")")
            append(" | Activity: ").append(activity)
            append(" | Scroll: ").append(found.scroll)
            append(" | Keyboard: ").append(keyboard)
            append(" | Viewport: ").append(fixture.viewport.ifBlank { "unknown" })
            append(" | Focus: ").append(found.focus)
            append('\n')
        }
        val body = buildString {
            append(header)
            for ((name, lines) in regions) {
                append("\n## ").append(name).append('\n')
                if (lines.isEmpty()) append("(none)\n") else lines.forEach { append(it).append('\n') }
            }
            append("\n## Keyboard\n")
            append(keyboard).append('\n')
        }
        val cap = charCap.coerceAtMost(32_000)
        val limited = if (body.length > cap) {
            val cut = body.lastIndexOf('\n', cap - TRUNCATED.length)
            if (cut < header.length) header + "\n" + TRUNCATED else body.substring(0, cut + 1) + TRUNCATED
        } else {
            body
        }
        logSink.append("elements=").append(found.elements.size)
        return SnapshotResult(
            success = true,
            tool = "get_page_snapshot",
            snapshot = DataMark.wrap(limited),
            elementCount = found.elements.size,
            url = "app://$app/$activity",
            tabId = fixture.windowId.toString(),
        )
    }

    /** Walks the shown windows once and returns every line, in screen-reading order. */
    fun collect(fixture: Fixture, elementCap: Int = 150): Collected {
        val roots = fixture.nodes.map { stamp(it, fixture.packageName) }.filter { WindowFilter.keep(it) }
        refs.publish(roots)
        val shown = shownWindows(roots, fixture.windowId)
        val dialogWindow = dialogWindow(shown, fixture.windowId)
        val cap = elementCap.coerceIn(1, 2_000)
        val elements = ArrayList<Element>()
        var hidden = 0
        var keyboard = roots.any { it.windowType == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        var focus = "none"
        var scroller: UiNode? = null

        fun emit(source: UiNode, element: () -> Element) {
            if (elements.size >= cap) {
                hidden += 1
                return
            }
            val made = element()
            elements.add(made)
            if (source.focused && focus == "none") focus = made.ref
        }

        fun walk(node: UiNode, ancestors: List<UiNode>, inherited: String, consumed: Boolean, otpContext: Boolean) {
            if (isKeyboard(node)) {
                keyboard = true
                return
            }
            val otp = otpContext || PasswordMask.matchesOtp(MaskNode(node.text, node.hint, node.contentDescription)) ||
                node.children.any { child -> PasswordMask.matchesOtp(MaskNode(child.text, child.hint, child.contentDescription)) }
            val region = regionOf(node) ?: inherited
            if (node.scrollable && node.visible && area(node) > (scroller?.let(::area) ?: -1L)) scroller = node
            var childrenConsumed = consumed
            if (node.visible) {
                val mask = mask(node, otp)
                when {
                    actionable(node) -> {
                        val texts = if (clickable(node) || node.checkable) descendantTexts(node, otp) else emptyList()
                        // A row speaks for what is inside it; a clickable screen-sized container does not.
                        val row = (clickable(node) || node.checkable) && texts.size <= ROW_TEXTS && !holdsList(node)
                        val sole = if (row && clickable(node)) soleCheckable(node) else null
                        val merged = sole != null && !clickable(sole)
                        val parts = LinkedHashSet<String>()
                        ownName(node, mask).takeIf { it.isNotBlank() }?.let(parts::add)
                        if (merged) ownName(sole!!, mask(sole, otp)).takeIf { it.isNotBlank() }?.let(parts::add)
                        if (row) {
                            texts.forEach { text ->
                                if (parts.none { it.contains(text, ignoreCase = true) }) parts.add(text)
                            }
                            childrenConsumed = true
                        } else if (parts.isEmpty()) {
                            texts.firstOrNull()?.let(parts::add)
                        }
                        if (parts.isEmpty() && (node.checkable || node.range != null || node.editable)) {
                            nearbyLabel(node, ancestors, otp).takeIf { it.isNotBlank() }?.let(parts::add)
                        }
                        val target = if (merged) sole!! else node
                        emit(node) {
                            Element(
                                ref = refs.assign(node),
                                role = role(target),
                                name = clip(parts.joinToString(", ")),
                                flags = flags(node, target, interactive = true),
                                value = value(target, mask(target, otp)),
                                region = if (node.windowId == dialogWindow) "Dialog" else region,
                                bounds = node.bounds,
                                enabled = node.enabled && target.enabled,
                                checked = target.checkable && target.checked,
                            )
                        }
                        if (merged) return
                    }
                    scrolls(node) -> emit(node) {
                        Element(
                            ref = refs.assign(node),
                            role = "list",
                            name = clip(mask.contentDescription),
                            flags = flags(node, node, interactive = true),
                            value = null,
                            region = if (node.windowId == dialogWindow) "Dialog" else region,
                            bounds = node.bounds,
                            enabled = node.enabled,
                            checked = false,
                        )
                    }
                    !consumed -> {
                        val name = ownName(node, mask)
                        if (name.isNotBlank()) {
                            emit(node) {
                                Element(
                                    ref = refs.assign(node),
                                    role = role(node),
                                    name = clip(name),
                                    flags = flags(node, node, interactive = false),
                                    value = null,
                                    region = if (node.windowId == dialogWindow) "Dialog" else region,
                                    bounds = node.bounds,
                                    enabled = node.enabled,
                                    checked = false,
                                )
                            }
                        }
                    }
                }
            }
            val below = listOfNotNull(ancestors.lastOrNull(), node)
            node.children.forEach { walk(it, below, region, childrenConsumed && !actionable(it), otp) }
        }

        shown.forEach { walk(it, emptyList(), "Main Content", consumed = false, otpContext = false) }
        val scroll = scroller?.let { main ->
            when {
                main.canScrollForward && !main.canScrollBackward -> "scrollable | atTop"
                main.canScrollBackward && !main.canScrollForward -> "scrollable | atBottom"
                else -> "scrollable"
            }
        } ?: "none"
        return Collected(elements, hidden, keyboard, focus, scroll)
    }

    /**
     * The windows a snapshot shows. A system window in front, such as the notification shade, is shown
     * alone; otherwise every app window is, so split screen shows both apps. The status bar, the
     * navigation bar and the keyboard are never listed as content.
     */
    private fun shownWindows(roots: List<UiNode>, activeWindow: Int): List<UiNode> {
        val front = roots.filter { it.windowId == activeWindow && activeWindow != 0 }
        if (front.isNotEmpty() && front.all { it.windowType != AccessibilityWindowInfo.TYPE_APPLICATION &&
                it.windowType != AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        ) return front
        return roots.filter { it.windowType == AccessibilityWindowInfo.TYPE_APPLICATION }
    }

    /** The front app window when it is a popup over a larger app window, so its lines go under Dialog. */
    private fun dialogWindow(shown: List<UiNode>, activeWindow: Int): Int? {
        val apps = shown.filter { it.windowType == AccessibilityWindowInfo.TYPE_APPLICATION }
        if (apps.map { it.windowId }.distinct().size < 2) return null
        val front = apps.filter { it.windowId == activeWindow }.maxOfOrNull(::area) ?: return null
        val largest = apps.filter { it.windowId != activeWindow }.maxOfOrNull(::area) ?: return null
        return if (front * 10 < largest * 8) activeWindow else null
    }

    private fun stamp(node: UiNode, pkg: String): UiNode {
        val children = node.children.map { stamp(it, pkg) }
        val same = node.packageName.isNotBlank() && children.indices.all { children[it] === node.children[it] }
        return if (same) node else node.copy(packageName = node.packageName.ifBlank { pkg }, children = children)
    }

    private fun mask(node: UiNode, otp: Boolean): MaskNode = PasswordMask.maskNode(node, secrets, otp)

    private fun clickable(node: UiNode): Boolean = node.clickable || node.longClickable

    private fun actionable(node: UiNode): Boolean =
        clickable(node) || node.checkable || node.editable || node.range != null

    /** A container the agent can scroll: a list or page that reports a way to move. */
    private fun scrolls(node: UiNode): Boolean = node.scrollable && (node.canScrollForward || node.canScrollBackward)

    /** The one control inside a row, when that control is a switch, check box or radio. */
    private fun soleCheckable(node: UiNode): UiNode? {
        val found = ArrayList<UiNode>()
        fun walk(parent: UiNode) {
            for (child in parent.children) {
                if (found.size > 1) return
                if (!child.visible) continue
                if (actionable(child) || scrolls(child)) found.add(child) else walk(child)
            }
        }
        walk(node)
        val only = found.singleOrNull() ?: return null
        return only.takeIf { it.checkable && !it.editable }
    }

    private fun holdsList(node: UiNode): Boolean = node.children.any { it.scrollable || holdsList(it) }

    /** The names of the plain text inside a node, stopping at anything that is its own control. */
    private fun descendantTexts(node: UiNode, otp: Boolean): List<String> {
        val out = ArrayList<String>()
        fun walk(parent: UiNode) {
            for (child in parent.children) {
                if (!child.visible || actionable(child) || scrolls(child) || isKeyboard(child)) continue
                ownName(child, mask(child, otp)).takeIf { it.isNotBlank() }?.let(out::add)
                walk(child)
            }
        }
        walk(node)
        return out
    }

    /** The title beside an unnamed control, looked for under its parent and then its grandparent. */
    private fun nearbyLabel(node: UiNode, ancestors: List<UiNode>, otp: Boolean): String {
        var below = node
        for (ancestor in ancestors.asReversed().take(2)) {
            for (child in ancestor.children) {
                if (child === below || !child.visible || actionable(child) || scrolls(child)) continue
                val own = ownName(child, mask(child, otp))
                if (own.isNotBlank()) return own
                descendantTexts(child, otp).firstOrNull()?.let { return it }
            }
            below = ancestor
        }
        return ""
    }

    private fun ownName(node: UiNode, mask: MaskNode): String {
        return when {
            node.editable -> mask.hint.ifBlank { mask.contentDescription }
            node.range != null -> listOf(mask.contentDescription, mask.text).firstOrNull { it.isNotBlank() && !numeric(it) }.orEmpty()
            else -> mask.text.ifBlank { mask.contentDescription }
        }
    }

    private fun value(node: UiNode, mask: MaskNode): String? {
        if (node.editable) {
            // A field showing its hint has no value yet; compare before masking, which hides both.
            return if (node.text.isBlank() || node.text == node.hint) null else clip(mask.text)
        }
        if (node.range == null) return null
        val state = secrets.redactVault(node.stateDescription).trim()
        if (state.isNotEmpty()) return clip(state)
        val range = node.range
        if (range.type == AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_PERCENT) return "${range.current.roundToInt()}%"
        val span = range.max - range.min
        if (span <= 0f) return range.current.roundToInt().toString()
        return "${((range.current - range.min) / span * 100f).roundToInt()}%"
    }

    private fun flags(line: UiNode, control: UiNode, interactive: Boolean): List<String> = buildList {
        if (interactive && (!line.enabled || !control.enabled)) add("[disabled]")
        if (control.checkable && control.checked) add("[checked]")
        if (interactive && (line.selected || control.selected)) add("[selected]")
        if (control.password) add("[password]")
        if (scrolls(line)) add("[scrollable]")
    }

    private fun role(node: UiNode): String {
        webRole(node.webRole)?.let { return it }
        val name = node.className.substringAfterLast('.')
        return when {
            node.editable || name.endsWith("EditText") || name.endsWith("AutoCompleteTextView") -> "textbox"
            name.contains("Switch") -> "switch"
            name.endsWith("RadioButton") -> "radio"
            name.endsWith("CheckBox") || name == "CheckedTextView" -> "checkbox"
            name.endsWith("Spinner") -> "combobox"
            name.contains("SeekBar") || name.contains("RatingBar") || name.contains("Slider") -> "slider"
            name.contains("ProgressBar") -> "progressbar"
            node.range != null -> "slider"
            name.endsWith("Button") -> "button"
            node.checkable -> "checkbox"
            node.heading -> "heading"
            clickable(node) -> "button"
            name.endsWith("ImageView") -> "img"
            else -> "text"
        }
    }

    /** Chromium's own role for a web node, mapped to the extension's names. */
    private fun webRole(role: String): String? = when (role) {
        "link" -> "link"
        "button", "toggleButton", "popUpButton" -> "button"
        "heading" -> "heading"
        "textField", "searchBox", "textFieldWithComboBox" -> "textbox"
        "checkBox" -> "checkbox"
        "radioButton" -> "radio"
        "comboBoxSelect", "comboBoxMenuButton", "listBox" -> "combobox"
        "switch" -> "switch"
        "slider" -> "slider"
        "image" -> "img"
        else -> null
    }

    private fun regionOf(node: UiNode): String? {
        val cls = node.className.substringAfterLast('.').lowercase()
        val id = node.resourceId.substringAfter(":id/").lowercase()
        return when {
            cls.contains("dialog") || id.contains("dialog") -> "Dialog"
            cls.contains("toolbar") || cls.contains("actionbar") || cls.contains("appbarlayout") ||
                cls.contains("header") || id.contains("toolbar") || id.contains("action_bar") ||
                id.contains("app_bar") || id.contains("header") -> "Header"
            cls.contains("bottomnavigation") || cls.contains("navigationbarview") || cls.contains("navigationrail") ||
                id.contains("navigation") || id == "nav" || id.startsWith("nav_") || id.endsWith("_nav") -> "Navigation"
            cls.contains("sidebar") || id.contains("sidebar") -> "Sidebar"
            cls.contains("footer") || id.contains("footer") -> "Footer"
            else -> null
        }
    }

    private fun isKeyboard(node: UiNode): Boolean {
        val blob = node.className.lowercase()
        return blob.contains("keyboard") || blob.contains("inputmethod")
    }

    private fun area(node: UiNode): Long {
        val width = (node.bounds.right - node.bounds.left).coerceAtLeast(0).toLong()
        val height = (node.bounds.bottom - node.bounds.top).coerceAtLeast(0).toLong()
        return width * height
    }

    private fun numeric(value: String): Boolean = value.trim().matches(numericPattern)

    /** A name or value on one line, without backticks or quotes that would end the line early, at most 80 characters. */
    private fun clip(value: String): String {
        val flat = value.replace('`', '\'').replace('"', '\'').replace(whitespace, " ").trim()
        return if (flat.length > NAME_CHARS) flat.take(NAME_CHARS - 3).trimEnd() + "..." else flat
    }

    private companion object {
        const val NAME_CHARS = 80
        const val ROW_TEXTS = 8
        const val TRUNCATED = "[truncated]\n"
        val whitespace = Regex("\\s+")
        val numericPattern = Regex("[\\d.,%\\s+-]+")
    }
}
