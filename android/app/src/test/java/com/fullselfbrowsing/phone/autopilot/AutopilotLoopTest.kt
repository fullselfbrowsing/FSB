package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.autopilot.ScriptedPhone.Companion.changed
import com.fullselfbrowsing.phone.autopilot.ScriptedPhone.Companion.noEffect
import com.fullselfbrowsing.phone.autopilot.ScriptedPhone.Companion.ok
import com.fullselfbrowsing.phone.autopilot.ScriptedPhone.Companion.refused
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The loop against a scripted model and phone. The scenarios are those of FSB's `tests/agent-loop-pi-e2e.test.js`. */
class AutopilotLoopTest {
    private val chat = ScriptedChat()
    private val phone = ScriptedPhone()
    private val shown = mutableListOf<Step>()
    private val logged = mutableListOf<String>()
    private val now = AtomicLong(1_000)

    private fun loop(
        task: String = "Set a timer",
        speaking: Boolean = false,
        limits: RunLimits = RunLimits(),
        earlier: List<Message> = emptyList(),
        clock: (() -> Long)? = { now.get() },
    ) = if (clock == null) AutopilotLoop(chat, phone, appTools, limits, task, speaking, earlier, shown::add, logged::add)
    else AutopilotLoop(chat, phone, appTools, limits, task, speaking, earlier, shown::add, logged::add, clock = clock)

    private fun assertStarts(text: String, start: String) = assertTrue("\"$text\" does not start with \"$start\"", text.startsWith(start))

    // ---- endings ----
    @Test
    fun aTapThenCompleteTaskEndsAsSuccess() {
        chat.then(reply(click("e1"), text = "Tapping start"), done("Timer started"))
        val end = loop().run()
        assertEquals(Ending(Ending.Outcome.SUCCESS, "complete_task", "Timer started"), end)
        assertEquals(listOf("click"), phone.verbs)
        assertEquals("ok · screen changed", chat.answers(1).single())
        val frame = phone.frames.single()
        assertEquals("the ref goes as a ref, and the user's words beside it", "e1", frame.getJSONObject("payload").getJSONObject("params").getString("ref"))
        assertEquals("Going on", frame.getJSONObject("payload").getJSONObject("visualSession").getString("visualReason"))
        assertFalse("the phone never gets them as a field", frame.getJSONObject("payload").getJSONObject("params").has("visual_reason"))
        assertEquals(listOf(Step(false), Step(true, "click", "Going on"), Step(false)), shown)
    }

    @Test
    fun partialTaskAndFailTaskKeepTheirWords() {
        chat.then(reply(call("partial_task", "summary" to "Filled the form", "blocker" to "It wants a code", "next_step" to "Type the code", "reason" to "auth_required")))
        val partial = loop().run()
        assertEquals(Ending(Ending.Outcome.PARTIAL, "auth_required", "Filled the form", "It wants a code", "Type the code"), partial)
        assertEquals("Filled the form\nIt wants a code\nType the code", partial.text)
        chat.then(failed("No app for it"))
        assertEquals(Ending(Ending.Outcome.FAILED, "fail_task", "No app for it"), loop().run())
    }

    @Test
    fun aReplyWithNoCallDoesNotEndTheRun() {
        chat.then(reply(text = "I think it is fine."), done("Checked"), done("Checked"))
        val end = loop().run()
        assertStarts(chat.notes(1).single(), "Note: that reply had no tool call")
        assertStarts(chat.answers(2).single(), "not accepted yet: the user sees only this call")
        assertEquals("the user of a spoken task gets the summary alone", "Checked", end.text)
    }

    @Test
    fun anEmptyReplyIsSentBackAndNotKept() {
        chat.then(reply(), done("Really done"))
        assertEquals("Really done", loop().run().text)
        assertStarts(chat.notes(1).single { it.startsWith("Note:") }, "Note: that reply was empty")
        assertTrue(chat.requests[1].messages.none { it is Message.Reply })
    }

    @Test
    fun aReplyCutOffAtTheLimitRunsNoneOfItsCalls() {
        chat.then(reply(click("e1"), click("e2"), cutOff = true), done())
        loop().run()
        assertTrue(phone.frames.isEmpty())
        assertEquals(List(2) { LoopContext.CUT_OFF_CALL }, chat.answers(1))
    }

