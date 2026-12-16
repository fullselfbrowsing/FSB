package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryFields
import app.keemobile.kotpass.models.EntryValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.time.Instant
import java.util.UUID

/** The port of FSB's vault model, checked against FSB's own rules and the fixtures FSB checks itself against. */
class VaultModelTest {
    private val model = VaultModel

    // ---- Card numbers -------------------------------------------------------

    @Test fun jsTrimTrimsJavaScriptsSpacesAndTheSourceSpellsThemAsEscapes() {
        // JavaScript's String.prototype.trim: every one of these is space, and nothing else is.
        val spaces = listOf(0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF) +
            (0x2000..0x200A)
        for (code in spaces) {
            val space = code.toChar().toString()
            assertEquals("U+%04X".format(code), "a", VaultModel.jsTrim(space + "a" + space))
        }
        for (code in listOf(0x85, 0x180E, 0x200B, 0x200C, 0x200D, 0x2060)) {
            val other = code.toChar().toString()
            assertEquals("U+%04X".format(code), other + "a", VaultModel.jsTrim(other + "a"))
        }
        // An invisible character in the source reads as a plain space to a reviewer, and a formatter may make it one.
        val source = java.io.File(System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultModel.kt").readText()
        val invisible = source.filter { it != ' ' && it != '\n' && (Character.isSpaceChar(it) || it == '\uFEFF') }
        assertEquals("", invisible.map { "U+%04X".format(it.code) }.joinToString())
    }

    @Test fun luhnAcceptsValidNumbersAndRefusesTheRest() {
        assertTrue(model.luhnValid("4242424242424242"))
        assertTrue(model.luhnValid("378282246310005"))
        assertFalse(model.luhnValid("4242424242424241"))
        assertFalse(model.luhnValid("4111111111111112"))
        assertFalse(model.luhnValid(""))
        assertFalse(model.luhnValid("4242 4242"))
        assertTrue(model.isCardNumber("4242 4242-4242 4242"))
        assertFalse(model.isCardNumber("42424242424"))
        assertFalse(model.isCardNumber("4242x4242424242424242"))
    }

    @Test fun cardDigitsTakeSpacesAndHyphensOnly() {
        assertEquals("4242424242424242", model.cardDigits(" 4242 4242-4242 4242 "))
        assertEquals("", model.cardDigits("4242/4242"))
        assertEquals("", model.cardDigits("card 4242"))
    }

    @Test fun everyBrandIsDetectedFromItsNumber() {
        mapOf(
            "4242424242424242" to "visa",
            "4222222222222" to "visa",
            "4111111111111111111" to "visa",
            "5555555555554444" to "mastercard",
            "2221000000000009" to "mastercard",
            "2720990000000007" to "mastercard",
            "378282246310005" to "amex",
            "341111111111111" to "amex",
            "6011111111111117" to "discover",
            "6500000000000002" to "discover",
            "6445644564456445" to "discover",
            "30569309025904" to "diners",
            "36000000000000" to "diners",
            "38520000023237" to "diners",
            "39000000000000" to "diners",
            "3530111333300000" to "jcb",
            "213100000000000" to "jcb",
            "180000000000000" to "jcb",
            "1234567890123" to "unknown",
            "42424242424242424" to "unknown",
            "" to "unknown",
        ).forEach { (number, brand) -> assertEquals(number, brand, model.detectBrand(number)) }
        assertEquals("visa", model.detectBrand("4242 4242 4242 4242"))
    }

    @Test fun brandsAreReadFromTheirLabels() {
        mapOf(
            "Visa" to "visa", "VISA Debit" to "visa", "MC" to "mastercard", "MasterCard" to "mastercard",
            "Master-Card Gold" to "mastercard", "Amex" to "amex", "American Express" to "amex",
            "Discover" to "discover", "Diners Club" to "diners", "JCB" to "jcb", "jcb card" to "unknown",
            "" to "unknown", "Maestro" to "unknown",
        ).forEach { (label, brand) -> assertEquals(label, brand, model.brandFromLabel(label)) }
    }

    @Test fun aCardsBrandComesFromTheNumberFirstThenTheLabel() {
        assertEquals("visa", model.brandOf(mapOf("CardType" to "Amex"), "4242424242424242"))
        assertEquals("amex", model.brandOf(mapOf("CardType" to "Amex"), "123456789012"))
        assertEquals("discover", model.brandOf(mapOf("card_brand" to "Discover"), ""))
        assertEquals("Visa 4242", model.defaultCardTitle("visa", "4242"))
        assertEquals("Card", model.defaultCardTitle("unknown", ""))
        assertEquals("Diners Club 0004", model.defaultCardTitle("diners", "0004"))
    }

    // ---- Expiry -------------------------------------------------------------

    @Test fun everyExpiryFormFsbReadsIsRead() {
        mapOf(
            "12/2030" to Expiry(12, 2030),
            "12/30" to Expiry(12, 2030),
            "09 / 27" to Expiry(9, 2027),
            "4.31" to Expiry(4, 2031),
            "04-2031" to Expiry(4, 2031),
            "2031-04" to Expiry(4, 2031),
            "1/2030" to Expiry(1, 2030),
        ).forEach { (text, expiry) -> assertEquals(text, expiry, model.parseExpiry(text)) }
        for (text in listOf("13/2030", "00/30", "12/203", "12", "", "2031-13", "December 2030")) {
            assertNull(text, model.parseExpiry(text))
        }
    }

    @Test fun anExpiryComesFromTheFieldThenTheBitwardenPairThenTheEntrysOwn() {
        val at = Instant.parse("2029-03-31T23:59:59Z")
        assertEquals(Expiry(12, 2030), model.expiryOf(mapOf("ExpiryDate" to "12/30"), at))
        assertEquals(Expiry(7, 2031), model.expiryOf(mapOf("card_expMonth" to "7", "card_expYear" to "2031"), at))
        assertEquals(Expiry(3, 2029), model.expiryOf(emptyMap(), at))
        assertNull(model.expiryOf(emptyMap(), null))
        assertEquals(Instant.parse("2031-04-30T23:59:59Z"), model.endOfMonth(4, 2031))
        assertEquals(Instant.parse("2028-02-29T23:59:59Z"), model.endOfMonth(2, 2028))
    }

    // ---- The card-number guard ---------------------------------------------

    @Test fun holdsCardNumberCatchesASplitLongNumber() {
        val number = "4242424242424242"
        assertTrue(model.holdsCardNumber("Card 4242 4242 4242 4242", number))
        assertTrue(model.holdsCardNumber("4242.4242.4", number))
        assertTrue(model.holdsCardNumber("5555 / 5555 / 5", ""))
        assertFalse(model.holdsCardNumber("Card 1234-5678", number))
    }

    @Test fun holdsCardNumberCatchesEightDigitsOfTheCardsOwnNumber() {
        val number = "4111111111111111"
        assertTrue(model.holdsCardNumber("my card 11111111 here", number))
        assertTrue(model.holdsCardNumber("a1b1c1d1e1f1g1h1", number))
        assertFalse(model.holdsCardNumber("my card 1111111 here", number))
        assertFalse(model.holdsCardNumber("ref 12345678", number))
        assertFalse(model.holdsCardNumber("ref 11111111", "11111111111"))
        assertFalse(model.holdsCardNumber("Alice Example", number))
    }

    @Test fun aNumberInTheTitleBecomesTheDefaultTitleAndInTheHolderBecomesEmpty() {
        val view = view(
            fields = mapOf("Title" to "My 4242 4242 4242 4242", "CardNumber" to "4242424242424242",
                "CardHolderName" to "Ivy 42424242", "Expiry" to "04/2031"),
            customData = mapOf("KPEX_LayoutType" to "CreditCard"),
        )
        val meta = model.cardMetadata(view)
        assertEquals("Visa 4242", meta.title)
        assertEquals("", meta.cardholderName)
        assertEquals("visa", meta.cardBrand)
        assertEquals("4242", meta.last4)
        assertEquals("04", meta.expiryMonth)
        assertEquals("31", meta.expiryYearLast2)
    }

    // ---- Kinds --------------------------------------------------------------

    @Test fun classifyFollowsFsb() {
        val layout = mapOf("KPEX_LayoutType" to " creditcard ")
        assertEquals(VaultKind.Card, model.classify(emptyMap(), layout))
        assertEquals(VaultKind.Card, model.classify(mapOf("CardNumber" to "4242424242424242"), emptyMap()))
        assertEquals(VaultKind.Card, model.classify(mapOf("card_number" to "6011111111111117"), emptyMap()))
        // A number that fails the Luhn check is not a card without the layout marker.
        assertNull(model.classify(mapOf("CardNumber" to "4111111111111112"), emptyMap()))
        assertEquals(VaultKind.Login, model.classify(mapOf("UserName" to " alice "), emptyMap()))
        assertEquals(VaultKind.Login, model.classify(mapOf("Password" to " "), emptyMap()))
        assertEquals(VaultKind.Login, model.classify(mapOf("URL" to "androidapp://com.example.app"), emptyMap()))
        assertEquals(VaultKind.Login, model.classify(mapOf("KP2A_URL_3" to "https://example.com"), emptyMap()))
        assertNull(model.classify(mapOf("Title" to "Wi-Fi", "Notes" to "secret", "Password" to ""), emptyMap()))
    }

    @Test fun aKeePassDxNumberIsACardOnlyBesideAHolderWithAValidNumberOrWithTheMarker() {
        assertEquals(VaultKind.Card, model.classify(mapOf("Number" to "378282246310005", "Holder" to "Cy"), emptyMap()))
        assertNull(model.classify(mapOf("Number" to "4111111111111111"), emptyMap()))
        assertNull(model.classify(mapOf("Number" to "4111111111111112", "Holder" to "Cy"), emptyMap()))
        val marked = mapOf("KPEX_LayoutType" to "CreditCard")
        assertEquals("4111111111111112", model.cardNumberOf(mapOf("Number" to "4111111111111112"), marked = true))
        assertEquals(VaultKind.Card, model.classify(mapOf("Number" to "4111111111111112"), marked))
        assertEquals("", model.cardNumberOf(mapOf("Number" to "4111111111111112"), marked = false))
    }

    // ---- Apps ---------------------------------------------------------------

    @Test fun appsAreReadFromUrlKp2aUrlAndKeePassDxFields() {
        val fields = mapOf(
            "URL" to "androidapp://com.example.one",
            "KP2A_URL" to "https://example.com",
            "KP2A_URL_2" to "androidapp://com.example.two",
            "KP2A_URL_1" to " androidapp://com.example.one ",
            "AndroidApp" to "com.example.three",
            "AndroidApp_1" to "androidapp://com.example.four",
            "AndroidApp1" to "androidapp://com.example.five",
            "AndroidApp Signature" to "com.example.signature",
            "AndroidApp Signature_1" to "androidapp://com.example.signature",
            "AndroidAppX" to "com.example.other",
            "KP2A_URL_3" to "androidapp://not a package",
            "AndroidApp_2" to "nodots",
        )
        assertEquals(
            listOf("com.example.one", "com.example.two", "com.example.three", "com.example.five", "com.example.four"),
            model.appsOf(fields),
        )
        assertEquals(emptyList<String>(), model.appsOf(mapOf("URL" to "https://example.com", "UserName" to "a")))
    }

    @Test fun anAppIsWrittenToUrlThenTheNextFreeKp2aUrl() {
        val empty = EntryFields.createDefault()
        val first = model.withApp(empty, "com.example.app")
        assertEquals("androidapp://com.example.app", first[VaultModel.Fields.URL]?.content)

        val web = empty + ("URL" to EntryValue.Plain("https://example.com"))
        val second = model.withApp(web, "com.example.app")
        assertEquals("https://example.com", second["URL"]?.content)
        assertEquals("androidapp://com.example.app", second["KP2A_URL"]?.content)

        val third = model.withApp(second + ("KP2A_URL_1" to EntryValue.Plain(" ")), "com.example.other")
        assertEquals("androidapp://com.example.other", third["KP2A_URL_1"]?.content)
        assertEquals(listOf("com.example.app", "com.example.other"), model.appsOf(model.textOf(third)))
        assertFalse(third.keys.any { it.startsWith("AndroidApp") })

        assertTrue(model.withApp(third, "com.example.app") === third)
        try {
            model.withApp(empty, "not a package")
            fail("an invalid package was written")
        } catch (refused: VaultInvalid) {
            assertEquals("app", refused.field)
        }
    }

    // ---- Visibility and groups ----------------------------------------------

    @Test fun deniedGroupsFollowFsbsRootOnlyRuleAndSubgroupsInherit() {
        val root = "r".repeat(32)
        val work = "w".repeat(32)
        val mail = "m".repeat(32)
        assertFalse(model.inDeniedGroup(listOf(root, work), emptySet()))
        assertTrue(model.inDeniedGroup(listOf(root), setOf(root)))
        assertFalse(model.inDeniedGroup(listOf(root, work), setOf(root)))
        assertTrue(model.inDeniedGroup(listOf(root, work), setOf(work)))
        assertTrue(model.inDeniedGroup(listOf(root, work, mail), setOf(work)))
        assertFalse(model.inDeniedGroup(listOf(root, work), setOf(mail)))
        assertFalse(model.inDeniedGroup(emptyList(), setOf(root)))
    }

    @Test fun browserHideEntryAndTheRecycleBinHideAnEntryFromAgents() {
        assertTrue(model.isAgentVisible(view()))
        assertFalse(model.isAgentVisible(view(customData = mapOf("BrowserHideEntry" to " TRUE "))))
        assertTrue(model.isAgentVisible(view(customData = mapOf("BrowserHideEntry" to "false"))))
        assertFalse(model.isAgentVisible(view(inRecycleBin = true)))
    }

    // ---- Writers ------------------------------------------------------------

    @Test fun createLoginWritesFsbsFieldsTheAppAndTheLegacyKey() {
        val db = VaultFile.create(ByteArray(32) { 7 }, KeyCopies())
        val created = model.createLogin(
            db,
            LoginInput(title = " Mail ", username = "alice", password = "hunter2", notes = "n", app = "com.example.mail",
                legacyKey = "11111111-2222-3333-4444-555555555555"),
        )
        val entry = entryOf(created.db, created.id)
        assertEquals("Mail", entry.fields["Title"]?.content)
        assertEquals("alice", entry.fields["UserName"]?.content)
        assertTrue(entry.fields["Password"] is EntryValue.Encrypted)
        assertEquals("hunter2", entry.fields["Password"]?.content)
        assertEquals("n", entry.fields["Notes"]?.content)
        assertEquals("androidapp://com.example.mail", entry.fields["URL"]?.content)
        assertEquals("11111111-2222-3333-4444-555555555555", entry.customData["FSB_LegacyKey"]?.value)
        val view = VaultFile.views(created.db).single()
        assertEquals("FSB", view.group)
        assertEquals(VaultKind.Login, model.classify(view.fields, view.customData))

        val untitled = model.createLogin(created.db, LoginInput(username = "bob", password = "x", app = "com.example.bank"))
        assertEquals("com.example.bank", entryOf(untitled.db, untitled.id).fields["Title"]?.content)
        val saveGroups = untitled.db.content.group.groups.filter { it.customData["FSB_SaveGroup"]?.value == "1" }
        assertEquals("the second login reuses the save group", 1, saveGroups.size)
        assertEquals(2, saveGroups.single().entries.size)
    }

    @Test fun aLoginWriterKeepsOneTimeCodesWebAddressesAndExtraFields() {
        val otp = "otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP"
        val entry = Entry(
            uuid = UUID.randomUUID(),
            fields = EntryFields.createDefault() + listOf(
                "Title" to EntryValue.Plain("Example"),
                "URL" to EntryValue.Plain("https://example.com/login"),
                "KP2A_URL" to EntryValue.Plain("https://accounts.example.com"),
                "otp" to EntryValue.Encrypted(EncryptedValue.fromString(otp)),
                "Security question" to EntryValue.Encrypted(EncryptedValue.fromString("canary-answer")),
            ),
            customData = mapOf(
                "FSB_Fields" to CustomDataValue("{\"v\":1,\"fields\":[{\"name\":\"Security question\",\"role\":\"answer\"}]}"),
                "KeePassXC-Browser Settings" to CustomDataValue("{}"),
            ),
        )
        val written = model.writeLogin(entry, LoginInput(username = "alice2", password = "new", app = "com.example.app"))
        assertEquals(otp, written.fields["otp"]?.content)
        assertTrue(written.fields["otp"] is EntryValue.Encrypted)
        assertEquals("https://accounts.example.com", written.fields["KP2A_URL"]?.content)
        assertEquals("https://example.com/login", written.fields["URL"]?.content)
        assertEquals("canary-answer", written.fields["Security question"]?.content)
        assertTrue(written.fields["Security question"] is EntryValue.Encrypted)
        assertEquals(entry.customData, written.customData)
        assertEquals("androidapp://com.example.app", written.fields["KP2A_URL_1"]?.content)
        assertEquals("Example", written.fields["Title"]?.content)
        assertEquals("alice2", written.fields["UserName"]?.content)
    }

    @Test fun createCardInFsbsModeNeedsAValidNumberAndAnExpiry() {
        val db = VaultFile.create(ByteArray(32) { 3 }, KeyCopies())
        assertInvalid("cardNumber") { model.createCard(db, CardInput(cardNumber = "4111111111111112", expiryMonth = "4", expiryYear = "2031")) }
        assertInvalid("cardNumber") { model.createCard(db, CardInput(expiryMonth = "4", expiryYear = "2031")) }
        assertInvalid("expiry") { model.createCard(db, CardInput(cardNumber = "4242424242424242")) }
        assertInvalid("expiry") { model.createCard(db, CardInput(cardNumber = "4242424242424242", expiryMonth = "13", expiryYear = "2031")) }
        assertInvalid("cvv") { model.createCard(db, CardInput(cardNumber = "4242424242424242", expiryMonth = "4", expiryYear = "31", cvv = "12")) }
        assertInvalid("pin") { model.createCard(db, CardInput(cardNumber = "4242424242424242", expiryMonth = "4", expiryYear = "31", pin = "12a4")) }

        val created = model.createCard(
            db,
            CardInput(cardNumber = "4242 4242 4242 4242", expiryMonth = "4", expiryYear = "31", cvv = "987", pin = "1234",
                cardholderName = "Ivy Fixture", postalCode = "12345", app = "com.example.shop"),
        )
        val entry = entryOf(created.db, created.id)
        assertEquals("CreditCard", entry.customData["KPEX_LayoutType"]?.value)
        assertEquals("4242424242424242", entry.fields["CardNumber"]?.content)
        assertTrue(entry.fields["CardNumber"] is EntryValue.Encrypted)
        assertTrue(entry.fields["CVV"] is EntryValue.Encrypted)
        assertTrue(entry.fields["PIN"] is EntryValue.Encrypted)
        assertEquals("Visa", entry.fields["CardType"]?.content)
        assertEquals("04/2031", entry.fields["Expiry"]?.content)
        assertEquals(true, entry.times?.expires)
        assertEquals(Instant.parse("2031-04-30T23:59:59Z"), entry.times?.expiryTime)
        assertEquals("Visa 4242", entry.fields["Title"]?.content)
        assertEquals("androidapp://com.example.shop", entry.fields["URL"]?.content)
        assertNull("an empty billing value is not written", entry.fields["BillingCity"])
        val view = VaultFile.views(created.db).single()
        assertEquals(VaultKind.Card, model.classify(view.fields, view.customData))
        assertEquals("04/31", model.cardValue(view, CardField.Expiry))
        assertEquals("12345", model.cardValue(view, CardField.BillingPostalCode))
    }

    @Test fun legacyCardsKeepAnyTwelveToNineteenDigitsWithNoExpiry() {
        val db = VaultFile.create(ByteArray(32) { 5 }, KeyCopies())
        val created = model.createCard(db, CardInput(cardNumber = "4111111111111112", app = "com.example.shop"), legacy = true)
        val entry = entryOf(created.db, created.id)
        assertEquals("CreditCard", entry.customData["KPEX_LayoutType"]?.value)
        assertTrue(entry.fields["CardNumber"] is EntryValue.Encrypted)
        assertEquals("4111111111111112", entry.fields["CardNumber"]?.content)
        assertEquals("Visa", entry.fields["CardType"]?.content)
        assertNull(entry.fields["Expiry"])
        assertEquals(false, entry.times?.expires)
        assertEquals("Visa 1112", entry.fields["Title"]?.content)
        val view = VaultFile.views(created.db).single()
        assertEquals(VaultKind.Card, model.classify(view.fields, view.customData))
        assertEquals("4111111111111112", model.cardNumber(view))
        assertEquals("", model.cardMetadata(view).expiryMonth)

        val twelve = model.createCard(db, CardInput(cardNumber = "123456789012"), legacy = true)
        val short = entryOf(twelve.db, twelve.id)
        assertEquals("Card 9012", short.fields["Title"]?.content)
        assertNull(short.fields["CardType"])
        assertInvalid("cardNumber") { model.createCard(db, CardInput(cardNumber = "12345678901"), legacy = true) }
        assertInvalid("cardNumber") { model.createCard(db, CardInput(cardNumber = "12345678901234567890"), legacy = true) }
        assertInvalid("cardNumber") { model.createCard(db, CardInput(cardNumber = "4111111111111112", expiryMonth = "4", expiryYear = "31")) }
    }

    @Test fun aRefusedWriteLeavesTheDatabaseAsItWas() {
        val db = VaultFile.create(ByteArray(32) { 9 }, KeyCopies())
        assertInvalid("cardNumber") { model.createCard(db, CardInput(cardNumber = "1", expiryMonth = "1", expiryYear = "30")) }
        assertTrue(db.content.group.groups.isEmpty())
        assertInvalid("group") { model.createLogin(db, LoginInput(username = "a"), group = UUID.randomUUID()) }
    }

    // ---- FSB's fixtures -----------------------------------------------------

    @Test fun keePassXcCardsAndLoginsReadAsFsbReadsThem() {
        val db = fixture("/kdbx/keepassxc/keepassxc-password.kdbx", "fsb-fixture-password")
        val views = VaultFile.views(db)
        assertEquals(12, views.size)
        assertEquals("00331c882d4b51beb1e49fc83922ee76", views.first().groupIds.first())
        val groups = views.associate { it.group to it.groupId }
        assertEquals("7ac654b7615c525ba4bb8c563c3f43eb", groups["Web"])
        assertEquals("fcb45c3ee5cc5723a3f01dec6289706c", groups["Cards"])
        assertEquals("c0641b6d9aaa59a2b343072912fc6ce8", groups["Notes"])

        val live = views.filterNot { it.inRecycleBin }
        assertEquals(1, views.count { it.inRecycleBin })
        assertEquals("a96bbc57ad5258029066738de090688c", views.single { it.inRecycleBin }.id.replace("-", ""))
        assertEquals(5, live.count { model.classify(it.fields, it.customData) == VaultKind.Login })
        assertEquals(4, live.count { model.classify(it.fields, it.customData) == VaultKind.Card })
        assertEquals(
            listOf("Membership number", "Wi-Fi"),
            live.filter { model.classify(it.fields, it.customData) == null }.map { it.fields.getValue("Title") }.sorted(),
        )
        val hidden = live.filter { model.isHiddenFromAgents(it.customData) }
        assertEquals(listOf("c39cb1204afb53df8683ff3c5d2cb680"), hidden.map { it.id.replace("-", "") })

        val logins = views.filter { model.classify(it.fields, it.customData) == VaultKind.Login && model.isAgentVisible(it) }
            .associateBy { model.loginMetadata(it).title }
        val expectedLogins = mapOf(
            "Example" to Triple("3cb3e326295c5f89b4f3849fe668f3da", "alice@example.com", "Web"),
            "No auto submit" to Triple("b772d38a84505ad4a32f9dc5253e3dd3", "dana", "Web"),
            "Legacy TOTP" to Triple("3e932d36c9435dd3aece33d8c3e79559", "erin", "Web"),
            "Added by CLI" to Triple(null, "carol", "Web"),
        )
        assertEquals(expectedLogins.keys, logins.keys)
        for ((title, expected) in expectedLogins) {
            val meta = model.loginMetadata(logins.getValue(title))
            expected.first?.let { assertEquals(title, it, meta.id.replace("-", "")) }
            assertEquals(title, expected.second, meta.username)
            assertEquals(title, expected.third, meta.group)
        }

        val cards = views.filter { model.classify(it.fields, it.customData) == VaultKind.Card && model.isAgentVisible(it) }
            .map(model::cardMetadata).associateBy { it.title }
        val expectedCards = mapOf(
            "Everyday Visa" to CardMetadata("419a1ff63c1f5494b1d270c05a4d091e", "Everyday Visa", "visa", "4242", "Alice Example", "12", "30"),
            "Strongbox card" to CardMetadata("a26aca62773258fb8e3668b1ea8a522d", "Strongbox card", "mastercard", "4444", "Bea Strong", "09", "27"),
            "KeePassDX card" to CardMetadata("cb905244241b57659133603548d2047f", "KeePassDX card", "amex", "0005", "Cy Droid", "03", "29"),
            "Bitwarden card" to CardMetadata("03dd3c6230435d849a8f780a5379d14f", "Bitwarden card", "discover", "1117", "Dee Warden", "07", "31"),
        )
        assertEquals(expectedCards.keys, cards.keys)
        for ((title, expected) in expectedCards) {
            val actual = cards.getValue(title)
            assertEquals(title, expected, actual.copy(id = actual.id.replace("-", "")))
        }

        val visa = views.single { it.fields["Title"] == "Everyday Visa" }
        assertEquals("4242424242424242", model.cardNumber(visa))
        assertEquals("123", model.cardValue(visa, CardField.Cvv))
        assertEquals("12/30", model.cardValue(visa, CardField.Expiry))
        assertEquals("Alice Example", model.cardValue(visa, CardField.Holder))
        assertEquals("Alice Example", model.cardValue(visa, CardField.BillingName))
        assertEquals("1 Main Street", model.cardValue(visa, CardField.BillingLine1))
        assertEquals("Flat 2", model.cardValue(visa, CardField.BillingLine2))
        assertEquals("Springfield", model.cardValue(visa, CardField.BillingCity))
        assertEquals("IL", model.cardValue(visa, CardField.BillingState))
        assertEquals("62701", model.cardValue(visa, CardField.BillingPostalCode))
        assertEquals("US", model.cardValue(visa, CardField.BillingCountry))
        val bitwarden = views.single { it.fields["Title"] == "Bitwarden card" }
        assertEquals("456", model.cardValue(bitwarden, CardField.Cvv))
        assertEquals("07/31", model.cardValue(bitwarden, CardField.Expiry))
        assertEquals("", model.cardValue(bitwarden, CardField.BillingCity))
        val dx = views.single { it.fields["Title"] == "KeePassDX card" }
        assertEquals("378282246310005", model.cardNumber(dx))
        assertEquals("03/29", model.cardValue(dx, CardField.Expiry))
    }

    @Test fun fsbsOwnExportReadsItsLoginCardAndHiddenLogin() {
        val db = fixture("/kdbx/fsb-export.kdbx", "fsb fixture passphrase")
        val views = VaultFile.views(db)
        val root = "40e2c42024f21ee4b250c886148bc25d"
        val fsb = "8010ffbef683371da45c344833607362"
        val work = "874aab7a61a1fddc469adcec993002b4"

        val login = views.single { it.fields["Title"] == "Example login" }
        assertEquals(VaultKind.Login, model.classify(login.fields, login.customData))
        assertTrue(model.isAgentVisible(login))
        assertEquals(listOf(root, fsb), login.groupIds)
        assertEquals("FSB", login.group)
        assertEquals("fsb-user@example.com", model.loginMetadata(login).username)
        assertEquals(listOf("com.example.app"), model.appsOf(login.fields))

        val card = views.single { model.classify(it.fields, it.customData) == VaultKind.Card }
        assertEquals(fsb, card.groupId)
        assertEquals(
            CardMetadata(card.id, "Fixture Visa", "visa", "4242", "Ivy Fixture", "04", "31"),
            model.cardMetadata(card),
        )
        assertEquals("4242424242424242", model.cardNumber(card))
        assertEquals("987", model.cardValue(card, CardField.Cvv))
        assertEquals("04/31", model.cardValue(card, CardField.Expiry))
        assertTrue(model.isAgentVisible(card))
        assertEquals(emptyList<String>(), model.appsOf(card.fields))

        val hidden = views.single { it.fields["Title"] == "Hidden login" }
        assertEquals(VaultKind.Login, model.classify(hidden.fields, hidden.customData))
        assertFalse(model.isAgentVisible(hidden))
        assertEquals(listOf(root, work), hidden.groupIds)
        assertEquals("Work", hidden.group)
        assertNotNull(VaultFile.views(db).firstOrNull { it.groupId == work })
    }

    // ---- Helpers ------------------------------------------------------------

    private fun view(
        fields: Map<String, String> = mapOf("UserName" to "alice"),
        customData: Map<String, String> = emptyMap(),
        inRecycleBin: Boolean = false,
    ) = EntryView(
        id = UUID.randomUUID().toString(), fields = fields, customData = customData, expiresAt = null,
        group = "", groupId = "0".repeat(32), groupIds = listOf("0".repeat(32)), inRecycleBin = inRecycleBin,
    )

    private fun entryOf(db: KeePassDatabase, id: String): Entry {
        val uuid = UUID.fromString(id)
        val stack = ArrayDeque(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            group.entries.firstOrNull { it.uuid == uuid }?.let { return it }
            stack.addAll(group.groups)
        }
        error("no entry $id")
    }

    private fun assertInvalid(field: String, block: () -> Unit) {
        try {
            block()
            fail("expected VaultInvalid($field)")
        } catch (refused: VaultInvalid) {
            assertEquals(field, refused.field)
        }
    }

    private fun fixture(path: String, password: String): KeePassDatabase {
        val bytes = javaClass.getResourceAsStream(path)!!.use { it.readBytes() }
        return VaultFile.decode(bytes, Credentials.from(EncryptedValue.fromString(password)), own = false)
    }
}
