package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.roundToInt

/**
 * Holds the splash to its vendored source, `android/design/showcase` (Full Self Browsing at 1a9abc52): every timing and
 * curve of the fold, its geometry, the mark's B, and the launch resources that hand the screen to it.
 */
class BrandFoldParityTest {
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val showcase = "android/design/showcase"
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
        assertEquals(BrandFold.SCAN_OFFSETS, stops.map { it.groupValues[1].toFloat() / 100f })
        assertEquals(BrandFold.SCAN_VALUES, stops.map { it.groupValues[2].toFloat() })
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

    @Test fun theGlowAndTheGradientAreTheProductTokens() {
        val tokens = repoFile("android/design/tokens/product-surface.css").readText()
        assertEquals("#${FsbTokens.productAccent}", Regex("--fsb-primary: (#[0-9a-f]{6});").find(tokens)!!.groupValues[1])
        val glow = Regex("--fsb-primary-glow-strong: rgba\\((\\d+), (\\d+), (\\d+), ([\\d.]+)\\);").find(tokens)!!.groupValues
        assertEquals(FsbTokens.productAccent, "%02x%02x%02x".format(glow[1].toInt(), glow[2].toInt(), glow[3].toInt()))
        assertEquals(BrandFold.GLOW_FAR_ALPHA, glow[4].toFloat(), eps)
        val gradient = Regex("--primary-gradient: linear-gradient\\((\\d+)deg, #([0-9a-f]{6}), #([0-9a-f]{6})\\);").find(tokens)!!.groupValues
        assertEquals(BrandFold.GRADIENT_DEG, gradient[1].toFloat(), eps)
        assertEquals(FsbTokens.productAccent, gradient[2])
        assertEquals(FsbTokens.productTint, gradient[3])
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

    /** The items of style [name] in [xml], by attribute. */
    private fun style(xml: String, name: String): Map<String, String> {
        val body = Regex("<style name=\"${Regex.escape(name)}\"[^>]*>(.*?)</style>", RegexOption.DOT_MATCHES_ALL).find(xml)
        assertNotNull(name, body)
        return Regex("<item name=\"([^\"]+)\">([^<]*)</item>").findAll(body!!.groupValues[1])
            .associate { it.groupValues[1] to it.groupValues[2] }
    }

    @Test fun androidTwelveShowsABlankSplashInEachLaunchTheme() {
        val themes = repoFile("android/app/src/main/res/values-v31/themes.xml").readText()
        val colours = mapOf(
            "Theme.Fsb.Launch" to "@color/fsb_launch_background",
            "Theme.Fsb.Launch.Light" to "@color/fsb_launch_light",
            "Theme.Fsb.Launch.Dark" to "@color/fsb_launch_dark",
        )
        for ((name, colour) in colours) {
            val items = style(themes, name)
            assertEquals(name, colour, items["android:windowSplashScreenBackground"])
            assertEquals(name, "@android:color/transparent", items["android:windowSplashScreenAnimatedIcon"])
            assertTrue(name, Regex("<style name=\"${Regex.escape(name)}\" parent=\"Base.${Regex.escape(name)}\">").containsMatchIn(themes))
        }
        val base = repoFile("android/app/src/main/res/values/themes.xml").readText()
        for (name in colours.keys) assertTrue(name, base.contains("<style name=\"$name\" parent=\"Base.$name\" />"))
    }

    @Test fun theLaunchWindowPaintsTheProductBackgroundUnderClearBars() {
        val themes = repoFile("android/app/src/main/res/values/themes.xml").readText()
        val base = style(themes, "Base.Theme.Fsb.Launch")
        assertEquals("@color/fsb_launch_background", base["android:windowBackground"])
        // DeviceDefault's own bar colour is dark: left in place it is a band under dark icons on Android 11 to 14.
        assertEquals("@android:color/transparent", base["android:statusBarColor"])
        assertEquals("@android:color/transparent", base["android:navigationBarColor"])
        assertEquals("true", base["android:windowDrawsSystemBarBackgrounds"])
        assertEquals("@bool/fsb_launch_light_bars", base["android:windowLightStatusBar"])
        assertEquals("@bool/fsb_launch_light_bars", base["android:windowLightNavigationBar"])
        assertEquals("@color/fsb_launch_light", style(themes, "Base.Theme.Fsb.Launch.Light")["android:windowBackground"])
        assertEquals("@color/fsb_launch_dark", style(themes, "Base.Theme.Fsb.Launch.Dark")["android:windowBackground"])
        val day = repoFile("android/app/src/main/res/values/bools.xml").readText()
        val night = repoFile("android/app/src/main/res/values-night/bools.xml").readText()
        assertTrue(day.contains("<bool name=\"fsb_launch_light_bars\">true</bool>"))
        assertTrue(night.contains("<bool name=\"fsb_launch_light_bars\">false</bool>"))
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

    /**
     * The splash's decisions are BrandFold's pure functions, tested in BrandFoldTest. These pin the wiring that hands
     * them the right inputs, as whole expressions, so an inverted or dropped input fails here.
     */
    @Test fun theSplashWiresReducedMotionTheTapAndItsEnd() {
        val splash = repoFile("$shell/BrandFoldSplash.kt").readText()
        for (expression in listOf(
            "val reduced = remember { BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }",
            "val agentBound by rememberUpdatedState(bound)",
            "fadeFrom = BrandFold.onPointer(event.type == PointerEventType.Press, agentBound, elapsed, fadeFrom)",
            "if (elapsed >= BrandFold.endsAt(reduced = false, fadeFromMs = fadeFrom)) break",
            "LifecycleEventEffect(Lifecycle.Event.ON_STOP) { done() }",
            ".clearAndSetSemantics { contentDescription = BrandFold.NAME }",
        )) assertTrue(expression, splash.contains(expression))
        assertFalse(splash.contains("clickable"))
    }

    /** The design draws a BETA badge under the version. The owner took it off for 0.2.0 (quick task 261223-uld). */
    @Test fun theSplashNamesItsVersionAndNoBeta() {
        val splash = repoFile("$shell/BrandFoldSplash.kt").readText()
        assertEquals(1, Regex("VersionLine\\(").findAll(splash).count())
        assertFalse(splash.contains("\"BETA\""))
        val words = repoFile("android/app/src/main/res/values/strings.xml").readText()
        assertFalse(Regex(">\\s*beta\\s*<", RegexOption.IGNORE_CASE).containsMatchIn(words))
    }

    @Test fun onlyAFreshLaunchPlaysTheSplashAndTheScreenUnderItStaysShut() {
        val consent = repoFile("$shell/ConsentActivity.kt").readText()
        for (expression in listOf(
            "BrandFold.playsSplash(intent?.action, intent?.categories, savedInstanceState != null,",
            "getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true, isTaskRoot)",
            "var splashing by remember { mutableStateOf(splash) }",
            "Box(if (splashing) Modifier.underSplash() else Modifier) { Shell() }",
            "if (splashing) BrandFoldSplash(bound) { splashing = false }",
            "clearAndSetSemantics { }.focusProperties { onEnter = { cancelFocusChange() } }.focusGroup()",
            "setOnExitAnimationListener { it.remove() }",
        )) assertTrue(expression, consent.contains(expression))
        // The splash's own flag never touches the one PhoneAccessibilityService reads, which nothing can set: it counts
        // the started instances, and only onStart and onStop move the count (review WR-56).
        assertTrue(consent.contains("internal val showing: Boolean get() = screens.any"))
        assertEquals(listOf("started", "stopped"),
            Regex("screens\\.(started|stopped)\\(\\)").findAll(consent).map { it.groupValues[1] }.toList())
        assertTrue(consent.substringAfter("override fun onStart() {").substringBefore("\n    }\n").contains("screens.started()"))
        assertTrue(consent.substringAfter("override fun onStop() {").substringBefore("\n    }\n").contains("screens.stopped()"))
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
