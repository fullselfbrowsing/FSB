package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.MaskNode
import kotlin.math.abs

/**
 * The words the owner reads on a control, by which the safety check tells what pressing it does (quick task 261228-prh).
 *
 * A control says something itself only where its app sets it there. A menu entry, a row of a list and every button of an
 * app built with Compose say nothing: their words are in elements inside them, and a bare switch's stand beside it.
 *
 * [own] is what the control says itself. Unless that is a text on it, [names] are what names it, and [more] are the other
 * texts in it. [others] are the controls at the same point where nothing says which of them is on top. All of it is the
 * app's own text, unmasked, since it is only judged and never leaves the phone.
 */
data class ControlText(
    val own: String = "",
    val names: List<String> = emptyList(),
    val more: List<String> = emptyList(),
    val others: List<ControlText> = emptyList(),
) {
    private val blank: Boolean get() = !readable(own) && names.isEmpty() && more.isEmpty()

    /** The words found on the same control by two ways of looking at it. */
    operator fun plus(other: ControlText): ControlText =
        copy(names = (names + other.names).distinct(), more = (more + other.more).distinct())

    companion object {
        /** A control with more texts than a row has holds a page, whose texts say nothing about pressing it. Its title does. */
        private const val ROW_TEXTS = 8

        /** How many boxes around a switch can be its row and say its words themselves. */
        private const val ROW_BOXES = 2

        /** A text this short in the place of a picture: a person's initials, or a sign. */
        private const val INITIALS = 2

        /** What a page writes on a switch or beside it for the way it stands, also as "ON/OFF". */
        private val STATES = setOf("on", "off", "enabled", "disabled")
        private val NO_LETTERS = Regex("\\P{L}+")

        /** The role of a web page's label. A press on one goes to its switch, or puts the cursor in its field. Nothing says which. */
        private const val LABEL = "labelText"

        private val shows = { node: UiNode -> node.visible }
        private val all = { _: UiNode -> true }

        /** What to go by on [node]: what shows of it, and all there is. Nothing shows of one that is hidden whole. */
        private fun views(node: UiNode): List<(UiNode) -> Boolean> = if (node.visible) listOf(shows, all) else listOf(all)

        /**
         * The words on [node], which takes a press itself. [around] are its ancestors, the nearest last, and are looked at
         * only for a switch with no words in it. A field's text is its value, and a list's rows do not name the list.
         *
         * A press does the same when the keyboard or the edge of the screen hides a part of the control, and an agent can
         * press one that is hidden whole. So what shows on it counts, and so does all there is.
         *
         * The words on a label are those on its switch. A page can hide that and draw one of its own, and then the label is it.
         */
        fun of(node: UiNode, around: List<UiNode> = emptyList()): ControlText =
            (if (node.webRole == LABEL) node.children.firstNotNullOfOrNull { switchIn(it, around + node) } else null)
                ?: views(node).map { read(node, around, it) }.reduce(ControlText::plus)

        /** [of] by one of the [views]. */
        private fun read(node: UiNode, around: List<UiNode>, counts: (UiNode) -> Boolean): ControlText {
            if (node.editable) return ControlText()
            val turns = turns(node)
            // Some switches say "ON" or "OFF" themselves, which names none of them. And a sign from an icon font is a text
            // without a letter, whose description says what it stands for.
            val said = listOf(plain(node), node.contentDescription).filterNot { turns && state(it) }
            val own = said.firstOrNull(::readable) ?: said.firstOrNull().orEmpty()
            if (!wordsInside(node)) return ControlText(own)
            val inside = TextNodes.inside(node, counts).filter { says(it) && !(turns && state(plain(it))) }
            // A row with one switch in it is that switch, so what the switch says names the row as well.
            val switch = Projector.soleCheckable(node, counts)?.takeIf { !Projector.clickable(it) }?.let(::plain)
            // The first real text is the title. A picture's words may stand before it, as a text too on a web page.
            val title = inside.firstOrNull { readable(it.text) && !picture(it) } ?: inside.firstOrNull()
            val more = if (turns) goesOn(inside.dropWhile { it !== title }, ::plain).map(::plain) else emptyList()
            val names = (listOfNotNull(switch, title?.let(::plain)).filter(::readable) + more)
                .ifEmpty { if (turns && !readable(own)) beside(node, around, counts) else emptyList() }
            val others = if (inside.size > ROW_TEXTS) emptyList() else inside.filter { it !== title }.map(::plain)
            // A web link leads somewhere, and its first text is what it is about: "How to buy a house".
            return if (node.webRole == "link") ControlText(own, emptyList(), names + others) else ControlText(own, names, others)
        }

        /** Whether a press on [node] turns something on or off. */
        private fun turns(node: UiNode): Boolean = node.checkable || node.webRole == LABEL

        /** Whether [node] is a switch with nothing to read on it, so that only what stands beside it can name it. */
        fun bare(node: UiNode): Boolean = node.checkable && read(node, emptyList(), views(node).first()).blank

        /**
         * Whether the owner reads the words on [node] in the elements inside it, since it has no text itself, or a switch only
         * one for how it stands. What an app has a control say aloud, its description, can be something else than what stands
         * on it.
         */
        private fun wordsInside(node: UiNode): Boolean =
            !node.editable && (!readable(node.text) || turns(node) && state(node.text)) && !Projector.scrolls(node)

        /**
         * Whether the words in a control are still those that were in it [then]. Rows with no text of their own are alike
         * from outside, so once a new one comes in above them, another row stands where [then] was and would pass for it.
         * [now] reads the control as it is, and only when its words can tell. All of them do, whatever hides a part by now.
         * Of a long page [then] has only what showed (ScreenCapture), and that is to show still.
         */
        fun sameWords(then: UiNode, now: () -> UiNode): Boolean {
            if (!then.uniqueId.isNullOrBlank() || !wordsInside(then)) return true
            val here = now()
            val words = read(then, emptyList(), all)
            return words == read(here, emptyList(), all) || !words.blank && words == read(here, emptyList(), shows)
        }

        /** [of], for the node at [path], the child indexes down from [root]. Null when there is none. */
        fun on(root: UiNode, path: List<Int>): ControlText? {
            val around = ArrayList<UiNode>()
            var node = root
            for (index in path) {
                around.add(node)
                node = node.children.firstOrNull { it.index == index } ?: return null
            }
            return of(node, around)
        }

        /**
         * The words on the control a touch at a point reaches, or null when there is none there. A touch goes to the
         * topmost element that takes one, so a text or picture on top of a button is passed through, and a button on a
         * card is pressed and not the card. A switch that takes none itself counts when nothing around it does either.
         */
        fun at(root: UiNode, x: Int, y: Int): ControlText? {
            val reached = reached(root, x, y, emptyList(), ::takes)
                .ifEmpty { reached(root, x, y, emptyList(), UiNode::checkable) }
            return reached.firstOrNull()?.copy(others = reached.drop(1))
        }

        private fun reached(node: UiNode, x: Int, y: Int, around: List<UiNode>, takes: (UiNode) -> Boolean): List<ControlText> {
            val found = ArrayList<ControlText>()
            for (child in topFirst(node)) {
                val here = reached(child, x, y, around + node, takes)
                found += here
                // A view says when it is drawn, and so does Compose, so nothing under it gets the touch. A web page says
                // nothing: a bar that stays at its top is listed before the links that scroll away under it. There all count.
                if (here.isNotEmpty() && child.drawingOrder > 0) break
            }
            if (found.isEmpty() && node.visible && covers(node, x, y) && takes(node)) found += of(node, around)
            return found
        }

        /** Whether [node] takes a press on what is in it. */
        fun takes(node: UiNode): Boolean = Projector.clickable(node) || node.webRole == LABEL

        /** The words on the first switch in [node]. */
        private fun switchIn(node: UiNode, around: List<UiNode>): ControlText? =
            if (node.checkable) of(node, around) else node.children.firstNotNullOfOrNull { switchIn(it, around + node) }

        /** What stands at a point, whether it takes a touch or not: the last element there, as far down as they go. */
        fun deepest(node: UiNode, x: Int, y: Int): UiNode? {
            for (child in node.children.asReversed()) deepest(child, x, y)?.let { return it }
            return node.takeIf { covers(it, x, y) }
        }

        private fun covers(node: UiNode, x: Int, y: Int): Boolean =
            x in node.bounds.left..node.bounds.right && y in node.bounds.top..node.bounds.bottom

        /** Views are listed by where they stand and say in which order they are drawn. Compose lists its elements in that order. */
        private fun topFirst(node: UiNode): List<UiNode> = node.children.sortedBy { it.drawingOrder }.asReversed()

        /**
         * What stands beside a switch: a text or a picture, or a control by its title ([opens]). [title]: it can be the
         * switch's. [onLine]: it is on the switch's line. With no [label] it only takes up room there.
         */
        private class Word(val node: UiNode, val label: String, val title: Boolean, val opens: Boolean, val onLine: Boolean) {
            val text = title && !opens
        }

        /**
         * What names a switch with no words in it: what a [row] around it says itself, and the texts beside it.
         *
         * Those on its own line settle which row it stands in, since in a list whose rows are no elements of their own the
         * next row's title is as near. Before the switch all of them count, as nothing says which is the title. After it only
         * the first does: behind a tick and the sender comes the subject of a mail. A title can be a control as well, one
         * that opens a page about what the switch turns on. But a text settles it, and a control does not: not every button
         * can be told from a title. With nothing to settle it the nearest text on either side counts.
         *
         * The boxes around it are looked at from the inside out, up to the list it is in, as a word in its own box can be for
         * how it stands.
         */
        private fun beside(node: UiNode, around: List<UiNode>, counts: (UiNode) -> Boolean): List<String> {
            // A switch that a page draws itself is as large as the label around the real one, which can be too small to see.
            val place = around.lastOrNull { it.webRole == LABEL }?.let { node.copy(bounds = it.bounds) } ?: node
            // Flutter gives every text as a description. Where anything near has a text, a description is a sign's.
            val spoken = around.takeLast(2).firstOrNull()?.let { near -> inOrder(near).none { !it.editable && readable(it.text) } } == true
            val names = LinkedHashSet<String>()
            // Whether its row says its words itself, whether any text names it by now, and whether one on its line does.
            var said = false
            var found = false
            var settled = false
            // Whether it is in a box with other rows, so that what is around that is about them all.
            var shared = false
            for ((depth, level) in TextNodes.around(node, around, counts).withIndex()) {
                if (depth < ROW_BOXES) row(level.box, spoken)?.let { said = names.add(it) || said }
                val sides = listOf(level.before, level.after).map { side -> words(place, side, found, shared) { word(place, it, counts, spoken) } }
                fun settles(side: List<Word>) = side.any { it.text && it.onLine }
                val sure = sides.any(::settles)
                val lost = !sure && !found && !said
                // A text on the line tells which row the switch is in, so a control or a sign over the switch is another's. It
                // also tells on which side of the switch the words are, and a control on the other side is no title.
                val (before, after) = sides.map { side ->
                    side.filter { it.label.isNotEmpty() && (!sure && !settled || it.text || it.onLine && !(it.opens && sure && !settles(side))) }
                }
                val here = (if (settled) emptyList() else follows(after, lost)) + leads(place.takeIf { !said }, before, lost) +
                    centred(place, sides.first())
                here.mapTo(names, Word::label)
                found = found || here.any(Word::text)
                settled = settled || sure
                shared = shared || inOrder(level.box).any { it.checkable && it !== node && !onLine(place, it) }
            }
            return names.toList()
        }

        /**
         * The words on one [side] of a [switch], as far as the next field, or the next switch once a title is [found]. Two
         * switches with none between them are about the same, as in a table with a tick for each person. But past one on
         * another line, or out of a box [shared] with one, only what is on the line can still be about this switch.
         */
        private fun words(switch: UiNode, side: Sequence<UiNode>, found: Boolean, shared: Boolean, word: (UiNode) -> Word?): List<Word> {
            val words = ArrayList<Word>()
            var past = shared
            for (node in side) {
                val other = Projector.actionable(node) && inOrder(node).any(UiNode::checkable)
                if (node.editable || other && (found || words.any(Word::title))) break
                if (!node.checkable) word(node)?.takeIf { it.onLine || !past }?.let(words::add)
                past = past || other && !onLine(switch, node)
            }
            return words
        }

        /** [node] beside a [switch], or null when it says nothing. The words on a button and in a web link say what those do. */
        private fun word(switch: UiNode, node: UiNode, counts: (UiNode) -> Boolean, spoken: Boolean): Word? {
            val onLine = onLine(switch, node)
            if (!Projector.actionable(node)) return plain(node).takeIf(::readable)?.let { Word(node, it, titles(node, spoken), opens = false, onLine) }
            if (node.webRole == "link" || button(node)) return Word(node, "", title = false, opens = true, onLine)
            val title = (listOf(node) + TextNodes.inside(node, counts)).firstOrNull { titles(it, spoken) }
            return title?.let { Word(node, plain(it), title = true, opens = true, onLine) }
        }

        /** What names a switch of the words after it, nearest first: the first title, if any is on its line or it is [lost]. */
        private fun follows(words: List<Word>, lost: Boolean): List<Word> {
            val title = words.firstOrNull { it.text || it.title && it.onLine }.takeIf { lost || words.any { it.title && it.onLine } }
            val more = goesOn(words.dropWhile { it !== title }.filter { it === title || it.text }, Word::label)
            return words.filterIndexed { at, word -> word === title || at == 0 && word.onLine || word in more }
        }

        /** What belongs to the first of [texts]: a sentence with a link in it comes in pieces, with the spaces between them. */
        private fun <T> goesOn(texts: List<T>, label: (T) -> String): List<T> = texts.zipWithNext()
            .takeWhile { (one, next) -> label(one).last().isWhitespace() || label(next).first().isWhitespace() }.map { it.second }

        /**
         * What names a switch of the words before it, nearest first: those on its line, and the title right over the [switch]
         * itself or, as one is over its summary, over a text that counts already. A control over that is the row before. When
         * it is [lost] the nearest text counts too, with what is beside that.
         */
        private fun leads(switch: UiNode?, words: List<Word>, lost: Boolean): List<Word> {
            val nearest = words.firstOrNull { lost && it.text }
            val under = listOfNotNull(switch).toMutableList()
            return words.asSequence().filterIndexed { at, word ->
                val counts = word.onLine || (if (word.opens) listOfNotNull(switch) else under).any { over(word.node, it) } ||
                    nearest != null && word.text && onLine(nearest.node, word.node)
                if (counts && word.title) under += word.node
                counts && (word.title || at == 0)
            }.take(ROW_TEXTS).toList()
        }

        /**
         * Whether [upper] stands right over [lower]. Most headings keep more distance, and so do most rows. Of what is hidden
         * past the upper edge only that edge is left.
         */
        private fun over(upper: UiNode, lower: UiNode): Boolean {
            val (above, below) = upper.bounds to lower.bounds
            val near = (if (flat(upper)) height(lower) else minOf(height(upper), height(lower))) / 2
            return above.top <= below.top && below.top - maxOf(above.top, above.bottom) <= near &&
                above.left < below.right && above.right > below.left
        }

        /**
         * The title that keeps a distance from its summary, as on a plain web page. A switch stands beside the middle of its
         * row, so of the [words] before it, nearest first, the text over the others that puts it there belongs to them, with
         * what is beside that. It can stand at the top of its row as well. There the words do not begin lower than it does, and
         * what keeps more distance from them than a line is high is the row before.
         */
        private fun centred(switch: UiNode, words: List<Word>): List<Word> {
            var top = Int.MAX_VALUE
            var bottom = Int.MIN_VALUE
            var line = 0
            fun off(from: Int) = abs(from + bottom - switch.bounds.top - switch.bounds.bottom)
            for (word in words) {
                val at = word.node.bounds
                bottom = maxOf(bottom, at.bottom)
                // What is no title, such as a link under the summary, only takes up room.
                if (!word.title) continue
                if (line > 0 && at.bottom <= top) {
                    if (top <= switch.bounds.top && top - at.bottom >= minOf(line, height(word.node))) return emptyList()
                    if (2 * off(at.top) <= off(top)) return words.filter { it.text && onLine(it.node, word.node) }
                }
                top = minOf(top, at.top)
                line = height(word.node)
            }
            return emptyList()
        }

        /**
         * What an element around a switch says itself, as a row of an app built with Flutter does, or a card there that says the
         * words of all its rows. With several switches and titles in it, it says what they are all about, and a page its title.
         */
        private fun row(node: UiNode, spoken: Boolean): String? = plain(node).takeIf {
            readable(it) && !state(it) && !Projector.scrolls(node) && !node.className.endsWith("WebView") &&
                (inOrder(node).filter(UiNode::checkable).singleOrNull() != null ||
                    inOrder(node).none { inside -> inside !== node && !Projector.actionable(inside) && titles(inside, spoken) })
        }

        /**
         * Whether [node] is a text that can be a switch's title. The switch's own state is none, and neither are initials or
         * the words of a picture, which say what the picture does: "Delete" on a bin. A description is a title where every
         * text is [spoken].
         */
        private fun titles(node: UiNode, spoken: Boolean): Boolean =
            !picture(node) && (if (spoken) plain(node) else node.text).let { it.count(Char::isLetter) > INITIALS && !state(it) }

        private fun state(text: String): Boolean =
            readable(text) && text.lowercase().split(NO_LETTERS).all { it.isEmpty() || it in STATES }

        private fun picture(node: UiNode): Boolean = node.className.endsWith("Image") || node.className.endsWith("ImageView")

        /**
         * Whether [other] stands on the line of [node]. Of what is hidden past an edge of the screen or of its list only that
         * edge is left: its box is flat there, or upside down. It can be on the line of a switch that reaches the edge too.
         */
        private fun onLine(node: UiNode, other: UiNode): Boolean {
            val (here, there) = node.bounds to other.bounds
            if (!flat(node) && !flat(other)) return there.top < here.bottom && there.bottom > here.top
            return minOf(there.top, there.bottom) <= maxOf(here.top, here.bottom) && maxOf(there.top, there.bottom) >= minOf(here.top, here.bottom)
        }

        private fun flat(node: UiNode): Boolean = height(node) <= 0

        private fun height(node: UiNode): Int = node.bounds.bottom - node.bounds.top

        private fun inOrder(node: UiNode): Sequence<UiNode> = sequenceOf(node) + node.children.asSequence().flatMap(::inOrder)

        /** A view says by its class that it is a button, and a web page by a role. Compose puts an empty button into its own. */
        private fun button(node: UiNode): Boolean {
            val kinds = listOf(node.className, node.webRole) + node.children.filter { !Projector.actionable(it) }.map { it.className }
            return kinds.any { it.endsWith("button", ignoreCase = true) }
        }

        private fun plain(node: UiNode): String =
            TextNodes.name(node, MaskNode(node.text, node.hint, node.contentDescription))

        private fun says(node: UiNode): Boolean = readable(plain(node))

        private fun readable(text: String): Boolean = text.any(Char::isLetter)
    }
}

