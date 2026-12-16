package com.fullselfbrowsing.phone.project

import com.fullselfbrowsing.phone.safety.MaskNode
import com.fullselfbrowsing.phone.safety.PasswordMask

/** The kind of field a vault value is typed into: a login's two, a card's number, and a card's other fields. */
internal enum class VaultField {
    Password,
    Username,
    CardNumber,
    CardExpiry,
    CardCvv,
    CardHolder,
    BillingName,
    BillingLine1,
    BillingLine2,
    BillingCity,
    BillingState,
    BillingPostalCode,
    BillingCountry,
}

/**
 * Whether a field with this label may take a vault value of this kind. LiveTree.vaultField checks the node
 * (package, window, visible, enabled, editable, not data-sensitive) and then asks this, so this is the whole
 * label decision, the one-time-code decision included.
 *
 * A one-time code is refused per kind. A login's fields, the card number, the expiry, the holder and every
 * billing field but the postal code refuse whatever PasswordMask.matchesOtp matches, as before. The CVV and
 * the postal code are themselves "codes" ("Security code", "ZIP code"), so they ignore the bare word "code"
 * and refuse only the one-time terms; a bare "Verification code" still fails, because neither label rule
 * matches it.
 */
internal fun vaultFieldAccepts(field: VaultField, label: String, isPassword: Boolean, numberClass: Boolean): Boolean {
    val oneTime = when (field) {
        VaultField.CardCvv, VaultField.BillingPostalCode -> oneTimeOnly.containsMatchIn(label)
        else -> PasswordMask.matchesOtp(MaskNode(label))
    }
    if (oneTime) return false
    return when (field) {
        VaultField.Password -> isPassword && !numberClass
        VaultField.Username -> !isPassword && loginLabel.containsMatchIn(label)
        VaultField.CardNumber -> !isPassword && cardLabel.containsMatchIn(label)
        VaultField.CardCvv -> cvvLabel.containsMatchIn(label)
        VaultField.CardExpiry -> !isPassword && expiryLabel.containsMatchIn(label)
        VaultField.CardHolder -> !isPassword && holderLabel.containsMatchIn(label) &&
            !cardLabel.containsMatchIn(label) && !cvvLabel.containsMatchIn(label)
        VaultField.BillingName,
        VaultField.BillingLine1,
        VaultField.BillingLine2,
        VaultField.BillingCity,
        VaultField.BillingState,
        VaultField.BillingPostalCode,
        VaultField.BillingCountry -> !isPassword && !cardFieldLabel(label) &&
            billingLabel.getValue(field).containsMatchIn(label)
    }
}

// The label patterns. All ignore case. The card and login patterns are LiveTree's, moved here unchanged.

private val cardLabel = Regex("card[\\s_-]*(?:number|no\\b)|\\bcc[\\s_-]*number", RegexOption.IGNORE_CASE)
private val loginLabel = Regex("user[\\s_-]*(?:name|id)|e[\\s_-]*mail|account|login", RegexOption.IGNORE_CASE)

/** PasswordMask's one-time terms without the bare word "code" and without "verification code". */
private val oneTimeOnly = Regex("otp|one[\\s_-]*time|\\bsms\\b|2fa|authenticator|passcode|\\bpin\\b", RegexOption.IGNORE_CASE)

/** No bare "verification": "Card verification code" is a CVV label, a bare "Verification code" is not. */
private val cvvLabel = Regex("cvv|cvc|csc|security[\\s_-]*code|card[\\s_-]*(?:code|verification)", RegexOption.IGNORE_CASE)
private val expiryLabel = Regex("exp|expiry|expiration|valid[\\s_-]*thru|mm[\\s/_-]*yy", RegexOption.IGNORE_CASE)
private val holderLabel = Regex("holder|name on card|card[\\s_-]*name|name", RegexOption.IGNORE_CASE)

private val billingLabel: Map<VaultField, Regex> = mapOf(
    VaultField.BillingName to Regex("name", RegexOption.IGNORE_CASE),
    VaultField.BillingLine1 to Regex("address|street|line[\\s_-]*1", RegexOption.IGNORE_CASE),
    VaultField.BillingLine2 to Regex("line[\\s_-]*2|apt|suite|unit|address[\\s_-]*2", RegexOption.IGNORE_CASE),
    VaultField.BillingCity to Regex("city|town", RegexOption.IGNORE_CASE),
    VaultField.BillingState to Regex("state|province|region|county", RegexOption.IGNORE_CASE),
    VaultField.BillingPostalCode to Regex("zip|postal|post[\\s_-]*code", RegexOption.IGNORE_CASE),
    VaultField.BillingCountry to Regex("country", RegexOption.IGNORE_CASE),
)

/** A label of the card itself: its number, its CVV or its expiry. A billing value never goes there. */
private fun cardFieldLabel(label: String): Boolean =
    cardLabel.containsMatchIn(label) || cvvLabel.containsMatchIn(label) || expiryLabel.containsMatchIn(label)
