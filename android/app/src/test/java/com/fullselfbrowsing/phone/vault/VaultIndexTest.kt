package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.modifyEntries
import app.keemobile.kotpass.database.modifiers.modifyGroup
import app.keemobile.kotpass.models.CustomDataValue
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
        // Built as VaultSequence builds it, the group tree included, so the groups JSON is scanned too.
        val db = keepassxcDatabase()
        val index = VaultIndex.build(VaultFile.views(db), "digest-of-the-file", VaultIndex.groupsOf(db))
        assertTrue(index.groups.isNotEmpty())
        val json = index.toJson()
        // Nothing beside the entries and the tree: every top-level key, and every key a group may have.
        assertEquals(setOf("v", "digest", "total", "entries", "groups"), JSONObject(json).keys().asSequence().toSet())
        val tree = JSONObject(json).getJSONArray("groups")
        assertEquals(index.groups.size, tree.length())
        for (i in 0 until tree.length()) {
            val keys = tree.getJSONObject(i).keys().asSequence().toSet()
            assertTrue("$keys", setOf("id", "name", "parent", "depth", "bin", "save", "entries").containsAll(keys))
        }
        // FSB's FIXTURE_SECRETS (tests/helpers/kdbx-fixtures.js), and the billing values.
        for (secret in FIXTURE_SECRETS + listOf("1 Main Street", "Flat 2", "Springfield", "62701", "canary")) {
            assertFalse(secret, json.contains(secret))
        }
        // Short secrets (CVVs, PINs) are checked by key, as FSB checks them.
        val allowed = setOf("id", "apps", "kind", "title", "username", "group", "groupId", "groupIds", "hidden",
            "binned", "cardBrand", "last4", "holder", "expiry", "has", "modified")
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
                    assertFalse(title, index.agentEntries(pkg, kind, emptySet()).any { it.id == entry.id })
                }
            }
        }
        assertEquals(
            setOf("Example", "Legacy TOTP", "Added by CLI"),
            index.agentEntries(app, VaultKind.Login, emptySet()).map { it.title }.toSet(),
        )
        assertEquals(
            setOf("Everyday Visa", "KeePassDX card", "Bitwarden card"),
            index.agentEntries(app, VaultKind.Card, emptySet()).map { it.title }.toSet(),
        )
        assertEquals(emptyList<IndexEntry>(), index.agentEntries("com.example.other", VaultKind.Login, emptySet()))
    }

    @Test fun hiddenBinnedAndDeniedEntriesAreIndexedButNotAgentEntries() {
        val index = keepassxcIndex()
        val hidden = index.entries.single { it.title == "Hidden from browsers" }
        val binned = index.entries.single { it.title == "Old login" }
        assertTrue(hidden.hidden)
        assertTrue(binned.hidden)
        assertEquals(listOf(app), hidden.apps)
        assertEquals(listOf(app), binned.apps)
        val logins = index.agentEntries(app, VaultKind.Login, emptySet()).map { it.id }
        assertFalse(hidden.id in logins)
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

        val web = "7ac654b7615c525ba4bb8c563c3f43eb"
        val cards = "fcb45c3ee5cc5723a3f01dec6289706c"
        val root = "00331c882d4b51beb1e49fc83922ee76"
        assertEquals(emptyList<IndexEntry>(), index.agentEntries(app, VaultKind.Login, setOf(web)))
        assertEquals(3, index.agentEntries(app, VaultKind.Card, setOf(web)).size)
        assertEquals(emptyList<IndexEntry>(), index.agentEntries(app, VaultKind.Card, setOf(cards)))
        // Denying the root covers only the entries directly in it.
        assertEquals(3, index.agentEntries(app, VaultKind.Login, setOf(root)).size)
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

    @Test fun groupsAndModificationTimesSurviveJsonAndAnOlderIndexReadsWithoutThem() {
        val db = keepassxcDatabase()
        val views = VaultFile.views(db)
        val index = VaultIndex.build(views, "digest-of-the-file", VaultIndex.groupsOf(db))
        assertTrue(index.groups.isNotEmpty())
        assertTrue(index.entries.all { it.modified > 0L && it.modified % 1000 == 0L })
        assertEquals(views.associate { it.id to it.modified }.filterKeys { id -> index.entries.any { it.id == id } },
            index.entries.associate { it.id to it.modified })
        val read = VaultIndex.fromJson(index.toJson())
        assertEquals(index, read)
        assertEquals(index.groups, read.groups)
        // The root has no parent key; every other group names its parent.
        val tree = JSONObject(index.toJson()).getJSONArray("groups")
        assertFalse(tree.getJSONObject(0).has("parent"))
        for (i in 1 until tree.length()) assertTrue(tree.getJSONObject(i).has("parent"))
        assertEquals(setOf("id", "name", "parent", "depth", "bin", "save", "entries"), tree.getJSONObject(1).keys().asSequence().toSet())

        // An index written before groups and times were kept reads with empty defaults, still at v 1.
        assertEquals(1, JSONObject(index.toJson()).getInt("v"))
        val older = JSONObject(index.toJson())
        older.remove("groups")
        val entries = older.getJSONArray("entries")
        for (i in 0 until entries.length()) entries.getJSONObject(i).remove("modified")
        val fallback = VaultIndex.fromJson(older.toString())
        assertEquals(emptyList<IndexGroup>(), fallback.groups)
        assertTrue(fallback.entries.all { it.modified == 0L })
        assertEquals(index.entries.map { it.id }, fallback.entries.map { it.id })
        assertEquals(VaultIndex("d", emptyList()), VaultIndex.fromJson("{\"v\":1,\"digest\":\"d\",\"entries\":[]}"))
    }

    @Test fun groupsOfMarksTheBinTheSaveGroupDepthParentsAndCounts() {
        val (withSave, save) = VaultModel.saveGroup(keepassxcDatabase())
        val db = withSave
        val groups = VaultIndex.groupsOf(db)
        val views = VaultFile.views(db)
        val root = groups.first()
        assertEquals(VaultModel.hexId(db.content.group.uuid), root.id)
        assertEquals(null, root.parentId)
        assertEquals(0, root.depth)
        assertFalse(root.binned)
        // Every group once, each after its parent, one deeper.
        assertEquals(groups.size, groups.map { it.id }.toSet().size)
        for ((at, group) in groups.withIndex().drop(1)) {
            val parent = groups.indexOfFirst { it.id == group.parentId }
            assertTrue(group.name, parent in 0 until at)
            assertEquals(groups[parent].depth + 1, group.depth)
        }
        // Counts are the entries directly in each group, every kind.
        for (group in groups) assertEquals(group.name, views.count { it.groupId == group.id }, group.entries)
        assertEquals(views.size, groups.sumOf { it.entries })
        // The Recycle Bin and anything inside it are binned; nothing else is.
        val bin = VaultModel.hexId(checkNotNull(db.content.meta.recycleBinUuid))
        val binned = groups.filter { it.binned }.map { it.id }.toSet()
        assertTrue(bin in binned)
        for (group in groups) {
            var up: IndexGroup? = group
            var inBin = false
            while (up != null) {
                if (up.id == bin) inBin = true
                up = groups.firstOrNull { it.id == up?.parentId }
            }
            assertEquals(group.name, inBin, group.binned)
        }
        for (view in views) assertEquals(view.inRecycleBin, view.groupId in binned)
        // The save group is the one marked FSB_SaveGroup outside the bin.
        assertEquals(listOf(VaultModel.hexId(save)), groups.filter { it.save }.map { it.id })
        assertEquals(VaultModel.SAVE_GROUP_NAME, groups.single { it.save }.name)
        // A save group marked inside the bin is not the save group.
        val binnedSave = keepassxcDatabase().let { file ->
            file.modifyGroup(checkNotNull(file.content.meta.recycleBinUuid)) {
                copy(customData = customData + (VaultModel.CustomData.SAVE_GROUP to CustomDataValue("1")))
            }
        }
        assertTrue(VaultIndex.groupsOf(binnedSave).none { it.save })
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
