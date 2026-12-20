package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.Credentials
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.modifyMeta
import app.keemobile.kotpass.database.modifiers.modifyParentGroup
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.Group
import app.keemobile.kotpass.models.TimeData
import com.fullselfbrowsing.phone.shell.VaultCopy
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.time.Instant
import java.util.UUID

/**
 * The phone's Lock screen PIN as a hidden, marked entry of the vault file (quick task 261216-tr0, plan 2, R1): what
 * the Vault tab's save writes, the one PIN FSB would ever use, and the three layers that keep it from agents (the
 * hide flag, the index, and fillCheck), on real kotpass databases.
 */
class DevicePinEntryTest {
    private val key = ByteArray(VaultFile.KEY_BYTES) { 7 }

    /** A vault with one login for APP in FSB's save group. */
    private class Vault(val db: KeePassDatabase, val login: String)

    private fun vault(): Vault {
        val created = VaultModel.createLogin(VaultFile.create(key, KeyCopies()),
            LoginInput(title = "Mail", username = "ada", password = "pw-ada", app = APP))
        return Vault(created.db, created.id)
    }

    private fun saved(db: KeePassDatabase, pin: String = PIN): Pair<KeePassDatabase, String> {
        val (result, next) = DevicePinEntry.save(db, null, pin)
        assertEquals(EditResult.Updated, result)
        val changed = checkNotNull(next)
        return changed to DevicePinEntry.ids(changed).single()
    }

    private fun entriesOf(root: Group): List<Entry> = root.entries + root.groups.flatMap(::entriesOf)

    private fun entry(db: KeePassDatabase, id: String): Entry = entriesOf(db.content.group).single { it.uuid.toString() == id }

    private fun saveGroup(db: KeePassDatabase): Group = checkNotNull(VaultModel.findSaveGroup(db))

    /** db with the entry id, which sits in FSB's save group, replaced by change(it) in place. */
    private fun rewrite(db: KeePassDatabase, id: String, change: (Entry) -> Entry): KeePassDatabase =
        GroupTree.rewrite(db, saveGroup(db).uuid) { group ->
            group.copy(entries = group.entries.map { if (it.uuid.toString() == id) change(it) else it })
        }

    /** A marked entry written by hand, as another app or an older file might hold it; group null is the save group. */
    private fun marked(
        db: KeePassDatabase,
        pin: String,
        hide: Boolean = true,
        app: String? = null,
        group: UUID? = null,
    ): Pair<KeePassDatabase, String> {
        val blank = Entry(uuid = UUID.randomUUID())
        var fields = blank.fields + (VaultModel.Fields.TITLE to EntryValue.Plain(DevicePinEntry.TITLE)) +
            (VaultModel.Fields.PASSWORD to EntryValue.Encrypted(EncryptedValue.fromString(pin)))
        if (app != null) fields = fields + (VaultModel.Fields.URL to EntryValue.Plain(VaultModel.ANDROID_APP_SCHEME + app))
        val custom = buildMap {
            put(VaultModel.CustomData.DEVICE_PIN, CustomDataValue("1"))
            if (hide) put(VaultModel.HIDE_ENTRY_KEY, CustomDataValue("true"))
        }
        val entry = blank.copy(fields = fields, customData = custom, times = TimeData.create(Instant.now()))
        val (withGroup, parent) = if (group != null) db to group else VaultModel.saveGroup(db)
        return GroupTree.rewrite(withGroup, parent) { it.copy(entries = it.entries + entry) } to entry.uuid.toString()
    }

    /** db with a Recycle Bin under the root, and that bin's UUID. */
    private fun withBin(db: KeePassDatabase): Pair<KeePassDatabase, UUID> {
        val bin = Group(uuid = UUID.randomUUID(), name = "Recycle Bin")
        return db.modifyParentGroup { copy(groups = groups + bin) }.modifyMeta { copy(recycleBinUuid = bin.uuid) } to bin.uuid
    }

    private fun assertInvalidPin(pin: String, db: KeePassDatabase) {
        try {
            DevicePinEntry.save(db, null, pin)
            fail("\"$pin\" was saved")
        } catch (error: VaultInvalid) {
            assertEquals("pin", error.field)
        }
    }

    // ---- (a) The tab's save -------------------------------------------------

