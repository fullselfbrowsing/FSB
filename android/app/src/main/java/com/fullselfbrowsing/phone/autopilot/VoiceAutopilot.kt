package com.fullselfbrowsing.phone.autopilot

import android.content.Context
import android.media.AudioManager
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.voice.Asker
import com.fullselfbrowsing.phone.voice.Heard
import com.fullselfbrowsing.phone.voice.Known
import com.fullselfbrowsing.phone.voice.Later
import com.fullselfbrowsing.phone.voice.ListenTo
import com.fullselfbrowsing.phone.voice.LockedEar
import com.fullselfbrowsing.phone.voice.Microphone
import com.fullselfbrowsing.phone.voice.Pending
import com.fullselfbrowsing.phone.voice.SpeakerModel
import com.fullselfbrowsing.phone.voice.SpeakerThread
import com.fullselfbrowsing.phone.voice.Transcription
import com.fullselfbrowsing.phone.voice.Used
import com.fullselfbrowsing.phone.voice.VoiceHost
import com.fullselfbrowsing.phone.voice.VoiceLockStore
import com.fullselfbrowsing.phone.voice.VoiceRecording
import com.fullselfbrowsing.phone.voice.VoiceService
import com.fullselfbrowsing.phone.voice.VoiceSession
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** The accessibility service, as the voice autopilot needs it. Each may be called from any thread. */
internal interface VoicePhone {
    val context: Context
    val bridge: BridgeClient
    /** The app in front, as its name and package, or nothing when the owner's rules do not let it be named. */
    fun front(): String
    /** Whether [ref], or without one the focused field, takes a secret of the user's. */
    fun secretAt(ref: String?): Boolean
    /** Whether the user's touch has paused FSB, and the end of that. */
    fun paused(): Boolean
    fun goOn()
    /** A task of the autopilot begins, with a recording of its own, and ends, with nothing left waiting for it. */
    fun taskBegins()
    fun taskEnds()
    /** Ends a gesture under way and an approval that is open. */
    fun letGo()
    /** The voice went on or off, or what the pill shows changed. */
    fun changed()
    fun show(face: VoiceFace?)
    /** A line for the debug log. It never has a word that was spoken. */
    fun log(line: String)
    // ---- what it takes, for the usage figures and the anonymous report ----
    /** One reply of OpenRouter. */
    fun used(what: Used)
    /** The phone answered an action of a task. */
    fun acted(ok: Boolean)
    /** A task is over, and what the model used for it in all, as [AutopilotLoop] tells it. */
    fun taskUsed(tokens: Long, cached: Long, whole: Boolean)
}

/**
 * The voice autopilot (Phase 14): from a tap on the waveform until one Stop it listens, and works on this phone for whom
 * it hears, with the owner's own model or on the FSB free trial, and with no terminal. It joins the microphone, the words
 * ([VoiceHost], [VoiceSession]), whose words they are ([LockedEar]), the tasks ([SpokenTasks]) and the pill ([VoiceFaces]).
 *
 * While it is on it holds the phone, so a terminal's agent waits; it does not start while one of them works. Locking the
 * phone ends it, and it never wakes or unlocks one.
 */
internal class VoiceAutopilot(private val phone: VoicePhone) {
    /** Made with the first tap on the waveform. Before that nothing here has anything to do. */
    private val lazyThread = lazy { HandlerThread("fsb-voice").apply { start() } }
    private val handler by lazy { Handler(lazyThread.value.looper) }
    /** Of the voice's thread. */
    private var talk: Talk? = null
    @Volatile private var closed = false

    /** The waveform was tapped. [hears]: the microphone's service is in the foreground, without which Android lets it hear nothing. */
    fun start(hears: Boolean = true) = post(first = true) {
        if (closed || talk?.on == true) return@post
        talk?.leave()
        val account = OpenRouterAccount.of(phone.context)
        val state = account.state()
        // A key that fails is said so. The trial never steps in for one.
        val trial = if (state.connected) null else FsbTrial.of(phone.context)
        val over = trial?.view()?.takeIf { it.phase == FsbTrial.Phase.OVER }?.reason
        val key = if (state.voice && over == null) trial.let { if (it == null) account.key() else it.id() } else null
        val made = Talk(state, trial, key.orEmpty())
        talk = made
        made.begin(
            when {
                // What the owner reads to save their voice is no command.
                !hears || VoiceRecording.on -> NO_MICROPHONE
                key == null -> over ?: if (trial == null) Ending.KEY else FsbTrial.UNAVAILABLE
                !phone.bridge.holdLocal(AGENT) -> Ending.PHONE
                else -> null
            },
        )
    }

