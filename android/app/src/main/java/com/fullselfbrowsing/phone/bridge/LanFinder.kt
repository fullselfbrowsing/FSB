package com.fullselfbrowsing.phone.bridge

import java.io.ByteArrayOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.SocketAddress
import java.net.SocketTimeoutException
import kotlin.random.Random

// Finding the paired computer again when its address has changed: the phone and the computer moved to another network,
// or the router handed the computer another address.
//
// A Wi-Fi binding keeps the address the computer had (TokenStore.readDial). When that address stops answering, the
// phone asks the network it is on for the computer by the name the computer said at its last sign-in, `<label>.local`
// (TokenStore.readHost). The computer's operating system answers that question itself, so the server opens nothing for
// it. What comes back is only a place to dial. The dial still accepts nothing but the certificate the pairing code named
// (PinnedTls), so a wrong or a forged answer costs one refused connection and nothing else.
//
// The question names the computer, and other devices on that network can read it. FindSchedule keeps the asking rare.

/**
 * The question "where is this name?" and its answer, as multicast DNS writes them (RFC 1035, RFC 6762). Only what this
 * needs: one question for an IPv4 address, and the IPv4 addresses an answer gives for that name. An answer is bytes
 * from the network: every length is checked, nothing is read past the packet, and a packet that breaks a rule gives no
 * address at all.
 */
object MdnsCodec {
    private const val HEADER = 12
    private const val TYPE_A = 1
    private const val CLASS_IN = 1
    private const val MAX_QUESTIONS = 4
    private const val MAX_RECORDS = 32
    private const val MAX_JUMPS = 8
    private const val MAX_NAME = 255

    /** No more addresses than this are taken from one answer. */
    const val MAX_ADDRESSES = 4

    /** The question for the IPv4 address of [name], numbered [id]. Null when [name] is not `<label>.local`. */
    fun question(name: String, id: Int): ByteArray? {
        if (!PairingPayload.lanNameAllowed(name)) return null
        val out = ByteArrayOutputStream(HEADER + name.length + 6)
        out.write((id ushr 8) and 0xFF)
        out.write(id and 0xFF)
        // A standard query with one question and nothing else.
        out.write(0)
        out.write(0)
        out.write(0)
        out.write(1)
        repeat(6) { out.write(0) }
        for (label in name.split('.')) {
            out.write(label.length)
            out.write(label.toByteArray(Charsets.US_ASCII))
        }
        out.write(0)
        out.write(0)
        out.write(TYPE_A)
        out.write(0)
        out.write(CLASS_IN)
        return out.toByteArray()
    }

    /**
     * The IPv4 addresses the first [length] bytes of [packet] give for [name], in answer to the question numbered
     * [id]. Empty for anything else: another number, a question, an error, another name, a packet cut short.
     */
    fun addresses(packet: ByteArray, length: Int, name: String, id: Int): List<String> {
        if (!PairingPayload.lanNameAllowed(name)) return emptyList()
        if (length < HEADER || length > packet.size) return emptyList()
        return Reader(packet, length).answers(name, id and 0xFFFF) ?: emptyList()
    }

    private class Reader(private val packet: ByteArray, private val length: Int) {
        private fun u8(at: Int): Int = packet[at].toInt() and 0xFF

        private fun u16(at: Int): Int = (u8(at) shl 8) or u8(at + 1)

        /** Null when the packet is not a well-formed answer to [id]. */
        fun answers(name: String, id: Int): List<String>? {
            if (u16(0) != id) return null
            val flags = u16(2)
            // A response, to a standard query, that reports no error.
            if (flags and 0x8000 == 0 || flags and 0x7800 != 0 || flags and 0x000F != 0) return null
            val questions = u16(4)
            val records = u16(6)
            if (questions > MAX_QUESTIONS || records > MAX_RECORDS) return null
            var at = HEADER
            repeat(questions) {
                at = (name(at) ?: return null).second + 4
                if (at > length) return null
            }
            val found = LinkedHashSet<String>()
            repeat(records) {
                val (owner, next) = name(at) ?: return null
                if (next + 10 > length) return null
                val type = u16(next)
                // The top bit of the class is multicast DNS's own flag, not part of the class.
                val recordClass = u16(next + 2) and 0x7FFF
                val size = u16(next + 8)
                val data = next + 10
                if (data + size > length) return null
                if (type == TYPE_A && recordClass == CLASS_IN && size == 4 && sameName(owner, name) &&
                    found.size < MAX_ADDRESSES
                ) {
                    found += "${u8(data)}.${u8(data + 1)}.${u8(data + 2)}.${u8(data + 3)}"
                }
                at = data + size
            }
            return found.toList()
        }

