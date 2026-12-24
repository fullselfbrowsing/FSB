package com.fullselfbrowsing.phone.trigger

import com.google.re2j.Pattern
import org.json.JSONObject
import java.text.DecimalFormatSymbols
import java.util.Locale
import kotlin.math.abs

internal fun interface TriggerCondition {
    fun evaluate(baseline: String, value: String): Boolean?

    companion object {
        fun parse(input: JSONObject, depth: Int = 0): TriggerCondition? {
            if (depth >= 4) return null
            val combinator = input.optString("combinator")
            if (combinator.isNotEmpty()) {
                if (combinator !in setOf("AND", "OR")) return null
                val children = input.optJSONArray("conditions") ?: return null
                if (children.length() !in 1..8) return null
                val conditions = (0 until children.length()).map {
                    parse(children.optJSONObject(it) ?: return null, depth + 1) ?: return null
                }
                return TriggerCondition { baseline, value ->
                    val results = conditions.map { it.evaluate(baseline, value) }
                    when {
                        combinator == "AND" && false in results -> false
                        combinator == "OR" && true in results -> true
                        null in results -> null
                        else -> combinator == "AND"
                    }
                }
            }
            val symbol = input.optString("decimal_separator").ifEmpty {
                DecimalFormatSymbols.getInstance(Locale.forLanguageTag(input.optString("locale", "en-US")))
                    .decimalSeparator.toString()
            }
            if (symbol !in setOf(".", ",")) return null
            val numbers = Numbers(symbol)
            return when (input.optString("kind")) {
                "changed" -> TriggerCondition { baseline, value -> value != baseline }
                "contains" -> {
                    val needle = input.opt("value") as? String ?: return null
                    if (needle.isEmpty() || needle.length > 512) return null
                    val ignoreCase = !input.optBoolean("case_sensitive")
                    TriggerCondition { _, value -> value.contains(needle, ignoreCase) }
                }
                "equals" -> {
                    val target = input.scalar("value") ?: return null
                    if (!input.optBoolean("numeric")) {
                        TriggerCondition { _, value -> value == target }
                    } else {
                        val number = numbers.parse(target) ?: return null
                        val tolerance = input.optDouble("tolerance", 0.0)
                        if (!tolerance.isFinite() || tolerance < 0) return null
                        TriggerCondition { _, value -> numbers.parse(value)?.let { abs(it - number) <= tolerance } }
                    }
                }
                "threshold" -> {
                    val target = numbers.parse(input.scalar("target") ?: return null) ?: return null
                    val operator = input.optString("operator")
                    if (operator !in setOf(">", ">=", "<", "<=")) return null
                    TriggerCondition { _, value ->
                        numbers.parse(value)?.let {
                            when (operator) {
                                ">" -> it > target
                                ">=" -> it >= target
                                "<" -> it < target
                                else -> it <= target
                            }
                        }
                    }
                }
                "delta_percent", "percent_change" -> {
                    val percent = input.optDouble("percent")
                    if (!percent.isFinite()) return null
                    TriggerCondition { baseline, value ->
                        val start = numbers.parse(baseline)?.takeUnless { it == 0.0 }
                        val current = numbers.parse(value)
                        if (start == null || current == null) null
                        else abs((current - start) / start * 100) >= abs(percent)
                    }
                }
                "regex" -> {
                    val raw = input.opt("pattern") as? String ?: return null
                    if (raw.length !in 1..256) return null
                    val pattern = runCatching { Pattern.compile(raw) }.getOrNull() ?: return null
                    TriggerCondition { _, value -> pattern.matcher(value).find() }
                }
                else -> null
            }
        }

        private fun JSONObject.scalar(name: String): String? = when (val value = opt(name)) {
            is String -> value
            is Number -> value.toString()
            else -> null
        }
    }
}

private class Numbers(private val decimal: String) {
    private val number = Regex("""[+-]?(?:\d+(?:[.,]\d+)*|[.,]\d+)""")

    fun parse(value: String): Double? {
        val token = number.find(value)?.value ?: return null
        val group = if (decimal == ".") "," else "."
        return token.replace(group, "").replace(decimal, ".").toDoubleOrNull()?.takeIf { it.isFinite() }
    }
}
