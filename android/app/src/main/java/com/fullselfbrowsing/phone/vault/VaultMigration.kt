package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.database.KeePassDatabase

/** One entry of the phone's earlier vault, decrypted for its move. A legacy card's username is always "". */
internal data class LegacyRecord(
    val id: String,
    val app: String,
    val kind: VaultKind,
    val username: String,
    val value: String,
) {
    override fun toString(): String = "LegacyRecord($id, $app, $kind)"
}

/**
 * Moving the earlier vault's per-entry ciphertexts into the vault file. The settings screen decrypts each entry
 * under its own prompt, then runs migrate as one operation under one more; VaultSequence deletes the old keys only
 * after the file and the index are written.
 */
internal object VaultMigration {
    /** A legacy entry's key is its dashed UUID. Every reserved key (vault.key, vault.index, ...) is left out. */
    private val LEGACY_KEY = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

    fun legacyKeys(keys: Collection<String>): List<String> = keys.filter(LEGACY_KEY::matches)

    /**
     * Adds every record the file does not already carry as FSB_LegacyKey. A login is titled with its app's label,
     * else the package; a card keeps its number, brand and the default title, with no holder and no expiry, as the
     * earlier vault never stored them. A record the writer refuses is left out and its legacy key stays.
     * legacyIds lists every record the file now carries, so a rerun deletes only keys already moved.
     */
    fun migrate(db: KeePassDatabase, records: List<LegacyRecord>, label: (String) -> String?): OpResult<Int> {
        val present = VaultFile.views(db)
            .map { VaultModel.customDataValue(it.customData, VaultModel.CustomData.LEGACY_KEY) }
            .filter { it.isNotEmpty() }
            .toHashSet()
        var next = db
        var moved = 0
        for (record in records) {
            if (record.id in present) continue
            val created = try {
                when (record.kind) {
                    VaultKind.Login -> VaultModel.createLogin(
                        next,
                        LoginInput(
                            title = label(record.app)?.takeIf { it.isNotBlank() } ?: record.app,
                            username = record.username,
                            password = record.value,
                            app = record.app,
                            legacyKey = record.id,
                        ),
                    )
                    VaultKind.Card -> VaultModel.createCard(
                        next,
                        CardInput(cardNumber = record.value, app = record.app, legacyKey = record.id),
                        legacy = true,
                    )
                }
            } catch (_: VaultInvalid) {
                continue
            }
            next = created.db
            present += record.id
            moved += 1
        }
        return OpResult(
            value = moved,
            changed = if (moved > 0) next else null,
            legacyIds = records.map { it.id }.filter { it in present }.distinct(),
        )
    }
}