        /**
         * The name that starts at [start], and where the bytes after it begin. A name may end in a pointer to an
         * earlier part of the packet. A pointer is followed only backwards and only [MAX_JUMPS] times, so no packet
         * can make this loop.
         */
        private fun name(start: Int): Pair<String, Int>? {
            val text = StringBuilder()
            var at = start
            var after = -1
            var jumps = 0
            while (true) {
                if (at >= length) return null
                val size = u8(at)
                if (size == 0) {
                    if (after < 0) after = at + 1
                    return text.toString() to after
                }
                if (size and 0xC0 == 0xC0) {
                    if (at + 1 >= length) return null
                    val target = ((size and 0x3F) shl 8) or u8(at + 1)
                    if (after < 0) after = at + 2
                    jumps += 1
                    if (jumps > MAX_JUMPS || target < HEADER || target >= at) return null
                    at = target
                    continue
                }
                if (size and 0xC0 != 0) return null
                if (at + 1 + size > length) return null
                if (text.isNotEmpty()) text.append('.')
                for (offset in 1..size) text.append(u8(at + offset).toChar())
                if (text.length > MAX_NAME) return null
                at += 1 + size
            }
        }

        /** Equal but for the case of ASCII letters, which is all a name asked for here can hold. */
        private fun sameName(owner: String, asked: String): Boolean {
            if (owner.length != asked.length) return false
            for (index in owner.indices) {
                if (lower(owner[index]) != lower(asked[index])) return false
            }
            return true
        }

        private fun lower(char: Char): Char = if (char in 'A'..'Z') char + 32 else char
    }
}

/** One local network the phone is on: the interface, the phone's own address there, and the network's prefix length. */
class LocalNet(val name: String, val address: String, val prefix: Int)

/** Asks the networks the phone is on where its computer is. */
object LanFinder {
    /** How long one network is given to answer. */
    const val WAIT_MS = 600L

    /** The question is sent a second time after this long: a multicast packet is easily lost on Wi-Fi. */
    const val AGAIN_MS = 200L

    /** No more networks than this are asked in one search. */
    const val MAX_NETS = 3

    private const val MDNS_PORT = 5353
    private const val PACKET = 1500

    /** Where multicast DNS is asked: 224.0.0.251, port 5353. */
    private fun group(): SocketAddress =
        InetSocketAddress(InetAddress.getByAddress(byteArrayOf(224.toByte(), 0, 0, 251.toByte())), MDNS_PORT)

    /**
     * The local networks the phone is on now: Wi-Fi, its own hotspot, USB tethering. Each is an interface that is up
     * and has a private IPv4 address with a broadcast address. Mobile data and a VPN have none, so the question never
     * goes there. Empty when there is none, or when the interfaces cannot be read.
     */
    fun localNets(): List<LocalNet> = runCatching {
        val nets = mutableListOf<LocalNet>()
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching nets
        for (nif in interfaces) {
            val usable = runCatching {
                nif.isUp && !nif.isLoopback && !nif.isPointToPoint && nif.supportsMulticast()
            }.getOrDefault(false)
            if (!usable) continue
            for (entry in nif.interfaceAddresses) {
                val address = entry.address as? Inet4Address ?: continue
                if (entry.broadcast == null) continue
                val text = address.hostAddress ?: continue
                if (PairingPayload.privateOctets(text) == null) continue
                val prefix = entry.networkPrefixLength.toInt()
                if (prefix !in MIN_PREFIX..MAX_PREFIX) continue
                nets += LocalNet(nif.name, text, prefix)
            }
        }
        nets.sortedBy { it.address }
    }.getOrDefault(emptyList())

    /**
     * What changes when the phone moves to another network: its own local addresses. Empty on no local network. It is
     * read from the phone's own interfaces, and nothing is sent for it.
     */
    fun signature(nets: List<LocalNet>): String =
        nets.map { "${it.address}/${it.prefix}" }.sorted().joinToString(",")

    /**
     * Whether [candidate] is another private IPv4 address on [net]. An answer that names an address anywhere else is
     * not dialled: the computer is asked for on the network it shares with the phone.
     */
    fun onNet(net: LocalNet, candidate: String): Boolean {
        if (net.prefix !in MIN_PREFIX..MAX_PREFIX) return false
        val own = PairingPayload.privateOctets(net.address) ?: return false
        val other = PairingPayload.privateOctets(candidate) ?: return false
        if (own == other) return false
        val mask = -1 shl (32 - net.prefix)
        return (bits(own) and mask) == (bits(other) and mask)
    }

    private fun bits(octets: List<Int>): Int =
        (octets[0] shl 24) or (octets[1] shl 16) or (octets[2] shl 8) or octets[3]

