package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.shell.VaultCopy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.YearMonth

/**
 * The Vault tab's form rules, ported from FSB's saveLoginModal and saveCardModal (vault-page.js at 83b9b3ba, 1837
 * and 2033): each check, its sentence and its order, and what a new entry and an edit send. The phone's one
 * difference is the app: a new login or card needs one, and an edit keeps the apps it has.
 */
class VaultEntryRulesTest {
    private val today = YearMonth.of(2026, 12)

    @Before fun noStore() = AppAccess.use(null)

    @After fun clear() = AppAccess.use(null)

    private fun login(app: String = APP, title: String = "", username: String = "ada", password: String = "pw",
        notes: String = "", label: String? = null, draft: EntryDraft? = null) =
        VaultEntryRules.loginForm(app, title, username, password, notes, label, draft)

    private fun card(app: String = SHOP, nickname: String = "", holder: String = "Ada Lovelace",
        number: String = "4111 1111 1111 1111", month: String = "08", year: String = "2029", cvv: String = "",
        billingName: String = "", line1: String = "", line2: String = "", city: String = "", state: String = "",
        postal: String = "", country: String = "", draft: EntryDraft? = null) =
        VaultEntryRules.cardForm(app, nickname, holder, number, month, year, cvv, billingName, line1, line2, city, state,
            postal, country, draft, today)

    private fun <T> ok(check: FormCheck<T>): T = (check as FormCheck.Ok<T>).value

    private fun refused(check: FormCheck<*>): String = (check as FormCheck.Refused).message

    private fun loginDraft(apps: List<String> = listOf(APP)) = EntryDraft(id = "id", kind = VaultKind.Login, apps = apps,
        title = "Mail", username = "ada", notes = "first", groupId = "g", modified = 1000L)

    private fun cardDraft(apps: List<String> = listOf(SHOP), holder: String = "Ada Lovelace", month: String = "08",
        year: String = "2029") = EntryDraft(id = "id", kind = VaultKind.Card, apps = apps, title = "Everyday", username = "",
        notes = "", groupId = "g", nickname = "Everyday", holder = holder, expiryMonth = month, expiryYear = year,
        billingName = "Ada L", addressLine1 = "1 Main Street", city = "Springfield", country = "US", last4 = "1111",
        hasCvv = true, modified = 1000L)

    @Test fun aNewLoginNeedsAnAllowedAppFirst() {
        for (app in listOf("", " ", "not a package", "com.fullselfbrowsing.phone")) {
            assertEquals(app, VaultCopy.CHOOSE_APP, refused(login(app = app)))
            // The app comes before the content, as FSB's website does.
            assertEquals(app, VaultCopy.CHOOSE_APP, refused(login(app = app, username = "", password = "")))
        }
        assertEquals(APP, ok(login()).app)
        // Quick task 261216-pn4 (A-01): a banking app can hold a saved login.
        assertEquals("com.example.bank", ok(login(app = "com.example.bank")).app)
    }

    @Test fun anEditKeepsItsAppsAndAddsAPickedOne() {
        // An imported login that never had an app can be edited without one, and keeps its "No app" chip.
        assertNull(ok(login(app = "", draft = loginDraft(emptyList()))).app)
        assertNull(ok(login(app = "", draft = loginDraft())).app)
        assertEquals("com.example.other", ok(login(app = "com.example.other", draft = loginDraft())).app)
        assertEquals("com.example.bank", ok(login(app = "com.example.bank", draft = loginDraft())).app)
        assertEquals(VaultCopy.CHOOSE_APP, refused(login(app = "not a package", draft = loginDraft())))
    }

    @Test fun aNewLoginNeedsAPasswordOrAUsername() {
        assertEquals(VaultCopy.ENTER_SOMETHING, refused(login(username = "", password = "")))
        assertEquals(VaultCopy.ENTER_SOMETHING, refused(login(username = "   ", password = "")))
        // A username alone is enough, as in FSB, and so is a password alone.
        val alone = ok(login(password = ""))
        assertEquals("ada", alone.username)
        assertNull(alone.password)
        assertEquals("", ok(login(username = "")).username)
        // An edit needs neither: both blank keep what is saved.
        val edit = ok(login(username = "ada", password = "", draft = loginDraft()))
        assertNull(edit.username)
        assertNull(edit.password)
    }

    @Test fun theUsernameIsTrimmedAndThePasswordIsNot() {
        val input = ok(login(username = "  ada  ", password = " pw "))
        assertEquals("ada", input.username)
        assertEquals(" pw ", input.password)
    }

