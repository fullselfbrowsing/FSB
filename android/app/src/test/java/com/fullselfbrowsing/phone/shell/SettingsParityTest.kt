package com.fullselfbrowsing.phone.shell

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.CubicBezier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.math.BigDecimal
import kotlin.math.roundToInt

/**
 * Holds the Settings pages' icons, palette, motion and measures to the owner's design, `android/design/settings/html`
 * (D-06, D-08, D-10, D-11, D-35, D-36, D-40): every `ic_st_` icon's path, viewport, size and credit, every
 * [SettingsPalette] colour in the page that draws it, in both themes, and every [SettingsMotion] and [SettingsSizes]
 * value written as the CSS writes it.
 */
class SettingsParityTest {
    private val html = "android/design/settings/html"
    private val drawables = "android/app/src/main/res/drawable"
    private val credit = "<!-- A Font Awesome Free solid icon from the owner's design, CC BY 4.0, Fonticons, Inc. See android/design/PROVENANCE.md. -->"
    private val ownerCredit = "<!-- From the owner's design. See android/design/PROVENANCE.md. -->"

    /**
     * Where the design draws one icon: the page, the svg's 1-based line, its viewBox and drawn size, and a text within two
     * lines above or three below that names the row it stands in. Written out here, not read from the code under test.
     */
    private data class Drawn(val page: String, val line: Int, val viewBox: String, val width: String, val height: String, val near: String)

    /** The ten Font Awesome icons of UI-SPEC "Icons" (D-08). */
    private val fontAwesome = mapOf(
        "ic_st_back" to Drawn("SettingsTerminal.html", 45, "0 0 320 512", "10.6", "17", "aria-label=\"Back\""),
        "ic_st_palette" to Drawn("Settings.html", 78, "0 0 512 512", "18", "18", ">Appearance<"),
        "ic_st_globe" to Drawn("Settings.html", 87, "0 0 512 512", "18", "18", ">Language<"),
        "ic_st_terminal" to Drawn("Settings.html", 96, "0 0 576 512", "20.3", "18", ">Agent and safety<"),
        "ic_st_circle_play" to Drawn("Settings.html", 105, "0 0 512 512", "18", "18", ">Session replay<"),
        "ic_st_user_shield" to Drawn("Settings.html", 129, "0 0 640 512", "22.5", "18", ">Privacy and data<"),
        "ic_st_screwdriver_wrench" to Drawn("Settings.html", 156, "0 0 512 512", "18", "18", ">Developer<"),
        "ic_st_chevron_down" to Drawn("SettingsAgent.html", 74, "0 0 512 512", "11", "11", "{{ timeout }}"),
        "ic_st_rotate" to Drawn("SettingsReconnecting.html", 67, "0 0 512 512", "13", "13", "No answer yet"),
        "ic_st_newspaper" to Drawn("Help.html", 226, "0 0 512 512", "18", "18", ">All posts<"),
    )

    /** The owner's pulse, the round trip on the connection card. */
    private val pulse = "ic_st_pulse" to Drawn("Settings.html", 66, "0 0 24 24", "15", "15", "{{ ms }} ms")

    /** One inline svg of a page: its line, its first path normalised, its viewBox, its size and its own attributes. */
    private data class Svg(val line: Int, val d: String?, val viewBox: String?, val width: String?, val height: String?,
        val attrs: String, val body: String)

    private val pages = mutableMapOf<String, List<String>>()

    private fun lines(page: String): List<String> = pages.getOrPut(page) { repoFile("$html/$page").readLines() }

    private fun text(page: String): String = lines(page).joinToString("\n")

    /** The light twin of a dark page: `Settings.html` to `SettingsLight.html`. */
    private fun light(page: String): String = page.removeSuffix(".html") + "Light.html"