    /**
     * The addresses [name] answers with on [nets], asked one network after the other until one answers. Each address
     * is a private one on the network that was asked. Empty when nothing answered, when [name] is not a name, and
     * when a socket could not be opened. It blocks for up to [WAIT_MS] a network and never throws.
     */
    fun find(name: String, nets: List<LocalNet> = localNets()): List<String> {
        val id = Random.nextInt(1, 0x10000)
        val question = MdnsCodec.question(name, id) ?: return emptyList()
        for (net in nets.take(MAX_NETS)) {
            val found = runCatching {
                val own = InetAddress.getByName(net.address)
                val nif = NetworkInterface.getByInetAddress(own) ?: return@runCatching emptyList<String>()
                // From a port of its own, so the answer comes straight back to this socket (RFC 6762, section 6.7).
                MulticastSocket(InetSocketAddress(own, 0)).use { socket ->
                    socket.networkInterface = nif
                    socket.timeToLive = 255
                    exchange(socket, group(), question) { packet, length ->
                        MdnsCodec.addresses(packet, length, name, id).filter { onNet(net, it) }
                    }
                }
            }.getOrDefault(emptyList())
            if (found.isNotEmpty()) return found
        }
        return emptyList()
    }

    /**
     * Sends [question] to [target], once more after [againMs], and returns the first non-empty reading of a packet
     * that comes back within [waitMs]. Packets that read as nothing are passed over, and never extend the wait.
     */
    internal fun exchange(
        socket: DatagramSocket,
        target: SocketAddress,
        question: ByteArray,
        waitMs: Long = WAIT_MS,
        againMs: Long = AGAIN_MS,
        read: (ByteArray, Int) -> List<String>,
    ): List<String> {
        val buffer = ByteArray(PACKET)
        val started = System.nanoTime()
        var sends = 0
        var sentAt = 0L
        while (true) {
            val now = (System.nanoTime() - started) / 1_000_000
            if (now >= waitMs) return emptyList()
            if (sends == 0 || (sends == 1 && now - sentAt >= againMs)) {
                socket.send(DatagramPacket(question, question.size, target))
                sends += 1
                sentAt = now
            }
            val untilNext = if (sends == 1) sentAt + againMs - now else waitMs - now
            socket.soTimeout = untilNext.coerceIn(1L, waitMs - now).toInt()
            val packet = DatagramPacket(buffer, buffer.size)
            try {
                socket.receive(packet)
            } catch (_: SocketTimeoutException) {
                continue
            }
            val found = read(packet.data, packet.length)
            if (found.isNotEmpty()) return found
        }
    }

    private const val MIN_PREFIX = 8
    private const val MAX_PREFIX = 30
}

/**
 * When the phone may ask a network for its computer. The question names the computer and others on that network can
 * read it, so it is asked [BURST] times after the phone came onto a network, and then once every [PAUSE_MS] for as
 * long as the computer stays away. A phone that dials every two seconds would otherwise ask every two seconds.
 *
 * The first questions are spread over the first minutes ([WAITS]): at once, a minute later, and two minutes after
 * that. A phone joins a network when its owner walks in, and the computer is opened a little later. Three questions in
 * the first six seconds would all be over before the computer is there.
 *
 * [clock] is a monotonic time in milliseconds.
 */
class FindSchedule(private val clock: () -> Long) {
    private var signature: String? = null
    private var asked = 0
    private var lastAt = 0L

    /**
     * True when the networks [signature] names may be asked now, and counts the question. A new signature is another
     * network and starts the count over. An empty one is no local network at all: it is never asked, and the network
     * the phone comes onto after it counts as joined anew, even when it is the one it left.
     */
    @Synchronized
    fun due(signature: String): Boolean {
        if (signature.isEmpty()) {
            this.signature = null
            return false
        }
        val now = clock()
        if (signature != this.signature) {
            this.signature = signature
            asked = 0
        }
        val wait = if (asked < WAITS.size) WAITS[asked] else PAUSE_MS
        if (asked > 0 && now - lastAt < wait) return false
        if (asked < WAITS.size) asked += 1
        lastAt = now
        return true
    }

    /** The computer was reached, or the owner asked for it: the next time it is away it is asked for as at first. */
    @Synchronized
    fun reset() {
        signature = null
        asked = 0
    }

    companion object {
        /** For each of the first questions on a network: how long after the one before it. */
        val WAITS = listOf(0L, 60_000L, 120_000L)
        val BURST = WAITS.size
        const val PAUSE_MS = 10 * 60_000L
    }
}

/** How the bridge looks for its computer on the networks the phone is on. A test gives its own. */
interface ComputerFinder {
    /** The local networks the phone is on, as one text, and empty on none ([LanFinder.signature]). Nothing is sent. */
    fun networks(): String

    /** The addresses [name] answers with there. It may wait on the network, and is never called under a lock. */
    fun find(name: String): List<String>

    /** The phone's own interfaces and the real network. */
    object System : ComputerFinder {
        override fun networks(): String = LanFinder.signature(LanFinder.localNets())

        override fun find(name: String): List<String> = LanFinder.find(name)
    }
}