    /** The one Stop: it ends the task and the voice. */
    fun stop() = post { talk?.stop() }

    /** The phone locked: as [stop], and nothing is shown of it. */
    fun cut() = post { talk?.run { stop(); leave() } }

    /** The microphone's service is gone, and with it the microphone. A task at work goes on. */
    fun unheld() = post { talk?.lost() }

    /** The user's touch paused FSB, or that is over. */
    fun paused(on: Boolean) = post { talk?.paused(on) }

    /** Everybody is heard from now on, until this talk ends. What the user chose in Settings stays as it is. */
    fun everyone() = post { talk?.everyone() }

    /** The user is done with the answer on the pill. */
    fun read() = post { talk?.read() }

    /** What the microphone hears. */
    fun hear(frame: FloatArray) = post { talk?.hear(frame) }

    /** Kill, and the end of the service: as [cut], for good. */
    fun close() {
        if (closed) return
        cut()
        closed = true
        if (lazyThread.isInitialized()) lazyThread.value.quitSafely()
    }

    private fun post(first: Boolean = false, work: () -> Unit) {
        if (!closed && (first || lazyThread.isInitialized())) handler.post(work)
    }

    /** From one tap on the waveform to its Stop. With no [trial] the [key] is the owner's own, and with one it is the trial's id. */
    private inner class Talk(state: OpenRouterAccount.State, private val trial: FsbTrial?, key: String) : TaskPhone {
        /** It listens, or a task works. */
        var on = false
            private set
        private var listening = false
        private val faces = VoiceFaces(SystemClock::uptimeMillis)
        private val redraw = Runnable { draw() }

        /** A random number for this talk, which says nothing of the phone or of its owner. */
        private val id = UUID.randomUUID().toString()
        private val onTrial = trial != null
        private val chatUrl = if (onTrial) FsbTrial.CHAT_URL else OpenRouterChat.URL
        private val speechUrl = if (onTrial) FsbTrial.SPEECH_URL else Transcription.URL
        private val chat = counted(OpenRouterChat(OpenRouterApi.client, key, state.works.id, chatUrl, session = id, trial = onTrial))
        private val sorter = counted(OpenRouterChat(OpenRouterApi.client, key, state.works.id, chatUrl, retries = 0, session = id, trial = onTrial))
        private val table by lazy { AutopilotTools(phone.context.assets.open(AutopilotTools.ASSET).bufferedReader().use { it.readText() }) }
        private val limits = RunLimits(windowTokens = state.works.window.takeIf { it > 0 } ?: RunLimits().windowTokens, images = state.works.images)
            .let { if (onTrial) it.copy(outputTokensMax = FsbTrial.OUTPUT_TOKENS) else it }

        private val threads = TalkThreads()
        private var sent = 0

        private val tasks = SpokenTasks(
            phone = this,
            show = Drawn(faces),
            loop = { task, speaking, earlier, hands, show ->
                AutopilotLoop(chat, hands, table, limits, task, speaking, earlier, show, log = phone::log, agent = AGENT, used = phone::taskUsed)
            },
            aside = threads::task,
            post = { again(it) },
            rested = { if (!listening) over() },
            clock = SystemClock::uptimeMillis,
        )

        private val later = Later { ms, then ->
            val due = Runnable { then() }
            handler.postDelayed(due, ms)
            Pending { handler.removeCallbacks(due) }
        }

        private val session = VoiceSession(
            work = tasks,
            asker = Asker { system, text, done ->
                val halt = Halt()
                threads.ask {
                    val request = ChatRequest(system, listOf(Message.User(text)), maxTokens = VoiceSession.SORT_TOKENS, reasons = false)
                    val line = (sorter.ask(request, VoiceSession.SORT_MS, halt) as? ChatReply.Said)?.message?.text
                    again { if (!halt.halted) done(line) }
                }
                Pending { halt.halt() }
            },
            later = later,
            playing = ::sounds,
            clock = SystemClock::uptimeMillis,
            log = phone::log,
            hearing = { faces.hearing(it); draw() },
            settled = { sentence, ignored -> locked.sorted(sentence.n, ignored) },
            ended = { why, reason -> deaf(named(reason) ?: why.takeUnless { it == VoiceSession.BYE || it == VoiceSession.IDLE }) },
        )

        private val speaker = SpeakerThread(open = { SpeakerModel.open(phone.context) }, post = { again(it) })
        /** The microphone is open on the way for a call, which makes another sound of a voice. */
        private var onCall = false

        /** Whether this build can tell voices apart. */
        private val tells by lazy { SpeakerModel.isIn(phone.context) }

        private val choice = VoiceLockStore.of(phone.context)
        /** Once it is read it is the one of this talk: while its owner has it learnt anew no talk goes on. */
        private var voice: Known? = null

        /** The saved voice. A Keystore that gives no answer is asked again with the next sentence. */
        private fun saved(): Known? = voice ?: choice.voice()?.also { voice = it }

        /** Whose words are heard. What Settings says is asked as each sentence begins, so a change there needs no new talk. */
        private val locked: LockedEar = LockedEar(
            // Without the model nobody can be told from anybody: a lock on the saved voice then hears no one, and the other one does nothing.
            whom = { choice.listenTo.takeIf { it == ListenTo.ME || tells } ?: ListenTo.EVERYONE },
            saved = ::saved,
            prints = speaker,
            later = later,
            // The command before a "stop" may still be on its way to being a task.
            working = { tasks.now().running || session.sortingNow },
            aside = { onCall || sounds() },
            clock = SystemClock::uptimeMillis,
            show = object : LockedEar.Show {
                override fun unknown(on: Boolean) { faces.unknown(on); draw() }
                override fun failed() { faces.unlocked(); draw() }
            },
        )

        private val host = VoiceHost(
            languages = phone.context.resources.configuration.locales.let { all -> (0 until all.size()).map { all[it].language } },
            transcriber = Transcription(OpenRouterApi.client, key, state.hears.id, speechUrl, session = id, used = phone::used, trial = onTrial, post = { again(it) }),
            clock = SystemClock::uptimeMillis,
            locked = locked,
            tell = session::heard,
        )

        private val microphone = Microphone(
            onFrame = ::hears,
            onSilenced = { away -> again { faces.silenced(away); draw() } },
            playing = ::sounds,
            onOpen = { call, canceller ->
                phone.log("microphone call=$call canceller=$canceller")
                again { onCall = call }
            },
            onLost = { again { lost() } },
        )

        /** [chat], with what each reply took told to the phone. What the trial costs is no cost of the owner's. */
        private fun counted(chat: Chat) = Chat { request, timeoutMs, halt ->
            chat.ask(request, timeoutMs, halt).also {
                if (it is ChatReply.Said) phone.used(Used(it.input, it.output, if (onTrial) 0.0 else it.usd))
                if (it is ChatReply.Failed) trial?.refused(it.reason)
            }
        }

        /** Why the listening ended, in the pill's words. On the trial it was FSB's server that did not answer. */
        private fun named(reason: String?): String? = if (trial == null) reason else when (reason) {
            "timeout", "network", "unavailable" -> FsbTrial.NO_ANSWER
            "rate_limited" -> FsbTrial.BUSY
            else -> reason?.also(trial::refused)
        }

        /** How the trial stands. One that cannot be used ends the talk before anybody has spoken in vain. */
        private fun askTrial() = threads.ask {
            if (trial?.refresh() != true) return@ask
            val view = trial.view()
            // Another network than the one that was full today may take it.
            if (view.phase != FsbTrial.Phase.LIMIT) view.reason?.let { why -> again { if (listening) session.heard(Heard.Closed(why, null)) } }
        }

        /** The phone plays sound: a video, music, a game. */
        private fun sounds() = phone.context.getSystemService(AudioManager::class.java)?.isMusicActive == true

        private fun hears(frame: FloatArray) = this@VoiceAutopilot.hear(frame)

        /** [post] on the voice's thread, for as long as this talk is the one there is. */
        private fun again(then: () -> Unit) = post { if (talk === this) then() }

        /** Begins to listen, or says [problem] and ends. */
        fun begin(problem: String?) {
            on = true
            listening = true
            HandsetState.voiceOn.value = true
            phone.goOn()
            when {
                problem != null -> deaf(problem)
                !microphone.open() -> deaf(NO_MICROPHONE)
                else -> {
                    phone.log("voice on lock=${locked.on} saved=${choice.listenTo == ListenTo.ME && saved() != null}")
                    if (locked.on) speaker.warm()
                    askTrial()
                }
            }
            phone.changed()
            draw()
        }

        fun hear(frame: FloatArray) {
            if (listening) host.frame(frame)
        }

        fun lost() {
            if (listening) session.heard(Heard.Closed(NO_MICROPHONE, null))
        }

        fun paused(now: Boolean) {
            faces.paused(now)
            draw()
        }

        fun read() {
            faces.read()
            draw()
        }

        fun everyone() {
            if (!listening) return
            host.open()
            phone.log("lock open")
            draw()
        }

        fun stop() {
            if (!on) return
            session.stop()
            deaf(null)
            if (tasks.busy) tasks.stop() else faces.stopped()
            over()
            draw()
        }

        /** The microphone closes, and a task at work goes on. [why] is for the pill, or null when nothing needs saying. */
        private fun deaf(why: String?) {
            if (!listening) return
            listening = false
            microphone.close()
            host.close()
            speaker.close()
            faces.closed(why)
            phone.log("voice off")
            VoiceService.end(phone.context)
            if (!tasks.busy) over()
            draw()
        }

        /** Nothing listens and nothing works: the phone is free, and the pill leaves once it has been read. */
        private fun over() {
            if (!on) return
            on = false
            // After the task that may still be letting go, and not under a talk that has begun since.
            threads.close {
                post {
                    if (talk?.on == true) return@post
                    phone.bridge.releaseLocal()
                    phone.changed()
                }
            }
            HandsetState.voiceOn.value = false
            phone.changed()
            // What this talk used, for Settings.
            if (trial?.known() != null) thread(name = "fsb-trial", isDaemon = true) { trial.refresh() }
        }

        /** The pill goes at once. */
        fun leave() {
            if (on || talk !== this) return
            talk = null
            handler.removeCallbacks(redraw)
            phone.show(null)
            threads.hush()
        }

        private fun draw() {
            if (talk !== this) return
            handler.removeCallbacks(redraw)
            faces.locked(listening && locked.opens)
            val (face, until) = faces.view()
            if (face == null && !on) return leave()
            phone.show(face)
            if (until != null) handler.postAtTime(redraw, until)
        }

        // ---- the phone, for its tasks ----
        override fun take(): PhoneHands? {
            val mine = BridgeHands(
                aside = { threads.call(it) }, handle = phone.bridge::runLocal, frontApp = phone::front, secretAt = phone::secretAt,
                paused = phone::paused, clock = SystemClock::elapsedRealtime, acted = phone::acted,
            )
            // The last task of the talk before this one may still be letting go of the phone.
            val until = SystemClock.elapsedRealtime() + TAKE_MS
            while (!phone.bridge.openLocal(mine::answered)) {
                if (SystemClock.elapsedRealtime() >= until) return null
                SystemClock.sleep(50)
            }
            phone.taskBegins()
            return mine
        }

        /** After the call that may still be under way, so that the next task finds the phone free. */
        override fun leave(ending: Ending?) {
            val done = threads.call {
                try {
                    if (ending != null) phone.bridge.runLocal(told(ending))
                } finally {
                    phone.taskEnds()
                    phone.bridge.closeLocal()
                }
            }
            runCatching { done.get(LEAVE_MS, TimeUnit.MILLISECONDS) }
        }

        private fun told(ending: Ending): String {
            val name = when (ending.outcome) {
                Ending.Outcome.SUCCESS -> "complete_task"
                Ending.Outcome.PARTIAL, Ending.Outcome.STOPPED -> "partial_task"
                Ending.Outcome.FAILED -> "fail_task"
            }
            sent += 1
            return table.frame("$AGENT-end-$sent", ToolCall("", name, org.json.JSONObject()), AGENT, AutopilotLoop.CLIENT)
        }

        override fun letGo() = phone.letGo()
        override fun goOn() = phone.goOn()

        /** What the tasks show, drawn at once. */
        private inner class Drawn(private val faces: VoiceFaces) : TaskShow {
            private fun shown(change: () -> Unit) { change(); draw() }
            override fun said(text: String) = shown { faces.said(text) }
            override fun began(at: Long) = shown { faces.began(at) }
            override fun step(step: Step) = shown { faces.step(step) }
            override fun took(note: String) = shown { faces.took(note) }
            override fun queued() = shown { faces.queued() }
            override fun ended(ending: Ending) = shown { faces.ended(ending) }
            override fun dropped() = shown { faces.dropped() }
            override fun stopped() = shown { faces.stopped() }
        }
    }

    companion object {
        /** The agent's id in the frames of the autopilot, which no server gives out. */
        const val AGENT = "fsb-voice"
        /** The microphone cannot be had: the permission is gone, or Android took it away. */
        const val NO_MICROPHONE = "microphone"
        private const val LEAVE_MS = 30_000L
        private const val TAKE_MS = 3_000L
    }
}
