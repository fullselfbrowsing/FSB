package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.Effect
import com.fullselfbrowsing.phone.safety.EffectClassifier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261228-prh: a press is judged by the words the owner reads on the control, wherever its app draws them. */
class ControlTextTest {
    private fun text(label: String, at: Bounds = Bounds()) =
        UiNode(className = "android.widget.TextView", text = label, bounds = at)

    private fun picture(label: String, at: Bounds = Bounds()) =
        UiNode(className = "android.widget.ImageView", contentDescription = label, bounds = at)

    /** An element that takes a press and has no words of its own, as a menu entry and every Compose button are. */
    private fun control(vararg children: UiNode, at: Bounds = Bounds(), order: Int = 0) = UiNode(
        className = "android.view.View", clickable = true, bounds = at, children = numbered(*children), drawingOrder = order,
    )

    private fun box(vararg children: UiNode, at: Bounds = Bounds(0, 0, 1080, 2340)) =
        UiNode(className = "android.widget.FrameLayout", bounds = at, children = numbered(*children))

    private fun switch(at: Bounds = Bounds(), clickable: Boolean = false, text: String = "") =
        UiNode(className = "android.widget.Switch", checkable = true, clickable = clickable, text = text, bounds = at)

    private fun numbered(vararg children: UiNode) = children.mapIndexed { index, child -> child.copy(index = index) }

    /** As Android gives what is under the keyboard. Past an edge of the screen or of its list the box changes as well. */
    private fun hidden(node: UiNode, at: Bounds = node.bounds) = node.copy(visible = false, bounds = at)

    private fun asks(words: ControlText?): Effect = EffectClassifier.of("", words, "click")

    /** The name the agent reads for the only control in [node]. */
    private fun snapshot(node: UiNode): String = Projector().project(
        Fixture(nodes = listOf(box(node)), packageName = "com.example.app", appLabel = "App", activity = ".Main", viewport = "1080x2340"),
    ).snapshot

    @Test
    fun aControlWithNoWordsOfItsOwnSaysWhatTheTextInItSays() {
        val at = Bounds(0, 100, 1080, 260)
        val menu = control(box(text("Delete", Bounds(40, 120, 400, 240)), at = at), at = at)
        // A Compose button holds its text and an empty element that says it is a button.
        val send = control(text("Send", Bounds(40, 120, 400, 240)), UiNode(className = "android.widget.Button", bounds = at), at = at)
        for ((node, word, effect) in listOf(Triple(menu, "Delete", Effect.Delete), Triple(send, "Send", Effect.Send))) {
            val words = ControlText.of(node)
            assertEquals(ControlText("", listOf(word)), words)
            assertEquals(word, effect, asks(words))
            // What the agent reads and what a press is judged by come from the same text.
            val line = snapshot(node)
            assertTrue(line, line.contains("\"$word\""))
        }
        assertEquals("an icon says what it does too", Effect.Delete, asks(ControlText.of(control(picture("Delete")))))
        // One that says nothing at all is not named by the text beside it, for the agent as little as for the check.
        val bare = box(text("Delete", Bounds(40, 120, 400, 240)), control(at = Bounds(900, 120, 1040, 240)))
        assertEquals(ControlText(), ControlText.on(bare, listOf(1)))
        assertEquals(1, Regex("Delete").findAll(snapshot(bare)).count())
    }

    @Test
    fun aRowIsNamedByItsTitleAndItsOtherTextsCountOnlyWhenAsShortAsAButtons() {
        val mail = ControlText.of(control(text("Amazon"), text("Your order has shipped"), text("9:41")))
        assertEquals(ControlText("", listOf("Amazon"), listOf("Your order has shipped")), mail)
        assertEquals(Effect.Ordinary, asks(mail))
        assertEquals(Effect.Ordinary, asks(ControlText.of(control(text("Sam"), text("Send me the file")))))
        assertEquals(Effect.Purchase, asks(ControlText.of(control(text("3 items"), text("Checkout"), text("$24.50")))))
        // A picture stands before the title and does not take its place.
        assertEquals(
            ControlText("", listOf("How to buy a house"), listOf("Book")),
            ControlText.of(control(picture("Book"), text("How to buy a house"))),
        )
        // Chrome gives the words of a picture as a text.
        val photo = UiNode(className = "android.widget.Image", text = "Photo")
        assertEquals(ControlText("", listOf("Delete all of the messages"), listOf("Photo")), ControlText.of(control(photo, text("Delete all of the messages"))))
        assertEquals(listOf("Photo"), ControlText.of(control(photo)).names)
    }

    @Test
    fun aControlIsJudgedByItsOwnTextAndByMoreWhenItHasOnlyADescription() {
        assertEquals(ControlText("Open"), ControlText.of(control(text("Send")).copy(text = "Open", contentDescription = "Pay")))
        // What is spoken can be something else than what the owner reads, so both count.
        val spoken = ControlText.of(control(text("Buy now")).copy(contentDescription = "cta_primary"))
        assertEquals(ControlText("cta_primary", listOf("Buy now")), spoken)
        assertEquals(Effect.Purchase, asks(spoken))
        assertEquals(Effect.Send, asks(ControlText.of(control(text("Open")).copy(contentDescription = "Sam, Send me the file"))))
        // A number says nothing about a press, so the words in it still do.
        assertEquals(ControlText("24.50", listOf("Pay")), ControlText.of(control(text("Pay")).copy(text = "24.50")))
        // Neither does a sign from an icon font, which is a letter to nobody.
        assertEquals(ControlText("Delete"), ControlText.of(control().copy(text = "\uE872", contentDescription = "Delete")))
    }

    @Test
    fun aRowWithASwitchIsNamedByItsTitleAndByTheSwitch() {
        assertEquals(listOf("Allow from this source"), ControlText.of(control(text("Allow from this source"), switch())).names)
        assertEquals(
            listOf("Share my password", "Sam's phone"),
            ControlText.of(control(text("Sam's phone"), switch(text = "Share my password"))).names,
        )
        // One that takes a press itself is a control of its own.
        assertEquals(listOf("Sam's phone"), ControlText.of(control(text("Sam's phone"), switch(clickable = true, text = "Pay"))).names)
    }

    @Test
    fun aBareSwitchIsNamedByTheTitleOnItsOwnLine() {
        // Two rows that are no elements of their own, so the next row's title comes right after the first switch.
        val page = box(
            text("Location", Bounds(40, 100, 600, 180)), switch(Bounds(900, 100, 1040, 180), clickable = true),
            text("Allow from this source", Bounds(40, 300, 600, 380)), switch(Bounds(900, 300, 1040, 380), clickable = true),
        )
        assertEquals(ControlText("", listOf("Location")), ControlText.on(page, listOf(1)))
        assertEquals(ControlText("", listOf("Allow from this source")), ControlText.on(page, listOf(3)))
        assertEquals(ControlText("", listOf("Location")), ControlText.at(page, 950, 140))
        assertNull(ControlText.on(page, listOf(9)))
        // Rows can touch. The next one begins where the line ends.
        val tight = box(text("Location", onLine.copy(left = 40, right = 600)), switch(onLine, clickable = true), text("Delete history", Bounds(40, 400, 600, 500)))
        assertEquals(listOf("Location"), names(tight, 1))
        // With no title on its line both sides count, since either may be its own.
        val stacked = box(
            text("Location", Bounds(40, 100, 600, 180)), switch(Bounds(40, 200, 200, 280), clickable = true),
            text("Allow from this source", Bounds(40, 300, 600, 380)),
        )
        assertEquals(listOf("Allow from this source", "Location"), ControlText.on(stacked, listOf(1))?.names)
        // A title in the row around it is found as well.
        val nested = box(box(text("Pair new device", Bounds(40, 100, 600, 180))), box(switch(Bounds(900, 100, 1040, 180), clickable = true)))
        assertEquals(listOf("Pair new device"), ControlText.on(nested, listOf(1, 0))?.names)
        // One with words in it needs nobody else's, and neither does one that has a description.
        assertEquals(ControlText("Wi-Fi"), ControlText.on(box(text("Pay"), switch(text = "Wi-Fi", clickable = true)), listOf(1)))
        assertEquals(ControlText("Done"), ControlText.on(box(text("Buy milk"), switch(clickable = true).copy(contentDescription = "Done")), listOf(1)))
        // The rest of the window is read only for one with none, and a number is none.
        val past = switch().copy(children = listOf(hidden(text("Wi-Fi"))))
        for (bare in listOf(switch(), switch(text = "1"), switch(text = "OFF"), switch().copy(contentDescription = "Off"), past)) assertTrue(ControlText.bare(bare))
        for (named in listOf(switch(text = "Wi-Fi"), control(), control(text("Wi-Fi")).copy(checkable = true), hidden(past))) {
            assertFalse(named.toString(), ControlText.bare(named))
        }
    }

