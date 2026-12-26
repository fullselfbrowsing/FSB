package com.fullselfbrowsing.phone.bridge

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread
import kotlin.random.Random

/**
 * Quick task 261226-0b3: the phone asks the network where its computer is. The question and the answer are bytes, the
 * answer comes from whoever is on the network, and the question names the computer, so it is asked rarely.
 */
class LanFinderTest {
    private val asked = "Studio-Mac.local"
    private val id = 0x1234

    private fun u16(value: Int) = byteArrayOf((value ushr 8).toByte(), value.toByte())

    private fun u32(value: Int) = u16(value ushr 16) + u16(value and 0xFFFF)

    /** A name written out in full: each label behind its length, then a zero. */
    private fun labels(name: String): ByteArray =
        name.split('.').fold(ByteArray(0)) { bytes, label -> bytes + label.length.toByte() + label.toByteArray() } + 0

    private fun pointer(offset: Int) = byteArrayOf((0xC0 or (offset ushr 8)).toByte(), offset.toByte())

    private fun record(owner: ByteArray, type: Int, data: ByteArray, recordClass: Int = 1): ByteArray =
        owner + u16(type) + u16(recordClass) + u32(10) + u16(data.size) + data

    private fun address(text: String) = text.split('.').map { it.toInt().toByte() }.toByteArray()

    private fun a(owner: ByteArray, text: String, recordClass: Int = 1) = record(owner, 1, address(text), recordClass)

    /** An answer as a computer sends it: the question repeated, then the records. 0x8400 is "an answer, and mine". */
    private fun answer(
        records: List<ByteArray>,
        number: Int = id,
        flags: Int = 0x8400,
        question: String? = asked,
        count: Int = records.size,
    ): ByteArray {
        val questions = if (question == null) ByteArray(0) else labels(question) + u16(1) + u16(1)
        return u16(number) + u16(flags) + u16(if (question == null) 0 else 1) + u16(count) + u16(0) + u16(0) +
            questions + records.fold(ByteArray(0)) { bytes, next -> bytes + next }
    }

    /** The name in the question starts right behind the 12-byte header. */
    private val toQuestion = pointer(12)

    private fun read(packet: ByteArray, name: String = asked, number: Int = id) =
        MdnsCodec.addresses(packet, packet.size, name, number)

    @Test fun theQuestionIsOnePlainQueryForTheIpv4Address() {
        val expected = byteArrayOf(
            0x12, 0x34, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0,
            2, 'a'.code.toByte(), 'b'.code.toByte(),
            5, 'l'.code.toByte(), 'o'.code.toByte(), 'c'.code.toByte(), 'a'.code.toByte(), 'l'.code.toByte(), 0,
            0, 1, 0, 1,
        )
        assertArrayEquals(expected, MdnsCodec.question("ab.local", 0x1234))
    }

    @Test fun whatIsNotAComputersNameIsNeverAskedFor() {
        for (name in listOf(
            "", "local", ".local", "studio", "studio.locals", "studio.example.com", "studio mac.local",
            "studio_mac.local", "-studio.local", "studio-.local", "st\u00fcdio.local", "a.b.local",
            "${"a".repeat(64)}.local", "192.168.1.23", "wss://10.0.0.1:7227",
        )) {
            assertNull(name, MdnsCodec.question(name, id))
            assertEquals(name, emptyList<String>(), read(answer(listOf(a(toQuestion, "192.168.1.23"))), name))
            assertEquals(name, emptyList<String>(), LanFinder.find(name, listOf(LocalNet("wlan0", "192.168.1.5", 24))))
        }
        assertNotNull(MdnsCodec.question("${"a".repeat(63)}.local", id))
    }

    @Test fun anAnswerGivesTheAddressWhetherItsNameIsWrittenOutOrPointedTo() {
        assertEquals(listOf("192.168.1.23"), read(answer(listOf(a(toQuestion, "192.168.1.23")))))
        assertEquals(listOf("10.0.0.7"), read(answer(listOf(a(labels(asked), "10.0.0.7")))))
        // An answer that does not repeat the question.
        assertEquals(listOf("10.0.0.7"), read(answer(listOf(a(labels(asked), "10.0.0.7")), question = null)))
        // A name whose end points at an earlier "local".
        val local = 12 + 1 + "Studio-Mac".length
        val shared = byteArrayOf(10) + "Studio-Mac".toByteArray() + pointer(local)
        assertEquals(listOf("172.16.0.9"), read(answer(listOf(a(shared, "172.16.0.9")))))
    }

    @Test fun theNameIsComparedWithoutTheCaseOfItsLetters() {
        assertEquals(listOf("192.168.1.23"), read(answer(listOf(a(labels("STUDIO-mac.LOCAL"), "192.168.1.23")))))
        assertEquals(listOf("192.168.1.23"), read(answer(listOf(a(toQuestion, "192.168.1.23"))), "studio-mac.local"))
    }