    @Test
    fun aReplyWithNothingButReasoningGetsMoreRoom() {
        chat.then(reply(cutOff = true), reply(cutOff = true), reply(click("e1")), done())
        loop().run()
        assertEquals(listOf(4096, 8192, 16_384, 16_384), chat.requests.map { it.maxTokens })
        assertEquals(LoopContext.CUT_OFF_EMPTY, chat.notes(1).last())
    }

    @Test
    fun aClaimBesideAFailedTapIsNotAccepted() {
        phone.on["click"] = { refused("text_not_found") }
        chat.then(reply(click("e1"), call("complete_task", "summary" to "Sent")), failed("The button is missing"))
        assertEquals(Ending.Outcome.FAILED, loop().run().outcome)
        val (tapped, claimed) = chat.answers(1)
        assertStarts(tapped, "error: Nothing on the current screen shows that text")
        assertTrue(tapped, "hint: Call get_page_snapshot" in tapped)
        assertEquals(LoopContext.SKIPPED, claimed)
    }

    @Test
    fun aClaimWithoutItsSummaryIsNotAccepted() {
        chat.then(reply(call("complete_task")), done("All done"))
        assertEquals("All done", loop().run().text)
        assertEquals("error: summary is missing. Send the call again.", chat.answers(1).single())
    }

    @Test
    fun aRefusalOfTheModelEndsTheRun() {
        chat.then({ ChatReply.Said(Message.Reply("I cannot help with that."), 1, 1, refused = true) })
        assertEquals(Ending(Ending.Outcome.FAILED, Ending.REFUSED), loop().run())
    }

    // ---- an effect nobody saw ----
    @Test
    fun afterNoChangeSeenAClaimWaitsForARead() {
        phone.on["click"] = { noEffect() }
        chat.then(reply(click("e1")), done("Saved"), reply(call("read_page")), done("Saved, the screen shows it"))
        assertEquals("Saved, the screen shows it", loop().run().text)
        assertEquals("sent · no change seen", chat.answers(1).single())
        assertStarts(chat.answers(2).single(), "not accepted yet: \"Tapping e1\" was sent and its effect was not seen. Read the screen")
        assertEquals("ok\nTimers", chat.answers(3).single())
    }

    @Test
    fun aReadAndAClaimTogetherCountTheReadAndAskForTheClaimAgain() {
        phone.on["click"] = { noEffect() }
        chat.then(reply(click("e1")), reply(call("read_page"), call("complete_task", "summary" to "Saved")), done("Saved, confirmed"))
        assertEquals("Saved, confirmed", loop().run().text)
        assertEquals(LoopContext.CLAIM_AFTER_READ, chat.answers(2)[1])
    }

    @Test
    fun aClaimThatSpeaksOfARefusalIsAskedAboutOnce() {
        chat.then(done("Deleted the three invalid rows."), done("Deleted the three invalid rows."))
        assertEquals("Deleted the three invalid rows.", loop().run().text)
        assertStarts(chat.answers(1).single(), "not accepted yet: your summary says \"invalid\"")
    }

    @Test
    fun noChangeSeenHaltsTheRestOfTheReply() {
        phone.on["click"] = { noEffect() }
        chat.then(reply(click("e1"), click("e2")), partial())
        assertEquals("partial_task needs no read", Ending.Outcome.PARTIAL, loop().run().outcome)
        assertEquals(1, phone.frames.size)
        assertEquals(LoopContext.SKIPPED, chat.answers(1)[1])
    }

    @Test
    fun aCallThatNeverAnswersIsDeliveryUnknown() {
        phone.on["click"] = { PhoneAnswer(null) }
        chat.then(reply(click("e1")), done(), reply(call("get_page_snapshot")), done())
        loop().run()
        assertEquals("error: delivery unknown\nNo answer came back in time.", chat.answers(1).single())
        assertStarts(chat.answers(2).single(), "not accepted yet")
    }

    @Test
    fun anUnknownToolAndArgumentsThatDoNotFitAreAnsweredAndNotRun() {
        chat.then(
            reply(call("execute_js", "code" to "1"), click("e1")),
            reply(call("open_tab"), click("e1")),
            reply(ToolCall("x", "click", org.json.JSONObject(), broken = "{\"selector\": \"e")),
            reply(call("click", "selector" to "e1", "visual_reason" to " ")),
            done(),
        )
        loop().run()
        assertTrue(phone.frames.isEmpty())
        assertStarts(chat.answers(1)[0], "error: unknown tool \"execute_js\"")
        assertEquals(LoopContext.SKIPPED, chat.answers(1)[1])
        assertStarts(chat.answers(2)[0], "error: url is missing")
        assertStarts(chat.answers(3)[0], "error: the arguments were not valid JSON")
        assertStarts(chat.answers(4)[0], "error: visual_reason is missing")
    }