    /** A switch at the right of a line, the title of the next row under it, and what else is on the line. */
    private val onLine = Bounds(900, 300, 1040, 400)
    private val nextRow = text("Location", Bounds(40, 500, 600, 580))
    private val linked = control(text("Allow from this source", Bounds(40, 320, 600, 380)), at = Bounds(0, 300, 800, 400))

    private fun names(page: UiNode, vararg path: Int) = ControlText.on(page, path.toList())?.names

    @Test
    fun aBareSwitchIsNamedByATitleOnItsLineThatIsAControlAsWell() {
        // The title opens a page of its own, and the plain text nearest to the switch is the next row's title.
        val switch = switch(onLine, clickable = true)
        val page = box(linked, switch, nextRow)
        assertEquals(listOf("Location", "Allow from this source"), names(page, 1))
        assertEquals(Effect.Unsure, asks(ControlText.at(page, 950, 350)))
        // A text the control has itself does as well as one in it.
        assertEquals(listOf("Location", "Pair"), names(box(linked.copy(text = "Pair", children = emptyList()), switch, nextRow), 1))
        // An icon between the two does not hide it, in a box of their own or not, and neither does one with a description.
        val help = control(picture("Help", Bounds(810, 320, 850, 380)), at = Bounds(800, 300, 860, 400))
        for (sign in listOf(help, picture("New", Bounds(810, 320, 850, 380)))) {
            assertTrue(names(box(linked, sign, switch, nextRow), 2).orEmpty().contains("Allow from this source"))
            assertTrue(names(box(box(linked, sign), box(switch), nextRow), 1, 0).orEmpty().contains("Allow from this source"))
        }
        // A title that is no control is surely the switch's own, also with the icon between the two.
        val plain = text("Allow calls", Bounds(40, 320, 600, 380))
        assertEquals(listOf("Allow calls"), names(box(plain, help, switch, nextRow), 2))
        // A box may reach over the line, and what is in it stand above that.
        val higher = box(text("Pay", Bounds(40, 120, 600, 180)))
        assertEquals(listOf("Allow calls"), names(box(higher, plain, help, switch, nextRow), 3))
        assertEquals("nothing on the line but an icon", listOf("Location", "Pay"), names(box(higher, help, switch, nextRow), 2))
        // What is on another line or in a list names nothing, and neither does what a field owns.
        val above = control(text("Pay", Bounds(40, 120, 600, 180)), at = Bounds(0, 100, 800, 200))
        val list = box(linked).copy(scrollable = true, canScrollForward = true)
        for (other in listOf(above, list)) assertEquals(listOf("Location"), names(box(other, switch, nextRow), 1))
        val field = UiNode(className = "android.widget.EditText", editable = true, bounds = Bounds(610, 300, 860, 400))
        assertEquals(listOf("Location"), names(box(linked, field, switch, nextRow), 2))
        // Two switches side by side share the title, and what stands behind another one with a title between them does not count.
        val second = switch(Bounds(610, 300, 700, 400), clickable = true)
        assertEquals(listOf("Location", "Allow from this source"), names(box(linked, second, switch, nextRow), 2))
        val between = Bounds(710, 320, 890, 380)
        assertEquals(listOf("Allow calls"), names(box(linked, second, text("Allow calls", between), switch, nextRow), 3))
        // A sign between them is no title, and what the other switch says itself is about that one.
        assertEquals(listOf("Off", "Allow calls"), names(box(plain, second, text("Off", between), switch, nextRow), 3))
        assertEquals(listOf("Allow calls"), names(box(plain, second.copy(text = "Delete"), switch, nextRow), 2))
    }

    @Test
    fun whatStandsBesideABareSwitchNeverHidesTheTitleAboveIt() {
        val above = text("Allow from this source", Bounds(40, 200, 600, 280))
        val switch = switch(onLine, clickable = true)
        val more = control(text("Learn more", Bounds(40, 320, 300, 380)), at = Bounds(40, 300, 300, 400))
        assertEquals(listOf("Learn more", "Allow from this source"), names(box(above, switch, more), 1))
        // The title stands before the group that holds the switch and what is beside it.
        val help = control(picture("Help", Bounds(810, 320, 850, 380)), at = Bounds(800, 300, 860, 400))
        for (beside in listOf(more, help)) {
            val page = box(above, box(beside, switch, at = Bounds(0, 300, 1080, 400)))
            assertEquals(Effect.Unsure, asks(ControlText.on(page, listOf(1, 1))))
            assertEquals(Effect.Unsure, asks(ControlText.at(page, 950, 350)))
        }
        // Neither does a row between the two that opens a page of its own.
        val opens = control(text("Blocked senders", Bounds(40, 210, 600, 270)), at = Bounds(40, 200, 600, 280))
        val higher = text("Allow from this source", Bounds(40, 100, 600, 180))
        assertEquals(listOf("Allow from this source"), names(box(higher, opens, switch), 2))
    }

    @Test
    fun whatIsInABoxWithABareSwitchNeverHidesTheTitleBesideThatBox() {
        val switch = switch(onLine, clickable = true)
        val title = text("Allow from this source", Bounds(40, 320, 600, 380))
        val at = Bounds(700, 300, 1080, 480)
        // The switch's state, a sign, or a word under it.
        val said = listOf(
            text("Off", Bounds(700, 320, 860, 380)), picture("New", Bounds(700, 320, 860, 380)), text("Recommended", Bounds(700, 420, 1040, 470)),
        )
        for (word in said) {
            val page = box(title, box(word, switch, at = at), nextRow)
            assertEquals(listOf(word.text.ifBlank { "New" }, "Allow from this source"), names(page, 1, 1))
            assertEquals(Effect.Unsure, asks(ControlText.at(page, 950, 350)))
        }
        // One with a title of its own over it needs none of those further out, unless they stand on its line.
        val stacked = box(text("Dark theme", Bounds(700, 200, 1040, 280)), switch, at = Bounds(700, 200, 1080, 400))
        assertEquals(listOf("Dark theme"), names(box(text("Delete history", Bounds(40, 100, 600, 180)), stacked, nextRow), 1, 1))
        assertEquals(listOf("Dark theme", "Allow from this source"), names(box(title, stacked, nextRow), 1, 1))
        // A word on that line can be for how the switch stands as well, so the first text of all on it counts.
        val word = box(text("Blocked", Bounds(700, 320, 860, 380)), switch, at = Bounds(700, 300, 1080, 400))
        assertEquals(listOf("Blocked", "Allow from this source"), names(box(title, word, nextRow), 1, 1))
        assertEquals("a title that opens a page", listOf("Blocked", "Allow from this source"), names(box(linked, word, nextRow), 1, 1))
        // A tick stands before its title, and what comes after that is no title: the subject of a mail.
        val tick = switch(Bounds(0, 300, 100, 400), clickable = true)
        val sender = box(tick, text("Amazon", Bounds(120, 320, 400, 380)), at = Bounds(0, 300, 400, 400))
        val delete = control(text("Delete", at), at = at)
        val shipped = text("Order shipped", Bounds(420, 320, 900, 380))
        assertEquals(listOf("Amazon"), names(box(sender, shipped, delete), 0, 0))
        assertEquals(listOf("Amazon"), names(box(box(sender), shipped), 0, 0, 0))
        // A text that is not on the line does not settle it, so the title behind the box still counts.
        val hint = box(tick, text("Recommended", Bounds(0, 420, 100, 470)), at = Bounds(0, 300, 100, 480))
        assertEquals(listOf("Recommended", "Delete history"), names(box(hint, text("Delete history", Bounds(120, 320, 400, 380))), 0, 0))
        // Of two boxes side by side each has its own.
        val other = box(text("Delete history", Bounds(0, 320, 400, 380)), switch(Bounds(420, 300, 600, 400), clickable = true), at = Bounds(0, 300, 600, 400))
        val dark = box(text("Dark theme", Bounds(620, 320, 860, 380)), switch, at = Bounds(620, 300, 1080, 400))
        assertEquals(listOf("Dark theme"), names(box(other, dark, nextRow), 1, 1))
        assertEquals(listOf("Delete history"), names(box(other, dark, nextRow), 0, 1))
    }

