package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Regressions for the review of quick task 261216-0id: each case is a tree the first version got wrong. */
class ProjectorReviewTest {
    private val screenBounds = Bounds(0, 0, 1080, 2340)

    private fun text(label: String, index: Int = 0, top: Int = 0) = UiNode(
        windowId = 1, className = "android.widget.TextView", text = label, index = index,
        bounds = Bounds(40, top, 900, top + 60),
    )

    private fun root(vararg children: UiNode, pkg: String = "com.example.app") = UiNode(
        windowId = 1, className = "android.widget.FrameLayout", packageName = pkg, bounds = screenBounds,
        children = children.mapIndexed { i, child -> child.copy(index = i) },
    )

    private fun fixture(vararg roots: UiNode) = Fixture(roots.toList(), "com.example.app", "App", ".Main", windowId = 1)

    private fun body(refs: RefTable, vararg roots: UiNode): String =
        Projector(refs).project(fixture(*roots)).snapshot

    private fun body(vararg roots: UiNode): String = body(RefTable(), *roots)

    private fun row(vararg children: UiNode, top: Int = 400, clickable: Boolean = true, longClickable: Boolean = false) = UiNode(
        windowId = 1, className = "android.widget.LinearLayout", clickable = clickable, longClickable = longClickable,
        bounds = Bounds(0, top, 1080, top + 150), children = children.mapIndexed { i, child -> child.copy(index = i) },
    )

    @Test
    fun aCodeNestedInATappableRowIsMasked() {
        val card = row(UiNode(windowId = 1, className = "android.widget.LinearLayout", children = listOf(
            text("Your verification code", 0), text("482913", 1),
        )))
        val out = body(root(card))
        assertFalse(out, out.contains("482913"))
        // The row is still there to tap; what it says is masked, as the same text outside a row is.
        assertTrue(out, out.contains("button \"••••\""))
    }

    @Test
    fun longTextIsKeptAndAScreenSizedClickableRootDoesNotSwallowIt() {
        val message = "Hey, the meeting moved to 4:30 PM in room 12B on the third floor. Bring the slides and the printed " +
            "agenda, and tell Sam the projector in that room needs the HDMI adapter from the cupboard."
        val bubble = text(message).copy(longClickable = true)
        val out = body(root(bubble))
        assertTrue(out, out.contains(message))
        val error = "Sign in failed"
        val detail = "Incorrect password. You have 2 attempts left before your account is locked for 30 minutes."
        val page = UiNode(
            windowId = 1, className = "android.widget.FrameLayout", clickable = true, bounds = screenBounds,
            children = listOf(text(error, 0), text(detail, 1)),
        )
        val shown = body(root(page))
        assertTrue(shown, shown.contains("text \"$error\""))
        assertTrue(shown, shown.contains("text \"$detail\""))
    }

