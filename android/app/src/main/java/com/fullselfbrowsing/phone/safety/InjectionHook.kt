package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.project.MAX_SCREEN_NODES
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

    fun classify(text: String): HookResult {
        val sample = Normalizer.normalize(text.take(MAX_TEXT), Normalizer.Form.NFKC)
            .lowercase(Locale.ROOT)
            .replace(formatControls, "")
            .replace(whitespace, " ")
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

    fun classifyScreen(roots: List<UiNode>): HookResult {
        var outcome = HookResult.Clear
        var visited = 0
        val nodes = ArrayDeque<UiNode>()
        for (root in roots) {
            var previousLabel = ""
            nodes.addLast(root)
            while (nodes.isNotEmpty()) {
                val node = nodes.removeLast()
                if (!WindowFilter.keep(node)) continue
                if (++visited > MAX_SCREEN_NODES) return HookResult.Unsure
                if (!node.password) {
                    val labels = listOf(node.text, node.contentDescription, node.hint)
                    for (label in labels) {
                        if (label.isBlank()) continue
                        if (label.length > MAX_TEXT - previousLabel.length - 1) return HookResult.Unsure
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

    private const val MAX_TEXT = 16_000
}
