package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.modifyEntries
import app.keemobile.kotpass.models.EntryValue
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The plaintext index: what it keeps, what it never keeps, and who an agent may be offered. */
class VaultIndexTest {
    private val app = "com.example.app"
    private val noApp = setOf("No auto submit", "Strongbox card")

    @Test fun theIndexHoldsNoSecretFromTheKeePassXcFixture() {
        // Built as VaultSequence builds it, with the root's id.
        val db = keepassxcDatabase()
        val index = VaultIndex.build(VaultFile.views(db), "digest-of-the-file", VaultIndex.rootOf(db))
        val json = index.toJson()
        // Nothing beside the entries: every top-level key.
        assertEquals(setOf("v", "digest", "total", "entries", "root"), JSONObject(json).keys().asSequence().toSet())
        assertEquals("00331c882d4b51beb1e49fc83922ee76", index.root)
        // FSB's FIXTURE_SECRETS (tests/helpers/kdbx-fixtures.js), and the billing values.
        for (secret in FIXTURE_SECRETS + listOf("1 Main Street", "Flat 2", "Springfield", "62701", "canary")) {
            assertFalse(secret, json.contains(secret))
        }
        // Short secrets (CVVs, PINs) are checked by key, as FSB checks them.
        val allowed = setOf("id", "apps", "kind", "title", "username", "group", "binned",
            "cardBrand", "last4", "holder", "expiry", "has", "modified")
        val entries = JSONObject(json).getJSONArray("entries")
        for (i in 0 until entries.length()) {
            val keys = entries.getJSONObject(i).keys().asSequence().toSet()
            assertTrue("$keys", allowed.containsAll(keys))
        }
        for (entry in index.entries) {
            assertTrue(entry.title, entry.has.all { wire -> CardField.ofWire(wire) != null })
        }
    }

    @Test fun loginsAndCardsWithNoAppAreKeptAndNeverOfferedToAnAgent() {
        val index = keepassxcIndex()
        // Six logins (one in the Recycle Bin) and four cards; FSB's two "other" entries are left out.
        assertEquals(10, index.entries.size)
        for (title in noApp) {
            val entry = index.entries.single { it.title == title }
            assertEquals(emptyList<String>(), entry.apps)
            for (pkg in listOf(app, "com.example.other", "")) {
                for (kind in VaultKind.entries) {
                    assertFalse(title, index.agentEntries(pkg, kind).any { it.id == entry.id })
                }
            }
        }
        assertEquals(
            setOf("Example", "Legacy TOTP", "Added by CLI", "Hidden from browsers"),
            index.agentEntries(app, VaultKind.Login).map { it.title }.toSet(),
        )
        assertEquals(
            setOf("Everyday Visa", "KeePassDX card", "Bitwarden card"),
            index.agentEntries(app, VaultKind.Card).map { it.title }.toSet(),
        )
        assertEquals(emptyList<IndexEntry>(), index.agentEntries("com.example.other", VaultKind.Login))
    }

    @Test fun aHiddenEntryIsOfferedAndABinnedOneIsNot() {
        val index = keepassxcIndex()
        val hidden = index.entries.single { it.title == "Hidden from browsers" }
        val binned = index.entries.single { it.title == "Old login" }
        assertEquals(listOf(app), hidden.apps)
        assertEquals(listOf(app), binned.apps)
        val logins = index.agentEntries(app, VaultKind.Login).map { it.id }
        // Phase 11, step 8, the owner's choice: KeePassXC's hide flag no longer keeps a login from the phone's agent.
        assertTrue(hidden.id in logins)
        assertFalse(binned.id in logins)
        // The owner's list leaves the Recycle Bin out, as agents never see it, and keeps a hidden entry.
        assertTrue(binned.binned)
        assertFalse(hidden.binned)
        val owned = index.ownerEntries().map { it.id }
        assertFalse(binned.id in owned)
        assertTrue(hidden.id in owned)
        assertEquals(index.entries.filterNot { it.binned }, index.ownerEntries())
        assertEquals(listOf("Old login"), index.entries.filter { it.binned }.map { it.title })
        val shell = java.io.File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/shell")
        val tab = java.io.File(shell, "VaultTab.kt").readText()
        // The tab reads the index once, through its status readers, and lists only the owner's entries from it.
        assertTrue(tab.contains("override fun index(): VaultIndex = VaultStore.index(context)"))
        assertTrue(tab.contains("val entries = index?.ownerEntries() ?: last?.entries.orEmpty()"))
        assertFalse(Regex("index\\??\\.entries\\b").containsMatchIn(tab))
        val screens = shell.listFiles { file -> file.name.startsWith("Vault") && file.name.endsWith(".kt") }!!
        assertTrue(screens.any { it.name == "VaultTab.kt" })
        for (screen in screens) {
            assertFalse(screen.name, Regex("VaultStore\\.index\\([^)]*\\)\\.entries").containsMatchIn(screen.readText()))
        }
    }

