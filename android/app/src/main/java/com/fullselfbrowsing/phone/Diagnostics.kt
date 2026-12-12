package com.fullselfbrowsing.phone

/**
 * What the phone says about itself when the server lists it beside the browsers.
 * Six fixed keys. Nothing here is read from a window's content: no text, no node, no image.
 */
internal object Diagnostics {
    const val TYPE = "mcp:get-diagnostics"

    fun payload(
        model: String,
        appVersion: String,
        foregroundPackage: String,
        foregroundLabel: String,
        windowCount: Int,
    ): Map<String, Any?> = mapOf(
        "kind" to "android",
        "model" to model,
        "appVersion" to appVersion,
        "foregroundPackage" to foregroundPackage,
        "foregroundLabel" to foregroundLabel,
        "windowCount" to windowCount,
    )
}
