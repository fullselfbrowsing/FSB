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

    /** The same test on a kotpass entry, reading only its customData: no protected value is decrypted. */
    fun isMarked(entry: Entry): Boolean =
        VaultModel.jsTrim(entry.customData[VaultModel.CustomData.DEVICE_PIN]?.value.orEmpty()) == "1"

    /** 4 to 16 characters, each an ASCII digit. Nothing is trimmed. */
    fun valid(pin: CharSequence): Boolean = pin.length in MIN_DIGITS..MAX_DIGITS && pin.all { it in '0'..'9' }

    fun valid(pin: CharArray): Boolean = pin.size in MIN_DIGITS..MAX_DIGITS && pin.all { it in '0'..'9' }

    /** The ids of the live marked entries, outside the Recycle Bin, in file order, from views the caller already has. */
    fun ids(views: List<EntryView>): List<String> =
        views.filter { !it.inRecycleBin && isMarked(it.customData) }.map { it.id }

    /**
     * Whether FSB would use the Lock screen PIN these views hold: true for exactly one live marked entry whose Password
     * is valid, false for one that is not or for more than one, null for none. From views the index build already
     * has, so nothing more is decrypted; the answer is one Boolean, never the value (review 2B WR-05).
     */
    fun usable(views: List<EntryView>): Boolean? {
        val live = views.filter { !it.inRecycleBin && isMarked(it.customData) }
        if (live.isEmpty()) return null
        return live.size == 1 && valid(live[0].fields[VaultModel.Fields.PASSWORD].orEmpty())
    }

    /**
     * The ids of the live marked entries of db, outside the Recycle Bin, in file order. Found from customData and ids
     * alone, so nothing in the file is decrypted (review 2A WR-07, 2B WR-01).
     */
    fun ids(db: KeePassDatabase): List<String> = marked(db).filter { !it.binned }.map { it.entry.uuid.toString() }

    /** Every marked id of db, the Recycle Bin's included. Nothing is decrypted. */
    fun markedIds(db: KeePassDatabase): Set<String> = marked(db).mapTo(LinkedHashSet()) { it.entry.uuid.toString() }

    /** Whether index lists an entry db marks, as an index an older build wrote would. Nothing is decrypted. */
    fun indexListsMarked(index: VaultIndex, db: KeePassDatabase): Boolean {
        if (index.entries.isEmpty()) return false
        val marked = markedIds(db)
        if (marked.isEmpty()) return false
        return index.entries.any { it.id in marked }
    }

    /**
     * The digits of the one live marked entry of db, when there is exactly one and its Password is valid; null for
     * none, two or more, or a value that is not 4 to 16 ASCII digits. Only that one entry's Password is decrypted, and
     * only once exactly one live marked entry is found: no other value in the file is read (review 2A WR-07, 2B
     * WR-01). kotpass hands a protected value out only as a String, so that one String is left to the garbage
     * collector; the caller zeroes the array.
     */
    fun pinOf(db: KeePassDatabase): CharArray? {
        val live = marked(db).filter { !it.binned }
        if (live.size != 1) return null
        val value = live[0].entry.fields[VaultModel.Fields.PASSWORD] ?: return null
        if (value.isEmpty()) return null
        val text = value.content
        if (!valid(text)) return null
        return text.toCharArray()
    }

    /** pinOf in a debug build; null otherwise, with nothing decrypted, so a release build only ever clears. */
    fun pinFor(debug: Boolean, db: KeePassDatabase): CharArray? = if (debug) pinOf(db) else null

    /** One marked entry of a file, and whether it sits in the Recycle Bin. */
    private class Marked(val entry: Entry, val binned: Boolean)

    /**
     * Every marked entry of db in file order, the Recycle Bin's included, by VaultModel.viewsOf's walk and its Recycle
     * Bin rule (a group in the bin's chain), without recursion. Only customData is read.
     */
    private fun marked(db: KeePassDatabase): List<Marked> {
        val bin = VaultModel.recycleBinOf(db)
        val out = ArrayList<Marked>()
        val stack = ArrayDeque<Pair<Group, Boolean>>()
        val root = db.content.group
        stack.addLast(root to (bin != null && root.uuid == bin))
        while (stack.isNotEmpty()) {
            val (group, binned) = stack.removeLast()
            for (entry in group.entries) if (isMarked(entry)) out += Marked(entry, binned)
            for (child in group.groups.asReversed()) stack.addLast(child to (binned || (bin != null && child.uuid == bin)))
        }
        return out
    }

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
        // The live marked ids, from customData: no value in the file is decrypted to find them.
        val live = ids(db)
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

    /**
     * What the Vault tab's Show PIN displays (review 2B IN-07): the Password of the live marked entry id, and of no
     * other entry; null when id names none, or names one in the Recycle Bin. Only that one value is decrypted. Unlike
     * pinOf it answers whatever the value is, and with more than one entry, so the owner can see what to fix.
     */
    fun shown(db: KeePassDatabase, id: String): String? {
        val found = marked(db).firstOrNull { !it.binned && it.entry.uuid.toString() == id } ?: return null
        return found.entry.fields[VaultModel.Fields.PASSWORD]?.content.orEmpty()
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
