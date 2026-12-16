package com.fullselfbrowsing.phone.vault

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyPermanentlyInvalidatedException
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.removeEntry
import app.keemobile.kotpass.models.Entry
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.safety.AppAccess
import org.json.JSONArray
import java.io.File
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.Executors
import javax.crypto.Cipher

/** The cipher one operation's prompt authenticates, or a refusal when there is nothing it could open. */
internal sealed interface KeyStep {
    data class Ready(val cipher: Cipher, val wrapping: Boolean) : KeyStep
    data object Refused : KeyStep
}

/**
 * The one owner of the vault file, its wrapped key and its index, for the whole process. Every operation, from
 * the service's fills and from the settings screen, runs VaultSequence on the one fsb-vault thread, so no two
 * read-modify-writes overlap and a first write's key is committed only while none is stored.
 */
internal object VaultStore {
    private val executor = Executors.newSingleThreadExecutor { task -> Thread(task, "fsb-vault").apply { isDaemon = true } }
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private val random = SecureRandom()
    private val GROUP_ID = Regex("[0-9a-f]{32}")
    const val MAX_DENIED = 10_000

    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PhoneVault.PREFS, Context.MODE_PRIVATE)

    fun index(context: Context): VaultIndex = VaultIndex.fromJson(prefs(context).getString(VaultIndex.INDEX, null))

    /** The groups agents may not use, as 32-hex group ids (FSB's key), at most MAX_DENIED. */
    fun denied(context: Context): Set<String> = deniedOf(runCatching { prefs(context).getString(VaultIndex.DENIED, null) }.getOrNull())

    fun switches(context: Context): VaultSwitches {
        val prefs = prefs(context)
        return VaultSwitches(
            agentLogins = runCatching { prefs.getBoolean(VaultIndex.AGENT_LOGINS, true) }.getOrDefault(true),
            agentCards = runCatching { prefs.getBoolean(VaultIndex.AGENT_CARDS, true) }.getOrDefault(true),
        )
    }

    internal fun deniedOf(text: String?): Set<String> {
        if (text == null) return emptySet()
        return try {
            val list = JSONArray(text)
            (0 until list.length()).asSequence()
                .mapNotNull { list.opt(it) as? String }
                .filter(GROUP_ID::matches)
                .take(MAX_DENIED)
                .toSet()
        } catch (_: Exception) {
            emptySet()
        }
    }

    /**
     * The cipher for one operation. A wrapped key gives its DECRYPT cipher. A write with no key and no file gives
     * the ENCRYPT cipher that wraps a new key; when a new enrollment invalidated the Keystore key, that key is
     * replaced first, since nothing it protected is left to lose (VaultRecovery.Step.ReplaceKey). A fill with no
     * key, or a file with no key, is refused. An invalidated key with a wrapped key stored reaches the caller as
     * KeyPermanentlyInvalidatedException: only the owner may start a new vault over it.
     */
    fun operationCipher(context: Context, write: Boolean): KeyStep {
        val prefs = prefs(context)
        val choice = VaultSequence.keyChoice(
            prefs.contains(VaultIndex.KEY),
            File(context.filesDir, VaultFile.NAME).exists(),
            write,
        )
        return when (choice) {
            VaultSequence.KeyChoice.Unwrap -> KeyStep.Ready(VaultKeyWrap.unwrapOperation(prefs), wrapping = false)
            VaultSequence.KeyChoice.Wrap -> KeyStep.Ready(
                VaultRecovery.firstWriteCipher(VaultKeyWrap::wrapOperation, { it is KeyPermanentlyInvalidatedException }) {
                    replaceKey(context)
                },
                wrapping = true,
            )
            VaultSequence.KeyChoice.Refused -> KeyStep.Refused
        }
    }

    /** What a new enrollment leaves the settings screen to do (VaultRecovery.step). Asks for no fingerprint. */
    fun recoveryStep(context: Context): VaultRecovery.Step = VaultRecovery.step(
        VaultKeyWrap.invalidated(),
        prefs(context).contains(VaultIndex.KEY),
        File(context.filesDir, VaultFile.NAME).exists(),
    )

    /** Whether the earlier vault's entries are unreadable for good: the Keystore key they were under is gone. */
    fun legacyLost(context: Context): Boolean =
        runCatching { prefs(context).getBoolean(VaultIndex.LEGACY_LOST, false) }.getOrDefault(false)

    /**
     * Records that the earlier vault's entries can never be decrypted, when there are any: a new enrollment
     * invalidated the Keystore key that encrypted them. They stay where they are, and the move no longer asks for
     * them.
     */
    fun markLegacyLost(context: Context) {
        if (PhoneVault(context).entries().isEmpty()) return
        prefs(context).edit().putBoolean(VaultIndex.LEGACY_LOST, true).commit()
    }

    private fun replaceKey(context: Context) {
        markLegacyLost(context)
        VaultKeyWrap.replaceKey()
    }

    /**
     * Starts a new, empty vault over one a new enrollment locked, after the owner confirmed that its entries are
     * deleted (VaultRecovery.startNew). On the vault thread, so no operation overlaps it; done runs on main.
     */
    fun startNewVault(context: Context, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val started = try {
                VaultRecovery.startNew(resetPorts(app))
            } catch (_: Exception) {
                false
            }
            main.post { done(started) }
        }
    }

    private fun resetPorts(context: Context): VaultRecovery.ResetPorts {
        val prefs = prefs(context)
        val dir = context.filesDir
        return object : VaultRecovery.ResetPorts {
            override fun keyInvalidated(): Boolean = VaultKeyWrap.invalidated()
            override fun hasKey(): Boolean = prefs.contains(VaultIndex.KEY)
            override fun hasFile(): Boolean = File(dir, VaultFile.NAME).exists()

            override fun deleteFile(): Boolean =
                listOf(VaultFile.NAME, VaultFile.TEMP_NAME).map { File(dir, it) }.all { !it.exists() || it.delete() }

            override fun clearState(): Boolean = prefs.edit()
                .remove(VaultIndex.KEY)
                .remove(VaultIndex.INDEX)
                .remove(VaultIndex.DENIED)
                .remove(VaultIndex.AGENT_LOGINS)
                .remove(VaultIndex.AGENT_CARDS)
                .remove(VaultIndex.BACKUP_AT)
                .remove(VaultIndex.BACKUP_CHANGES)
                .commit()

            override fun replaceKey() = this@VaultStore.replaceKey(context)
        }
    }

    /**
     * Forgot PIN and Delete vault: deletes the vault file, its wrapped key, index, denied groups, switches and
     * backup record, and every entry of the earlier vault (VaultRecovery.reset). It asks for no fingerprint and
     * leaves the Keystore key alone. On the vault thread, so no operation overlaps it; done runs on main.
     */
    fun resetVault(context: Context, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val wiped = try {
                VaultRecovery.reset(wipePorts(app))
            } catch (_: Exception) {
                false
            }
            main.post { done(wiped) }
        }
    }

    private fun wipePorts(context: Context): VaultRecovery.WipePorts {
        val reset = resetPorts(context)
        val prefs = prefs(context)
        return object : VaultRecovery.WipePorts {
            override fun deleteFile(): Boolean = reset.deleteFile()
            override fun clearState(): Boolean = reset.clearState()

            override fun removeLegacy(): Boolean {
                val legacy = PhoneVault(context)
                val removed = legacy.entries().map { legacy.remove(it.id) }.all { it }
                return removed && prefs.edit().remove(VaultIndex.LEGACY_LOST).commit()
            }
        }
    }

    /** Stores the owner's two agent switches, on the vault thread; done runs on main. */
    fun setSwitches(context: Context, switches: VaultSwitches, done: (Boolean) -> Unit) {
        val app = context.applicationContext
        executor.execute {
            val saved = try {
                prefs(app).edit()
                    .putBoolean(VaultIndex.AGENT_LOGINS, switches.agentLogins)
                    .putBoolean(VaultIndex.AGENT_CARDS, switches.agentCards)
                    .commit()
            } catch (_: Exception) {
                false
            }
            main.post { done(saved) }
        }
    }

    /**
     * Runs op on the vault thread with the cipher the prompt released, then gives the outcome on the main thread.
     * done always runs: an OutOfMemoryError from opening the file or its KDF is the unreadable outcome, not a
     * crash of the process and the accessibility service with it.
     */
    fun <T> run(
        context: Context,
        ready: KeyStep.Ready,
        authenticated: Cipher,
        op: (KeePassDatabase) -> OpResult<T>,
        done: (Outcome<T>) -> Unit,
    ) {
        val app = context.applicationContext
        executor.execute {
            val outcome: Outcome<T> = try {
                VaultSequence.run(ports(app, authenticated), ready.wrapping, op)
            } catch (_: Exception) {
                Outcome.Failed(VaultFailure.OpError)
            } catch (_: OutOfMemoryError) {
                Outcome.Failed(VaultFailure.Unreadable)
            }
            main.post { done(outcome) }
        }
    }

    private fun ports(context: Context, cipher: Cipher): VaultPorts {
        val prefs = prefs(context)
        val dir = context.filesDir
        val file = File(dir, VaultFile.NAME)
        return object : VaultPorts {
            override fun hasKey(): Boolean = prefs.contains(VaultIndex.KEY)
            override fun hasFile(): Boolean = file.exists()
            override fun newKey(): ByteArray = ByteArray(VaultFile.KEY_BYTES).also(random::nextBytes)
            override fun unwrap(): ByteArray = VaultKeyWrap.unwrap(cipher, prefs)
            override fun wrap(key: ByteArray): String = VaultKeyWrap.wrap(cipher, key)

            // Atomic: only this thread writes the vault's prefs.
            override fun commitKeyIfAbsent(blob: String): Boolean {
                if (prefs.contains(VaultIndex.KEY)) return false
                return prefs.edit().putString(VaultIndex.KEY, blob).commit()
            }

            override fun readFile(): ByteArray? {
                if (!file.exists()) return null
                if (file.length() > KdbxHeaderCheck.Limits.MAX_FILE_BYTES) throw VaultUnreadable("too_large")
                return file.readBytes()
            }

            override fun writeFile(db: KeePassDatabase, key: ByteArray, copies: KeyCopies): String =
                VaultFile.save(db, dir, key, copies)
            override fun readIndex(): VaultIndex = index(context)
            override fun commitIndex(index: VaultIndex): Boolean =
                prefs.edit().putString(VaultIndex.INDEX, index.toJson()).commit()

            override fun removeLegacy(ids: List<String>): Boolean {
                val legacy = PhoneVault(context)
                return ids.map { legacy.remove(it) }.all { it }
            }
        }
    }
}

