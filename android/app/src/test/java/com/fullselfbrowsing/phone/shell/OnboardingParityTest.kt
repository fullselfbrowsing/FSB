package com.fullselfbrowsing.phone.shell

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.roundToInt

/**
 * Holds the onboarding's palette and icons to the owner's design, `design/fsb/onboarding/html` (D-05, D-07, D-22): both
 * `.ob` lines string for string, the fixed values, and every icon's path, viewport, size and credit.
 */
class OnboardingParityTest {
    /** The two pages that play the whole onboarding: dark, and light. */
    private val mainPage = "design/fsb/onboarding/html/Main.html"
    private val lightPage = "design/fsb/onboarding/html/LiveLight.html"
    private val drawables = "android/app/src/main/res/drawable"
    private val credit = "<!-- A Font Awesome Free solid icon from the owner's design, CC BY 4.0, Fonticons, Inc. See design/fsb/PROVENANCE.md. -->"

    /** The 22 tokens of UI-SPEC "Color", written out here rather than read from the code under test. */
    private val carried = listOf("primary", "tint", "faint", "soft", "shine", "strong", "bg", "card", "raised", "ink",
        "second", "muted", "line", "edge", "hot", "ok", "bad", "lift", "far", "halo", "ghost", "rail")
    /** A font and the nine colours of Android's own screens (UI-SPEC "Not carried"). */
    private val notCarried = setOf("mono", "sbg", "sink", "ssoft", "shot", "sbox", "srule", "sicon", "soff", "smenu")

    private val main by lazy { repoFile(mainPage).readLines() }

    /** One inline svg of the markup: the line it is on, its normalised path, its viewBox and its default size. */
    private data class Svg(val line: Int, val d: String, val viewBox: String, val width: String?, val height: String?)

    /** Every inline svg in Main.html lines 241-451, the onboarding's markup. */
    private val svgs by lazy {
        (241..451).flatMap { n ->
            Regex("<svg\\b([^>]*)>(.*?)</svg>").findAll(main[n - 1]).map { svg ->
                val attrs = svg.groupValues[1]
                fun attr(name: String) = Regex("\\s$name=\"([^\"]+)\"").find(attrs)?.groupValues?.get(1)
                val d = Regex("\\sd=\"([^\"]+)\"").find(svg.groupValues[2])!!.groupValues[1]
                Svg(n, normalise(d), attr("viewBox")!!, attr("width"), attr("height"))
            }.toList()
        }
    }

    @Test fun darkPaletteIsMainHtmlLine12() = sameAsDesign(mainPage, OnboardingPalette.Dark, OnboardingPalette.DARK_CSS)

    @Test fun lightPaletteIsLiveLightLine12() =
        sameAsDesign(lightPage, OnboardingPalette.Light, OnboardingPalette.LIGHT_CSS)

    private fun sameAsDesign(page: String, palette: OnboardingPalette, held: String) {
        val rule = obRule(page)
        assertEquals("held verbatim", rule, held)
        val design = Regex("--([a-z]+):([^;]*)").findAll(rule).associate { it.groupValues[1] to it.groupValues[2] }
        assertEquals(notCarried, design.keys - carried.toSet())
        assertEquals(carried, palette.css.keys.toList())
        for (name in carried) assertEquals(name, design.getValue(name), palette.css[name])
    }

