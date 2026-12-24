package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.indicator.KillSwitch

/**
 * Why the phone ended its own pairing, told to the server in the last frame before the socket closes (quick task
 * 261221-i8r). The secret is deleted right after, so the phone cannot come back on this pairing. Without the frame the
 * server sees only a dropped socket, and its agent waits for a phone that has to pair again.
 *
 * [wire] is the server's PAIRING_END_REASONS (vendor/fsb/mcp/src/phone/phone-auth.ts), and a server test holds the two
 * to each other. The payload is exactly `reason` and `at`: nothing about the phone, the owner or the screen.
 */
enum class PairingEnd(val wire: String) {
    OWNER_UNPAIRED("owner_unpaired"),
    OWNER_STOPPED("owner_stopped"),
    /** Only older builds ended a pairing for a lock. The server still knows the reason. */
    LOCKED("locked"),
    ADVANCED_PROTECTION("advanced_protection"),
    SCREEN_INJECTION("screen_injection");

    fun frameJson(at: Long): String = EnvelopeCodec.encode("unpaired-$at", FRAME, """{"reason":"$wire","at":$at}""")

    companion object {
        const val FRAME = "device:unpaired"

        /** What a stop for [reason], a [KillSwitch] constant, tells the server. Null when the connection is already lost. */
        fun ofStop(reason: String): PairingEnd? = when (reason) {
            KillSwitch.BY_OWNER -> OWNER_STOPPED
            KillSwitch.LOCKED -> LOCKED
            KillSwitch.PROTECTION, KillSwitch.PROTECTION_UNKNOWN -> ADVANCED_PROTECTION
            KillSwitch.INSTRUCTIONS, KillSwitch.UNVERIFIED -> SCREEN_INJECTION
            else -> null
        }
    }
}
