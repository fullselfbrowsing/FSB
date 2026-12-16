package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.modifyContent
import app.keemobile.kotpass.database.modifiers.modifyGroup
import app.keemobile.kotpass.database.modifiers.modifyMeta
import app.keemobile.kotpass.database.modifiers.modifyParentGroup
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.Group
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.util.UUID

/**
 * Edit, draft and Show's read on real kotpass databases: the entry keeps its place and UUID, its old copy goes into
 * its history as FSB's pushHistory puts it there, a new group moves it, and the reads change nothing.
 */
class VaultEditTest {
    private val key = ByteArray(VaultFile.KEY_BYTES) { 7 }
    private val app = "com.example.mail"
    private val shop = "com.example.shop"
    private val old = Instant.parse("2020-01-02T03:04:05Z")

    /** The vault: three logins in FSB's save group and one card in Work. */
    private class Vault(val db: KeePassDatabase, val logins: List<String>, val card: String, val save: UUID, val work: UUID)

    private fun vault(): Vault {
        var db = VaultFile.create(key, KeyCopies())
        val (withSave, save) = VaultModel.saveGroup(db)
        val work = Group(uuid = UUID.randomUUID(), name = "Work")
        db = withSave.modifyParentGroup { copy(groups = groups + work) }
        val logins = listOf("ada", "bob", "cy").map { user ->
            val created = VaultModel.createLogin(db, LoginInput(title = "Mail $user", username = user, password = "pw-$user",
                notes = "notes-$user", app = app))
            db = created.db
            created.id
        }
        val card = VaultModel.createCard(db, CardInput(nickname = "Everyday", cardholderName = "Ada Lovelace",
            cardNumber = "4242 4242 4242 4242", expiryMonth = "08", expiryYear = "2029", cvv = "987",
            billingName = "Ada L", addressLine1 = "1 Main Street", city = "Springfield", postalCode = "62701",
            country = "US", app = shop), group = work.uuid)
        db = card.db
        // Every entry last changed long ago, so an edit's new time is always later, whatever the clock's second.
        db = db.modifyGroup(save) { copy(entries = entries.map(::aged)) }.modifyGroup(work.uuid) { copy(entries = entries.map(::aged)) }
        return Vault(db, logins, card.id, save, work.uuid)
    }

    private fun aged(entry: Entry): Entry = entry.copy(times = entry.times?.copy(lastModificationTime = old))

    private fun group(db: KeePassDatabase, uuid: UUID): Group {
        val stack = ArrayDeque(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val next = stack.removeLast()
            if (next.uuid == uuid) return next
            stack.addAll(next.groups)
        }
        error("no group")
    }

    private fun entry(db: KeePassDatabase, id: String): Entry =
        VaultFile.views(db).single { it.id == id }.let { view ->
            val stack = ArrayDeque(listOf(db.content.group))
            while (stack.isNotEmpty()) {
                val next = stack.removeLast()
                next.entries.firstOrNull { it.uuid.toString() == view.id }?.let { return it }
                stack.addAll(next.groups)
            }
            error("no entry")
        }

    private fun hex(uuid: UUID) = VaultModel.hexId(uuid)

    private fun edited(db: KeePassDatabase, id: String, login: LoginInput? = null, card: CardInput? = null,
        groupId: String? = null, expected: Long? = null): KeePassDatabase {
        val (result, next) = VaultEdits.edit(db, id, login, card, groupId, expected)
        assertEquals(EditResult.Updated, result)
        return checkNotNull(next)
    }

    @Test fun anEditKeepsTheEntrysPlaceAndUuidAndSetsItsModificationTime() {
        val vault = vault()
        val before = group(vault.db, vault.save).entries.map { it.uuid.toString() }
        val next = edited(vault.db, vault.logins[1], login = LoginInput(username = "bobby"))
        assertEquals(before, group(next, vault.save).entries.map { it.uuid.toString() })
        val view = VaultFile.views(next).single { it.id == vault.logins[1] }
        assertEquals("bobby", view.fields[VaultModel.Fields.USERNAME])
        assertTrue(view.modified > old.toEpochMilli())
        assertEquals(VaultModel.modifiedOf(entry(next, vault.logins[1])), view.modified)
        assertEquals(0L, view.modified % 1000)
        // The others are as they were.
        assertEquals(old.toEpochMilli(), VaultFile.views(next).single { it.id == vault.logins[0] }.modified)
    }