    @Test
    fun aRemovedRowsButtonGoesStaleAndTheNextRowKeepsItsOwn() {
        fun contact(name: String, top: Int) = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", bounds = Bounds(0, top, 1080, top + 150),
            children = listOf(
                text(name, 0, top),
                UiNode(windowId = 1, className = "android.widget.ImageButton", contentDescription = "Delete", clickable = true,
                    index = 1, bounds = Bounds(900, top, 1040, top + 100)),
            ),
        )
        val refs = RefTable()
        val before = body(refs, root(contact("Alice", 300), contact("Bob", 450), contact("Carol", 600)))
        val deletes = Regex("`(e\\d+): button \"Delete\"`").findAll(before).map { it.groupValues[1] }.toList()
        assertEquals(3, deletes.size)
        assertEquals(3, deletes.toSet().size)
        // Alice's row goes and Bob's slides up into its place.
        val after = body(refs, root(contact("Bob", 300), contact("Carol", 450)))
        assertNull(refs.keyFor(deletes[0]))
        assertTrue(after, after.contains("`${deletes[1]}: button \"Delete\"`"))
        assertTrue(after, after.contains("`${deletes[2]}: button \"Delete\"`"))
    }

    @Test
    fun anUnlabeledFieldTakesTheNearestLabel() {
        fun field() = UiNode(windowId = 1, className = "android.widget.EditText", editable = true)
        val form = UiNode(windowId = 1, className = "android.widget.LinearLayout", children = listOf(
            text("First name", 0), field().copy(index = 1), text("Last name", 2), field().copy(index = 3),
        ))
        val out = body(root(form))
        assertTrue(out, out.contains("textbox \"First name\""))
        assertTrue(out, out.contains("textbox \"Last name\""))
        fun radio() = UiNode(windowId = 1, className = "android.widget.RadioButton", checkable = true)
        val group = UiNode(windowId = 1, className = "android.widget.RadioGroup", children = listOf(
            radio().copy(index = 0), text("Light", 1), radio().copy(index = 2, checked = true), text("Dark", 3),
        ))
        val themed = body(root(group))
        assertTrue(themed, themed.contains("radio \"Light\""))
        assertTrue(themed, themed.contains("radio \"Dark\" [checked]"))
    }

    @Test
    fun aLabelCannotSpellAnotherButtonsKey() {
        fun pay(label: String, top: Int) = UiNode(
            windowId = 1, className = "android.widget.Button", text = label, clickable = true, bounds = Bounds(200, top, 600, top + 80),
        )
        val out = body(root(pay("Pay", 1000), pay("Pay", 1500), pay("Pay@4,20", 1800)))
        val refs = Regex("`(e\\d+): button").findAll(out).map { it.groupValues[1] }.toList()
        assertEquals(3, refs.size)
        assertEquals(3, refs.toSet().size)
    }

    @Test
    fun aCheckableContainerWithItsOwnButtonIsNotMerged() {
        val alarm = UiNode(
            windowId = 1, className = "android.widget.LinearLayout", checkable = true, checked = true,
            children = listOf(text("7:00 alarm", 0), UiNode(windowId = 1, className = "android.widget.Button",
                text = "Delete alarm", clickable = true, index = 1)),
        )
        val out = body(root(row(alarm)))
        assertTrue(out, out.contains("button \"Delete alarm\""))
        assertTrue(out, out.contains("7:00 alarm"))
    }

    @Test
    fun shortTextsInsideALongerOneAreKept() {
        val out = body(root(row(text("Location", 0), text("On", 1)), row(text("Alice", 0), text("12:30", 1), text("2", 2), top = 700)))
        assertTrue(out, out.contains("button \"Location, On\""))
        assertTrue(out, out.contains("button \"Alice, 12:30, 2\""))
    }

    @Test
    fun aListAndAFieldKeepTheirRefsAsTheyAreUsed() {
        fun list(first: String) = UiNode(
            windowId = 1, className = "androidx.recyclerview.widget.RecyclerView", resourceId = "id/list",
            scrollable = true, canScrollForward = true, canScrollBackward = true, bounds = Bounds(0, 300, 1080, 2000),
            children = listOf(text(first, 0, 320)),
        )
        fun field(typed: String) = UiNode(
            windowId = 1, className = "android.widget.EditText", resourceId = "id/search", hint = "Search", text = typed,
            editable = true, bounds = Bounds(0, 100, 1080, 200),
        )
        val refs = RefTable()
        val first = body(refs, root(field(""), list("Apples")))
        val second = body(refs, root(field("bat"), list("Pears")))
        val listRef = Regex("`(e\\d+): list").find(first)!!.groupValues[1]
        val fieldRef = Regex("`(e\\d+): textbox").find(first)!!.groupValues[1]
        assertTrue(second, second.contains("`$listRef: list"))
        assertTrue(second, second.contains("`$fieldRef: textbox \"Search\" = \"bat\"`"))
    }

    @Test
    fun aViewFromARefusedAppInsideAnotherAppIsNotShown() {
        // Since 261216-pn4 a refused app is one the owner set to Off; out of the box PayPal is Auto.
        AppAccess.use(AppAccessStore(MemoryPrefs()).apply { setMode("com.paypal.android.p2pmobile", AppAccess.Mode.Off) })
        try {
            val embedded = UiNode(windowId = 1, className = "android.widget.Button", text = "Approve payment", clickable = true,
                packageName = "com.paypal.android.p2pmobile")
            val out = body(root(text("Checkout", 0), embedded))
            assertTrue(out, out.contains("Checkout"))
            assertFalse(out, out.contains("Approve payment"))
        } finally {
            AppAccess.use(null)
        }
    }

    @Test
    fun aSwitchThatDoesNotShowDoesNotMakeItsRowOne() {
        val switch = UiNode(windowId = 1, className = "android.widget.Switch", checkable = true, bounds = Bounds(900, 420, 1040, 500))
        assertTrue(body(root(row(text("Dark theme"), switch))).contains("switch \"Dark theme\""))
        val out = body(root(row(text("Dark theme"), switch.copy(visible = false))))
        assertTrue(out, out.contains("button \"Dark theme\""))
    }

    @Test
    fun aSwitcherIsNotASwitch() {
        val switcher = UiNode(windowId = 1, className = "android.widget.TextSwitcher", text = "Headline", clickable = true)
        val out = body(root(switcher))
        assertTrue(out, out.contains("button \"Headline\""))
        assertNotEquals(-1, out.indexOf("Headline"))
    }

    @Test
    fun aPublishedKeyKeepsThePathItWasFoundAt() {
        val target = UiNode(windowId = 1, className = "android.widget.Button", text = "Send", clickable = true, index = 2)
        val tree = root(text("a", 0), text("b", 1), target)
        val refs = RefTable()
        refs.publish(listOf(tree))
        val ref = refs.assign(tree.children[2])
        val place = refs.placeOf(refs.keyFor(ref)!!)
        assertNotNull(place)
        assertEquals(1, place!!.windowId)
        assertEquals(listOf(2), place.path)
    }
}