    private fun svgs(page: String): List<Svg> = lines(page).withIndex().flatMap { (i, line) ->
        Regex("<svg\\b([^>]*)>(.*?)</svg>").findAll(line).map { svg ->
            val attrs = svg.groupValues[1]
            fun attr(name: String) = Regex("\\s$name=\"([^\"]+)\"").find(attrs)?.groupValues?.get(1)
            val d = Regex("\\sd=\"([^\"]+)\"").find(svg.groupValues[2])?.groupValues?.get(1)
            Svg(i + 1, d?.let(::normalise), attr("viewBox"), attr("width"), attr("height"), attrs, svg.groupValues[2])
        }.toList()
    }

    /** The single svg on [Drawn.line] of [Drawn.page], checked to stand beside [Drawn.near]. */
    private fun designSvg(name: String, drawn: Drawn): Svg {
        val on = svgs(drawn.page).filter { it.line == drawn.line }
        assertEquals("$name: one svg on ${drawn.page} line ${drawn.line}", 1, on.size)
        val around = lines(drawn.page).subList(drawn.line - 3, drawn.line + 3).joinToString("\n")
        assertTrue("$name stands beside `${drawn.near}` on ${drawn.page}", around.contains(drawn.near))
        return on.single()
    }

    private fun settingsIcons(): List<File> =
        repoFile(drawables).listFiles().orEmpty().filter { it.name.startsWith("ic_st_") && it.extension == "xml" }.sortedBy { it.name }

    private fun icon(name: String): String = repoFile("$drawables/$name.xml").readText()

    @Test fun everySettingsIconIsTheDesignsPath() {
        val names = settingsIcons().map { it.nameWithoutExtension }.toSet()
        assertEquals("the eleven icons of UI-SPEC \"Icons\"", fontAwesome.keys + pulse.first, names)

        for ((name, drawn) in fontAwesome) {
            val xml = icon(name)
            val svg = designSvg(name, drawn)
            assertEquals(name, svg.d, normalise(attr(xml, "pathData")))
            assertEquals(name, drawn.viewBox, svg.viewBox)
            assertEquals(name, "0 0 ${attr(xml, "viewportWidth")} ${attr(xml, "viewportHeight")}", drawn.viewBox)
            assertEquals(name, drawn.width to drawn.height, svg.width to svg.height)
            assertEquals(name, "${drawn.width}dp" to "${drawn.height}dp", attr(xml, "width") to attr(xml, "height"))
            assertEquals(name, "#ffffff", attr(xml, "fillColor"))
            assertFalse(name, xml.contains("fillType") || xml.contains("strokeColor"))
            assertFalse("$name has no rule the drawable would drop", svg.attrs.contains("fill-rule") || svg.body.contains("fill-rule"))
            assertEquals("only Back mirrors in right to left", name == "ic_st_back", xml.contains("android:autoMirrored=\"true\""))
        }

        val (name, drawn) = pulse
        val xml = icon(name)
        val svg = designSvg(name, drawn)
        assertEquals("M2.5 12.5h4.2L9.3 5l4.8 14.5 2.7-7h4.7", attr(xml, "pathData"))
        assertEquals(svg.d, normalise(attr(xml, "pathData")))
        assertEquals(drawn.viewBox, svg.viewBox)
        assertEquals("24" to "24", attr(xml, "viewportWidth") to attr(xml, "viewportHeight"))
        assertEquals("15" to "15", svg.width to svg.height)
        assertEquals("15dp" to "15dp", attr(xml, "width") to attr(xml, "height"))
        for (design in listOf("fill=\"none\"", "stroke-width=\"2.2\"", "stroke-linecap=\"round\"", "stroke-linejoin=\"round\"")) {
            assertTrue("the pulse svg has $design", svg.attrs.contains(design))
        }
        assertEquals("2.2", attr(xml, "strokeWidth"))
        assertEquals("round", attr(xml, "strokeLineCap"))
        assertEquals("round", attr(xml, "strokeLineJoin"))
        assertEquals("#ffffff", attr(xml, "strokeColor"))
        assertFalse("the pulse has no fill", xml.contains("fillColor"))
        assertFalse(xml.contains("autoMirrored"))
        // The facts row draws the same path at 16: one drawable, sized at use.
        assertTrue(svgs("SettingsTerminal.html").any { it.d == svg.d && it.width == "16" && it.height == "16" })

        val paths = settingsIcons().map { normalise(attr(it.readText(), "pathData")) }
        assertEquals("each icon is drawn once", paths.size, paths.toSet().size)
    }