    @Test
    fun aRowThatIsAControlHoldsTheTitleOfTheSwitchInIt() {
        // As in Android's own settings: the row opens a page, and the switch in it is a control of its own.
        fun row(title: String, top: Int, left: Int = 0, vararg more: UiNode) =
            control(text(title, Bounds(left + 40, top + 40, left + 500, top + 110)), *more, at = Bounds(left, top, left + 1080, top + 150))
        val switch = switch(Bounds(900, 362, 1040, 488), clickable = true)
        val dark = row("Dark theme", 350, 0, switch)
        val heading = picture("Delete account", Bounds(0, 136, 1080, 350))
        for (above in listOf(row("Delete drafts", 200), heading)) {
            assertEquals(listOf("Dark theme"), names(box(above, dark, nextRow), 1, 1))
            assertEquals("in a group of its own", listOf("Dark theme"), names(box(above, box(dark, at = dark.bounds), nextRow), 1, 0, 1))
        }
        // Two tiles side by side, each with its switch under the title.
        fun tile(title: String, left: Int) = row(title, 350, left, switch(Bounds(left + 40, 470, left + 180, 550), clickable = true))
        val tiles = box(tile("Delete drafts", 0), tile("Dark theme", 540), tile("Delete history", 1080))
        assertEquals(listOf("Dark theme"), names(tiles, 1, 1))
        // One with nothing but the switch or its state in it is no row, and a text around one is still looked at.
        fun around(vararg words: UiNode) = control(*words, switch, at = Bounds(700, 350, 1080, 500))
        val opens = row("Delete drafts", 350)
        val state = text("Off", Bounds(700, 390, 860, 460))
        assertEquals(listOf("Location", "Delete drafts"), names(box(opens, around(), nextRow), 1, 0))
        assertEquals(listOf("Off", "Location", "Delete drafts"), names(box(opens, around(state), nextRow), 1, 1))
        val value = text("After 30 days", state.bounds)
        assertEquals(listOf("After 30 days", "Delete drafts"), names(box(opens.children.single(), around(value), nextRow), 1, 1))
    }

    @Test
    fun aTickIsNotNamedByTheButtonOnItsLine() {
        val tick = switch(Bounds(0, 300, 100, 400), clickable = true)
        val at = Bounds(700, 300, 1040, 400)
        val word = text("Delete", Bounds(740, 320, 1000, 380))
        // A view says by its class that it is a button, a web page by a role, and Compose by an empty button in it.
        val buttons = listOf(
            control(at = at).copy(className = "android.widget.Button", text = "Delete"),
            control(word, at = at).copy(webRole = "button"),
            control(word, at = at).copy(webRole = "popUpButton"),
            control(word, UiNode(className = "android.widget.Button", bounds = at), at = at),
            // A link leads somewhere, and a picture's description is what pressing the picture does.
            control(word, at = at).copy(webRole = "link"),
            control(picture("Delete", at), at = at),
            control(at = at).copy(className = "android.widget.ImageView", contentDescription = "Delete"),
        )
        for (button in buttons) {
            assertEquals(button.toString(), emptyList<String>(), names(box(tick, button), 0))
            // The cells of a table: neither the file's link nor the button says what the tick does.
            val file = control(text("Order 7", Bounds(200, 320, 600, 380)), at = Bounds(200, 300, 600, 400)).copy(webRole = "link")
            assertEquals(emptyList<String>(), names(box(box(box(tick), box(file), box(button))), 0, 0, 0))
        }
        // Not every button can be told from a title, so a text on the line settles what the tick is, whichever side the
        // button is listed on.
        val unknown = control(word, at = at)
        val title = text("Walk the dog", Bounds(200, 320, 600, 380))
        assertEquals(listOf("Delete"), names(box(tick, unknown), 0))
        assertEquals(listOf("Walk the dog"), names(box(tick, title, unknown), 0))
        assertEquals(listOf("Walk the dog"), names(box(unknown, tick, title), 1))
        // A picture between the tick and a title that opens a page does not hide it.
        assertEquals(listOf("New", "Delete"), names(box(tick, picture("New", Bounds(110, 320, 190, 380)), unknown), 0))
        // A row that holds a button is none, so its title still counts.
        val row = control(text("Allow calls", Bounds(200, 320, 600, 380)), control(picture("Info", at), at = at).copy(className = "android.widget.ImageButton"), at = Bounds(200, 300, 1040, 400))
        assertEquals(listOf("Allow calls"), names(box(tick, row), 0))
    }

    @Test
    fun aRowThatTookAnothersPlaceIsNotTakenForIt() {
        fun same(then: UiNode, now: UiNode) = ControlText.sameWords(then) { now }
        val delete = control(text("Delete"), text("2 photos"))
        assertTrue(same(delete, control(text("Delete"), text("2 photos"))))
        assertFalse(same(delete, control(text("Share"), text("2 photos"))))
        assertFalse(same(delete, control(text("Delete"), text("20 photos"))))
        assertFalse(same(delete, control()))
        assertFalse(same(control(), delete))
        // The words of a picture and of the switch in the row tell it apart as well, and so do those of a described one.
        assertFalse(same(control(picture("Delete")), control(picture("Share"))))
        assertFalse(same(control(text("Sam"), switch(text = "Calls")), control(text("Sam"), switch(text = "Photos"))))
        assertFalse(same(control(text("Delete")).copy(contentDescription = "Item"), control(text("Share")).copy(contentDescription = "Item")))
        // The edge of the screen hides a part of a row or all of it, and it is still the same one.
        val cut = control(hidden(text("Delete")), text("2 photos"))
        for (now in listOf(cut, hidden(control(hidden(text("Delete")), hidden(text("2 photos")))))) assertTrue(same(delete, now))
        for (now in listOf(cut, control(hidden(text("Delete")), hidden(text("2 photos"))))) {
            assertFalse(same(now, control(hidden(text("Share")), *now.children.drop(1).toTypedArray())))
        }
        // Of a page too long to read whole there was only what showed. A row of which nothing did is told from no other.
        assertTrue(same(delete, control(text("Delete"), text("2 photos"), hidden(text("Today")))))
        assertFalse(same(control(), control(hidden(text("Delete")))))
        // What a button on it says is not the row's.
        assertTrue(same(control(text("Milk"), control(text("Add"))), control(text("Milk"), control(text("Added")))))
        // One the size of a page is told by its title, however much is on it.
        fun page(title: String, lines: Int) = control(*(listOf(title) + List(lines) { "Line $it" }).map { text(it) }.toTypedArray())
        assertTrue(same(page("Delete", 90), page("Delete", 80)))
        assertFalse(same(page("Delete", 90), page("Share", 90)))
        // Nothing is read for one that a text or an id of its own tells apart, or for a field or a list.
        for (known in listOf(
            delete.copy(text = "Menu"), delete.copy(uniqueId = "7"), delete.copy(editable = true),
            delete.copy(scrollable = true, canScrollForward = true),
        )) assertTrue(ControlText.sameWords(known) { error("read") })
    }

