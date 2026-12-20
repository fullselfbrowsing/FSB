package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.models.Group
import org.json.JSONArray
import org.json.JSONObject

/**
 * One login or card as the plaintext index keeps it. Never a password, card number, CVV, PIN, notes, billing value
 * or other field: names, the brand, the last four, the holder and the expiry only. apps is empty for an entry that
 * names no app; such an entry is listed on the phone as "No app" and never offered to an agent.
 */
internal data class IndexEntry(
    val id: String,
    val apps: List<String>,
    val kind: VaultKind,
    val title: String,
    val username: String,
    val group: String,
    val groupId: String,
    val groupIds: List<String>,
    /** BrowserHideEntry or in the Recycle Bin: FSB's isAgentVisible is false. */
    val hidden: Boolean,
    /** In the Recycle Bin. Agents never see it, and the owner's list leaves it out too. */
    val binned: Boolean = false,
    val cardBrand: String = "",
    val last4: String = "",
    val holder: String = "",
    /** MM/YYYY, or "" when the card has none. */
    val expiry: String = "",
    /** Which CardField wire keys the card holds a value for. Names only. */
    val has: Set<String> = emptySet(),
    /** When the entry last changed, epoch milliseconds in whole seconds; 0 for an index written before it was kept. */
    val modified: Long = 0L,
) {
    /**
     * What list_credentials and list_payment_methods answer for this entry in app, with FSB's keys:
     * id, package, title, username, group for a login; id, package, title, cardBrand, last4, cardholderName,
     * expiryMonth, expiryYearLast2 for a card.
     */
    fun metadata(app: String): Map<String, String> = when (kind) {
        VaultKind.Login -> linkedMapOf(
            "id" to id,
            "package" to app,
            "title" to title,
            "username" to username,
            "group" to group,
        )
        VaultKind.Card -> linkedMapOf(
            "id" to id,
            "package" to app,
            "title" to title,
            "cardBrand" to cardBrand.ifEmpty { UNKNOWN_BRAND },
            "last4" to last4,
            "cardholderName" to holder,
            "expiryMonth" to expiry.substringBefore('/', ""),
            "expiryYearLast2" to expiry.substringAfter('/', "").let { year ->
                year.toIntOrNull()?.let { VaultModel.pad2(it % 100) }.orEmpty()
            },
        )
    }

    private companion object {
        const val UNKNOWN_BRAND = "unknown"
    }
}

/**
 * One group of the vault file as the index keeps it, for "Groups agents can use" and the forms' group select (FSB's
 * groupTree). id is FSB's hexId; parentId is null for the root, whose depth is 0. binned marks the Recycle Bin and
 * every group inside it, which the tab never lists; save marks FSB's save group. entries counts the entries
 * directly in the group, every kind but the Lock screen PIN entry, for FSB's "Entries: N". A group's name is not a
 * secret: the index already holds group paths.
 */
internal data class IndexGroup(
    val id: String,
    val name: String,
    val parentId: String?,
    val depth: Int,
    val binned: Boolean,
    val save: Boolean,
    val entries: Int,
)

/**
 * The plaintext index of the vault file, kept in prefs fsb-phone-vault and rebuilt on every save, so listing needs
 * no fingerprint. digest is the SHA-256 of the file it was built from; a different file means it is stale. total is
 * the number of entries in the file whatever their kind, the Recycle Bin's and FSB's "other" entries included, as
 * FSB's summarize counts them; 0 for an index written before it was kept. groups is the file's group tree, root
 * first, each group before its subgroups; empty for an index written before it was kept, which the next vault
 * operation rebuilds (VaultSequence).
 *
 * The phone's Lock screen PIN entry (DevicePinEntry) is never in entries, so neither the owner's list nor an agent ever
 * sees it, and groups' counts leave it out; devicePins keeps only its id, never a value, and devicePinUsable one
 * Boolean, so the Vault tab and Settings can say when FSB would not type it (review 2B WR-05). total still counts it,
 * since total feeds the Delete vault confirmation and the backup nudge, which count everything the file holds.
 */