    // ---- counters: notes, never a stop ----
    private fun noted(times: Int, words: Regex): List<Int> = (1..times).filter { index -> chat.notes(index).any { words.containsMatchIn(it) } }

    @Test
    fun failedActionsAddNotesAtThreeFiveAndEight() {
        phone.on["click"] = { refused("text_not_found") }
        repeat(9) { chat.then(reply(click("e${it + 1}"))) }
        chat.then(failed())
        assertEquals(Ending.Outcome.FAILED, loop().run().outcome)
        assertEquals(listOf(3, 5, 8), noted(9, Regex("Note: the last \\d actions failed")))
        assertEquals(9, phone.frames.size)
    }

    @Test
    fun anActionWithNoEffectIsNoFailureAndASuccessEndsTheRow() {
        phone.on["click"] = { if (it.getJSONObject("params").getString("ref") == "e3") changed() else refused("text_not_found") }
        listOf("e1", "e2", "e3", "e4", "e5").forEach { chat.then(reply(click(it))) }
        chat.then(done())
        loop().run()
        assertEquals(emptyList<Int>(), noted(5, Regex("actions failed")))
    }

    @Test
    fun theSameActionWithNoEffectIsCountedForItsApp() {
        phone.on["click"] = { noEffect() }
        phone.on["open_tab"] = { phone.app = "Mail (com.mail)"; changed() }
        repeat(3) { chat.then(reply(click("e1"))) }
        chat.then(reply(call("open_tab", "url" to "app://com.mail")), reply(click("e1")), reply(click("e1")), partial())
        loop().run()
        assertEquals(listOf(3), noted(6, Regex("Note: \"Tapping e1\" has now been sent 3 times in this app")))
    }

    @Test
    fun aRewordedReasonDoesNotHideARepeatedCall() {
        phone.on["click"] = { noEffect() }
        listOf("Opening it", "Trying again", "Once more").forEach { chat.then(reply(call("click", "selector" to "e1", "visual_reason" to it))) }
        chat.then(partial())
        loop().run()
        assertEquals(listOf(3), noted(3, Regex("has now been sent 3 times")))
    }

    @Test
    fun aCallThatKeepsReturningTheSameGetsNotes() {
        repeat(17) { chat.then(reply(call("read_page"))) }
        chat.then(partial())
        loop().run()
        assertEquals(listOf(3, 5, 8, 16), noted(17, Regex("has returned the same result \\d+ times in a row")))
    }

    // ---- limits ----
    @Test
    fun aStepLimitIsThatManyModelCallsTheLastOneTheReport() {
        chat.then(reply(click("e1")), reply(click("e2")), reply(text = "Tapped two of three."))
        assertEquals(Ending(Ending.Outcome.STOPPED, Ending.STEPS, "Tapped two of three."), loop(limits = RunLimits(steps = 3)).run())
        assertEquals(listOf(false, false, true), chat.requests.map { it.noCalls })
        assertStarts(chat.notes(2).last(), "The step limit for this run has been reached")
    }

    @Test
    fun aReportWrittenAsAClosingCallIsKeptAndOneWithNoTextIsEmpty() {
        chat.then(partial("Two of three", "Out of steps"), reply())
        assertEquals("Two of three\nOut of steps", loop(limits = RunLimits(steps = 1)).run().summary)
        assertEquals(Ending(Ending.Outcome.STOPPED, Ending.STEPS), loop(limits = RunLimits(steps = 1)).run())
    }

    @Test
    fun theTimeLimitEndsTheRunWithAReportAndStartsNoCallAfterIt() {
        phone.on["click"] = { now.addAndGet(50_000); changed() }
        chat.then(reply(click("e1"), click("e2")), reply(text = "One is done."))
        assertEquals(Ending(Ending.Outcome.STOPPED, Ending.TIME, "One is done."), loop(limits = RunLimits(timeMs = 60_000)).run())
        assertEquals(1, phone.frames.size)
        assertEquals(LoopContext.OUT_OF_TIME, chat.answers(1)[1])
    }