    @Test fun theOldCopyGoesIntoTheHistoryWithNoHistoryOfItsOwn() {
        val vault = vault()
        val id = vault.logins[0]
        var db = edited(vault.db, id, login = LoginInput(username = "ada2"))
        db = edited(db, id, login = LoginInput(username = "ada3"))
        val history = entry(db, id).history
        assertEquals(2, history.size)
        assertTrue(history.all { it.history.isEmpty() })
        assertEquals(listOf("ada", "ada2"), history.map { it.fields[VaultModel.Fields.USERNAME]?.content })
        assertEquals(old, history[0].times?.lastModificationTime)
        // The history keeps the password the copy had.
        assertEquals("pw-ada", history[0].fields[VaultModel.Fields.PASSWORD]?.content)
    }

    @Test fun theHistoryIsTrimmedToHistoryMaxItemsAndMinusOneKeepsAll() {
        val vault = vault()
        val id = vault.logins[0]
        var db = vault.db.modifyMeta { copy(historyMaxItems = 2) }
        for (name in listOf("a1", "a2", "a3", "a4")) db = edited(db, id, login = LoginInput(username = name))
        assertEquals(listOf("a2", "a3"), entry(db, id).history.map { it.fields[VaultModel.Fields.USERNAME]?.content })

        var all = vault.db.modifyMeta { copy(historyMaxItems = -1) }
        for (name in listOf("a1", "a2", "a3", "a4")) all = edited(all, id, login = LoginInput(username = name))
        assertEquals(4, entry(all, id).history.size)

        var none = vault.db.modifyMeta { copy(historyMaxItems = 0) }
        none = edited(none, id, login = LoginInput(username = "a1"))
        assertTrue(entry(none, id).history.isEmpty())
    }

    @Test fun aNewGroupMovesTheEntryAndMarksItsLocationChange() {
        val vault = vault()
        val id = vault.logins[2]
        val next = edited(vault.db, id, login = LoginInput(title = "Moved"), groupId = hex(vault.work))
        assertFalse(group(next, vault.save).entries.any { it.uuid.toString() == id })
        val moved = group(next, vault.work).entries.single { it.uuid.toString() == id }
        assertEquals(vault.save, moved.previousParentGroup)
        assertNotNull(moved.times?.locationChanged)
        assertTrue(checkNotNull(moved.times?.locationChanged) > old)
        assertEquals("Moved", moved.fields[VaultModel.Fields.TITLE]?.content)
        assertEquals(listOf(VaultModel.hexId(next.content.group.uuid), hex(vault.work)),
            VaultFile.views(next).single { it.id == id }.groupIds)
        // The same group, by id, moves nothing.
        val stays = edited(vault.db, id, login = LoginInput(title = "Kept"), groupId = hex(vault.save))
        assertEquals(3, group(stays, vault.save).entries.size)
        assertNull(entry(stays, id).previousParentGroup)
    }