/**
 * The settings screen's operations, as pure functions over the database. New entries go into FSB's save group;
 * a delete removes the entry for good, as FSB's does (kotpass records it as a deleted object).
 */
internal object VaultOps {
    fun addLogin(input: LoginInput): (KeePassDatabase) -> OpResult<String> = { db ->
        val created = VaultModel.createLogin(db, input)
        OpResult(created.id, created.db)
    }

    fun addCard(input: CardInput): (KeePassDatabase) -> OpResult<String> = { db ->
        val created = VaultModel.createCard(db, input)
        OpResult(created.id, created.db)
    }

    /** True when the entry was there and is gone; nothing changes for an id the file does not hold. */
    fun delete(id: String): (KeePassDatabase) -> OpResult<Boolean> = { db ->
        val uuid = runCatching { UUID.fromString(id) }.getOrNull()
        if (uuid == null || VaultFile.views(db).none { it.id == id }) {
            OpResult(false)
        } else {
            OpResult(true, db.removeEntry(uuid))
        }
    }
}

/**
 * What the settings screen accepts before it asks for a fingerprint. The earlier vault's rules stay: a valid
 * package that is neither this app nor one that answers no_go (a no-go app the owner switched to Ask or Auto may
 * be saved), a username and password within their lengths and free of control characters; a card number, expiry
 * and security code by FSB's writeCard rules.
 */
