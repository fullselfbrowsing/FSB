package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.Group
import java.util.UUID

/**
 * What the Vault tab's edit forms start from, read with no fingerprint once the vault is updated, or with one
 * biometric on a vault not yet updated: FSB's loginForm and cardForm (`extension/vault/vault-model.js` at 83b9b3ba,
 * 827 and 857) plus the entry's apps, group and kind. Never a password, card number, security code or card PIN:
 * last4 and hasCvv only say what is saved, so a blank field keeps it. A title or holder that could hold the card's
 * number reads as empty, as it does for agents. Held in plain memory by the open form and dropped with it; toString
 * names fields, never values.
 */
internal data class EntryDraft(
    val id: String,
    val kind: VaultKind,
    val apps: List<String>,
    val title: String,
    val username: String,
    val notes: String,
    /** The entry's parent group, FSB's hexId. */
    val groupId: String,
    val nickname: String = "",
    val holder: String = "",
    /** MM, or "" when the card has no expiry. */
    val expiryMonth: String = "",
    /** YYYY, or "". */
    val expiryYear: String = "",
    val billingName: String = "",
    val addressLine1: String = "",
    val addressLine2: String = "",
    val city: String = "",
    val stateRegion: String = "",
    val postalCode: String = "",
    val country: String = "",
    val cardBrand: String = "",
    val last4: String = "",
    val hasCvv: Boolean = false,
    /** VaultModel.modifiedOf the entry when it was read; an edit made against another time is a conflict. */
    val modified: Long = 0L,
) {
    override fun toString(): String =
        "EntryDraft(id, kind, apps, title, username, notes, groupId, nickname, holder, expiryMonth, expiryYear, " +
            "billingName, addressLine1, addressLine2, city, stateRegion, postalCode, country, cardBrand, last4, " +
            "hasCvv, modified)"
}

/** How an edit ended. Gone: no such entry outside the Recycle Bin. Conflict: it changed, or its new group went. */
internal enum class EditResult { Updated, Gone, Conflict }

/** What a read-only operation found, or null when the entry is gone. toString never shows the value. */
internal class Found<out T>(val value: T?) {
    override fun toString(): String = "Found"
}

/**
 * Edit, and the reads that come before it, as pure functions over the database (RESEARCH Q5, FSB's updateLogin and
 * updateCard). An edit keeps the entry where it is and its UUID, pushes the old copy into its history as FSB's
 * pushHistory does, and moves it when its group changes. kotpass's modifyEntry is never used, since it moves the
 * entry to the end of its group and resets its times, nor removeGroup, which overwrites the deleted objects.
 *
 * None of them reaches the Lock screen PIN entry (DevicePinEntry, quick task 261216-tr0, review 2B IN-07). The index
 * never lists it, so the tab never hands its id here; should an id reach them anyway, the draft and Show's value are
 * null and the edit is Gone, so this path never reads that PIN, never rewrites it, and never pushes it into a
 * history. Its own section reads it through DevicePinEntry.shown and writes it through DevicePinEntry.save.
 */
internal object VaultEdits {
    /** One entry, the groups from the root down to its parent, and whether it is in the Recycle Bin. */
    private class Located(val entry: Entry, val chain: List<Group>, val binned: Boolean) {
        val parent: Group get() = chain.last()
        val view: EntryView get() = VaultModel.viewOf(entry, chain, binned = binned)
        override fun toString(): String = "Located"
    }

    private fun uuidOf(id: String): UUID? = runCatching { UUID.fromString(id) }.getOrNull()

    /** The entry id outside the Recycle Bin, and never the Lock screen PIN entry; null otherwise. */
    private fun ordinary(db: KeePassDatabase, id: String): Located? =
        locate(db, id)?.takeUnless { it.binned || DevicePinEntry.isMarked(it.entry) }

    private fun locate(db: KeePassDatabase, id: String): Located? {
        val uuid = uuidOf(id) ?: return null
        val bin = VaultModel.recycleBinOf(db)
        val stack = ArrayDeque<List<Group>>()
        stack.addLast(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val chain = stack.removeLast()
            val group = chain.last()
            group.entries.firstOrNull { it.uuid == uuid }?.let { entry ->
                return Located(entry, chain, bin != null && chain.any { it.uuid == bin })
            }
            for (child in group.groups.asReversed()) stack.addLast(chain + child)
        }
        return null
    }

    /** The group whose hexId is id, and whether it is in the Recycle Bin; null when the file has none. */
    private fun groupOf(db: KeePassDatabase, id: String): Pair<Group, Boolean>? {
        val bin = VaultModel.recycleBinOf(db)
        val stack = ArrayDeque<Pair<Group, Boolean>>()
        stack.addLast(db.content.group to (db.content.group.uuid == bin))
        while (stack.isNotEmpty()) {
            val (group, binned) = stack.removeLast()
            if (VaultModel.hexId(group.uuid) == id) return group to binned
            for (child in group.groups.asReversed()) stack.addLast(child to (binned || child.uuid == bin))
        }
        return null
    }

    /** The UUID of the group whose hexId is id, when it exists outside the Recycle Bin; null otherwise. */
    fun usableGroup(db: KeePassDatabase, id: String): UUID? =
        groupOf(db, id)?.takeUnless { it.second }?.first?.uuid