    @Test fun anEditAMoveAndAnAddLeaveEveryGroupsTimesAsTheyWere() {
        val vault = vault()
        // Every group last changed long ago, as a rename made in KeePassXC and then imported would leave it.
        fun aged(group: Group): Group = group.copy(times = group.times?.copy(lastModificationTime = old, lastAccessTime = old),
            groups = group.groups.map(::aged))
        val db = vault.db.modifyContent { copy(group = aged(group)) }
        fun times(next: KeePassDatabase) = listOf(next.content.group.uuid, vault.save, vault.work).associateWith {
            if (it == next.content.group.uuid) next.content.group.times else group(next, it).times
        }
        val before = times(db)
        assertTrue(before.values.all { it?.lastModificationTime == old })
        // An edit in place.
        assertEquals(before, times(edited(db, vault.logins[0], login = LoginInput(username = "ada2"))))
        // A move: the entry's location changes, and neither group's, nor the root's, time does.
        val moved = edited(db, vault.logins[1], login = LoginInput(title = "Moved"), groupId = hex(vault.work))
        assertEquals(before, times(moved))
        assertEquals(vault.save, entry(moved, vault.logins[1]).previousParentGroup)
        // A new login in the save group, and a card in Work.
        assertEquals(before, times(VaultModel.createLogin(db, LoginInput(title = "New", username = "new", password = "pw", app = app)).db))
        assertEquals(before, times(VaultModel.createCard(db, CardInput(cardNumber = "4111 1111 1111 1111", expiryMonth = "01",
            expiryYear = "2031"), group = vault.work).db))
        // Every other group, and every entry the edit did not touch, is the same object as before.
        val edited = edited(db, vault.logins[0], login = LoginInput(username = "ada3"))
        assertTrue(group(edited, vault.work) === group(db, vault.work))
        assertTrue(entry(edited, vault.logins[2]) === entry(db, vault.logins[2]))
    }

    @Test fun aBlankedBillingFieldIsClearedUnderEveryNameItIsReadBy() {
        val vault = vault()
        // The card as an older FSB stored it: the postal code under BillingZIP, the alias, not BillingPostalCode.
        val older = vault.db.modifyGroup(vault.work) {
            copy(entries = entries.map {
                if (it.uuid.toString() != vault.card) it
                else it.copy(fields = it.fields - VaultModel.CardFields.BILLING_POSTAL_CODE + ("BillingZIP" to EntryValue.Plain("62701")))
            })
        }
        val view = { db: KeePassDatabase -> VaultFile.views(db).single { it.id == vault.card } }
        assertEquals("62701", VaultModel.cardValue(view(older), CardField.BillingPostalCode))
        val next = edited(older, vault.card, card = CardInput(postalCode = ""))
        assertEquals("", VaultModel.cardValue(view(next), CardField.BillingPostalCode))
        assertFalse(entry(next, vault.card).fields.containsKey("BillingZIP"))
        assertFalse(entry(next, vault.card).fields.containsKey(VaultModel.CardFields.BILLING_POSTAL_CODE))
        // A value typed in is stored under the canonical name, and read first.
        val typed = edited(older, vault.card, card = CardInput(postalCode = "10001"))
        assertEquals("10001", VaultModel.cardValue(view(typed), CardField.BillingPostalCode))
        assertEquals("10001", entry(typed, vault.card).fields[VaultModel.CardFields.BILLING_POSTAL_CODE]?.content)
        // Every other billing field is as it was.
        assertEquals("Springfield", VaultModel.cardValue(view(next), CardField.BillingCity))
    }

    @Test fun anEditThatLeavesTheGroupAloneKeepsAMoveMadeSinceItsDraft() {
        val vault = vault()
        val id = vault.logins[0]
        // Read for the form while in the save group, then moved to Work elsewhere; no entry time moves with it.
        val draft = checkNotNull(VaultEdits.draftOf(vault.db, id))
        val movedSince = GroupTree.moveEntry(vault.db, vault.save, UUID.fromString(id), vault.work)
        // The form sends no group when its select was not touched, so the save leaves the entry in Work.
        val next = edited(movedSince, id, login = LoginInput(username = "ada2"), groupId = null, expected = draft.modified)
        assertTrue(group(next, vault.work).entries.any { it.uuid.toString() == id })
        assertFalse(group(next, vault.save).entries.any { it.uuid.toString() == id })
    }