    @Test fun aNewLoginSendsOnlyWhatWasGivenAndItsTitleFallsBackToTheAppName() {
        val bare = ok(login())
        assertNull(bare.title)
        assertNull(bare.notes)
        assertEquals("pw", bare.password)
        assertEquals("Mail app", ok(login(label = "Mail app")).title)
        assertEquals("Mail app", ok(login(title = "  ", label = " Mail app ")).title)
        assertEquals("Work mail", ok(login(title = "Work mail", label = "Mail app")).title)
        assertEquals("line one\nline two", ok(login(notes = "line one\nline two")).notes)
    }

    @Test fun anEditSendsOnlyWhatChangedSoAnEmptyFieldClearsIt() {
        val draft = loginDraft()
        val same = ok(login(app = "", title = "Mail", username = "ada", password = "", notes = "first", draft = draft))
        assertEquals(LoginInput(), same)
        val changed = ok(login(app = "", title = "", username = "bob", password = "new", notes = "", draft = draft))
        assertEquals("", changed.title)
        assertEquals("bob", changed.username)
        assertEquals("new", changed.password)
        assertEquals("", changed.notes)
    }

    @Test fun theWritersLimitsAreNotSaved() {
        assertEquals(VaultCopy.NOT_SAVED, refused(login(username = "a".repeat(321))))
        assertTrue(login(username = "a".repeat(320)) is FormCheck.Ok)
        assertEquals(VaultCopy.NOT_SAVED, refused(login(password = "p".repeat(513))))
        assertTrue(login(password = "p".repeat(512)) is FormCheck.Ok)
        assertEquals(VaultCopy.NOT_SAVED, refused(login(password = "p\nw")))
        assertEquals(VaultCopy.NOT_SAVED, refused(login(title = "a\u0007b")))
        assertEquals(VaultCopy.NOT_SAVED, refused(login(title = "t".repeat(201))))
        assertEquals(VaultCopy.NOT_SAVED, refused(card(holder = "Ada\nLovelace")))
        assertEquals(VaultCopy.NOT_SAVED, refused(card(city = "c".repeat(201))))
    }

    @Test fun aTitleClearedOnEditTakesTheAppsNameAsANewLoginsDoes() {
        val cleared = ok(login(app = "", title = "", username = "ada", password = "", notes = "first", label = "Mail",
            draft = loginDraft()))
        assertEquals("Mail", cleared.title)
        // A label with a control character in it is cleaned, not refused.
        assertEquals("Mail", ok(login(app = "", title = "", username = "ada", password = "", notes = "first",
            label = " Ma\u0007il ", draft = loginDraft())).title)
        // No name to hand: "" lets the writer fall back, as before.
        assertEquals("", ok(login(app = "", title = "", username = "ada", password = "", notes = "first", draft = loginDraft())).title)
        // A title left as it was is not sent, label or not.
        assertEquals(null, ok(login(app = "", title = "Mail", username = "ada", password = "", notes = "first", label = "Other",
            draft = loginDraft())).title)
        // The form passes the picked app's name, or the first kept app's.
        val forms = java.io.File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt").readText()
        assertTrue(forms.contains("val label = appLabel.ifEmpty { null } ?: draft?.apps?.firstNotNullOfOrNull { keptLabels[it] }"))
        assertTrue(forms.contains("VaultEntryRules.loginForm(app, title, username, password, notes, label, draft)"))
    }

    @Test fun anEditChecksThePhonesCapsOnlyOnTheFieldsItChanges() {
        // An imported login whose title is longer than the phone's cap and whose username holds a tab.
        val long = "t".repeat(300)
        val imported = loginDraft().copy(title = long, username = "ada\tl")
        val pwOnly = ok(login(app = "", title = long, username = "ada\tl", password = "new", notes = "first", draft = imported))
        assertEquals("new", pwOnly.password)
        assertEquals(null, pwOnly.title)
        assertEquals(null, pwOnly.username)
        // What the owner changes is still held to the caps.
        assertEquals(VaultCopy.NOT_SAVED, refused(login(app = "", title = "a\u0007b", username = "ada\tl", password = "",
            notes = "first", draft = imported)))
        assertEquals(VaultCopy.NOT_SAVED, refused(login(app = "", title = long, username = "u".repeat(321), password = "",
            notes = "first", draft = imported)))
        assertEquals(VaultCopy.NOT_SAVED, refused(login(app = "", title = long, username = "ada\tl", password = "p\nw",
            notes = "first", draft = imported)))

        // An imported card whose address line holds a newline, as KeePassXC writes one, and whose nickname is long.
        val card = cardDraft().copy(addressLine1 = "1 Main Street\nApt 2", nickname = long, title = long)
        val expiryOnly = ok(card(app = "", nickname = long, number = "", month = "09", year = "2030", billingName = "Ada L",
            line1 = "1 Main Street\nApt 2", city = "Springfield", country = "US", draft = card))
        assertEquals("09", expiryOnly.expiryMonth)
        assertEquals(null, expiryOnly.addressLine1)
        assertEquals(null, expiryOnly.nickname)
        // A changed line is held to the caps.
        assertEquals(VaultCopy.NOT_SAVED, refused(card(app = "", nickname = long, number = "", billingName = "Ada L",
            line1 = "1 Main\nStreet", city = "Springfield", country = "US", draft = card)))
        assertEquals(VaultCopy.NOT_SAVED, refused(card(app = "", nickname = "n".repeat(201), number = "", billingName = "Ada L",
            line1 = "1 Main Street\nApt 2", city = "Springfield", country = "US", draft = card)))
    }

