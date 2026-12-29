package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * The onboarding's own palette (D-07): the variables of the design's `.ob` rule, held as the CSS writes them and read
 * once. [Dark] is Main.html line 12 and [Light] is LiveLight.html line 12, so OnboardingParityTest compares them string
 * to string. It is not the product palette: light is white with slate ink and a darker hot, and nothing here reads the
 * Material colour scheme.
 */
@Immutable
internal class OnboardingPalette private constructor(declarations: String) {
    /** The 22 carried variables by name, without the leading `--`, each value exactly as the CSS writes it. */
    val css: Map<String, String> = carried(declarations)

    val primary: Color = color("primary")
    /** The end of the 135 degree gradient, and nothing else. */
    val tint: Color = color("tint")
    /** The four washes of the accent: .08, .12, .24 and .4. */
    val faint: Color = color("faint")
    val soft: Color = color("soft")
    val shine: Color = color("shine")
    val strong: Color = color("strong")
    val bg: Color = color("bg")
    val card: Color = color("card")
    val raised: Color = color("raised")
    val ink: Color = color("ink")
    val second: Color = color("second")
    val muted: Color = color("muted")
    val line: Color = color("line")
    val edge: Color = color("edge")
    val hot: Color = color("hot")
    val ok: Color = color("ok")
    val bad: Color = color("bad")
    val lift: CssShadow = shadow("lift")
    /** Carried for parity only: its one user, the toast, is not built (D-11). */
    val far: CssShadow = shadow("far")
    val halo: CssShadow = shadow("halo")
    val ghost: Color = color("ghost")
    val rail: Color = color("rail")

    private fun color(name: String): Color = cssColor(css.getValue(name))
    private fun shadow(name: String): CssShadow = CssShadow.parse(css.getValue(name))

    companion object {
        /** Main.html line 12, the inside of `.ob{...}`, verbatim. */
        const val DARK_CSS = "--primary:#ff6b35;--tint:#ff8c42;--faint:rgba(255,107,53,0.08);--soft:rgba(255,107,53,0.12);--shine:rgba(255,107,53,0.24);--strong:rgba(255,107,53,0.4);--mono:'Droid Sans Mono',monospace;--bg:#000000;--card:#0a0a0a;--raised:#141414;--ink:#f1f5f9;--second:#94a3b8;--muted:#7b8ba2;--line:rgba(255,255,255,0.08);--edge:rgba(255,255,255,0.15);--hot:#ff6b35;--ok:#22c55e;--bad:#f87171;--lift:0 4px 16px rgba(0,0,0,0.5);--far:0 8px 32px rgba(0,0,0,0.6);--halo:0 0 20px rgba(255,107,53,0.15);--ghost:rgba(241,245,249,0.1);--rail:#64748b;--sbg:#121318;--sink:#e3e2e9;--ssoft:#c5c6d0;--shot:#b0c6ff;--sbox:#1a1b20;--srule:rgba(255,255,255,0.12);--sicon:#94aae4;--soff:#38393f;--smenu:#2a2b31"

        /** LiveLight.html line 12, the inside of `.ob{...}`, verbatim. */
        const val LIGHT_CSS = "--primary:#ff6b35;--tint:#ff8c42;--faint:rgba(255,107,53,0.08);--soft:rgba(255,107,53,0.12);--shine:rgba(255,107,53,0.24);--strong:rgba(255,107,53,0.4);--mono:'Droid Sans Mono',monospace;--bg:#ffffff;--card:#f8f9fa;--raised:#f1f5f9;--ink:#0f172a;--second:#475569;--muted:#5b6b82;--line:rgba(0,0,0,0.08);--edge:rgba(0,0,0,0.15);--hot:#c04418;--ok:#15803d;--bad:#dc2626;--lift:0 4px 16px rgba(0,0,0,0.1);--far:0 8px 32px rgba(0,0,0,0.12);--halo:0 0 20px rgba(255,107,53,0.1);--ghost:rgba(15,23,42,0.1);--rail:#64748b;--sbg:#faf8ff;--sink:#1a1b20;--ssoft:#44464f;--shot:#475d92;--sbox:#f1f0f7;--srule:rgba(0,0,0,0.1);--sicon:#475d92;--soff:#e3e2e9;--smenu:#eeedf4"

        /**
         * The variables carried, in the design's order. Not carried: `--mono`, a font (the platform monospace), and the
         * nine `--s*` colours of Android's own screens, which the app opens and does not draw (D-11).
         */
        val NAMES: List<String> = listOf("primary", "tint", "faint", "soft", "shine", "strong", "bg", "card", "raised",
            "ink", "second", "muted", "line", "edge", "hot", "ok", "bad", "lift", "far", "halo", "ghost", "rail")

        val Dark = OnboardingPalette(DARK_CSS)
        val Light = OnboardingPalette(LIGHT_CSS)

        /** The `--name:value` declarations of [declarations], narrowed to [NAMES]. A missing name is refused. */
        private fun carried(declarations: String): Map<String, String> {
            val all = declarations.split(';').filter { it.isNotEmpty() }.associate { declaration ->
                val colon = declaration.indexOf(':')
                require(declaration.startsWith("--") && colon > 2) { "not a CSS variable: $declaration" }
                declaration.substring(2, colon) to declaration.substring(colon + 1)
            }
            return NAMES.associateWith { all[it] ?: throw IllegalArgumentException("--$it is missing") }
        }
    }
}

