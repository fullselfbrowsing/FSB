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
        // Under the readers' lock, so none of them sees the file half written.
        synchronized(KillSwitch.sessionLock) {
            file.writeText(
                "${KillSwitch.SECRET_KEY}=$secret\ndeviceId=$deviceId\nexpiresAt=$expiresAt\ndial=$dial\npurpose=$purpose\n" +
                    if (fingerprint.isEmpty()) "" else "fp=$fingerprint\n",
            )
        }
    }

    fun readSecret(): String? = readField(KillSwitch.SECRET_KEY)

    fun readDeviceId(): String? = readField("deviceId")

    fun readExpiresAt(): Long? = readField("expiresAt")?.toLongOrNull()

    fun readDial(): String? = readField("dial")

    fun readPurpose(): String? = readField("purpose")

    /** The certificate fingerprint of the computer a Wi-Fi binding trusts. */
    fun readFingerprint(): String? = readField("fp")

    /**
     * What the binding's computer is called on a local network, `<label>.local`, as it said at the last sign-in. It is
     * only where to look for the computer when [readDial] stops answering: the fingerprint is what proves the computer.
     */
    fun readHost(): String? = readField(HOST_KEY)?.takeIf { PairingPayload.lanNameAllowed(it) }

    /** Keeps [name] beside a Wi-Fi binding. False, and nothing written, without one or for a name that is not one. */
    fun writeHost(name: String): Boolean {
        if (!PairingPayload.lanNameAllowed(name)) return false
        return replaceField(HOST_KEY, name)
    }

    /**
     * The binding's computer answered at [dial] with the pinned certificate, so that is where it is dialled from now
     * on. False, and nothing written, for anything but a Wi-Fi address on a Wi-Fi binding.
     */
    fun writeDial(dial: String): Boolean {
        if (PairingPayload.lanHost(dial) == null) return false
        return replaceField("dial", dial)
    }

    /**
     * Writes one line of a stored Wi-Fi binding and keeps every other line as it is. Nothing is written when there is
     * no binding to keep it beside: no file, no secret (an Unpair or a stop removed it), or a binding over the cable.
     * Read and written under the lock a revoke holds, so a secret that was just removed is never written back.
     */
    private fun replaceField(key: String, value: String): Boolean = synchronized(KillSwitch.sessionLock) {
        val file = File(filesDir, KillSwitch.SESSION_FILE)
        if (!file.isFile) return false
        val lines = file.readLines().filter { it.isNotEmpty() }
        fun valueOf(name: String) = lines.firstOrNull { it.substringBefore("=").trim() == name }?.substringAfter("=", "")
        if (valueOf(KillSwitch.SECRET_KEY).isNullOrEmpty()) return false
        if (valueOf("purpose") != PairingPayload.LAN) return false
        if (valueOf(key) == value) return true
        val kept = lines.filterNot { it.substringBefore("=").trim() == key }
        file.writeText((kept + "$key=$value").joinToString("\n") + "\n")
        true
    }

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

    private companion object {
        const val HOST_KEY = "host"
    }

    private fun readField(key: String): String? = synchronized(KillSwitch.sessionLock) {
        val file = File(filesDir, KillSwitch.SESSION_FILE)
        if (!file.isFile) return null
        val line = file.readLines().firstOrNull { it.substringBefore("=").trim() == key } ?: return null
        line.substringAfter("=", "").takeIf { it.isNotEmpty() }
    }
}
