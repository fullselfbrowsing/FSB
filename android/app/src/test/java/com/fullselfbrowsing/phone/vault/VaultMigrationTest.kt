package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.models.EntryValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.SecureRandom
import java.util.UUID

/** The move of the earlier vault's entries into the vault file, as pure functions over a database. */
class VaultMigrationTest {
    private val random = SecureRandom()

    private fun empty(): KeePassDatabase = VaultFile.create(ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes), KeyCopies())

    private fun id() = UUID.randomUUID().toString()

    private fun login(id: String = id(), app: String = MAIL) = LegacyRecord(id, app, VaultKind.Login, "ada@example.com", "pw-$id")

    private fun card(number: String, id: String = id(), app: String = SHOP) = LegacyRecord(id, app, VaultKind.Card, "", number)

    private fun entryOf(db: KeePassDatabase, legacyId: String) =
        db.content.group.groups.flatMap { it.entries }.single { it.customData[VaultModel.CustomData.LEGACY_KEY]?.value == legacyId }

    @Test fun aLoginIsTitledWithItsAppsLabelOrElseItsPackage() {
        val labelled = login()
        val unlabelled = login(app = "com.example.chat")
        val result = VaultMigration.migrate(empty(), listOf(labelled, unlabelled)) { if (it == MAIL) "Mail" else null }
        assertEquals(2, result.value)
        val db = checkNotNull(result.changed)
        val views = VaultFile.views(db)
        val mail = views.single { it.customData[VaultModel.CustomData.LEGACY_KEY] == labelled.id }
        val chat = views.single { it.customData[VaultModel.CustomData.LEGACY_KEY] == unlabelled.id }
        assertEquals("Mail", mail.fields[VaultModel.Fields.TITLE])
        assertEquals("com.example.chat", chat.fields[VaultModel.Fields.TITLE])
        assertEquals("ada@example.com", mail.fields[VaultModel.Fields.USERNAME])
        assertEquals("pw-${labelled.id}", mail.fields[VaultModel.Fields.PASSWORD])
        assertEquals("androidapp://$MAIL", mail.fields[VaultModel.Fields.URL])
        assertEquals(VaultKind.Login, VaultModel.classify(mail.fields, mail.customData))
        assertEquals(listOf(MAIL), VaultModel.appsOf(mail.fields))
        // The password is protected in the file.
        assertTrue(entryOf(db, labelled.id).fields[VaultModel.Fields.PASSWORD] is EntryValue.Encrypted)
        assertEquals(listOf(labelled.id, unlabelled.id), result.legacyIds)
    }

    @Test fun aNumberOnlyCardKeepsItsBrandAndTitle() {
        val record = card("4111111111111111")
        val db = checkNotNull(VaultMigration.migrate(empty(), listOf(record)) { "Shop" }.changed)
        val view = VaultFile.views(db).single()
        assertEquals("Visa 1111", view.fields[VaultModel.Fields.TITLE])
        assertEquals("4111111111111111", view.fields[VaultModel.CardFields.NUMBER])
        assertEquals("Visa", view.fields[VaultModel.CardFields.TYPE])
        assertEquals("androidapp://$SHOP", view.fields[VaultModel.Fields.URL])
        assertEquals(record.id, view.customData[VaultModel.CustomData.LEGACY_KEY])
        // No holder and no expiry: the earlier vault never stored them.
        assertNull(view.fields[VaultModel.CardFields.HOLDER])
        assertNull(view.fields[VaultModel.CardFields.EXPIRY])
        assertNull(view.expiresAt)
    }

    @Test fun aLegacyCardThatFailsTheLuhnCheckStillMoves() {
        val record = card("4111111111111112")
        val result = VaultMigration.migrate(empty(), listOf(record)) { null }
        assertEquals(1, result.value)
        val db = checkNotNull(result.changed)
        val entry = entryOf(db, record.id)
        assertEquals(VaultModel.CARD_LAYOUT, entry.customData[VaultModel.CustomData.LAYOUT]?.value)
        val number = entry.fields[VaultModel.CardFields.NUMBER]
        assertTrue(number is EntryValue.Encrypted)
        assertEquals("4111111111111112", number?.content)
        assertEquals("Visa", entry.fields[VaultModel.CardFields.TYPE]?.content)
        assertEquals("Visa 1112", entry.fields[VaultModel.Fields.TITLE]?.content)

        val view = VaultFile.views(db).single()
        assertEquals(VaultKind.Card, VaultModel.classify(view.fields, view.customData))
        val indexed = VaultIndex.build(VaultFile.views(db), "digest").entries.single()
        assertEquals(VaultKind.Card, indexed.kind)
        assertEquals("visa", indexed.cardBrand)
        assertEquals("1112", indexed.last4)
        assertEquals(listOf(SHOP), indexed.apps)
        assertEquals(listOf(record.id), result.legacyIds)
    }

    @Test fun recordsAlreadyMovedAreSkippedAndStillListedForRemoval() {
        val first = login()
        val second = card("5555555555554444")
        val once = VaultMigration.migrate(empty(), listOf(first), { "Mail" })
        val db = checkNotNull(once.changed)

        val again = VaultMigration.migrate(db, listOf(first, second)) { "Mail" }
        assertEquals(1, again.value)
        assertEquals(listOf(first.id, second.id), again.legacyIds)
        val after = checkNotNull(again.changed)
        assertEquals(2, VaultFile.views(after).size)

        // A rerun with everything moved writes nothing and still names every id the file carries.
        val rerun = VaultMigration.migrate(after, listOf(first, second)) { "Mail" }
        assertEquals(0, rerun.value)
        assertNull(rerun.changed)
        assertEquals(listOf(first.id, second.id), rerun.legacyIds)
    }

    @Test fun aRecordTheWriterRefusesIsLeftOutAndItsKeyStays() {
        val good = login()
        val badNumber = card("12345")
        val badApp = login(app = "not a package")
        val result = VaultMigration.migrate(empty(), listOf(good, badNumber, badApp)) { null }
        assertEquals(1, result.value)
        assertEquals(listOf(good.id), result.legacyIds)
        assertEquals(1, VaultFile.views(checkNotNull(result.changed)).size)
    }

    @Test fun nothingMovedLeavesTheDatabaseUnchanged() {
        val result = VaultMigration.migrate(empty(), listOf(card("12"))) { null }
        assertEquals(0, result.value)
        assertNull(result.changed)
        assertTrue(result.legacyIds.isEmpty())
    }

    @Test fun legacyKeysKeepDashedUuidsAndDropEveryReservedKey() {
        val uuid = id()
        val keys = listOf(
            uuid,
            VaultIndex.KEY,
            VaultIndex.INDEX,
            VaultIndex.DENIED,
            VaultIndex.AGENT_LOGINS,
            VaultIndex.AGENT_CARDS,
            uuid.uppercase(),
            uuid.replace("-", ""),
            "$uuid.tmp",
            "",
        )
        assertEquals(listOf(uuid), VaultMigration.legacyKeys(keys))
    }

    @Test fun aLegacyRecordNeverPrintsItsValues() {
        val record = LegacyRecord(id(), MAIL, VaultKind.Login, "ada@example.com", "hunter2")
        assertTrue(!record.toString().contains("hunter2") && !record.toString().contains("ada@example.com"))
    }

    private companion object {
        const val MAIL = "com.example.mail"
        const val SHOP = "com.example.shop"
    }
}
