package com.fullselfbrowsing.phone.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What a spoken sentence does, with a task, a model and a clock that only keep notes. The scenarios are FSB's own
 * (`tests/voice-session.test.js`, continuous mode).
 */
class VoiceSessionTest {
    private class Rig {
        val did = mutableListOf<String>()
        val said = mutableListOf<String>()
        val asks = mutableListOf<Pair<String, String>>()
        /** The model's next answers. With none it never answers. */
        val answers = ArrayDeque<String?>()
        val waiting = mutableListOf<(String?) -> Unit>()
        val timers = mutableListOf<Pair<Long, () -> Unit>>()
        val logs = mutableListOf<String>()
        val settled = mutableListOf<Pair<Int, Boolean>>()
        var ended: Pair<String, String?>? = null
        var working: String? = null
        var last = ""
        var reply = ""
        var starts = true
        var takes = true
        var loud = false
        var at = 0L

        val session = VoiceSession(
            work = object : SpokenWork {
                override fun now() = Working(working != null, working.orEmpty(), last, reply, reply.endsWith("?"))
                override fun said(text: String) { said += text }
                override fun begin(text: String): Boolean { did += "begin $text"; if (starts) working = text; return starts }
                override fun more(text: String): Boolean { did += "more $text"; return takes }
                override fun whole(text: String): Boolean { did += "whole $text"; return takes }
                override fun drop() { did += "drop"; working = null }
                override fun stop() { did += "stop"; working = null }
                override fun say(text: String, later: Boolean, note: String) {
                    did += "say $text" + (if (later) " later" else "") + (if (note.isEmpty()) "" else " ($note)")
                    working = working ?: text
                }
            },
            asker = { system, text, done ->
                asks += system to text
                if (answers.isEmpty()) waiting += done else done(answers.removeFirst())
                Pending { waiting -= done }
            },
            later = { ms, work -> (ms to work).let { timer -> timers += timer; Pending { timers -= timer } } },
            playing = { loud },
            clock = { at },
            log = { logs += it },
            settled = { sentence, ignored -> settled += sentence.n to ignored },
            ended = { why, reason -> ended = why to reason },
        )

        fun begin(n: Int, text: String = "") { session.heard(Heard.Speech(true, n)); if (text.isNotEmpty()) words(n, text) }
        fun words(n: Int, text: String) = session.heard(Heard.Words(n, text, SpeechText.words(text).size))
        fun end(n: Int, text: String, failed: String? = null, sound: Sound = SOUND, stopOnly: Boolean = false) {
            session.heard(Heard.Speech(false, n))
            session.heard(Heard.Final(n, text, failed, sound, stopOnly))
        }
        fun end(n: Int, text: String, answer: String?) { answers += answer; end(n, text) }
        fun ring() = timers.toList().forEach { timers -= it; it.second() }
    }

    @Test
    fun `three agreed words start the task, the next ones follow, and the whole sentence ends it`() {
        val w = Rig()
        w.begin(1, "go to")
        assertEquals("two words are too few", emptyList<String>() to listOf("go to"), w.did to w.said)
        w.words(1, "go to the")
        w.words(1, "go to the shop and find")
        assertEquals(listOf("begin go to the", "more shop and find"), w.did)
        w.end(1, "Go to the shop and find a kettle.", "task")
        assertEquals(listOf("whole Go to the shop and find a kettle."), w.did.drop(2))
        assertEquals("then the pill is the task's again", listOf("Go to the shop and find a kettle.", ""), w.said.takeLast(2))
        val (_, text) = w.asks.single()
        assertTrue(text, text.startsWith("No task yet.") && text.endsWith("Heard: Go to the shop and find a kettle."))
        assertEquals("nobody waits any more", 0, w.timers.size)
    }

    @Test
    fun `a short sentence starts its task when it is over`() {
        val w = Rig()
        w.begin(1, "open youtube")
        w.end(1, "Open YouTube.", "task")
        assertEquals(listOf("say Open YouTube."), w.did)
    }

    @Test
    fun `no task starts early while the phone plays sound, or while one works`() {
        val w = Rig()
        w.loud = true
        w.begin(1, "buy the new phone")
        w.end(1, "Buy the new phone today.", "ignore")
        assertEquals("a video is not the user", listOf<String>(), w.did)
        assertTrue("the log says that it was heard over sound", " playing=true " in w.logs.single())
        w.loud = false
        w.begin(2, "open the news")
        w.end(2, "Open the news.", "task")
        w.did.clear()
        w.begin(3, "only the sports part")
        assertEquals("the words show, and nothing else happens", emptyList<String>() to "only the sports part", w.did to w.said.last())
    }

