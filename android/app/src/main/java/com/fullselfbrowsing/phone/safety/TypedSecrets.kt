package com.fullselfbrowsing.phone.safety

class TypedSecrets {
    private val values = LinkedHashSet<String>()
    private val vaultValues = LinkedHashSet<String>()
    private val vaultNumbers = LinkedHashMap<String, Regex>()
    private val vaultStandalone = LinkedHashSet<String>()
    private val vaultWords = LinkedHashMap<String, Regex>()

    /**
     * What stands between the parts of a decoded address: around its path, its query's names and values and its
     * anchor, a plus for a space, and around a value written as data. A dot is none: 123.50 is a price.
     */
    private val addressBreaks = Regex("[/?&=#;:,+\\s\"'()\\[\\]{}]")
    private val betweenDigits = Regex("(?<=\\d)[^\\p{L}\\p{N}]+(?=\\d)")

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
        // In an address a name is written "alice-smith" or "alice.smith", so its words are looked for as words.
        WebAddress.plain(text).takeIf { it.isNotEmpty() }?.let { words ->
            vaultWords[text] = Regex("(?<![\\p{L}\\p{N}])" + Regex.escape(words) + "(?![\\p{L}\\p{N}])", RegexOption.IGNORE_CASE)
        }
        if (digits && text.all { it in '0'..'9' }) {
            vaultNumbers[text] = Regex(text.toList().joinToString("[\\s\\p{Pd}]*"))
        }
    }

    /**
     * Whether an address holds a vault value. [forms] is the address as written and after each round of decoding
     * (WebAddress.forms). A value counts in any case, and as its words with anything between them, as in
     * "alice-smith" and "Alice+Smith"; a card number with anything between its digits. [redactVault] sees none of
     * those but the value as saved. A value of under four characters counts as a whole word only, and a standalone
     * one such as a CVV only as a whole part of the address, so a page number that holds its digits does not.
     */
    @Synchronized
    fun inAddress(forms: List<String>): Boolean {
        if (vaultValues.isEmpty() && vaultStandalone.isEmpty()) return false
        // An escape that is no UTF-8 is a letter in an older encoding, and could be any letter of a value.
        val foreign = vaultValues.any { value -> value.any { it > '~' } }
        return forms.any { text ->
            val parts = text.split(addressBreaks)
            val words = WebAddress.plain(text)
            val digits = betweenDigits.replace(text, "")
            foreign && '\uFFFD' in text ||
                vaultValues.any { it.length >= 4 && text.contains(it, ignoreCase = true) } ||
                vaultWords.values.any { it.containsMatchIn(words) } ||
                vaultNumbers.keys.any { it in digits } ||
                vaultStandalone.any { it in parts }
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
