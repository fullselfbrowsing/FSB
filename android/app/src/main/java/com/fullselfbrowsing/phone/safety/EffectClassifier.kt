package com.fullselfbrowsing.phone.safety

enum class Effect {
    Send,
    Purchase,
    Delete,
    AccountChange,
    Install,
    PermissionGrant,
    Ordinary,
    Unsure,
}

object EffectClassifier {
    private val word = Regex(
        "\\b(send|pay|purchase|buy|delete|install|permission|confirm|allow|transfer|checkout|submit|continue|order|withdraw|pair)\\b",
        RegexOption.IGNORE_CASE,
    )

    fun classify(label: String?, tool: String): Effect {
        val text = label ?: ""
        if (text.contains("unsure", ignoreCase = true) || tool == "unsure") return Effect.Unsure
        if (text.contains("place order", ignoreCase = true)) return Effect.Purchase
        if (text.contains("remove account", ignoreCase = true)) return Effect.Delete
        if (tool == "install" || text.contains("install", ignoreCase = true)) return Effect.Install
        if (!word.containsMatchIn(text) && !text.contains("password", ignoreCase = true) && !text.contains("account", ignoreCase = true)) {
            return Effect.Ordinary
        }
        val lower = text.lowercase()
        return when {
            lower.contains("send") -> Effect.Send
            lower.contains("pay") || lower.contains("purchase") || lower.contains("buy") || lower.contains("checkout") -> Effect.Purchase
            lower.contains("delete") -> Effect.Delete
            lower.contains("permission") -> Effect.PermissionGrant
            // Pairing a device can share contacts and call history, or add one that controls the phone.
            Regex("\\bpair\\b").containsMatchIn(lower) -> Effect.PermissionGrant
            lower.contains("confirm") || lower.contains("allow") || lower.contains("transfer") ||
                lower.contains("submit") || lower.contains("continue") || lower.contains("order") ||
                lower.contains("withdraw") -> Effect.Unsure
            else -> Effect.AccountChange
        }
    }
}