    @Test
    fun `while a task works, each answer does what it says`() {
        val cases = listOf("steer: Only stovetop kettles" to listOf("say x (Only stovetop kettles)"), "task" to listOf("say x"), "next" to listOf("say x later"),
            "stop" to listOf("stop"), "ignore" to emptyList(), "bye" to emptyList())
        for ((answer, does) in cases) {
            val w = Rig()
            w.working = "Find a kettle"
            w.begin(1, "x")
            w.end(1, "x", answer)
            assertEquals(answer, does, w.did)
            val (system, text) = w.asks.single()
            assertTrue("the model knows the task", text.startsWith("The task at work: Find a kettle\n"))
            assertTrue("- steer:" in system && "- task:" !in system)
            assertEquals("$answer: only goodbye closes the microphone", if (answer == "bye") VoiceSession.BYE to null else null, w.ended)
            if (answer == "bye") assertEquals("and the task goes on", "Find a kettle", w.working)
        }
    }

    @Test
    fun `a task that began on words not meant for FSB ends without a trace`() {
        for (answer in listOf("ignore", "stop", "bye")) {
            val w = Rig()
            w.last = "Find a kettle"
            w.begin(1, "so I told her")
            w.end(1, "So I told her to call me.", answer)
            assertEquals(answer, listOf("begin so I told her", "drop"), w.did)
            assertTrue(w.asks[0].second.startsWith("The last task, now ended: Find a kettle\n") && "- task:" in w.asks[0].first)
            assertEquals(answer == "bye", w.ended != null)
        }
        val w = Rig()
        w.begin(1, "open the news")
        w.end(1, "")
        assertEquals("a transcript that was no speech needs no question", listOf("drop") to 0, w.did.drop(1) to w.asks.size)
    }

    @Test
    fun `okay and thank you start nothing, steer nothing and are asked about nowhere`() {
        val w = Rig()
        w.last = "Find a kettle"
        w.reply = "It costs 12 euros."
        listOf("Okay.", "Thank you very much.", "Alright, thank you very well.", "はい", "Wow.").forEachIndexed { i, text ->
            w.begin(i + 1, text)
            w.end(i + 1, text)
        }
        w.working = "Find a kettle"
        w.begin(9)
        w.end(9, "Yes, okay.")
        assertEquals(emptyList<String>() to 0, w.did to w.asks.size)
        assertTrue(w.session.active)
        w.working = null
        w.begin(10)
        w.end(10, "Thank you, now open YouTube.", "task")
        assertEquals("a request after the thanks is a task", listOf("say Thank you, now open YouTube."), w.did)
        assertTrue("and the sorter is told so", "also in a whole sentence" in w.asks[0].first && "Thanks with a request after them are a task" in w.asks[0].first)
    }

    @Test
    fun `an answer that asks something can be answered with yes`() {
        val w = Rig()
        w.last = "Book a table"
        w.reply = "There is one at 7 and one at 9. Do you want the one at 7?"
        w.begin(1)
        w.end(1, "Yes.", "task")
        assertEquals(listOf("say Yes."), w.did)
        val text = w.asks[0].second
        assertTrue(text, text.startsWith("The last task, now ended: Book a table\nHow the answer of FSB to it ended: There is one at 7") && text.endsWith("\n\nHeard: Yes."))
        w.begin(2)
        w.end(2, "Yes.")
        assertEquals("a task at work asks nothing", 1 to 1, w.asks.size to w.did.size)
    }

    @Test
    fun `no task starts early on what may be one of Whisper's lines`() {
        val w = Rig()
        w.begin(1, "thank you very much")
        w.begin(2, "I'm going to")
        assertEquals(emptyList<String>(), w.did)
        w.words(2, "I'm going to need a")
        assertEquals("the next word shows that it is none", listOf("begin I'm going to need a"), w.did)
    }