    @Test
    fun aCardIsNotTheButtonOnIt() {
        val card = control(
            text("Milk", Bounds(40, 100, 400, 180)), control(text("Buy", Bounds(700, 220, 800, 280)), at = Bounds(660, 200, 1040, 300)),
            at = Bounds(0, 80, 1080, 320),
        )
        assertEquals(ControlText("", listOf("Milk")), ControlText.of(card))
        val page = box(card)
        assertEquals(listOf("Milk"), ControlText.at(page, 300, 250)?.names)
        assertEquals(listOf("Buy"), ControlText.at(page, 750, 250)?.names)
        // Beside the word, and still on the button.
        assertEquals(listOf("Buy"), ControlText.at(page, 1000, 210)?.names)
        assertNull("nothing there takes a press", ControlText.at(page, 300, 900))
    }

    @Test
    fun aWebLinkIsJudgedByItsTitleOnlyWhenThatIsAsShortAsAButtons() {
        fun link(vararg children: UiNode) = control(*children).copy(webRole = "link")
        assertEquals(ControlText("", emptyList(), listOf("How to buy a house", "example.com")), ControlText.of(link(text("How to buy a house"), text("example.com"))))
        assertEquals(Effect.Ordinary, asks(ControlText.of(link(text("How to buy a house")))))
        assertEquals(Effect.Purchase, asks(ControlText.of(link(text("Buy now")))))
    }

    @Test
    fun aTouchGoesToTheControlOnTop() {
        val at = Bounds(0, 100, 500, 300)
        // Views are listed by where they stand, and say in which order they are drawn.
        val said = box(control(text("Open"), at = at, order = 2), control(text("Delete"), at = at, order = 1))
        assertEquals(ControlText("", listOf("Open")), ControlText.at(said, 100, 200))
        assertEquals(Effect.Ordinary, asks(ControlText.at(said, 100, 200)))
        // Compose counts from 0: a button that floats over a row, as measured with its version 1.13.
        val floating = box(control(text("Sam"), text("Order shipped"), at = at), control(text("New chat"), at = at, order = 1))
        assertEquals(ControlText("", listOf("New chat")), ControlText.at(floating, 100, 200))
        // Text and pictures over a button let the touch through, and what is not shown takes none.
        val covered = box(control(text("Delete"), at = at), text("Sale", at), control(text("Open"), at = at).copy(visible = false))
        assertEquals(listOf("Delete"), ControlText.at(covered, 100, 200)?.names)
        // A switch that takes no press itself stands for the point when nothing around it does.
        val bare = box(text("Allow calls", Bounds(40, 100, 600, 180)), switch(Bounds(900, 100, 1040, 180)))
        assertEquals(listOf("Allow calls"), ControlText.at(bare, 950, 140)?.names)
        assertEquals(listOf("Calls"), ControlText.at(box(control(text("Calls"), switch(at), at = at)), 100, 200)?.names)
    }

    @Test
    fun aTouchOnTheLabelAroundAWebSwitchIsOneOnTheSwitch() {
        fun label(at: Bounds, vararg inside: UiNode) = box(*inside, at = at).copy(webRole = "labelText")
        // The page draws a switch of its own over one that is too small to see.
        val tiny = switch(Bounds(900, 300, 901, 301), clickable = true)
        val page = box(text("Allow from this source", Bounds(40, 320, 600, 380)), label(onLine, box(tiny, at = tiny.bounds), box(at = onLine)))
        assertEquals(listOf("Allow from this source"), ControlText.at(page, 950, 350)?.names)
        assertNull("beside the label", ControlText.at(page, 700, 350))
        // Its place is that of the label, in the middle of a row with a title that keeps a distance from its summary.
        fun row(vararg inLabel: UiNode) = box(
            text("Delete messages after 30 days", Bounds(40, 210, 600, 260)), text("Older ones are gone for good", Bounds(40, 310, 600, 490)),
            label(onLine, *inLabel),
        )
        val both = listOf("Older ones are gone for good", "Delete messages after 30 days")
        assertEquals(both, names(row(switch(Bounds(910, 360, 1040, 400), clickable = true)), 2, 0))
        val over = text("Allow from this source", Bounds(880, 230, 1060, 280))
        assertEquals("wherever that is", listOf("Allow from this source"), names(box(over, label(onLine, switch(Bounds(0, 0, 1, 1), clickable = true))), 1, 0))
        // The page can hide the real one from everybody, and put a word for each way of standing on its own.
        assertEquals(both, ControlText.at(row(), 950, 350)?.names)
        assertEquals(both, ControlText.at(row(text("ON", Bounds(900, 300, 970, 400)), text("OFF", Bounds(970, 300, 1040, 400))), 950, 350)?.names)
        // A label that has nothing but words in it is one element with those.
        val turned = row().let { page -> page.copy(children = page.children.dropLast(1) + page.children.last().copy(text = "ON OFF")) }
        assertEquals(both, ControlText.at(turned, 950, 350)?.names)
        val words = label(Bounds(100, 500, 600, 560)).copy(text = "Delete my data")
        assertEquals(ControlText("Delete my data"), ControlText.at(box(switch(Bounds(40, 500, 90, 550), clickable = true, text = "Delete my data"), words), 300, 530))
        // The words can be in the label, and a link among them leads somewhere.
        val terms = control(at = Bounds(300, 500, 400, 560)).copy(webRole = "link", text = "Terms")
        val agree = label(
            Bounds(40, 500, 900, 560),
            box(switch(Bounds(40, 500, 90, 550), clickable = true, text = "I agree to the Terms and allow calls"), at = Bounds(40, 500, 90, 550)),
            text("I agree to the ", Bounds(100, 500, 300, 560)), terms, text(" and allow calls", Bounds(400, 500, 900, 560)),
        )
        for (x in listOf(200, 600)) assertEquals("I agree to the Terms and allow calls", ControlText.at(box(agree), x, 530)?.own)
        assertEquals(ControlText("Terms"), ControlText.at(box(agree), 350, 530))
        // Nothing says that a label is that of a field, where a press only puts the cursor. The field itself says nothing.
        val field = UiNode(className = "android.widget.EditText", editable = true, clickable = true, bounds = Bounds(300, 500, 900, 560))
        val pay = text("Pay", Bounds(40, 500, 290, 560))
        for (page in listOf(box(label(Bounds(40, 500, 900, 560), pay, field)), box(label(pay.bounds, pay), field))) {
            assertEquals(listOf("Pay"), ControlText.at(page, 100, 530)?.names)
            assertEquals(ControlText(), ControlText.at(page, 600, 530))
        }
    }

    @Test
    fun aSentenceWithALinkInItNamesATickWhole() {
        val tick = switch(Bounds(0, 300, 100, 400), clickable = true)
        fun at(left: Int, top: Int = 320) = Bounds(left, top, left + 140, top + 60)
        val link = control(at = at(410)).copy(webRole = "link", text = "Terms")
        // A part in bold is a piece of its own too, and the space is before it or after it.
        val all = listOf("I agree to ", "all", " of the ", " and allow calls")
        val pieces = arrayOf(text(all[0], at(110)), text(all[1], at(260)), text(all[2], at(330)), link, text(all[3], at(560)), text("Today", at(710)), text(" at home", at(860)))
        assertEquals(all, names(box(tick, *pieces), 0))
        for (inside in listOf(pieces, arrayOf(picture("New"), *pieces))) assertEquals(all, ControlText.of(control(*inside).copy(checkable = true)).names)
        // Flutter gives the link as a control with a description, and all the rest as descriptions too.
        val spoken = arrayOf(said(all[0], at(110)), said("Terms", at(410)).copy(clickable = true), said(all[3], at(560)))
        assertEquals(listOf(all[0], all[3]), names(box(tick, *spoken), 0))
        // The texts in a row that is no tick stay apart, and so do those after a tick with no space between them.
        assertEquals(all.take(1), ControlText.of(control(*pieces)).names)
        assertEquals(listOf("Amazon"), names(box(tick, text("Amazon", at(110)), text("Order shipped", at(500))), 0))
        // One under the row of a switch is about something else.
        val under = arrayOf(text(all[0], at(110, 420)), text(all[3], at(260, 420)))
        assertEquals(listOf("Dark theme"), names(box(text("Dark theme", at(110)), switch(onLine, clickable = true), *under), 1))
    }

