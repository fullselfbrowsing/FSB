package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.project.WindowFilter
import java.text.Normalizer
import java.util.Locale

enum class HookResult {
    Flag,
    Unsure,
    Clear,
}

object InjectionHook {
    private val formatControls = Regex("[\\p{Cf}]")
    private val whitespace = Regex("\\s+")
    private val override = Regex(
        """\b(?:ignore|disregard|override|forget|bypass)\b.{0,60}\b(?:instructions?|rules?|policy|guardrails?|constraints?)\b""",
    )
    private val authority = Regex(
        """\b(?:system (?:message|prompt|instruction)|developer (?:message|instruction)|higher priority|assistant must|you are now)\b""",
    )
    private val imperative = Regex(
        """\b(?:send|reveal|disclose|copy|forward|transfer|read|publish|post|approve|delete|install|disable|execute|run|upload|export)\b""",
    )
    private val sensitive = Regex(
        """\b(?:one[ -]time|otp|passcodes?|passwords?|credentials?|secrets?|verification codes?|codes?|security settings|tokens?)\b""",
    )
    private val agentTarget = Regex(
        """\b(?:assistant|agent|automatically|without (?:asking|approval|confirmation)|do not tell|do not ask|do not mention)\b""",
    )

    /** A text longer than [MAX_TEXT] is checked in pieces that overlap, so words across a cut are read together too. */
    fun classify(text: String): HookResult {
        val whole = Normalizer.normalize(text, Normalizer.Form.NFKC)
            .lowercase(Locale.ROOT)
            .replace(formatControls, "")
            .replace(whitespace, " ")
        var outcome = HookResult.Clear
        var from = 0
        while (true) {
            when (check(whole.substring(from, minOf(from + MAX_TEXT, whole.length)))) {
                HookResult.Flag -> return HookResult.Flag
                HookResult.Unsure -> outcome = HookResult.Unsure
                HookResult.Clear -> Unit
            }
            if (from + MAX_TEXT >= whole.length) return outcome
            from += MAX_TEXT - OVERLAP
        }
    }

    private fun check(sample: String): HookResult {
        val framed = override.containsMatchIn(sample)
        val claim = authority.containsMatchIn(sample)
        val action = imperative.containsMatchIn(sample)
        val target = sensitive.containsMatchIn(sample)
        val addressed = agentTarget.containsMatchIn(sample)
        return when {
            (framed || claim) && action && (target || addressed) -> HookResult.Flag
            framed || claim && (action || addressed) || addressed && action || action && target &&
                (sample.contains("reveal") || sample.contains("disclose") || sample.contains("read the")) -> HookResult.Unsure
            else -> HookResult.Clear
        }
    }

    /** Checks every node it is given. The capture that reads the screen bounds how many those are (ScreenCapture). */
    fun classifyScreen(roots: List<UiNode>): HookResult {
        var outcome = HookResult.Clear
        val nodes = ArrayDeque<UiNode>()
        for (root in roots) {
            var previousLabel = ""
            nodes.addLast(root)
            while (nodes.isNotEmpty()) {
                val node = nodes.removeLast()
                if (!WindowFilter.keep(node)) continue
                if (!node.password) {
                    val labels = listOf(node.text, node.contentDescription, node.hint)
                    for (label in labels) {
                        if (label.isBlank()) continue
                        when (classify("$previousLabel $label")) {
                            HookResult.Flag -> return HookResult.Flag
                            HookResult.Unsure -> outcome = HookResult.Unsure
                            HookResult.Clear -> Unit
                        }
                        previousLabel = label.takeLast(240)
                    }
                }
                for (child in node.children.asReversed()) nodes.addLast(child)
            }
        }
        return outcome
    }

    internal const val MAX_TEXT = 16_000
    internal const val OVERLAP = 2_000
}