    @Test fun theSaveWritesOneHiddenMarkedEntryInTheSaveGroupWithAProtectedPinAndNoHistory() {
        val vault = vault()
        val (db, id) = saved(vault.db)
        val group = saveGroup(db)
        assertEquals(listOf(vault.login, id), group.entries.map { it.uuid.toString() })
        val written = entry(db, id)
        assertEquals("Lock screen PIN", written.fields.getValue(VaultModel.Fields.TITLE).content)
        val password = written.fields.getValue(VaultModel.Fields.PASSWORD)
        assertTrue("the PIN is a protected value", password is EntryValue.Encrypted)
        assertEquals(PIN, password.content)
        assertEquals("true", written.customData.getValue(VaultModel.HIDE_ENTRY_KEY).value)
        assertEquals("1", written.customData.getValue(VaultModel.CustomData.DEVICE_PIN).value)
        assertEquals("FSB_DevicePin", VaultModel.CustomData.DEVICE_PIN)
        assertTrue(written.history.isEmpty())
        assertTrue(DevicePinEntry.isMarked(written))
        assertArrayEquals(PIN.toCharArray(), DevicePinEntry.pinOf(db))
        // The view agents' code reads: binned no, hidden yes.
        val view = VaultFile.views(db).single { it.id == id }
        assertFalse(VaultModel.isAgentVisible(view))
    }

    // ---- (b) The tab's change -----------------------------------------------

    @Test fun anEditByIdReplacesOnlyThePinKeepsTheUuidAndPlaceEmptiesTheHistoryAndHidesItAgain() {
        val vault = vault()
        var (db, id) = saved(vault.db)
        // A login after it, so its place in the group is checked, not merely last.
        db = VaultModel.createLogin(db, LoginInput(title = "Shop", username = "bo", password = "pw-bo", app = APP)).db
        // As another KeePass app might leave it: an older copy in its history, the hide flag removed, a renamed title
        // and a note.
        db = rewrite(db, id) { old ->
            old.copy(
                fields = old.fields + (VaultModel.Fields.TITLE to EntryValue.Plain("Phone PIN")) +
                    (VaultModel.Fields.NOTES to EntryValue.Plain("kept")),
                customData = old.customData - VaultModel.HIDE_ENTRY_KEY,
                history = listOf(old.copy(history = emptyList())),
            )
        }
        val before = entry(db, id)
        val place = saveGroup(db).entries.indexOfFirst { it.uuid.toString() == id }
        assertEquals(1, place)
        assertEquals(1, before.history.size)

        val (result, next) = DevicePinEntry.save(db, id, "90210")
        assertEquals(EditResult.Updated, result)
        val after = entry(checkNotNull(next), id)
        assertEquals(before.uuid, after.uuid)
        assertEquals(place, saveGroup(next).entries.indexOfFirst { it.uuid.toString() == id })
        assertEquals(3, saveGroup(next).entries.size)
        val password = after.fields.getValue(VaultModel.Fields.PASSWORD)
        assertTrue(password is EntryValue.Encrypted)
        assertEquals("90210", password.content)
        // Only the PIN changed: a title that is not blank and every other field stay.
        assertEquals(before.fields.keys, after.fields.keys)
        for (name in before.fields.keys - VaultModel.Fields.PASSWORD) {
            assertEquals(name, before.fields.getValue(name).content, after.fields.getValue(name).content)
        }
        assertEquals("Phone PIN", after.fields.getValue(VaultModel.Fields.TITLE).content)
        assertEquals("true", after.customData.getValue(VaultModel.HIDE_ENTRY_KEY).value)
        assertEquals("1", after.customData.getValue(VaultModel.CustomData.DEVICE_PIN).value)
        assertTrue("no earlier PIN stays in the file", after.history.isEmpty())
        assertArrayEquals("90210".toCharArray(), DevicePinEntry.pinOf(next))

        // A blank title is filled with the entry's name.
        val untitled = rewrite(next, id) { it.copy(fields = it.fields + (VaultModel.Fields.TITLE to EntryValue.Plain(" "))) }
        val (_, titled) = DevicePinEntry.save(untitled, id, "1234")
        assertEquals("Lock screen PIN", entry(checkNotNull(titled), id).fields.getValue(VaultModel.Fields.TITLE).content)
    }

    // ---- (c) Conflict and Gone ----------------------------------------------