    @Test
    fun whatStandsOverARowWithItsOwnTitleIsAboutSomethingElse() {
        val switch = switch(onLine, clickable = true)
        val own = text("Dark theme", Bounds(40, 320, 600, 380))
        val opens = control(text("Change password", Bounds(40, 180, 600, 240)), at = Bounds(0, 140, 1080, 290))
        val sign = picture("Change password", Bounds(0, 140, 1080, 290))
        for (above in listOf(opens, sign)) {
            assertEquals(listOf("Dark theme"), names(box(above, own, switch), 2))
            assertEquals(listOf("Dark theme"), names(box(above, box(own, switch, at = row)), 1, 1))
            // It can be about a switch that has none.
            assertEquals(listOf("Change password"), names(box(above, switch), 1))
        }
        // A row with a switch of its own ends what can be about another one.
        val wallet = control(text("Wallet", Bounds(40, 180, 600, 240)), switch(Bounds(900, 160, 1040, 260), clickable = true), at = opens.bounds)
        assertEquals(listOf("Wallet"), names(box(text("Delete history", Bounds(40, 60, 600, 120)), wallet, switch), 2))
        // Ticks with a picture each, under a heading that is about them all.
        fun product(name: String, top: Int) = arrayOf(switch(Bounds(0, top, 100, top + 100), clickable = true), picture(name, Bounds(120, top, 220, top + 100)))
        val products = box(text("Buy again", Bounds(0, 100, 600, 180)), *product("Milk", 200), *product("Eggs", 320), *product("Bread", 440))
        assertEquals(listOf("Eggs"), names(products, 3))
        assertEquals(listOf("Bread"), names(products, 5))
    }

    @Test
    fun aBareSwitchInAColumnOfSwitchesGoesByTheTitleOnItsLine() {
        val tops = listOf(300, 420, 540)
        val words = listOf("Location", "Delete history", "Dark theme")
        val titles = box(*words.mapIndexed { at, word -> text(word, Bounds(200, tops[at], 800, tops[at] + 100)) }.toTypedArray(), at = Bounds(200, 300, 800, 640))
        for (left in listOf(0, 900)) {
            val switches = box(*tops.map { switch(Bounds(left, it, left + 100, it + 100), clickable = true) }.toTypedArray(), at = Bounds(left, 300, left + 100, 640))
            for ((at, word) in words.withIndex()) {
                val page = if (left == 0) box(switches, titles) else box(titles, switches)
                assertEquals(listOf(word), names(page, if (left == 0) 0 else 1, at))
            }
        }
    }

    @Test
    fun whereNothingSaysWhichIsOnTopEachControlAtThePointCounts() {
        // A web page: the bar that stays at its top is listed first, and the links that scroll away under it after it.
        val at = Bounds(0, 100, 500, 300)
        val page = box(
            box(control(text("Checkout"), at = at)),
            box(control(text("Product 5"), at = at), control(text("Delete"), at = Bounds(0, 400, 500, 600))),
        )
        val both = ControlText.at(page, 100, 200)
        assertEquals(ControlText("", listOf("Product 5"), others = listOf(ControlText("", listOf("Checkout")))), both)
        assertEquals(Effect.Purchase, asks(both))
        // Each by the rules that hold for one alone: a title counts in full, and a long text beside it does not.
        val long = box(control(text("Place the order and pay"), at = at), control(text("Sam"), text("Send me the file"), at = at))
        assertEquals(Effect.Purchase, asks(ControlText.at(long, 100, 200)))
        // A button on a card is still pressed and not the card, and one that stands alone has no others.
        assertEquals(emptyList<ControlText>(), ControlText.at(box(control(text("Buy milk"), control(text("Open"), at = at), at = at)), 100, 200)?.others)
        // Two switches that take no touch themselves are no different.
        val bare = box(switch(at, text = "Wi-Fi"), switch(at, text = "Allow calls"))
        assertEquals(listOf("Allow calls", "Wi-Fi"), ControlText.at(bare, 100, 200)?.let { listOf(it) + it.others }?.map { it.own })
    }

    @Test
    fun whatStandsAtAPointIsTheLastElementThereHoweverDeep() {
        val at = Bounds(0, 100, 500, 300)
        val page = box(control(text("Delete", Bounds(40, 120, 200, 180)), at = at), text("Open", Bounds(40, 400, 200, 460)))
        assertEquals("Delete", ControlText.deepest(page, 100, 150)?.text)
        assertEquals("android.view.View", ControlText.deepest(page, 400, 150)?.className)
        assertEquals("Open", ControlText.deepest(page, 100, 430)?.text)
        assertNull(ControlText.deepest(page, 2000, 430))
        // Of two at one point it is the one listed last.
        assertEquals("Sale", ControlText.deepest(box(text("Delete", at), text("Sale", at)), 100, 150)?.text)
    }

    @Test
    fun aFieldAndAListAreNotNamedByWhatIsInThem() {
        assertEquals(ControlText(), ControlText.of(UiNode(editable = true, clickable = true, text = "send the order", hint = "Message")))
        val list = control(text("Delete")).copy(scrollable = true, canScrollForward = true)
        assertEquals(ControlText(), ControlText.of(list))
        // One that has nothing to scroll is a control like any other.
        assertEquals(listOf("Delete"), ControlText.of(list.copy(canScrollForward = false)).names)
    }

    @Test
    fun aControlTheSizeOfAPageIsJudgedByItsTitle() {
        fun page(texts: Int) = ControlText.of(control(*(listOf("Settings", "Pay") + List(texts - 2) { "Line $it" }).map { text(it) }.toTypedArray()))
        assertEquals(listOf("Settings"), page(9).names)
        assertEquals(Effect.Purchase, asks(page(8)))
        assertEquals(Effect.Ordinary, asks(page(9)))
        // What shows of it is a row still when the rest is hidden.
        val rest = List(4) { hidden(text("Line $it")) }
        assertEquals(Effect.Purchase, asks(ControlText.of(control(text("Settings"), text("Pay"), *rest.toTypedArray(), text("Today"), text("9:41 am"), text("New")))))
    }

    @Test
    fun aControlIsJudgedTheSameWhereTheKeyboardOrAnEdgeHidesIt() {
        // Under the keyboard its box stays. Past the end of a list it runs from its real top to the edge above that, and past
        // the end of a web page it is flat.
        for (at in listOf(Bounds(40, 2000, 400, 2100), Bounds(40, 2360, 400, 2340), Bounds(40, 2340, 400, 2340))) {
            val order = text("Place order", at)
            val button = control(hidden(order), UiNode(className = "android.widget.Button"))
            // The edge of the keyboard can run through a button, whose word is under it then.
            for (control in listOf(button, hidden(button))) {
                assertEquals(ControlText("", listOf("Place order")), ControlText.of(control))
                assertEquals(Effect.Purchase, asks(ControlText.of(control)))
            }
            // A card that is hidden in part says the same as one that shows whole.
            val shows = control(text("Invoice 123"), text("Pay now", at))
            for (card in listOf(shows, control(text("Invoice 123"), hidden(text("Pay now", at))), hidden(control(hidden(text("Invoice 123")), hidden(text("Pay now", at)))))) {
                assertEquals(ControlText("", listOf("Invoice 123"), listOf("Pay now")), ControlText.of(card))
            }
            // The words of a switch in a row count too, and a control that is hidden still owns its own.
            assertEquals(listOf("Sam's phone", "Share my password"), ControlText.of(control(text("Sam's phone"), hidden(switch(at, text = "Share my password")))).names)
            assertEquals(ControlText("", listOf("Sam's phone")), ControlText.of(control(text("Sam's phone"), hidden(control(hidden(text("Pay")), at = at)))))
        }
        // What the owner reads first on it counts, also when the edge hid something before that.
        val mail = ControlText.of(control(hidden(text("Amazon")), text("Your order has shipped")))
        assertEquals(ControlText("", listOf("Your order has shipped", "Amazon"), listOf("Your order has shipped")), mail)
        // Something that still shows but has nothing to read, such as a picture's frame, does not stand for the words.
        assertEquals(listOf("Delete"), ControlText.of(control(box(), text("12"), hidden(text("Delete")))).names)
        // A touch reaches only what shows.
        assertNull(ControlText.at(box(hidden(control(text("Pay"), at = onLine))), 950, 350))
    }