    @Test
    fun theTimeOfTheUserIsNotTheRuns() {
        phone.on["click"] = { now.addAndGet(50_000); PhoneAnswer(changed().payload, askedMs = 50_000) }
        chat.then(reply(click("e1"), click("e2")), done())
        assertEquals(Ending.Outcome.SUCCESS, loop(limits = RunLimits(timeMs = 60_000)).run().outcome)
        assertEquals(2, phone.frames.size)
    }

    // ---- the provider ----
    @Test
    fun whatTheProviderRefusesEndsTheRunWithItsReason() {
        mapOf(401 to Ending.KEY, 403 to Ending.KEY, 402 to Ending.CREDIT, 429 to Ending.BUSY, 404 to Ending.MODEL, 500 to Ending.PROVIDER, 0 to Ending.PROVIDER, 400 to Ending.PROVIDER).forEach { (status, reason) ->
            chat.then({ ChatReply.Failed(status, "no") })
            assertEquals("$status", Ending(Ending.Outcome.FAILED, reason), loop().run())
        }
    }

    @Test
    fun aRaisedOutputCapTheProviderRejectsIsTakenBack() {
        chat.then({ said(reply(cutOff = true)) }).then({ ChatReply.Failed(400, "max_tokens is too large") }).then({ said(reply(cutOff = true)) }).then({ said(done()) })
        assertEquals(Ending.Outcome.SUCCESS, loop().run().outcome)
        assertEquals(listOf(4096, 8192, 4096, 4096), chat.requests.map { it.maxTokens })
    }

    @Test
    fun aHistoryTheProviderFindsTooLongIsShortenedOnce() {
        phone.on["mcp:get-page-snapshot"] = { ok("snapshot" to "x".repeat(8_000)) }
        repeat(4) { chat.then(reply(call("get_page_snapshot"))) }
        chat.then({ ChatReply.Failed(400, "maximum context length exceeded") }).then({ said(done()) })
        assertEquals(Ending.Outcome.SUCCESS, loop().run().outcome)
        val sizes = chat.requests.map { LoopHistory.tokens(it.messages) }
        assertTrue("$sizes", sizes[5] < sizes[4] * 0.6)
        assertTrue(chat.requests[5].messages.any { it is Message.User && "to fit the context window" in it.text })
    }

    @Test
    fun repliesWithNothingToActOnAreTrimmedAtTheThirdAndEndTheRunAtTheFifth() {
        repeat(5) { chat.then(reply()) }
        assertEquals(Ending(Ending.Outcome.FAILED, Ending.EMPTY), loop().run())
        assertEquals(5, chat.requests.size)
    }

    // ---- pictures ----
    private val eyes = RunLimits(images = true)

    @Test
    fun aPictureIsSentOnceAndOnlyToAModelThatTakesOne() {
        phone.on["mcp:capture-screenshot"] = { ok("image" to "QUJD", "mimeType" to "image/png") }
        chat.then(reply(call("capture_screenshot")), reply(click("e1")), done())
        loop(limits = eyes).run()
        fun pictures(index: Int) = chat.requests[index].messages.count { it is Message.Result && it.picture != null }
        assertEquals(listOf(0, 1, 0), listOf(0, 1, 2).map(::pictures))
        chat.then(reply(call("capture_screenshot")), done())
        loop().run()
        assertTrue(chat.requests.last().tools.none { it.name == "capture_screenshot" })
        assertStarts(chat.answers(4).single(), "error: unknown tool")
    }

    @Test
    fun aModelThatRejectsPicturesIsAskedAgainWithoutThem() {
        phone.on["mcp:capture-screenshot"] = { ok("image" to "QUJD") }
        chat.then({ said(reply(call("capture_screenshot"))) }).then({ ChatReply.Failed(400, "this model does not support image input") }).then({ said(done()) })
        assertEquals(Ending.Outcome.SUCCESS, loop(limits = eyes).run().outcome)
        assertTrue(chat.requests[2].messages.none { it is Message.Result && it.picture != null })
        assertEquals(LoopContext.NO_IMAGES, chat.notes(2).single())
    }