    /** The one entry no agent may have: the phone's own lock screen PIN, whatever its flags, fields or place say. */
    @Test fun theLockScreenPinIsNeverListedEvenWithoutTheHideFlag() {
        var db: KeePassDatabase = VaultFile.create(ByteArray(32) { 5 }, KeyCopies())
        db = VaultModel.createLogin(db, LoginInput(title = "Mail", username = "ada", password = "pw", app = app)).db
        db = checkNotNull(DevicePinEntry.save(db, null, "482913").second)
        val pin = DevicePinEntry.ids(db).single()
        // As another tool could leave it: the marker alone, naming an app and with a username, like any login.
        val bare = db.modifyEntries {
            if (uuid.toString() != pin) this
            else copy(
                fields = VaultModel.withApp(fields, app) + ("UserName" to EntryValue.Plain("me")),
                customData = customData - VaultModel.HIDE_ENTRY_KEY,
            )
        }
        for (file in listOf(db, bare)) {
            assertFalse(VaultModel.isAgentVisible(VaultFile.views(file).single { it.id == pin }))
            val index = VaultIndex.build(VaultFile.views(file), "digest", VaultIndex.rootOf(file))
            assertEquals(listOf(pin), index.devicePins)
            assertEquals(listOf("Mail"), index.agentEntries(app, VaultKind.Login).map { it.title })
            assertFalse(index.ownerEntries().any { it.id == pin })
            assertFalse(index.toJson().contains("482913"))
        }
        // Even an index that listed it among its entries would not offer it.
        val wrong = VaultIndex("digest", listOf(IndexEntry(pin, listOf(app), VaultKind.Login, "Lock screen PIN", "", "FSB")),
            devicePins = listOf(pin))
        assertEquals(emptyList<IndexEntry>(), wrong.agentEntries(app, VaultKind.Login))
    }

    @Test fun metadataHasExactlyFsbsKeys() {
        val index = keepassxcIndex()
        val login = index.entries.single { it.title == "Example" }.metadata(app)
        assertEquals(listOf("id", "package", "title", "username", "group"), login.keys.toList())
        assertEquals("3cb3e326-295c-5f89-b4f3-849fe668f3da", login["id"])
        assertEquals(app, login["package"])
        assertEquals("alice@example.com", login["username"])
        assertEquals("Web", login["group"])

        val card = index.entries.single { it.title == "Everyday Visa" }.metadata(app)
        assertEquals(
            listOf("id", "package", "title", "cardBrand", "last4", "cardholderName", "expiryMonth", "expiryYearLast2"),
            card.keys.toList(),
        )
        assertEquals(
            mapOf("id" to "419a1ff6-3c1f-5494-b1d2-70c05a4d091e", "package" to app, "title" to "Everyday Visa",
                "cardBrand" to "visa", "last4" to "4242", "cardholderName" to "Alice Example", "expiryMonth" to "12",
                "expiryYearLast2" to "30"),
            card,
        )
        val dx = index.entries.single { it.title == "KeePassDX card" }
        assertEquals("03/2029", dx.expiry)
        assertEquals("", dx.username)
    }

