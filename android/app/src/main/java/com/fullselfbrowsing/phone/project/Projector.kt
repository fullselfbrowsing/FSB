package com.fullselfbrowsing.phone.project

import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask
import com.fullselfbrowsing.phone.safety.TypedSecrets
import com.fullselfbrowsing.phone.safety.WebAddress
import java.util.Collections
import java.util.IdentityHashMap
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
    /** A control of its own, not plain text or a list. */
    val interactive: Boolean = false,
    /** A web link's address, as far as an agent may be given it (WebAddress); "" for everything else. */
    val href: String = "",
    /** A web image's or video's address, on the same terms, and that of the one picture a link holds. */
    val src: String = "",
) {
    fun line(): String = buildString {
        append('`').append(ref).append(": ").append(role)
        if (name.isNotEmpty()) append(" \"").append(name).append('"')
        flags.forEach { append(' ').append(it) }
        if (value != null) append(" = \"").append(value).append('"')
        append('`')
    }

    /** Whether this line is what stands at a point: a control or a text there. A list only holds them. */
    fun standsAt(x: Int, y: Int): Boolean =
        role != "list" && x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom
}

/** What one pass over the windows found: the lines, the header facts, and what did not fit. */
class Collected(
    val elements: List<Element>,
    val hidden: Int,
    val keyboard: Boolean,
    val focus: String,
    val scroll: String,
    /** What the list the header describes holds below the screen, while it can scroll there. */
    val below: Below? = null,
)

/**
 * The line that says a list goes on below the screen. [after] is the place in the elements of the last line under that
 * list, which the line follows, or -1 when no line of the list is among them.
 */
