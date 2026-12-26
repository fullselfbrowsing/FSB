package com.fullselfbrowsing.phone.project

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every case runs vaultFieldAccepts, the one label rule LiveTree.vaultField asks after its node checks. */
class VaultFieldRulesTest {
    private fun accepts(field: VaultField, label: String, isPassword: Boolean = false, numberClass: Boolean = false) =
        vaultFieldAccepts(field, label, isPassword, numberClass)

    private fun assertAccepts(field: VaultField, vararg labels: String, isPassword: Boolean = false) {
        for (label in labels) assertTrue("$field should take \"$label\"", accepts(field, label, isPassword))
    }

    private fun assertRefuses(field: VaultField, vararg labels: String, isPassword: Boolean = false) {
        for (label in labels) assertFalse("$field should refuse \"$label\"", accepts(field, label, isPassword))
    }

    private val billing = listOf(
        VaultField.BillingName, VaultField.BillingLine1, VaultField.BillingLine2, VaultField.BillingCity,
        VaultField.BillingState, VaultField.BillingPostalCode, VaultField.BillingCountry,
    )

    @Test
    fun theCvvTakesItsOwnCodeLabelsAndNoOneTimeCode() {
        assertAccepts(VaultField.CardCvv, "Security code", "CVV", "CVC", "Card verification code", "csc")
        // A masked CVV field is a CVV field too.
        assertAccepts(VaultField.CardCvv, "Security code", "CVV", isPassword = true)
        assertRefuses(
            VaultField.CardCvv,
            "SMS code", "Verification code", "One-time code", "Authenticator code", "2FA code", "Message",
        )
        assertRefuses(VaultField.CardCvv, "One-time code", "Verification code", isPassword = true)
        assertRefuses(VaultField.CardCvv, "CVV sent by SMS", "Card security code (OTP)", "PIN")
    }

    @Test
    fun thePostalCodeTakesZipAndPostalCodeLabelsAndNoOneTimeCode() {
        assertAccepts(VaultField.BillingPostalCode, "ZIP code", "Postal code", "Postcode", "Billing ZIP")
        assertRefuses(VaultField.BillingPostalCode, "SMS code", "Verification code", "One-time code", "2FA code")
        assertRefuses(VaultField.BillingPostalCode, "ZIP code", isPassword = true)
    }

    @Test
    fun theExpiryHolderAndBillingKindsKeepToTheirOwnLabels() {
        assertAccepts(VaultField.CardExpiry, "MM/YY", "Expiration date", "Expiry", "Valid thru", "exp_date")
        assertRefuses(VaultField.CardExpiry, "Card number", "Name on card")
        assertRefuses(VaultField.CardExpiry, "MM/YY", isPassword = true)

        assertAccepts(VaultField.CardHolder, "Name on card", "Cardholder name", "Card name", "Full name")
        assertRefuses(VaultField.CardHolder, "CVV", "Card number", "Verification code", "SMS code", "Email")
        assertRefuses(VaultField.CardHolder, "Name on card", isPassword = true)

        // A billing value never lands in one of the card's own fields.
        for (field in billing) {
            assertRefuses(field, "Card number", "CVV", "Security code", "MM/YY", "Expiration date")
        }
        // Holder and every billing kind refuse one-time codes.
        for (field in billing + VaultField.CardHolder) assertRefuses(field, "Verification code", "SMS code")
        // Every billing kind but the postal code refuses the bare word "code" too, as before.
        for (field in billing - VaultField.BillingPostalCode) assertRefuses(field, "Code")

        assertAccepts(VaultField.BillingName, "Billing name", "Full name")
        assertAccepts(VaultField.BillingLine1, "Street address", "Address line 1", "Address")
        assertAccepts(VaultField.BillingLine2, "Address line 2", "Apt, suite, unit")
        assertAccepts(VaultField.BillingCity, "City", "Town")
        assertAccepts(VaultField.BillingState, "State", "Province", "Region", "County")
        assertAccepts(VaultField.BillingCountry, "Country")
        assertRefuses(VaultField.BillingCity, "Country", "Street address")
        assertRefuses(VaultField.BillingCountry, "City")
        for (field in billing) assertRefuses(field, "Message", "Search")
        assertRefuses(VaultField.BillingCity, "City", isPassword = true)
    }

    @Test
    fun theHolderAndBillingNameNeverTakeALoginOrACompanyName() {
        for (field in listOf(VaultField.CardHolder, VaultField.BillingName)) {
            assertRefuses(field, "Username", "User name", "Email", "Login", "userName", "user_name", "Email name",
                "Login name", "Account name", "Company name", "Business name")
        }
        assertAccepts(VaultField.CardHolder, "Cardholder name", "card_holder_name", "nameOnCard", "Name on the card")
        assertAccepts(VaultField.BillingName, "billing_name", "billingName", "First name")
    }

