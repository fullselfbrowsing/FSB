package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.act.StillResult
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class SessionRecordingTest {
    @get:Rule val tmp = TemporaryFolder()
    private val id = "6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b"
    private val other = "7a2d3b45-6c7e-4f80-9bac-1d2e3f4a5b6c"
    private var time = 5_000L
    private var shots = 0
    private var result: () -> StillResult = { StillResult.Shot(byteArrayOf((++shots).toByte()), 1080, 2400) }
    private var captures = 0
    /** How long reading the screen takes, by the recorder's clock. */
    private var readTakes = 0L
    private val refusals = ArrayDeque<String?>()
    private var refusal: String? = null

    /** Immediate tasks run inline. Delayed ones wait for [runDelayed]. */
    private val worker = object : StillWorker {
        val delayed = ArrayList<() -> Unit>()
        override fun post(delayMs: Long, task: () -> Unit): () -> Unit {
            if (delayMs == 0L) {
                task()
                return {}
            }
            delayed.add(task)
            return { delayed.remove(task) }
        }

        fun runDelayed() {
            val due = delayed.toList()
            delayed.clear()
            due.forEach { it() }
        }
    }

    private fun root() = File(tmp.root, "recordings")
    private fun store(limit: Long = RecordingStore.MAX_RECORDING_BYTES) = RecordingStore(root(), { 1_000L }, { limit })
    private fun recording(store: RecordingStore = store(), worker: StillWorker = this.worker) = SessionRecording(
        store = store,
        capture = { taken -> captures += 1; time += readTakes; taken(); result() },
        refusal = { if (refusals.isNotEmpty()) refusals.removeFirst() else refusal },
        display = { DisplayInfo(1080, 2400, 2.75f) },
        worker = worker,
        now = { time },
        wall = { 1_765_400_000_000 },
        beforeWaitMs = 30,
    )

    private fun SessionRecording.act(tool: String = "click") {
        beforeAction(id)
        mark(Box(10, 20, 110, 80), 60, 50, true)
        time += 40
        afterAction(id, tool, "Tapped control", "com.android.settings")
    }

    private fun SessionRecording.done(keep: Boolean = true, store: RecordingStore = store()): RecordingTimeline? {
        finish("completed", keep) { setOf(id) }
        worker.runDelayed()
        return store.timeline(id)
    }

    @Test fun aSessionHasAStillAtItsFirstActionAndAfterEveryAction() {
        val recording = recording()
        recording.act()
        assertEquals(1, captures)
        time += 900
        worker.runDelayed()
        assertEquals(2, captures)
        val timeline = recording.done()!!
        assertEquals(listOf("0001.webp", "0002.webp"), timeline.frames.map { it.still })
        assertEquals(listOf(0L, 940L), timeline.frames.map { it.at })
        assertEquals(listOf(1080 to 2400, 1080 to 2400), timeline.frames.map { it.width to it.height })
        val action = timeline.actions.single()
        assertEquals(RecordedAction(40, "click", "Tapped control", "com.android.settings", Box(10, 20, 110, 80), 60, 50, true, true), action)
        assertEquals("completed", timeline.status)
        assertEquals(2.75f, timeline.density)
        assertEquals(1_765_400_000_000, timeline.startedAt)
    }

    @Test fun aStillBeforeAnActionIsTakenOnlyWhenTheScreenChanged() {
        val recording = recording()
        recording.act()
        worker.runDelayed()
        assertEquals(2, captures)
        recording.act()
        assertEquals(2, captures)
        worker.runDelayed()
        assertEquals(3, captures)
        recording.screenChanged()
        recording.act()
        assertEquals(4, captures)
        worker.runDelayed()
        assertEquals(5, recording.done()!!.frames.size)
    }

    @Test fun anActionThatArrivesBeforeTheAfterStillTakesOneFrameNotTwo() {
        val recording = recording()
        recording.act()
        recording.act()
        assertEquals(2, captures)
        assertEquals(1, worker.delayed.size)
        worker.runDelayed()
        val timeline = recording.done()!!
        assertEquals(3, timeline.frames.size)
        assertEquals(2, timeline.actions.size)
    }

    @Test fun aScreenThatMustNotBeKeptIsASlateAndIsNeverCaptured() {
        refusal = RecordingTimeline.SECRET
        val recording = recording()
        recording.act()
        worker.runDelayed()
        assertEquals(0, captures)
        val timeline = recording.done()!!
        assertEquals(listOf(RecordingTimeline.SECRET), timeline.frames.map { it.slate })
        assertEquals(listOf("timeline.json"), File(root(), id).list()!!.toList())
    }

    @Test fun aScreenThatBecomesPrivateDuringTheCaptureDropsThePicture() {
        refusals.addAll(listOf(null, RecordingTimeline.FSB))
        val recording = recording()
        recording.act()
        assertEquals(1, captures)
        assertTrue(File(root(), id).list()!!.none { it.endsWith(".webp") })
        refusal = RecordingTimeline.FSB
        val timeline = recording.done()!!
        assertEquals(listOf(RecordingTimeline.FSB), timeline.frames.map { it.slate })
        assertEquals(1, captures)
        assertTrue(File(root(), id).list()!!.none { it.endsWith(".webp") })
    }

    @Test fun givingWayToTheAgentAddsNoFrameAndTriesAgainLater() {
        val recording = recording()
        recording.act()
        result = { StillResult.Skipped }
        worker.runDelayed()
        assertEquals(2, captures)
        result = { StillResult.Shot(byteArrayOf(9), 1080, 2400) }
        recording.act()
        assertEquals(3, captures)
        assertEquals(listOf("0001.webp", "0002.webp"), recording.done()!!.frames.map { it.still })
    }

    @Test fun aFailedScreenshotIsASlate() {
        result = { StillResult.Failed }
        val recording = recording()
        recording.act()
        assertEquals(listOf(RecordingTimeline.UNAVAILABLE), recording.done()!!.frames.map { it.slate })
    }

    @Test fun anIdenticalStillAddsNoFrame() {
        result = { StillResult.Shot(byteArrayOf(1, 2, 3), 1080, 2400) }
        val recording = recording()
        recording.act()
        worker.runDelayed()
        assertEquals(1, recording.done()!!.frames.size)
    }

    @Test fun atTheSizeLimitStillsStopAndTheActionsAreStillListed() {
        val store = store(limit = 2)
        val recording = recording(store)
        recording.act()
        worker.runDelayed()
        recording.screenChanged()
        recording.act()
        worker.runDelayed()
        recording.screenChanged()
        recording.act()
        worker.runDelayed()
        assertEquals(3, captures)
        val timeline = recording.done(store = store)!!
        assertTrue(timeline.truncated)
        assertEquals(listOf("0001.webp", "0002.webp", null), timeline.frames.map { it.still })
        assertEquals(RecordingTimeline.LIMIT, timeline.frames.last().slate)
        assertEquals(3, timeline.actions.size)
    }

    @Test fun aRecordingStopsAtTwoHundredActions() {
        val recording = recording()
        repeat(201) {
            recording.afterAction(id, "click", "Tapped control", "com.android.settings")
            time += 10
        }
        val before = captures
        recording.screenChanged()
        recording.beforeAction(id)
        assertEquals(before, captures)
        val timeline = recording.done()!!
        assertEquals(200, timeline.actions.size)
        assertTrue(timeline.truncated)
    }

    @Test fun aSessionThatLeftNoJournalRowLeavesNoRecording() {
        val recording = recording()
        recording.act()
        assertNull(recording.done(keep = false))
        assertFalse(File(root(), id).exists())
    }

    @Test fun aSessionWithNoActionLeavesNoRecording() {
        val recording = recording()
        recording.beforeAction(id)
        assertEquals(1, captures)
        assertNull(recording.done())
        assertFalse(File(root(), id).exists())
    }

    @Test fun finishingWaitsForTheLastActionsPictureThenWrites() {
        val recording = recording()
        recording.act()
        assertEquals(1, captures)
        time += 300
        recording.finish("completed", true) { setOf(id) }
        assertEquals(1, worker.delayed.size)
        assertNull(store().timeline(id))
        time += 600
        worker.runDelayed()
        assertEquals(2, captures)
        val timeline = store().timeline(id)!!
        assertEquals(listOf(0L, 940L), timeline.frames.map { it.at })
        assertTrue(worker.delayed.isEmpty())
    }

    @Test fun thePillIsKeptWithEachActionAndAsTheSessionCloses() {
        val recording = recording()
        val opening = RecordedPill("CLAUDE", "Opening Display", 0)
        val back = RecordedPill("CLAUDE", "Going back", 900)
        recording.beforeAction(id)
        recording.afterAction(id, "click", "Tapped control", "com.android.settings", opening)
        // A step with no session up, as from a server that sends no reason, has none.
        recording.afterAction(id, "click", "Tapped control", "com.android.settings")
        recording.finish("completed", true, back) { setOf(id) }
        worker.runDelayed()
        val timeline = store().timeline(id)!!
        assertEquals(listOf(opening, null), timeline.actions.map { it.pill })
        assertEquals(back, timeline.pill)
    }

    @Test fun theServiceHandsEveryStepAndTheCloseThePillWithItsLineCleared() {
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val steps = Regex("stills\\.afterAction\\((.*)\\)").findAll(service).map { it.groupValues[1] }.toList()
        assertEquals(2, steps.size)
        for (step in steps) assertTrue(step, step.contains("recordedPill()"))
        val closed = service.substringAfter("recorder.onClosed = {").substringBefore("\n        }\n")
        assertTrue(closed.contains("stills.finish(status, keep = saved != null, pill = recordedPill())"))
        val pill = service.substringAfter("private fun recordedPill()").substringBefore("\n\n")
        assertTrue(pill.contains("badge.recorded()"))
        assertTrue(pill.contains("PasswordMask.redactStatus(it.status, secrets)"))
        // The recorder closes before the result reaches the pill: after it there is no running session to ask.
        val status = service.substringAfter("private fun dispatchPerception(").substringBefore("\n    }\n")
        assertTrue(status.indexOf("perception.handle(raw)") in 0 until status.indexOf("badge.finish("))
    }

    @Test fun aStoppedAgentsRecordingIsWrittenAtOnceWithNoFurtherPicture() {
        val recording = recording()
        recording.act()
        recording.halt()
        recording.finish("partial", true) { setOf(id) }
        assertTrue(worker.delayed.isEmpty())
        assertEquals(1, captures)
        assertEquals("partial", store().timeline(id)!!.status)
    }

    @Test fun aBeforeStillThatCannotBeTakenInTimeIsSkipped() {
        val held = ArrayList<() -> Unit>()
        val slow = object : StillWorker {
            override fun post(delayMs: Long, task: () -> Unit): () -> Unit {
                held.add(task)
                return { held.remove(task) }
            }
        }
        val recording = recording(worker = slow)
        recording.beforeAction(id)
        assertEquals(1, held.size)
        held.removeAt(0)()
        assertEquals(0, captures)
        recording.beforeAction(id)
        assertEquals(1, held.size)
    }

    @Test fun anActionDoesNotWaitForAPictureWhenTheLastOneWasReadTooSlowly() {
        // Quick task 261225-j9n. An action may wait 30 ms here, and reading the screen takes 31.
        val recording = recording()
        readTakes = 31
        recording.act()
        worker.runDelayed()
        assertEquals(2, captures)
        // The screen changed, so a picture before the action is due. It would come too late: none is asked for.
        recording.screenChanged()
        recording.act()
        assertEquals(2, captures)
        // The picture after the action is taken as ever, and this time the screen is read in time.
        readTakes = 5
        worker.runDelayed()
        assertEquals(3, captures)
        // So the next action waits for its picture again.
        recording.screenChanged()
        recording.act()
        assertEquals(4, captures)
        worker.runDelayed()
        val timeline = recording.done()!!
        assertEquals(3, timeline.actions.size)
        assertEquals(5, timeline.frames.size)
    }

    @Test fun afterThreeActionsThatDidNotWaitTheNextOneWaitsAgain() {
        // Actions one straight after another leave no time for the picture after each, so nothing new is known
        // about how long reading takes. A slow reading is believed for three of them, not for ever.
        val recording = recording()
        readTakes = 31
        recording.act()
        assertEquals(1, captures)
        repeat(SessionRecording.MAX_UNWAITED) { recording.act() }
        assertEquals(1, captures)
        recording.act()
        assertEquals(2, captures)
        repeat(SessionRecording.MAX_UNWAITED) { recording.act() }
        assertEquals(2, captures)
    }

    @Test fun aSweepNeverTakesARecordingThatIsNotWrittenYet() {
        val recording = recording()
        recording.act()
        recording.finish("completed", true) { setOf(id) }
        recording.sweep { emptySet() }
        assertTrue(File(root(), id).isDirectory)
        worker.runDelayed()
        assertNotNull(store().timeline(id))
    }

    @Test fun deleteAllRemovesTheSavedRecordingsAndNeverTheOneBeingMade() {
        val store = store()
        store.writer(other)!!.save(RecordingTimeline(other, 0, 1, 1, 1f, emptyList(), emptyList()))
        val recording = recording(store)
        recording.act()
        assertEquals(1, recording.deleteAll { emptySet() })
        assertEquals(listOf(id), root().list()!!.toList())
        // Finished and not written yet, it is still kept, and it is then written for playback.
        recording.finish("completed", true) { setOf(id) }
        assertEquals(0, recording.deleteAll { emptySet() })
        assertTrue(File(root(), id).isDirectory)
        worker.runDelayed()
        val timeline = store.timeline(id)
        assertNotNull(timeline)
        assertEquals(1, timeline!!.actions.size)
        // Once written it is a saved recording like any other.
        assertEquals(1, recording.deleteAll { emptySet() })
        assertFalse(root().list()!!.contains(id))
    }

    @Test fun deleteAllKeepsARecordingWhoseSessionStillHasARow() {
        val store = store()
        store.writer(other)!!.save(RecordingTimeline(other, 0, 1, 1, 1f, emptyList(), emptyList()))
        store.writer(id)!!.save(RecordingTimeline(id, 0, 1, 1, 1f, emptyList(), emptyList()))
        val recording = recording(store)
        var reads = 0

        // A row the journal could not remove, or one a session that ended meanwhile just wrote.
        assertEquals(1, recording.deleteAll { reads++; setOf(other) })

        assertEquals(1, reads)
        assertEquals(listOf(other), root().list()!!.toList())
    }

    @Test fun anApprovedActionKeepsThePictureTakenWhenItWasFirstAskedFor() {
        val recording = recording()
        recording.beforeAction(id)
        recording.screenChanged()
        refusal = RecordingTimeline.FSB
        recording.beforeAction(id, picture = false)
        recording.afterAction(id, "click", "Tapped Send", "com.whatsapp")
        refusal = null
        worker.runDelayed()
        assertEquals(listOf("0001.webp", "0002.webp"), recording.done()!!.frames.map { it.still })
    }

    @Test fun afterTheAgentIsStoppedNothingMoreIsCaptured() {
        val recording = recording()
        recording.act()
        recording.halt()
        assertTrue(worker.delayed.isEmpty())
        recording.screenChanged()
        recording.beforeAction(id)
        assertEquals(1, captures)
        val timeline = recording.done()!!
        assertEquals(1, timeline.frames.size)
        assertEquals(1, timeline.actions.size)
    }

    @Test fun anActionWithNoHighlightCarriesNoMark() {
        val recording = recording()
        recording.beforeAction(id)
        recording.afterAction(id, "press_key", "Interacted with the app", "com.android.settings")
        assertFalse(recording.done()!!.actions.single().marked)
    }

    @Test fun aSessionThatNeverClosedIsDiscardedWhenTheNextOneStarts() {
        val recording = recording()
        recording.act()
        recording.beforeAction(other)
        assertFalse(File(root(), id).exists())
        assertEquals(other, recording.activeId)
    }

    @Test fun finishSweepsRecordingsWithNoJournalRow() {
        val store = store()
        store.writer(other)!!.save(RecordingTimeline(other, 0, 1, 1, 1f, emptyList(), emptyList()))
        val recording = recording(store)
        recording.act()
        recording.done(store = store)
        assertEquals(listOf(id), root().list()!!.toList())
    }

    @Test fun aSessionIdThatIsNotAUuidRecordsNothing() {
        val recording = recording()
        recording.beforeAction("../escape")
        recording.afterAction("../escape", "click", "Tapped control", "com.android.settings")
        assertEquals(0, captures)
        assertNull(recording.activeId)
        assertFalse(root().exists())
    }

    @Test fun theServiceHaltsStillsBeforeItClosesTheSocket() {
        // Closing a live socket closes the recording. Halted first, its last write is not left delayed
        // past the still thread's end.
        val service = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        for (start in listOf("override fun onDestroy()", "internal fun stopAgent(")) {
            val body = service.substringAfter(start).substringBefore("\n    }\n")
            val halt = body.indexOf("stills.halt()")
            assertTrue(start, halt >= 0 && body.indexOf("bridge.shutDown(") > halt)
        }
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
