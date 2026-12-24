package com.fullselfbrowsing.phone.bridge

import com.fullselfbrowsing.phone.indicator.KillSwitch
import java.io.File

class TokenStore(private val filesDir: File) {
    fun write(
        secret: String,
        deviceId: String,
        expiresAt: Long,
        dial: String = PairingPayload.LOOPBACK,
        purpose: String = PairingPayload.PURPOSE,
        fingerprint: String = "",
    ) {
        val file = File(filesDir, KillSwitch.SESSION_FILE)
        file.writeText(
            "${KillSwitch.SECRET_KEY}=$secret\ndeviceId=$deviceId\nexpiresAt=$expiresAt\ndial=$dial\npurpose=$purpose\n" +
                if (fingerprint.isEmpty()) "" else "fp=$fingerprint\n",
        )
    }

    fun readSecret(): String? = readField(KillSwitch.SECRET_KEY)

    fun readDeviceId(): String? = readField("deviceId")

    fun readExpiresAt(): Long? = readField("expiresAt")?.toLongOrNull()

    fun readDial(): String? = readField("dial")

    fun readPurpose(): String? = readField("purpose")

    /** The certificate fingerprint of the computer a Wi-Fi binding trusts. */
    fun readFingerprint(): String? = readField("fp")

    /**
     * Deletes a saved binding this build would not dial: one whose purpose and address
     * [PairingPayload.dialAllowed] refuses, such as a binding an earlier build made with
     * the relay. The missing fields fall back to what [write] defaults to. True when one
     * was deleted.
     */
    fun forgetDisallowed(): Boolean {
        val file = File(filesDir, KillSwitch.SESSION_FILE)
        if (!file.isFile) return false
        val purpose = readPurpose() ?: PairingPayload.PURPOSE
        val dial = readDial() ?: PairingPayload.LOOPBACK
        if (PairingPayload.dialAllowed(purpose, dial)) return false
        file.delete()
        return true
    }

    private fun readField(key: String): String? {
        val file = File(filesDir, KillSwitch.SESSION_FILE)
        if (!file.isFile) return null
        val line = file.readLines().firstOrNull { it.substringBefore("=").trim() == key } ?: return null
        return line.substringAfter("=", "").takeIf { it.isNotEmpty() }
    }
}