    @Test fun aStaleTimeOrAMissingGroupIsAConflictAndAnUnknownOrBinnedEntryIsGone() {
        val vault = vault()
        val id = vault.logins[0]
        val draft = checkNotNull(VaultEdits.draftOf(vault.db, id))
        assertEquals(old.toEpochMilli(), draft.modified)
        assertEquals(EditResult.Updated, VaultEdits.edit(vault.db, id, LoginInput(username = "x"), null, null, draft.modified).first)
        assertEquals(EditResult.Conflict to null, VaultEdits.edit(vault.db, id, LoginInput(username = "x"), null, null, draft.modified + 1000))
        assertEquals(EditResult.Conflict to null, VaultEdits.edit(vault.db, id, LoginInput(username = "x"), null, "0".repeat(32), null))
        assertEquals(EditResult.Gone to null, VaultEdits.edit(vault.db, UUID.randomUUID().toString(), LoginInput(username = "x"), null, null, null))
        assertEquals(EditResult.Gone to null, VaultEdits.edit(vault.db, "not-a-uuid", LoginInput(username = "x"), null, null, null))
        // A login edit on a card, or a card edit on a login, finds no entry of that kind.
        assertEquals(EditResult.Gone to null, VaultEdits.edit(vault.db, vault.card, LoginInput(username = "x"), null, null, null))
        assertEquals(EditResult.Gone to null, VaultEdits.edit(vault.db, id, null, CardInput(nickname = "x"), null, null))

        // With Work as the Recycle Bin, the card in it is gone and Work is no group to move to.
        val binned = vault.db.modifyMeta { copy(recycleBinUuid = vault.work) }
        assertEquals(EditResult.Gone to null, VaultEdits.edit(binned, vault.card, null, CardInput(nickname = "x"), null, null))
        assertEquals(EditResult.Conflict to null, VaultEdits.edit(binned, id, LoginInput(username = "x"), null, hex(vault.work), null))
        assertNull(VaultEdits.draftOf(binned, vault.card))
        assertNull(VaultEdits.secretOf(binned, vault.card))
    }

    @Test fun aBlankPasswordAndABlankCodeKeepWhatIsSaved() {
        val vault = vault()
        val login = edited(vault.db, vault.logins[0], login = LoginInput(username = "ada", password = null))
        assertEquals("pw-ada", VaultEdits.secretOf(login, vault.logins[0]))
        val card = edited(vault.db, vault.card, card = CardInput(billingName = "Ada Lovelace", cvv = null, cardNumber = null))
        val view = VaultFile.views(card).single { it.id == vault.card }
        assertEquals("987", VaultModel.cardValue(view, CardField.Cvv))
        assertEquals("4242424242424242", VaultEdits.secretOf(card, vault.card))
        assertEquals("Ada Lovelace", VaultModel.cardValue(view, CardField.BillingName))
        // "" clears a billing field, as FSB's writer does.
        val cleared = edited(vault.db, vault.card, card = CardInput(city = ""))
        assertEquals("", VaultModel.cardValue(VaultFile.views(cleared).single { it.id == vault.card }, CardField.BillingCity))
    }

    @Test fun draftAndRevealOnlyRead() {
        val vault = vault()
        val before = VaultFile.views(vault.db)
        val draft = VaultOps.draft(vault.card)(vault.db)
        assertNull(draft.changed)
        assertTrue(draft.legacyIds.isEmpty())
        val reveal = VaultOps.reveal(vault.logins[1])(vault.db)
        assertNull(reveal.changed)
        assertEquals("pw-bob", reveal.value.value)
        assertEquals("4242424242424242", VaultOps.reveal(vault.card)(vault.db).value.value)
        assertNull(VaultOps.reveal(UUID.randomUUID().toString())(vault.db).value.value)
        assertNull(VaultOps.draft("not-a-uuid")(vault.db).value.value)
        assertEquals(before, VaultFile.views(vault.db))
        assertEquals("Found", reveal.value.toString())
        // An edit that is not Updated has nothing to save.
        val conflict = VaultOps.edit(vault.logins[0], LoginInput(username = "x"), null, null, 1L)(vault.db)
        assertEquals(EditResult.Conflict, conflict.value)
        assertNull(conflict.changed)
        assertNotNull(VaultOps.edit(vault.logins[0], LoginInput(username = "x"), null, null, null)(vault.db).changed)
    }

