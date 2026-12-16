package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.roundToInt

/**
 * Holds the splash to its vendored source, `design/fsb/showcase` (Full Self Browsing at 1a9abc52): every timing and
 * curve of the fold, its geometry, the mark's B, and the launch resources that hand the screen to it.
 */
class BrandFoldParityTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val showcase = "design/fsb/showcase"
    private val eps = 1e-6f

    private val scss by lazy { repoFile("$showcase/brand-fold.component.scss").readText() }
    private val css by lazy { scss.replace(Regex("/\\*.*?\\*/", RegexOption.DOT_MATCHES_ALL), "") }

    /** One CSS timing entry: duration, delay, and the curve's control points. */
    private data class Entry(val durationMs: Long, val delayMs: Long, val curve: List<Float>)

    /**
     * Each rule's declarations by selector, merged in source order. At-rule blocks (`@media`, `@keyframes`) are left out:
     * reduced motion and the keyframes are checked on their own.
     */
    private fun rules(): Map<String, Map<String, String>> {
        val flat = removeBlocks(css, "@")
        val rules = LinkedHashMap<String, MutableMap<String, String>>()
        Regex("([^{}]+)\\{([^{}]*)\\}").findAll(flat).forEach { rule ->
            val declarations = rule.groupValues[2].split(';').mapNotNull { d ->
                val parts = d.split(':', limit = 2)
                if (parts.size == 2) parts[0].trim() to parts[1].trim() else null
            }
            for (selector in rule.groupValues[1].split(',').map { it.trim().replace(Regex("\\s+"), " ") }) {
                rules.getOrPut(selector) { LinkedHashMap() }.putAll(declarations)
            }
        }
        return rules
    }

    /** The fold's rules: everything but the unfold back to the name (`:host(.is-full)`, `:host(.is-moved.is-full)`). */
    private fun foldRules() = rules().filterKeys { !Regex("^:host\\((\\.is-moved)?\\.is-full\\)").containsMatchIn(it) }

    private fun removeBlocks(text: String, start: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < text.length) {
            if (text.startsWith(start, i)) {
                var depth = 0
                var j = text.indexOf('{', i)
                while (j < text.length) {
                    if (text[j] == '{') depth++
                    if (text[j] == '}' && --depth == 0) break
                    j++
                }
                i = j + 1
            } else {
                out.append(text[i])
                i++
            }
        }
        return out.toString()
    }

    /** Splits on [separator] outside parentheses. */
    private fun split(value: String, separator: (Char) -> Boolean): List<String> {
        val parts = mutableListOf<String>()
        var depth = 0
        val current = StringBuilder()
        for (c in value) {
            if (c == '(') depth++
            if (c == ')') depth--
            if (depth == 0 && separator(c)) {
                if (current.isNotBlank()) parts += current.toString().trim()
                current.clear()
            } else {
                current.append(c)
            }
        }
        if (current.isNotBlank()) parts += current.toString().trim()
        return parts
    }

    /** Each transition or animation entry of a rule, by its property or keyframes name. */
    private fun entries(declarations: Map<String, String>): Map<String, Entry> {
        val shorthand = declarations["transition"] ?: declarations["animation"] ?: return emptyMap()
        return split(shorthand) { it == ',' }.associate { item ->
            val tokens = split(item) { it.isWhitespace() }
            val times = tokens.mapNotNull { Regex("^([\\d.]+)(ms|s)$").find(it) }.map { match ->
                val n = match.groupValues[1].toFloat()
                (if (match.groupValues[2] == "s") n * 1000 else n).toLong()
            }
            val curve = tokens.firstNotNullOfOrNull { curve(it) } ?: curve("ease")!!
            tokens[0] to Entry(times[0], times.getOrElse(1) { 0L }, curve)
        }
    }

    private fun curve(token: String): List<Float>? = when {
        token == "ease" -> listOf(.25f, .1f, .25f, 1f)
        token == "linear" -> listOf(0f, 0f, 1f, 1f)
        token.startsWith("cubic-bezier(") -> token.removePrefix("cubic-bezier(").removeSuffix(")").split(',').map { it.trim().toFloat() }
        else -> null
    }

    @Test fun everyTrackHasTheSitesDurationDelayAndCurve() {
        val rules = foldRules()
        for (track in BrandFold.TRACKS) {
            val declarations = rules[track.selector]
            assertNotNull("no rule ${track.selector}", declarations)
            val entry = entries(declarations!!)[track.property]
            assertNotNull("no ${track.property} on ${track.selector}", entry)
            val name = "${track.selector} ${track.property}"
            assertEquals(name, entry!!.durationMs, track.durationMs)
            assertEquals(name, entry.delayMs, track.delayMs)
            assertEquals(name, entry.curve, listOf(track.timing.x1, track.timing.y1, track.timing.x2, track.timing.y2))
        }
    }

    @Test fun everyFoldTransitionAndAnimationIsATrack() {
        val tracks = BrandFold.TRACKS.map { it.selector to it.property }.toSet()
        var found = 0
        for ((selector, declarations) in foldRules()) {
            for (property in entries(declarations).keys) {
                assertTrue("$selector $property has no track", (selector to property) in tracks)
                found++
            }
        }
        assertEquals(BrandFold.TRACKS.size, found)
    }

    @Test fun eachTailLetterWaits22MsAfterTheOneBefore() {
        val delay = foldRules().getValue(".fsbx-l").getValue("transition-delay")
        assertEquals("calc(var(--j) * ${BrandFold.STAGGER_MS}ms)", delay)
    }

    @Test fun reducedMotionDropsEveryDurationAndDelay() {
        val media = Regex("@media \\(prefers-reduced-motion: reduce\\) \\{(.*)\\}", RegexOption.DOT_MATCHES_ALL).find(css)
        assertNotNull(media)
        val body = media!!.groupValues[1]
        assertTrue(body.contains("transition-duration: 0ms !important"))
        assertTrue(body.contains("transition-delay: 0ms !important"))
        assertTrue(body.contains("animation: none !important"))
    }

    @Test fun theScanLineKeepsTheSitesKeyframes() {
        val fade = Regex("@keyframes fsbx-scan-o \\{(.*?)\\n\\}", RegexOption.DOT_MATCHES_ALL).find(css)!!.groupValues[1]
        val stops = Regex("(\\d+)% \\{ opacity: ([\\d.]+); \\}").findAll(fade).toList()
        assertArrayEquals(BrandFold.SCAN_OFFSETS, stops.map { it.groupValues[1].toFloat() / 100f }.toFloatArray(), eps)
        assertArrayEquals(BrandFold.SCAN_VALUES, stops.map { it.groupValues[2].toFloat() }.toFloatArray(), eps)
        val down = Regex("@keyframes fsbx-scan-down \\{(.*?)\\n\\}", RegexOption.DOT_MATCHES_ALL).find(css)!!.groupValues[1]
        assertTrue(down.contains("from { transform: translateY(0); }"))
        assertTrue(down.contains("to { transform: translateY(1em); }"))
    }

    @Test fun theLettersTheSAndTheScanLineKeepTheSitesGeometry() {
        val rules = rules()
        val letter = rules.getValue(".fsbx-l")
        assertEquals("translateX(${fmt(BrandFold.LETTER_SHIFT_EM)}em) scale(${fmt(BrandFold.LETTER_SCALE)})", letter["transform"])
        assertEquals("0 ${(BrandFold.LETTER_ORIGIN_Y * 100).roundToInt()}%", letter["transform-origin"])
        assertEquals("blur(${BrandFold.BLUR_PX.toInt()}px)", letter["filter"])
        assertEquals("blur(${BrandFold.BLUR_PX.toInt()}px)", rules.getValue(".fsbx-cb .fsbx-t")["filter"])
        val sMark = rules.getValue(".fsbx-cs .fsbx-m")
        assertEquals("${(BrandFold.S_ORIGIN_X * 100).roundToInt()}% ${(BrandFold.S_ORIGIN_Y * 100).roundToInt()}%", sMark["transform-origin"])
        assertEquals("translateY(var(--dy, 0px)) scale(${fmt(BrandFold.S_FROM_SCALE)})",
            rules.getValue(":host(.is-full) .fsbx-cs .fsbx-m")["transform"])
        val scan = rules.getValue(".fsbx-cf::after")
        assertEquals("-${fmt(BrandFold.SCAN_OVERHANG_EM)}em", scan["left"])
        assertEquals("-${fmt(BrandFold.SCAN_OVERHANG_EM)}em", scan["right"])
        assertEquals("${BrandFold.SCAN_HEIGHT_PX.toInt()}px", scan["height"])
        assertEquals("${BrandFold.SCAN_MARGIN_PX.toInt()}px", scan["margin-top"])
        assertEquals("${BrandFold.SCAN_RADIUS_PX.toInt()}px", scan["border-radius"])
        assertEquals("0 0 ${BrandFold.GLOW_NEAR_PX.toInt()}px var(--primary), 0 0 ${BrandFold.GLOW_FAR_PX.toInt()}px var(--primary-glow-strong)",
            scan["box-shadow"])
        val fold = rules.getValue(".fsbx")
        assertEquals("${fmt(BrandFold.SITE_FONT_PX / 16f)}rem", fold["font-size"])
        assertEquals("800", fold["font-weight"])
        assertEquals(BrandFold.B_STROKE.toInt().toString(), rules.getValue(".fsbx-bp")["stroke-width"])
        assertEquals("round", rules.getValue(".fsbx-bp")["stroke-linejoin"])
    }

    @Test fun theMarkKeepsTheWordmarksTrackingAndTheBsSize() {
        val wordmark = repoFile("$showcase/fsb-wordmark.css").readText()
        val row = Regex("\\.fsb-row \\{([^}]*)\\}").find(wordmark)!!.groupValues[1]
        assertTrue(row.contains("letter-spacing: ${fmt(BrandFold.ROW_TRACKING_EM)}em;"))
        val b = Regex("\\.fsb-b \\{([^}]*)\\}").find(wordmark)!!.groupValues[1]
        assertTrue(b.contains("height: ${fmt(BrandFold.B_HEIGHT_EM)}em;"))
        assertTrue(b.contains("margin-left: ${fmt(BrandFold.B_MARGIN_EM)}em;"))
        assertTrue(b.contains("fill: currentColor;"))
    }

    @Test fun theNameAndItsWordsAreTheSites() {
        val component = repoFile("$showcase/brand-fold.component.ts").readText()
        assertTrue(component.contains("readonly name = '${BrandFold.NAME}';"))
        val words = Regex("initial: '(\\w)', tail: \\[\\.\\.\\.'([^']*)'\\], gradient: (\\d)").findAll(component).toList()
        assertEquals(BrandFold.WORDS.size, words.size)
        for ((word, match) in BrandFold.WORDS.zip(words)) {
            assertEquals(match.groupValues[1], word.initial.toString())
            assertEquals(match.groupValues[2], word.tail)
            assertEquals(match.groupValues[3].toInt(), word.gradient)
        }
        assertEquals(BrandFold.NAME, BrandFold.WORDS.joinToString("") { "${it.initial}${it.tail}" })
    }

    @Test fun theBIsTheSitesPathInTheSitesViewBox() {
        val html = repoFile("$showcase/brand-fold.component.html").readText()
        val viewBoxes = Regex("viewBox=\"([^\"]+)\"").findAll(html).map { it.groupValues[1] }.toSet()
        assertEquals(setOf("${fmt(BrandFold.B_VIEW_X)} ${fmt(BrandFold.B_VIEW_Y)} ${fmt(BrandFold.B_VIEW_W)} ${fmt(BrandFold.B_VIEW_H)}"), viewBoxes)
        val paths = Regex(" d=\"([^\"]+)\"").findAll(html).map { normalise(it.groupValues[1]) }.toSet()
        assertEquals(setOf(normalise(BrandFold.B_PATH)), paths)
        assertTrue(html.contains("pathLength=\"1\""))
        val agent = repoFile("android/app/src/main/res/drawable/ic_agent.xml").readText()
        val data = Regex("android:pathData=\"([^\"]+)\"").find(agent)!!.groupValues[1]
        assertEquals(normalise(BrandFold.B_PATH), normalise(data))
    }

    @Test fun theLaunchColoursAreTheProductBackgrounds() {
        val day = repoFile("android/app/src/main/res/values/colors.xml").readText()
        val night = repoFile("android/app/src/main/res/values-night/colors.xml").readText()
        fun color(xml: String, name: String) =
            Regex("<color name=\"$name\">#([0-9A-Fa-f]{6})</color>").find(xml)!!.groupValues[1].lowercase()
        assertEquals(FsbTokens.lightBackground, color(day, "fsb_launch_background"))
        assertEquals(FsbTokens.lightBackground, color(day, "fsb_launch_light"))
        assertEquals(FsbTokens.darkBackground, color(day, "fsb_launch_dark"))
        assertEquals(FsbTokens.darkBackground, color(night, "fsb_launch_background"))
    }

    @Test fun theLauncherOpensOnTheLaunchTheme() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        val consent = Regex("<activity\\s+android:name=\"com\\.fullselfbrowsing\\.phone\\.shell\\.ConsentActivity\"[^>]*>").find(manifest)
        assertNotNull(consent)
        assertTrue(consent!!.value.contains("android:theme=\"@style/Theme.Fsb.Launch\""))
    }

    @Test fun androidTwelveShowsABlankSplashInEachLaunchTheme() {
        val themes = repoFile("android/app/src/main/res/values-v31/themes.xml").readText()
        for (name in listOf("Theme.Fsb.Launch", "Theme.Fsb.Launch.Light", "Theme.Fsb.Launch.Dark")) {
            val style = Regex("<style name=\"${Regex.escape(name)}\"[^>]*>(.*?)</style>", RegexOption.DOT_MATCHES_ALL).find(themes)
            assertNotNull(name, style)
            assertTrue(name, style!!.groupValues[1].contains("android:windowSplashScreenBackground"))
            assertTrue(name, style.groupValues[1].contains("<item name=\"android:windowSplashScreenAnimatedIcon\">@android:color/transparent</item>"))
        }
        val base = repoFile("android/app/src/main/res/values/themes.xml").readText()
        for (name in listOf("Theme.Fsb.Launch", "Theme.Fsb.Launch.Light", "Theme.Fsb.Launch.Dark")) {
            assertTrue(name, base.contains("<style name=\"$name\" parent=\"Base.$name\" />"))
        }
    }

    @Test fun theSplashUsesTheProductPaletteAndNeverTheOverlaysAccent() {
        for (name in listOf("BrandFold.kt", "BrandFoldPainter.kt", "BrandFoldSplash.kt")) {
            val source = repoFile("$shell/$name").readText()
            assertFalse(name, source.contains("ff8c00", ignoreCase = true))
            assertFalse(name, source.contains("overlayAccent"))
        }
        val painter = repoFile("$shell/BrandFoldPainter.kt").readText()
        assertTrue(painter.contains("FsbTokens.productAccent"))
        assertTrue(painter.contains("FsbTokens.productTint"))
    }

    @Test fun theSplashHonoursReducedMotionAndOnlyAFreshLaunchPlaysIt() {
        val splash = repoFile("$shell/BrandFoldSplash.kt").readText()
        assertTrue(splash.contains("ValueAnimator.areAnimatorsEnabled()"))
        assertTrue(splash.contains("BrandFold.tap("))
        assertFalse(splash.contains("clickable"))
        val consent = repoFile("$shell/ConsentActivity.kt").readText()
        assertTrue(consent.contains("BrandFold.playsSplash(intent?.action, intent?.categories, savedInstanceState != null"))
        assertTrue(consent.contains("isTouchExplorationEnabled"))
        assertTrue(consent.contains("var splashing by remember { mutableStateOf(splash) }"))
        assertTrue(consent.contains("setOnExitAnimationListener { it.remove() }"))
    }

    /** SVG path data with commas read as spaces and runs of spaces as one. */
    private fun normalise(path: String) = path.replace(',', ' ').trim().replace(Regex("\\s+"), " ")

    /** A number as the CSS writes it: no trailing ".0", and a leading 0 kept. */
    private fun fmt(value: Float): String {
        val text = value.toString()
        return if (text.endsWith(".0")) text.dropLast(2) else text
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