    @Test fun everySettingsIconIsCredited() {
        for (file in settingsIcons()) {
            val lines = file.readLines()
            assertEquals(file.name, "<?xml version=\"1.0\" encoding=\"utf-8\"?>", lines[0])
            val expected = if (file.nameWithoutExtension == pulse.first) ownerCredit else credit
            assertEquals(file.name, expected, lines[1])
        }
    }

    @Test fun theBellAndTheCheckAreReusedNotCopied() {
        val bell = normalise(attr(icon("ic_ob_bell"), "pathData"))
        val check = normalise(attr(icon("ic_ob_check"), "pathData"))
        // The design's Notifications bell and its checks are exactly those two paths (D-40).
        assertEquals(bell, designSvg("bell", Drawn("Settings.html", 114, "0 0 448 512", "15.8", "18", ">Notifications<")).d)
        assertEquals(check, designSvg("check", Drawn("SettingsAgent.html", 82, "0 0 448 512", "12.3", "14", ">10 s<")).d)
        assertTrue(svgs("SettingsLanguage.html").any { it.d == check && it.width == "13.1" && it.height == "15" })

        assertFalse(repoFile("$drawables/ic_st_bell.xml").exists())
        assertFalse(repoFile("$drawables/ic_st_check.xml").exists())
        for (file in settingsIcons()) {
            val path = normalise(attr(file.readText(), "pathData"))
            assertFalse("${file.name} is not the bell", path == bell)
            assertFalse("${file.name} is not the check", path == check)
        }

        // Not reused: these three look alike and draw other paths (D-40).
        val drawnPaths = repoFile(html).listFiles().orEmpty().filter { it.extension == "html" }
            .flatMap { svgs(it.name) }.mapNotNull { it.d }.toSet()
        for (other in listOf("ic_back", "ic_chevron", "ic_shield_half")) {
            assertFalse("$other is not one of the design's paths", normalise(attr(icon(other), "pathData")) in drawnPaths)
        }
    }

    /** Review IN-07: the search field's icon is named for what it draws, the design's 16 x 16 magnifier. */
    @Test fun theSearchIconIsTheMagnifier() {
        assertFalse(repoFile("$drawables/ic_flask.xml").exists())
        val path = normalise(attr(icon("ic_magnifier"), "pathData"))
        assertTrue(svgs("SettingsPriceAs.html").any { it.d == path && it.width == "16" && it.height == "16" })
        assertEquals(credit, repoFile("$drawables/ic_magnifier.xml").readLines()[1])
        val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
        for (page in listOf("PriceAsPage.kt", "HelpPage.kt")) {
            assertTrue(page, repoFile("$shell/$page").readText().contains("R.drawable.ic_magnifier"))
        }
        assertTrue(repoFile("android/design/PROVENANCE.md").readText().contains("`ic_magnifier`"))
    }

    @Test fun provenanceNamesEverySettingsIcon() {
        val provenance = repoFile("android/design/PROVENANCE.md").readText()
        val heading = "\n## Settings design\n"
        assertTrue(provenance.contains(heading))
        val section = provenance.substringAfter(heading).substringBefore("\n## ")
        val icons = settingsIcons()
        assertEquals(11, icons.size)
        for (file in icons) assertTrue(file.name, section.contains("`${file.nameWithoutExtension}`"))
        for (reused in listOf("ic_ob_bell", "ic_ob_check", "ic_back", "ic_chevron", "ic_shield_half")) {
            assertTrue(reused, section.contains("`$reused`"))
        }
        val before = provenance.substringBefore(heading)
        for (file in icons) assertFalse("${file.name} is named only in the Settings section", before.contains(file.nameWithoutExtension))
    }