    @Test fun draftsHoldFsbsFormValuesAndNeverASecret() {
        val vault = vault()
        val login = checkNotNull(VaultEdits.draftOf(vault.db, vault.logins[0]))
        assertEquals(VaultKind.Login, login.kind)
        assertEquals(listOf(app), login.apps)
        assertEquals("Mail ada", login.title)
        assertEquals("ada", login.username)
        assertEquals("notes-ada", login.notes)
        assertEquals(hex(vault.save), login.groupId)

        val card = checkNotNull(VaultEdits.draftOf(vault.db, vault.card))
        assertEquals(VaultKind.Card, card.kind)
        assertEquals(listOf(shop), card.apps)
        assertEquals("Everyday", card.nickname)
        assertEquals("Ada Lovelace", card.holder)
        assertEquals("08", card.expiryMonth)
        assertEquals("2029", card.expiryYear)
        assertEquals("Ada L", card.billingName)
        assertEquals("1 Main Street", card.addressLine1)
        assertEquals("", card.addressLine2)
        assertEquals("Springfield", card.city)
        assertEquals("62701", card.postalCode)
        assertEquals("US", card.country)
        assertEquals("visa", card.cardBrand)
        assertEquals("4242", card.last4)
        assertTrue(card.hasCvv)
        assertEquals(hex(vault.work), card.groupId)

        for (draft in listOf(login, card)) {
            val text = draft.toString()
            for (value in listOf("Mail ada", "ada", "notes-ada", "pw-ada", "Everyday", "Ada Lovelace", "08", "2029",
                "1 Main Street", "Springfield", "62701", "4242", "987", "visa", app, shop, draft.id, draft.groupId)) {
                assertFalse("$value in $text", text.contains(value))
            }
        }
        // A title that holds the card's number reads as empty, as it does for agents.
        val leaky = VaultModel.createCard(vault.db, CardInput(nickname = "4242 4242 4242 4242 card",
            cardNumber = "4242424242424242", expiryMonth = "1", expiryYear = "2030", app = shop))
        assertEquals("", checkNotNull(VaultEdits.draftOf(leaky.db, leaky.id)).nickname)
    }

    @Test fun anEditedVaultEncodesAndReopensWithTheSameIds() {
        val vault = vault()
        var db = edited(vault.db, vault.logins[0], login = LoginInput(username = "ada2", password = "new-pw"))
        db = edited(db, vault.card, card = CardInput(nickname = "Daily", expiryMonth = "09", expiryYear = "2031"),
            groupId = hex(vault.save))
        val reopened = VaultFile.open(VaultFile.encode(db), key, KeyCopies())
        assertEquals(VaultFile.views(db).map { it.id }.toSet(), VaultFile.views(reopened).map { it.id }.toSet())
        // Times are whole seconds in the file, so the edit's time reads back the same.
        assertEquals(VaultFile.views(db).associate { it.id to it.modified }, VaultFile.views(reopened).associate { it.id to it.modified })
        assertEquals("new-pw", VaultEdits.secretOf(reopened, vault.logins[0]))
        assertEquals(1, entry(reopened, vault.logins[0]).history.size)
        val card = checkNotNull(VaultEdits.draftOf(reopened, vault.card))
        assertEquals("Daily", card.nickname)
        assertEquals("09", card.expiryMonth)
        assertEquals(hex(vault.save), card.groupId)
    }

    @Test fun addingToAGroupNeedsOneOutsideTheRecycleBin() {
        val vault = vault()
        val added = VaultOps.addLogin(LoginInput(username = "dee", password = "pw", app = app), hex(vault.work))(vault.db)
        assertEquals(hex(vault.work), VaultFile.views(checkNotNull(added.changed)).single { it.id == added.value }.groupId)
        val saved = VaultOps.addCard(CardInput(cardNumber = "4111111111111111", expiryMonth = "1", expiryYear = "2030", app = shop))(vault.db)
        assertEquals(hex(vault.save), VaultFile.views(checkNotNull(saved.changed)).single { it.id == saved.value }.groupId)
        val binned = vault.db.modifyMeta { copy(recycleBinUuid = vault.work) }
        for (target in listOf(hex(vault.work), "0".repeat(32), "not hex")) {
            val refused = runCatching { VaultOps.addLogin(LoginInput(username = "dee", app = app), target)(binned) }
            assertTrue(target, refused.exceptionOrNull() is VaultInvalid)
        }
    }
}