    @Test fun parsedColoursKeepTheirValues() {
        val dark = OnboardingPalette.Dark
        val light = OnboardingPalette.Light
        assertEquals(Color(0xFFFF6B35), dark.primary)
        assertEquals(Color(0xFFC04418), light.hot)
        assertEquals(Color(0xFF000000), dark.bg)
        assertEquals(Color(0xFFF1F5F9), dark.ink)
        assertEquals(Color(0xFFFFFFFF), light.bg)
        assertEquals(Color(0xFF0F172A), light.ink)
        assertEquals(.08f, dark.faint.alpha, .002f)
        assertEquals(listOf(255, 107, 53), channels(dark.faint))
        for ((wash, alpha) in listOf(dark.soft to .12f, dark.shine to .24f, dark.strong to .4f)) {
            assertEquals(alpha, wash.alpha, .002f)
            assertEquals(listOf(255, 107, 53), channels(wash))
        }
        assertEquals(.1f, light.ghost.alpha, .002f)
        assertEquals(listOf(15, 23, 42), channels(light.ghost))

        val halo = light.halo
        assertEquals(CssShadow(0.dp, 0.dp, 20.dp, halo.color), halo)
        assertEquals(.1f, halo.color.alpha, .002f)
        assertEquals(listOf(255, 107, 53), channels(halo.color))
        assertEquals(CssShadow(0.dp, 4.dp, 16.dp, dark.lift.color), dark.lift)
        assertEquals(.5f, dark.lift.color.alpha, .002f)
        assertEquals(CssShadow(0.dp, 8.dp, 32.dp, light.far.color), light.far)
        assertEquals(.12f, light.far.color.alpha, .002f)

        // Only the two forms the design writes are read; a spread is not a shadow this type can hold.
        assertThrows(IllegalArgumentException::class.java) { cssColor("rgb(255,107,53)") }
        assertThrows(IllegalArgumentException::class.java) { cssColor("#fff") }
        assertThrows(IllegalArgumentException::class.java) { cssColor("rgba(256,0,0,0.5)") }
        assertThrows(IllegalArgumentException::class.java) { CssShadow.parse("0 0 0 8px rgba(255,107,53,0.12)") }
    }

    @Test fun fixedValuesAreTheDesigns() {
        fun value(line: Int, pattern: String): Color = cssColor(Regex(pattern).find(main[line - 1])!!.groupValues[1])
        val hex = "(#[0-9a-f]{6})"
        assertEquals(value(41, "[;{]color:$hex"), ObFixed.onAccent)
        assertEquals(value(62, "[;{]color:$hex"), ObFixed.onAccent)
        assertEquals(value(72, "background:$hex"), ObFixed.onAccent)
        assertEquals(value(93, "solid $hex"), ObFixed.onAccent)
        assertEquals(value(130, "[;{]color:$hex"), ObFixed.onAccent)
        assertEquals(value(61, "background:$hex"), ObFixed.appIcon)
        assertEquals(value(89, "background:$hex"), ObFixed.finder)
        assertEquals(value(90, "[;{]color:(rgba\\([^)]*\\))"), ObFixed.ghostCode)
        assertEquals(value(91, "[;{]color:$hex"), ObFixed.cameraText)
        assertEquals(value(99, "border-color:$hex"), ObFixed.codeRead)
        assertEquals(value(208, "box-shadow:0 0 0 0 (rgba\\([^)]*\\))"), ObFixed.pulse)
        assertEquals(value(226, "outline:2px solid $hex"), ObFixed.focusRing)
        assertEquals(2.dp, ObFixed.focusRingWidth)
        assertTrue(main[223].contains(".ob[data-theme=light] .layer{transition:opacity .35s ease}"))
        assertTrue(main[223].contains(".ob[data-theme=light] .layer[inert]{opacity:.3}"))
        assertEquals(350, ObFixed.INACTIVE_FADE_MS)
        assertEquals(.3f, ObFixed.INACTIVE_LIGHT, 0f)
        // The read corners stay this green in light, where `ok` is darker.
        assertEquals(OnboardingPalette.Dark.ok, ObFixed.codeRead)
        assertFalse(OnboardingPalette.Light.ok == ObFixed.codeRead)
    }

    @Test fun everyOnboardingIconIsADesignPath() {
        val icons = onboardingIcons()
        assertEquals(24, icons.size)
        val credited = icons.filter { it.readLines()[1] == credit }
        assertEquals(23, credited.size)
        for (file in credited) {
            val xml = file.readText()
            val same = svgs.filter { it.d == normalise(attr(xml, "pathData")) }
            assertTrue("${file.name} draws one of the design's paths", same.isNotEmpty())
            val viewport = "${attr(xml, "viewportWidth")} ${attr(xml, "viewportHeight")}"
            for (svg in same) assertEquals(file.name, "0 0 $viewport", svg.viewBox)
            val size = attr(xml, "width").removeSuffix("dp") to attr(xml, "height").removeSuffix("dp")
            assertTrue("${file.name} keeps a size the design draws it at", same.any { (it.width to it.height) == size })
            assertEquals(file.name, "#ffffff", attr(xml, "fillColor"))
            assertFalse(file.name, xml.contains("fillType"))
        }
    }