    /**
     * Each palette name, the dark page that draws it, and the text around its value there, `{}` standing for the value.
     * The light page is the dark page's `Light` twin, with the same text around the light value.
     */
    private val drawnAt: Map<String, Pair<String, List<String>>> = mapOf(
        "divider" to ("Settings.html" to listOf("height: 1px; margin: 0 16px 0 56px; background: {}\"")),
        "pressed" to ("Settings.html" to listOf("a.r:active,button.r:active{background:{}}")),
        "menuSurface" to ("SettingsTimeout.html" to listOf("border-radius: 12px; background: {}; box-shadow:")),
        "menuBorder" to ("SettingsTimeout.html" to listOf("padding: 6px 0; border: 1px solid {}; border-radius: 12px")),
        "dialogSurface" to ("SettingsUnpair.html" to listOf("border-radius: 28px; background: {};")),
        "scrim" to ("SettingsUnpair.html" to listOf("justify-content: center; background: {}\">")),
        "switchOffBorder" to ("Settings.html" to listOf("border-radius:12px;border:1.5px solid {};")),
        "switchOffThumb" to ("Settings.html" to listOf("height:18px;border-radius:50%;background:{};")),
        "switchOnThumb" to ("Settings.html" to listOf("[aria-checked=true]>.sw i{transform:translateX(20px);background:{}}")),
        "segmentThumbBorder" to ("SettingsAppearance.html" to listOf("box-sizing: border-box; border: 1px solid {}; border-radius: 10px")),
        "pictureBorder" to ("Settings.html" to listOf("border-radius:15px;border:1.5px solid {};")),
        "pictureFill" to ("Settings.html" to listOf(";background:{};transition:border-color .2s}")),
        "pictureSelected" to ("SettingsAppearance.html" to listOf(".one[aria-checked=true] .ph{border-color:{}}",
            " stroke=\"{}\"/><rect x=\"8\" y=\"6\"", "<circle cx=\"46\" cy=\"7.5\" r=\"2.2\" fill=\"{}\"/>")),
        "pictureMarks" to ("SettingsAppearance.html" to listOf("<circle cx=\"42.5\" cy=\"7\" r=\"2\" fill=\"{}\"/>",
            "rx=\"1.25\" fill=\"{}\"/>")),
        "pillFill" to ("SettingsAppearance.html" to listOf("rx=\"10\" fill=\"{}\" stroke=")),
        "pillBarLight" to ("SettingsAppearance.html" to listOf("rx=\"1.3\" fill=\"{}\"/>")),
        "pillBarDark" to ("SettingsAppearance.html" to listOf("rx=\"1\" fill=\"{}\"/>")),
        "traceBox" to ("Settings.html" to listOf("border-radius: 7px; background: {}; box-shadow")),
        "traceRing" to ("Settings.html" to listOf("box-shadow: inset 0 0 0 1px {}\"")),
        "statusBound" to ("Settings.html" to listOf("border-radius: 50%; background: {}\"></span>")),
    )

    /**
     * The trace's two inks: the page each is drawn on, and its base and head names. `SettingsReconnecting.html`'s grey is
     * not drawn: the owner's line is red and flat there too (quick task 261223-ryv).
     */
    private val traces = listOf(
        Triple("Settings.html", "traceBoundBase", "traceBoundHead"),
        Triple("SettingsDisconnected.html", "traceLostBase", "traceLostHead"),
    )

