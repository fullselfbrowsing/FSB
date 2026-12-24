package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.voice.SpokenWork
import com.fullselfbrowsing.phone.voice.Working

/** The phone, as the tasks of one talk take it in turn. [take] and [leave] come on the thread of the task. */
internal interface TaskPhone {
    /** The hands for one task, or null when the phone cannot be had. */
    fun take(): PhoneHands?
    /** The task is over, and how, or null for one that counts as never begun. The next one may take the phone. */
    fun leave(ending: Ending?)
    /** Lets go of what a stopped task still waits for: an approval, a gesture. */
    fun letGo()
    /** The user's words go before an earlier touch of theirs, which paused FSB. */
    fun goOn()
}

/** What the user is shown of the tasks. */
internal interface TaskShow {
    fun said(text: String)
    fun began(at: Long)
    fun step(step: Step)
    /** FSB heard a change to the task at work, and [note] says which. */
    fun took(note: String)
    /** FSB heard something to do after the task at work. */
    fun queued()
    fun ended(ending: Ending)
    /** The task ended as if it had never begun. */
    fun dropped()
    fun stopped()
}

/**
 * The tasks of one talk: the one at work, what it is told while it works, and what comes after it. One works at a time,
 * and each knows what the ones before it did, for as long as voice is on.
 *
 * Everything here runs on the voice's thread but the tasks themselves, which [aside] runs one after another.
 *
 * The rules are those of FSB's extension (`extension/utils/heads-up-controller.js`), with one difference: there is no
 * text box here to give unread words back to, so words that a task no longer took become a task of their own.
 */
internal class SpokenTasks(
    private val phone: TaskPhone,
    private val show: TaskShow,
    private val loop: (task: String, speaking: Boolean, earlier: List<Message>, hands: PhoneHands, show: (Step) -> Unit) -> AutopilotLoop,
    /** Runs a task's work away from the voice's thread, after the one before it. */
    private val aside: (() -> Unit) -> Unit,
    /** Back on the voice's thread. */
    private val post: (() -> Unit) -> Unit,
    /** No task is at work any more, and none follows. */
    private val rested: () -> Unit = {},
    private val clock: () -> Long,
) : SpokenWork {
    private class Run(var task: String, var open: Boolean) {
        lateinit var loop: AutopilotLoop
        /** The words it began on were not meant for FSB. */
        var dropped = false
    }

    private var run: Run? = null
    private var newest: Run? = null
    private var history: List<Message> = emptyList()
    private var lastTask = ""
    private var lastAnswer = ""
    /** Said for the task at work, which was already closing. */
    private val missed = mutableListOf<String>()
    /** Said for after it. */
    private val next = mutableListOf<String>()

    val busy: Boolean get() = run != null

    override fun now(): Working =
        Working(run != null, run?.task.orEmpty(), lastTask, lastAnswer.takeLast(END_CHARS), QUESTION.containsMatchIn(lastAnswer))

    override fun said(text: String) = show.said(text)

    override fun begin(text: String): Boolean = run == null && start(text, open = true)

    override fun more(text: String): Boolean = run?.takeIf { it.open }?.loop?.heard(text, whole = false) == true

    override fun whole(text: String): Boolean {
        val mine = run?.takeIf { it.open } ?: return false
        if (!mine.loop.heard(text, whole = true)) return false
        mine.open = false
        mine.task = text
        phone.goOn()
        return true
    }

    override fun drop() {
        val mine = run?.takeIf { it.open } ?: return
        mine.dropped = true
        end(mine)
        show.dropped()
    }

    override fun stop() {
        val mine = run ?: return
        missed.clear()
        next.clear()
        end(mine)
        show.stopped()
    }

    override fun say(text: String, later: Boolean, note: String) {
        val mine = run
        when {
            mine == null -> start(text, open = false)
            later -> {
                next += text
                show.queued()
            }
            else -> {
                if (mine.loop.steer(text)) phone.goOn() else missed += text
                show.took(note)
            }
        }
    }

    private fun end(mine: Run) {
        run = null
        mine.loop.stop()
        phone.letGo()
    }

    private fun start(text: String, open: Boolean): Boolean {
        val mine = Run(text.trim(), open)
        val hands = Hands()
        mine.loop = loop(mine.task, open, history, hands) { step -> post { if (run === mine) show.step(step) } }
        run = mine
        newest = mine
        phone.goOn()
        show.began(clock())
        aside {
            val taken = phone.take()
            val ending = if (taken == null) Ending(Ending.Outcome.FAILED, Ending.PHONE) else {
                hands.real = taken
                mine.loop.run()
            }
            if (taken != null) phone.leave(ending.takeUnless { mine.dropped })
            post { ended(mine, ending) }
        }
        return true
    }

    private fun ended(mine: Run, ending: Ending) {
        // One that was dropped leaves nothing behind. One that a newer task overtook has nothing to add either.
        if (!mine.dropped && mine === newest) history = mine.loop.history
        if (run !== mine) { // stopped, which was shown when it was
            if (run == null) rested()
            return
        }
        run = null
        lastTask = mine.task
        lastAnswer = ending.text
        show.ended(ending)
        val unread = mine.loop.takeUnread() + missed
        missed.clear()
        // Only a finished task is followed by the next one, which may build on it: "then submit it" must not run on a form
        // left half filled in.
        val follows = when {
            ending.reason in Ending.PROVIDERS || ending.reason == Ending.PHONE -> emptyList()
            ending.outcome == Ending.Outcome.SUCCESS -> unread + next
            else -> unread
        }
        next.clear()
        if (follows.isEmpty()) rested() else start(follows.joinToString("\n"), open = false)
    }

    /** The phone's hands, known only once the phone is this task's. */
    private class Hands : PhoneHands {
        @Volatile var real: PhoneHands? = null
        override fun front() = real?.front().orEmpty()
        override fun send(id: String, frame: String, timeoutMs: Long, halt: Halt) = real?.send(id, frame, timeoutMs, halt) ?: PhoneAnswer(null)
        override fun secret(ref: String?) = real?.secret(ref) ?: true
        override fun resumed(halt: Halt) = real?.resumed(halt) ?: false
    }

    private companion object {
        /** Of an answer, for what sorts the next sentence. */
        const val END_CHARS = 300
        val QUESTION = Regex("[?？؟][\\s\"'”’»)\\]*_]*$")
    }
}
