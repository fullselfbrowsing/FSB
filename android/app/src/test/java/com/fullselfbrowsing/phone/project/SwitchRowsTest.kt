package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.project.SwitchRowsTest.Extra.*
import com.fullselfbrowsing.phone.project.SwitchRowsTest.Nest.*
import com.fullselfbrowsing.phone.project.SwitchRowsTest.Side.*
import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.EffectClassifier
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Quick task 261228-prh: a bare switch goes by the title of its own row, however its app builds that. The rows are every mix
 * of the parts below, since rows thought up one by one had left many out. One dp is one pixel.
 */
class SwitchRowsTest {
    /** Where the switch stands: beside its texts or under them. */
    private enum class Side { Right, Left, Below }

    /**
     * What has an element of its own around it: nothing, the whole row, that in another one, the texts, the switch, and so
     * on. [Press]: the whole row, which opens a page when it is pressed beside the switch. [Label]: a web page draws the
     * switch, with a label around that and the real one, which is too small to see.
     */
    private enum class Nest { Flat, Whole, Press, Card, Texts, Switch, SwitchAndWord, Both, Label, Each }

    /**
     * What the row has besides its title, summary and switch. [Value] is a word beside the switch and [Date] one beside the
     * title. [Two]: another switch, nearer to the texts.
     */
    private enum class Extra { Plain, Info, Link, Icon, Initials, State, Value, Date, Opens, OpensAndValue, Pieces, Two }

    /**
     * [spoken]: every text is a description, as with Flutter. [top]: the switch stands at the top and not in the middle, or
     * close under the texts. [lines]: of the summary. [gap]: between the title and that. [size]: of the switch.
     */
    private data class Row(
        val nest: Nest, val side: Side, val extra: Extra, val spoken: Boolean, val top: Boolean, val lines: Int, val gap: Int, val size: Int,
    )

    private fun <T> each(vararg values: T) = values.asSequence()

    private val rows = Nest.entries.asSequence().flatMap { nest -> Side.entries.asSequence().flatMap { side ->
        Extra.entries.asSequence().flatMap { extra -> each(false, true).flatMap { spoken -> each(false, true).flatMap { top ->
            each(0 to 0, 1 to 0, 2 to 0, 4 to 0, 1 to 16, 4 to 16).flatMap { (lines, gap) ->
                each(48, 24, 16).map { size -> Row(nest, side, extra, spoken, top, lines, gap, size) }
            }
        } } }
    } }.toList()

    private fun box(nodes: List<UiNode>, at: Bounds = nodes.map { it.bounds }.reduce { a, b ->
        Bounds(minOf(a.left, b.left), minOf(a.top, b.top), maxOf(a.right, b.right), maxOf(a.bottom, b.bottom))
    }) = UiNode(className = "android.view.View", bounds = at, children = nodes.mapIndexed { index, node -> node.copy(index = index) })

    private fun boxes(nodes: List<UiNode>) = if (nodes.isEmpty()) nodes else listOf(box(nodes))

    private fun drawn(switch: UiNode) = switch.bounds.let { at ->
        box(listOf(switch.copy(bounds = Bounds(at.right - 1, at.bottom - 1, at.right, at.bottom))), at).copy(webRole = "labelText")
    }

    private fun text(row: Row, label: String, left: Int, top: Int, right: Int, height: Int = 24): UiNode {
        val at = Bounds(left, top, right, top + height)
        return if (row.spoken) UiNode(contentDescription = label, bounds = at) else UiNode(text = label, bounds = at)
    }