    @Test fun thePaletteIsTheDesigns() {
        val checked = drawnAt.keys + traces.flatMap { listOf(it.second, it.third) } + "traceGrid"
        assertEquals("every palette name is checked against a page", SettingsPalette.NAMES.toSet(), checked)
        assertEquals(SettingsPalette.NAMES.size, checked.size)

        for ((palette, dark) in listOf(SettingsPalette.Dark to true, SettingsPalette.Light to false)) {
            assertEquals(SettingsPalette.NAMES, palette.css.keys.toList())
            for ((name, drawn) in drawnAt) {
                val page = if (dark) drawn.first else light(drawn.first)
                val value = palette.css.getValue(name)
                for (around in drawn.second) {
                    assertTrue("`$around` holds the value", around.contains("{}"))
                    val written = around.replace("{}", value)
                    assertTrue("$page has `$written` ($name)", text(page).contains(written))
                }
            }

            // The trace: two layers of paths, the base and then the head, each in one stroke colour.
            for ((darkPage, base, head) in traces) {
                val page = if (dark) darkPage else light(darkPage)
                val layers = svgs(page).filter { it.viewBox == "0 0 322 96" && it.d != null }
                assertEquals("$page draws a base and a head", 2, layers.size)
                fun strokes(svg: Svg) = Regex("stroke=\"(#[0-9a-f]{6})\"").findAll(svg.body).map { it.groupValues[1] }.toSet()
                assertEquals("$page $base", setOf(palette.css.getValue(base)), strokes(layers[0]))
                assertEquals("$page $head", setOf(palette.css.getValue(head)), strokes(layers[1]))
            }

            // The grid: its dots' fill under the rect's opacity, held as one rgba.
            val page = if (dark) "Settings.html" else "SettingsLight.html"
            val grid = svgs(page).single { it.viewBox == "0 0 322 96" && it.body.contains("<pattern") }
            val fill = Regex("<circle cx=\"1.75\" cy=\"1.75\" r=\"0.9\" fill=\"(#[0-9a-f]{6})\"/>").find(grid.body)!!.groupValues[1]
            val opacity = Regex("<rect y=\"4.25\"[^>]* opacity=\"([0-9.]+)\"").find(grid.body)!!.groupValues[1]
            val solid = cssColor(fill)
            val channels = listOf(solid.red, solid.green, solid.blue).map { (it * 255).roundToInt() }
            assertEquals("rgba(${channels.joinToString(",")},$opacity)", palette.css.getValue("traceGrid"))
            assertEquals(Color(solid.red, solid.green, solid.blue, opacity.toFloat()), palette.traceGrid)

            // The menu's shadow is written the same in both themes.
            val menu = if (dark) "SettingsTimeout.html" else "SettingsTimeoutLight.html"
            assertTrue(text(menu).contains("box-shadow: ${SettingsPalette.MENU_SHADOW_CSS};"))
        }

        // D-35: the light confirm is the HTML's #ece6f0, beside the dark #141414.
        assertEquals("#ece6f0", SettingsPalette.Light.css["dialogSurface"])
        assertEquals("#141414", SettingsPalette.Dark.css["dialogSurface"])
        assertEquals(Color(0xFFECE6F0), SettingsPalette.Light.dialogSurface)
        assertEquals(Color(0xFF141414), SettingsPalette.Dark.dialogSurface)

        // The muted Kill note: the HTML's #a14f04 in light, warningHue()'s dark value in dark.
        assertTrue(text("SettingsAgentMutedLight.html").contains("color: ${SettingsPalette.KILL_WARN_LIGHT_CSS};"))
        assertTrue(text("SettingsAgentMuted.html").contains("color: #${FsbTokens.darkWarning};"))
        assertEquals(Color(0xFFA14F04), SettingsPalette.KILL_WARN_LIGHT)

        // A few values as read, so a parse slip shows.
        val shadow = SettingsPalette.Dark.menuShadow
        assertEquals(CssShadow(0.dp, 10.dp, 30.dp, shadow.color), shadow)
        assertEquals(.35f, shadow.color.alpha, .002f)
        assertEquals(SettingsPalette.Dark.menuShadow, SettingsPalette.Light.menuShadow)
        assertEquals(.6f, SettingsPalette.Dark.scrim.alpha, .002f)
        assertEquals(SettingsPalette.Dark.scrim, SettingsPalette.Light.scrim)
        assertEquals(.085f, SettingsPalette.Dark.traceGrid.alpha, .002f)
        assertEquals(.1f, SettingsPalette.Light.traceGrid.alpha, .002f)
        assertEquals(.45f, SettingsPalette.Dark.segmentThumbBorder.alpha, .002f)
        assertEquals(Color(0xFFFF6B35), SettingsPalette.Light.pictureSelected)
        assertEquals(Color(0xFF22C55E), SettingsPalette.Light.statusBound)
    }