/**
 * Where the words of a control stand. The snapshot names a control for the agent by them (Projector), and the safety check
 * judges a press by them ([ControlText]), so what the agent reads as "Delete" is judged as "Delete" too.
 */
internal object TextNodes {
    /** The plain text and pictures that show inside a node. */
    fun shown(node: UiNode): List<UiNode> = inside(node) { it.visible }

    /**
     * The text inside a row that the edge of its list cut off. Such text is not visible, and its box is left with its
     * real top and the edge as its bottom, or the other way round above the list.
     */
    fun cutOff(node: UiNode): List<UiNode> = inside(node) {
        !it.visible && (it.bounds.top > it.bounds.bottom || it.bounds.left > it.bounds.right)
    }

    /** What is inside a node and [counts], stopping at anything that is its own control. */
    fun inside(node: UiNode, counts: (UiNode) -> Boolean): List<UiNode> {
        val out = ArrayList<UiNode>()
        fun walk(parent: UiNode) {
            for (child in parent.children) {
                if (Projector.actionable(child) || Projector.scrolls(child) || isKeyboard(child) || !WindowFilter.keep(child)) continue
                // A box that is not on screen can hold text that is (ScreenCapture).
                if (counts(child)) out.add(child)
                walk(child)
            }
        }
        walk(node)
        return out
    }