    /** The elements of [row] from [y] down, and where it ends. With no [switched] it only opens something. */
    private fun build(row: Row, y: Int, title: String, summary: String, switched: Boolean = true): Pair<List<UiNode>, Int> {
        val sign = row.extra == Icon || row.extra == Initials
        val switches = if (row.extra == Two) 2 else 1
        val left = 16 + (if (row.side == Left) switches * (row.size + 16) else 0) + (if (sign) 56 else 0)
        val right = 384 - (if (row.side == Right) switches * (row.size + 16) else 0)
        val column = 24 + row.gap + 20 * row.lines + (if (row.extra == Link) 20 else 0)
        val tall = maxOf(column, if (sign) 40 else 0, if (row.side == Below) 0 else row.size)
        val top = y + 12 + if (row.top) 0 else (tall - column) / 2
        val switchTop = y + 12 + if (row.side == Below) tall + (if (row.top) 8 else 20) else if (row.top) 0 else (tall - row.size) / 2

        val name = text(row, title, left, top, right - 80)
        val under = when {
            row.lines == 0 -> emptyList()
            row.extra == Pieces -> List(row.lines) { text(row, "$summary $it", left, top + 24 + row.gap + 20 * it, right, 20) }
            else -> listOf(text(row, summary, left, top + 24 + row.gap, right, 20 * row.lines))
        }
        val texts = when (row.extra) {
            Icon -> listOf(text(row, "Storage", left - 56, y + 12, left - 16, 40).copy(className = "android.widget.ImageView"), name) + under
            Initials -> listOf(text(row, "JD", left - 56, y + 12, left - 16, 40), name) + under
            Info -> listOf(name, text(row, "More information", right - 36, top, right).copy(className = "android.widget.Button", clickable = true)) + under
            Date -> listOf(name, text(row, "Today", right - 72, top, right)) + under
            Link -> listOf(name) + under + text(row, "Learn more", left, top + column - 20, left + 90, 20).copy(webRole = "link", clickable = true)
            Opens, OpensAndValue -> listOf(box(listOf(name) + under).copy(clickable = true))
            else -> listOf(name) + under
        }
        val at = if (row.side == Right) 384 - row.size else if (row.side == Below) left else 16
        val switch = UiNode(checkable = true, clickable = true, bounds = Bounds(at, switchTop, at + row.size, switchTop + row.size))
        val word = when (row.extra) {
            State -> listOf(text(row, "Off", right - 72, switchTop, right))
            Value -> listOf(text(row, "30 days", right - 72, switchTop, right))
            OpensAndValue -> listOf(text(row, "30 days", right - 72, top, right))
            Two -> (if (row.side == Right) at - row.size - 16 else at + row.size + 16).let { x -> listOf(switch.copy(bounds = switch.bounds.copy(left = x, right = x + row.size))) }
            else -> emptyList()
        }

        // The word stands between the texts and the switch, and beside a switch under the texts behind it.
        val nodes: (List<UiNode>, List<UiNode>, List<UiNode>) -> List<UiNode> = { a, b, c ->
            if (row.side == Left && row.extra == Two) c + b + a else if (row.side == Left) c + a + b
            else if (row.side == Below && row.extra != OpensAndValue && row.extra != Two) a + c + b else a + b + c
        }
        val whole = Bounds(0, y, 400, maxOf(y + 12 + tall, switchTop + row.size) + 12)
        if (!switched) return (if (row.nest in apart) listOf(box(texts, whole).copy(clickable = row.nest == Press)) else texts) to whole.bottom
        val built = when (row.nest) {
            Flat -> nodes(texts, word, listOf(switch))
            Card -> listOf(box(listOf(box(nodes(texts, word, listOf(switch)), whole)), whole))
            Whole, Press -> listOf(box(nodes(texts, word, listOf(switch)), whole).copy(clickable = row.nest == Press))
            Texts -> nodes(boxes(texts), word, listOf(switch))
            Switch -> nodes(texts, word, boxes(listOf(switch)))
            SwitchAndWord -> if (row.side == Left && row.extra != Two) listOf(switch) + texts + word else nodes(texts, emptyList(), listOf(box(nodes(emptyList(), word, listOf(switch)))))
            Both -> listOf(box(nodes(boxes(texts), boxes(word), boxes(listOf(switch))), whole))
            Label -> listOf(box(nodes(boxes(texts), word, boxes(listOf(drawn(switch)))), whole))
            Each -> listOf(box(nodes(texts, word, listOf(switch)).map { box(listOf(it)) }, whole))
        }
        return built to whole.bottom
    }

    /** With an element around all of a row. */
    private val apart = listOf(Whole, Press, Card, Both, Label, Each)

    private val quiet = "Dark theme" to "Follows the phone"
    private val asks = "Delete messages after 30 days" to "Saves space on this phone"
    private val both = "Delete history" to "Buy more storage"

