package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.safety.DataMark
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VerifierTest {
    @Test
    fun theSameScreenHasNoEffect() {
        val screen = display()
        val report = Verifier.diff(screen, screen)
        assertFalse(report.hadEffect)
        assertEquals(false, (report.fields["url"] as Map<*, *>)["changed"])
        assertEquals(emptyList<Any>(), report.fields["nodes_added"])
        assertNull(report.fields["focus_shift"])
    }

    @Test
    fun aSwitchTurnedOnIsAnAttributeChange() {
        val before = display()
        val after = display(adaptive = "`e2: switch \"Adaptive brightness\" [checked]`")
        val report = Verifier.diff(before, after)
        assertTrue(report.hadEffect)
        val attrs = report.fields["attrs_changed"] as List<*>
        assertEquals(
            listOf(mapOf("selector" to "e2", "attr" to "checked", "before" to "false", "after" to "true")),
            attrs,
        )
        assertEquals(emptyList<Any>(), report.fields["nodes_added"])
    }

    @Test
    fun aNewAppIsAUrlChangeWithNodesAddedAndRemoved() {
        val before = display()
        val after = DataMark.wrap(
            "# Chrome\n" +
                "> App: com.android.chrome (Chrome) | Activity: .Main | Scroll: none | Keyboard: hidden | " +
                "Viewport: 1080x2340 | Focus: none\n\n## Main Content\n`e9: link \"Example Domain\"`\n",
        )
        val report = Verifier.diff(before, after)
        assertTrue(report.hadEffect)
        val url = report.fields["url"] as Map<*, *>
        assertEquals("app://com.android.settings/.SubSettings", url["before"])
        assertEquals("app://com.android.chrome/.Main", url["after"])
        assertEquals(true, url["changed"])
        assertEquals(true, report.fields["title_changed"])
        assertEquals(listOf(mapOf("tag" to "link", "text" to "Example Domain", "selector" to "e9")), report.fields["nodes_added"])
        assertEquals(4, (report.fields["nodes_removed"] as List<*>).size)
    }

    @Test
    fun typingIsAnInputChangeAndFocusMoves() {
        val before = display()
        val after = display(search = "`e4: textbox \"Search\" = \"battery\"`", focus = "e4", keyboard = "visible")
        val report = Verifier.diff(before, after)
        assertTrue(report.hadEffect)
        assertEquals(mapOf("e4" to mapOf("before" to "bat", "after" to "battery")), report.fields["inputs_changed"])
        assertEquals(mapOf("from" to null, "to" to "e4"), report.fields["focus_shift"])
        assertEquals(true, report.fields["keyboard_changed"])
        assertEquals(emptyList<Any>(), report.fields["attrs_changed"])
    }

    @Test
    fun aDialogLineIsReportedAsOpened() {
        val before = display()
        val after = display(dialog = "\n## Dialog\n`e7: button \"Cancel\"`\n`e8: button \"OK\"`\n")
        val report = Verifier.diff(before, after)
        assertEquals(
            listOf(mapOf("selector" to "e7", "text" to "Cancel"), mapOf("selector" to "e8", "text" to "OK")),
            report.fields["dialogs_opened"],
        )
    }

    @Test
    fun aListThatLeftTheTopIsAnEffectEvenWithTheSameRefs() {
        val before = display(scroll = "scrollable | atTop")
        val after = display(scroll = "scrollable")
        val report = Verifier.diff(before, after)
        assertTrue(report.hadEffect)
        assertEquals(mapOf("before" to "scrollable | atTop", "after" to "scrollable"), report.fields["scroll"])
    }

    @Test
    fun listsAreCutToTheExtensionsCaps() {
        val many = (10 until 22).joinToString("\n") { "`e$it: button \"Row $it\"`" }
        val report = Verifier.diff(display(), display(dialog = "\n$many\n"))
        assertEquals(5, (report.fields["nodes_added"] as List<*>).size)
        assertEquals(true, report.fields["truncated"])
    }

    @Test
    fun aSampleThatIsNotASnapshotStillCountsWhenItChanged() {
        assertTrue(Verifier.diff("before", "after").hadEffect)
        assertFalse(Verifier.diff("same", "same").hadEffect)
    }

    private fun display(
        adaptive: String = "`e2: switch \"Adaptive brightness\"`",
        search: String = "`e4: textbox \"Search\" = \"bat\"`",
        focus: String = "none",
        keyboard: String = "hidden",
        scroll: String = "scrollable | atTop",
        dialog: String = "",
    ): String = DataMark.wrap(
        "# Settings\n" +
            "> App: com.android.settings (Settings) | Activity: .SubSettings | Scroll: $scroll | " +
            "Keyboard: $keyboard | Viewport: 1080x2340 | Focus: $focus\n\n" +
            "## Header\n`e1: button \"Navigate up\"`\n\n" +
            "## Main Content\n$adaptive\n`e3: slider \"Brightness\" = \"50%\"`\n$search\n" +
            dialog +
            "\n## Keyboard\n$keyboard\n",
    )
}
