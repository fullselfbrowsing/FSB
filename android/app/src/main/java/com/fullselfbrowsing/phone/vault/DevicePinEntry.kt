package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.Group
import app.keemobile.kotpass.models.TimeData
import java.time.Instant
import java.util.UUID

/**
 * The phone's Lock screen PIN as one entry of the vault file (quick task 261216-tr0, revision R1): a login titled
 * "Lock screen PIN" whose protected Password holds 4 to 16 ASCII digits, found by the customData marker
 * FSB_DevicePin = "1", never by its title. Pure Kotlin over kotpass models: no Android type, and nothing here writes
 * anything down.
 *
 * Agents never reach it, on three layers:
 * 1. save always writes KeePassXC's BrowserHideEntry = "true", so FSB's isAgentVisible is false, here and on the
 *    desktop after an export;
 * 2. VaultIndex leaves every marked entry out of its entries, so list_credentials and the id a fill resolves never
 *    hold it, and VaultSequence rebuilds an index that still lists one;
 * 3. fillCheck refuses a marked entry as Missing, whatever its hide flag or apps say.
 *
 * Only one PIN is ever used: pinOf answers the digits only when exactly one live marked entry holds a valid value, so
 * FSB never guesses which of two to type on a real lock screen.
 */
internal object DevicePinEntry {
    const val MIN_DIGITS = 4
    const val MAX_DIGITS = 16
    const val TITLE = "Lock screen PIN"

    /** Whether customData carries the marker, read trimmed as every FSB key is. */
    fun isMarked(customData: Map<String, String>): Boolean =
        VaultModel.customDataValue(customData, VaultModel.CustomData.DEVICE_PIN) == "1"

    fun isMarked(entry: Entry): Boolean = isMarked(entry.customData.mapValues { it.value.value })

    /** 4 to 16 characters, each an ASCII digit. Nothing is trimmed. */
    fun valid(pin: CharSequence): Boolean = pin.length in MIN_DIGITS..MAX_DIGITS && pin.all { it in '0'..'9' }

    fun valid(pin: CharArray): Boolean = pin.size in MIN_DIGITS..MAX_DIGITS && pin.all { it in '0'..'9' }

    /** The ids of the live marked entries, outside the Recycle Bin, in file order. */
    fun ids(views: List<EntryView>): List<String> =
        views.filter { !it.inRecycleBin && isMarked(it.customData) }.map { it.id }

    /** Every marked id, the Recycle Bin's included. */
    fun markedIds(views: List<EntryView>): Set<String> =
        views.filter { isMarked(it.customData) }.mapTo(LinkedHashSet()) { it.id }

    /** Whether index lists an entry the file marks, as an index an older build wrote would. */
    fun indexListsMarked(index: VaultIndex, views: List<EntryView>): Boolean {
        val marked = markedIds(views)
        if (marked.isEmpty()) return false
        return index.entries.any { it.id in marked }
    }

    /**
     * The digits of the one live marked entry, when there is exactly one and its Password is valid; null for none,
     * two or more, or a value that is not 4 to 16 ASCII digits. The caller zeroes the array.
     */
    fun pinOf(views: List<EntryView>): CharArray? {
        val live = views.filter { !it.inRecycleBin && isMarked(it.customData) }
        if (live.size != 1) return null
        val pin = live[0].fields[VaultModel.Fields.PASSWORD] ?: return null
        if (!valid(pin)) return null
        return pin.toCharArray()
    }

    /** pinOf in a debug build; null otherwise, so a release build only ever clears what it keeps. */
    fun pinFor(debug: Boolean, views: List<EntryView>): CharArray? = if (debug) pinOf(views) else null

    /**
     * The Vault tab's save of the entry. id null adds one to FSB's save group, Conflict when a live one is already
     * there; an id must name a live marked entry, else Gone, and that entry is rewritten in place, keeping its UUID
     * and position, with the new PIN protected, BrowserHideEntry and the marker set again, its Title filled only when
     * blank, and an empty history, so no earlier PIN stays in the file. Both writes answer Updated with the new
     * database. A pin that is not 4 to 16 ASCII digits throws VaultInvalid("pin").
     *
     * pin is a String, which its caller cannot zero; it goes straight into kotpass's protected value.
     */
    fun save(db: KeePassDatabase, id: String?, pin: String): Pair<EditResult, KeePassDatabase?> {
        if (!valid(pin)) throw VaultInvalid("pin")
        val live = ids(VaultModel.viewsOf(db))
        val now = Instant.now()
        if (id == null) {
            if (live.isNotEmpty()) return EditResult.Conflict to null
            val blank = Entry(uuid = UUID.randomUUID())
            val entry = blank.copy(
                fields = blank.fields +
                    (VaultModel.Fields.TITLE to EntryValue.Plain(TITLE)) +
                    (VaultModel.Fields.PASSWORD to protect(pin)),
                customData = blank.customData + marks(),
                times = TimeData.create(now),
            )
            val (withGroup, parent) = VaultModel.saveGroup(db)
            // Added without restamping the group (GroupTree), as every FSB add is.
            return EditResult.Updated to GroupTree.rewrite(withGroup, parent) { it.copy(entries = it.entries + entry) }
        }
        if (id !in live) return EditResult.Gone to null
        val uuid = runCatching { UUID.fromString(id) }.getOrNull() ?: return EditResult.Gone to null
        val parent = parentOf(db, uuid) ?: return EditResult.Gone to null
        val old = parent.entries.first { it.uuid == uuid }
        val titled = old.fields[VaultModel.Fields.TITLE]?.content.orEmpty().isNotBlank()
        var fields = old.fields + (VaultModel.Fields.PASSWORD to protect(pin))
        if (!titled) fields = fields + (VaultModel.Fields.TITLE to EntryValue.Plain(TITLE))
        val times = (old.times ?: TimeData.create(now)).copy(lastModificationTime = now, lastAccessTime = now)
        val updated = old.copy(fields = fields, customData = old.customData + marks(), history = emptyList(), times = times)
        // In place: the entry keeps its position, and no group's time moves (GroupTree).
        return EditResult.Updated to GroupTree.rewrite(db, parent.uuid) { group ->
            group.copy(entries = group.entries.map { if (it.uuid == uuid) updated else it })
        }
    }

    private fun protect(text: String): EntryValue = EntryValue.Encrypted(EncryptedValue.fromString(text))

    private fun marks(): Map<String, CustomDataValue> = mapOf(
        VaultModel.HIDE_ENTRY_KEY to CustomDataValue("true"),
        VaultModel.CustomData.DEVICE_PIN to CustomDataValue("1"),
    )

    /** The group holding the entry uuid, found without recursion; null when the file has none. */
    private fun parentOf(db: KeePassDatabase, uuid: UUID): Group? {
        val stack = ArrayDeque<Group>()
        stack.addLast(db.content.group)
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            if (group.entries.any { it.uuid == uuid }) return group
            for (child in group.groups.asReversed()) stack.addLast(child)
        }
        return null
    }
}