    /**
     * A page with three such rows and a heading over them, and the way to the switch of the second one. Of two in a row it is
     * the one further from the texts. [switched]: whether the first row has a switch as well.
     */
    private fun page(
        row: Row, own: Pair<String, String> = quiet, first: Pair<String, String> = quiet, last: Pair<String, String> = quiet,
        heading: String = "General", switched: Boolean = true,
    ): Pair<UiNode, List<Int>> {
        var y = 60
        val nodes = mutableListOf(text(row, heading, 16, 40, 200, 20))
        for ((at, words) in listOf(first, own, last).withIndex()) {
            val (more, end) = build(row, y, words.first, words.second, switched || at > 0)
            nodes += more
            y = end
        }
        val page = box(nodes)
        val path = switches(page).let { all ->
            if (row.extra == Two) all[(if (switched) 2 else 0) + if (row.side == Left) 0 else 1] else all[if (switched) 1 else 0]
        }
        return page to path
    }

    /** Whether pressing the switch at [path] is judged by a text that asks. */
    private fun asks(page: UiNode, path: List<Int>) = EffectClassifier.of("", ControlText.on(page, path), "click") != Effect.Ordinary

    /** [asks] on the [page] with these words. */
    private fun asks(
        row: Row, own: Pair<String, String> = quiet, first: Pair<String, String> = quiet, last: Pair<String, String> = quiet,
        heading: String = "General", switched: Boolean = true,
    ) = page(row, own, first, last, heading, switched).let { (page, path) -> asks(page, path) }

    private fun switches(node: UiNode): List<List<Int>> =
        if (node.checkable) listOf(emptyList()) else node.children.flatMap { child -> switches(child).map { listOf(child.index) + it } }

    private fun none(which: Sequence<Row>) = assertEquals(emptyList<Row>(), which.take(3).toList())

    @Test
    fun aSwitchAlwaysGoesByItsOwnTitle() {
        none(rows.asSequence().filter { !far(it) && !asks(it, own = asks) })
        none(rows.asSequence().filter { asks(it) })
    }

    /** Far over the switch a title is not found where it is a control, or where a word behind the switch could be it as well. */
    private fun far(row: Row) = row.side == Below && (row.gap > 0 || !row.top && row.extra in doubtful)

    private val doubtful = listOf(Value, Opens, OpensAndValue)

    /**
     * [node] in a list that ends at [top] and [bottom]. Of what is hidden past that, newer versions of Chrome leave only the
     * edge, and views the far side as well, so that the box is upside down.
     */
    private fun cut(node: UiNode, top: Int, bottom: Int, flat: Boolean): UiNode {
        val at = node.bounds
        val left = when {
            at.bottom <= top -> at.copy(top = top, bottom = if (flat) top else at.bottom)
            at.top >= bottom -> at.copy(top = if (flat) bottom else at.top, bottom = bottom)
            else -> at.copy(top = maxOf(at.top, top), bottom = minOf(at.bottom, bottom))
        }
        return node.copy(bounds = left, visible = at.bottom > top && at.top < bottom, children = node.children.map { cut(it, top, bottom, flat) })
    }

    @Test
    fun aRowTheEdgeOfItsListCutsOffGoesByItsTitleToo() {
        // What the edge leaves of a title over the switch can be too little to tell that from one far over it.
        val some = rows.asSequence().filter { it.size == 24 && it.gap == 0 && it.nest in listOf(Flat, Whole, Texts) && (it.side != Below || it.extra !in doubtful) }
        for (flat in listOf(true, false)) {
            val missed = some.flatMap { row ->
                val (page, path) = page(row, own = asks)
                val at = path.fold(page) { node, index -> node.children[index] }.bounds
                // From where the row begins until the edge is in the switch, and the other way round.
                val above = (at.top - 60..at.bottom - 8 step 6).asSequence().map { cut(page, it, 2000, flat) to it }
                val below = (at.top + 8..at.bottom + 60 step 6).asSequence().map { cut(page, 0, it, flat) to it }
                (above + below).filter { (cut, _) -> !asks(cut, path) }.map { (_, edge) -> "$row at $edge, switch at $at" }
            }
            assertEquals(emptyList<String>(), missed.take(5).toList())
        }
    }

    @Test
    fun itGoesByAnotherRowOnlyWhereNothingTellsTheTwoApart() {
        none(rows.asSequence().filter { asks(it, first = both) })
        none(rows.asSequence().filter { asks(it, first = both, switched = false) })
        // Under its own texts, with no element around it all, it is as near to those of the next row.
        none(rows.asSequence().filter { (it.side != Below || it.nest in apart) && asks(it, last = both) })
        // Where the title is a control, which could be any button, the nearest text counts too.
        none(rows.asSequence().filter { it.extra != Opens && it.extra != OpensAndValue && asks(it, heading = "Delete history") })
    }
}