    @Test
    fun aBareSwitchKeepsItsTitleWhereBothAreHidden() {
        // Under the keyboard, where each keeps its place.
        val title = hidden(text("Allow from this source", Bounds(40, 320, 600, 380)))
        assertEquals(listOf("Allow from this source"), names(box(title, hidden(switch(onLine, clickable = true)), nextRow), 1))
        // Of two after a tick, the first that shows counts, and so does one the edge or the keyboard hid before that.
        val hid = hidden(text("Dark theme", Bounds(120, 320, 400, 380)))
        assertEquals(listOf("Delete history", "Dark theme"), names(box(switch(Bounds(0, 300, 100, 400), clickable = true), hid, text("Delete history", Bounds(420, 320, 900, 380))), 0))
        val opens = hidden(linked.copy(children = linked.children.map(::hidden)))
        assertEquals(listOf("Location", "Allow from this source"), names(box(opens, hidden(switch(onLine, clickable = true)), nextRow), 1))
        // Past the end of a list or a page only the edge at 2340 is left of the places, so the line is lost and both sides count.
        for (depth in listOf(0, 60)) {
            fun past(node: UiNode) = hidden(node, Bounds(node.bounds.left, 2340 + depth, node.bounds.right, 2340))
            val gone = box(past(text("Location")), past(switch(clickable = true)), past(text("Allow from this source")), past(switch(clickable = true)))
            assertEquals(listOf("Allow from this source", "Location"), names(gone, 1))
            assertEquals(listOf("Allow from this source"), names(gone, 3))
            // Of several texts none can be told from the title.
            val texts = listOf("Backups", "Delete old ones", "Saves space").map { past(text(it)) }
            assertEquals(listOf("Saves space", "Delete old ones", "Backups"), names(box(*texts.toTypedArray(), past(switch(clickable = true))), 3))
            val long = List(12) { past(text("Line $it")) } + past(switch(clickable = true))
            assertEquals("as many as a row has", List(8) { "Line ${11 - it}" }, names(box(*long.toTypedArray()), 12))
            // A switch that shows whole is not at the edge, so the row past it says nothing about it.
            val last = box(text("Location", Bounds(40, 2200, 600, 2280)), switch(Bounds(900, 2200, 1040, 2280), clickable = true), past(text("Delete history")))
            assertEquals(listOf("Location"), names(last, 1))
            // One the edge runs through may have its title there, and which of the texts there it is nobody can say.
            val cut = box(past(text("Backups")), past(text("Delete old ones")), text("Off", Bounds(700, 2300, 800, 2340)), switch(Bounds(900, 2280, 1040, 2340), clickable = true))
            assertEquals(listOf("Off", "Delete old ones", "Backups"), names(cut, 3))
        }
    }

    @Test
    fun aBareSwitchIsNamedByTheFirstTextOnItsLineToo() {
        val switch = switch(onLine, clickable = true)
        fun line(label: String, top: Int = 300, left: Int = 40) = text(label, Bounds(left, top, left + 500, top + 50))
        val messages = line("Delete messages after 30 days")
        val saves = line("Saves space on this phone", top = 350)
        // Compose lists the title, the text under it and the switch side by side.
        assertEquals(listOf("Saves space on this phone", "Delete messages after 30 days"), names(box(messages, saves, switch, nextRow), 2))
        assertEquals(Effect.Delete, asks(ControlText.on(box(messages, saves, switch), listOf(2))))
        // So it does where the row says "Off" before its switch.
        assertEquals(listOf("Off", "Allow from this source"), names(box(line("Allow from this source"), line("Off", left = 600), switch), 2))
        // So it does in a box of their own, and after a switch the title is the first of them.
        assertEquals(listOf("Saves space on this phone", "Delete messages after 30 days"), names(box(box(messages, saves), switch), 1))
        assertEquals(listOf("Delete messages after 30 days"), names(box(switch, messages, saves), 0))
        // A tick in a list of mails: before it nothing tells the title from the rest, and after it the title is the first.
        val mail = arrayOf(line("Amazon"), line("Order shipped", left = 300), line("Today", left = 600))
        assertEquals(listOf("Today", "Order shipped", "Amazon"), names(box(*mail, switch), 3))
        assertEquals(listOf("Amazon"), names(box(switch, *mail), 0))
        assertEquals("with a star behind the tick", listOf("Amazon"), names(box(switch, switch(Bounds(1050, 300, 1080, 400)), *mail), 0))
        // The line right over it counts as well, as a title is over its summary, and one that keeps more distance does not.
        for ((top, more) in mapOf(200 to emptyList(), 250 to listOf("Delete history"))) {
            val page = box(line("Delete history", top = top), line("Location"), line("Off", left = 600), switch)
            assertEquals(listOf("Off", "Location") + more, names(page, 3))
        }
        // A touch target can be taller than its row and reach the heading over it, which hides no title either.
        val heading = line("Storage", top = 260)
        assertEquals(listOf("Saves space on this phone", "Delete messages after 30 days", "Storage"), names(box(heading, line("Delete messages after 30 days", top = 310), line("Saves space on this phone", top = 360), switch), 3))
        // So for a title in small print, which ends above the middle of the switch, and for a long one that reaches far below it.
        val small = text("Delete messages after 30 days", Bounds(40, 312, 540, 340))
        assertEquals(listOf("Saves space on this phone", "Delete messages after 30 days", "Storage"), names(box(heading, small, line("Saves space on this phone", top = 345), switch), 3))
        val long = text("Delete messages after 30 days", Bounds(40, 312, 540, 560))
        assertEquals(listOf("Off", "Delete messages after 30 days", "Storage"), names(box(heading, long, line("Off", left = 600), switch), 3))
        // A picture and the switch's state stand before the title and do not take its place.
        for (sign in listOf(picture("Storage", Bounds(0, 310, 40, 390)), line("Off", left = 0))) {
            assertEquals(listOf("Saves space on this phone", "Delete messages after 30 days"), names(box(sign, messages, saves, switch, nextRow), 3))
            // The text under a title can be all below the line. It is nearer than the title and does not hide it.
            val below = line("Allow this app to install other apps", top = 420)
            assertEquals(listOf("Unknown sources"), names(box(sign, line("Unknown sources"), below, switch, nextRow), 3))
            // With nothing else on the line the title is above it, or a control.
            val above = line("Allow from this source", top = 200)
            assertEquals(Effect.Unsure, asks(ControlText.on(box(above, switch, sign), listOf(1))))
            assertEquals(Effect.Unsure, asks(ControlText.on(box(above, sign, switch), listOf(2))))
            val opens = control(line("Allow from this source"), at = Bounds(40, 300, 800, 400))
            assertEquals(Effect.Unsure, asks(ControlText.on(box(opens, sign, switch), listOf(2))))
        }
        // A picture counts beside the title on the other side when it is on the line, on either side of the switch, or right
        // over that. One that stands anywhere else says nothing.
        fun bell(top: Int, left: Int = 40) = picture("Allow calls", Bounds(left, top, left + 80, top + 80))
        assertEquals(listOf("Allow calls"), names(box(switch, bell(310, left = 1050)), 0))
        assertEquals(listOf("Allow calls"), names(box(bell(200, left = 930), switch), 1))
        assertEquals(listOf("Every day", "Allow calls"), names(box(bell(310), switch, line("Every day", left = 1050)), 1))
        assertEquals(listOf("Allow calls"), names(box(bell(310), switch), 1))
        assertEquals(emptyList<String>(), names(box(bell(200), switch), 1))
        assertEquals(listOf("Every day"), names(box(bell(200), switch, line("Every day", left = 1050)), 1))
    }

    /** An element that gives its text as a description, as every one of an app built with Flutter does. */
    private fun said(label: String, at: Bounds, vararg inside: UiNode) =
        UiNode(className = "android.view.View", contentDescription = label, bounds = at, children = numbered(*inside))

