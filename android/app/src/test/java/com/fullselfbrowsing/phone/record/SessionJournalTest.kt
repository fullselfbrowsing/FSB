package com.fullselfbrowsing.phone.record

import com.fullselfbrowsing.phone.safety.Effect
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class SessionJournalTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test
    fun openingAnAppBelongsToThatAppWhicheverToolOpenedIt() {
        // The session's row names the app of its first step, so it must not be the home screen the agent left.
        for (tool in listOf("navigate", "open_tab")) {
            val step = SessionJournal.describe("com.example.launcher", tool, Effect.Ordinary, "com.example.clock")
            assertEquals(SessionStep("com.example.clock", "launch", "Opened app"), step)
        }
    }

    @Test fun newRowsAreUnsignedAndCarryOnlySanitizedSteps() {
        val file = File(tmp.root, "sessions")
        val journal = SessionJournal(file) { 100L }
        journal.record("com.android.settings", "click", Effect.Ordinary, null)
        journal.record("com.whatsapp", "click", Effect.Send, null)
        journal.finish("completed")
        val saved = JSONArray(file.readText()).getJSONObject(0)
        assertEquals(setOf("manifest"), saved.keys().asSequence().toSet())
        val manifest = saved.getJSONObject("manifest")
        assertEquals("fsb-phone-session/v1", manifest.getString("kind"))
        val steps = manifest.getJSONArray("steps")
        for (index in 0 until steps.length()) {
            assertEquals(setOf("package", "kind", "summary"), steps.getJSONObject(index).keys().asSequence().toSet())
        }
        val reloaded = SessionJournal(file)
        val id = reloaded.list(5).single()["sessionId"] as String
        assertEquals(listOf(
            "<<untrusted-content>>Tapped control<</untrusted-content>>",
            "<<untrusted-content>>Tapped Send<</untrusted-content>>",
        ), reloaded.logs(id, 10)?.map { it["text"] })
        assertEquals(2, reloaded.list(5).single()["actionCount"])
    }

    @Test fun deleteAllRemovesTheSavedRowsAndTheSessionInProgressGoesOn() {
        val file = File(tmp.root, SessionJournal.FILE)
        val journal = SessionJournal(file) { 100L }
        repeat(2) {
            journal.record("com.android.settings", "click", Effect.Ordinary, null)
            journal.finish("completed")
        }
        val open = journal.session()
        journal.record("com.example.notes", "click", Effect.Ordinary, null)

        assertEquals(2, journal.deleteAll())

        assertEquals(0, JSONArray(file.readText()).length())
        assertEquals(emptySet<String>(), journal.ids())
        assertEquals(emptySet<String>(), SessionJournal(file).ids())
        assertEquals(open, journal.running()?.id)
        assertEquals(listOf<Any?>(open), journal.list(5).map { it["sessionId"] })
        assertEquals(0, journal.deleteAll())
        // The session that was running saves its row when it ends.
        assertEquals(open, journal.finish("partial"))
        assertEquals(1, JSONArray(file.readText()).length())
        assertEquals(setOf(open), SessionJournal(file).ids())
    }

    @Test fun aDeleteAllThatCannotWriteKeepsEveryRowAndSaysSo() {
        val file = File(tmp.root, SessionJournal.FILE)
        val journal = SessionJournal(file) { 100L }
        repeat(2) {
            journal.record("com.android.settings", "click", Effect.Ordinary, null)
            journal.finish("completed")
        }
        val ids = journal.ids()
        // The temporary copy's name is taken by a directory, so the write fails.
        File(tmp.root, "${SessionJournal.FILE}.new").mkdirs()

        assertEquals(-1, journal.deleteAll())

        assertEquals(ids, journal.ids())
        assertEquals(ids, SessionJournal(file).ids())
    }

    @Test fun deleteAllWithNoRowsWritesNothing() {
        val file = File(tmp.root, SessionJournal.FILE)
        assertEquals(0, SessionJournal(file).deleteAll())
        assertFalse(file.exists())
    }

    @Test fun privateOperationsKeepTheirGenericWording() {
        val journal = SessionJournal(File(tmp.root, "sessions"))
        for (tool in listOf("fill_credential", "use_payment_method", "invoke_capability")) {
            journal.record("com.example.notes", tool, Effect.Unsure, null)
        }
        journal.record("com.example.notes", "type_text", Effect.Ordinary, null)
        journal.record("com.example.notes", "navigate", Effect.Ordinary, "com.example.maps")
        journal.finish("partial")
        val id = journal.list(1).single()["sessionId"] as String
        assertEquals(
            listOf("Filled saved login", "Filled saved payment method", "Invoked approved app capability", "Entered text", "Opened app"),
            journal.logs(id, 10)?.map {
                it["text"].toString().removePrefix("<<untrusted-content>>").removeSuffix("<</untrusted-content>>")
            },
        )
    }

    @Test fun rowsWrittenBeforePlaybackStillLoadWithoutTheirReplayFields() {
        val file = File(tmp.root, "sessions")
        val step = JSONObject().put("package", "com.android.settings").put("kind", "tap")
            .put("summary", "<<untrusted-content>>Tapped control<</untrusted-content>>")
            .put("replay", JSONObject().put("availability", "approval-once"))
            .put("resourceId", "android:id/title")
        val manifest = JSONObject().put("kind", "fsb-lattice-replay/v1").put("version", 1)
            .put("sessionId", "6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b").put("recordedAt", 42L)
            .put("outcome", JSONObject().put("status", "completed")).put("steps", JSONArray().put(step))
        file.writeText(JSONArray().put(JSONObject().put("manifest", manifest).put("signedPayload", "payload")
            .put("signature", "sig").put("publicKey", "key").put("signerKid", "kid").put("manifestHash", "hash")).toString())
        val journal = SessionJournal(file)
        val row = journal.summaries().single()
        assertEquals("6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b", row.id)
        assertEquals("completed", row.status)
        assertEquals(1, row.actionCount)
        assertEquals("com.android.settings", row.packageName)
        assertEquals(1, journal.logs(row.id, 10)?.size)
        val detail = journal.detail(row.id)!!
        val steps = detail["steps"] as List<*>
        assertEquals(setOf("package", "kind", "summary"), (steps.single() as Map<*, *>).keys)
        assertFalse(detail.toString().contains("approval-once"))
        assertFalse(detail.toString().contains("android:id/title"))
        assertFalse(detail.containsKey("signature"))
    }

    @Test fun theSessionIdIsKnownBeforeTheFirstStepAndIsTheSavedRowsId() {
        val journal = SessionJournal(File(tmp.root, "sessions"))
        val id = journal.session()
        assertTrue(Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}").matches(id))
        assertEquals(id, journal.session())
        val step = journal.record("com.android.settings", "click", Effect.Ordinary, null)
        assertEquals(SessionStep("com.android.settings", "tap", "Tapped control"), step)
        assertNull(journal.record("not a package", "click", Effect.Ordinary, null))
        assertNull(journal.finish("not-ready"))
        assertEquals(id, journal.session())
        assertEquals(id, journal.finish("completed"))
        assertEquals(setOf(id), journal.ids())
        assertNotEquals(id, journal.session())
    }

    @Test fun aSessionThatLeftNoRowStillRetiresItsId() {
        val journal = SessionJournal(File(tmp.root, "sessions"))
        val first = journal.session()
        assertNull(journal.finish("failed"))
        val second = journal.session()
        assertNotEquals(first, second)
        assertTrue(journal.ids().isEmpty())
    }

    @Test fun aFullJournalStillDescribesTheStepForTheRecording() {
        val journal = SessionJournal(File(tmp.root, "sessions"))
        repeat(45) { assertNotNull(journal.record("com.android.settings", "click", Effect.Ordinary, null)) }
        val id = journal.finish("completed")!!
        assertEquals(40, journal.list(1).single()["actionCount"])
        assertTrue(journal.logs(id, 100)!!.last()["text"].toString().contains("More actions followed"))
    }

    @Test fun deleteRemovesOneRowAndSurvivesAReload() {
        val file = File(tmp.root, "sessions")
        val journal = SessionJournal(file)
        journal.record("com.android.settings", "click", Effect.Ordinary, null)
        val first = journal.finish("completed")!!
        journal.record("com.android.settings", "back", Effect.Ordinary, null)
        val second = journal.finish("partial")!!
        assertTrue(journal.delete(first))
        assertFalse(journal.delete(first))
        assertEquals(setOf(second), SessionJournal(file).ids())
    }

    @Test fun readToolsReportWhetherASessionCanBeWatchedAndNeverItsContent() {
        val journal = SessionJournal(File(tmp.root, "sessions"))
        journal.record("com.android.settings", "click", Effect.Ordinary, null)
        val id = journal.finish("completed")!!
        val tools = RecordingTools(journal, com.fullselfbrowsing.phone.safety.ConfirmationGate(), { false }) {
            RecordingStats(it == id, 3, 4_096).wire()
        }
        val listed = tools.handle("""{"id":"1","type":"mcp:list-sessions","payload":{}}""")!!
        val row = (listed.payload["sessions"] as List<*>).single() as Map<*, *>
        assertEquals(mapOf("available" to true, "stills" to 3, "bytes" to 4_096L), row["recording"])
        val detail = tools.handle("""{"id":"2","type":"mcp:get-session","payload":{"sessionId":"$id"}}""")!!
        val session = detail.payload["session"] as Map<*, *>
        assertEquals(mapOf("available" to true, "stills" to 3, "bytes" to 4_096L), session["recording"])
        assertNull(tools.handle("""{"id":"3","type":"mcp:replay-session","payload":{"sessionId":"$id"}}"""))
        assertNull(tools.handle("""{"id":"4","type":"mcp:get-session-replay","payload":{"sessionId":"$id"}}"""))
    }

    @Test fun theSessionInProgressIsListedAsRunningAndIsNotFinal() {
        var time = 500L
        val journal = SessionJournal(File(tmp.root, "sessions")) { time }
        journal.record("com.android.settings", "click", Effect.Ordinary, null)
        val saved = journal.finish("completed")!!
        time = 900L
        val open = journal.session()
        assertTrue(journal.list(5).none { it["status"] == SessionJournal.RUNNING })
        journal.record("com.android.chrome", "click", Effect.Ordinary, null)
        journal.record("com.android.chrome", "back", Effect.Ordinary, null)
        val rows = journal.list(5)
        assertEquals(listOf(open, saved), rows.map { it["sessionId"] })
        assertEquals(mapOf("sessionId" to open, "recordedAt" to 900L, "status" to "running", "actionCount" to 2), rows.first())
        assertEquals(listOf(open), journal.list(1).map { it["sessionId"] })
        val tools = RecordingTools(journal, com.fullselfbrowsing.phone.safety.ConfirmationGate(), { false }) { emptyMap() }
        val running = tools.handle("""{"id":"1","type":"mcp:get-session","payload":{"sessionId":"$open"}}""")!!
        assertEquals(false, running.payload["final"])
        assertEquals("running", ((running.payload["session"] as Map<*, *>)["outcome"] as Map<*, *>)["status"])
        assertEquals(2, journal.logs(open, 10)!!.size)
        assertEquals(3, journal.logs(null, 10)!!.size)
        val done = tools.handle("""{"id":"2","type":"mcp:get-session","payload":{"sessionId":"$saved"}}""")!!
        assertEquals(true, done.payload["final"])
        // Once it ends it is a saved row like any other, and no longer running.
        assertEquals(open, journal.finish("partial"))
        assertTrue(journal.list(5).none { it["status"] == "running" })
        assertEquals(true, tools.handle("""{"id":"3","type":"mcp:get-session","payload":{"sessionId":"$open"}}""")!!.payload["final"])
    }

    @Test fun aStopOrTeardownWritesTheSessionEvenAfterTheSocketDropped() {
        // Review WR-01 of quick task 261216-11l: shutDown reports no drop when the socket is already down, so
        // the stop and the teardown end the session themselves. closeSession writes nothing a second time.
        val service = File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt",
        ).readText()
        val stop = service.substringAfter("internal fun stopAgent(").substringBefore("\n    }\n")
        assertTrue(stop.indexOf("bridge.shutDown(PairingEnd.ofStop(reason))") in 0 until stop.indexOf("closeSession()"))
        val destroy = service.substringAfter("override fun onDestroy() {").substringBefore("\n    }\n")
        assertTrue(destroy.contains("closeSession()"))
        assertFalse(destroy.contains("recorder.close("))
        val close = service.substringAfter("private fun closeSession() {").substringBefore("\n    }\n")
        assertTrue(close.contains("memory.finish(null, \"partial\")"))
    }

    @Test fun twoClosesInARowWriteOneRow() {
        val journal = SessionJournal(File(tmp.root, "twice"))
        journal.session()
        journal.record("com.example.app", "click", Effect.Ordinary, null)
        assertTrue(journal.finish("partial") != null)
        assertEquals(null, journal.finish("partial"))
        assertEquals(1, journal.list(5).size)
    }

    @Test fun anUnreadableFileIsAnEmptyJournal() {
        val file = File(tmp.root, "sessions")
        file.writeText("not json")
        val journal = SessionJournal(file)
        assertTrue(journal.summaries().isEmpty())
        assertNull(journal.detail("missing"))
        assertNull(journal.logs("missing", 5))
    }
}