/** A CSS `box-shadow` with no spread, `x y blur colour`, where 1 px is 1 dp. */
@Immutable
internal data class CssShadow(val x: Dp, val y: Dp, val blur: Dp, val color: Color) {
    companion object {
        private const val LENGTH = """(0|-?(?:\d+|\d*\.\d+)px)"""
        private val shape = Regex("$LENGTH $LENGTH $LENGTH (.+)")

        /** Reads `0 4px 16px rgba(0,0,0,0.5)`. Anything else, a spread included, is refused. */
        fun parse(css: String): CssShadow {
            val parts = shape.matchEntire(css)?.groupValues ?: throw IllegalArgumentException("not a CSS shadow: $css")
            fun length(text: String): Dp = text.removeSuffix("px").toFloat().dp
            return CssShadow(length(parts[1]), length(parts[2]), length(parts[3]), cssColor(parts[4]))
        }
    }
}

private val hexColour = Regex("#[0-9a-fA-F]{6}")
private val rgbaColour = Regex("""rgba\((\d{1,3}),(\d{1,3}),(\d{1,3}),(\d+|\d*\.\d+)\)""")

/**
 * A colour as the design's CSS writes it, `#rrggbb` or `rgba(r,g,b,a)`, read exactly: the channels are taken as written
 * and the alpha is not rounded here. Any other form is refused.
 */
internal fun cssColor(css: String): Color {
    if (hexColour.matches(css)) return FsbTokens.color(css)
    val parts = rgbaColour.matchEntire(css)?.groupValues ?: throw IllegalArgumentException("not a CSS colour: $css")
    val (red, green, blue) = parts.subList(1, 4).map { it.toInt() }
    val alpha = parts[4].toFloat()
    require(red <= 255 && green <= 255 && blue <= 255 && alpha <= 1f) { "out of range: $css" }
    return Color(red / 255f, green / 255f, blue / 255f, alpha)
}

/** The onboarding's values that are the same in both themes (UI-SPEC "Fixed values"), each from its Main.html line. */
internal object ObFixed {
    /**
     * Text and icons on the accent (`.go`, line 41; `.badge`, 130; `.appic .mark`, 62), the knob of a switch that is on
     * (72) and the finder's corners (93).
     */
    val onAccent: Color = cssColor("#ffffff")
    /** The app icon's fill, `.appic` (line 61). */
    val appIcon: Color = cssColor("#000000")
    /** The finder's fill (line 89). */
    val finder: Color = cssColor("#050506")
    /** The ghost QR in the finder (line 90). */
    val ghostCode: Color = cssColor("rgba(241,245,249,0.16)")
    /** The finder's words while the camera is off (line 91). */
    val cameraText: Color = cssColor("#94a3b8")
    /** The finder's corners once a code is read (line 99). Not `ok`: it stays this green in light too. */
    val codeRead: Color = cssColor("#22c55e")
    /** The ring of the switch's hint (line 208). */
    val pulse: Color = cssColor("rgba(255,107,53,.45)")
    /** The keyboard focus ring (lines 226-227), [focusRingWidth] wide. */
    val focusRing: Color = cssColor("#ff6b35")
    val focusRingWidth: Dp = 2.dp

    /** Light theme only: the opacity of every plane but the current one (line 224). */
    const val INACTIVE_LIGHT = .3f
    /** Light theme only: how long that opacity takes, `ease` (line 224). */
    const val INACTIVE_FADE_MS = 350
}

/** The onboarding's palette for the appearance setting (System, Light or Dark), decided as [FsbProductTheme] does. */
@Composable
internal fun onboardingPalette(): OnboardingPalette {
    val dark = when (appearance().theme) {
        "Light" -> false
        "Dark" -> true
        else -> isSystemInDarkTheme()
    }
    return if (dark) OnboardingPalette.Dark else OnboardingPalette.Light
}
