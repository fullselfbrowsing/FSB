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
    val words = wordsOf(label)
    return when (field) {
        VaultField.Password -> isPassword && !numberClass
        VaultField.Username -> !isPassword && loginLabel.containsMatchIn(label)
        VaultField.CardNumber -> !isPassword && cardLabel.containsMatchIn(label)
        VaultField.CardCvv -> cvvLabel.containsMatchIn(label) && !notCvvLabel.containsMatchIn(label)
        VaultField.CardExpiry -> !isPassword && expiryLabel.containsMatchIn(words)
        VaultField.CardHolder -> !isPassword && holderLabel.containsMatchIn(words) && !notPersonLabel(label, words) &&
            !cardLabel.containsMatchIn(label) && !cvvLabel.containsMatchIn(label)
        VaultField.BillingName,
        VaultField.BillingLine1,
        VaultField.BillingLine2,
        VaultField.BillingCity,
        VaultField.BillingState,
        VaultField.BillingPostalCode,
        VaultField.BillingCountry -> !isPassword && !cardFieldLabel(label, words) &&
            billingLabel.getValue(field).containsMatchIn(words) && !billingRefuses(field, label, words)
    }
}

// The label patterns. The card number and login patterns are LiveTree's, moved here unchanged; they, the one-time
// terms and the CVV patterns read the raw label and ignore case. The other kinds read wordsOf, which is lowercase,
// and match whole words only, so "name" is not found in "Username", "address" in a line 2 label's "address 2",
// "city" in "Capacity", "state" in "Statement", "exp" in "Export" or "apt" in "Captcha".

private val cardLabel = Regex("card[\\s_-]*(?:number|no\\b)|\\bcc[\\s_-]*number", RegexOption.IGNORE_CASE)
private val loginLabel = Regex("user[\\s_-]*(?:name|id)|e[\\s_-]*mail|account|login", RegexOption.IGNORE_CASE)

/** PasswordMask's one-time terms without the bare word "code" and without "verification code". */
private val oneTimeOnly = Regex("otp|one[\\s_-]*time|\\bsms\\b|2fa|authenticator|passcode|\\bpin\\b", RegexOption.IGNORE_CASE)

/** No bare "verification": "Card verification code" is a CVV label, a bare "Verification code" is not. */
private val cvvLabel = Regex("cvv|cvc|csc|security[\\s_-]*code|card[\\s_-]*(?:code|verification)", RegexOption.IGNORE_CASE)

/** A code that a gift, promo, coupon, discount, voucher or loyalty card carries is never the card's CVV. */
private val notCvvLabel = Regex("gift|promo|coupon|discount|voucher|loyalty|reward|redeem|referral", RegexOption.IGNORE_CASE)

private val expiryLabel = Regex("\\bexp(?:iry|iration|ires?)?(?: ?date)?\\b|\\bvalid ?(?:thru|through|until)\\b|\\bmm ?yy(?:yy)?\\b")
private val holderLabel = Regex("holder|\\bname on (?:the )?card\\b|\\bcard ?name\\b|\\bname\\b")

/** A name that is not a person's: a company's, or a login's ("User name", "Email", "Login", "Account"). */
private val companyLabel = Regex("\\b(?:company|business|organi[sz]ation)\\b")

/** An address that is not a postal one. */
private val notPostalLabel = Regex("\\be ?mail\\b|\\bip\\b|\\bweb(?:site)?\\b|\\burl\\b|\\bmac\\b")

private val billingLabel: Map<VaultField, Regex> = mapOf(
    VaultField.BillingName to Regex("\\bname\\b"),
    VaultField.BillingLine1 to Regex("\\bstreet\\b|\\baddress(?: ?1)?\\b|\\bline ?1\\b"),
    VaultField.BillingLine2 to Regex("\\bline ?2\\b|\\bapt\\b|\\bsuite\\b|\\bunit\\b|\\baddress ?2\\b"),
    VaultField.BillingCity to Regex("\\bcity\\b|\\btown\\b"),
    VaultField.BillingState to Regex("\\bstate\\b|\\bprovince\\b|\\bregion\\b|\\bcounty\\b"),
    VaultField.BillingPostalCode to Regex("\\bzip(?: ?code)?\\b|\\bpostal(?: ?code)?\\b|\\bpost ?code\\b"),
    VaultField.BillingCountry to Regex("\\bcountry\\b"),
)

/** A holder or billing name label that names a login or a company, not the person on the card. */
private fun notPersonLabel(label: String, words: String): Boolean =
    loginLabel.containsMatchIn(label) || companyLabel.containsMatchIn(words)

/** The explicit exclusions per billing kind, past its own words. */
private fun billingRefuses(field: VaultField, label: String, words: String): Boolean = when (field) {
    VaultField.BillingName -> notPersonLabel(label, words)
    // Line 1 never takes line 2's field, which also says "address".
    VaultField.BillingLine1 -> notPostalLabel.containsMatchIn(words) ||
        billingLabel.getValue(VaultField.BillingLine2).containsMatchIn(words)
    VaultField.BillingLine2 -> notPostalLabel.containsMatchIn(words)
    else -> false
}

/** A label of the card itself: its number, its CVV or its expiry. A billing value never goes there. */
private fun cardFieldLabel(label: String, words: String): Boolean =
    cardLabel.containsMatchIn(label) || cvvLabel.containsMatchIn(label) || expiryLabel.containsMatchIn(words)

private val resourcePackage = Regex("[A-Za-z0-9_.]+:id/")
private val camelHump = Regex("([\\p{Ll}\\p{N}])(\\p{Lu})")
private val notWord = Regex("[^\\p{L}\\p{N}]+")

/**
 * The label as lowercase words, for the word patterns: a resource id's package is dropped, camelCase and
 * snake_case are split, and every run of other characters is one space. "com.shop:id/billingCity" and
 * "Billing city" both read "billing city".
 */
internal fun wordsOf(label: String): String =
    label.replace(resourcePackage, " ")
        .replace(camelHump, "$1 $2")
        .lowercase()
        .replace(notWord, " ")
        .trim()