    @Test fun aSecondAddIsAConflictAndAnIdThatIsNotALiveMarkedEntryIsGone() {
        val vault = vault()
        val (db, id) = saved(vault.db)
        assertEquals(EditResult.Conflict to null, DevicePinEntry.save(db, null, "1111"))
        // An id the file does not hold, and one that is not a uuid.
        assertEquals(EditResult.Gone to null, DevicePinEntry.save(db, UUID.randomUUID().toString(), "1111"))
        assertEquals(EditResult.Gone to null, DevicePinEntry.save(db, "not-a-uuid", "1111"))
        // An unmarked login is never rewritten as the PIN.
        assertEquals(EditResult.Gone to null, DevicePinEntry.save(db, vault.login, "1111"))
        // A marked entry in the Recycle Bin is not live.
        val (withBin, bin) = withBin(vault.db)
        val (binned, binnedId) = marked(withBin, "2468", group = bin)
        assertEquals(EditResult.Gone to null, DevicePinEntry.save(binned, binnedId, "1111"))
        assertEquals(listOf(binnedId), DevicePinEntry.markedIds(binned).toList())
        assertTrue(DevicePinEntry.ids(binned).isEmpty())
        // ...so it does not block an add.
        val (result, added) = DevicePinEntry.save(binned, null, "1111")
        assertEquals(EditResult.Updated, result)
        assertArrayEquals("1111".toCharArray(), DevicePinEntry.pinOf(checkNotNull(added)))
        // The first database is unchanged by every refusal.
        assertEquals(listOf(id), DevicePinEntry.ids(db))
    }

    // ---- (d) The PIN rule ---------------------------------------------------

    @Test fun onlyFourToSixteenAsciiDigitsAreAPin() {
        val db = vault().db
        for (pin in listOf("123", "1".repeat(17), "12a4", " 1234", "1234 ", "", "１２３４", "١٢٣٤")) {
            assertFalse(pin, DevicePinEntry.valid(pin))
            assertFalse(pin, DevicePinEntry.valid(pin.toCharArray()))
            assertInvalidPin(pin, db)
        }
        for (pin in listOf("1234", "0".repeat(16), "0123456789012345")) {
            assertTrue(pin, DevicePinEntry.valid(pin))
            assertTrue(pin, DevicePinEntry.valid(pin.toCharArray()))
            assertEquals(EditResult.Updated, DevicePinEntry.save(db, null, pin).first)
        }
        assertEquals(4, DevicePinEntry.MIN_DIGITS)
        assertEquals(16, DevicePinEntry.MAX_DIGITS)
    }

    // ---- (e) The one PIN ----------------------------------------------------

    @Test fun pinOfAnswersOnlyForExactlyOneLiveMarkedEntryWithAValidPin() {
        val vault = vault()
        assertNull("none", DevicePinEntry.pinOf(vault.db))
        val (one, _) = saved(vault.db)
        assertArrayEquals(PIN.toCharArray(), DevicePinEntry.pinOf(one))
        // Two live entries: FSB never guesses which to type.
        val (two, _) = marked(one, "1357")
        assertEquals(2, DevicePinEntry.ids(two).size)
        assertNull("two live", DevicePinEntry.pinOf(two))
        // One in the Recycle Bin and one live: the live one.
        val (withBin, bin) = withBin(vault.db)
        val (binned, _) = marked(withBin, "2468", group = bin)
        val (both, _) = marked(binned, "1357")
        assertArrayEquals("1357".toCharArray(), DevicePinEntry.pinOf(both))
        // A value that is not 4 to 16 ASCII digits, as an imported file may hold.
        val (letters, _) = marked(vault.db, "12ab")
        assertNull("12ab", DevicePinEntry.pinOf(letters))
        // A release build never answers one.
        assertNull(DevicePinEntry.pinFor(false, one))
        assertArrayEquals(PIN.toCharArray(), DevicePinEntry.pinFor(true, one))
    }

