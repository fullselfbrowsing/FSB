package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

internal enum class VaultKind { Login, Card }

/** An entry of the phone's earlier vault: one ciphertext per entry, keyed by its UUID. */
internal data class VaultEntry(
    val id: String,
    val app: String,
    val kind: VaultKind,
    val masked: String,
) {
    fun aad(): ByteArray = "$id\n$app\n${kind.name}\n$masked".encodeToByteArray()
}

/**
 * The reader of the phone's earlier vault, kept only to move its entries into the vault file. Nothing new is
 * written here; VaultStore owns the file, its key and its index in the same prefs.
 */
internal class PhoneVault(context: Context) {
    private val store = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** The legacy entries: dashed-UUID keys that read as records. The vault file's reserved keys never count. */
    fun entries(app: String? = null, kind: VaultKind? = null): List<VaultEntry> =
        VaultMigration.legacyKeys(store.all.keys).mapNotNull { saved(it)?.entry }
            .filter { (app == null || it.app == app) && (kind == null || it.kind == kind) }
            .sortedWith(compareBy({ it.app }, { it.kind.name }, { it.id }))

    fun decryptOperation(entry: VaultEntry): Cipher {
        val record = saved(entry.id)?.takeIf { it.entry == entry } ?: error("Entry removed")
        return Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, VaultKeyWrap.key(create = false), GCMParameterSpec(128, record.iv))
        }
    }

    fun use(entry: VaultEntry, cipher: Cipher, fill: (String, String) -> Boolean): Boolean {
        val record = saved(entry.id)?.takeIf { it.entry == entry } ?: return false
        cipher.updateAAD(entry.aad())
        val plain = cipher.doFinal(record.data)
        return try {
            val values = JSONObject(plain.decodeToString())
            fill(values.getString("username"), values.getString("value"))
        } finally {
            plain.fill(0)
        }
    }

    /** Deletes one legacy entry. A reserved key is never touched. */
    fun remove(id: String): Boolean =
        VaultMigration.legacyKeys(listOf(id)).isNotEmpty() && store.edit().remove(id).commit()

    private fun saved(id: String): EncryptedEntry? = runCatching {
        val raw = store.getString(id, null) ?: return null
        val obj = JSONObject(raw)
        EncryptedEntry(
            VaultEntry(id, obj.getString("app"), VaultKind.valueOf(obj.getString("kind")), obj.getString("masked")),
            Base64.decode(obj.getString("iv"), Base64.NO_WRAP),
            Base64.decode(obj.getString("data"), Base64.NO_WRAP),
        )
    }.getOrNull()

    private data class EncryptedEntry(val entry: VaultEntry, val iv: ByteArray, val data: ByteArray)

    companion object {
        /**
         * The vault's preferences file: the legacy entries, and the vault file's wrapped key, index, denied groups
         * and switches. Kept out of backup and phone-to-phone transfer: the key never leaves this phone.
         */
        internal const val PREFS = "fsb-phone-vault"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
