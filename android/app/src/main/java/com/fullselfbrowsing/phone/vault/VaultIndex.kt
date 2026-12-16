package com.fullselfbrowsing.phone.vault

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
 * The plaintext index of the vault file, kept in prefs fsb-phone-vault and rebuilt on every save, so listing needs
 * no fingerprint. digest is the SHA-256 of the file it was built from; a different file means it is stale. total is
 * the number of entries in the file whatever their kind, the Recycle Bin's and FSB's "other" entries included, as
 * FSB's summarize counts them; 0 for an index written before it was kept.
 */
internal data class VaultIndex(val digest: String, val entries: List<IndexEntry>, val total: Int = 0) {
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
            if (entry.kind == VaultKind.Card) {
                item.put("cardBrand", entry.cardBrand)
                    .put("last4", entry.last4)
                    .put("holder", entry.holder)
                    .put("expiry", entry.expiry)
                    .put("has", JSONArray(entry.has.sorted()))
            }
            list.put(item)
        }
        return JSONObject().put("v", VERSION).put("digest", digest).put("total", total).put("entries", list).toString()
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

        /** Logins and cards (FSB's "other" entries are left out), with or without an app; total counts every view. */
        fun build(views: List<EntryView>, digest: String): VaultIndex =
            VaultIndex(digest, views.mapNotNull(::entryOf), views.size)

        private fun entryOf(view: EntryView): IndexEntry? {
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
                        binned = binned,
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
                VaultIndex(root.getString("digest"), entries, root.optInt("total", 0).coerceAtLeast(0))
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
            )
        }
    }
}
