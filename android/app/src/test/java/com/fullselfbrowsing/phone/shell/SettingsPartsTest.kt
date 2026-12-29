package com.fullselfbrowsing.phone.shell

import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Settings parts (13-05): where a menu opens, and the rules SettingsParts.kt and SettingsMenu.kt keep. Material gives
 * behaviour only, reduced motion is read again on resume, a switch row is one toggle, menus and confirms are the
 * design's, and the home header is unchanged.
 */
class SettingsPartsTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val window = IntSize(768, 1664)
    private val popup = IntSize(464, 300)

    /** At 2 px per dp: 10 + 232 dp in from the row's end, or 10 dp in from its start in right to left, and 46 dp down. */
    @Test fun theMenuOpensUnderItsRow() {
        val anchor = IntRect(0, 400, 768, 512)
        assertEquals(IntOffset(768 - 484, 400 + 92), menuPosition(anchor, window, popup, rtl = false, density = 2f))
        assertEquals(IntOffset(284, 492), menuPosition(anchor, window, popup, rtl = false, density = 2f))
        assertEquals(IntOffset(20, 492), menuPosition(anchor, window, popup, rtl = true, density = 2f))
        // At 3 px per dp the same row in a wider window.
        assertEquals(IntOffset(1152 - 30 - 696, 600 + 138),
            menuPosition(IntRect(0, 600, 1152, 768), IntSize(1152, 2496), IntSize(696, 450), rtl = false, density = 3f))
        // Kept inside the window when the row is narrower than the menu.
        assertEquals(0, menuPosition(IntRect(0, 400, 300, 512), window, popup, rtl = false, density = 2f).x)
        assertEquals(window.width - popup.width, menuPosition(IntRect(600, 400, 768, 512), window, popup, rtl = true, density = 2f).x)
    }

    /** Where it would pass the window's foot, it opens above its row, wholly inside the window (UD-20). */
    @Test fun theMenuOpensAboveNearTheBottom() {
        val anchor = IntRect(0, 1500, 768, 1612)
        assertTrue(anchor.top + 92 + popup.height > window.height)
        for (rtl in listOf(false, true)) {
            val at = menuPosition(anchor, window, popup, rtl, density = 2f)
            assertTrue("above the row", at.y < anchor.top)
            assertTrue("inside the window", at.y >= 0 && at.y + popup.height <= window.height)
            // The drop mirrored about the row: its foot is 46 dp above the row's foot.
            assertEquals(anchor.bottom - 92 - popup.height, at.y)
        }
        // A menu that just fits below stays below.
        val fits = IntRect(0, window.height - 92 - popup.height, 768, window.height - 92 - popup.height + 112)
        assertEquals(fits.top + 92, menuPosition(fits, window, popup, rtl = false, density = 2f).y)
        // With room on neither side it stays inside the window rather than off its top.
        val tall = IntSize(464, 1600)
        val at = menuPosition(IntRect(0, 700, 768, 812), window, tall, rtl = false, density = 2f)
        assertTrue(at.y >= 0 && at.y + tall.height <= window.height)
    }

    @Test fun materialGivesBehaviourOnly() {
        val parts = repoFile("$shell/SettingsParts.kt")
        val menu = repoFile("$shell/SettingsMenu.kt")
        for ((name, source) in listOf("SettingsParts.kt" to parts, "SettingsMenu.kt" to menu)) {
            for (word in listOf("ripple(", "AlertDialog", "DropdownMenu", "FilterChip", "dynamicColor")) {
                assertFalse("$name has $word", source.contains(word))
            }
            // Material's switch; FsbSwitch( and SwitchRow( are FSB's.
            assertFalse("$name calls Material's switch", Regex("(?<![A-Za-z])Switch\\(").containsMatchIn(source))
            // Of Material3, only Text and Icon, each with its style or tint set here.
            val material = Regex("import androidx\\.compose\\.material3\\.(\\w+)").findAll(source).map { it.groupValues[1] }.toSet()
            assertTrue("$name imports $material", (material - setOf("Text", "Icon")).isEmpty())
            // Every click is the design's: no indication but the wash.
            assertFalse("$name has a default indication", source.contains("LocalIndication"))
            for (control in listOf("clickable(", "selectable(", "toggleable(")) {
                var at = source.indexOf(".$control")
                while (at >= 0) {
                    assertTrue("$name: $control has no indication", source.substring(at, source.indexOf('\n', at)).contains("indication = null"))
                    at = source.indexOf(".$control", at + 1)
                }
            }
        }
        for (expression in listOf("PopupProperties(focusable = true)", "Role.DropdownList", "Role.RadioButton", "selectableGroup()",
            "OverPanel {", "BackHandler", "SettingsCopy.CLOSE_MENU", "paneTitle = title", ".obShadow(shadow, ")) {
            assertTrue(expression, menu.contains(expression))
        }
        // The menu's items are drawn in its popup, and the confirm's buttons over the whole panel.
        val inPopup = blocks(menu, "properties = PopupProperties(focusable = true)) {").single()
        assertTrue(menu.indexOf("MenuItem(label(choice), note(choice), choice == value)") in inPopup)
        val covered = blocks(menu, "= OverPanel {").single()
        assertTrue(menu.indexOf("ConfirmButton(action, tone, Modifier, confirm)") in covered)
        // The check is the onboarding's, reused, and there is no copy of it (D-40).
        assertTrue(parts.contains("R.drawable.ic_ob_check"))
        assertFalse(File(repoRoot(), "android/app/src/main/res/drawable/ic_st_check.xml").exists())
    }

    @Test fun reducedMotionIsReadOnResume() {
        val parts = repoFile("$shell/SettingsParts.kt")
        val calm = body(parts, "internal fun rememberCalm(")
        assertTrue(calm.contains("LifecycleEventEffect(Lifecycle.Event.ON_RESUME)"))
        assertTrue(calm.contains("ValueAnimator.areAnimatorsEnabled()"))
        assertEquals(2, Regex("BrandFold\\.reducedMotion\\(ValueAnimator\\.areAnimatorsEnabled\\(\\)\\)").findAll(calm).count())
        // Every part that moves reads it.
        for (signature in listOf("internal fun Modifier.pressedWash(", "internal fun SwitchRow(", "internal fun RadioRow(")) {
            assertTrue(signature, body(parts, signature).contains("rememberCalm()"))
        }
        val menu = repoFile("$shell/SettingsMenu.kt")
        for (signature in listOf("internal fun <T> SettingsMenu(", "internal fun MenuItem(")) {
            assertTrue(signature, body(menu, signature).contains("rememberCalm()"))
        }
        // The pop is the design's, and still when calm.
        val pop = body(menu, "internal fun <T> SettingsMenu(")
        for (expression in listOf("SettingsMotion.MENU_POP.ms(calm)", "SettingsMotion.MENU_FROM_SCALE", "SettingsMotion.MENU_ORIGIN_X")) {
            assertTrue(expression, pop.contains(expression))
        }
        assertTrue(body(parts, "internal fun RowCheck(").contains("SettingsMotion.CHECK.drive(shown, target, now, calm)"))
        assertTrue(body(parts, "internal fun FsbSwitch(").contains("SettingsMotion.SWITCH.drive(travel, moved, now, calm)"))
    }

    @Test fun theSwitchRowIsOneToggle() {
        val parts = repoFile("$shell/SettingsParts.kt")
        val row = body(parts, "internal fun SwitchRow(")
        val toggle = row.substring(row.indexOf("toggleable("))
        assertTrue(toggle.substringBefore("RowFrame(").contains("role = Role.Switch"))
        assertTrue(row.contains("FsbSwitch(on, calm)"))
        val switch = body(parts, "internal fun FsbSwitch(")
        for (word in listOf("clickable", "toggleable", "pointerInput", "semantics")) assertFalse(word, switch.contains(word))
        // The design's colours for both states, and its sizes.
        for (expression in listOf("palette.switchOffBorder", "palette.switchOnThumb", "palette.switchOffThumb", "colors.surfaceVariant",
            "SettingsSizes.THUMB_TRAVEL", "SettingsSizes.THUMB_INSET", "LayoutDirection.Rtl")) {
            assertTrue(expression, switch.contains(expression))
        }
    }

    @Test fun theHeaderIsUnchanged() {
        val ui = repoFile("$shell/ProductUi.kt")
        val header = body(ui, "internal fun Header(status: String)")
        assertTrue(header.contains("Wordmark()"))
        assertTrue(header.contains("StatusMark(status)"))
        assertTrue(header.contains("horizontalArrangement = Arrangement.SpaceBetween"))
        val mark = body(ui, "internal fun StatusMark(status: String)")
        for (expression in listOf("Arrangement.spacedBy(7.dp)", "\"Bound\" -> Color(0xFF22C55E)", "\"Paused\" -> Color(0xFFEAB308)",
            "\"Reconnecting\" -> warningHue()", "Spacer(Modifier.size(8.dp).background(dot, RoundedCornerShape(50)))",
            "Text(ShellCopy.status(status), fontSize = 13.sp, color = colors.onSurfaceVariant)")) {
            assertTrue(expression, mark.contains(expression))
        }
        // Quick task 261225-x79: "Away" asks for nothing, so it has the grey dot and not Reconnecting's amber.
        assertFalse(mark.contains("\"Away\""))
        assertTrue(mark.contains("else -> colors.onSurfaceVariant"))
        // Sub-pages draw the same mark after Back.
        val parts = repoFile("$shell/SettingsParts.kt")
        val sub = body(parts, "private fun SubPageHeader(")
        assertTrue(sub.indexOf("BackButton(back)") in 0 until sub.indexOf("StatusMark(status)"))
        assertTrue(body(parts, "internal fun SettingsPage(").contains("if (back == null) Header(status) else SubPageHeader(status, title, back)"))
    }

    /** A danger row's action only runs from the second button, Cancel first; Back and the scrim cancel (T-13-16, T-13-17). */
    @Test fun theConfirmPutsCancelFirst() {
        val menu = repoFile("$shell/SettingsMenu.kt")
        val confirm = menu.substring(menu.indexOf("internal fun ConfirmPanel("))
            .substringBefore("\n/** One of a confirm's two text buttons")
        val cancel = confirm.indexOf("ConfirmButton(refusal, colors.primary")
        val action = confirm.indexOf("ConfirmButton(action, tone, Modifier, confirm)")
        assertTrue(cancel in 0 until action)
        // Cancel and the danger tone, unless a question that deletes nothing says otherwise (quick task 261223-30e).
        assertTrue(confirm.contains("tone: Color = dangerHue(),"))
        assertTrue(confirm.contains("refusal: String = SettingsCopy.CANCEL,"))
        assertEquals(1, Regex("confirm\\)").findAll(confirm).count())
        for (expression in listOf("= OverPanel {", "BackHandler { leave() }", "background(palette.scrim).pointerInput(Unit) { detectTapGestures { leave() } }",
            "min(SettingsSizes.CONFIRM_WIDTH, (maxWidth - 32.dp)", "palette.dialogSurface", "first.requestFocus()")) {
            assertTrue(expression, confirm.contains(expression))
        }
        // The panel swallows its own taps, so only the scrim cancels.
        assertTrue(confirm.indexOf(".pointerInput(Unit) { detectTapGestures { } }") > confirm.indexOf("Column("))
    }

    /** From [signature] to the function's closing brace at the start of a line. */
    private fun body(source: String, signature: String): String {
        val at = source.indexOf(signature)
        assertTrue(signature, at >= 0)
        assertEquals("$signature once", -1, source.indexOf(signature, at + 1))
        val end = source.indexOf("\n}\n", at)
        assertTrue("$signature is closed", end > at)
        return source.substring(at, end + 2)
    }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts, as SettingsCopyTest finds them. */
    private fun blocks(source: String, opener: String): List<IntRange> {
        val found = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = source.indexOf(opener, from)
            if (at < 0) break
            val open = at + opener.length - 1
            var depth = 0
            var end = open
            while (end < source.length) {
                if (source[end] == '{') depth++
                if (source[end] == '}' && --depth == 0) break
                end++
            }
            found += open..end
            from = open + 1
        }
        return found
    }

    private fun repoRoot(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")

    private fun repoFile(relative: String): String = File(repoRoot(), relative).readText()
}