    /**
     * Review 2A WR-07, 2B WR-01: the readers find the marked entries from customData and ids alone, by the views' own
     * Recycle Bin rule, and decrypt only the one live marked entry's Password. A nested bin and a group inside it
     * count as binned, as viewsOf says.
     */
    @Test fun theReadersAgreeWithTheViewsAndDecryptOnlyTheOnePin() {
        val vault = vault()
        val (withBin, bin) = withBin(vault.db)
        val inner = Group(uuid = UUID.randomUUID(), name = "Old")
        val nested = GroupTree.rewrite(withBin, bin) { it.copy(groups = it.groups + inner) }
        val (deep, deepId) = marked(nested, "2468", group = inner.uuid)
        val (top, topId) = marked(deep, "1357")
        val views = VaultFile.views(top)
        assertEquals(DevicePinEntry.ids(views), DevicePinEntry.ids(top))
        assertEquals(listOf(topId), DevicePinEntry.ids(top))
        assertEquals(setOf(deepId, topId), DevicePinEntry.markedIds(top))
        assertEquals(views.filter { DevicePinEntry.isMarked(it.customData) }.map { it.id }.toSet(), DevicePinEntry.markedIds(top))
        assertArrayEquals("1357".toCharArray(), DevicePinEntry.pinOf(top))
        // The Entry overload reads the same marker, trimmed.
        for (entry in entriesOf(top.content.group)) {
            assertEquals(DevicePinEntry.isMarked(entry.customData.mapValues { it.value.value }), DevicePinEntry.isMarked(entry))
        }

        // Structurally: no reader builds views or turns fields into text, and pinOf reads one value, once.
        val text = source("vault/DevicePinEntry.kt")
        val readers = text.substringAfter("    fun ids(db: KeePassDatabase)").substringBefore("    fun save(")
            .lines().filterNot { Regex("""^\s*(\*|//|/\*)""").containsMatchIn(it) }.joinToString("\n")
        for (never in listOf("viewsOf", "views(", "textOf", "VaultFile.")) assertFalse(never, readers.contains(never))
        // db.content is the file's tree; any other .content decrypts a value.
        assertEquals(1, Regex("""(?<!db)\.content\b""").findAll(readers).count())
        val pinOf = readers.substringAfter("    fun pinOf(db: KeePassDatabase): CharArray? {").substringBefore("\n    }\n")
        assertTrue(pinOf.indexOf("if (live.size != 1) return null") in 0 until pinOf.indexOf(".content"))
        // The save finds the live entries the same way.
        val save = text.substringAfter("    fun save(").substringBefore("\n    }\n")
        assertFalse(save.contains("viewsOf"))
        assertTrue(save.contains("val live = ids(db)"))
        // A release build decrypts nothing: the gate is checked before pinOf is called.
        assertTrue(text.contains("fun pinFor(debug: Boolean, db: KeePassDatabase): CharArray? = if (debug) pinOf(db) else null"))
        // The run's stale-index check and the store's reconcile read the database, never its views.
        val sequence = source("vault/VaultSequence.kt")
        assertTrue(sequence.contains("DevicePinEntry.indexListsMarked(stored, opened)"))
        assertFalse(sequence.contains("indexListsMarked(stored, VaultFile.views("))
    }

    // ---- (f) Agents never reach it ------------------------------------------

    @Test fun neitherTheIndexNorAFillEverReachesAMarkedEntryEvenOneNamingTheAppWithItsHideFlagRemoved() {
        val vault = vault()
        val (tab, id) = saved(vault.db)
        // The variant: it names the foreground app and its BrowserHideEntry was removed elsewhere.
        val exposed = rewrite(tab, id) { old ->
            old.copy(
                fields = old.fields + (VaultModel.Fields.URL to EntryValue.Plain(VaultModel.ANDROID_APP_SCHEME + APP)),
                customData = old.customData - VaultModel.HIDE_ENTRY_KEY,
            )
        }
        val exposedView = VaultFile.views(exposed).single { it.id == id }
        assertTrue("the variant would be agent-visible by the hide flag alone", VaultModel.isAgentVisible(exposedView))
        assertTrue(APP in VaultModel.appsOf(exposedView.fields))

        for ((name, db) in listOf("tab" to tab, "exposed" to exposed)) {
            val views = VaultFile.views(db)
            val index = VaultIndex.build(views, "digest", VaultIndex.groupsOf(db))
            assertFalse(name, index.ownerEntries().any { it.id == id })
            assertFalse(name, index.entries.any { it.id == id })
            val agent = index.agentEntries(APP, VaultKind.Login, emptySet())
            assertFalse(name, agent.any { it.id == id })
            assertEquals(name, listOf(vault.login), agent.map { it.id })
            assertEquals(name, listOf(id), index.devicePins)
            // The save group's "Entries: N" leaves it out; total counts everything the file holds.
            assertEquals(name, 1, index.groups.single { it.save }.entries)
            assertEquals(name, 2, index.total)
            assertEquals(name, FillCheck.Missing,
                fillCheck(views, id, VaultKind.Login, APP, emptySet(), VaultSwitches(), wantUsername = false))
            // The login beside it still fills.
            assertTrue(name, fillCheck(views, vault.login, VaultKind.Login, APP, emptySet(), VaultSwitches(), wantUsername = false)
                is FillCheck.Ready)
        }

        // Without the marker the same entry would fill: the marker is what refuses it.
        val unmarked = rewrite(exposed, id) { it.copy(customData = it.customData - VaultModel.CustomData.DEVICE_PIN) }
        assertTrue(fillCheck(VaultFile.views(unmarked), id, VaultKind.Login, APP, emptySet(), VaultSwitches(), wantUsername = false)
            is FillCheck.Ready)

        // The fill resolves its id among the index's agent entries and refuses any other before the file is opened.
        val controller = source("vault/VaultController.kt")
        val handle = controller.substringAfter("fun handle(raw: String)").substringBefore("\n    }\n")
        val choices = handle.indexOf("val choices = VaultStore.index(service).agentEntries(target.app, kind, VaultStore.denied(service))")
        val refused = handle.indexOf("val entry = choices.find { it.id == input.entryId } ?: return failure(\"vault_entry_unavailable\")")
        val probe = handle.indexOf("VaultStore.probeFill(")
        assertTrue(choices >= 0)
        assertTrue(refused > choices)
        assertTrue(probe > refused)
        assertFalse(handle.contains("VaultStore.run("))
    }