    @Test
    fun `the log says what became of each sentence, and holds no word of it`() {
        val w = Rig()
        w.session.heard(Heard.Noise(3, 2000, 12, 0.7, -60))
        w.begin(1); w.end(1, "Find a kettle.", "task: kettle")
        w.begin(2); w.end(2, "Only the red kettle.", "steer: red kettle")
        w.begin(3); w.end(3, "Okay.")
        w.begin(4); w.end(4, "", sound = SOUND.copy(dropped = "stock"))
        w.begin(5); w.end(5, "Kettles.", null as String?)
        w.ring()
        w.begin(6); w.end(6, "", failed = "timeout")
        assertEquals("noise count=3 ms=2000 peak=12 rough=0.7 room=-60", w.logs[0])
        assertEquals(listOf("became=task by=model", "became=steer by=model", "became=ignore by=rule", "became=ignore by=rule", "became=steer by=default",
            "became=ignore by=rule"), w.logs.drop(1).map { it.substring(it.indexOf("became=")) })
        assertTrue("dropped=stock" in w.logs[4] && "failed=timeout" in w.logs[6])
        assertFalse(w.logs.toString(), Regex("kettle|okay|red ", RegexOption.IGNORE_CASE).containsMatchIn(w.logs.toString()))
    }

    @Test
    fun `the log says how long the words and the sorting of a sentence took`() {
        val w = Rig()
        w.begin(1); w.end(1, "Find a kettle.", sound = SOUND.copy(writtenMs = 412))
        w.at += 655
        w.waiting.single()("task: kettle")
        assertTrue(w.logs.single(), w.logs.single().endsWith(" failed=null written=412 sorted=655 became=task by=model"))
        // A rule needs no model, and nobody in time is the whole wait.
        w.working = null
        w.begin(2); w.end(2, "Okay.", sound = SOUND.copy(writtenMs = 300))
        assertTrue(w.logs[1], w.logs[1].endsWith(" written=300 sorted=0 became=ignore by=rule"))
        w.begin(3); w.end(3, "Kettles.")
        w.at += VoiceSession.SORT_MS
        w.ring()
        assertTrue(w.logs[2], w.logs[2].endsWith(" written=0 sorted=2500 became=task by=default"))
    }

    @Test
    fun `stop with nothing at work does nothing`() {
        val w = Rig()
        w.begin(1, "never mind")
        w.end(1, "Never mind.", "stop")
        assertEquals(emptyList<String>(), w.did)
        assertTrue(w.session.active)
    }

    @Test
    fun `a late, failed or strange answer counts as a task or a steer`() {
        for (answer in listOf(null, "I think the user wants a kettle.", "")) {
            val w = Rig()
            w.begin(1)
            w.end(1, "Kettles.", answer)
            w.begin(2)
            w.end(2, "Red ones.", answer)
            assertEquals(answer, listOf("say Kettles.", "say Red ones."), w.did)
        }
        val late = Rig()
        late.begin(1)
        late.end(1, "Kettles.")
        assertEquals(emptyList<String>(), late.did)
        assertEquals(listOf(VoiceSession.SORT_MS), late.timers.map { it.first })
        late.ring()
        assertEquals(listOf("say Kettles."), late.did)
        assertEquals("the question is given up", 0, late.waiting.size)
    }

    @Test
    fun `a task that is gone, or never began, does not take its sentence with it`() {
        val gone = Rig()
        gone.begin(1, "open the shop")
        gone.takes = false
        gone.end(1, "Open the shop and buy it.", "task")
        assertEquals(listOf("whole Open the shop and buy it.", "say Open the shop and buy it."), gone.did.drop(1))
        val never = Rig()
        never.starts = false
        never.begin(1, "open the shop")
        never.words(1, "open the shop and buy")
        never.end(1, "Open the shop and buy it.", "task")
        assertEquals("one try a sentence", listOf("begin open the shop", "say Open the shop and buy it."), never.did)
    }

    @Test
    fun `sentences are sorted in order, and the next one waits with its early start`() {
        val w = Rig()
        w.begin(1)
        w.end(1, "Kettles.")
        w.begin(2, "and then the toasters")
        assertEquals("nobody knows yet whether the first is a task", emptyList<String>(), w.did)
        w.ring()
        assertEquals(listOf("say Kettles.") to "and then the toasters", w.did to w.said.last())
        val noise = Rig()
        noise.begin(1)
        noise.end(1, "So I told her.")
        noise.begin(2, "open the news")
        assertEquals(emptyList<String>(), noise.did)
        noise.waiting.single()("ignore")
        assertEquals("the first was nothing, so the second starts at once", listOf("begin open the news"), noise.did)
    }

    @Test
    fun `Stop takes what is being said with it, and what is not sorted yet`() {
        val w = Rig()
        w.begin(1, "open the shop")
        w.session.stop()
        w.words(1, "open the shop and buy")
        w.end(1, "Open the shop and buy it.", "task")
        assertEquals(listOf("begin open the shop") to 0, w.did to w.asks.size)
        assertNull("it was asked for", w.ended)
        val sorted = Rig()
        sorted.working = "Find a kettle"
        sorted.begin(1)
        sorted.end(1, "Red ones.")
        sorted.session.stop()
        assertEquals("nobody is asked or waited for any more", 0 to 0, sorted.timers.size to sorted.waiting.size)
        assertEquals(emptyList<String>(), sorted.did)
    }