    // ---- the user while a task works ----
    @Test
    fun aMessageReachesTheModelAfterTheCallsInProgressAndBeforeAnyClosingCall() {
        lateinit var loop: AutopilotLoop
        phone.on["click"] = { assertTrue(loop.steer("Make it twenty")); changed() }
        chat.then(reply(click("e1"), click("e2"), call("complete_task", "summary" to "Done")), done("Twenty minutes"))
        loop = loop()
        assertEquals("Twenty minutes", loop.run().text)
        assertEquals(LoopContext.UNREAD_HOLD, chat.answers(1)[2])
        assertEquals(listOf("Make it twenty", "Make it twenty"), chat.notes(1))
        assertFalse("nothing more is taken once it is over", loop.steer("And louder"))
        assertEquals(emptyList<String>(), loop.takeUnread())
    }

    @Test
    fun aMessageOfAStoppedRunIsHandedBackOnce() {
        lateinit var loop: AutopilotLoop
        phone.on["click"] = { loop.steer("Make it twenty"); loop.stop(); changed() }
        chat.then(reply(click("e1")))
        loop = loop()
        assertEquals(Ending(Ending.Outcome.STOPPED, Ending.STOPPED), loop.run())
        assertEquals(listOf("Make it twenty"), loop.takeUnread())
        assertEquals(emptyList<String>(), loop.takeUnread())
    }

    @Test
    fun aStopEndsAModelCallAndAReplyThatComesWithItIsDropped() {
        lateinit var loop: AutopilotLoop
        chat.then({ loop.stop(); said(reply(click("e1"))) })
        loop = loop()
        assertEquals(Ending.STOPPED, loop.run().reason)
        assertTrue(phone.frames.isEmpty())
    }

    @Test
    fun aTouchPausesTheRunUntilTheUserLetsItGoOn() {
        var paused = true
        phone.on["click"] = { if (paused) refused("paused").also { paused = false } else changed() }
        chat.then(reply(click("e1"), click("e2")), reply(click("e1")), done())
        assertEquals(Ending.Outcome.SUCCESS, loop().run().outcome)
        assertEquals(listOf(LoopContext.PAUSED, LoopContext.SKIPPED), chat.answers(1))
        assertEquals(1, phone.waitedForUser)
        paused = true
        phone.resumes = false
        chat.then(reply(click("e1")))
        assertEquals(Ending(Ending.Outcome.STOPPED, Ending.PAUSED), loop().run())
    }

    @Test
    fun aPasswordFieldTakesOnlyTextTheUserGave() {
        phone.secretRef = "e7"
        fun type(text: String) = reply(call("type_text", "selector" to "e7", "text" to text))
        chat.then(type("hunter2"), type("swordfish"), done())
        loop(task = "Sign in with swordfish").run()
        assertEquals("error: " + LoopContext.SECRET, chat.answers(1).single())
        assertEquals(1, phone.frames.size)
    }

    @Test
    fun anotherAppInFrontIsPointedOut() {
        phone.on["mcp:read-page"] = { ok("text" to "Timers") }
        chat.then({ phone.app = "Phone (com.dialer)"; said(reply(call("read_page"))) }).then({ said(done()) })
        loop().run()
        assertEquals(listOf(LoopContext.moved("Phone (com.dialer)")), chat.notes(1))
    }

    // ---- a sentence that is not over ----
    @Test
    fun aSpokenTaskLooksAroundAtOnceAndAChangeWaitsForTheEndOfTheSentence() {
        chat.then(reply(call("open_tab", "url" to "app://com.clock"), click("e1")), reply(click("e2")), done())
        val loop = loop(task = "Open the clock and", speaking = true, clock = null)
        phone.on["open_tab"] = {
            thread { Thread.sleep(60); assertTrue(loop.heard("Open the clock and start the timer", whole = true)) }
            changed()
        }
        assertEquals(Ending.Outcome.SUCCESS, loop.run().outcome)
        assertTrue("The user is still speaking" in (chat.requests[0].messages.single() as Message.User).text)
        assertEquals("the tap chosen before the end of the sentence never ran", listOf("open_tab", "click"), phone.verbs)
        assertEquals(LoopContext.STEERED_HOLD, chat.answers(1)[1])
        assertEquals(LoopContext.SPOKEN_FINAL + "Open the clock and start the timer", chat.notes(1).single())
        assertEquals("Open the clock and start the timer", loop.task)
    }