    /**
     * Review 2B IN-08: a marked entry in the Recycle Bin, even one with its hide flag removed and an app named, is in
     * neither the index's entries nor its devicePins; only the live one is listed, as the PIN; and the stale-index check
     * finds a binned marked entry an older index listed.
     */
    @Test fun aBinnedMarkedEntryIsListedNowhereAndALiveOneOnlyAsThePin() {
        val vault = vault()
        val (withBin, bin) = withBin(vault.db)
        val (binned, binnedId) = marked(withBin, "2468", hide = false, app = APP, group = bin)
        val (db, liveId) = marked(binned, "1357")
        val index = VaultIndex.build(VaultFile.views(db), "digest", VaultIndex.groupsOf(db))
        assertEquals(listOf(vault.login), index.entries.map { it.id })
        assertFalse(index.ownerEntries().any { it.id == binnedId || it.id == liveId })
        assertEquals(listOf(liveId), index.devicePins)
        for (kind in VaultKind.entries) assertTrue(index.agentEntries(APP, kind, emptySet()).none { it.id == binnedId })
        // An index an older build wrote, listing the binned one, is stale.
        val older = index.copy(entries = index.entries + index.entries.single().copy(id = binnedId))
        assertTrue(DevicePinEntry.indexListsMarked(older, db))
        assertFalse(DevicePinEntry.indexListsMarked(index, db))
    }

    /**
     * Review 2B IN-07: the saved entries' draft, edit and Show refuse the Lock screen PIN entry even when its id reaches
     * them, and even with its hide flag removed, so that path never reads, rewrites or historises the PIN. Its own Show
     * reads only a live marked entry.
     */
    @Test fun theLoginPathsRefuseTheMarkedEntryAndItsOwnShowReadsOnlyIt() {
        val vault = vault()
        val (withBin, bin) = withBin(vault.db)
        val (binned, binnedId) = marked(withBin, "2468", group = bin)
        val (db, id) = marked(binned, PIN, hide = false, app = APP)
        assertNull(VaultEdits.draftOf(db, id))
        assertNull(VaultEdits.secretOf(db, id))
        assertEquals(EditResult.Gone to null, VaultEdits.edit(db, id, LoginInput(password = "0000"), null, null, null))
        assertNull(VaultOps.draft(id)(db).value.value)
        assertNull(VaultOps.reveal(id)(db).value.value)
        val edited = VaultOps.edit(id, LoginInput(password = "0000"), null, null, null)(db)
        assertEquals(EditResult.Gone, edited.value)
        assertNull(edited.changed)
        // The login beside it is still drafted, shown and edited as before.
        assertEquals("pw-ada", VaultEdits.secretOf(db, vault.login))
        assertNotNull(VaultEdits.draftOf(db, vault.login))
        // The PIN's own Show: the marked entry's value, nothing for a login, a binned entry or an unknown id.
        assertEquals(PIN, VaultOps.revealDevicePin(id)(db).value.value)
        assertEquals(PIN, DevicePinEntry.shown(db, id))
        assertNull(DevicePinEntry.shown(db, vault.login))
        assertNull(DevicePinEntry.shown(db, binnedId))
        assertNull(DevicePinEntry.shown(db, UUID.randomUUID().toString()))
        assertNull(DevicePinEntry.shown(db, "not-a-uuid"))
        assertEquals(DevicePinAction.None, VaultOps.revealDevicePin(id)(db).devicePin)
        assertNull(VaultOps.revealDevicePin(id)(db).changed)
        // It finds the entry by its marker and decrypts that one value, never the file's views.
        val shown = source("vault/DevicePinEntry.kt").substringAfter("    fun shown(").substringBefore("\n    }\n")
        assertEquals(1, Regex("""(?<!db)\.content\b""").findAll(shown).count())
        assertFalse(shown.contains("views"))
        assertTrue(shown.contains("marked(db).firstOrNull { !it.binned && it.entry.uuid.toString() == id } ?: return null"))
    }