class Below(val line: String, val after: Int)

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
        val below = found.below
        found.elements.forEachIndexed { at, element ->
            val lines = regions.getValue(element.region)
            lines.add(element.line())
            if (below != null && below.after == at) lines.add(below.line)
        }
        if (below != null && below.after < 0) regions.getValue("Main Content").add(below.line)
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
        // A section with no line is left out, as the extension leaves it out. The keyboard is in the header.
        val filled = regions.filterValues { it.isNotEmpty() }
        val body = buildString {
            append(header)
            for ((name, lines) in filled) {
                append("\n## ").append(name).append('\n')
                lines.forEach { append(it).append('\n') }
            }
            if (filled.isEmpty()) append("\n## Main Content\n(none)\n")
        }
        val cap = charCap.coerceAtMost(32_000)
        // The same marker says that part of what is on screen was too much to read (Fixture.cut).
        val whole = if (fixture.cut) body + TRUNCATED else body
        val limited = if (whole.length > cap) {
            val cut = body.lastIndexOf('\n', cap - TRUNCATED.length)
            if (cut < header.length) header + "\n" + TRUNCATED else body.substring(0, cut + 1) + TRUNCATED
        } else {
            whole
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

    /**
     * Walks the shown windows once and returns every line, in screen-reading order. [addresses]: also what a link or
     * a picture leads to. Only the DOM snapshot prints that, and every other caller is spared the work.
     */
    fun collect(fixture: Fixture, elementCap: Int = 150, addresses: Boolean = false): Collected {
        val roots = fixture.nodes.map { stamp(it, fixture.packageName) }.filter { WindowFilter.keep(it) }
        refs.publish(roots)
        val shown = shownWindows(roots, fixture.windowId)
        val dialogWindow = dialogWindow(shown, fixture.windowId)
        val cap = elementCap.coerceIn(1, 2_000)
        val elements = ArrayList<Element>()
        val sources = ArrayList<UiNode>()
        var hidden = 0
        var keyboard = roots.any { it.windowType == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        var focus = "none"
        val scrollers = ArrayList<UiNode>()

        fun emit(source: UiNode, element: () -> Element) {
            if (elements.size >= cap) {
                hidden += 1
                return
            }
            val made = element()
            elements.add(made)
            sources.add(source)
            if (source.focused && focus == "none") focus = made.ref
        }

        fun walk(
            node: UiNode,
            ancestors: List<UiNode>,
            inherited: String,
            consumed: Boolean,
            otpContext: Boolean,
            windowArea: Long,
        ) {
            if (isKeyboard(node)) {
                keyboard = true
                return
            }
            // Checked per node, not only per window: a view embedded from a refused app or from FSB is not shown.
            if (!WindowFilter.keep(node)) return
            val otp = otpContext || PasswordMask.matchesOtp(MaskNode(node.text, node.hint, node.contentDescription)) ||
                node.children.any { child -> PasswordMask.matchesOtp(MaskNode(child.text, child.hint, child.contentDescription)) }
            val region = regionOf(node) ?: inherited
            if (scrolls(node) && node.visible && !node.horizontalOnly) scrollers.add(node)
            var childrenConsumed = consumed
            if (node.visible) {
                when {
                    actionable(node) -> {
                        // A code anywhere under a control is masked wherever that control speaks for its text.
                        val rowOtp = otp || subtreeOtp(node)
                        val mask = mask(node, rowOtp)
                        val own = ownName(node, mask)
                        val inRow = if (clickable(node) || node.checkable) descendantTexts(node, rowOtp) else emptyList()
                        // A row at the edge of its list can show a strip of itself and none of its text.
                        val texts = if (inRow.isEmpty() && own.isBlank() && (clickable(node) || node.checkable)) cutOffTexts(node, rowOtp) else inRow
                        val sole = if (clickable(node)) soleCheckable(node)?.takeIf { !clickable(it) } else null
                        val candidate = ArrayList<String>()
                        fun offer(text: String) {
                            if (text.isNotBlank() && candidate.none { it.equals(text, ignoreCase = true) }) candidate.add(text)
                        }
                        offer(own)
                        sole?.let { offer(ownName(it, mask(it, rowOtp))) }
                        texts.forEach(::offer)
                        // A row speaks for the text inside it. A container the size of a screen, a list holder, or
                        // one whose text would not fit on a line keeps its text as lines of their own.
                        val row = (clickable(node) || node.checkable) && texts.size <= ROW_TEXTS && !holdsList(node) &&
                            ancestors.isNotEmpty() && (windowArea <= 0L || area(node) * 3 < windowArea) &&
                            candidate.joinToString(", ").length <= ROW_NAME_CHARS
                        val merged = row && sole != null
                        val parts = ArrayList<String>()
                        if (row) {
                            parts.addAll(candidate)
                            childrenConsumed = true
                        } else if (own.isNotBlank()) {
                            parts.add(own)
                        } else {
                            texts.firstOrNull()?.let { parts.add(clip(it, NAME_CHARS)) }
                        }
                        if (parts.isEmpty() && (node.checkable || node.range != null || node.editable)) {
                            nearbyLabel(node, ancestors, otp).takeIf { it.isNotBlank() }?.let(parts::add)
                        }
                        val target = if (merged) sole!! else node
                        emit(node) {
                            val address = if (addresses) WebAddress.of(node, secrets, rowOtp) else WebAddress.NONE
                            Element(
                                ref = refs.assign(node),
                                role = role(target),
                                name = clip(parts.joinToString(", ")),
                                flags = flags(node, target, interactive = true),
                                value = value(target, mask(target, rowOtp)),
                                region = if (node.windowId == dialogWindow) "Dialog" else region,
                                bounds = node.bounds,
                                enabled = node.enabled && target.enabled,
                                checked = target.checkable && target.checked,
                                interactive = true,
                                href = address.href,
                                src = address.src,
                            )
                        }
                        if (merged) return
                    }
                    scrolls(node) -> emit(node) {
                        Element(
                            ref = refs.assign(node),
                            role = "list",
                            name = clip(mask(node, otp).contentDescription),
                            flags = flags(node, node, interactive = true),
                            value = null,
                            region = if (node.windowId == dialogWindow) "Dialog" else region,
                            bounds = node.bounds,
                            enabled = node.enabled,
                            checked = false,
                        )
                    }
                    !consumed -> {
                        val name = ownName(node, mask(node, otp))
                        if (name.isNotBlank()) {
                            emit(node) {
                                val address = if (addresses) WebAddress.of(node, secrets, otp) else WebAddress.NONE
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
                                    href = address.href,
                                    src = address.src,
                                )
                            }
                        }
                    }
                }
            }
            val below = listOfNotNull(ancestors.lastOrNull(), node)
            node.children.forEach { walk(it, below, region, childrenConsumed && !actionable(it), otp, windowArea) }
        }

        shown.forEach { walk(it, emptyList(), "Main Content", consumed = false, otpContext = false, windowArea = area(it)) }
        val main = mainScroller(scrollers)
        val scroll = main?.let {
            when {
                main.canScrollForward && !main.canScrollBackward -> "scrollable | atTop"
                main.canScrollBackward && !main.canScrollForward -> "scrollable | atBottom"
                else -> "scrollable"
            }
        } ?: "none"
        return Collected(elements, hidden, keyboard, focus, scroll, main?.takeIf { it.canScrollForward }?.let { below(it, sources) })
    }

    /**
     * The windows a snapshot shows. A system window in front, such as the notification shade, is shown
     * alone; otherwise every app window is, so split screen shows both apps, and so is any app's floating
     * window, such as a chat head or a call pill, which can cover the app. The status bar, the navigation
     * bar and the keyboard, all System UI's or the keyboard's own, are never listed as content.
     */
    private fun shownWindows(roots: List<UiNode>, activeWindow: Int): List<UiNode> {
        val front = roots.filter { it.windowId == activeWindow && activeWindow != 0 }
        if (front.isNotEmpty() && front.all { it.windowType != AccessibilityWindowInfo.TYPE_APPLICATION &&
                it.windowType != AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        ) return front
        return roots.filter {
            it.windowType == AccessibilityWindowInfo.TYPE_APPLICATION ||
                it.windowType == AccessibilityWindowInfo.TYPE_SYSTEM && it.packageName.isNotBlank() && it.packageName != SYSTEM_UI
        }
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

    private fun holdsList(node: UiNode): Boolean = node.children.any { it.scrollable || holdsList(it) }

    /** Whether a code label sits anywhere in this subtree, so digits under it are treated as a code. */
    private fun subtreeOtp(node: UiNode): Boolean =
        PasswordMask.matchesOtp(MaskNode(node.text, node.hint, node.contentDescription)) || node.children.any(::subtreeOtp)

    /** The names of the plain text inside a node, stopping at anything that is its own control. */
    private fun descendantTexts(node: UiNode, otp: Boolean): List<String> {
        val out = ArrayList<String>()
        fun walk(parent: UiNode) {
            for (child in parent.children) {
                if (actionable(child) || scrolls(child) || isKeyboard(child) || !WindowFilter.keep(child)) continue
                // A box that is not on screen can hold text that is (ScreenCapture).
                if (child.visible) ownName(child, mask(child, otp)).takeIf { it.isNotBlank() }?.let(out::add)
                walk(child)
            }
        }
        walk(node)
        return out
    }

    /**
     * The title beside an unnamed control, looked for among its siblings and then its parent's. A field's
     * label comes before it and a switch's or radio's after it, so the nearest one on that side is tried
     * first, then the other side. The search stops at another control, which owns what lies beyond it.
     */
    private fun nearbyLabel(node: UiNode, ancestors: List<UiNode>, otp: Boolean): String {
        var below = node
        val after = node.checkable && !node.editable
        for (ancestor in ancestors.asReversed().take(2)) {
            val siblings = ancestor.children
            val at = siblings.indexOfFirst { it === below }
            if (at >= 0) {
                val context = otp || subtreeOtp(ancestor)
                val before = (at - 1 downTo 0).toList()
                val behind = (at + 1 until siblings.size).toList()
                for (side in if (after) listOf(behind, before) else listOf(before, behind)) {
                    for (index in side) {
                        val child = siblings[index]
                        if (!child.visible || !WindowFilter.keep(child)) continue
                        if (actionable(child) || scrolls(child) || holdsControl(child)) break
                        val own = ownName(child, mask(child, context))
                        if (own.isNotBlank()) return own
                        descendantTexts(child, context).firstOrNull()?.let { return it }
                    }
                }
            }
            below = ancestor
        }
        return ""
    }

    /**
     * The text a read of [node] returns: its own text, or for a row with none, the text inside it, which
     * the snapshot printed as the row's name. A read masks any code-shaped number, as reads always have.
     */
    fun readableText(node: UiNode): String {
        val own = mask(node, otp = true).let { it.text.ifBlank { it.contentDescription } }
        if (own.isNotBlank()) return own
        return descendantTexts(node, otp = true).joinToString(", ")
    }

    private fun holdsControl(node: UiNode): Boolean =
        node.children.any { it.visible && (actionable(it) || scrolls(it) || holdsControl(it)) }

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
            name.endsWith("Switch") || name.contains("SwitchCompat") || name.contains("SwitchMaterial") -> "switch"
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

    /**
     * The line for what [main] holds below its lower edge (quick task 261225-rqs).
     *
     * A web page and a plain scrolling screen hand over all of their content. What is below the screen is in the tree as
     * not visible, with its real top and the list's edge as its bottom: measured in Chrome and on a ScrollView. Controls
     * there are named, nearest first. A list that loads its rows as they come, and a page too long to keep whole, hand
     * over nothing, and the line says only that there is more. What stands beside the list (a drawer, a carousel's
     * next cards) or above it is not below it and is not named.
     *
     * The names are text of an app like any other in the snapshot, inside the same marks. They pass the masks a shown
     * name passes, and a name a mask hid is left out.
     */
    private fun below(main: UiNode, sources: List<UiNode>): Below {
        val inside = Collections.newSetFromMap(IdentityHashMap<UiNode, Boolean>())
        val found = ArrayList<Pair<Int, String>>()
        fun walk(node: UiNode) {
            if (isKeyboard(node) || !WindowFilter.keep(node)) return
            inside.add(node)
            val under = !node.visible && node.bounds.top >= main.bounds.bottom &&
                node.bounds.left < main.bounds.right && node.bounds.right > main.bounds.left
            if (under && actionable(node)) unseenName(node)?.let { found.add(node.bounds.top to it) }
            node.children.forEach(::walk)
        }
        walk(main)
        val after = sources.indexOfLast { it in inside }
        val names = found.sortedBy { it.first }.map { it.second }.distinctBy { it.lowercase() }
        val named = ArrayList<String>()
        for (name in names) {
            if (reach(named + name, names.size - named.size - 1).length > BELOW_CHARS) break
            named.add(name)
        }
        return Below(if (named.isEmpty()) MORE_BELOW else reach(named, names.size - named.size), after)
    }

    private fun reach(names: List<String>, more: Int): String =
        "[...content continues below -- scroll down to reach: " + names.joinToString(", ") { "\"$it\"" } +
            (if (more > 0) ", and $more more" else "") + "]"

    /** The name of a control that is not on screen: its own, or the first text inside it. Null when it has none to give. */
    private fun unseenName(node: UiNode): String? {
        fun first(at: UiNode): String {
            // Any number shaped like a code is masked, as a read of one element masks it.
            ownName(at, mask(at, otp = true)).takeIf { it.isNotBlank() }?.let { return it }
            for (child in at.children) {
                if (isKeyboard(child) || !WindowFilter.keep(child)) continue
                first(child).takeIf { it.isNotBlank() }?.let { return it }
            }
            return ""
        }
        // Looked at before the name is cut: a mask past the cut hides the name as well.
        return first(node).takeIf { MASKED !in it }?.let { clip(it, BELOW_NAME_CHARS) }?.takeIf { it.isNotBlank() }
    }

    /**
     * The text inside a row that the edge of its list cut off. Such text is not visible, and its box is left with its
     * real top and the edge as its bottom, or the other way round above the list. As [descendantTexts], it stops at a
     * control.
     */
    private fun cutOffTexts(node: UiNode, otp: Boolean): List<String> {
        val out = ArrayList<String>()
        fun walk(parent: UiNode) {
            for (child in parent.children) {
                if (actionable(child) || scrolls(child) || isKeyboard(child) || !WindowFilter.keep(child)) continue
                val cut = child.bounds.top > child.bounds.bottom || child.bounds.left > child.bounds.right
                if (!child.visible && cut) ownName(child, mask(child, otp)).takeIf { it.isNotBlank() }?.let(out::add)
                walk(child)
            }
        }
        walk(node)
        return out
    }

    /**
     * The list the header describes, which is the one a plain scroll moves. Sideways pagers are already left
     * out. Of the lists at least half the size of the biggest, the last in the walk is taken: the innermost,
     * so a list wins over the scroller wrapped around it. Samsung puts each settings list inside a
     * full-screen coordinator that reports only a backward scroll, and reading that one put "atBottom" on a
     * page that had just opened at the top.
     */
    private fun mainScroller(found: List<UiNode>): UiNode? {
        val biggest = found.maxOfOrNull(::area) ?: return null
        return found.lastOrNull { area(it) * 2 >= biggest }
    }

    private fun area(node: UiNode): Long {
        val width = (node.bounds.right - node.bounds.left).coerceAtLeast(0).toLong()
        val height = (node.bounds.bottom - node.bounds.top).coerceAtLeast(0).toLong()
        return width * height
    }

    private fun numeric(value: String): Boolean = value.trim().matches(numericPattern)

    /**
     * A name or value on one line, without backticks or quotes that would end the line early. Text is cut
     * only when it is very long; get_text reads up to 2,048 characters of it.
     */
    private fun clip(value: String, limit: Int = TEXT_CHARS): String {
        val flat = value.replace('`', '\'').replace('"', '\'').replace(whitespace, " ").trim()
        return if (flat.length > limit) flat.take(limit - 3).trimEnd() + "..." else flat
    }

    companion object {
        private const val NAME_CHARS = 80
        private const val TEXT_CHARS = 500
        /** The longest name a row may take from the text inside it. Longer text stays as lines of its own. */
        private const val ROW_NAME_CHARS = 160
        private const val ROW_TEXTS = 8
        private const val TRUNCATED = "[truncated]\n"
        /** The extension's own words where its snapshot stops before the page does (`dom-analysis.js`). */
        internal const val MORE_BELOW = "[...content continues below -- scroll down and observe]"
        /** The longest the line for what is below may be, and the longest name in it. */
        internal const val BELOW_CHARS = 240
        private const val BELOW_NAME_CHARS = 30
        /** What a mask leaves of a text (PasswordMask). */
        private const val MASKED = "••••"
        private const val SYSTEM_UI = "com.android.systemui"
        private val whitespace = Regex("\\s+")
        private val numericPattern = Regex("[\\d.,%\\s+-]+")

        internal fun clickable(node: UiNode): Boolean = node.clickable || node.longClickable

        internal fun actionable(node: UiNode): Boolean =
            clickable(node) || node.checkable || node.editable || node.range != null

        /** A container the agent can scroll: a list or page that reports a way to move. */
        internal fun scrolls(node: UiNode): Boolean = node.scrollable && (node.canScrollForward || node.canScrollBackward)

        /**
         * The one control inside a row, when that control is a switch, check box or radio with nothing to act
         * on inside it. A checkable container holding its own controls is not merged into the row.
         */
        internal fun soleCheckable(node: UiNode): UiNode? {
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
            fun inner(parent: UiNode): Boolean = parent.children.any { it.visible && (actionable(it) || scrolls(it) || inner(it)) }
            return only.takeIf { it.checkable && !it.editable && !inner(it) }
        }

        /**
         * The node whose state a ref's line shows. For a row merged with its switch or radio that is the
         * control; for anything else it is the node itself. Reads and watches answer from this node.
         */
        fun controlOf(node: UiNode): UiNode =
            if (clickable(node)) soleCheckable(node)?.takeIf { !clickable(it) } ?: node else node
    }
}
