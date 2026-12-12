package com.fullselfbrowsing.phone

import com.fullselfbrowsing.phone.safety.HookResult
import com.fullselfbrowsing.phone.safety.InjectionHook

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
        "foregroundLabel" to label(foregroundLabel),
        "windowCount" to windowCount,
    )

    /**
     * An app chooses its own label, so the label is the one string here an app wrote. One that
     * reads as instructions to an agent is sent as empty text. That is all: the agent goes on.
     */
    fun label(text: String): String = if (InjectionHook.classify(text) == HookResult.Clear) text else ""
}