    @Test
    fun billingAddressLinesNeverTakeAnEmailOrAnotherKindOfAddress() {
        for (field in listOf(VaultField.BillingLine1, VaultField.BillingLine2)) {
            assertRefuses(field, "Email address", "Email address 2", "E-mail address", "emailAddress", "email_address",
                "IP address", "Website address")
        }
        // Line 1 never takes line 2's field.
        assertRefuses(VaultField.BillingLine1, "Address line 2", "Address 2", "addressLine2")
        assertAccepts(VaultField.BillingLine1, "address_line_1", "addressLine1", "Address 1", "billing_street")
        assertRefuses(VaultField.BillingLine2, "Captcha", "Community", "Address", "Street address")
        assertAccepts(VaultField.BillingLine2, "address_line_2", "addressLine2", "Suite", "Unit number")
    }

    @Test
    fun theWordKindsMatchWholeWordsOnly() {
        assertRefuses(VaultField.BillingCity, "Capacity", "Ethnicity", "Velocity")
        assertAccepts(VaultField.BillingCity, "billing_city", "billingCity", "com.example.shop:id/city")
        assertRefuses(VaultField.BillingState, "Statement descriptor", "Estate agent")
        assertAccepts(VaultField.BillingState, "state_province", "State/Province")
        assertRefuses(VaultField.CardExpiry, "Express delivery notes", "Export", "Experience", "Expense code")
        assertAccepts(VaultField.CardExpiry, "expDate", "expirationdate", "expiry_date", "Expires", "MM / YYYY", "Valid through")
        assertAccepts(VaultField.BillingPostalCode, "zipcode", "postalCode", "ZIP/Postal code")
        assertRefuses(VaultField.BillingPostalCode, "Unzip folder", "Postage")
        assertAccepts(VaultField.BillingCountry, "countryCode", "Country/Region")
        // A resource id's package says nothing about the field.
        assertRefuses(VaultField.BillingCity, "com.city.shop:id/promo")
        assertEquals("billing city", wordsOf("com.example.shop:id/billingCity"))
        assertEquals("address line 1", wordsOf("Address_line-1"))
    }

    @Test
    fun theCvvNeverTakesAGiftPromoCouponOrDiscountCode() {
        assertRefuses(VaultField.CardCvv, "Gift card code", "Promo code", "Coupon code", "Discount code",
            "Loyalty card code", "Promo card code", "Coupon card code", "Discount card code", "Voucher card code",
            "Gift card security code")
        assertRefuses(VaultField.CardCvv, "Gift card code", isPassword = true)
        // A billing value never lands there either: it reads as one of the card's own fields.
        for (field in billing) assertRefuses(field, "Gift card code")
        assertAccepts(VaultField.CardCvv, "Security code", "CVV", "CVC", "Card verification code", "csc", "CVV2", "card_cvv")
    }

    @Test
    fun loginAndCardNumberFieldsKeepTodaysRule() {
        // Accepting cases are unchanged.
        assertAccepts(VaultField.Password, "Password", isPassword = true)
        assertAccepts(VaultField.Username, "Username", "Email", "Account", "Login")
        assertAccepts(VaultField.CardNumber, "Card number", "cc-number", "Card no")
        // A password needs a masked field that is not a number field.
        assertRefuses(VaultField.Password, "Password")
        assertFalse(accepts(VaultField.Password, "Password", isPassword = true, numberClass = true))
        // One-time codes are refused as PasswordMask refuses them, the bare word "code" included.
        assertRefuses(VaultField.Password, "One-time code", "Verification code", "PIN", "Passcode", isPassword = true)
        assertRefuses(VaultField.Username, "SMS code", "Code", "Verification code")
        assertRefuses(VaultField.Username, "Username", isPassword = true)
        assertRefuses(VaultField.CardNumber, "Card number code", "Security code", "CVV")
        assertRefuses(VaultField.CardNumber, "Card number", isPassword = true)
        // Substring matches, as before: these rules did not move to whole words.
        assertAccepts(VaultField.Username, "username", "user_id", "e-mail", "emailAddress", "accountName", "loginField")
        assertAccepts(VaultField.CardNumber, "cardnumber", "card_number", "ccNumber", "creditCardNumber", "Card no.")
        assertRefuses(VaultField.Username, "Full name", "Name on card")
        assertRefuses(VaultField.CardNumber, "Card name", "Number")
    }

    @Test
    fun liveTreeRunsThisRuleAndNoOtherLabelCheck() {
        val source = java.io.File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/project/LiveTree.kt",
        ).readText()
        val body = source.substringAfter("fun vaultField(").substringBefore("performAction")
        assertTrue(body.contains("vaultFieldAccepts("))
        assertFalse(body.contains("matchesOtp"))
        assertFalse(body.contains("containsMatchIn"))
        // The field kinds live beside the rule, not in LiveTree.
        assertFalse(source.contains("enum class VaultField"))
    }
}
