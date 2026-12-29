package com.fullselfbrowsing.phone.update

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.security.MessageDigest
import kotlin.random.Random

/** Bringing one APK: whole, in pieces, and every way it can go wrong (quick task 261223-uld). */
class UpdateDownloadTest {
    @get:Rule val folder = TemporaryFolder()

    private val apk = Random(7).nextBytes(300_000)
    private val dir by lazy { File(folder.root, "update") }
    private val part get() = File(dir, "3000.part")
    private val whole get() = File(dir, "3000.apk")

    private fun hash(bytes: ByteArray) = UpdateDownload.hex(MessageDigest.getInstance("SHA-256").digest(bytes))
    private fun release(server: UpdateServer?, size: Long = apk.size.toLong(), sha256: String? = hash(apk)) =
        Release("0.3.0", 3000L, server?.url ?: "http://127.0.0.1:1/fsb", size, sha256)
    private fun download(room: () -> Long = { Long.MAX_VALUE }) = UpdateDownload(dir, room = room)
    private fun begun(bytes: Int) {
        dir.mkdirs()
        part.writeBytes(apk.copyOf(bytes))
    }

    @Test
    fun itBringsTheWholeFileOnce() {
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            val seen = ArrayList<Long>()
            assertEquals(Brought.Whole(whole), download().bring(release(server)) { seen += it })
            assertArrayEquals(apk, whole.readBytes())
            assertEquals("the page hears of every piece, to the end", apk.size.toLong(), seen.last())
            assertEquals(seen.sorted(), seen)
            assertEquals(listOf("3000.apk"), dir.list()!!.toList())
            // It is here now, so it is not brought again.
            assertEquals(whole, download().kept(release(server)))
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertEquals(1, server.heard.size)
        }
    }

    @Test
    fun itGoesOnWhereAnEarlierTryStopped() {
        begun(100_000)
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertTrue(server.next().contains("Range: bytes=100000-\r\n"))
            assertArrayEquals(apk, whole.readBytes())
        }
    }

    @Test
    fun aServerThatSendsAllOfItAgainIsTakenFromTheStart() {
        begun(100_000)
        UpdateServer { UpdateServer.answer("200 OK", apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertArrayEquals(apk, whole.readBytes())
        }
    }

    @Test
    fun aPieceFromTheWrongPlaceIsNotAdded() {
        begun(100_000)
        UpdateServer {
            UpdateServer.answer("206 Partial Content", apk.copyOfRange(50_000, apk.size), "Content-Range: bytes 50000-299999/300000")
        }.use { server ->
            assertEquals(Brought.Offline, download().bring(release(server)))
            assertEquals(100_000L, part.length())
        }
    }

    @Test
    fun aDropKeepsWhatArrived() {
        UpdateServer { UpdateServer.answer("200 OK", apk.copyOf(120_000), says = apk.size) }.use { server ->
            assertEquals(Brought.Offline, download().bring(release(server)))
            assertArrayEquals(apk.copyOf(120_000), part.readBytes())
            assertFalse(whole.exists())
        }
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertArrayEquals(apk, whole.readBytes())
        }
    }

    @Test
    fun aPieceTheServerCannotGoOnFromIsLetGo() {
        for ((status, left) in listOf("416 Range Not Satisfiable" to false, "404 Not Found" to true, "503 Busy" to true)) {
            begun(100_000)
            UpdateServer { UpdateServer.answer(status, ByteArray(0)) }.use { server ->
                assertEquals(status, Brought.Offline, download().bring(release(server)))
                assertEquals(status, left, part.exists())
            }
        }
    }

    @Test
    fun aFileThatIsNotTheReleasesIsDeleted() {
        val other = apk.copyOf().also { it[200_000] = (it[200_000] + 1).toByte() }
        UpdateServer { UpdateServer.file(it, other) }.use { server ->
            assertEquals("another hash", Brought.Wrong, download().bring(release(server)))
            assertEquals(emptyList<String>(), dir.list()!!.toList())
        }
        // Longer than the release says: it stops there and does not fill the phone.
        UpdateServer { UpdateServer.answer("200 OK", apk + apk) }.use { server ->
            assertEquals("too long", Brought.Wrong, download().bring(release(server)))
            assertEquals(emptyList<String>(), dir.list()!!.toList())
        }
    }

    @Test
    fun aFileWithNoHashIsLeftToItsSignature() {
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server, sha256 = null)))
        }
    }

    @Test
    fun aFullPhoneIsNotFilled() {
        // Android's own copy of the APK counts too, and so does what is here already.
        val size = apk.size.toLong()
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.NoRoom, download { 2 * size + UpdateDownload.SPARE - 1 }.bring(release(server)))
            assertEquals(0, server.heard.size)
            begun(100_000)
            assertEquals(Brought.NoRoom, download { 2 * size - 100_000 + UpdateDownload.SPARE - 1 }.bring(release(server)))
            assertEquals(Brought.Whole(whole), download { 2 * size - 100_000 + UpdateDownload.SPARE }.bring(release(server)))
        }
    }

    @Test
    fun aStopKeepsWhatArrived() {
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Stopped, download().bring(release(server), stopped = { true }))
            assertEquals("stopped before it asked", 0, server.heard.size)
            var got = 0L
            assertEquals(Brought.Stopped, download().bring(release(server), stopped = { got > 0 }) { got = it })
            assertEquals(got, part.length())
            assertTrue(got in 1 until apk.size)
        }
    }

    @Test
    fun aCancelledCallReadsAsStopped() {
        // The server says nothing more after the first bytes: only the cancel ends the wait.
        val bring = download()
        var over = false
        UpdateServer { head ->
            assertTrue(head.startsWith("GET"))
            Thread.sleep(300)
            over = true
            bring.cancel()
            Thread.sleep(300)
            null
        }.use { server -> assertEquals(Brought.Stopped, bring.bring(release(server), stopped = { over })) }
    }

    @Test
    fun onlyOneVersionIsKept() {
        dir.mkdirs()
        for (name in listOf("2000.apk", "2500.part", "3000.part")) File(dir, name).writeBytes(apk.copyOf(1_000))
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertTrue(server.next().contains("Range: bytes=1000-"))
        }
        assertEquals(listOf("3000.apk"), dir.list()!!.toList())
        download().clear()
        assertEquals(emptyList<String>(), dir.list()!!.toList())
        assertNull(download().kept(release(null)))
    }

    @Test
    fun aFileOfAnotherLengthIsNotTheRelease() {
        dir.mkdirs()
        whole.writeBytes(apk.copyOf(1_000))
        assertNull(download().kept(release(null)))
        // A piece longer than the release says is not gone on from.
        part.writeBytes(apk + apk)
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertFalse(server.next().contains("Range:"))
            assertArrayEquals(apk, whole.readBytes())
        }
    }

    @Test
    fun aFileThatWentBadWhileItWaitedIsBroughtAgain() {
        dir.mkdirs()
        whole.writeBytes(apk.copyOf().also { it[7] = (it[7] + 1).toByte() })
        assertEquals("its length says nothing", whole, download().kept(release(null)))
        assertNull(download().sound(release(null)))
        assertFalse(whole.exists())
        whole.writeBytes(apk.copyOf().also { it[7] = (it[7] + 1).toByte() })
        UpdateServer { UpdateServer.file(it, apk) }.use { server ->
            assertEquals(Brought.Whole(whole), download().bring(release(server)))
            assertArrayEquals(apk, whole.readBytes())
        }
        assertEquals(whole, download().sound(release(null)))
        assertEquals("with no hash its length is all there is", whole, download().sound(release(null, sha256 = null)))
    }

    @Test
    fun nobodyThereReadsAsOffline() {
        assertEquals(Brought.Offline, download().bring(release(null)))
    }
}
