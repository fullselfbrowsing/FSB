package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.voice.Working
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The tasks of one talk, with a model that follows a script and a phone that keeps notes. Phase 14. */
class SpokenTasksTest {
    private class Rig(phoneFree: Boolean = true) : TaskPhone, TaskShow {
        val chat = ScriptedChat()
        val phone = ScriptedPhone()
        val did = mutableListOf<String>()
        val shown = mutableListOf<String>()
        val left = mutableListOf<Ending?>()
        /** Work of the tasks, run when a test says so: the voice's thread goes on meanwhile. */
        val work = ArrayDeque<() -> Unit>()
        var free = phoneFree
        var now = 1_000L

        val tasks = SpokenTasks(
            phone = this, show = this,
            loop = { task, speaking, earlier, hands, show ->
                AutopilotLoop(chat, hands, appTools, RunLimits(speechMs = 50), task, speaking, earlier, show)
            },
            aside = { work += it }, post = { it() }, rested = { did += "rested" }, clock = { now },
        )

        override fun take(): PhoneHands? { did += "take"; return phone.takeIf { free } }
        override fun leave(ending: Ending?) { did += "leave"; left += ending }
        override fun letGo() { did += "let go" }
        override fun goOn() { did += "go on" }
        override fun said(text: String) { shown += "said $text" }
        override fun began(at: Long) { shown += "began" }
        override fun step(step: Step) { if (step.acting) shown += step.reason.ifEmpty { step.tool } }
        override fun took(note: String) { shown += "took $note" }
        override fun queued() { shown += "queued" }
        override fun ended(ending: Ending) { shown += "ended ${ending.outcome} ${ending.text.ifEmpty { ending.reason }}" }
        override fun dropped() { shown += "dropped" }
        override fun stopped() { shown += "stopped" }

        fun run() { while (work.isNotEmpty()) work.removeFirst()() }
        fun asked(index: Int) = chat.requests[index].messages.filterIsInstance<Message.User>().map { it.text }
    }

    @Test
    fun aSentenceIsATaskAndTheNextOneKnowsWhatItDid() {
        val w = Rig()
        w.chat.then(done("It is 7 in the morning. Shall I set an alarm?"))
        w.tasks.say("What time is it in Tokyo", later = false, note = "")
        assertEquals(Working(true, "What time is it in Tokyo"), w.tasks.now())
        w.run()
        assertEquals(listOf("began", "ended SUCCESS It is 7 in the morning. Shall I set an alarm?"), w.shown)
        assertEquals(listOf("go on", "take", "leave", "rested"), w.did)
        assertEquals("the answer of FSB asked something", Working(false, "", "What time is it in Tokyo", "It is 7 in the morning. Shall I set an alarm?", true), w.tasks.now())
        w.chat.then(done())
        w.tasks.say("Yes please", later = false, note = "")
        w.run()
        val seen = w.asked(1)
        assertTrue(seen.toString(), seen.first().contains("What time is it in Tokyo") && seen.last().contains("Yes please"))
        assertFalse(w.tasks.now().asked)
    }

    @Test
    fun theFirstWordsStartItAndTheWholeSentenceIsTheTask() {
        val w = Rig()
        w.chat.then(done())
        assertTrue(w.tasks.begin("set a timer"))
        assertFalse("one at a time", w.tasks.begin("set another one"))
        assertTrue(w.tasks.more("for ten"))
        assertTrue(w.tasks.whole("Set a timer for ten minutes."))
        assertEquals("Set a timer for ten minutes.", w.tasks.now().task)
        assertFalse("it takes no more of a sentence that is over", w.tasks.more("please"))
        w.run()
        assertTrue(w.asked(0).single().startsWith("Task: Set a timer for ten minutes."))
    }

    @Test
    fun wordsThatWereNotMeantForItLeaveNoTrace() {
        val w = Rig()
        w.chat.then(done("The first."))
        w.tasks.say("Open the clock", later = false, note = "")
        w.run()
        w.tasks.begin("no I told")
        w.tasks.drop()
        w.run()
        assertEquals("dropped", w.shown.last())
        assertEquals("the phone hears of no result", listOf(true, false), w.left.map { it != null })
        assertEquals("Open the clock", w.tasks.now().last)
        w.chat.then(done())
        w.tasks.say("And now a timer", later = false, note = "")
        w.run()
        assertFalse(w.asked(1).any { "no I told" in it })
        assertTrue(w.asked(1).any { "Open the clock" in it })
    }

