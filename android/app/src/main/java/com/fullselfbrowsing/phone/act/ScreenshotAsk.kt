package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.EnvelopeCodec
import com.fullselfbrowsing.phone.project.Bounds
import kotlin.math.ceil
import kotlin.math.floor

/**
 * Quick task 261221-6gm: what a capture_screenshot call asks for, read from the names the server sends and checked as
 * the extension checks them. Coordinates are screen pixels, as in the snapshot's Viewport and click_at. The phone has
 * nothing beyond its screen and emulates no other device, so those asks get the screen and a warning.
 */
internal class ScreenshotAsk private constructor(
    val mode: String,
    /** The region asked for, in region mode. */
    val region: Bounds? = null,
    /** The ref asked for, in element mode. */
    val ref: String? = null,
    val warnings: List<Map<String, String>> = emptyList(),
    /** Why the call cannot be used, as a code and its reason. A null reason takes the code's own words. */
    val refusal: Pair<String, String?>? = null,
) {
    companion object {
        const val VIEWPORT = "viewport"
        const val REGION = "region"
        const val ELEMENT = "element"
        private const val FULL_PAGE = "full_page"
        const val INVALID = "INVALID_SCREENSHOT_ARGUMENTS"
        const val OUTSIDE = "SCREENSHOT_REGION_OUT_OF_BOUNDS"
        const val TARGET_GONE = "SCREENSHOT_TARGET_NOT_FOUND"
        private val SIDES = listOf("x", "y", "width", "height")
        private val EMULATION = listOf("viewport_width", "viewport_height", "device_scale_factor", "orientation")
        private val REF = Regex("e\\d+")

        fun of(raw: String): ScreenshotAsk {
            fun field(name: String) = EnvelopeCodec.field(raw, name)
            val mode = field("mode")?.ifBlank { null } ?: VIEWPORT
            if (mode !in setOf(VIEWPORT, FULL_PAGE, REGION, ELEMENT)) {
                return invalid("mode must be viewport, full_page, region, or element.")
            }
            val warnings = ArrayList<Map<String, String>>()
            if (field("device_mode")?.let { it != "current" } == true || EMULATION.any { field(it) != null }) {
                warnings += warning("DEVICE_EMULATION_NOT_ON_PHONE", "The phone emulates no other device. This is its own screen.")
            }
            val sides = SIDES.map(::field)
            if (mode != REGION && (sides.any { it != null } || field("coordinate_space") != null)) {
                return invalid("Region coordinates and coordinate_space are valid only when mode is region.")
            }
            val selector = (field("ref") ?: field("selector"))?.trim()?.ifEmpty { null }
            if (mode != ELEMENT && selector != null) return invalid("selector is valid only when mode is element.")
            return when (mode) {
                REGION -> {
                    if (field("coordinate_space") == "page") {
                        warnings += warning("PAGE_COORDINATES_NOT_ON_PHONE", "The phone has no page beyond its screen, so the region was read as screen pixels.")
                    }
                    val (x, y, width, height) = sides.map { it?.toDoubleOrNull()?.takeIf(Double::isFinite) ?: return invalid("Region x, y, width and height must be numbers.") }
                    if (x < 0 || y < 0 || width <= 0 || height <= 0) {
                        return invalid("Region coordinates must be non-negative and dimensions must be positive.")
                    }
                    ScreenshotAsk(mode, region = Bounds(floor(x).toInt(), floor(y).toInt(), ceil(x + width).toInt(), ceil(y + height).toInt()), warnings = warnings)
                }
                ELEMENT -> when {
                    selector == null -> invalid("Element mode needs the ref of an element, such as e5, in selector.")
                    !REF.matches(selector) -> ScreenshotAsk(mode, refusal = "selector_not_ref" to null)
                    else -> ScreenshotAsk(mode, ref = selector, warnings = warnings)
                }
                else -> {
                    if (mode == FULL_PAGE) {
                        warnings += warning("FULL_PAGE_NOT_ON_PHONE", "The phone captures its screen only. Scroll and take another screenshot for the rest.")
                    }
                    ScreenshotAsk(VIEWPORT, warnings = warnings)
                }
            }
        }

        private fun invalid(reason: String) = ScreenshotAsk(VIEWPORT, refusal = INVALID to reason)

        private fun warning(code: String, message: String) = mapOf("code" to code, "message" to message)
    }
}

/** The agent's picture as base64 JPEG, with its size in pixels. */
class Captured(val image: String, val width: Int = 0, val height: Int = 0)