internal object VaultEntryRules {
    const val MAX_PASSWORD_LENGTH = 512

    fun appAllowed(app: String): Boolean =
        VaultModel.PACKAGE.matches(app) && AppAccess.answer(app) != AppAccess.NO_GO && app != WindowFilter.OWN_PACKAGE

    /** The login to add, or null. A blank title falls back to label, then to the package. */
    fun login(app: String, title: String, username: String, password: String, label: String?): LoginInput? {
        if (!appAllowed(app)) return null
        if (username.isBlank() || username.length > VaultModel.MAX_USERNAME_LENGTH || username.any(Char::isISOControl)) return null
        if (password.isEmpty() || password.length > MAX_PASSWORD_LENGTH || password.any(Char::isISOControl)) return null
        if (title.length > VaultModel.MAX_TITLE_LENGTH || title.any(Char::isISOControl)) return null
        val named = title.trim().ifEmpty { label?.trim()?.take(VaultModel.MAX_TITLE_LENGTH).orEmpty() }
        val input = LoginInput(title = named.ifEmpty { null }, username = username, password = password, app = app)
        return input.takeIf { writes { VaultModel.writeLogin(it, input) } }
    }

    /** The card to add, or null. expiry is MM/YY (or another form FSB reads); holder and cvv may be blank. */
    fun card(app: String, number: String, holder: String, expiry: String, cvv: String): CardInput? {
        if (!appAllowed(app)) return null
        if (holder.length > VaultModel.MAX_NAME_LENGTH || holder.any(Char::isISOControl)) return null
        if (!VaultModel.isCardNumber(number)) return null
        val parsed = VaultModel.parseExpiry(expiry) ?: return null
        val input = CardInput(
            cardholderName = holder.trim().ifEmpty { null },
            cardNumber = number,
            expiryMonth = VaultModel.pad2(parsed.month),
            expiryYear = parsed.year.toString(),
            cvv = cvv.trim().ifEmpty { null },
            app = app,
        )
        return input.takeIf { writes { VaultModel.writeCard(it, input) } }
    }

    /** Whether the writer takes the input, tried on a blank entry so nothing is touched. */
    private fun writes(write: (Entry) -> Entry): Boolean = try {
        write(Entry(uuid = UUID.randomUUID()))
        true
    } catch (_: VaultInvalid) {
        false
    }
}
