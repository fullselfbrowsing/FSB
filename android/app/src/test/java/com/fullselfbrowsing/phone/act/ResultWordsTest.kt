package com.fullselfbrowsing.phone.act

import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.HandleResult
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-2pi: the server words only a few of the phone's codes, and it turns the rest into a
 * generic "page state" refusal that invites a retry. Every code the app can send therefore has its own reason
 * and next step here, and none of them reads to the server as a different failure.
 */
class ResultWordsTest {
    @Test
    fun everyCodeTheAppSendsHasItsOwnWords() {
        val sent = sentCodes()
        // The scan has to see the app's refusals, or this test would pass on an empty set.
        listOf("observation_unavailable", "confirmation_pending", "not-ready", "no_go", "vault_empty", "trigger_cap")
            .forEach { assertTrue("the scan missed $it", it in sent) }
        val unworded = sent - ResultWords.codes
        assertTrue("codes without words: $unworded", unworded.isEmpty())
    }

    @Test
    fun codesThatArriveThroughAVariableHaveWordsToo() {
        // StuckWatch's verdicts, the screen check behind a capability approval, and its fallback.
        val watch = StuckWatch()
        val verdicts = (1..5).map { watch.note("same screen") }.toSet() - "continue"
        assertEquals(setOf("stuck", "force-stop"), verdicts)
        val indirect = verdicts + setOf("self_disabled", "screen_injection", "confirmation_required", ResultWords.GESTURE_UNCONFIRMED)
        indirect.forEach { assertTrue("$it has no words", it in ResultWords.codes) }
    }

    @Test
    fun everySentenceIsPlainAndNeverReadsAsAnotherFailure() {
        val sentences = (ResultWords.codes - "refStale").flatMap { code ->
            val fields = ResultWords.fields(code)
            listOf(fields["error"] as String, fields["recoveryHint"] as String)
        } + listOf(ResultWords.GENERAL.why, ResultWords.GENERAL.next)
        sentences.forEach { sentence ->
            assertTrue("blank words", sentence.isNotBlank())
            assertTrue("no full stop: $sentence", sentence.endsWith("."))
            val lower = sentence.lowercase()
            REMAPPED.forEach { phrase -> assertFalse("\"$phrase\" in: $sentence", lower.contains(phrase)) }
        }
    }

    @Test
    fun aCodeOutsideTheTableStillGetsAReasonAndNoCodeGetsNone() {
        val fields = ResultWords.fields("some_future_code")
        assertEquals(ResultWords.GENERAL.why, fields["error"])
        assertEquals(ResultWords.GENERAL.next, fields["recoveryHint"])
        assertEquals(emptyMap<String, Any?>(), ResultWords.fields(null))
        assertEquals(StaleRef.fields("refStale"), ResultWords.fields("refStale"))
    }

    @Test
    fun theStopCodesSayTheAgentIsOffAndHowItComesBack() {
        listOf("locked", "pairing_lost", "self_disabled", "screen_injection", "advanced_protection").forEach { code ->
            val fields = ResultWords.fields(code)
            assertTrue(code, (fields["error"] as String).contains("switched off"))
            assertTrue(code, (fields["recoveryHint"] as String).contains("pair_phone"))
        }
    }

    @Test
    fun aRefusalFrameCarriesItsReasonAndNextStep() {
        val frame = payloadOf(BridgeClient.resultJson("r1", HandleResult(false, "observation_unavailable")))
        assertEquals(false, frame.getBoolean("success"))
        assertEquals("observation_unavailable", frame.getString("errorCode"))
        assertEquals(ResultWords.fields("observation_unavailable")["error"], frame.getString("error"))
        assertEquals(ResultWords.fields("observation_unavailable")["recoveryHint"], frame.getString("recoveryHint"))
    }

    @Test
    fun wordsTheResultAlreadyCarriesWin() {
        val own = HandleResult(false, "not-ready", mapOf("error" to "Own reason.", "recoveryHint" to null, "status" to "x"))
        val frame = payloadOf(BridgeClient.resultJson("r2", own))
        assertEquals("Own reason.", frame.getString("error"))
        assertEquals(ResultWords.fields("not-ready")["recoveryHint"], frame.getString("recoveryHint"))
        assertEquals("x", frame.getString("status"))
        val stale = payloadOf(BridgeClient.resultJson("r3", HandleResult(false, "refStale", StaleRef.fields("refStale"))))
        assertEquals(StaleRef.ERROR, stale.getString("error"))
        assertTrue(stale.getBoolean("refStale"))
    }

    @Test
    fun aSuccessOrACallWithoutACodeGetsNoWords() {
        val ok = payloadOf(BridgeClient.resultJson("r4", HandleResult(true, null, mapOf("pong" to true))))
        assertFalse(ok.has("error"))
        assertFalse(ok.has("recoveryHint"))
        val bare = payloadOf(BridgeClient.resultJson("r5", HandleResult(false, null)))
        assertFalse(bare.has("error"))
    }

    private fun payloadOf(json: String): JSONObject {
        val envelope = JSONObject(json)
        assertEquals("mcp:result", envelope.getString("type"))
        return envelope.getJSONObject("payload")
    }

    /** Every code literal in a refusal's call shape, across the app's sources. */
    private fun sentCodes(): Set<String> {
        val main = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone")
        val codes = HashSet<String>()
        main.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { file ->
            val text = file.readText()
            SHAPES.forEach { shape -> shape.findAll(text).forEach { codes += it.groupValues[1] } }
            if (file.parentFile.name == "capability") {
                CAPABILITY_CHOICE.findAll(text).forEach { codes += it.groupValues[1] }
            }
        }
        return codes
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    private companion object {
        const val CODE = "\"([A-Za-z][A-Za-z_-]*)\""
        val SHAPES = listOf(
            Regex("HandleResult\\((?:success\\s*=\\s*)?false,\\s*(?:errorCode\\s*=\\s*)?$CODE"),
            Regex("ActionResult\\((?:success\\s*=\\s*)?false,\\s*(?:errorCode\\s*=\\s*)?$CODE"),
            Regex("errorCode\\s*=\\s*$CODE"),
            Regex("\\b(?:failure|fail|refuse)\\($CODE"),
            // The vault's fill ends; memory.finish(null, "partial") is a session's outcome, not a refusal.
            Regex("\\bfinish\\((?:fill|it),\\s*$CODE"),
        )

        /** A capability's code picked in a `when`, as `-> "remote_input_unavailable"`. */
        val CAPABILITY_CHOICE = Regex("->\\s*\"([a-z]+_[a-z_]+)\"")

        /**
         * What the server's resolveErrorKey looks for in `error` when it does not know the code
         * (vendor/fsb/mcp/src/errors.ts), and what its isBridgeOwnershipError matches.
         */
        val REMAPPED = listOf(
            "not found", "timeout", "timed out", "no active tab", "no tab", "version mismatch", "package.json",
            "server.json", "config probe failed", "modelprovider", "model provider", "modelname", "model name",
            "selectedprovider", "selectedmodel", "extension_not_connected", "bridge disconnected",
            "content script communication failed", "receiving end does not exist", "injection failed",
            "content script injection", "browser_not_connected", "port 7225", "relay", "disconnected mode",
        )
    }
}
