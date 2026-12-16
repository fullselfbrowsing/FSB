package com.fullselfbrowsing.phone.vault

/**
 * What the vault does after a new fingerprint enrollment invalidated the Keystore key fsb.phone.vault.aes. Its spec
 * keeps Android's default, so a new enrollment invalidates it, and nothing it protected can be read again: not the
 * wrapped vault key, so not the vault file, and not the earlier vault's entries. Pure, so every rule runs on fakes;
 * VaultStore and VaultKeyWrap do the Keystore, prefs and file work.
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
     * file (VaultSequence.keyChoice), which is Step.ReplaceKey: when make fails because the key was invalidated,
     * replaceKey makes a fresh key with the same spec and make runs once more.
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
        /** Deletes the vault file and its temp file; true when neither is left. */
        fun deleteFile(): Boolean
        /**
         * Removes the wrapped key, the index, the denied groups, the two switches, which read as on again, and the
         * backup record.
         */
        fun clearState(): Boolean
        /** Marks the earlier vault's entries unreadable, deletes the Keystore key and makes one with the same spec. */
        fun replaceKey()
    }

    /**
     * "Start a new vault", after the owner confirmed it. It runs only in Step.OfferNewVault, so a vault the key
     * still opens is never deleted. The file goes first, then the wrapped key and the rest, and the Keystore key
     * last. An interruption leaves a state this recovers from: a wrapped key with no file is offered a new vault
     * again, and no key with no file replaces the Keystore key on the next save.
     */
    fun startNew(ports: ResetPorts): Boolean {
        if (step(ports.keyInvalidated(), ports.hasKey(), ports.hasFile()) != Step.OfferNewVault) return false
        if (!ports.deleteFile()) return false
        if (!ports.clearState()) return false
        ports.replaceKey()
        return true
    }

    /** What Forgot PIN and Delete vault wipe, so the order runs on fakes in a JVM test. */
    interface WipePorts {
        /** Deletes the vault file and its temp file; true when neither is left. */
        fun deleteFile(): Boolean
        /** As ResetPorts.clearState. */
        fun clearState(): Boolean
        /** Deletes every entry of the earlier vault, and the mark that they were lost; true when none is left. */
        fun removeLegacy(): Boolean
    }

    /**
     * Forgot PIN and Delete vault, after the owner confirmed them: the file, then the wrapped key, index and the
     * rest, then the earlier vault's entries, stopping at the first that fails. Unlike startNew it runs whatever
     * the step, since the owner may always delete their own vault. The Keystore key stays: with no wrapped key and
     * no file, a key a new enrollment invalidated is replaced on the next save (Step.ReplaceKey).
     */
    fun reset(ports: WipePorts): Boolean {
        if (!ports.deleteFile()) return false
        if (!ports.clearState()) return false
        return ports.removeLegacy()
    }
}
