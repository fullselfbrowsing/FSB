package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.act.StaleRef
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class RefTableTest {
    private fun radio(top: Int, index: Int) = UiNode(
        windowId = 3,
        className = "android.widget.RadioButton",
        resourceId = "id/radio",
        bounds = Bounds(100, top, 200, top + 40),
        index = index,
    )

    @Test
    fun twinsAreToldApartByWhereTheySitAndLocatedTheSameWayLater() {
        val first = radio(300, 0)
        val second = radio(700, 2)
        val root = UiNode(windowId = 3, className = "android.widget.LinearLayout", children = listOf(first, second))
        val refs = RefTable()
        refs.publish(listOf(root))
        val a = refs.assign(first)
        val b = refs.assign(second)
        assertNotEquals(a, b)
        val keyA = refs.keyFor(a)!!
        val keyB = refs.keyFor(b)!!
        assertSame(first, refs.locate(listOf(root), keyA))
        assertSame(second, refs.locate(listOf(root), keyB))
        assertEquals(listOf(0), refs.pathTo(root, keyA))
        assertEquals(listOf(2), refs.pathTo(root, keyB))
        assertEquals(emptyList<Int>(), refs.pathTo(root, refs.primaryKey(root)))
    }

    @Test
    fun aMovedTwinGoesStaleInsteadOfHittingItsSibling() {
        val refs = RefTable()
        val before = UiNode(windowId = 3, className = "android.widget.LinearLayout", children = listOf(radio(300, 0), radio(700, 1)))
        refs.publish(listOf(before))
        val ref = refs.assign(before.children[1])
        val after = UiNode(windowId = 3, className = "android.widget.LinearLayout", children = listOf(radio(100, 0), radio(500, 1)))
        refs.publish(listOf(after))
        assertEquals("refStale", refs.resolve(ref))
        assertNull(refs.keyFor(ref))
    }

    @Test
    fun aRowWithoutTextIsKeyedByItsTitleSoItSurvivesAScroll() {
        val row = UiNode(
            windowId = 3,
            className = "android.widget.LinearLayout",
            clickable = true,
            bounds = Bounds(0, 400, 1080, 560),
            children = listOf(UiNode(windowId = 3, className = "android.widget.TextView", text = "Screen timeout")),
        )
        val refs = RefTable()
        refs.publish(listOf(row))
        val ref = refs.assign(row)
        val moved = row.copy(bounds = Bounds(0, 100, 1080, 260))
        refs.publish(listOf(moved))
        assertEquals(ref, refs.resolve(ref))
        assertTrue(refs.primaryKey(row).endsWith("|screen timeout"))
    }

    @Test
    fun aSecretNeverBecomesPartOfAKey() {
        val field = UiNode(windowId = 3, className = "android.widget.EditText", text = "hunter22", password = true)
        assertTrue(refs().primaryKey(field).endsWith("|"))
        val code = UiNode(windowId = 3, className = "android.widget.EditText", text = "482913", hint = "one-time code")
        assertTrue(refs().primaryKey(code).endsWith("|"))
    }

    @Test
    fun aStaleResultCarriesTheExtensionsWords() {
        val fields = StaleRef.fields("refStale")
        assertEquals(true, fields["refStale"])
        assertTrue((fields["error"] as String).contains("stale"))
        assertTrue((fields["recoveryHint"] as String).contains("get_page_snapshot"))
        listOf(StaleRef.ERROR, StaleRef.HINT).forEach { words ->
            assertTrue(!words.lowercase().contains("not found") && !words.lowercase().contains("timeout"))
        }
        assertTrue(StaleRef.fields("not-ready").isEmpty())
        assertTrue(StaleRef.fields(null).isEmpty())
    }

    @Test
    fun clearForgetsEveryRefAndNeverReusesANumber() {
        // Quick task 261216-j18: a protected session clears the refs when it wakes the phone.
        val refs = RefTable()
        val first = radio(300, 0)
        val second = radio(700, 1)
        val root = UiNode(windowId = 3, className = "android.widget.LinearLayout", children = listOf(first, second))
        refs.publish(listOf(root))
        val a = refs.assign(first)
        val b = refs.assign(second)
        assertEquals(a, refs.resolve(a))
        val key = refs.keyFor(a)!!
        assertTrue(refs.placeOf(key) != null)
        refs.clear()
        assertEquals("refStale", refs.resolve(a))
        assertEquals("refStale", refs.resolve(b))
        assertNull(refs.keyFor(a))
        assertNull(refs.placeOf(key))
        // The same screen again: new numbers, and the old ones still read stale.
        refs.publish(listOf(root))
        val again = refs.assign(first)
        assertNotEquals(a, again)
        assertNotEquals(b, again)
        assertEquals("e3", again)
        assertEquals(again, refs.resolve(again))
        assertEquals("refStale", refs.resolve(a))
    }

    private fun refs() = RefTable()
}