    @Test
    fun `five quiet minutes with nothing at work end it`() {
        val w = Rig()
        w.working = "Find a kettle"
        w.session.heard(Heard.Idle)
        assertNull("a task that works may need a word", w.ended)
        w.working = null
        w.session.heard(Heard.Idle)
        assertEquals(VoiceSession.IDLE to null, w.ended)
    }

    @Test
    fun `an end nobody asked for says why, and leaves the task what was heard of its own sentence`() {
        val w = Rig()
        w.begin(1, "open the news")
        w.words(1, "open the news and read")
        w.session.heard(Heard.Closed("refused", "billing"))
        assertEquals("refused" to "billing", w.ended)
        assertEquals("whole open the news and read", w.did.last())
        val failing = Rig()
        failing.begin(1, "open the news")
        failing.end(1, "", failed = "network")
        failing.session.heard(Heard.Closed("failing", "network"))
        assertNull("the last sentence still gets its place", failing.ended)
        failing.ring()
        assertEquals("a transcript that failed leaves the words so far", listOf("whole open the news"), failing.did.drop(1))
        assertEquals("failing" to "network", failing.ended)
        val next = Rig()
        next.begin(1, "open the first kettle")
        next.words(1, "open the first kettle you find")
        next.session.heard(Heard.Speech(false, 1))
        next.begin(2, "my phone is") // the first sentence is still being written down
        next.session.heard(Heard.Closed("failing", "network"))
        assertEquals("the next sentence's words are not its", "whole open the first kettle you find", next.did.last())
    }

    @Test
    fun `what the model says about a sentence is read`() {
        fun read(line: String, working: Boolean) = VoiceSession.read(line, working)?.let { it.what to it.note }
        assertEquals("steer" to "only red ones.", read("steer: only red ones.", true))
        assertEquals("steer" to "solo los rojos", read("**Steer:** \"solo los rojos\"", true))
        assertEquals("stop" to "", read("- stop", true))
        assertEquals("bye" to "", read("Bye.", false))
        assertEquals("next" to "", read("next: book a table", true))
        assertEquals("task" to "", read("steer: x", false))
        assertNull(read("I think so", true))
    }

    private companion object {
        val SOUND = Sound(900, 400, 300, 30, -60, 0.01, -0.2, "english")
    }

    // ---- the voice lock (issue 250) ----

    @Test
    fun `a sentence that may be somebody else's can stop the task and do nothing else`() {
        val answers = listOf("stop", "steer: Only red ones", "task", "next", "bye", "ignore", "", "I think it is a task", null)
        for (answer in answers) {
            val w = Rig()
            w.working = "Find a kettle"
            w.begin(1)
            w.answers += answer
            w.end(1, "Stop.", stopOnly = true)
            assertEquals(answer, if (answer == "stop") listOf("stop") else emptyList(), w.did)
            assertNull("$answer: it does not end the talk either", w.ended)
            assertEquals("its words are not shown", listOf(""), w.said.distinct())
            assertTrue(w.logs.single(), w.logs.single().contains(if (answer == "stop") "became=stop" else "became=ignore"))
        }
    }

    @Test
    fun `no answer in time is no stop`() {
        val w = Rig()
        w.working = "Find a kettle"
        w.begin(1)
        w.end(1, "Kettles.", stopOnly = true)
        w.ring()
        assertEquals(emptyList<String>(), w.did)
        w.begin(2)
        w.end(2, "Red ones.")
        w.ring()
        assertEquals("the user's own still counts", listOf("say Red ones."), w.did)
    }

    @Test
    fun `with no task at work nobody is asked what it was`() {
        val w = Rig()
        w.begin(1)
        w.end(1, "Kettles.", stopOnly = true)
        assertEquals(0 to emptyList<String>(), w.asks.size to w.did)
        assertTrue(w.logs.single(), w.logs.single().endsWith("became=ignore by=rule"))
    }

    @Test
    fun `such a word can stop the task that the sentence before it is only becoming`() {
        val w = Rig()
        w.begin(1)
        assertFalse(w.session.sortingNow)
        w.end(1, "Open YouTube.")
        assertTrue("so the lock lets a short word through", w.session.sortingNow)
        w.answers += "stop"
        w.begin(2)
        w.end(2, "Stop.", stopOnly = true)
        w.waiting.single()("task")
        assertEquals(listOf("say Open YouTube.", "stop"), w.did)
        assertFalse(w.session.sortingNow)
        w.begin(3)
        w.end(3, "What a day.")
        w.begin(4)
        w.end(4, "Stop.", stopOnly = true)
        w.waiting.single()("ignore")
        assertEquals("with no task after all it is ignored", 2, w.did.size)
    }