    @Test
    fun aReplyWithNoCallWaitsForMoreWordsAndIsNoStep() {
        val loop = loop(task = "Could you please", speaking = true, limits = RunLimits(steps = 3), clock = null)
        chat.then({ thread { Thread.sleep(40); loop.heard("open the", whole = false); loop.heard("camera", whole = false) }; said(reply(text = "Listening")) })
            .then({ loop.heard("Could you please open the camera", whole = true); said(reply(text = "Listening")) })
            .then({ said(reply(click("e1"))) }).then({ said(done()) })
        assertEquals(Ending.Outcome.SUCCESS, loop.run().outcome)
        assertTrue(chat.notes(1).first(), chat.notes(1).first().startsWith(LoopContext.SPOKEN_MORE + "open the"))
        assertEquals(LoopContext.SPOKEN_FINAL + "Could you please open the camera", chat.notes(2).last())
    }

    @Test
    fun wordsThatCameWhileTheModelAnsweredAreReadTogether() {
        lateinit var loop: AutopilotLoop
        chat.then({ loop.heard("the clock", whole = false); loop.heard("app", whole = false); said(reply(call("list_tabs"))) })
            .then({ loop.heard("Open the clock app", whole = true); said(reply(call("list_tabs"))) }).then({ said(done()) })
        loop = loop(task = "Open", speaking = true)
        loop.run()
        assertEquals(listOf(LoopContext.SPOKEN_MORE + "the clock app"), chat.notes(1))
        assertEquals(listOf(LoopContext.SPOKEN_FINAL + "Open the clock app"), chat.notes(2))
    }

    @Test
    fun aSentenceWhoseEndNeverComesCountsAsOver() {
        chat.then(reply(click("e1")), done())
        assertEquals(Ending.Outcome.SUCCESS, loop(speaking = true, limits = RunLimits(speechMs = 80), clock = null).run().outcome)
        assertEquals(listOf("click"), phone.verbs)
    }

    @Test
    fun wordsBeforeTheFirstRequestMakeTheTaskLonger() {
        chat.then(done())
        val loop = loop(task = "Open", speaking = true)
        loop.heard("the clock", whole = false)
        loop.heard("Open the clock please", whole = true)
        loop.run()
        assertStarts((chat.requests[0].messages.single() as Message.User).text, "Task: Open the clock please\n\nApp in front: Clock (com.clock)")
        assertFalse("The user is still speaking" in (chat.requests[0].messages.single() as Message.User).text)
    }

    @Test
    fun aStopEndsTheWaitForTheEndOfASentence() {
        chat.then(reply(click("e1")))
        val loop = loop(speaking = true, clock = null)
        thread { Thread.sleep(60); loop.stop() }
        val from = System.nanoTime()
        assertEquals(Ending.STOPPED, loop.run().reason)
        assertTrue((System.nanoTime() - from) / 1_000_000 < 5_000)
        assertTrue(phone.frames.isEmpty())
    }

    // ---- a talk of several tasks ----
    @Test
    fun aFollowUpCarriesOnFromTheHistory() {
        chat.then(reply(click("e1")), done("Ten minutes"), done("Twenty minutes"))
        val first = loop().apply { run() }
        loop(task = "Make it twenty", earlier = first.history).run()
        val sent = chat.requests[2].messages
        assertEquals(first.history, sent.dropLast(1))
        assertStarts((sent.last() as Message.User).text, "Task: Make it twenty")
        assertNull(chat.requests[2].messages.filterIsInstance<Message.Reply>().firstOrNull { it.calls.isNotEmpty() && sent.none { m -> m is Message.Result && m.callId == it.calls[0].id } })
    }

    @Test
    fun theLogSaysWhereTheTimeWentAndNoWordOfTheTask() {
        chat.then { now.addAndGet(1_200); ChatReply.Said(reply(click("e1"), click("e2")), 5_000, 40, cached = 4_600, reasoned = 12, provider = "Fireworks", tries = 2) }
            .then { now.addAndGet(800); said(done("Bread is on the list")) }
        var taps = 0
        // The second tap asks the owner, who takes four seconds. That time is theirs.
        phone.on["click"] = { if (++taps == 1) { now.addAndGet(650); changed() } else { now.addAndGet(4_300); PhoneAnswer(refused("text_not_found").payload, askedMs = 4_000) } }
        loop(task = "Add bread to my list").run()
        assertEquals(listOf(
            "autopilot begin speaking=false earlier=0",
            "model for=turn ms=1200 tries=2 in=5000 cached=4600 out=40 reasoning=12 calls=2 by=Fireworks",
            "call tool=click outcome=changed ms=650 chars=19",
            "call tool=click outcome=failed code=text_not_found ms=300 chars=${chat.answers(1)[1].length}",
            "model for=turn ms=800 tries=1 in=0 cached=0 out=10 reasoning=0 calls=1 by=unknown",
            "autopilot end=success reason=complete_task steps=2 calls=2 ms=6950 model=2000 phone=950 user=4000",
        ), logged)
        val line = Regex("[a-z]+( [a-z]+)?( [a-z]+=[A-Za-z0-9_-]+)+")
        for (written in logged) assertTrue(written, line.matches(written))
        assertFalse(Regex("bread|list|\\be\\d\\b", RegexOption.IGNORE_CASE).containsMatchIn(logged.joinToString()))
    }

