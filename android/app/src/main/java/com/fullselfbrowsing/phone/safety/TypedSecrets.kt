package com.fullselfbrowsing.phone.safety

class TypedSecrets {
    private val values = LinkedHashSet<String>()
    private val vaultValues = LinkedHashSet<String>()
    private val vaultNumbers = LinkedHashMap<String, Regex>()
    private val vaultStandalone = LinkedHashSet<String>()

    /**
     * Text the agent typed into a password or one-time-code field (PasswordMask.secretField), masked wherever a node
     * shows exactly it. Text typed anywhere else, a search for one, is not a secret and is not remembered: its own
     * results would read as dots (quick task 261221-5q5).
     */
    @Synchronized
    fun remember(text: String) {
        if (text.length >= 4) values.add(text)
    }

    @Synchronized
    fun contains(text: String): Boolean = text in values

    @Synchronized
    fun snapshot(): Set<String> = values.toSet()

    /**
     * A vault value to hide in snapshots and logs. A digits value is also hidden however it is spaced or dashed.
     * A standalone value (a short one, such as a CVV or a PIN) is hidden only where a text, trimmed, is exactly
     * that value, and never as part of a longer text, so a price that holds the same digits is kept.
     */
    @Synchronized
    internal fun rememberVaultValue(text: String, digits: Boolean = false, standalone: Boolean = false) {
        if (text.isEmpty()) return
        if (standalone) {
            text.trim().takeIf { it.isNotEmpty() }?.let(vaultStandalone::add)
            return
        }
        vaultValues.add(text)
        if (digits && text.all { it in '0'..'9' }) {
            vaultNumbers[text] = Regex(text.toList().joinToString("[\\s\\p{Pd}]*"))
        }
    }

    @Synchronized
    fun redactVault(text: String): String {
        if (vaultStandalone.isNotEmpty() && text.trim() in vaultStandalone) return "••••"
        var redacted = text
        for (value in vaultValues) redacted = redacted.replace(value, "••••")
        for (pattern in vaultNumbers.values) redacted = pattern.replace(redacted, "••••")
        return redacted
    }
}
