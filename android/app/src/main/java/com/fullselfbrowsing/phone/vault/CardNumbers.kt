package com.fullselfbrowsing.phone.vault

/**
 * A card's brand from the leading digits typed so far: FSB's brandOf (vault-page.js). For what the form and the scanner
 * show. What is stored is still VaultModel.detectBrand's, from the whole number.
 */
internal fun brandAsTyped(text: String): String {
    val digits = VaultModel.cardDigits(text)
    return when {
        digits.startsWith("4") -> "visa"
        Regex("^(5[1-5]|2[2-7])").containsMatchIn(digits) -> "mastercard"
        Regex("^3[47]").containsMatchIn(digits) -> "amex"
        Regex("^(6011|65|64[4-9])").containsMatchIn(digits) -> "discover"
        Regex("^3(0[0-5]|[689])").containsMatchIn(digits) -> "diners"
        digits.startsWith("35") -> "jcb"
        else -> "unknown"
    }
}

/** The most digits a card number has, so the most its field takes. */
internal const val CARD_DIGITS = 19

/** A card number as its card prints it: 4-6-5 for American Express, 4-6-4 for Diners Club, fours for the rest. */
internal fun groupedNumber(text: String): String {
    val digits = VaultModel.cardDigits(text)
    if (digits.isEmpty()) return text
    val sizes = when (brandAsTyped(digits)) {
        "amex" -> listOf(4, 6, 5)
        "diners" -> listOf(4, 6, 4)
        else -> listOf(4, 4, 4, 4)
    }
    val groups = mutableListOf<String>()
    var at = 0
    for (size in sizes) {
        if (at < digits.length) groups += digits.substring(at, minOf(at + size, digits.length))
        at += size
    }
    if (at < digits.length) groups += digits.substring(at)
    return groups.joinToString(" ")
}