    @Test fun multicastDnsOwnFlagInTheClassIsNotPartOfTheClass() {
        assertEquals(listOf("192.168.1.23"), read(answer(listOf(a(toQuestion, "192.168.1.23", recordClass = 0x8001)))))
        // Another class is not the internet's.
        assertEquals(emptyList<String>(), read(answer(listOf(a(toQuestion, "192.168.1.23", recordClass = 3)))))
    }

    @Test fun otherRecordsAndOtherNamesArePassedOver() {
        val packet = answer(
            listOf(
                record(toQuestion, 28, ByteArray(16) { 1 }),
                a(labels("Other-Mac.local"), "192.168.1.99"),
                record(toQuestion, 16, byteArrayOf(3, 'a'.code.toByte(), 'b'.code.toByte(), 'c'.code.toByte())),
                // An address record of the wrong size is no address.
                record(toQuestion, 1, byteArrayOf(1, 2, 3, 4, 5)),
                a(toQuestion, "192.168.1.23"),
            ),
        )
        assertEquals(listOf("192.168.1.23"), read(packet))
    }

    @Test fun noMoreThanFourAddressesAreTakenAndNoneTwice() {
        val many = (1..9).map { a(toQuestion, "192.168.1.$it") } + a(toQuestion, "192.168.1.1")
        assertEquals(listOf("192.168.1.1", "192.168.1.2", "192.168.1.3", "192.168.1.4"), read(answer(many)))
        assertEquals(MdnsCodec.MAX_ADDRESSES, 4)
        assertEquals(listOf("192.168.1.1"), read(answer(listOf(a(toQuestion, "192.168.1.1"), a(toQuestion, "192.168.1.1")))))
    }

    @Test fun whatIsNotAnAnswerToThisQuestionGivesNothing() {
        val records = listOf(a(toQuestion, "192.168.1.23"))
        assertEquals(listOf("192.168.1.23"), read(answer(records)))
        // Another question's number.
        assertEquals(emptyList<String>(), read(answer(records, number = 0x1235)))
        assertEquals(emptyList<String>(), read(answer(records), number = 0x4321))
        // A question, not an answer.
        assertEquals(emptyList<String>(), read(answer(records, flags = 0x0000)))
        // Not a standard query.
        assertEquals(emptyList<String>(), read(answer(records, flags = 0x8400 or 0x2800)))
        // An answer that reports an error.
        assertEquals(emptyList<String>(), read(answer(records, flags = 0x8403)))
        // More records than any answer to this holds.
        assertEquals(emptyList<String>(), read(answer(records, count = 33)))
        // More bytes claimed than the packet has.
        val packet = answer(records)
        assertEquals(emptyList<String>(), MdnsCodec.addresses(packet, packet.size + 1, asked, id))
    }

    @Test fun aPacketCutShortAnywhereGivesNothingAndNeverThrows() {
        val packet = answer(listOf(record(toQuestion, 28, ByteArray(16)), a(toQuestion, "192.168.1.23")))
        assertEquals(listOf("192.168.1.23"), read(packet))
        for (length in 0 until packet.size) {
            assertEquals("cut at $length", emptyList<String>(), MdnsCodec.addresses(packet, length, asked, id))
            assertEquals("cut at $length", emptyList<String>(), read(packet.copyOf(length)))
        }
    }

    @Test fun aPointerThatLoopsLeadsForwardOrLeavesThePacketGivesNothing() {
        val own = 12 + labels(asked).size + 4
        for (owner in listOf(
            // To itself.
            pointer(own),
            // Forward, past itself.
            pointer(own + 2),
            // Into the header.
            pointer(0),
            // Out of the packet.
            pointer(0x3FFF),
            // A label type that does not exist.
            byteArrayOf(0x40, 1),
            // A label longer than what is left.
            byteArrayOf(63, 1, 2),
        )) {
            assertEquals(emptyList<String>(), read(answer(listOf(a(owner, "192.168.1.23")))))
        }
        // A chain of pointers, each to the one before it, is followed only so far.
        var chain = ByteArray(0)
        repeat(12) { chain += pointer(if (it == 0) 12 else own + (it - 1) * 2) }
        val packet = u16(id) + u16(0x8400) + u16(1) + u16(1) + u16(0) + u16(0) + labels(asked) + u16(1) + u16(1) +
            chain + u16(1) + u16(1) + u32(10) + u16(4) + address("192.168.1.23")
        assertEquals(emptyList<String>(), read(packet))
    }

