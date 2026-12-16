package com.fullselfbrowsing.phone.act

/**
 * Compares the snapshot before an action with the one after it and says what changed, in the shape the
 * extension's change_report uses: the app and activity as the url, refs that appeared or went away, flags
 * or values that changed on the same ref, text fields whose value changed, a dialog that opened and where
 * focus went. Refs are the selectors. Lists are cut to the extension's caps.
 */
object Verifier {
    fun diff(before: String, after: String): ChangeReport {
        val was = Screen.parse(before)
        val now = Screen.parse(after)
        val urlChanged = was.url != now.url
        val added = now.lines.keys.filter { it !in was.lines }.map { now.lines.getValue(it) }.toMutableList()
        val removed = was.lines.keys.filter { it !in now.lines }.map { was.lines.getValue(it) }.toMutableList()
        val attrs = ArrayList<Map<String, Any?>>()
        val inputs = LinkedHashMap<String, Map<String, String>>()
        // A text field can come back under a new ref once its text changes. The same box (role, name and
        // region) that went away and came back is the same field, reported as an input change.
        for (old in removed.filter { it.role == "textbox" }) {
            val same = added.firstOrNull { it.role == "textbox" && it.name == old.name && it.region == old.region } ?: continue
            added.remove(same)
            removed.remove(old)
            if (old.value != same.value) {
                inputs[same.ref] = mapOf("before" to (old.value ?: ""), "after" to (same.value ?: ""))
            }
        }
        for ((ref, line) in now.lines) {
            val old = was.lines[ref] ?: continue
            if (line.role == "textbox" && old.value != line.value) {
                inputs[ref] = mapOf("before" to (old.value ?: ""), "after" to (line.value ?: ""))
                continue
            }
            for (flag in (old.flags + line.flags).distinct()) {
                val had = flag in old.flags
                val has = flag in line.flags
                if (had != has) attrs.add(attr(ref, flag.trim('[', ']'), had.toString(), has.toString()))
            }
            if (old.value != line.value) attrs.add(attr(ref, "value", old.value, line.value))
            if (old.name != line.name) attrs.add(attr(ref, "name", old.name, line.name))
            if (old.role != line.role) attrs.add(attr(ref, "role", old.role, line.role))
            if (old.region != line.region) attrs.add(attr(ref, "region", old.region, line.region))
        }
        val dialogs = added.filter { it.region == "Dialog" }
        val focus = if (was.focus != now.focus) mapOf("from" to was.focus, "to" to now.focus) else null
        val truncated = dialogs.size > CAP_DIALOGS || added.size > CAP_NODES || removed.size > CAP_NODES ||
            attrs.size > CAP_ATTRS
        // A sample that is not a snapshot (none parsed on either side) still counts when its text changed.
        val unparsed = was.url == null && now.url == null && was.lines.isEmpty() && now.lines.isEmpty()
        // Lines past the caps are not compared one by one, so a change in how many there are counts too.
        val hadEffect = urlChanged || added.isNotEmpty() || removed.isNotEmpty() || attrs.isNotEmpty() ||
            inputs.isNotEmpty() || focus != null || was.keyboard != now.keyboard || was.scroll != now.scroll ||
            was.viewport != now.viewport || was.markers != now.markers || (unparsed && before != after)
        return ChangeReport(
            hadEffect = hadEffect,
            fields = linkedMapOf(
                "url" to mapOf("before" to was.url, "after" to now.url, "changed" to urlChanged),
                "title_changed" to (was.title != now.title),
                "dialogs_opened" to dialogs.take(CAP_DIALOGS).map { mapOf("selector" to it.ref, "text" to it.name) },
                "nodes_added" to added.take(CAP_NODES).map(::node),
                "nodes_removed" to removed.take(CAP_NODES).map(::node),
                "attrs_changed" to attrs.take(CAP_ATTRS),
                "inputs_changed" to inputs,
                "focus_shift" to focus,
                "keyboard_changed" to (was.keyboard != now.keyboard),
                "scroll" to if (was.scroll != now.scroll) mapOf("before" to was.scroll, "after" to now.scroll) else null,
                "truncated" to truncated,
                "cross_origin" to false,
            ),
        )
    }