internal data class VaultIndex(
    val digest: String,
    val entries: List<IndexEntry>,
    val total: Int = 0,
    val groups: List<IndexGroup> = emptyList(),
    /** The live Lock screen PIN entries' ids, in file order (DevicePinEntry.ids); empty for an older index. */
    val devicePins: List<String> = emptyList(),
    /**
     * Whether exactly one live Lock screen PIN entry holds 4 to 16 ASCII digits (DevicePinEntry.usable): a Boolean, never
     * the value. null with no such entry, and for an index written before it was kept, which the next open rebuilds.
     */
    val devicePinUsable: Boolean? = null,
) {
    /** What the vault holds as the Lock screen PIN, by this index (DevicePinStatus.held). */
    fun devicePinHeld(): DevicePinHeld = DevicePinStatus.held(devicePins, devicePinUsable)

    /** An index that lists a Lock screen PIN but not whether FSB can use it, as one written before it was kept. */
    fun devicePinUnknown(): Boolean = devicePins.isNotEmpty() && devicePinUsable == null

    /** The entries the owner's list shows: every login and card but those in the Recycle Bin. */
    fun ownerEntries(): List<IndexEntry> = entries.filterNot { it.binned }

    /** The entries an agent may use in app: this kind, naming app, visible, and not in a denied group. */
    fun agentEntries(app: String, kind: VaultKind, denied: Set<String>): List<IndexEntry> =
        entries.filter {
            it.kind == kind && app in it.apps && !it.hidden && !VaultModel.inDeniedGroup(it.groupIds, denied)
        }

    fun toJson(): String {
        val list = JSONArray()
        for (entry in entries) {
            val item = JSONObject()
                .put("id", entry.id)
                .put("apps", JSONArray(entry.apps))
                .put("kind", entry.kind.name)
                .put("title", entry.title)
                .put("username", entry.username)
                .put("group", entry.group)
                .put("groupId", entry.groupId)
                .put("groupIds", JSONArray(entry.groupIds))
                .put("hidden", entry.hidden)
                .put("binned", entry.binned)
                .put("modified", entry.modified)
            if (entry.kind == VaultKind.Card) {
                item.put("cardBrand", entry.cardBrand)
                    .put("last4", entry.last4)
                    .put("holder", entry.holder)
                    .put("expiry", entry.expiry)
                    .put("has", JSONArray(entry.has.sorted()))
            }
            list.put(item)
        }
        val tree = JSONArray()
        for (group in groups) {
            tree.put(
                JSONObject()
                    .put("id", group.id)
                    .put("name", group.name)
                    // JSONObject leaves out a null, so the root has no parent key.
                    .put("parent", group.parentId)
                    .put("depth", group.depth)
                    .put("bin", group.binned)
                    .put("save", group.save)
                    .put("entries", group.entries),
            )
        }
        val root = JSONObject().put("v", VERSION).put("digest", digest).put("total", total).put("entries", list)
            .put("groups", tree)
        if (devicePins.isNotEmpty()) {
            root.put("devicePins", JSONArray(devicePins))
            devicePinUsable?.let { root.put("devicePinUsable", it) }
        }
        return root.toString()
    }

    companion object {
        /** The wrapped vault key. Every reserved key holds a dot and no dash, so none looks like a legacy entry id. */
        const val KEY = "vault.key"
        const val INDEX = "vault.index"
        const val DENIED = "vault.denied"
        const val AGENT_LOGINS = "vault.agent.logins"
        const val AGENT_CARDS = "vault.agent.cards"
        /** Set when the earlier vault's entries can never be decrypted: a new enrollment invalidated their key. */
        const val LEGACY_LOST = "vault.legacy.lost"
        /** When the vault was last exported, in wall-clock milliseconds; absent before the first export. */
        const val BACKUP_AT = "vault.backup.at"
        /** How many changes the vault has had since its last export. */
        const val BACKUP_CHANGES = "vault.backup.changes"
        private const val VERSION = 1

        val EMPTY = VaultIndex("", emptyList())

        /**
         * Logins and cards (FSB's "other" entries and the Lock screen PIN entry are left out), with or without an app;
         * total counts every view, that entry included. groups is the same database's groupsOf.
         */
        fun build(views: List<EntryView>, digest: String, groups: List<IndexGroup> = emptyList()): VaultIndex =
            VaultIndex(digest, views.mapNotNull(::entryOf), views.size, groups, DevicePinEntry.ids(views),
                DevicePinEntry.usable(views))

        /**
         * FSB's groupTree over the whole file: depth first from the root, without recursion, so a deeply nested
         * file cannot exhaust the stack. Unlike FSB's, the Recycle Bin and its groups are kept, marked binned, so
         * their entries are counted and the tab can leave them out.
         */
        fun groupsOf(db: KeePassDatabase): List<IndexGroup> {
            val bin = db.content.meta.recycleBinUuid?.takeUnless { it.mostSignificantBits == 0L && it.leastSignificantBits == 0L }
            val save = VaultModel.findSaveGroup(db)?.uuid
            val rows = ArrayList<IndexGroup>()
            // A group, its parent's id, its depth, and whether it is in the Recycle Bin.
            val stack = ArrayDeque<Triple<Group, String?, Int>>()
            val binned = HashSet<String>()
            stack.addLast(Triple(db.content.group, null, 0))
            while (stack.isNotEmpty()) {
                val (group, parent, depth) = stack.removeLast()
                val id = VaultModel.hexId(group.uuid)
                val inBin = group.uuid == bin || (parent != null && parent in binned)
                if (inBin) binned += id
                rows += IndexGroup(
                    id = id,
                    name = VaultModel.clip(group.name, VaultModel.MAX_NAME_LENGTH),
                    parentId = parent,
                    depth = depth,
                    binned = inBin,
                    save = group.uuid == save,
                    entries = group.entries.count { !DevicePinEntry.isMarked(it) },
                )
                for (child in group.groups.asReversed()) stack.addLast(Triple(child, id, depth + 1))
            }
            return rows
        }

        private fun entryOf(view: EntryView): IndexEntry? {
            if (DevicePinEntry.isMarked(view.customData)) return null
            val kind = VaultModel.classify(view.fields, view.customData) ?: return null
            val apps = VaultModel.appsOf(view.fields)
            val hidden = !VaultModel.isAgentVisible(view)
            val binned = view.inRecycleBin
            return when (kind) {
                VaultKind.Login -> {
                    val login = VaultModel.loginMetadata(view)
                    IndexEntry(
                        id = view.id, apps = apps, kind = kind, title = login.title, username = login.username,
                        group = login.group, groupId = view.groupId, groupIds = view.groupIds, hidden = hidden,
                        binned = binned, modified = view.modified,
                    )
                }
                VaultKind.Card -> {
                    val card = VaultModel.cardMetadata(view)
                    IndexEntry(
                        id = view.id, apps = apps, kind = kind, title = card.title, username = "",
                        group = VaultModel.clip(view.group, VaultModel.MAX_TITLE_LENGTH), groupId = view.groupId,
                        groupIds = view.groupIds, hidden = hidden, binned = binned, cardBrand = card.cardBrand,
                        last4 = card.last4,
                        holder = card.cardholderName,
                        expiry = VaultModel.expiryOf(view)?.let(VaultModel::expiryText).orEmpty(),
                        has = CardField.entries.filter { VaultModel.cardValue(view, it).isNotEmpty() }
                            .map { it.wire }.toSet(),
                        modified = view.modified,
                    )
                }
            }
        }

        /** The index stored as text; EMPTY for null or anything that does not read as one. */
        fun fromJson(text: String?): VaultIndex {
            if (text == null) return EMPTY
            return try {
                val root = JSONObject(text)
                if (root.getInt("v") != VERSION) return EMPTY
                val list = root.getJSONArray("entries")
                val entries = (0 until list.length()).map { readEntry(list.getJSONObject(it)) }
                val tree = root.optJSONArray("groups")
                val groups = if (tree == null) emptyList() else (0 until tree.length()).map { readGroup(tree.getJSONObject(it)) }
                val pins = root.optJSONArray("devicePins")?.let(::strings).orEmpty()
                val usable = if (pins.isNotEmpty() && root.has("devicePinUsable")) root.getBoolean("devicePinUsable") else null
                VaultIndex(root.getString("digest"), entries, root.optInt("total", 0).coerceAtLeast(0), groups, pins, usable)
            } catch (error: Exception) {
                EMPTY
            }
        }

        private fun strings(array: JSONArray): List<String> = (0 until array.length()).map(array::getString)

        private fun readEntry(item: JSONObject): IndexEntry {
            val kind = VaultKind.valueOf(item.getString("kind"))
            val card = kind == VaultKind.Card
            return IndexEntry(
                id = item.getString("id"),
                apps = strings(item.getJSONArray("apps")),
                kind = kind,
                title = item.getString("title"),
                username = item.getString("username"),
                group = item.getString("group"),
                groupId = item.getString("groupId"),
                groupIds = strings(item.getJSONArray("groupIds")),
                hidden = item.getBoolean("hidden"),
                binned = item.getBoolean("binned"),
                cardBrand = if (card) item.getString("cardBrand") else "",
                last4 = if (card) item.getString("last4") else "",
                holder = if (card) item.getString("holder") else "",
                expiry = if (card) item.getString("expiry") else "",
                has = if (card) strings(item.getJSONArray("has")).toSet() else emptySet(),
                modified = item.optLong("modified", 0L),
            )
        }

        private fun readGroup(item: JSONObject): IndexGroup = IndexGroup(
            id = item.getString("id"),
            name = item.getString("name"),
            parentId = if (item.isNull("parent")) null else item.getString("parent"),
            depth = item.getInt("depth"),
            binned = item.getBoolean("bin"),
            save = item.getBoolean("save"),
            entries = item.getInt("entries"),
        )
    }
}
