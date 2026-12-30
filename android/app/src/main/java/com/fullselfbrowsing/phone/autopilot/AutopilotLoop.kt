package com.fullselfbrowsing.phone.autopilot

import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.max
import kotlin.math.min
import org.json.JSONObject

/** The phone as a run needs it. Every call blocks, and none outlasts the halt. */
internal interface PhoneHands {
    /** The app in front, as its name and package. Empty when it may not be named. */
    fun front(): String
    /** Sends [frame], whose id is [id], and waits up to [timeoutMs] for its answer, not counting the user's time over a question. */
    fun send(id: String, frame: String, timeoutMs: Long, halt: Halt): PhoneAnswer
    /** Whether text typed into [ref], or into the focused field without one, is a secret of the user's. */
    fun secret(ref: String?): Boolean
    /** The user touched the phone: waits until they let FSB go on. False when they did not. */
    fun resumed(halt: Halt): Boolean
}

/** What bounds a run. */
internal data class RunLimits(
    val windowTokens: Int = 128_000,
    /** The model takes pictures. */
    val images: Boolean = false,
    val steps: Int = 100,
    val timeMs: Long = 600_000,
    /** Held back of [timeMs] for the model's closing report. */
    val reportMs: Long = 45_000,
    val outputTokens: Int = 4096,
    val outputTokensMax: Int = 16_384,
    val callMs: Long = 120_000,
    val summaryMs: Long = 60_000,
    /** A sentence counts as over when nothing was heard of it for this long. */
    val speechMs: Long = 30_000,
)

/** What the pill shows of a run: the model is choosing, or a call runs, with the model's words for it. */
internal data class Step(val acting: Boolean, val tool: String = "", val reason: String = "")

/**
 * One task: ask the model, run its calls one at a time, send back what the phone said, until a closing call, a limit or a
 * stop. [run] blocks its thread; [steer], [heard] and [stop] may come from any other.
 *
 * The rules are those of FSB's extension (`extension/ai/agent-loop-pi.js`):
 * - after a call that is not "ok" the rest of the reply is skipped;
 * - a claim that the task is done waits until the model has read the screen after an action whose effect nobody saw, and
 *   is asked about once when its own words speak of a refusal, or when the model wrote more beside it than in it;
 * - a message of the user reaches the model after the call in progress, and no closing call is taken before that;
 * - a task starts on the first words of a sentence, and until it is over only reads and moves between apps run;
 * - calls that keep failing, or keep returning the same, get notes and never a stop;
 * - at the step or time limit the model writes the report;
 * - old answers are shortened when the history passes half the window, after the model has summed them up.
 *
 * Three more are the phone's own (quick task 261225-rqs). None of them reaches a run that goes straight to its goal:
 * - a read that returns the screen the model was sent a moment ago is answered in one line;
 * - a closing call that gives up, from a run that has only read the screen in front, is asked about once;
 * - going back again and again inside one app gets a note.
 */