    /**
     * The form's starting values for a login or card outside the Recycle Bin; null for anything else, the Lock screen
     * PIN entry included.
     */
    fun draftOf(db: KeePassDatabase, id: String): EntryDraft? {
        val found = ordinary(db, id) ?: return null
        val view = found.view
        val fields = view.fields
        val common = EntryDraft(
            id = view.id,
            kind = VaultKind.Login,
            apps = VaultModel.appsOf(fields),
            title = fields[VaultModel.Fields.TITLE].orEmpty(),
            username = fields[VaultModel.Fields.USERNAME].orEmpty(),
            notes = fields[VaultModel.Fields.NOTES].orEmpty(),
            groupId = view.groupId,
            modified = view.modified,
        )
        return when (VaultModel.classify(fields, view.customData)) {
            VaultKind.Login -> common
            VaultKind.Card -> {
                val number = VaultModel.cardNumberOf(fields, true)
                val title = VaultModel.fieldText(fields, VaultModel.Fields.TITLE)
                val holder = VaultModel.firstText(fields, VaultModel.CardAliases.HOLDER)
                val expiry = VaultModel.expiryOf(view)
                val aliases = VaultModel.CardAliases
                common.copy(
                    kind = VaultKind.Card,
                    username = "",
                    nickname = if (title.isNotEmpty() && !VaultModel.holdsCardNumber(title, number)) title else "",
                    holder = if (VaultModel.holdsCardNumber(holder, number)) "" else holder,
                    expiryMonth = expiry?.let { VaultModel.pad2(it.month) }.orEmpty(),
                    expiryYear = expiry?.year?.toString().orEmpty(),
                    billingName = VaultModel.firstText(fields, aliases.BILLING_NAME),
                    addressLine1 = VaultModel.firstText(fields, aliases.BILLING_LINE1),
                    addressLine2 = VaultModel.firstText(fields, aliases.BILLING_LINE2),
                    city = VaultModel.firstText(fields, aliases.BILLING_CITY),
                    stateRegion = VaultModel.firstText(fields, aliases.BILLING_STATE),
                    postalCode = VaultModel.firstText(fields, aliases.BILLING_POSTAL_CODE),
                    country = VaultModel.firstText(fields, aliases.BILLING_COUNTRY),
                    cardBrand = VaultModel.brandOf(fields, number),
                    last4 = if (number.length >= 12) number.takeLast(4) else "",
                    hasCvv = aliases.CVV.any { fields[it].orEmpty().isNotEmpty() },
                )
            }
            null -> null
        }
    }

    /**
     * Edits a login (login) or a card (card), exactly one of them, and moves it to groupId when that names another
     * group. Gone: no such entry outside the Recycle Bin, one of the other kind, or the Lock screen PIN entry.
     * Conflict: expectedModified is
     * not the entry's time now, or groupId names no group, or one in the Recycle Bin. Nothing changes unless the
     * answer is Updated, with the new database. A refused input throws VaultInvalid, as the writers do.
     */
    fun edit(
        db: KeePassDatabase,
        id: String,
        login: LoginInput?,
        card: CardInput?,
        groupId: String?,
        expectedModified: Long?,
    ): Pair<EditResult, KeePassDatabase?> {
        require((login == null) != (card == null)) { "one input" }
        val found = ordinary(db, id) ?: return EditResult.Gone to null
        val view = found.view
        val kind = VaultModel.classify(view.fields, view.customData)
        if (kind != (if (login != null) VaultKind.Login else VaultKind.Card)) return EditResult.Gone to null
        if (expectedModified != null && expectedModified != VaultModel.modifiedOf(found.entry)) {
            return EditResult.Conflict to null
        }
        val parent = found.parent
        val target = if (groupId == null || groupId == VaultModel.hexId(parent.uuid)) null
            else usableGroup(db, groupId) ?: return EditResult.Conflict to null

        // FSB's pushHistory: the copy as it was, with no history of its own, then the oldest beyond the file's
        // HistoryMaxItems dropped (-1 keeps them all). Custom data and attachments go with the copy.
        val pushed = found.entry.history + found.entry.copy(history = emptyList())
        val max = db.content.meta.historyMaxItems
        val history = if (max >= 0 && pushed.size > max) pushed.takeLast(max) else pushed
        val written = if (login != null) VaultModel.writeLogin(found.entry, login) else VaultModel.writeCard(found.entry, checkNotNull(card))
        val updated = written.copy(history = history)
        val uuid = found.entry.uuid
        // In place, so the entry keeps its position and the times the writer set. No group's time moves (GroupTree):
        // KeePassXC's merge takes a group's name from the side with the newer group time, so a stamp here would
        // revert a rename made there. FSB's edit touches only the entry.
        var next = GroupTree.rewrite(db, parent.uuid) { group ->
            group.copy(entries = group.entries.map { if (it.uuid == uuid) updated else it })
        }
        // The entry's locationChanged and previousParentGroup are set, which KeePassXC's merge reads; no group's time.
        if (target != null) next = GroupTree.moveEntry(next, parent.uuid, uuid, target)
        return EditResult.Updated to next
    }

    /**
     * What Show displays: a login's password, or a card's number; null when the entry is gone or binned, and for the
     * Lock screen PIN entry, whose Show is DevicePinEntry.shown.
     */
    fun secretOf(db: KeePassDatabase, id: String): String? {
        val found = ordinary(db, id) ?: return null
        val view = found.view
        return when (VaultModel.classify(view.fields, view.customData)) {
            VaultKind.Login -> view.fields[VaultModel.Fields.PASSWORD].orEmpty()
            VaultKind.Card -> VaultModel.cardNumber(view)
            null -> null
        }
    }
}