    @Test fun aNumberInTheTitleOrHolderNeverReachesTheIndex() {
        var db = VaultFile.create(ByteArray(32) { 2 }, KeyCopies())
        db = VaultModel.createCard(
            db,
            CardInput(nickname = "My 4242 4242 4242 4242", cardholderName = "Ivy 4242424242424242",
                cardNumber = "4242424242424242", expiryMonth = "4", expiryYear = "2031", cvv = "987", app = app),
        ).db
        db = VaultModel.createCard(db, CardInput(cardNumber = "5555555555554444", app = app), legacy = true).db
        val index = VaultIndex.build(VaultFile.views(db), "digest")
        val visa = index.entries.first()
        assertEquals("Visa 4242", visa.title)
        assertEquals("", visa.holder)
        assertEquals("04/2031", visa.expiry)
        // A holder that holds the number is never typed either: the index does not mark it present, so a fill
        // that names it is refused before the fingerprint.
        assertEquals(setOf("expiry", "cvv"), visa.has)
        assertFalse(index.toJson().contains("42424242"))
        val legacy = index.entries.last()
        assertEquals("Mastercard 4444", legacy.title)
        assertEquals("", legacy.expiry)
        assertEquals(emptySet<String>(), legacy.has)
        assertEquals(
            mapOf("id" to legacy.id, "package" to app, "title" to "Mastercard 4444", "cardBrand" to "mastercard",
                "last4" to "4444", "cardholderName" to "", "expiryMonth" to "", "expiryYearLast2" to ""),
            legacy.metadata(app),
        )
    }

    @Test fun theHasSetNamesTheCardFieldsPresentAndNothingElse() {
        val index = keepassxcIndex()
        assertEquals(CardField.entries.map { it.wire }.toSet(), index.entries.single { it.title == "Everyday Visa" }.has)
        assertEquals(setOf("expiry", "cvv", "holder"), index.entries.single { it.title == "Strongbox card" }.has)
        assertEquals(setOf("expiry", "cvv", "holder"), index.entries.single { it.title == "KeePassDX card" }.has)
        assertEquals(setOf("expiry", "cvv", "holder"), index.entries.single { it.title == "Bitwarden card" }.has)
        assertEquals(emptySet<String>(), index.entries.single { it.title == "Example" }.has)
    }

    @Test fun theIndexSurvivesJsonAndAnythingElseReadsAsEmpty() {
        val index = keepassxcIndex()
        assertEquals(index, VaultIndex.fromJson(index.toJson()))
        assertTrue(index.entries.any { it.apps.isEmpty() })
        assertEquals(VaultIndex.EMPTY, VaultIndex.fromJson(null))
        assertEquals(VaultIndex.EMPTY, VaultIndex.fromJson("not json"))
        assertEquals(VaultIndex.EMPTY, VaultIndex.fromJson("{\"v\":2,\"digest\":\"d\",\"entries\":[]}"))
        assertEquals(VaultIndex.EMPTY, VaultIndex.fromJson("{\"v\":1,\"digest\":\"d\",\"entries\":[{\"id\":\"x\"}]}"))
        assertEquals(VaultIndex("d", emptyList()), VaultIndex.fromJson("{\"v\":1,\"digest\":\"d\",\"entries\":[]}"))
        assertEquals("digest-of-the-file", index.digest)
    }

    @Test fun reservedPrefKeysCanNeverLookLikeALegacyEntry() {
        val legacyKey = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        val reserved = listOf(VaultIndex.KEY, VaultIndex.INDEX, VaultIndex.DENIED, VaultIndex.AGENT_LOGINS, VaultIndex.AGENT_CARDS,
            VaultIndex.LEGACY_LOST, VaultIndex.BACKUP_AT, VaultIndex.BACKUP_CHANGES)
        for (key in reserved) {
            assertTrue(key, key.contains('.'))
            assertFalse(key, key.contains('-'))
            assertFalse(key, legacyKey.matches(key))
        }
        assertEquals(8, reserved.toSet().size)
    }