    @Test fun theMotionIsTheDesigns() {
        fun says(page: String, written: String) = assertTrue("$page has `$written`", text(page).contains(written))
        fun sameCurve(expected: CubicBezier, actual: CubicBezier) {
            for (i in 1..9) assertEquals(expected.at(i / 10f), actual.at(i / 10f), 1e-6f)
        }
        /** The curve the page writes right after [before], `cubic-bezier(a,b,c,d)`. */
        fun curveAfter(page: String, before: String): CubicBezier {
            val found = Regex(Regex.escape(before) + " cubic-bezier\\(([^)]*)\\)").find(text(page))
                ?: throw AssertionError("$page has no `$before cubic-bezier(...)`")
            val (x1, y1, x2, y2) = found.groupValues[1].split(',').map { it.toFloat() }
            return CubicBezier(x1, y1, x2, y2)
        }

        with(SettingsMotion) {
            for (page in listOf("Settings.html", "SettingsLight.html")) {
                says(page, ".r{-webkit-tap-highlight-color:transparent;transition:background ${seconds(WASH.durationMs)}}")
                says(page, ";transition:background ${seconds(SWITCH.durationMs)},border-color ${seconds(SWITCH.durationMs)}}")
                says(page, ";transition:transform ${seconds(SWITCH.durationMs)},background ${seconds(SWITCH.durationMs)}}")
                says(page, ".ck{opacity:0;transform:scale(${number(CHECK_FROM_SCALE)});" +
                    "transition:opacity ${seconds(CHECK.durationMs)},transform ${seconds(CHECK.durationMs)}}")
                says(page, ";transition:color ${seconds(LABEL.durationMs)}}")
                says(page, ";transition:border-color ${seconds(PICTURE.durationMs)}}")
                says(page, ".ph .in{opacity:${number(PICTURE_OFF_ALPHA)};transition:opacity ${seconds(PICTURE.durationMs)}}")
                says(page, "@keyframes pop{from{opacity:0;transform:scale(${number(MENU_FROM_SCALE)})}}")
                says(page, "@keyframes hush{50%{opacity:${number(HUSH_LOW_ALPHA)}}}")
                says(page, "@keyframes turn{to{transform:rotate(360deg)}}")
            }
            // A transition the CSS writes without a curve runs on `ease`.
            for (plain in listOf(WASH, SWITCH, CHECK, LABEL, PICTURE)) sameCurve(CssMotion.EASE, plain.curve)

            for (page in listOf("SettingsTimeout.html", "SettingsTimeoutLight.html")) {
                val pop = "transform-origin: ${(MENU_ORIGIN_X * 100).roundToInt()}% 0; animation: pop ${seconds(MENU_POP.durationMs)}"
                says(page, "$pop cubic-bezier(.2,.8,.3,1)")
                sameCurve(curveAfter(page, pop), MENU_POP.curve)
            }
            for (page in listOf("SettingsAppearance.html", "SettingsAppearanceLight.html")) {
                val thumb = "transition: transform ${seconds(THEME_THUMB.durationMs)}"
                says(page, "$thumb cubic-bezier(.2,.8,.2,1)")
                sameCurve(curveAfter(page, thumb), THEME_THUMB.curve)
            }

            says("SettingsReconnecting.html", "animation: turn ${seconds(SPIN_MS)} linear infinite")
            assertEquals(1_100L, SPIN_MS)

            for (page in listOf("SettingsPriceLoading.html", "SettingsPriceLoadingLight.html")) {
                says(page, "animation: hush ${seconds(HUSH_MS)} ease-in-out 0s infinite")
                for (row in 1..7) {
                    val delay = BigDecimal(row * HUSH_STEP_MS).movePointLeft(3).stripTrailingZeros().toPlainString()
                    says(page, "animation: hush ${seconds(HUSH_MS)} ease-in-out -${delay}s infinite")
                }
            }
            assertEquals(1_400L, HUSH_MS)

            val pen = Regex("animation: pen ([0-9.]+)s steps\\(([0-9]+)\\)").find(text("Settings.html"))!!.groupValues
            assertEquals("animation: pen 4s steps(92)", pen[0])
            assertEquals(pen[1].toDouble() * 1000 / pen[2].toInt(), TRACE_STEP_MS, 1e-9)
            assertEquals(43.478, TRACE_STEP_MS, .001)
        }
    }

