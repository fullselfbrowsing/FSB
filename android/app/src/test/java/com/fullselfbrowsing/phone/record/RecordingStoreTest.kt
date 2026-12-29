package com.fullselfbrowsing.phone.record

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class RecordingStoreTest {
    @get:Rule val tmp = TemporaryFolder()
    private var time = 1_000_000_000_000L
    private val ids = (1..9).map { "0000000$it-0000-4000-8000-000000000000" }
    private fun root() = File(tmp.root, "recordings")
    private fun store(recording: Long = 1_000, total: Long = 10_000, count: Int = 30, age: Long = 1_000_000) =
        RecordingStore(root(), { time }, { recording }, { total }, count, { age })

    private fun record(store: RecordingStore, id: String, stills: Int = 1, size: Int = 100, savedAt: Long = time) {
        val writer = store.writer(id)!!
        repeat(stills) { index -> assertNotNull(writer.add(ByteArray(size) { (index + 1).toByte() })) }
        assertTrue(writer.save(RecordingTimeline(id, savedAt, 1080, 2400, 2f, emptyList(), emptyList())))
        File(File(root(), id), "timeline.json").setLastModified(savedAt)
    }

    @Test fun stillsAreNamedInOrderAndAnIdenticalStillIsStoredOnce() {
        val writer = store().writer(ids[0])!!
        assertEquals("0001.webp", writer.add(byteArrayOf(1, 2, 3)))
        assertEquals("0001.webp", writer.add(byteArrayOf(1, 2, 3)))
        assertEquals("0002.webp", writer.add(byteArrayOf(4)))
        assertEquals("0003.webp", writer.add(byteArrayOf(1, 2, 3)))
        assertEquals(listOf("0001.webp", "0002.webp", "0003.webp"), File(root(), ids[0]).list()!!.sorted())
    }

    @Test fun aRecordingStopsTakingStillsAtItsLimitAndKeepsTheEarlierOnes() {
        val store = store(recording = 250)
        val writer = store.writer(ids[0])!!
        assertNotNull(writer.add(ByteArray(100) { 1 }))
        assertNotNull(writer.add(ByteArray(100) { 2 }))
        assertNull(writer.add(ByteArray(100) { 3 }))
        assertEquals("0003.webp", writer.add(ByteArray(50) { 4 }))
        assertEquals(3, File(root(), ids[0]).list()!!.size)
    }

    @Test fun theLimitsAreTheOnesTheOwnerApproved() {
        assertEquals(16L * 1024 * 1024, RecordingStore.MAX_RECORDING_BYTES)
        // A sharper recording's pictures cover more, so it may take more, and holds about as many of them.
        assertEquals(RecordingStore.MAX_RECORDING_BYTES, RecordingStore.limitFor(720))
        assertEquals(36L * 1024 * 1024, RecordingStore.limitFor(1080))
        assertEquals(256L * 1024 * 1024, RecordingStore.MAX_TOTAL_BYTES)
        assertEquals(30, RecordingStore.MAX_RECORDINGS)
        assertEquals(200, RecordingStore.MAX_ACTIONS)
        assertEquals(30L * 24 * 60 * 60 * 1000, RecordingStore.MAX_AGE_MS)
    }

    @Test fun statsCountStillsAndBytesAndNeedATimeline() {
        val store = store()
        val writer = store.writer(ids[0])!!
        writer.add(ByteArray(100) { 1 })
        writer.add(ByteArray(60) { 2 })
        assertEquals(RecordingStats(false, 2, 160), store.stats(ids[0]))
        writer.save(RecordingTimeline(ids[0], time, 1080, 2400, 2f, emptyList(), emptyList()))
        val stats = store.stats(ids[0])
        assertTrue(stats.available)
        assertEquals(2, stats.stills)
        assertTrue(stats.bytes > 160)
        assertEquals(setOf("available", "stills", "bytes"), stats.wire().keys)
        assertEquals(RecordingStats(false, 0, 0), store.stats(ids[1]))
        assertEquals(ids[0], store.timeline(ids[0])?.sessionId)
        assertNotNull(store.still(ids[0], "0001.webp"))
        assertNull(store.still(ids[0], "0009.webp"))
    }

    @Test fun aRowsPictureIsTheFirstOneTheRecordingKept() {
        val store = store()
        record(store, ids[0], stills = 3)
        assertEquals("0001.webp", store.cover(ids[0])?.name)
        record(store, ids[1], stills = 0)
        assertEquals(null, store.cover(ids[1]))
        assertEquals(null, store.cover("../elsewhere"))
    }

    @Test fun sweepRemovesRecordingsWithNoJournalRowAndUnfinishedOnes() {
        val store = store()
        record(store, ids[0])
        record(store, ids[1])
        store.writer(ids[2])!!.add(byteArrayOf(1))
        store.sweep(keep = setOf(ids[0], ids[2]))
        assertEquals(listOf(ids[0]), root().list()!!.sorted())
    }

    @Test fun sweepRemovesRecordingsPastTheAgeLimit() {
        val store = store(age = 1_000)
        record(store, ids[0], savedAt = time - 1_001)
        record(store, ids[1], savedAt = time - 1_000)
        store.sweep(keep = ids.toSet())
        assertEquals(listOf(ids[1]), root().list()!!.sorted())
    }

    @Test fun theLimitsAreReadAtEverySweep() {
        // Settings can shorten the age or lower the size limit between two sweeps; the next sweep keeps to it.
        var age = 10_000L
        var total = 10_000L
        val store = RecordingStore(root(), { time }, { 1_000 }, { total }, 30, { age })
        record(store, ids[0], savedAt = time - 5_000)
        record(store, ids[1], savedAt = time - 100)
        record(store, ids[2], savedAt = time - 50)
        store.sweep(keep = ids.toSet())
        assertEquals(listOf(ids[0], ids[1], ids[2]), root().list()!!.sorted())
        age = 1_000
        store.sweep(keep = ids.toSet())
        assertEquals(listOf(ids[1], ids[2]), root().list()!!.sorted())
        // One recording is a 100-byte still and a timeline of about 150 bytes.
        total = 300
        store.sweep(keep = ids.toSet())
        assertEquals(listOf(ids[2]), root().list()!!.sorted())
    }

    @Test fun deleteAllRemovesEveryRecordingButTheOnesStillBeingMade() {
        val store = store()
        record(store, ids[0])
        record(store, ids[1])
        store.writer(ids[2])!!.add(byteArrayOf(1))
        store.writer(ids[3])!!.add(byteArrayOf(2))
        val other = File(root(), "notes").apply { mkdirs() }
        File(other, "keep.txt").writeText("not a recording")
        val loose = File(root(), "loose.txt").apply { writeText("not a recording") }

        assertEquals(3, store.deleteAll(protect = setOf(ids[3])))

        assertEquals(listOf(ids[3], "loose.txt", "notes"), root().list()!!.sorted())
        assertTrue(File(root(), "${ids[3]}/0001.webp").isFile)
        assertTrue(File(other, "keep.txt").isFile)
        assertTrue(loose.isFile)
        assertEquals(0, store.deleteAll(protect = setOf(ids[3])))
        assertEquals(1, store.deleteAll(protect = emptySet()))
        assertEquals(listOf("loose.txt", "notes"), root().list()!!.sorted())
    }

    @Test fun deleteAllWithNoRecordingsDeletesNothing() {
        assertEquals(0, store().deleteAll(protect = emptySet()))
        assertFalse(root().exists())
    }

    @Test fun sweepEvictsTheOldestFirstAtTheSizeLimit() {
        // Each recording is two 100-byte stills and a timeline of about 150 bytes.
        val store = store(total = 800)
        record(store, ids[0], stills = 2, savedAt = time - 300)
        record(store, ids[1], stills = 2, savedAt = time - 100)
        record(store, ids[2], stills = 2, savedAt = time - 200)
        store.sweep(keep = ids.toSet())
        assertEquals(listOf(ids[1], ids[2]), root().list()!!.sorted())
    }

    @Test fun sweepEvictsTheOldestFirstAtTheCountLimit() {
        val store = store(count = 2)
        for (index in 0 until 4) record(store, ids[index], savedAt = time - 100L * (index + 1))
        store.sweep(keep = ids.toSet())
        assertEquals(listOf(ids[0], ids[1]), root().list()!!.sorted())
    }

    @Test fun sweepNeverRemovesARecordingStillBeingMadeButCountsIt() {
        val store = store(count = 2)
        record(store, ids[0], savedAt = time - 200)
        record(store, ids[1], savedAt = time - 100)
        store.writer(ids[2])!!.add(byteArrayOf(1))
        store.sweep(keep = setOf(ids[0], ids[1]), protect = setOf(ids[2]))
        assertEquals(listOf(ids[1], ids[2]), root().list()!!.sorted())
    }

    @Test fun deleteRemovesOneRecording() {
        val store = store()
        record(store, ids[0])
        record(store, ids[1])
        assertTrue(store.delete(ids[0]))
        assertEquals(listOf(ids[1]), root().list()!!.sorted())
    }

    @Test fun namesThatCouldLeaveTheDirectoryAreRefused() {
        val store = store()
        record(store, ids[0])
        val outside = File(tmp.root, "x").apply { mkdirs() }
        File(outside, "0001.webp").writeBytes(byteArrayOf(1))
        for (bad in listOf("../x", "A-B", "", "ABCDEF01-0000-4000-8000-000000000000", "${ids[0]}/..", ".")) {
            assertNull(bad, store.writer(bad))
            assertNull(bad, store.still(bad, "0001.webp"))
            assertNull(bad, store.timeline(bad))
            assertFalse(bad, store.delete(bad))
            assertEquals(bad, RecordingStats(false, 0, 0), store.stats(bad))
        }
        for (bad in listOf("timeline.json", "../0001.webp", "../../x/0001.webp", "0001.webp/", "1.webp")) {
            assertNull(bad, store.still(ids[0], bad))
        }
        assertTrue(outside.isDirectory)
        assertTrue(File(root(), ids[0]).isDirectory)
    }
}