    @Test fun theTotalCountsEveryEntryInTheFileAndReadsAsZeroWhenAbsent() {
        // The fixture holds ten logins and cards, one in the Recycle Bin, and FSB's two "other" entries.
        val views = VaultFile.views(keepassxcDatabase())
        val index = VaultIndex.build(views, "digest-of-the-file")
        assertEquals(views.size, index.total)
        assertEquals(12, index.total)
        assertEquals(10, index.entries.size)
        assertTrue(views.any { it.inRecycleBin })
        assertEquals(index, VaultIndex.fromJson(index.toJson()))
        assertEquals(12, VaultIndex.fromJson(index.toJson()).total)
        assertEquals(12, JSONObject(index.toJson()).getInt("total"))
        // An index written before the total was kept reads as 0, and equals one built without it.
        val older = VaultIndex.fromJson("{\"v\":1,\"digest\":\"d\",\"entries\":[]}")
        assertEquals(0, older.total)
        assertEquals(VaultIndex("d", emptyList()), older)
        assertEquals(0, VaultIndex.EMPTY.total)
        // Unclassified and binned views count; only logins and cards are listed.
        val note = views.first { VaultModel.classify(it.fields, it.customData) == null }
        val binned = views.first { it.inRecycleBin }
        val small = VaultIndex.build(listOf(note, binned), "d")
        assertEquals(2, small.total)
        assertEquals(listOf(binned.id), small.entries.map { it.id })
        assertEquals(emptyList<IndexEntry>(), small.ownerEntries())
    }

    @Test fun theRootAndModificationTimesSurviveJsonAndAnOlderIndexReadsWithoutThem() {
        val db = keepassxcDatabase()
        val views = VaultFile.views(db)
        val index = VaultIndex.build(views, "digest-of-the-file", VaultIndex.rootOf(db))
        assertEquals(VaultModel.hexId(db.content.group.uuid), index.root)
        assertTrue(index.entries.all { it.modified > 0L && it.modified % 1000 == 0L })
        assertEquals(views.associate { it.id to it.modified }.filterKeys { id -> index.entries.any { it.id == id } },
            index.entries.associate { it.id to it.modified })
        val read = VaultIndex.fromJson(index.toJson())
        assertEquals(index, read)
        assertEquals(index.root, read.root)

        // An index an earlier build wrote, with the group tree and no root or times, reads at v 1 with what it has; the
        // missing root is what makes the next open rebuild it (VaultSequence).
        assertEquals(1, JSONObject(index.toJson()).getInt("v"))
        val older = JSONObject(index.toJson())
        older.remove("root")
        older.put("groups", JSONArray().put(JSONObject().put("id", index.root).put("name", "Root")))
        val entries = older.getJSONArray("entries")
        for (i in 0 until entries.length()) entries.getJSONObject(i).put("hidden", true).put("groupId", index.root).remove("modified")
        val fallback = VaultIndex.fromJson(older.toString())
        assertEquals("", fallback.root)
        assertFalse(fallback.toJson().contains("groups"))
        assertTrue(fallback.entries.all { it.modified == 0L })
        assertEquals(index.entries.map { it.id }, fallback.entries.map { it.id })
        assertEquals(VaultIndex("d", emptyList()), VaultIndex.fromJson("{\"v\":1,\"digest\":\"d\",\"entries\":[]}"))
    }

    // ---- Helpers ------------------------------------------------------------

    /** keepassxc-password.kdbx with the app added to every login and card but one of each. */
    private fun keepassxcIndex(): VaultIndex = VaultIndex.build(VaultFile.views(keepassxcDatabase()), "digest-of-the-file")

    private fun keepassxcDatabase(): KeePassDatabase {
        val bytes = javaClass.getResourceAsStream("/kdbx/keepassxc/keepassxc-password.kdbx")!!.use { it.readBytes() }
        return VaultFile.decode(bytes, Credentials.from(EncryptedValue.fromString("fsb-fixture-password")), own = false)
            .modifyEntries {
                val text = VaultModel.textOf(fields)
                val kind = VaultModel.classify(text, customData.mapValues { it.value.value })
                if (kind == null || VaultModel.fieldText(text, "Title") in noApp) this
                else copy(fields = VaultModel.withApp(fields, app))
            }
    }

    private companion object {
        val FIXTURE_SECRETS = listOf(
            "canary-password-example", "canary-password-example-old", "canary-security-answer", "canary-notes-recovery-codes",
            "canary-password-hidden", "canary-password-skip", "canary-password-legacy", "canary-password-binned",
            "canary-password-cli", "canary-notes-wifi", "canary-password-keyfile", "canary-password-tabs", "col1\tcol2",
            "JBSWY3DPEHPK3PXP", "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
            "4242424242424242", "5555555555554444", "5555 5555 5555 4444", "378282246310005", "6011111111111117", "4111111111111111",
        )
    }
}