    @Test fun bytesFromAnywhereNeverThrow() {
        val random = Random(20261226)
        repeat(20_000) {
            val packet = ByteArray(random.nextInt(0, 96)).also(random::nextBytes)
            // Half of them start like an answer to the question, so the rest of the reader is reached.
            if (it % 2 == 0 && packet.size >= 4) {
                packet[0] = 0x12
                packet[1] = 0x34
                packet[2] = 0x84.toByte()
                packet[3] = 0
            }
            MdnsCodec.addresses(packet, packet.size, asked, id)
        }
    }

    @Test fun onlyAnotherPrivateAddressOnTheSameNetworkCounts() {
        val home = LocalNet("wlan0", "192.168.1.5", 24)
        assertTrue(LanFinder.onNet(home, "192.168.1.23"))
        assertTrue(LanFinder.onNet(home, "192.168.1.254"))
        // The phone itself, the network next door, the internet, and what is no address.
        for (other in listOf("192.168.1.5", "192.168.2.23", "10.0.0.7", "8.8.8.8", "192.168.1", "studio.local", "")) {
            assertFalse(other, LanFinder.onNet(home, other))
        }
        assertTrue(LanFinder.onNet(LocalNet("wlan0", "192.168.1.5", 16), "192.168.2.23"))
        assertTrue(LanFinder.onNet(LocalNet("wlan0", "10.0.0.5", 8), "10.200.3.4"))
        assertFalse(LanFinder.onNet(LocalNet("wlan0", "10.0.0.5", 30), "10.0.0.9"))
        assertTrue(LanFinder.onNet(LocalNet("wlan0", "10.0.0.5", 30), "10.0.0.6"))
        // A prefix no home or office network has is no network to ask about.
        for (prefix in listOf(-1, 0, 7, 31, 32, 64)) {
            assertFalse("/$prefix", LanFinder.onNet(LocalNet("wlan0", "10.0.0.5", prefix), "10.0.0.6"))
        }
        assertFalse(LanFinder.onNet(LocalNet("rmnet0", "100.64.0.5", 24), "100.64.0.6"))
    }

    @Test fun thePhonesOwnAddressesSayWhichNetworksItIsOn() {
        assertEquals("", LanFinder.signature(emptyList()))
        val wifi = LocalNet("wlan0", "192.168.1.5", 24)
        val hotspot = LocalNet("ap0", "192.168.43.1", 24)
        assertEquals("192.168.1.5/24", LanFinder.signature(listOf(wifi)))
        assertEquals(LanFinder.signature(listOf(wifi, hotspot)), LanFinder.signature(listOf(hotspot, wifi)))
        assertFalse(LanFinder.signature(listOf(wifi)) == LanFinder.signature(listOf(wifi, hotspot)))
        // The interfaces of the computer the test runs on: read without a throw, and each one a local network.
        for (net in LanFinder.localNets()) {
            assertNotNull(net.address, PairingPayload.privateOctets(net.address))
            assertTrue(net.prefix in 8..30)
        }
        assertEquals(emptyList<String>(), LanFinder.find(asked, emptyList()))
    }

    /** A socket on this computer's loopback that hears every question and answers as [reply] says. */
    private class Responder(private val reply: (Int, ByteArray) -> ByteArray?) : AutoCloseable {
        val socket = DatagramSocket(InetSocketAddress(InetAddress.getLoopbackAddress(), 0))
        val heard = CopyOnWriteArrayList<ByteArray>()
        private val worker = thread(isDaemon = true) {
            val buffer = ByteArray(1500)
            while (!socket.isClosed) {
                val packet = DatagramPacket(buffer, buffer.size)
                runCatching { socket.receive(packet) }.onFailure { return@thread }
                heard += packet.data.copyOf(packet.length)
                val bytes = reply(heard.size, heard.last()) ?: continue
                runCatching { socket.send(DatagramPacket(bytes, bytes.size, packet.socketAddress)) }
            }
        }

        val address get() = socket.localSocketAddress

        override fun close() {
            socket.close()
            worker.join(1_000)
        }
    }

    private fun asking(responder: Responder, waitMs: Long = 2_000, againMs: Long = 100): List<String> =
        DatagramSocket(InetSocketAddress(InetAddress.getLoopbackAddress(), 0)).use { socket ->
            LanFinder.exchange(socket, responder.address, MdnsCodec.question(asked, id)!!, waitMs, againMs) { packet, length ->
                MdnsCodec.addresses(packet, length, asked, id)
            }
        }

    @Test fun theQuestionIsSentAndTheAnswerRead() {
        Responder { _, _ -> answer(listOf(a(toQuestion, "192.168.1.23"))) }.use { responder ->
            assertEquals(listOf("192.168.1.23"), asking(responder))
            assertEquals(1, responder.heard.size)
            assertArrayEquals(MdnsCodec.question(asked, id), responder.heard[0])
        }
    }

    @Test fun aLostQuestionIsAskedOnceMore() {
        Responder { heard, _ -> if (heard == 1) null else answer(listOf(a(toQuestion, "192.168.1.23"))) }.use { responder ->
            assertEquals(listOf("192.168.1.23"), asking(responder))
            assertEquals(2, responder.heard.size)
        }
    }

