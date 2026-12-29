package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.ClickTarget
import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.project.Element
import com.fullselfbrowsing.phone.safety.DataMark

/** What a text names among the lines of a snapshot. */
internal sealed class TextMatch {
    class One(val element: Element) : TextMatch()
    class Several(val elements: List<Element>) : TextMatch()
    object None : TextMatch()
}

/**
 * Quick task 261221-6gm: finds the element a text names, for `click` with `text` and for the option `select_option`
 * chooses. It reads the names the snapshot shows, so a masked value is never matched.
 */
internal object TextTarget {
    /**
     * An element whose whole name is [text], or whose row holds it as one of its texts ("Wi-Fi" in "Wi-Fi,
     * Connected"), wins over one that only contains it. Case and spacing do not count. Contained text has to start
     * at the start of a word, so "Follow" never presses "Unfollow" and "Install" never presses "Uninstall". Among the
     * matches an element that takes an action wins over plain text, and a whole name wins over part of a row.
     */
    fun find(text: String, elements: List<Element>): TextMatch {
        val wanted = normal(text)
        if (wanted.isEmpty()) return TextMatch.None
        val named = elements.map { it to normal(it.name) }
        val titled = active(named.filter { (_, name) -> name == wanted || wanted in name.split(", ") })
        val whole = titled.filter { (_, name) -> name == wanted }
        val found = whole.ifEmpty { titled }.ifEmpty { active(named.filter { (_, name) -> startsAWord(name, wanted) }) }
        return when (found.size) {
            0 -> TextMatch.None
            1 -> TextMatch.One(found.single().first)
            else -> TextMatch.Several(found.map { it.first })
        }
    }

    /** [raw] as a click on the ref its text names among [elements], or why it names none. */
    fun resolve(raw: String, text: String, elements: List<Element>): ClickTarget =
        when (val match = find(text, elements)) {
            is TextMatch.One -> ClickTarget(EnvelopeCodec.withParam(raw, "ref", match.element.ref))
            is TextMatch.Several -> refused(raw, "text_ambiguous", ambiguous(ResultWords.wordsFor("text_ambiguous"), match.elements))
            TextMatch.None -> refused(raw, "text_not_found", ResultWords.fields("text_not_found"))
        }

    /** [words] with the lines that matched, so the agent can pick a ref. */
    fun ambiguous(words: ResultWords.Words, elements: List<Element>): Map<String, Any?> {
        val lines = elements.take(MAX_LISTED).joinToString(" ") { it.line() }
        val more = if (elements.size > MAX_LISTED) " and ${elements.size - MAX_LISTED} more" else ""
        return ResultWords.fieldsWith(words, "The matches: " + DataMark.wrap(lines + more))
    }

    private fun refused(raw: String, code: String, words: Map<String, Any?>) =
        ClickTarget(raw, HandleResult(false, code, mapOf("tool" to "click", "errorCode" to code) + words))

    private fun active(found: List<Pair<Element, String>>) = found.filter { it.first.interactive }.ifEmpty { found }

    /** Scripts without letter case, such as Chinese, put no space between words, so any place in them counts. */
    private fun startsAWord(name: String, wanted: String): Boolean {
        var at = name.indexOf(wanted)
        while (at >= 0) {
            val before = name.getOrNull(at - 1)
            if (before == null || !(before.isDigit() || before.isUpperCase() || before.isLowerCase())) return true
            at = name.indexOf(wanted, at + 1)
        }
        return false
    }

    private fun normal(value: String): String = value.trim().replace(spaces, " ").lowercase()

    private val spaces = Regex("\\s+")
    const val MAX_LISTED = 8
}