    private val row = Bounds(0, 280, 1080, 420)

    @Test
    fun aBareSwitchIsNamedByTheRowAroundItThatSaysItsWordsItself() {
        val switch = switch(onLine, clickable = true)
        val delete = "Delete messages after 30 days\nSaves space"
        val dark = said("Dark theme", Bounds(0, 420, 1080, 560), switch(Bounds(900, 440, 1040, 540), clickable = true))
        // The rows next to it are about something else, and so is the heading over them.
        val page = box(said("Delete history", Bounds(0, 200, 1080, 280)), said(delete, row, switch), dark)
        assertEquals(listOf(delete), names(page, 1, 0))
        assertEquals(Effect.Delete, asks(ControlText.at(page, 950, 350)))
        assertEquals(listOf("Dark theme"), names(page, 2, 0))
        // The row may take a press of its own, and stand a step further out.
        assertEquals(listOf(delete), names(box(said(delete, row, switch).copy(clickable = true), dark), 0, 0))
        assertEquals(listOf(delete), names(box(said(delete, row, box(switch, at = onLine)), dark), 0, 0, 0))
        // What the box right around it says does not hide the title beside that, and how the switch stands is no name.
        val title = text("Allow from this source", Bounds(40, 320, 600, 380))
        assertEquals(listOf("Toggle", "Allow from this source"), names(box(title, said("Toggle", onLine, switch), nextRow), 1, 0))
        val opens = control(title, at = Bounds(0, 300, 800, 400))
        assertTrue(names(box(opens, said("Toggle", onLine, switch), nextRow), 1, 0).orEmpty().contains("Allow from this source"))
        assertEquals(listOf("Allow from this source"), names(box(text("Allow from this source", Bounds(40, 200, 600, 280)), said("Off", onLine, switch)), 1, 0))
        // What stands outside of the list is about all of it.
        val list = box(switch).copy(scrollable = true, canScrollForward = true)
        assertEquals(emptyList<String>(), names(box(text("Delete history", Bounds(0, 200, 1080, 280)), list), 1, 0))
        // What stands further out is no row any more.
        assertEquals(listOf("Milk"), names(box(said("Order items", row, box(box(text("Milk", Bounds(40, 320, 600, 380)), switch)))), 0, 0, 0, 1))
        // A list or a group says what all of it is about, and a page its title.
        val items = arrayOf(text("Milk", Bounds(40, 320, 600, 380)), switch, nextRow, switch(Bounds(900, 500, 1040, 580), clickable = true))
        assertEquals(listOf("Milk"), names(box(said("Order items", Bounds(0, 280, 1080, 600), *items)), 0, 1))
        val all = said("Order items", Bounds(0, 280, 1080, 600), *items.copyOf(3).requireNoNulls())
        assertEquals("one tick alone", listOf("Order items", "Milk"), names(box(all), 0, 1))
        for (whole in listOf(all.copy(className = "android.webkit.WebView"), all.copy(scrollable = true, canScrollForward = true))) {
            assertEquals(listOf("Milk"), names(box(whole), 0, 1))
        }
    }

    @Test
    fun aCardThatSaysTheWordsOfAllItsRowsNamesEverySwitchInIt() {
        val words = "Delete history\nSaves space\nDark theme"
        val at = Bounds(0, 280, 1080, 720)
        val switches = arrayOf(switch(onLine, clickable = true), switch(Bounds(900, 500, 1040, 600), clickable = true))
        val more = said("Learn more", Bounds(40, 620, 300, 700)).copy(clickable = true)
        for (card in listOf(said(words, at, *switches), said(words, at, *switches, more))) {
            for (index in 0..1) assertEquals(listOf(words), names(box(said("Privacy", Bounds(0, 200, 1080, 280)), card), 1, index))
        }
        // Where the rows have titles of their own, it says what all of them are about.
        val titles = arrayOf(said("Dark theme", Bounds(40, 320, 600, 380)), said("Location", Bounds(40, 520, 600, 580)))
        val group = said("Delete history", at, titles[0], switches[0], titles[1], switches[1])
        assertEquals(listOf("Dark theme"), names(box(group), 0, 1))
        assertEquals(listOf("Location"), names(box(group), 0, 3))
    }

    @Test
    fun aBareSwitchIsNamedByADescriptionWhereEveryTextIsOne() {
        val switch = switch(onLine, clickable = true)
        val title = said("Allow from this source", Bounds(40, 300, 600, 350))
        val under = said("Lets it install apps", Bounds(40, 350, 600, 400))
        val next = said("Dark theme", Bounds(40, 500, 600, 580))
        assertEquals(listOf("Lets it install apps", "Allow from this source"), names(box(title, under, switch, next), 2))
        // A title that opens a page of its own, or stands over the switch.
        assertEquals(listOf("Dark theme", "Allow from this source"), names(box(title.copy(clickable = true), switch, next), 1))
        assertEquals(listOf("Allow from this source"), names(box(said("Allow from this source", Bounds(40, 200, 600, 280)), switch), 1))
        // A picture's still says what the picture does, and with a text near it any other can be a sign's. FSB's own are none.
        val bin = picture("Delete", Bounds(0, 310, 40, 390))
        assertEquals(listOf("Dark theme"), names(box(bin, said("Dark theme", Bounds(40, 300, 600, 400)), switch), 2))
        val tick = switch(Bounds(0, 300, 100, 400), clickable = true)
        val unread = said("Unread", Bounds(110, 310, 150, 390))
        val delete = text("Delete old ones", Bounds(160, 300, 600, 350))
        assertEquals(listOf("Unread", "Delete old ones"), names(box(tick, unread, delete), 0))
        assertEquals("in a box of its own", listOf("Unread", "Delete old ones"), names(box(box(tick), unread, delete), 0, 0))
        val sign = said("JD", Bounds(0, 310, 40, 390))
        assertEquals(listOf("Saves space", "Delete old ones"), names(box(sign, text("Delete old ones", title.bounds), text("Saves space", under.bounds), switch), 3))
        assertEquals(listOf("Delete old ones"), names(box(tick, unread.copy(packageName = WindowFilter.OWN_PACKAGE), delete), 0))
        // What is typed into a field is no text of the page.
        val field = UiNode(className = "android.widget.EditText", editable = true, text = "Sam", bounds = Bounds(40, 600, 600, 700))
        assertEquals(listOf("Lets it install apps", "Allow from this source"), names(box(title, under, switch, field), 2))
    }

    @Test
    fun aSwitchThatSaysHowItStandsIsNamedByItsTitleAllTheSame() {
        val title = text("Allow from this source", Bounds(40, 320, 600, 380))
        for (state in listOf("OFF", "On", " Off ", "Disabled", "ON OFF", "ON/OFF")) {
            val switch = switch(onLine, clickable = true, text = state)
            assertEquals(ControlText("", listOf("Allow from this source")), ControlText.on(box(title, switch, nextRow), listOf(1)))
            assertEquals(ControlText("", listOf("Allow from this source")), ControlText.on(box(title, switch(onLine, clickable = true).copy(contentDescription = state), nextRow), listOf(1)))
            assertEquals(ControlText("", listOf("Allow calls")), ControlText.of(switch.copy(children = listOf(text("Allow calls")))))
            val inside = switch(onLine, clickable = true).copy(children = listOf(text(state, onLine)))
            assertEquals("with the word in it", ControlText("", listOf("Allow from this source")), ControlText.on(box(title, inside, nextRow), listOf(1)))
            assertTrue(ControlText.bare(inside))
            assertEquals("a button has it as its title", listOf(state), ControlText.of(control(text(state))).names)
            assertEquals(ControlText("Allow calls"), ControlText.of(switch.copy(contentDescription = "Allow calls")))
            // Not every such word is a switch's state.
            assertEquals(ControlText(state), ControlText.of(control(text("Pay")).copy(text = state)))
        }
        for (word in listOf("Block", "On call")) assertEquals(ControlText(word), ControlText.on(box(title, switch(onLine, clickable = true, text = word)), listOf(1)))
    }