    @Test
    fun aChangeGoesToTheTaskAtWorkAndWhatComesNextWaitsForIt() {
        val w = Rig()
        w.tasks.say("Set a timer for ten minutes", later = false, note = "")
        w.tasks.say("Actually make it twenty", later = false, note = "20 minutes")
        w.tasks.say("Then open the camera", later = true, note = "")
        assertEquals(listOf("began", "took 20 minutes", "queued"), w.shown)
        w.chat.then(done(), done())
        w.run()
        assertTrue(w.asked(0).any { "Actually make it twenty" in it })
        assertTrue(w.asked(1).last().startsWith("Task: Then open the camera"))
        assertEquals("nothing rests before the last one", 1, w.did.count { it == "rested" })
    }

    @Test
    fun whatWaitsRunsOnlyAfterATaskThatIsDone() {
        val w = Rig()
        w.chat.then(failed("There is no form here."))
        w.tasks.say("Fill in the form", later = false, note = "")
        w.tasks.say("then submit it", later = true, note = "")
        w.run()
        assertEquals("ended FAILED There is no form here.", w.shown.last())
        assertEquals(1, w.chat.requests.size)
        assertFalse(w.tasks.busy)
    }

    @Test
    fun wordsATaskNoLongerTookAreTheNextTask() {
        val w = Rig()
        w.chat.then { // the claim is taken, and the user speaks before anybody hears of the end
            said(done())
        }
        w.tasks.say("Set a timer", later = false, note = "")
        val work = w.work.removeFirst()
        val posted = mutableListOf<() -> Unit>()
        val late = SpokenTasks(w, w, { task, speaking, earlier, hands, show -> AutopilotLoop(w.chat, hands, appTools, RunLimits(), task, speaking, earlier, show) },
            aside = { it() }, post = { posted += it }, clock = { w.now })
        late.say("Set a timer", later = false, note = "")
        late.say("Make it twenty", later = false, note = "")
        assertEquals("took ", w.shown.last())
        w.chat.then(done())
        while (posted.isNotEmpty()) posted.removeAt(0)()
        assertTrue(w.asked(1).last().startsWith("Task: Make it twenty"))
        assertFalse(late.busy)
        work.hashCode()
    }

    @Test
    fun aStopEndsItAtOnceAndNothingFollows() {
        val w = Rig()
        w.tasks.say("Set a timer", later = false, note = "")
        w.tasks.say("then the lights", later = true, note = "")
        w.tasks.stop()
        assertFalse(w.tasks.now().running)
        assertEquals("stopped", w.shown.last())
        assertTrue("an open question on the phone goes too", "let go" in w.did)
        w.run()
        assertEquals(Ending.STOPPED, w.left.single()?.reason)
        assertEquals("shown once", 1, w.shown.count { it.startsWith("stopped") || it.startsWith("ended") })
        assertEquals("rested", w.did.last())
        assertEquals("a stopped task has no answer", "", w.tasks.now().last)
    }

    @Test
    fun aPhoneThatCannotBeHadEndsTheTask() {
        val w = Rig(phoneFree = false)
        w.tasks.say("Set a timer", later = false, note = "")
        w.run()
        assertEquals("ended FAILED ${Ending.PHONE}", w.shown.last())
        assertTrue("nothing to leave", w.left.isEmpty())
        assertTrue(w.chat.requests.isEmpty())
    }

    @Test
    fun aFailureOfTheProviderIsNotTriedAgainWithTheNextWords() {
        val w = Rig()
        w.chat.then { ChatReply.Failed(402, "no credit") }
        w.tasks.say("Set a timer", later = false, note = "")
        w.tasks.say("and the lights", later = true, note = "")
        w.run()
        assertEquals("ended FAILED ${Ending.CREDIT}", w.shown.last())
        assertEquals(1, w.chat.requests.size)
    }
}
