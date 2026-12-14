package com.fullselfbrowsing.phone.bridge

import java.io.File

class PendingPairRecord(
    val token: String,
    val dial: String,
    val purpose: String,
    val displayName: String,
    val fingerprint: String = "",
)

object PendingPair {
    /** Under the app's files directory. Kept out of backup and phone-to-phone transfer. */
    internal const val FILE = "fsb-pending-pair"

    fun save(
        filesDir: File,
        token: String,
        dial: String,
        purpose: String,
        displayName: String,
        exp: Long? = null,
        fingerprint: String = "",
    ) {
        if (token.isEmpty() || !PairingPayload.dialAllowed(purpose, dial)) return
        val lan = purpose == PairingPayload.LAN
        if (lan && !PairingPayload.fingerprintAllowed(fingerprint)) return
        File(filesDir, FILE).writeText(
            "token=$token\ndial=$dial\npurpose=$purpose\ndisplayName=$displayName\nexp=${exp ?: ""}\n" +
                "fp=${if (lan) fingerprint else ""}\n",
        )
    }

    fun take(filesDir: File, now: Long = System.currentTimeMillis()): PendingPairRecord? {
        val file = File(filesDir, FILE)
        if (!file.isFile) return null
        val fields = file.readLines().mapNotNull { line ->
            val key = line.substringBefore("=", "").trim()
            val value = line.substringAfter("=", "")
            if (key.isEmpty()) null else key to value
        }.toMap()
        file.delete()
        val token = fields["token"]?.takeIf { it.isNotEmpty() } ?: return null
        if (fields["exp"]?.toLongOrNull()?.let { now > it } == true) return null
        val dial = fields["dial"]?.takeIf { it.isNotEmpty() } ?: PairingPayload.LOOPBACK
        val purpose = fields["purpose"]?.takeIf { it.isNotEmpty() } ?: PairingPayload.PURPOSE
        if (!PairingPayload.dialAllowed(purpose, dial)) return null
        val fingerprint = if (purpose == PairingPayload.LAN) {
            fields["fp"]?.takeIf { PairingPayload.fingerprintAllowed(it) } ?: return null
        } else ""
        return PendingPairRecord(
            token = token,
            dial = dial,
            purpose = purpose,
            displayName = fields["displayName"].orEmpty(),
            fingerprint = fingerprint,
        )
    }
}
