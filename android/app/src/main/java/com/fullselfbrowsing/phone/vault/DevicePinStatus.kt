package com.fullselfbrowsing.phone.vault

/**
 * What the vault holds as the Lock screen PIN, as the plaintext index records it (quick task 261216-tr0, review 2B
 * WR-05, 2A IN-05): from the live marked entries' ids and one Boolean, never a value.
 */
internal enum class DevicePinHeld {
    /** No live marked entry. */
    None,

    /** Exactly one, holding 4 to 16 ASCII digits: the one PIN FSB would ever type. */
    Usable,

    /** Exactly one, holding anything else: FSB never types it. */
    Unusable,

    /** More than one: FSB types none of them. */
    Many,
}

/**
 * The locked-usable copy's side of the Lock screen PIN, for the Vault tab and Settings: whether a copy of this
 * version is there, whether the circuit breaker is on, and whether Let the agent unlock this phone is on as
 * stored. No value.
 */
internal data class DevicePinUse(val copy: Boolean = false, val tripped: Boolean = false, val on: Boolean = false)

/** The line under the Vault tab's Let the agent unlock this phone. All but Plain are warnings. */
internal enum class UnlockLine { Plain, Many, Unusable, Failed, NotWaking }

/** Why FSB will not type the Lock screen PIN at the next wake, in the order the owner should act on it. */
internal enum class DevicePinBlock {
    /** A PIN FSB typed did not unlock the phone, so the circuit breaker keeps auto-unlock off. */
    Tripped,

    /** Let the agent unlock this phone is off, so FSB keeps no copy (D2). */
    SwitchOff,

    /** More than one Lock screen PIN is saved. */
    Many,

    /** The one saved is not 4 to 16 ASCII digits. */
    Unusable,

    /** None is saved. */
    NoPin,

    /**
     * One usable PIN is saved and the switch is on, but no copy is there: an import, a desktop edit or an older build
     * left it, a fail-closed removal dropped it, or the switch was turned on before the vault could be read. Only the
     * owner's save in the Vault tab, or turning the switch on, writes it (D1).
     */
    NotInUse,
}

/**
 * One answer to "will FSB type the Lock screen PIN, and if not, why", which the Vault tab and Settings each word in
 * their own place (review 2B WR-05, 2A IN-05), so the two never disagree. Pure: no Android type, no value.
 */
internal object DevicePinStatus {
    /** What ids, the live marked entries in file order, and usable, the index's one Boolean, say is held. */
    fun held(ids: List<String>, usable: Boolean?): DevicePinHeld = when {
        ids.isEmpty() -> DevicePinHeld.None
        ids.size > 1 -> DevicePinHeld.Many
        // null is an index written before the Boolean was kept: the next open of the vault rebuilds it.
        usable == false -> DevicePinHeld.Unusable
        else -> DevicePinHeld.Usable
    }

    /**
     * Every reason FSB will not type the PIN at the next wake, most urgent first; empty when it will, as far as the
     * vault can tell (Allow agent to wake phone and the phone's own screen lock are Settings' and Android's).
     * The breaker comes first, whatever the copy and the switch say, so a failed unlock is never hidden (review 2A
     * IN-02). A copy beside an index that lists no entry yet (an index the next open rebuilds) counts as held.
     */
    fun blocks(held: DevicePinHeld, use: DevicePinUse): List<DevicePinBlock> = buildList {
        if (use.tripped) add(DevicePinBlock.Tripped)
        if (!use.on) add(DevicePinBlock.SwitchOff)
        when (held) {
            DevicePinHeld.Many -> add(DevicePinBlock.Many)
            DevicePinHeld.Unusable -> add(DevicePinBlock.Unusable)
            DevicePinHeld.None -> if (!use.copy) add(DevicePinBlock.NoPin)
            DevicePinHeld.Usable -> Unit
        }
        if (isEmpty() && !use.copy) add(DevicePinBlock.NotInUse)
    }

    /**
     * Whether the Vault tab draws Let the agent unlock this phone on: only while nothing in the vault stops FSB typing
     * the PIN, so a stored switch with no usable copy, or one a failed unlock turned off, is drawn off.
     */
    fun on(held: DevicePinHeld, use: DevicePinUse): Boolean = blocks(held, use).isEmpty()

    /**
     * The switch's line. What the owner must fix in the saved PIN comes first, then a failed unlock while a PIN is
     * there to check, then, with the switch on, that FSB may not wake the phone ([wakes], Settings' own switch).
     */
    fun line(held: DevicePinHeld, use: DevicePinUse, wakes: Boolean): UnlockLine = when {
        held == DevicePinHeld.Many -> UnlockLine.Many
        held == DevicePinHeld.Unusable -> UnlockLine.Unusable
        use.tripped && saved(held, use.copy) -> UnlockLine.Failed
        on(held, use) && !wakes -> UnlockLine.NotWaking
        else -> UnlockLine.Plain
    }

    /**
     * Whether the PIN FSB would type is there: the vault holds one usable entry, or a copy is there beside an index not
     * yet rebuilt.
     */
    fun saved(held: DevicePinHeld, copy: Boolean): Boolean =
        held == DevicePinHeld.Usable || (held == DevicePinHeld.None && copy)
}