    // ---- (g) The index keeps only ids ---------------------------------------

    @Test fun theIndexJsonKeepsTheDevicePinIdsAndAnIndexWithoutThemHasNoSuchKey() {
        val (db, id) = saved(vault().db)
        val index = VaultIndex.build(VaultFile.views(db), "digest", VaultIndex.groupsOf(db))
        val json = index.toJson()
        assertEquals(listOf(id), VaultIndex.fromJson(json).devicePins)
        assertEquals(index, VaultIndex.fromJson(json))
        assertEquals(id, JSONObject(json).getJSONArray("devicePins").getString(0))
        assertFalse("no value", json.contains(PIN))
        val other = vault().db
        val plain = VaultIndex.build(VaultFile.views(other), "digest", VaultIndex.groupsOf(other))
        assertFalse(JSONObject(plain.toJson()).has("devicePins"))
        assertTrue(VaultIndex.fromJson(plain.toJson()).devicePins.isEmpty())
        // Review 2B WR-05: one Boolean says whether FSB can use it, never the value, and none without an entry.
        assertEquals(true, index.devicePinUsable)
        assertTrue(JSONObject(json).getBoolean("devicePinUsable"))
        assertEquals(DevicePinHeld.Usable, VaultIndex.fromJson(json).devicePinHeld())
        assertNull(plain.devicePinUsable)
        assertFalse(JSONObject(plain.toJson()).has("devicePinUsable"))
        assertEquals(DevicePinHeld.None, plain.devicePinHeld())
        // An index written before the Boolean was kept lists the entry and says nothing: the next open rebuilds it.
        val older = JSONObject(json).apply { remove("devicePinUsable") }.toString()
        assertNull(VaultIndex.fromJson(older).devicePinUsable)
        assertTrue(VaultIndex.fromJson(older).devicePinUnknown())
        assertFalse(VaultIndex.fromJson(json).devicePinUnknown())
        assertFalse(plain.devicePinUnknown())
    }

    /**
     * Review 2B WR-05: the index's Boolean is true only for exactly one live marked entry of 4 to 16 ASCII digits, as
     * pinOf would type it; an entry imported or edited elsewhere with anything else, or a second one, is false, so the
     * tab and Settings say FSB would not use it rather than Saved.
     */
    @Test fun theIndexSaysTheEntryIsUsableOnlyWhenPinOfWouldTypeIt() {
        val base = vault().db
        for (value in listOf("1234 ", "12ab", "123", "1".repeat(17), "")) {
            val (db, _) = marked(base, value)
            val index = VaultIndex.build(VaultFile.views(db), "digest", VaultIndex.groupsOf(db))
            assertEquals(value.length.toString(), false, index.devicePinUsable)
            assertEquals(DevicePinHeld.Unusable, index.devicePinHeld())
            assertNull(DevicePinEntry.pinOf(db))
            if (value == "12ab") assertFalse("no value", index.toJson().contains(value))
        }
        val (one, _) = marked(base, PIN)
        assertEquals(true, DevicePinEntry.usable(VaultFile.views(one)))
        assertEquals(DevicePinEntry.pinOf(one) != null, DevicePinEntry.usable(VaultFile.views(one)))
        val (two, _) = marked(one, "1357")
        assertEquals(false, DevicePinEntry.usable(VaultFile.views(two)))
        assertEquals(DevicePinHeld.Many, VaultIndex.build(VaultFile.views(two), "digest", VaultIndex.groupsOf(two)).devicePinHeld())
        // A binned one does not count.
        val (withBin, bin) = withBin(one)
        val (binned, _) = marked(withBin, "1357", group = bin)
        assertEquals(true, DevicePinEntry.usable(VaultFile.views(binned)))
        assertNull(DevicePinEntry.usable(VaultFile.views(base)))
    }

    // ---- (h) Export ---------------------------------------------------------