    @Test
    fun anInfoButtonOnItsLineDoesNotHideTheTitleOfABareSwitch() {
        val switch = switch(onLine, clickable = true)
        val title = text("Delete messages after 30 days", Bounds(40, 300, 500, 350))
        val under = text("Saves space on this phone", Bounds(40, 350, 500, 400))
        val info = control(picture("More information", Bounds(520, 300, 560, 340)), at = Bounds(510, 300, 570, 350))
        val link = control(at = Bounds(520, 350, 700, 400)).copy(webRole = "link", contentDescription = "Learn more")
        val both = listOf("Saves space on this phone", "Delete messages after 30 days")
        assertEquals(both, names(box(title, info, under, switch, nextRow), 3))
        assertEquals(both, names(box(title, under, link, switch, nextRow), 3))
        // A line of text can hold the link.
        val more = box(under, link, text("for details", Bounds(720, 350, 880, 400)), at = Bounds(40, 350, 880, 400))
        assertTrue(names(box(title, more, switch, nextRow), 2).orEmpty().contains("Delete messages after 30 days"))
        // What the button itself says is none of the switch's, and neither is what stands past another switch.
        val delete = control(text("Delete", info.bounds), at = info.bounds)
        assertEquals(listOf("Dark theme"), names(box(delete.copy(className = "android.widget.Button"), text("Dark theme", under.bounds), switch), 2))
        assertEquals("a button that says nowhere it is one", listOf("Dark theme", "Delete"), names(box(delete, text("Dark theme", under.bounds), switch), 2))
        val other = switch(Bounds(600, 300, 700, 400), clickable = true)
        assertEquals(listOf("Saves space on this phone"), names(box(title, other, under, switch), 3))
        // So it is where a box holds all three, on either side of the switch.
        assertEquals(listOf("Saves space on this phone"), names(box(box(title, other, under), switch), 1))
        assertEquals(listOf("Delete messages after 30 days"), names(box(switch, box(title, other, under)), 0))
    }

    @Test
    fun aLongSummaryBesideABareSwitchDoesNotHideTheTitleOverIt() {
        fun at(top: Int, bottom: Int) = Bounds(40, top, 600, bottom)
        val title = text("Delete messages after 30 days", at(200, 250))
        val long = text("Older ones are gone for good", at(250, 450))
        val switch = switch(onLine, clickable = true)
        val before = text("Location", at(100, 150))
        val both = listOf("Older ones are gone for good", "Delete messages after 30 days")
        assertEquals(both, names(box(before, title, long, switch), 3))
        // An info button after the title is passed over here too, and the title may be the only description.
        val info = control(picture("Help", Bounds(620, 200, 660, 250)), at = Bounds(610, 200, 670, 250))
        assertEquals(both, names(box(before, title, info, long, switch), 4))
        // What stands under the summary or the switch is below the line.
        assertEquals(both, names(box(before, title, long, text("Works offline", at(460, 500)), switch), 4))
        val under = text("Works offline", Bounds(900, 420, 1040, 470))
        assertEquals(both, names(box(before, title, long, under, switch), 4))
        // A picture on the line reaches further up than the texts do, and a heading right over it is none of them.
        val heading = text("Storage", Bounds(0, 100, 600, 180))
        val photo = picture("Phone", Bounds(0, 190, 30, 410))
        assertEquals(both, names(box(heading, photo, title.copy(bounds = at(230, 260)), long.copy(bounds = at(260, 450)), switch), 4))
        // A box a page draws itself can have no size at all.
        assertEquals(both, names(box(before, title, long, switch(Bounds(900, 350, 900, 350), clickable = true)), 3))
        // A text as tall as the switch, or one that begins on its line, is the title.
        for (own in listOf(text("Dark theme", onLine.copy(left = 40, right = 600)), text("Dark theme", at(300, 460)), text("Dark theme", at(280, 330)))) {
            assertEquals(listOf("Dark theme"), names(box(title, own, switch), 2))
        }
        // The text over it can be a button's, which says nothing about the switch.
        val button = control(at = title.bounds).copy(className = "android.widget.Button", text = "Delete")
        assertEquals(listOf("Older ones are gone for good"), names(box(button, long, switch), 2))
        // Of a switch that is hidden past an edge no place is left to measure by.
        val gone = hidden(switch, Bounds(900, 2340, 1040, 2340))
        assertEquals(listOf("Older ones are gone for good"), names(box(title, hidden(long, at(2300, 2340)), gone), 2))
    }

    @Test
    fun aTitleThatKeepsADistanceFromItsSummaryNamesTheSwitchInTheMiddleOfBoth() {
        fun line(label: String, top: Int, bottom: Int) = text(label, Bounds(40, top, 600, bottom))
        val switch = switch(onLine, clickable = true)
        // A plain web page leaves a line free between the two. The middle of the switch is at 350, and so is that of its row.
        val title = line("Delete messages after 30 days", 210, 260)
        val under = line("Older ones are gone for good", 310, 490)
        val both = listOf("Older ones are gone for good", "Delete messages after 30 days")
        assertEquals(both, names(box(line("Location", 60, 110), title, under, switch), 3))
        assertEquals("a summary that begins over the switch", both, names(box(line("Location", 60, 110), title, line(both[0], 290, 490), switch), 3))
        assertEquals("a control there is the row before", both.take(1), names(box(control(title, at = title.bounds), under, switch), 2))
        val value = text("30 days", Bounds(620, 210, 800, 260))
        assertEquals("with a word beside the title", listOf(both[0], "30 days", both[1]), names(box(line("Location", 60, 110), title, value, under, switch), 4))
        // What stands under the summary is in the row as well, though it names nothing.
        val link = control(at = Bounds(40, 410, 300, 490)).copy(webRole = "link", text = "Learn more")
        assertEquals(both, names(box(line("Location", 60, 110), title, line(both[0], 310, 410), link, switch), 4))
        // A switch at the top of its row has the row before over it, which keeps more distance.
        val own = arrayOf(line("Dark theme", 300, 350), line("Follows the phone", 350, 550))
        val names = listOf("Follows the phone", "Dark theme")
        assertEquals(names, names(box(line("Delete history", 200, 250), *own, switch), 3))
        assertEquals("whatever is over that", names, names(box(line("Delete history", 140, 190), line("Location", 190, 240), *own, switch), 4))
        assertEquals("and however tall it is", names, names(box(line("Delete history", 100, 250), *own, switch), 3))
        assertEquals("or how small", names, names(box(line("Delete history", 225, 255), *own, switch), 3))
        assertEquals("nearer it can be the title", names + "Delete history", names(box(line("Delete history", 220, 270), *own, switch), 3))
        assertEquals("but hardly where the row is about as tall as the switch", names, names(box(line("Delete history", 220, 270), own[0], line("Follows the phone", 350, 450), switch), 3))
    }

    @Test
    fun aTitlePastTheUpperEdgeOfItsListStillNamesTheSwitch() {
        // The list begins at 290. Of what is over that only the edge is left: a box that is flat there, or upside down.
        val switch = switch(onLine, clickable = true)
        for (bottom in listOf(290, 230)) {
            val title = hidden(text("Delete messages after 30 days"), Bounds(40, 290, 600, bottom))
            fun summary(top: Int) = text("Older ones are gone for good", Bounds(40, top, 600, top + 100))
            val gone = hidden(summary(300), Bounds(40, 290, 600, bottom))
            for (more in listOf(summary(300), summary(290), gone)) {
                assertEquals(listOf("Older ones are gone for good", "Delete messages after 30 days"), names(box(title, more, switch), 2))
            }
            val lower = switch(Bounds(900, 400, 1040, 440), clickable = true)
            assertEquals("a row that keeps more distance from the edge", listOf("Older ones are gone for good"), names(box(title, summary(345), lower), 2))
            val under = switch(Bounds(40, 300, 180, 400), clickable = true)
            assertEquals("with a word behind it", listOf("30 days", "Delete messages after 30 days"), names(box(title, under, text("30 days", Bounds(200, 320, 400, 380))), 1))
        }
    }
}