    private fun node(line: Line): Map<String, Any?> = mapOf("tag" to line.role, "text" to line.name, "selector" to line.ref)

    private fun attr(ref: String, name: String, before: String?, after: String?): Map<String, Any?> =
        mapOf("selector" to ref, "attr" to name, "before" to before, "after" to after)

    private const val CAP_DIALOGS = 3
    private const val CAP_NODES = 5
    private const val CAP_ATTRS = 8
}

data class ChangeReport(
    val hadEffect: Boolean,
    val fields: Map<String, Any?>,
)

/** One `eN: role "name" [flags] = "value"` line, as the projector writes it. */
internal data class Line(
    val ref: String,
    val role: String,
    val name: String,
    val flags: List<String>,
    val value: String?,
    val region: String,
)

/** The parts of a snapshot the change report compares. */
internal class Screen(
    val url: String?,
    val title: String?,
    val focus: String?,
    val keyboard: Boolean,
    val scroll: String?,
    val lines: Map<String, Line>,
    val viewport: String? = null,
    /** The "[N more elements not shown]" and "[truncated]" lines, which stand for lines past the caps. */
    val markers: List<String> = emptyList(),
) {
    companion object {
        private val lineShape = Regex("^`(e\\d+): (\\S+)(?: \"([^\"]*)\")?((?: \\[[^\\]]+])*)(?: = \"([^\"]*)\")?`$")
        private val flagShape = Regex("\\[[^\\]]+]")
        private val packageShape = Regex("^> App: (\\S+) ")
        // Everything from the last " | Activity: " on is written by the projector. The app's label comes
        // before it, so a label that copies these fields cannot set them.
        private val tailShape = Regex(
            "^Activity: (\\S+) \\| Scroll: (.+) \\| Keyboard: (\\S+) \\| Viewport: (\\S+) \\| Focus: (\\S+)$",
        )
        private val markerShape = Regex("^\\[(\\d+ more elements not shown|truncated)]$")

        fun parse(snapshot: String): Screen {
            var url: String? = null
            var title: String? = null
            var focus: String? = null
            var keyboard = false
            var scroll: String? = null
            var viewport: String? = null
            var region = ""
            val lines = LinkedHashMap<String, Line>()
            val markers = ArrayList<String>()
            for (raw in snapshot.lineSequence()) {
                val text = raw.removePrefix("<<untrusted-content>>").removeSuffix("<</untrusted-content>>")
                when {
                    text.startsWith("# ") && title == null -> title = text.removePrefix("# ")
                    // Only before the first region: a label with a line break in it comes before the real
                    // header line, which is the last one read.
                    text.startsWith("> App: ") && region.isEmpty() -> {
                        val at = text.lastIndexOf(" | Activity: ")
                        val tail = if (at < 0) null else tailShape.find(text.substring(at + 3))
                        val pkg = packageShape.find(text)?.groupValues?.get(1)
                        url = if (pkg != null && tail != null) "app://$pkg/${tail.groupValues[1]}" else null
                        scroll = tail?.groupValues?.get(2)
                        keyboard = tail?.groupValues?.get(3) == "visible"
                        viewport = tail?.groupValues?.get(4)
                        focus = tail?.groupValues?.get(5)?.takeIf { it != "none" }
                    }
                    text.startsWith("## ") -> region = text.removePrefix("## ")
                    markerShape.matches(text) -> markers.add(text)
                    else -> lineShape.find(text)?.let { match ->
                        val ref = match.groupValues[1]
                        lines[ref] = Line(
                            ref = ref,
                            role = match.groupValues[2],
                            name = match.groupValues[3],
                            flags = flagShape.findAll(match.groupValues[4]).map { it.value }.toList(),
                            value = match.groups[5]?.value,
                            region = region,
                        )
                    }
                }
            }
            return Screen(url, title, focus, keyboard, scroll, lines, viewport, markers)
        }
    }
}
