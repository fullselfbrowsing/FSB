package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.fullselfbrowsing.phone.safety.NoGoList
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal enum class VaultKind { Login, Card }

internal data class VaultEntry(
    val id: String,
    val app: String,
    val kind: VaultKind,
    val masked: String,
) {
    fun metadata(): Map<String, String> = mapOf(
        "id" to id,
        "package" to app,
        (if (kind == VaultKind.Login) "maskedUsername" else "maskedCard") to masked,
    )

    fun aad(): ByteArray = "$id\n$app\n${kind.name}\n$masked".encodeToByteArray()
}

internal class PhoneVault(context: Context) {
    private val store = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun entries(app: String? = null, kind: VaultKind? = null): List<VaultEntry> =
        store.all.keys.mapNotNull { saved(it)?.entry }
            .filter { (app == null || it.app == app) && (kind == null || it.kind == kind) }
            .sortedWith(compareBy({ it.app }, { it.kind.name }, { it.id }))

    fun newEntry(app: String, kind: VaultKind, username: String, value: String): VaultEntry? {
        if (!packageName.matches(app) || NoGoList.refuses(app) ||
            app == com.fullselfbrowsing.phone.project.WindowFilter.OWN_PACKAGE
        ) return null
        if (kind == VaultKind.Login && (username.isBlank() || username.length > 320 || value.isEmpty() ||
                value.length > 512 || value.any(Char::isISOControl))
        ) return null
        if (kind == VaultKind.Card && !cardNumber.matches(value)) return null
        val masked = if (kind == VaultKind.Card) "•••• ${value.takeLast(4)}" else "••••"
        return VaultEntry(UUID.randomUUID().toString(), app, kind, masked)
    }

    fun encryptOperation(): Cipher =
        Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.ENCRYPT_MODE, key(create = true))
        }

    fun store(entry: VaultEntry, cipher: Cipher, username: String, value: String): Boolean {
        if (store.all.size >= MAX_ENTRIES) return false
        val plain = JSONObject().put("username", username).put("value", value).toString().encodeToByteArray()
        return try {
            cipher.updateAAD(entry.aad())
            val record = JSONObject()
                .put("app", entry.app)
                .put("kind", entry.kind.name)
                .put("masked", entry.masked)
                .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .put("data", Base64.encodeToString(cipher.doFinal(plain), Base64.NO_WRAP))
            store.edit().putString(entry.id, record.toString()).commit()
        } finally {
            plain.fill(0)
        }
    }

    fun decryptOperation(entry: VaultEntry): Cipher {
        val record = saved(entry.id)?.takeIf { it.entry == entry } ?: error("Entry removed")
        return Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, key(create = false), GCMParameterSpec(128, record.iv))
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

    fun remove(id: String): Boolean = store.edit().remove(id).commit()

    private fun key(create: Boolean): SecretKey {
        val keystore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keystore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        check(create)
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setUserAuthenticationRequired(true)
                    .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                    .build(),
            )
            generateKey()
        }
    }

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
        /** The entries' preferences file. Kept out of backup and phone-to-phone transfer: the key never leaves this phone. */
        internal const val PREFS = "fsb-phone-vault"
        private const val KEY_ALIAS = "fsb.phone.vault.aes"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val MAX_ENTRIES = 100
        private val packageName = Regex("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*){1,15}")
        private val cardNumber = Regex("[0-9]{12,19}")
    }
}