    @Test fun aMonthPickedAndTakenBackLeavesACardWithNoExpiryAsItWas() {
        val noExpiry = cardDraft(month = "", year = "")
        // A stray month on its own asks for the rest of an expiry.
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(app = "", nickname = "Everyday", number = "", month = "03", year = "",
            billingName = "Ada L", line1 = "1 Main Street", city = "Springfield", country = "US", draft = noExpiry)))
        // Back to the empty choice: the edit saves, and sends no expiry.
        val back = ok(card(app = "", nickname = "Everyday", number = "", month = "", year = "", billingName = "Ada L",
            line1 = "1 Main Street", city = "Springfield", country = "US", draft = noExpiry))
        assertEquals(null, back.expiryMonth)
        assertEquals(null, back.expiryYear)
        // The form offers that empty choice, FSB's "Month".
        val forms = java.io.File(System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt").readText()
        val select = forms.substringAfter("private fun MonthSelect(").substringBefore("\n}\n")
        assertTrue(select.contains("DropdownMenuItem(text = { Text(VaultCopy.MONTH_PLACEHOLDER) }, onClick = { open = false; select(\"\") })"))
        assertTrue(select.indexOf("select(\"\")") < select.indexOf("for (number in 1..12)"))
    }

    @Test fun aNewCardNeedsAnAppItsNumberExpiryAndHolderInFsbsOrder() {
        for (app in listOf("", "not a package", "com.fullselfbrowsing.phone")) {
            assertEquals(app, VaultCopy.CHOOSE_APP, refused(card(app = app)))
        }
        assertTrue(card(app = "com.example.wallet") is FormCheck.Ok)
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(number = "")))
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(holder = " ")))
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(month = "")))
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(year = "")))
        // cardRequired, then the Luhn check, then the expiry, then the code.
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(holder = "", number = "4111111111111112", year = "2020", cvv = "1")))
        assertEquals(VaultCopy.BAD_CARD_NUMBER, refused(card(number = "4111111111111112", year = "2020", cvv = "1")))
        assertEquals(VaultCopy.BAD_CARD_NUMBER, refused(card(number = "4111")))
        assertEquals(VaultCopy.BAD_EXPIRY, refused(card(year = "2020", cvv = "1")))
        assertEquals(VaultCopy.BAD_EXPIRY, refused(card(month = "11", year = "2026")))
        assertEquals(VaultCopy.BAD_EXPIRY, refused(card(month = "13", year = "2030")))
        assertEquals(VaultCopy.BAD_CVV, refused(card(cvv = "12")))
        assertEquals(VaultCopy.BAD_CVV, refused(card(cvv = "12345")))
        assertEquals(VaultCopy.BAD_CVV, refused(card(cvv = "12a")))
        assertTrue(card(month = "12", year = "2026") is FormCheck.Ok)
        assertTrue(card(year = "29", cvv = "1234") is FormCheck.Ok)
    }

    @Test fun aNewCardSendsEachTextFieldOnlyWhenGiven() {
        val bare = ok(card())
        assertEquals("4111 1111 1111 1111", bare.cardNumber)
        assertEquals("08", bare.expiryMonth)
        assertEquals("2029", bare.expiryYear)
        assertEquals("Ada Lovelace", bare.cardholderName)
        assertEquals(SHOP, bare.app)
        for (value in listOf(bare.nickname, bare.cvv, bare.billingName, bare.addressLine1, bare.addressLine2, bare.city,
            bare.stateRegion, bare.postalCode, bare.country, bare.pin)) assertNull(value)
        val full = ok(card(nickname = " Daily ", cvv = " 123 ", billingName = "Ada L", line1 = "1 Main", line2 = "Flat 2",
            city = "Springfield", state = "IL", postal = "62701", country = "US"))
        assertEquals("Daily", full.nickname)
        assertEquals("123", full.cvv)
        assertEquals(listOf("Ada L", "1 Main", "Flat 2", "Springfield", "IL", "62701", "US"),
            listOf(full.billingName, full.addressLine1, full.addressLine2, full.city, full.stateRegion, full.postalCode, full.country))
    }

    @Test fun aCardEditCannotClearAHolderOrExpiryItHasButAnImportedOneCanGoWithout() {
        // A draft with a holder needs one.
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(holder = "", number = "", draft = cardDraft())))
        // A draft without one passes with a blank holder.
        val noHolder = ok(card(holder = "", number = "", draft = cardDraft(holder = "")))
        assertNull(noHolder.cardholderName)
        // A card with an expiry keeps needing one.
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(month = "", year = "", number = "", draft = cardDraft())))
        // An imported card with no expiry is edited without one; typing one makes it needed and checked.
        val bare = cardDraft(month = "", year = "")
        val noExpiry = ok(card(month = "", year = "", number = "", draft = bare))
        assertNull(noExpiry.expiryMonth)
        assertNull(noExpiry.expiryYear)
        assertEquals(VaultCopy.CARD_REQUIRED, refused(card(month = "05", year = "", number = "", draft = bare)))
        assertEquals(VaultCopy.BAD_EXPIRY, refused(card(month = "05", year = "2025", number = "", draft = bare)))
        val typed = ok(card(month = "05", year = "2030", number = "", draft = bare))
        assertEquals("05", typed.expiryMonth)
        assertEquals("2030", typed.expiryYear)
        // An edit of an entry with no app passes without one.
        assertNull(ok(card(app = "", number = "", draft = cardDraft(apps = emptyList()))).app)
    }

    @Test fun anExpiredCardWhoseExpiryIsUnchangedCanHaveItsBillingEdited() {
        val expired = cardDraft(month = "03", year = "2024")
        val input = ok(card(app = "", month = "03", year = "2024", number = "", billingName = "New name", line1 = "1 Main Street",
            city = "Springfield", country = "US", draft = expired))
        assertEquals("New name", input.billingName)
        assertNull(input.expiryMonth)
        assertNull(input.expiryYear)
        // Changing it makes it checked again.
        assertEquals(VaultCopy.BAD_EXPIRY, refused(card(app = "", month = "04", year = "2024", number = "", draft = expired)))
    }

    @Test fun aCardEditSendsWhatChangedAndKeepsABlankNumberAndCode() {
        val draft = cardDraft()
        val same = ok(card(app = "", nickname = "Everyday", number = "", cvv = "", billingName = "Ada L", line1 = "1 Main Street",
            city = "Springfield", country = "US", draft = draft))
        assertEquals(CardInput(), same)
        // A blanked billing field is "" on edit, so the writer clears it.
        val blanked = ok(card(app = "", nickname = "Everyday", number = "", billingName = "Ada L", line1 = "",
            city = "Springfield", country = "US", draft = draft))
        assertEquals("", blanked.addressLine1)
        assertNull(blanked.cardNumber)
        assertNull(blanked.cvv)
        assertNull(blanked.city)
        val typed = ok(card(app = "", nickname = "", number = "4242 4242 4242 4242", cvv = "321", billingName = "Ada L",
            line1 = "1 Main Street", city = "Springfield", country = "US", month = "09", year = "2031", draft = draft))
        assertEquals("", typed.nickname)
        assertEquals("4242 4242 4242 4242", typed.cardNumber)
        assertEquals("321", typed.cvv)
        assertEquals("09", typed.expiryMonth)
        assertEquals("2031", typed.expiryYear)
    }

    @Test fun isFutureExpiryReadsYearsAsFsbDoes() {
        assertTrue(VaultEntryRules.isFutureExpiry("12", "2026", today))
        assertTrue(VaultEntryRules.isFutureExpiry("12", "26", today))
        assertTrue(VaultEntryRules.isFutureExpiry("1", "2027", today))
        assertFalse(VaultEntryRules.isFutureExpiry("11", "2026", today))
        assertFalse(VaultEntryRules.isFutureExpiry("12", "2025", today))
        assertFalse(VaultEntryRules.isFutureExpiry("0", "2030", today))
        assertFalse(VaultEntryRules.isFutureExpiry("13", "2030", today))
        assertFalse(VaultEntryRules.isFutureExpiry("", "2030", today))
        assertFalse(VaultEntryRules.isFutureExpiry("08", "203", today))
        assertFalse(VaultEntryRules.isFutureExpiry("08", "", today))
    }

    @Test fun theFormsSayFsbsWords() {
        assertEquals("Choose an app", VaultCopy.CHOOSE_APP)
        assertEquals("Enter a password or another field", VaultCopy.ENTER_SOMETHING)
        assertEquals("Enter the card number, expiry and cardholder name", VaultCopy.CARD_REQUIRED)
        assertEquals("Invalid card number", VaultCopy.BAD_CARD_NUMBER)
        assertEquals("Card is expired or expiry is invalid", VaultCopy.BAD_EXPIRY)
        assertEquals("The security code must be 3 or 4 digits", VaultCopy.BAD_CVV)
        assertEquals("FSB could not save that. Nothing changed.", VaultCopy.NOT_SAVED)
    }

    private companion object {
        const val APP = "com.example.mail"
        const val SHOP = "com.example.shop"
    }
}
