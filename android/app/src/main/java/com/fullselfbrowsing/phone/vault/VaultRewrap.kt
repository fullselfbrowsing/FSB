package com.fullselfbrowsing.phone.vault

import org.json.JSONObject
import java.security.MessageDigest

/**
 * Which Keystore key wraps the stored vault key, as the stored JSON's "v" field says. None: nothing is stored.
 * Biometric: no "v", the version-1 blob under fsb.phone.vault.aes. Unlocked: "v" is 2, the blob under
 * fsb.phone.vault.key. Unknown: any other "v", or text that is not a JSON object; it is never opened.
 */
internal enum class WrapKind { None, Biometric, Unlocked, Unknown }

/** The phone has no secure screen lock, so the unlocked-device key is neither made nor used. */
internal class NoScreenLockException : Exception("no secure screen lock")

/** A version-2 blob is stored and its Keystore key, fsb.phone.vault.key, is gone. */
internal class VaultKeyLostException : Exception("the vault key is gone")

/** The phone made no usable unlocked-device key: making it failed, or a fresh key failed its round trip. */
internal class VaultKeyRefusedException(cause: Throwable? = null) : Exception("the phone refused the vault key", cause)

/**
 * The one-time update of a version-1 vault: its key, unwrapped with the cipher the update's one prompt released,
 * is wrapped again by the unlocked-device key and stored as version 2. Pure, so the order runs on fakes; VaultStore
 * binds the ports to the Keystore and the prefs, on the fsb-vault thread.
 */
internal object VaultRewrap {
    /** null gives None; JSON with no "v" gives Biometric; "v" equal to the number 2 gives Unlocked; anything else Unknown. */
    fun kindOf(text: String?): WrapKind {
        if (text == null) return WrapKind.None
        val json = try {
            JSONObject(text)
        } catch (_: Exception) {
            return WrapKind.Unknown
        }
        if (!json.has("v")) return WrapKind.Biometric
        val version = json.opt("v")
        return if ((version is Int || version is Long) && (version as Number).toLong() == 2L) WrapKind.Unlocked else WrapKind.Unknown
    }

    /**
     * Whether fsb.phone.vault.aes may be deleted now: no version-1 blob needs it, and no readable entry of the
     * earlier per-entry vault is left under it. Biometric and Unknown keep it.
     */
    fun sweepDue(kind: WrapKind, legacyLeft: Boolean): Boolean =
        (kind == WrapKind.None || kind == WrapKind.Unlocked) && !legacyLeft

    /** What the update touches, so its order runs on fakes in a JVM test. */
    interface Ports {
        /** The stored wrapped-key text, or null. */
        fun storedText(): String?
        /** The vault key from the version-1 blob, with the cipher the update's prompt authorized. */
        fun unwrapOld(): ByteArray
        /** Makes fsb.phone.vault.key, or reuses one an earlier try left. Throws NoScreenLockException, VaultKeyRefusedException or any other. */
        fun createNew()
        /** key wrapped by fsb.phone.vault.key, as {"v":2,"iv","data"}. Not committed here. */
        fun wrapNew(key: ByteArray): String
        /** The key back out of blob, with fsb.phone.vault.key. */
        fun unwrapNew(blob: String): ByteArray
        /**
         * Deletes fsb.phone.vault.key, only while the stored blob is still version 1, so nothing stored is under it.
         * Called when a wrap throws or does not open, so the next try makes and proves a fresh key rather than
         * failing on an untested one an earlier try left (review 2 IN-01). Never throws.
         */
        fun dropNew()
        /** Stores blob only while old is still stored. False leaves old stored, in memory and on disk. */
        fun commitIfStill(old: String, blob: String): Boolean
        /** Whether a readable entry of the earlier per-entry vault remains. May throw. */
        fun legacyLeft(): Boolean
        /** Deletes fsb.phone.vault.aes. */
        fun deleteOld()
    }

    enum class Result { Updated, NotPending, NoScreenLock, Refused, Failed }

    /**
     * The update, in this order: read the stored blob, which must still be version 1; unwrap the old; make the new
     * key; wrap with it; check the wrap by unwrapping it; commit in one compare-and-set; zero every copy of the key;
     * then delete fsb.phone.vault.aes only when no readable legacy entry is left. Nothing is committed before the
     * check passes, and a failed commit leaves the version-1 blob stored, because commitIfStill puts it back. A wrap
     * that throws or does not open drops the new key, which nothing stored is under (review 2 IN-01). A crash between
     * the commit and the delete only leaves the old alias for the sweep (VaultStore.sweepOldKey).
     * Once the commit succeeded the vault is updated, whatever the count of legacy entries or the delete did.
     */
    fun run(ports: Ports): Result {
        val old = try {
            ports.storedText()
        } catch (_: Exception) {
            return Result.Failed
        }
        if (old == null || kindOf(old) != WrapKind.Biometric) return Result.NotPending
        val key = try {
            ports.unwrapOld()
        } catch (_: Exception) {
            return Result.Failed
        }
        try {
            try {
                ports.createNew()
            } catch (_: NoScreenLockException) {
                return Result.NoScreenLock
            } catch (_: Exception) {
                return Result.Refused
            }
            val blob = try {
                ports.wrapNew(key)
            } catch (_: NoScreenLockException) {
                ports.dropNew()
                return Result.NoScreenLock
            } catch (_: Exception) {
                ports.dropNew()
                return Result.Refused
            }
            if (kindOf(blob) != WrapKind.Unlocked) return Result.Refused
            if (!opensTo(ports, blob, key)) {
                ports.dropNew()
                return Result.Refused
            }
            val committed = try {
                ports.commitIfStill(old, blob)
            } catch (_: Exception) {
                false
            }
            if (!committed) return Result.Failed
        } finally {
            key.fill(0)
        }
        val left = runCatching { ports.legacyLeft() }.getOrDefault(true)
        if (!left) runCatching { ports.deleteOld() }
        return Result.Updated
    }

    /** Whether blob unwraps to key. The copy unwrapNew returned is zeroed before this answers. */
    private fun opensTo(ports: Ports, blob: String, key: ByteArray): Boolean {
        val check = try {
            ports.unwrapNew(blob)
        } catch (_: Exception) {
            return false
        }
        return try {
            MessageDigest.isEqual(check, key)
        } finally {
            check.fill(0)
        }
    }
}