    /** What stands in a [box] around a node on either side of it, nearest first. */
    class Level(val box: UiNode, val before: Sequence<UiNode>, val after: Sequence<UiNode>)

    /**
     * The boxes around [node], from the inside out, with what [counts] in each of them beside the one before. The list it
     * is in comes last, since what is outside of that belongs to something else.
     */
    fun around(node: UiNode, ancestors: List<UiNode>, counts: (UiNode) -> Boolean): Sequence<Level> = sequence {
        var below = node
        for (box in ancestors.asReversed()) {
            val at = box.children.indexOfFirst { it === below }
            if (at < 0) return@sequence
            val before = box.children.subList(0, at).asReversed().asSequence().flatMap { all(it, counts).toList().asReversed() }
            val after = box.children.subList(at + 1, box.children.size).asSequence().flatMap { all(it, counts) }
            yield(Level(box, before, after))
            if (Projector.scrolls(box)) return@sequence
            below = box
        }
    }

    /** [node] and what is in it, as far down as its controls, and without what is in a list. */
    private fun all(node: UiNode, counts: (UiNode) -> Boolean): Sequence<UiNode> = when {
        !counts(node) || Projector.scrolls(node) || !WindowFilter.keep(node) -> emptySequence()
        Projector.actionable(node) -> sequenceOf(node)
        else -> sequenceOf(node) + node.children.asSequence().flatMap { all(it, counts) }
    }

    /** What a node calls itself, from [mask], its texts as the caller may show them: a field by its hint, a slider without its number. */
    fun name(node: UiNode, mask: MaskNode): String = when {
        node.editable -> mask.hint.ifBlank { mask.contentDescription }
        node.range != null -> listOf(mask.contentDescription, mask.text).firstOrNull { it.isNotBlank() && !numeric(it) }.orEmpty()
        else -> mask.text.ifBlank { mask.contentDescription }
    }

    fun numeric(value: String): Boolean = value.trim().matches(numericPattern)

    fun isKeyboard(node: UiNode): Boolean {
        val blob = node.className.lowercase()
        return blob.contains("keyboard") || blob.contains("inputmethod")
    }

    private val numericPattern = Regex("[\\d.,%\\s+-]+")
}