    @Test
    fun `a task that began on the first words of such a sentence is dropped`() {
        val w = Rig()
        w.begin(1, "open the shop")
        w.end(1, "Open the shop.", stopOnly = true)
        assertEquals(listOf("begin open the shop", "drop"), w.did)
    }

    @Test
    fun `an ignored sentence leaves nothing behind but a line in the log`() {
        val w = Rig()
        w.begin(1)
        w.end(1, "", sound = SOUND.copy(dropped = VoiceHost.OTHER_VOICE, verdict = Verdict(Heed.OTHER, 0.1234, emptyList())))
        assertEquals(emptyList<String>() to 0, w.did to w.asks.size)
        assertTrue(w.logs.single(), " dropped=other_voice lock=other score=0.12 kept=0 failed=null " in w.logs.single())
        w.begin(2)
        w.end(2, "Kettles.", sound = SOUND.copy(verdict = Verdict(Heed.LEARNING, null, null)))
        w.ring()
        assertTrue(w.logs[1], " dropped=null lock=learning score=null failed=null " in w.logs[1])
        w.begin(3)
        w.end(3, "Okay.", sound = SOUND.copy(verdict = Verdict(Heed.HEARD, 0.5, listOf(0..15_999), 1_100)))
        assertTrue(w.logs[2], " lock=heard score=0.5 known=1100 kept=1000 failed=null " in w.logs[2])
    }

    /** The television goes on while the user's command is being sorted. */
    @Test
    fun `an ignored sentence does not take the user's words from the pill`() {
        val w = Rig()
        w.end(1, "Open the camera.")
        w.begin(2)
        w.end(2, "")
        assertEquals("Open the camera.", w.said.last())
        w.end(3, "Kettles.", stopOnly = true)
        assertEquals("nor does a word that may be a stranger's", "Open the camera.", w.said.last())
        w.end(4, "And take a picture.")
        w.waiting.first()("task")
        assertEquals("the next one is still being sorted", "And take a picture.", w.said.last())
        w.begin(5, "no wait")
        w.end(6, "")
        assertEquals("and what is being said shows once those are", "And take a picture.", w.said.last())
        repeat(2) { w.ring() } // for the third, and then for the fourth
        assertEquals("no wait", w.said.last())
        w.end(7, "")
        assertEquals("no wait", w.said.last())
        w.end(5, "No wait.", "ignore")
        assertEquals("", w.said.last())
    }

    @Test
    fun `words that came to nothing go from the pill`() {
        val w = Rig()
        w.begin(1, "kettles")
        w.end(1, "")
        assertEquals("", w.said.last())
        w.begin(2, "stop it")
        w.end(2, "Stop it.", stopOnly = true)
        assertEquals("", w.said.last())
    }

    /** The lock takes back what an ignored sentence taught it. */
    @Test
    fun `the lock hears which sentences came to nothing`() {
        val w = Rig()
        var n = 0
        for ((answer, ignored) in listOf("task" to false, "ignore" to true, "stop" to false, "bye" to false)) {
            n += 1
            w.working = null
            w.begin(n)
            w.end(n, "Kettles.", answer)
            assertEquals(answer, n to ignored, w.settled.last())
        }
        val busy = Rig()
        for ((answer, ignored) in listOf("steer: red" to false, "next" to false, "ignore" to true, "stop" to false)) {
            n += 1
            busy.working = "Find a kettle"
            busy.begin(n)
            busy.end(n, "Kettles.", answer)
            assertEquals(answer, n to ignored, busy.settled.last())
        }
        // On a slow line nobody says what it was. That is no reason to forget who spoke.
        busy.begin(98)
        busy.end(98, "Kettles.")
        busy.ring()
        assertEquals(98 to false, busy.settled.last())
        busy.begin(99)
        busy.end(99, "Okay.")
        assertEquals(99 to true, busy.settled.last())
        // A noise that passed for a voice until nobody found a word in it.
        busy.begin(100)
        busy.end(100, "")
        assertEquals(100 to true, busy.settled.last())
        busy.begin(101)
        busy.end(101, "", failed = "network")
        assertEquals("nor could anybody say that it was one", 101 to true, busy.settled.last())
    }
}