    @Test fun noOnboardingIconRepeatsAnIconTheAppHas() {
        // ic_ob_version is left out: it is ic_version's triangle at the design's other stroke, .8 where that one has .6.
        val ours = onboardingIcons().filter { it.readLines()[1] == credit }.map { normalise(attr(it.readText(), "pathData")) }
        assertEquals(23, ours.size)
        assertEquals("each icon is drawn once", ours.size, ours.toSet().size)
        val others = repoFile(drawables).listFiles().orEmpty().filter { !it.name.startsWith("ic_ob_") && it.extension == "xml" }
        for (file in others) {
            for (path in Regex("android:pathData=\"([^\"]+)\"").findAll(file.readText())) {
                assertFalse("${file.name} is reused, not copied", normalise(path.groupValues[1]) in ours)
            }
        }
    }

    @Test fun versionTriangleIsTheDesignsAtPoint8() {
        val file = repoFile("$drawables/ic_ob_version.xml")
        val xml = file.readText()
        assertEquals("M0.6 1.2H7.2L3.9 7.6z", attr(xml, "pathData"))
        assertEquals("0.8", attr(xml, "strokeWidth"))
        assertEquals("8" to "8", attr(xml, "viewportWidth") to attr(xml, "viewportHeight"))
        assertEquals("#ffffff", attr(xml, "strokeColor"))
        assertEquals("<!-- From the owner's design. See design/fsb/PROVENANCE.md. -->", file.readLines()[1])
        val design = svgs.single { it.line == 380 }
        assertEquals(normalise(attr(xml, "pathData")), design.d)
        assertEquals("0 0 8 8", design.viewBox)
        assertTrue(main[379].contains("stroke-width=\"0.8\""))
    }

    @Test fun provenanceNamesEveryOnboardingIcon() {
        val provenance = repoFile("design/fsb/PROVENANCE.md").readText()
        val icons = onboardingIcons()
        assertEquals(24, icons.size)
        for (file in icons) assertTrue(file.name, provenance.contains("`${file.nameWithoutExtension}`"))
    }