    @Test fun whatIsNoAnswerIsPassedOverAndTheRightOneStillRead() {
        Responder { heard, _ ->
            if (heard == 1) byteArrayOf(1, 2, 3) else answer(listOf(a(toQuestion, "192.168.1.23")))
        }.use { responder ->
            assertEquals(listOf("192.168.1.23"), asking(responder))
        }
    }

    @Test fun withNoAnswerTheQuestionIsAskedTwiceAndTheWaitEnds() {
        Responder { _, _ -> null }.use { responder ->
            val started = System.nanoTime()
            assertEquals(emptyList<String>(), asking(responder, waitMs = 250, againMs = 80))
            val took = (System.nanoTime() - started) / 1_000_000
            assertTrue("took $took ms", took in 240..2_000)
            Thread.sleep(50)
            assertEquals(2, responder.heard.size)
        }
        // Answers that read as nothing do not extend the wait either.
        Responder { _, _ -> byteArrayOf(9, 9, 9) }.use { responder ->
            val started = System.nanoTime()
            assertEquals(emptyList<String>(), asking(responder, waitMs = 250, againMs = 80))
            assertTrue((System.nanoTime() - started) / 1_000_000 < 2_000)
        }
    }

    /** Asks [schedule] for [net] three times, a minute and then two minutes apart, as a phone that just joined would. */
    private fun firstThree(schedule: FindSchedule, now: AtomicLong, net: String) {
        assertTrue(schedule.due(net))
        assertFalse(schedule.due(net))
        now.addAndGet(60_000)
        assertTrue(schedule.due(net))
        assertFalse(schedule.due(net))
        now.addAndGet(120_000)
        assertTrue(schedule.due(net))
        assertFalse(schedule.due(net))
    }

    @Test fun aNetworkIsAskedThreeTimesInTheFirstMinutesAndThenOnceEveryTenMinutes() {
        val now = AtomicLong(50_000)
        val schedule = FindSchedule(now::get)
        val home = "192.168.1.5/24"
        assertEquals(listOf(0L, 60_000L, 120_000L), FindSchedule.WAITS)
        assertEquals(3, FindSchedule.BURST)
        assertEquals(600_000L, FindSchedule.PAUSE_MS)
        // At once.
        assertTrue(schedule.due(home))
        // The phone dials every two seconds. It does not ask every two seconds.
        repeat(29) {
            now.addAndGet(2_000)
            assertFalse(schedule.due(home))
        }
        // A minute after the first.
        now.addAndGet(1_999)
        assertFalse(schedule.due(home))
        now.addAndGet(1)
        assertTrue(schedule.due(home))
        // Two minutes after the second.
        now.addAndGet(119_999)
        assertFalse(schedule.due(home))
        now.addAndGet(1)
        assertTrue(schedule.due(home))
        // From then on, once every ten minutes for as long as the computer is away.
        repeat(3) {
            repeat(200) {
                now.addAndGet(2_000)
                assertFalse(schedule.due(home))
            }
            now.addAndGet(FindSchedule.PAUSE_MS - 400_000 - 1)
            assertFalse(schedule.due(home))
            now.addAndGet(1)
            assertTrue(schedule.due(home))
            assertFalse(schedule.due(home))
        }
    }

    @Test fun anotherNetworkTheOwnerOrAConnectionStartTheCountOver() {
        val now = AtomicLong(0)
        val schedule = FindSchedule(now::get)
        firstThree(schedule, now, "192.168.1.5/24")
        // The phone came onto another network, or turned its hotspot on: asked at once, and as at first.
        firstThree(schedule, now, "10.0.0.9/24")
        firstThree(schedule, now, "10.0.0.9/24,192.168.43.1/24")
        now.addAndGet(5_000)
        assertFalse(schedule.due("10.0.0.9/24,192.168.43.1/24"))
        schedule.reset()
        firstThree(schedule, now, "10.0.0.9/24,192.168.43.1/24")
        // A reset in the middle of the first three starts them over too.
        schedule.reset()
        assertTrue(schedule.due("10.0.0.9/24,192.168.43.1/24"))
        schedule.reset()
        firstThree(schedule, now, "10.0.0.9/24,192.168.43.1/24")
    }

    @Test fun onNoLocalNetworkNothingIsAskedAndNothingCounted() {
        val now = AtomicLong(0)
        val schedule = FindSchedule(now::get)
        repeat(10) { assertFalse(schedule.due("")) }
        firstThree(schedule, now, "192.168.1.5/24")
        // Mobile data only, for a while. Back on the same Wi-Fi is a network joined again.
        assertFalse(schedule.due(""))
        firstThree(schedule, now, "192.168.1.5/24")
    }
}