    @Test fun anExportKeepsTheHideFlagTheMarkerAndAProtectedPin() {
        val (db, id) = saved(vault().db)
        val file = VaultExport.write(db, PASSWORD, ExportKdf.MIN_ITERATIONS)
        val reopened = VaultFile.decode(file.bytes, Credentials.from(EncryptedValue.fromString(PASSWORD)), own = false)
        val exported = entry(reopened, id)
        assertEquals("true", exported.customData.getValue(VaultModel.HIDE_ENTRY_KEY).value)
        assertEquals("1", exported.customData.getValue(VaultModel.CustomData.DEVICE_PIN).value)
        val password = exported.fields.getValue(VaultModel.Fields.PASSWORD)
        assertTrue(password is EntryValue.Encrypted)
        assertEquals(PIN, password.content)
        assertFalse(VaultModel.isAgentVisible(VaultFile.views(reopened).single { it.id == id }))
        file.bytes.fill(0)
    }

    // ---- (i) Only a change is the owner's save -------------------------------

    @Test fun saveDevicePinIsTheOwnersSaveOnlyWhenItChangedTheDatabase() {
        val vault = vault()
        val added = VaultOps.saveDevicePin(null, PIN)(vault.db)
        assertEquals(DevicePinSaved(EditResult.Updated, PinArm.NotArmed), added.value)
        assertNotNull(added.changed)
        assertEquals(DevicePinAction.Save, added.devicePin)
        // The run hands what the save came to back through withArm.
        assertEquals(DevicePinSaved(EditResult.Updated, PinArm.FailedBefore), checkNotNull(added.withArm)(PinArm.FailedBefore))
        val db = checkNotNull(added.changed)
        val id = DevicePinEntry.ids(db).single()
        val changed = VaultOps.saveDevicePin(id, "1234")(db)
        assertEquals(DevicePinAction.Save, changed.devicePin)
        assertNotNull(changed.changed)
        for (refused in listOf(VaultOps.saveDevicePin(null, "1234")(db), VaultOps.saveDevicePin(vault.login, "1234")(db))) {
            assertNull(refused.changed)
            assertEquals(DevicePinAction.None, refused.devicePin)
        }
        // Use it anyway is read only, and the one Confirm.
        val anyway = VaultOps.useDevicePinAnyway()(db)
        assertNull(anyway.changed)
        assertEquals(DevicePinAction.Confirm, anyway.devicePin)
        // Every other operation is None: it only ever keeps or clears the copy (D1).
        assertEquals(DevicePinAction.None, VaultOps.reveal(id)(db).devicePin)
        assertEquals(DevicePinAction.None, VaultOps.delete(id)(db).devicePin)
        assertEquals(DevicePinAction.None, VaultOps.addLogin(LoginInput(title = "X", username = "x", password = "pw-x", app = APP))(db).devicePin)
        // The only ops in main that name an owner's action are the save, Use it anyway and the switch's open.
        val store = source("vault/VaultStore.kt")
        val actions = Regex("""devicePin = (if \(next != null\) )?DevicePinAction\.(Save|Arm|Confirm)""").findAll(store).map { it.groupValues[2] }.toList()
        assertEquals(listOf("Save", "Confirm", "Arm").sorted(), actions.sorted())
    }

    // ---- (j) The form -------------------------------------------------------

    @Test fun theFormRefusesWithTheRuleAndAcceptsFourToSixteenDigits() {
        assertEquals("Enter 4 to 16 digits.", VaultCopy.DEVICE_PIN_RULE)
        for (pin in listOf("123", "12a4", "", " 1234", "1".repeat(17), "1234 5678", "\u0661\u0662\u0663\u0664")) {
            assertEquals(pin.length.toString(), FormCheck.Refused(VaultCopy.DEVICE_PIN_RULE), VaultEntryRules.devicePinForm(pin, pin))
        }
        for (pin in listOf("1234", "1".repeat(16))) {
            assertEquals(FormCheck.Ok(pin), VaultEntryRules.devicePinForm(pin, pin))
        }
    }

    /**
     * Review 2B WR-02: the form's answer carries the real PIN as a String, so its toString, and so any log line, crash
     * report or assertion message that prints it, names no digit of it. The login and card answers are the same.
     */
    @Test fun theFormsAnswerNeverPrintsThePin() {
        val check = VaultEntryRules.devicePinForm(PIN, PIN)
        assertTrue(check is FormCheck.Ok)
        assertEquals("Ok", check.toString())
        assertFalse("$check".contains(PIN))
        assertFalse(listOf(check).toString().contains(PIN))
        assertFalse(FormCheck.Ok(PIN).toString().contains(PIN))
        // Equality still compares the value, so a test can assert it without printing it.
        assertEquals(FormCheck.Ok(PIN), check)
        assertFalse(FormCheck.Ok("1234") == check)
        val login = FormCheck.Ok(LoginInput(title = "Mail", username = "ada", password = "pw-ada", app = APP))
        assertFalse(login.toString().contains("pw-ada"))
        // Refused carries only the form's sentence.
        assertFalse(VaultEntryRules.devicePinForm(PIN, "428914").toString().contains(PIN))
    }