internal class AutopilotLoop(
    private val chat: Chat,
    private val phone: PhoneHands,
    private val tools: AutopilotTools,
    private val limits: RunLimits,
    task: String,
    speaking: Boolean,
    /** What the runs before this one left, in the same talk with the user. */
    earlier: List<Message> = emptyList(),
    private val show: (Step) -> Unit = {},
    private val log: (String) -> Unit = {},
    private val agent: String = "fsb-voice",
    private val clock: () -> Long = { System.nanoTime() / 1_000_000 },
    /**
     * Told once, when the run is over, what its requests used in all, unless that is nothing. [whole] is false when one of
     * them ended without its numbers, so that the run used more than is known.
     */
    private val used: (tokens: Long, cached: Long, whole: Boolean) -> Unit = { _, _, _ -> },
) {
    // What other threads touch, under the lock.
    private val lock = ReentrantLock()
    private val changed = lock.newCondition()
    private val halt = Halt()
    private var said = task.trim()
    private var open = speaking
    private var heardAt = clock()
    /** Messages of the user the model has not been given yet. */
    private val unread = mutableListOf<Message.User>()
    /** The first message is written: words that come now need one of their own. */
    private var begun = false
    /** The model can act on nothing more: the run is closing, or over. */
    private var closing = false
    private val given = LoopContext.tasksIn(earlier).toMutableList().apply { add(said) }

    // The run's own.
    private val kept = earlier.toMutableList()
    private val offered = tools.offered(limits.images).associateBy { it.name }
    private val notes = mutableListOf<String>()
    private val budget: LoopHistory.Budget
    private var deadline: Long
    private var hardDeadline: Long
    private var steps = 0
    private var calls = 0
    private var ending: Ending? = null
    private var limit: String? = null
    private var tokenScale = 1.0
    private var outputTokens = limits.outputTokens
    private var capFixed = false
    private var imagesRefused = false
    private var overflowTrimmed = false
    private var summaryLeft = (limits.timeMs * 0.15).toLong()
    private var blanks = 0
    private var answer = ""
    private var app = ""
    /** An action went out and nobody saw its effect. */
    private var debt: String? = null
    private var refusalAsked = false
    private var besideAsked = false
    private var lookAsked = false
    /** The run has read a screen. */
    private var sawScreen = false
    /** Nothing but reads and opening apps so far, and no call that failed. */
    private var lookedOnly = true
    /** The screen the model was last sent in full, and the step that was in. */
    private var screen: String? = null
    private var screenAt = 0
    private val backs = mutableMapOf<String, Int>()
    private var failures = 0
    private class Tries(val label: String) { var count = 0 }
    private val tries = mutableMapOf<String, MutableMap<String, Tries>>()
    private class Same(val hash: Int) { var count = 1 }
    private val same = mutableMapOf<String, Same>()
    // Where the run's time went, for the debug log: the model, the phone, and the user's own.
    private var modelMs = 0L
    private var phoneMs = 0L
    private var userMs = 0L
    // What its requests used, as the provider counted it.
    private var usedTokens = 0L
    private var cachedTokens = 0L
    private var allNamed = true

    init {
        val head = (LoopContext.SYSTEM.length + offered.values.sumOf { it.description.length + it.parameters.toString().length + it.name.length }) / 4
        budget = LoopHistory.budget(limits.windowTokens, head, limits.outputTokens)
        hardDeadline = clock() + limits.timeMs
        deadline = hardDeadline - min(limits.reportMs, limits.timeMs / 4)
    }

    /** The task in full, as far as it was heard. */
    val task: String get() = lock.withLock { said }

    /** What this run leaves for the next one of the same talk. For after [run]. */
    val history: List<Message> get() = kept.toList()

    /** The words of the user the model never read, for the next task. For after [run]; handed over once. */
    fun takeUnread(): List<String> = lock.withLock { unread.filterNot { it.spoken }.map { it.text }.also { unread.clear() } }

    /** Ends the run at once. A call on its way to the phone may still arrive there. */
    fun stop() = halt.halt()

    /** A message of the user to the task at work. False once the model can no longer act on it. */
    fun steer(text: String): Boolean = lock.withLock {
        if (closing || halt.halted || text.isBlank()) return false
        unread += Message.User(text.trim(), fromUser = true)
        given += text.trim()
        changed.signalAll()
        true
    }

    /** The next words of the sentence the task began on, or with [whole] all of it, which is then the task. */
    fun heard(words: String, whole: Boolean): Boolean = lock.withLock {
        val text = words.trim()
        if (text.isEmpty() || !open || closing || halt.halted) return false
        heardAt = clock()
        said = if (whole) text else "$said $text"
        given += said
        if (whole) open = false
        if (begun) {
            val last = unread.lastOrNull()?.takeIf { it.spoken }
            if (!whole && last != null) {
                unread[unread.lastIndex] = last.copy(text = last.text + " " + text) // not read yet: it grows
            } else {
                // All of it makes the parts before it needless.
                if (whole && last != null) unread.removeAt(unread.lastIndex)
                unread += Message.User((if (whole) LoopContext.SPOKEN_FINAL else LoopContext.SPOKEN_MORE) + text, fromUser = true, spoken = true)
            }
        }
        changed.signalAll()
        true
    }

    /** Works the task to its end. Once. */
    fun run(): Ending {
        val from = clock()
        log("autopilot begin speaking=${lock.withLock { open }} earlier=${kept.size}")
        val end = try {
            drive()
        } catch (error: Exception) {
            log("autopilot fault=${error.javaClass.simpleName}")
            Ending(Ending.Outcome.FAILED, Ending.INTERNAL)
        }
        lock.withLock { closing = true }
        val told = if (halt.halted) Ending(Ending.Outcome.STOPPED, Ending.STOPPED) else end
        log("autopilot end=${told.outcome.name.lowercase()} reason=${told.reason.takeIf { it in REASONS } ?: "model"} steps=$steps calls=$calls " +
            "ms=${clock() - from} model=$modelMs phone=$phoneMs user=$userMs")
        if (usedTokens > 0) used(usedTokens, cachedTokens, allNamed)
        return told
    }

    private fun drive(): Ending {
        app = phone.front()
        if (kept.isNotEmpty()) fit(hard = false)
        kept += lock.withLock {
            begun = true
            Message.User(LoopContext.firstMessage(said, app, speaking()))
        }
        if (limits.steps <= 1) limit = Ending.STEPS
        while (true) {
            if (halt.halted) return Ending(Ending.Outcome.STOPPED, Ending.STOPPED)
            ending?.let { return it }
            limit?.let { return report(it) }
            takeUp()
            show(Step(acting = false))
            val left = deadline - clock()
            if (left <= 0) { limit = Ending.TIME; continue }
            when (val reply = askModel(request(), min(left, limits.callMs), "turn")) {
                is ChatReply.Failed -> {
                    if (halt.halted) continue
                    if (clock() >= deadline) { limit = Ending.TIME; continue }
                    recover(reply)?.let { return it }
                }
                is ChatReply.Said -> {
                    if (halt.halted) continue
                    if (reply.refused) return Ending(Ending.Outcome.FAILED, Ending.REFUSED)
                    // Tokens are estimated from characters. The provider's own count corrects the estimate, pictures aside.
                    if (reply.input > 0 && kept.none { it is Message.Result && it.picture != null }) {
                        tokenScale = max(1.0, reply.input.toDouble() / (budget.head + LoopHistory.tokens(kept)))
                    }
                    steps += 1
                    turn(reply.message)
                }
            }
        }
    }

    private fun request(noCalls: Boolean = false) = ChatRequest(LoopContext.SYSTEM, kept.toList(), offered.values.toList(), outputTokens, noCalls)

    /**
     * Every request to the model goes through here, so that the debug log says how long each took, how much of it the
     * provider had cached, and who answered. Numbers and one name, never a word of the request or of the reply. And so
     * that each is in the run's own count: one that broke off used tokens nobody named, and one the provider refused none.
     */
    private fun askModel(request: ChatRequest, timeoutMs: Long, purpose: String): ChatReply {
        val from = clock()
        val reply = chat.ask(request, timeoutMs, halt)
        val ms = clock() - from
        modelMs += ms
        when (reply) {
            is ChatReply.Said -> {
                usedTokens += reply.input.toLong() + reply.output
                cachedTokens += reply.cached
                if (reply.input + reply.output == 0) allNamed = false
                val asks = reply.message.calls.size
                log("model for=$purpose ms=$ms tries=${reply.tries} in=${reply.input} cached=${reply.cached} out=${reply.output} reasoning=${reply.reasoned} calls=$asks by=${reply.provider.ifEmpty { "unknown" }}")
            }
            is ChatReply.Failed -> {
                if (reply.status == 0) allNamed = false
                log("model for=$purpose ms=$ms status=${reply.status}")
            }
        }
        return reply
    }

    /** The harness's notes, then what the user said meanwhile, go into the history. */
    private fun takeUp() {
        if (notes.isNotEmpty()) kept += Message.User(notes.joinToString("\n"))
        notes.clear()
        lock.withLock {
            kept += unread
            unread.clear()
        }
    }

    // ---- one reply ----
    /** What the calls of one reply share. */
    private class Batch(val owed: Boolean) {
        var paid = false
        var halted: String? = null
    }

    private fun turn(reply: Message.Reply) {
        kept += reply
        val batch = Batch(owed = debt != null)
        val results = reply.calls.map { call ->
            if (reply.cutOff) Message.Result(call.id, call.name, LoopContext.CUT_OFF_CALL, failed = true) else answer(call, reply, batch)
        }
        kept += results
        if (ending != null || halt.halted) return

        // No call because the words so far said too little: that is no step, and no answer to keep.
        val listening = reply.calls.isEmpty() && !reply.cutOff && lock.withLock { speaking() || unheard() }
        var trimHard = false
        if (listening) {
            steps -= 1
            untilSaid(orMore = true)
            if (halt.halted) return
        } else {
            answer = when { // the text of a reply with no call, for a closing call after it
                reply.calls.isNotEmpty() -> ""
                reply.text.isBlank() -> answer
                reply.cutOff -> ""
                else -> reply.text
            }
            val blank = reply.cutOff || (reply.calls.isEmpty() && reply.text.isBlank())
            blanks = if (blank) blanks + 1 else 0
            if (blanks >= BLANK_END) { ending = Ending(Ending.Outcome.FAILED, Ending.EMPTY); return }
            trimHard = blanks == BLANK_TRIM
        }
        if (reply.calls.isEmpty()) {
            if (reply.text.isBlank()) kept.remove(reply)
            val spent = reply.cutOff && reply.text.isBlank() && !capFixed && outputTokens < limits.outputTokensMax
            if (spent) outputTokens = min(outputTokens * 2, limits.outputTokensMax)
            val waiting = lock.withLock { unread.isNotEmpty() }
            if (!listening || !waiting) notes += when {
                spent -> LoopContext.CUT_OFF_EMPTY
                reply.cutOff -> LoopContext.CUT_OFF
                reply.text.isBlank() -> LoopContext.EMPTY
                else -> LoopContext.TEXT_ONLY
            }
        }
        // A picture is sent once.
        val fresh = results.toSet()
        kept.replaceAll { if (it is Message.Result && it.picture != null && it !in fresh) it.copy(picture = null) else it }
        if (steps + 1 >= limits.steps) { limit = Ending.STEPS; return } // the last step is the report
        if (clock() >= deadline) { limit = Ending.TIME; return }
        val front = phone.front()
        if (front.isNotEmpty() && app.isNotEmpty() && front != app) notes += LoopContext.moved(front)
        if (front.isNotEmpty()) app = front
        fit(trimHard)
    }

    /** Whether, and with what, one call is answered. */
    private fun answer(made: ToolCall, reply: Message.Reply, batch: Batch): Message.Result {
        fun refuse(why: String): Message.Result {
            batch.halted = batch.halted ?: LoopContext.SKIPPED
            return Message.Result(made.id, made.name, why, failed = true)
        }
        if (ending != null || halt.halted) return refuse(LoopContext.SKIPPED)
        batch.halted?.let { return refuse(it) }
        if (made.name !in offered) return refuse(CallOutcome.failed("unknown tool \"${made.name}\". Use one of the declared tools.").label).also { lookedOnly = false }
        val checked = tools.check(made)
        val call = made.copy(args = checked.args ?: return refuse(CallOutcome.failed(checked.problem.orEmpty()).label).also { lookedOnly = false })
        val closes = call.name in AutopilotTools.CLOSING
        if (!tools.isEarly(call.name)) {
            untilSaid()
            if (halt.halted) return refuse(LoopContext.SKIPPED)
            if (!closes && lock.withLock { unheard() }) return refuse(LoopContext.STEERED_HOLD)
        }
        if (closes) return close(call, reply, batch, ::refuse)
        if (clock() >= deadline) {
            batch.halted = LoopContext.OUT_OF_TIME
            return refuse(LoopContext.OUT_OF_TIME)
        }
        if (call.name in AutopilotTools.TYPING && !gave(call.args.text("text")) && phone.secret(call.args.text("selector").ifEmpty { null })) {
            count(call, CallOutcome.failed(LoopContext.SECRET), LoopContext.SECRET)
            lookedOnly = false
            return refuse(CallOutcome.failed(LoopContext.SECRET).label)
        }
        show(Step(acting = true, call.name, LoopContext.reasonOf(call)))
        return act(call, batch, ::refuse)
    }

    /** The user said this text: in the task, in a message to it, or in an earlier task. */
    private fun gave(text: String): Boolean = lock.withLock { given.any { text in it } }

    private fun close(call: ToolCall, reply: Message.Reply, batch: Batch, refuse: (String) -> Message.Result): Message.Result {
        // A message that came while this reply was on its way is read first. Taken and closed under one lock, so that
        // none can slip in between.
        var kind = ""
        val held = lock.withLock {
            val why = when {
                unread.isNotEmpty() -> LoopContext.UNREAD_HOLD.also { kind = "unread" }
                call.name == "complete_task" && debt != null -> LoopContext.claimHeld(debt.orEmpty()).also { kind = "unseen" }
                call.name == "complete_task" && batch.owed && batch.paid -> LoopContext.CLAIM_AFTER_READ.also { kind = "unread-result" }
                else -> firstLook(call)?.also { kind = "look" }
                    ?: (if (call.name == "complete_task" && !refusalAsked) LoopContext.refusalHold(call)?.also { refusalAsked = true; kind = "refusal" } else null)
                    ?: if (besideAsked) null else LoopContext.besideHold(call, reply.text, answer)?.also { besideAsked = true; kind = "beside" }
            }
            if (why == null) closing = true
            why
        }
        if (held != null) {
            // Which rule held the call back, and after how many calls. Never a word of the call.
            log("autopilot hold kind=$kind calls=$calls")
            return refuse(held)
        }
        ending = LoopContext.ending(call, reply.text, answer)
        return Message.Result(call.id, call.name, "Accepted. The run ends here.")
    }

    /**
     * Giving up after no more than a look at the screen in front. Many things are a scroll, a tab or a search away, and
     * a model that has tried none of them is asked once to try. One that has acted, or that a call failed for, has its
     * reason and is not asked. A claim is asked what [LoopContext.refusalHold] asks in the same answer.
     */
    private fun firstLook(call: ToolCall): String? {
        if (lookAsked || !sawScreen || !lookedOnly || !LoopContext.givesUp(call)) return null
        lookAsked = true
        if (call.name == "complete_task") refusalAsked = true
        return LoopContext.lookFurther(call)
    }

    private fun act(call: ToolCall, batch: Batch, refuse: (String) -> Message.Result): Message.Result {
        calls += 1
        val id = "$agent-$calls"
        val tool = tools.find(call.name) ?: return refuse(LoopContext.SKIPPED)
        val wasIn = app
        if (!tool.readOnly && call.name !in AutopilotTools.OPENERS) lookedOnly = false
        val sent = clock()
        val got = phone.send(id, tools.frame(id, call, agent, CLIENT), min(tool.timeoutMs, max(1, deadline - sent)), halt)
        // The phone's own time for it. What the owner took over a question is theirs.
        val took = max(0, clock() - sent - got.askedMs)
        phoneMs += took
        if (halt.halted) return refuse("${CallOutcome.UNKNOWN.label}\nThe run was stopped.")
        giveBack(got.askedMs)
        val code = got.payload?.text("errorCode").orEmpty()
        if (code == PAUSED) {
            log("call tool=${call.name} outcome=paused ms=$took")
            val from = clock()
            val resumed = phone.resumed(halt)
            giveBack(clock() - from)
            if (!resumed && !halt.halted) ending = Ending(Ending.Outcome.STOPPED, Ending.PAUSED)
            return refuse(LoopContext.PAUSED)
        }
        val outcome = tools.outcome(call.name, got.payload)
        val detail = tools.detail(call.name, got.payload, outcome, limits.images)
        val cut = if (detail.length <= budget.resultChars) detail else
            detail.take(budget.resultChars) + "\n[cut by the harness: ${detail.length - budget.resultChars} more characters. Read a smaller part, for example get_text on one element.]"
        val whole = outcome.label + if (cut.isEmpty()) "" else "\n$cut"
        val read = outcome.kind == CallOutcome.Kind.OK && call.name in AutopilotTools.SCREENS
        // The screen the model was sent in this step or the one before is not sent again. One shorter than the line that
        // says so is.
        val again = read && detail == screen && steps - screenAt <= 1 && detail.length > LoopContext.SAME_SCREEN.length
        val text = if (again) outcome.label + "\n" + LoopContext.SAME_SCREEN else whole
        if (read && !again) {
            screen = detail
            screenAt = steps
        }
        if (outcome.kind == CallOutcome.Kind.FAILED || outcome.kind == CallOutcome.Kind.UNKNOWN) lookedOnly = false
        if (outcome.kind == CallOutcome.Kind.OK && (call.name in AutopilotTools.SCREEN_READS || call.name == AutopilotTools.SCREENSHOT)) sawScreen = true
        val size = text.length
        val saved = whole.length - size
        // The tool is one of FSB's own, and the code is the phone's own word for a refusal. The sizes are numbers.
        log("call tool=${call.name} outcome=${outcome.word}${if (code.isEmpty()) "" else " code=" + plainWord(code)} ms=$took chars=$size" + if (again) " saved=$saved" else "")
        if (!tool.readOnly) phone.front().takeIf(String::isNotEmpty)?.let { app = it }
        // The counters go by what the phone answered, also where the model is sent the one line for it. A Back that went
        // to the screen before has a note of its own, and is not also told that it "returned the same result".
        val back = wentBack(call, outcome, got.payload, wasIn)
        count(call, outcome, whole, same = back == null)
        if (back != null) countBack(back)
        if (outcome.kind == CallOutcome.Kind.OK && call.name in AutopilotTools.SCREEN_READS && debt != null) {
            debt = null
            batch.paid = true
        }
        if (outcome.kind == CallOutcome.Kind.SENT || outcome.kind == CallOutcome.Kind.UNKNOWN) debt = "\"${LoopContext.label(call)}\" was sent and its effect was not seen."
        if (outcome.kind != CallOutcome.Kind.OK) batch.halted = LoopContext.SKIPPED
        val picture = got.payload?.takeIf { call.name == AutopilotTools.SCREENSHOT }?.text("image")?.takeIf(String::isNotEmpty)
            ?.let { Picture(it, got.payload.text("mimeType").ifEmpty { "image/png" }) }
        return Message.Result(call.id, call.name, text, failed = outcome.kind == CallOutcome.Kind.FAILED || outcome.kind == CallOutcome.Kind.UNKNOWN, app, picture)
    }

    /**
     * Counts for the notes. Failures count in a row, whatever was tried. A call with no confirmed effect counts for its
     * app, until it has one. A call that succeeds and returns the same again and again counts too: a read of the screen
     * only while nothing changed the screen in between.
     */
    private fun count(call: ToolCall, outcome: CallOutcome, text: String, same: Boolean = true) {
        val due = LoopContext.NOTE_STEPS
        val label = LoopContext.label(call)
        val key = call.name + " " + LoopContext.bare(call.args)
        val bucket = tries.getOrPut(app) { mutableMapOf() }
        val hash = text.hashCode()
        val seen = this.same["$app $key"]?.takeIf { it.hash == hash }?.also { it.count += 1 } ?: Same(hash).also { this.same["$app $key"] = it }
        if (outcome.kind == CallOutcome.Kind.OK) {
            failures = 0
            if (outcome !== CallOutcome.UNCHECKED) bucket -= key
            // The screen changed. A read that then returns what it did before, as after a Back to the screen a run
            // started from, is not the same result again.
            if (outcome === CallOutcome.CHANGED || outcome === CallOutcome.VALUE) this.same.keys.removeAll { read -> AutopilotTools.SCREENS.any { " $it " in read } }
            if (same && (seen.count in due || (seen.count > due.last() && seen.count % due.last() == 0))) note("same", seen.count, LoopContext.sameResult(seen.count, label))
            return
        }
        val entry = bucket.getOrPut(key) { Tries(label) }
        entry.count += 1
        val repeated = entry.count in due
        if (repeated) note("repeats", entry.count, LoopContext.repeats(entry.count, label))
        if (outcome.kind != CallOutcome.Kind.FAILED) return
        failures += 1
        if (failures in due && !repeated) note("failures", failures, LoopContext.failures(failures))
    }

    /** A note of a counter. The debug log gets its kind and the count, and never a word of it. */
    private fun note(kind: String, count: Int, text: String) {
        notes += text
        log("autopilot note kind=$kind count=$count")
    }

    /**
     * Back inside one app: it changed the screen, and the app stayed in front. The answer is that app, or null. A Back
     * that put the keyboard away went nowhere. Whether one left the app is the phone's own word, from the screens it
     * read right before and after this Back: what the loop holds as the app in front can be a bar of the system, read
     * after a tap while the screen it opened was still on its way.
     */
    private fun wentBack(call: ToolCall, outcome: CallOutcome, answer: JSONObject?, wasIn: String): String? {
        val back = call.name == "go_back" || (call.name == "press_key" && call.args.text("key") == "back")
        if (!back || outcome !== CallOutcome.CHANGED) return null
        val report = answer?.optJSONObject("change_report")
        if (report?.optBoolean("keyboard_changed") == true) return null
        val (from, to) = listOf("before", "after").map { report?.optJSONObject("url")?.text(it).orEmpty().removePrefix("app://").substringBefore('/') }
        if (from.isNotEmpty() && to.isNotEmpty()) return to.takeIf { it == from }
        return app.takeIf { wasIn.isNotEmpty() && it == wasIn }
    }

    /** Back again and again in one app: the model opens a screen, does not find what it looks for, and tries the next. */
    private fun countBack(where: String) {
        val count = (backs[where] ?: 0) + 1
        backs[where] = count
        if (count in LoopContext.NOTE_STEPS) note("back", count, LoopContext.wentBack(count))
    }

    private fun tried(): List<String> = tries[app]?.values?.filter { it.count > 1 }?.map { "${it.label} (${it.count} times)" }.orEmpty()

    // ---- a sentence that is not over ----
    /** The user is still saying the task. One that nothing was heard of for a while counts as over. */
    private fun speaking(): Boolean = open && clock() - heardAt < limits.speechMs

    /** Words of the sentence the model has not read yet: what it wrote before them may be wrong now. */
    private fun unheard(): Boolean = unread.any { it.spoken }

    /** Waits for the end of the sentence, or with [orMore] for its next words. That time is the user's, not the run's. */
    private fun untilSaid(orMore: Boolean = false) {
        val from = clock()
        halt.during({ lock.withLock { changed.signalAll() } }) {
            lock.withLock {
                while (speaking() && !halt.halted && !(orMore && unread.isNotEmpty())) {
                    changed.await(max(1, heardAt + limits.speechMs - clock()), TimeUnit.MILLISECONDS)
                }
            }
        }
        giveBack(clock() - from)
    }

    private fun giveBack(ms: Long) {
        if (ms <= 0) return
        userMs += ms
        deadline += ms
        hardDeadline += ms
    }

    // ---- limits and failures ----
    /** The last request of a run at a limit: the model writes the report. */
    private fun report(limit: String): Ending {
        lock.withLock { closing = true }
        takeUp()
        kept += Message.User(LoopContext.wrapUp(if (limit == Ending.TIME) "time" else "step"))
        show(Step(acting = false))
        val reply = askModel(request(noCalls = true), max(1, min(hardDeadline - clock(), limits.callMs)), "report")
        val said = (reply as? ChatReply.Said)?.message
        if (said != null && said.text.isNotBlank()) kept += said.copy(calls = emptyList(), reasoning = null)
        return Ending(Ending.Outcome.STOPPED, limit, said?.text?.ifBlank { LoopContext.reportFrom(said.calls) }.orEmpty())
    }

    /** What a failed request means: null when it is worth another try, sent differently. */
    private fun recover(failed: ChatReply.Failed): Ending? {
        val status = failed.status
        val text = failed.text
        fun end(reason: String) = Ending(Ending.Outcome.FAILED, reason).also { log("autopilot provider status=$status") }
        // Only a request that was itself refused can go out again in another form.
        if (failed.reason.isNotEmpty() && failed.reason != Ending.INTERNAL) return end(failed.reason)
        if (failed.reason.isEmpty()) when (status) {
            401, 403 -> return end(Ending.KEY)
            402 -> return end(Ending.CREDIT)
            429 -> return end(Ending.BUSY)
        }
        if (!imagesRefused && kept.any { it is Message.Result && it.picture != null } && status in 400..499 && IMAGES.containsMatchIn(text)) {
            imagesRefused = true
            kept.replaceAll { if (it is Message.Result) it.copy(picture = null) else it }
            notes += LoopContext.NO_IMAGES
            return null
        }
        if (status == 400 && outputTokens > limits.outputTokens) { // the raised cap may be what was rejected
            outputTokens = limits.outputTokens
            capFixed = true
            return null
        }
        if (!overflowTrimmed && (status == 400 || status == 413) && TOO_LONG.containsMatchIn(text)) {
            overflowTrimmed = true
            if (fit(hard = true)) return null
        }
        return end(failed.reason.ifEmpty { if (status == 404) Ending.MODEL else Ending.PROVIDER })
    }

    /**
     * Shortens the history once it passes its share of the window, or with [hard] by half, after a provider said it was
     * too long or answered nothing. Before that the model writes down what the run still needs of it; a provider that
     * refuses already is not asked.
     */
    private fun fit(hard: Boolean): Boolean {
        val size = LoopHistory.tokens(kept)
        if (!hard && size * tokenScale <= budget.trimAt) return false
        val target = if (hard) size / 2 else (budget.trimTo / tokenScale).toInt()
        val limit = if (hard) target else (budget.trimAt / tokenScale).toInt()
        val trimmed = LoopHistory.trim(kept, target, tried(), limit) ?: return false
        val summary = if (hard) null else summarise()
        if (halt.halted) return false // the next task of the talk gets the history whole
        kept.clear()
        kept += if (summary == null) trimmed.history else LoopHistory.withoutSummary(trimmed.history)
        kept += Message.User(if (summary == null) trimmed.note else LoopHistory.summaryNote(trimmed.note, summary))
        // The next read is sent whole, so that no answer points at a text this has shortened.
        screen = null
        log("autopilot trimmed tokens=$size to=${LoopHistory.tokens(kept)} summary=${summary != null}")
        return true
    }

    private fun summarise(): String? {
        val ms = min(min(limits.summaryMs, summaryLeft), deadline - clock())
        if (budget.summaryTokens == 0 || ms < limits.summaryMs / 4) return null
        val from = clock()
        val most = if (capFixed) outputTokens else budget.summaryTokens + 2 * outputTokens
        val chars = ((limits.windowTokens - most - MARGIN) / tokenScale).toInt() * 4
        val ask = LoopHistory.summaryRequest(kept, task, budget.summaryTokens, chars) ?: return null
        val reply = askModel(ChatRequest(ask.system, listOf(Message.User(ask.text)), maxTokens = most, reasons = false), ms, "summary")
        summaryLeft -= clock() - from
        return (reply as? ChatReply.Said)?.let { LoopHistory.readSummary(it.message, budget.summaryTokens, ask.text) }
    }

    companion object {
        /** The name the phone knows this agent by. */
        const val CLIENT = "FSB"
        private const val PAUSED = "paused"
        private const val BLANK_TRIM = 3
        private const val BLANK_END = 5
        private const val MARGIN = 4096
        private val IMAGES = Regex("image|vision|multimodal|modalit", RegexOption.IGNORE_CASE)
        private val TOO_LONG = Regex("context|too long|too many tokens|token limit|exceeds", RegexOption.IGNORE_CASE)
        private val REASONS = setOf(
            Ending.STOPPED, Ending.STEPS, Ending.TIME, Ending.PAUSED, Ending.EMPTY, Ending.REFUSED, Ending.KEY, Ending.CREDIT,
            Ending.MODEL, Ending.BUSY, Ending.PROVIDER, Ending.INTERNAL,
        ) + FsbTrial.WORDS + AutopilotTools.CLOSING
    }
}
