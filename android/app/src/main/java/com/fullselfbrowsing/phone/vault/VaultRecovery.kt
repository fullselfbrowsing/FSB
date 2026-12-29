package com.fullselfbrowsing.phone.vault

/**
 * What the vault does when the Keystore key that wraps its key is gone for good. Two keys can wrap it, and the
 * stored blob's version says which (VaultKeyWrap):
 * - a version-1 vault, under fsb.phone.vault.aes, is lost to a new fingerprint enrollment, as before. That key's
 *   spec keeps Android's default, so an enrollment invalidates it, and nothing it protected can be read again: not
 *   the wrapped vault key, so not the vault file, and not the earlier vault's entries;
 * - a version-2 vault, under fsb.phone.vault.key, asks for no fingerprint, so no enrollment touches it. It is lost
 *   only when Android deletes that key, which Android 12 to 14 do when the screen lock is removed.
 * A locked phone is never a lost key. Pure, so every rule runs on fakes; VaultStore and VaultKeyWrap do the
 * Keystore, prefs and file work.
 */
internal object VaultRecovery {
    enum class Step { None, ReplaceKey, OfferNewVault }

    /**
     * None while the key works. With no wrapped key and no file there is nothing left to lose, since the earlier
     * vault's entries are unreadable already: the key is replaced and the owner saves as usual. With a file or a
     * wrapped key, the vault is locked on this phone, and only the owner may start a new one, which deletes it.
     */
    fun step(invalidated: Boolean, hasKey: Boolean, hasFile: Boolean): Step = when {
        !invalidated -> Step.None
        !hasKey && !hasFile -> Step.ReplaceKey
        else -> Step.OfferNewVault
    }

    /**
     * The cipher a first write wraps its new vault key with. A first write runs only with no wrapped key and no
     * file (VaultSequence.keyChoice), so nothing is stored under the key: when make fails because the key is
     * unusable, replaceKey makes a fresh key with the same spec and make runs once more.
     */
    fun <C> firstWriteCipher(make: () -> C, invalidated: (Exception) -> Boolean, replaceKey: () -> Unit): C =
        try {
            make()
        } catch (error: Exception) {
            if (!invalidated(error)) throw error
            replaceKey()
            make()
        }

    /** What starting a new vault touches, so its order runs on fakes in a JVM test. */
    interface ResetPorts {
        fun keyInvalidated(): Boolean
        fun hasKey(): Boolean
        fun hasFile(): Boolean
        /**
         * Removes the locked-usable copy of the Lock screen PIN in its own commit; true when it is gone. It runs before
         * the file or the key is deleted, so no interruption leaves the copy behind a deleted vault (quick task
         * 261216-tr0, review 2A CR-01).
         */
        fun dropDevicePin(): Boolean
        /** Deletes the vault file and its temp file; true when neither is left. */
        fun deleteFile(): Boolean
        /**
         * Removes the wrapped key, the index, the groups an earlier build let the owner turn off, the two switches,
         * which read as on again, and the backup record.
         */
        fun clearState(): Boolean
        /**
         * Retires the keys: marks the earlier vault's entries unreadable when the earlier vault's key is invalidated,
         * deletes the unlocked-device key, and sweeps the earlier vault's key once nothing readable needs it. The
         * next first write makes and tests a fresh unlocked-device key.
         */
        fun replaceKey()
    }

    /**
     * "Start a new vault", after the owner confirmed it. It runs only in Step.OfferNewVault, so a vault the key
     * still opens is never deleted. The locked-usable copy of the Lock screen PIN goes first, then the file, then the
     * wrapped key and the rest, and the Keystore keys last. An interruption leaves a state this recovers from: a
     * wrapped key with no file is offered a new vault again, and no key with no file makes a fresh Keystore key on the
     * next save. A copy that will not go stops it, with the vault left as it was.
     */
    fun startNew(ports: ResetPorts): Boolean {
        if (step(ports.keyInvalidated(), ports.hasKey(), ports.hasFile()) != Step.OfferNewVault) return false
        if (!ports.dropDevicePin()) return false
        if (!ports.deleteFile()) return false
        if (!ports.clearState()) return false
        ports.replaceKey()
        return true
    }

    /** What Forgot PIN and Delete vault wipe, so the order runs on fakes in a JVM test. */
    interface WipePorts {
        /** As ResetPorts.dropDevicePin: first, before the file goes (CR-01). */
        fun dropDevicePin(): Boolean
        /** Deletes the vault file and its temp file; true when neither is left. */
        fun deleteFile(): Boolean
        /** As ResetPorts.clearState. */
        fun clearState(): Boolean
        /** Deletes every entry of the earlier vault, and the mark that they were lost; true when none is left. */
        fun removeLegacy(): Boolean
    }

    /**
     * Forgot PIN and Delete vault, after the owner confirmed them: the locked-usable copy of the Lock screen PIN, the
     * file, then the wrapped key, index and the rest, then the earlier vault's entries, stopping at the first that
     * fails. Unlike startNew it runs whatever
     * the step, since the owner may always delete their own vault. The Keystore keys are not touched here: once this
     * answers true, VaultStore deletes the unlocked-device key, so a new vault never reuses a key nothing tested,
     * and sweeps the earlier vault's key.
     */
    fun reset(ports: WipePorts): Boolean {
        if (!ports.dropDevicePin()) return false
        if (!ports.deleteFile()) return false
        if (!ports.clearState()) return false
        return ports.removeLegacy()
    }
}