    @Test
    fun aFailedRequestAndTheReportAreInTheLogToo() {
        chat.then { now.addAndGet(90); said(reply(text = "Nothing was done.")) }
        loop(task = "Add bread to my list", limits = RunLimits(steps = 1)).run()
        chat.then { now.addAndGet(700); ChatReply.Failed(503, "Bread is out") }
        loop(task = "Add bread to my list").run()
        assertEquals(listOf(
            "autopilot begin speaking=false earlier=0",
            "model for=report ms=90 tries=1 in=0 cached=0 out=10 reasoning=0 calls=0 by=unknown",
            "autopilot end=stopped reason=steps steps=0 calls=0 ms=90 model=90 phone=0 user=0",
            "autopilot begin speaking=false earlier=0",
            "model for=turn ms=700 status=503",
            "autopilot provider status=503",
            "autopilot end=failed reason=provider steps=0 calls=0 ms=700 model=700 phone=0 user=0",
        ), logged)
    }

    // ---- fewer turns ----
    @Test
    fun theScreenACallOpensCanBeReadInTheSameReply() {
        // The prompt asks for it: a reply for the action and another for the look would be two waits for the model.
        chat.then(reply(call("open_tab", "url" to "app://com.clock"), call("get_page_snapshot")), reply(click("e1")), done("Timer started"))
        assertEquals(Ending.Outcome.SUCCESS, loop().run().outcome)
        assertEquals(listOf("open_tab", "mcp:get-page-snapshot", "click"), phone.verbs)
        assertEquals(listOf("ok · screen changed", "ok\n# Clock\n`e1: button \"Start\"`"), chat.answers(1))
        val rules = LoopContext.SYSTEM.lines().map(String::trim)
        assertTrue(rules.any { it.startsWith("- Every reply takes time") && "make get_page_snapshot the next call of the same reply" in it })
        assertTrue("one Back at a time: three in one reply once left the app", rules.any { it.startsWith("- go_back takes one step back") && "Send it once in a reply" in it })
        for (tool in listOf("get_page_snapshot", "go_back", "open_tab")) assertTrue(tool, appTools.find(tool) != null)
    }

    // ---- what a provider's cache needs ----
    @Test
    fun everyRequestOfATalkBeginsAsTheOneBeforeItByteForByte() {
        // A provider answers quickly from its cache, which holds a request up to the first byte that differs. So what
        // was sent once is sent again unchanged, and only the end grows: within a task, and from one task to the next.
        chat.then(reply(call("get_page_snapshot")), reply(click("e1"), call("read_page")), reply(text = "It is set."), done("Timer started"), reply(click("e1")), done("Twenty minutes"))
        val first = loop().apply { run() }
        loop(task = "Make it twenty", earlier = first.history).run()
        assertEquals(6, chat.requests.size)
        val model = OpenRouterChat(okhttp3.OkHttpClient(), "sk-or-test", "some/model", session = "7f0c1d2e")
        val bodies = chat.requests.map(model::body)
        assertEquals("the tools never change", 1, bodies.map { it.getJSONArray("tools").toString() }.toSet().size)
        assertEquals(1, bodies.map { listOf(it.getString("model"), it.getString("session_id"), it.getJSONObject("provider").toString(), it.getInt("max_tokens")) }.toSet().size)
        val head = bodies[0].getJSONArray("messages").getJSONObject(0)
        assertEquals("system" to LoopContext.SYSTEM, head.getString("role") to head.getString("content"))
        val sent = bodies.map { it.getJSONArray("messages").toString() }
        for (at in 1 until sent.size) {
            assertTrue("request ${at + 1} does not begin as request $at", sent[at].startsWith(sent[at - 1].dropLast(1)))
            assertTrue(sent[at].length > sent[at - 1].length)
        }
    }
}