    /**
     * Review 2A WR-03, 2B IN-05: the PIN is typed twice, and only two equal entries save. A typo is caught here, before
     * FSB ever spends a real lock-screen attempt on it.
     */
    @Test fun theFormTakesThePinTwiceAndAMismatchSavesNothing() {
        assertEquals("PINs do not match", VaultCopy.PINS_DIFFER)
        for ((pin, again) in listOf(PIN to "428914", PIN to "", PIN to "42891", PIN to "4289130", "1234" to "4321")) {
            assertEquals(again.length.toString(), FormCheck.Refused(VaultCopy.PINS_DIFFER), VaultEntryRules.devicePinForm(pin, again))
        }
        // The first entry's rule is said before any comparison.
        assertEquals(FormCheck.Refused(VaultCopy.DEVICE_PIN_RULE), VaultEntryRules.devicePinForm("12", "12"))
        assertEquals(FormCheck.Ok(PIN), VaultEntryRules.devicePinForm(PIN, PIN))
    }

    /**
     * Review 2A IN-07: the fields keep exactly what was typed or pasted, so the form says what is wrong as it is typed,
     * rather than quietly saving a different PIN: the rule for a non-digit, a space or a 17th digit in either field,
     * the mismatch once the second entry can no longer become the first, and nothing while it still can.
     */
    @Test fun whileTypingTheFormSaysTheRuleOrTheMismatchAndNeverRewritesTheEntry() {
        val rule = VaultCopy.DEVICE_PIN_RULE
        val differ = VaultCopy.PINS_DIFFER
        val cases = listOf(
            Triple("", "", null),
            Triple("4", "", null),
            Triple(PIN, "", null),
            Triple(PIN, "4", null),
            Triple(PIN, "42891", null),
            Triple(PIN, PIN, null),
            Triple("1".repeat(16), "1".repeat(16), null),
            Triple(PIN, "5", differ),
            Triple(PIN, "428914", differ),
            Triple(PIN, "4289130", differ),
            Triple("1234", "12", null),
            Triple("1234 5678", "", rule),
            Triple("12a4", "12a4", rule),
            Triple("1".repeat(17), "", rule),
            Triple(PIN, "4289 13", rule),
            Triple("", "1".repeat(17), rule),
            Triple("123", "123", rule),
        )
        for ((pin, again, said) in cases) {
            assertEquals("${pin.length}/${again.length}", said, VaultEntryRules.devicePinTyping(pin, again))
        }
        // Nothing the form can say names a digit.
        for (text in listOf(differ)) assertFalse(text, text.any { it.isDigit() })
        // The form keeps the raw entry: no filter, no cut, two fields, and Save only once both match.
        val forms = File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultForms.kt").readText()
        val form = forms.substringAfter("internal fun DevicePinForm(").substringBefore("\n}\n")
        assertFalse(form.contains(".filter"))
        assertFalse(form.contains(".take("))
        assertTrue(form.contains("pin = typed\n"))
        assertTrue(form.contains("again = typed\n"))
        assertTrue(form.contains("saveEnabled = !busy && ready"))
        assertTrue(form.contains("val ready = VaultEntryRules.devicePinForm(pin, again) is FormCheck.Ok"))
        assertTrue(form.contains("problem.ifEmpty { typing ?: error }"))
    }

    // ---- (k) The model writes nothing down ----------------------------------

    @Test fun theEntryModelNamesNoLoggerNoBridgeAndNotTheLockedCopy() {
        val text = source("vault/DevicePinEntry.kt")
        for (needle in listOf("Log.", "println", "AuditLog", "EnvelopeCodec", "UsageMeter", "LockPinVault", "lockpin")) {
            assertFalse("DevicePinEntry.kt names $needle", text.contains(needle))
        }
        assertFalse(text.contains("import android."))
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()

    private companion object {
        const val APP = "com.example.mail"
        const val PIN = "428913"
        const val PASSWORD = "export test passphrase"
    }
}