    @Test fun theSizesAreTheDesigns() {
        fun says(page: String, written: String) = assertTrue("$page has `$written`", text(page).contains(written))
        with(SettingsSizes) {
            for (page in listOf("Settings.html", "SettingsLight.html")) {
                says(page, "gap: ${px(ROW_GAP)}; box-sizing: border-box; width: 100%; min-height: ${px(ROW_MIN)}; margin: 0; " +
                    "padding: ${px(ROW_PAD_V)} ${px(ROW_PAD_H)};")
                says(page, "justify-content: center; width: ${px(ICON_BOX)}; height: ${px(ICON_BOX)}\"")
                says(page, "height: 1px; margin: 0 ${px(DIVIDER_INSET)} 0 ${px(DIVIDER_ICON_START)};")
                says(page, ".sw{position:relative;flex:none;box-sizing:border-box;width:${px(SWITCH_W)};height:${px(SWITCH_H)};" +
                    "border-radius:${px(SWITCH_RADIUS)};border:${px(SWITCH_BORDER)} solid")
                says(page, ".sw i{position:absolute;left:${px(THUMB_INSET)};top:${px(THUMB_INSET)};width:${px(THUMB)};height:${px(THUMB)};")
                says(page, "{transform:translateX(${px(THUMB_TRAVEL)});")
                says(page, "outline-offset:-${px(FOCUS_INSET)};border-radius:${px(FOCUS_RADIUS)}}")
                says(page, "{outline:${px(FOCUS_RING)} solid ")
            }
            says("Settings.html", "border: 1px solid rgba(255,255,255,0.08); border-radius: ${px(CARD_RADIUS)}; background: #0a0a0a")
            says("SettingsAppearance.html", "height: 1px; margin: 0 ${px(DIVIDER_INSET)} 0 ${px(DIVIDER_INSET)};")
            says("SettingsTimeout.html", "right: ${px(MENU_END)}; top: ${px(MENU_TOP)};")
            says("SettingsTimeout.html", "width: ${px(MENU_WIDTH)}; padding: ${px(MENU_PAD_V)} 0; border: 1px solid")
            says("SettingsUnpair.html", "width: ${px(CONFIRM_WIDTH)}; padding: ${px(CONFIRM_PADDING)}; border-radius: ${px(CONFIRM_RADIUS)};")
            says("SettingsTerminal.html", "width: ${px(BACK)}; height: ${px(BACK)}; margin-left: ${px(BACK_START)}; " +
                "border-radius: ${px(BACK_RADIUS)}")
        }
    }

    /** A duration as the CSS writes it: 150 ms is `.15s`, 1100 ms is `1.1s`, 4000 ms is `4s`. */
    private fun seconds(ms: Long): String =
        BigDecimal(ms).movePointLeft(3).stripTrailingZeros().toPlainString().let { if (it.startsWith("0.")) it.substring(1) else it } + "s"

    /** A fraction as the CSS writes it: .6, .94. */
    private fun number(value: Float): String =
        BigDecimal(value.toString()).stripTrailingZeros().toPlainString().let { if (it.startsWith("0.")) it.substring(1) else it }

    /** A length as the CSS writes it: 44px, 1.5px, -19px. */
    private fun px(length: Dp): String = BigDecimal(length.value.toString()).stripTrailingZeros().toPlainString() + "px"

    private fun attr(xml: String, name: String): String = Regex("android:$name=\"([^\"]+)\"").find(xml)!!.groupValues[1]

    /** SVG path data with commas read as spaces and runs of spaces as one. */
    private fun normalise(path: String) = path.replace(',', ' ').trim().replace(Regex("\\s+"), " ")

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
