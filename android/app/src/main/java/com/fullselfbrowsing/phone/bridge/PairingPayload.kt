package com.fullselfbrowsing.phone.bridge

object PairingPayload {
    private val used = mutableSetOf<String>()
    private val tokenPattern = Regex("[A-Za-z0-9_-]{1,128}")
    private val fingerprintPattern = Regex("[A-Za-z0-9_-]{43}")
    private val lanNamePattern = Regex("[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.local")

    fun parse(text: String, now: Long): ParsedQr {
        val purpose = EnvelopeCodec.field(text, "purpose") ?: return ParsedQr(false)
        val token = EnvelopeCodec.field(text, "token") ?: return ParsedQr(false)
        if (!tokenPattern.matches(token)) return ParsedQr(false)
        val dial = EnvelopeCodec.field(text, "dial") ?: return ParsedQr(false)
        val exp = EnvelopeCodec.field(text, "exp")?.toLongOrNull() ?: return ParsedQr(false)
        if (now > exp) return ParsedQr(false)
        if (!dialAllowed(purpose, dial)) return ParsedQr(false)
        // A Wi-Fi code is trusted only through its certificate fingerprint.
        val fingerprint = if (purpose == LAN) {
            EnvelopeCodec.field(text, "fp")?.takeIf { fingerprintAllowed(it) } ?: return ParsedQr(false)
        } else ""
        return ParsedQr(
            ok = true,
            token = token,
            purpose = purpose,
            dial = dial,
            exp = exp,
            fingerprint = fingerprint,
        )
    }

    /** base64url SHA-256, unpadded: 43 characters. */
    fun fingerprintAllowed(value: String): Boolean = fingerprintPattern.matches(value)

    /**
     * The cable or the same Wi-Fi, nothing else. There is no remote phone, so any
     * other purpose, and any address on the internet, is refused.
     */
    fun dialAllowed(purpose: String, dial: String): Boolean = when (purpose) {
        PURPOSE -> dial == LOOPBACK || dial == LOCALHOST
        LAN -> lanHost(dial) != null
        else -> false
    }

    /**
     * The address in a Wi-Fi dial, or null when the dial is not exactly
     * wss://<private IPv4>:<port>. Parsed by hand: a URL parser would accept
     * names, user info, and paths, and a name can be made to resolve anywhere.
     */
    fun lanHost(dial: String): String? {
        if (!dial.startsWith(LAN_SCHEME)) return null
        val rest = dial.substring(LAN_SCHEME.length)
        val colon = rest.indexOf(':')
        if (colon <= 0 || rest.indexOf(':', colon + 1) != -1) return null
        val host = rest.substring(0, colon)
        val port = decimal(rest.substring(colon + 1), 5) ?: return null
        if (port !in 1..65535) return null
        return if (privateOctets(host) != null) host else null
    }

    /** The port of a Wi-Fi dial, or null when [dial] is not one. */
    fun lanPort(dial: String): Int? {
        if (lanHost(dial) == null) return null
        return decimal(dial.substringAfterLast(':'), 5)
    }

    /** The Wi-Fi dial to [host] on [port], or null when that is not a private IPv4 address and a port. */
    fun lanDial(host: String, port: Int): String? = "$LAN_SCHEME$host:$port".takeIf { lanHost(it) != null }

    /**
     * The four numbers of [host] when it is a private IPv4 address written plainly, else null: 10/8, 172.16/12,
     * 192.168/16 and link-local 169.254/16, the ranges a home or office network hands out.
     */
    fun privateOctets(host: String): List<Int>? {
        val parts = host.split('.')
        if (parts.size != 4) return null
        val octets = parts.map { decimal(it, 3) ?: return null }
        if (octets.any { it > 255 }) return null
        val first = octets[0]
        val second = octets[1]
        val private = first == 10 ||
            (first == 172 && second in 16..31) ||
            (first == 192 && second == 168) ||
            (first == 169 && second == 254)
        return if (private) octets else null
    }

    /**
     * What a computer is called on a local network, as the server says it (mcp/src/phone/lan-name.ts): one label of
     * ASCII letters, digits and hyphens, then `.local`. Only such a name is kept, and only such a name is asked for.
     */
    fun lanNameAllowed(name: String): Boolean = lanNamePattern.matches(name)

    /** ASCII digits only. No sign, no leading zero, no other script's digits. */
    private fun decimal(text: String, maxLength: Int): Int? {
        if (text.isEmpty() || text.length > maxLength) return null
        if (text.any { it !in '0'..'9' }) return null
        if (text.length > 1 && text[0] == '0') return null
        return text.toInt()
    }

    @Synchronized
    fun consume(token: String): Boolean = used.add(token)

    const val PURPOSE = "fsb-device-pair"
    const val LAN = "fsb-device-lan"
    private const val LAN_SCHEME = "wss://"
    const val LOOPBACK = "ws://127.0.0.1:7225"
    const val LOCALHOST = "ws://localhost:7225"
}

class ParsedQr(
    val ok: Boolean,
    val token: String = "",
    val purpose: String = "",
    val dial: String = "",
    val exp: Long = 0L,
    /** The server certificate's fingerprint. Set for a Wi-Fi code only. */
    val fingerprint: String = "",
)