    /**
     * The flight engine's constants are the ones `camera()` uses (Main.html lines 458-581, D-05, D-08). Each substring is
     * the script's text, and the number in it equals its constant in [Depth] or [OnboardingFlow].
     */
    @Test fun engineConstantsAreTheScripts() {
        val script = repoFile(mainPage).readText()
        fun says(text: String) = assertTrue("Main.html has `$text`", script.contains(text))
        /** The number between [before] and [after] in the script. */
        fun number(before: String, after: String): Double {
            val found = Regex(Regex.escape(before) + "(-?[0-9.]+)" + Regex.escape(after)).find(script)
                ?: throw AssertionError("Main.html has no `$before...$after`")
            return found.groupValues[1].toDouble()
        }
        fun same(constant: Float, value: Double) = assertEquals(value, constant.toDouble(), 1e-6)

        says("const P = 1200, BASE = 0.12, T_FWD = 594, T_BACK = 522, SPREAD = 188")
        same(Depth.P, number("const P = ", ", BASE"))
        same(Depth.BASE, number("BASE = ", ", T_FWD"))
        same(Depth.T_FWD, number("T_FWD = ", ", T_BACK"))
        same(Depth.T_BACK, number("T_BACK = ", ", SPREAD"))
        same(Depth.SPREAD, number("SPREAD = ", ", now"))

        says("clamp(hops - 1, 0, 3) * 109")
        same(Depth.HOP, number("clamp(hops - 1, 0, 3) * ", ","))
        says("soft ? 406 :")
        same(Depth.SOFT_MS, number("dur = soft ? ", " :"))
        says("soft ? 80 : SPREAD")
        same(Depth.SOFT_SPREAD, number("spread = soft ? ", " : SPREAD"))

        says("Math.pow(1 - 0.265, dt / 16.67)")
        same(Depth.VP_FOLLOW, number("Math.pow(1 - ", ", dt / 16.67)"))
        same(Depth.FRAME_MS, number("Math.pow(1 - 0.265, dt / ", ")"))
        says("Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3")
        same(Depth.VP_SNAP, number("Math.abs(dx) < ", " && Math.abs(dy)"))
        says("W * 0.42")
        same(Depth.AIM, number("-W * ", ", W"))
        says("H * 0.42")
        says("now() - press.t < 1600")
        assertEquals(OnboardingFlow.DOOR_MS.toDouble(), number("now() - press.t < ", " &&"), 0.0)

        says("Math.abs(d) < 0.0005")
        same(Depth.REST, number("rest = Math.abs(d) < ", ","))
        says("Math.abs(to - it.p) < 0.0005")
        says("Math.abs(end - it.p) < 0.0005")
        says("o < 0.004")
        same(Depth.HIDDEN, number("o < ", " ? 'hidden'"))
        says("b > 0.05 ? 'blur('")
        same(Depth.BLUR_MIN, number("st.filter = b > ", " ?"))
        says("sat < 0.99 ? ' saturate('")
        same(Depth.SAT_MAX, number("(sat < ", " ?"))

        says("comp.calm ? 0.3 : BASE / (1 + it.k * 0.9)")
        same(Depth.CALM_FOLLOW, number("comp.calm ? ", " : BASE"))
        says("clamp(t - last, 0, 64) || 16.67")
        same(Depth.MAX_FRAME_MS, number("clamp(t - last, 0, ", ") ||"))
        same(Depth.FRAME_MS, number("clamp(t - last, 0, 64) || ", ";"))

        says("g > 0.1 ? 1 : g < -0.1 ? -1 : 0")
        same(Depth.SETTLE, number("const dir = g > ", " ? 1 : g < -0.1"))
        says("g > 0.02 ? 1 : g < -0.02 ? -1 : 0")
        says("soft = Math.abs(g) > 0.02")
        same(Depth.DRIFT, number("soft = Math.abs(g) > ", ","))
        says("comp.may(-1) ? -1 : -0.15, comp.may(1) ? 1 : 0.15")
        same(Depth.HELD, number("comp.may(1) ? 1 : ", ")"))

        // The depth formulas the port copies term for term; the frame pages hold their numbers (OnboardingFramesTest).
        says("const zOf = it => comp.calm ? 0 : it.p >= 0 ? -it.p * 900 : it.door ? Math.min(-it.p * 1500, 1000) : Math.min(-it.p * 820, 760);")
        says("if (comp.calm) o = clamp(1 - Math.abs(d) * 1.6, 0, 1);")
        says("else if (d >= 0) { o = d < 1 ? 1 - d * 0.91 : Math.max(0, 0.09 - (d - 1) * 0.18); b = Math.min(d * 12, 16); sat = 1 - Math.min(d, 1) * 0.7; }")
        says("else if (it.door) { o = clamp(1 - (-d - 0.25) / 0.5, 0, 1); b = Math.min(-d * 10, 8); }")
        says("else { o = Math.max(0, 1 + d * 1.55); b = Math.min(-d * 14, 12); }")
        says("delay = it === way ? spread * (dir < 0 ? 0.4 : 0.55) : going ? k * spread * 0.55 : spread * 0.4 + k * spread * 0.8;")
        says("v = Math.sin(Math.PI * clamp(Math.abs(lead.p), 0, 1));")
        says("(0.3 + v * 0.9).toFixed(3)")
        says("L.el.style.zIndex = on ? '3' : L.to < 0 ? '4' : L.to < 1.5 ? '2' : '1';")
    }

    /** Every size in ObSizes against the number its rule in Main.html's CSS writes. */
    @Test fun stepMetricsAreTheCss() {
        /** The rule on [line], which must be [selector]'s. */
        fun rule(line: Int, selector: String): String =
            main[line - 1].also { assertTrue("Main.html line $line is `$selector{...}`: ${it.take(60)}", it.startsWith("$selector{")) }
        /** The first px length of [property] in that rule. */
        fun px(line: Int, selector: String, property: String): Float {
            val found = Regex("[{;]" + Regex.escape(property) + ":(-?[0-9.]+)px").find(rule(line, selector))
                ?: throw AssertionError("Main.html line $line has no `$property:...px`")
            return found.groupValues[1].toFloat()
        }
        /** The bottom of `margin:0 0 <n>px` in that rule. */
        fun below(line: Int, selector: String): Float {
            val found = Regex("[{;]margin:0 0 ([0-9.]+)px[;}]").find(rule(line, selector))
                ?: throw AssertionError("Main.html line $line has no `margin:0 0 ...px`")
            return found.groupValues[1].toFloat()
        }
        fun same(css: Float, held: Dp) = assertEquals(css, held.value, 0f)

        same(px(41, ".go", "height"), ObSizes.GO_HEIGHT)
        same(px(41, ".go", "border-radius"), ObSizes.GO_RADIUS)
        same(px(41, ".go", "gap"), ObSizes.GO_GAP)
        same(px(40, ".back", "width"), ObSizes.BACK)
        same(px(40, ".back", "height"), ObSizes.BACK)
        same(px(40, ".back", "border-radius"), ObSizes.GO_RADIUS)
        same(px(45, ".skip", "height"), ObSizes.SKIP_HEIGHT)
        same(px(45, ".skip", "margin-top"), ObSizes.SKIP_TOP)
        same(px(39, ".nav", "gap"), ObSizes.NAV_GAP)
        same(px(39, ".nav", "margin-top"), ObSizes.NAV_TOP)
        same(px(119, ".tile", "width"), ObSizes.TILE)
        same(px(119, ".tile", "height"), ObSizes.TILE)
        same(px(119, ".tile", "border-radius"), ObSizes.TILE_RADIUS)
        same(px(123, ".feat .tile", "width"), ObSizes.FEAT_TILE)
        same(px(123, ".feat .tile", "height"), ObSizes.FEAT_TILE)
        same(px(123, ".feat .tile", "border-radius"), ObSizes.FEAT_TILE_RADIUS)
        same(px(69, ".sw", "width"), ObSizes.SWITCH_W)
        same(px(69, ".sw", "height"), ObSizes.SWITCH_H)
        same(px(69, ".sw", "border"), ObSizes.SWITCH_BORDER)
        same(px(69, ".sw", "border-radius"), ObSizes.SWITCH_RADIUS)
        same(px(70, ".sw i", "width"), ObSizes.KNOB)
        same(px(70, ".sw i", "height"), ObSizes.KNOB)
        same(px(70, ".sw i", "left"), ObSizes.KNOB_INSET)
        same(px(70, ".sw i", "top"), ObSizes.KNOB_INSET)
        val on = Regex("transform:translateX\\(([0-9.]+)px\\) scale\\(([0-9.]+)\\)").find(rule(72, ".sw.on i"))!!.groupValues
        same(on[1].toFloat(), ObSizes.KNOB_TRAVEL)
        assertEquals(on[2].toFloat(), ObSizes.KNOB_ON_SCALE, 0f)
        same(px(76, ".msg", "gap"), ObSizes.MSG_GAP)
        same(px(76, ".msg", "min-height"), ObSizes.MSG_MIN)
        same(px(76, ".msg", "margin"), ObSizes.MSG_TOP)
        same(px(78, ".say", "min-height"), ObSizes.SAY_MIN)
        same(px(79, ".foot", "min-height"), ObSizes.FOOT_MIN)
        same(below(37, ".eyebrow"), ObSizes.EYEBROW_BOTTOM)
        same(below(38, ".h2"), ObSizes.H2_BOTTOM)
        same(below(32, ".h1"), ObSizes.H1_BOTTOM)
        same(px(132, ".end .h2", "margin-bottom"), ObSizes.END_BOTTOM)
    }

    private fun onboardingIcons(): List<File> =
        repoFile(drawables).listFiles().orEmpty().filter { it.name.startsWith("ic_ob_") && it.extension == "xml" }.sortedBy { it.name }

    /** The inside of the `.ob{...}` rule on line 12 of [page]. */
    private fun obRule(page: String): String {
        val line = repoFile(page).readLines()[11]
        return Regex("^\\.ob\\{(.*)\\}$").find(line)!!.groupValues[1]
    }

    private fun attr(xml: String, name: String): String = Regex("android:$name=\"([^\"]+)\"").find(xml)!!.groupValues[1]

    private fun channels(color: Color): List<Int> = listOf(color.red, color.green, color.blue).map { (it * 255).roundToInt() }

    /** SVG path data with commas read as spaces and runs of spaces as one. */
    private fun normalise(path: String) = path.replace(',', ' ').trim().replace(Regex("\\s+"), " ")

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
