package com.fullselfbrowsing.phone.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import java.io.Closeable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The owner reads aloud, and their voice is learnt from it ([VoiceLearner]). It joins the microphone, the speaker model and
 * a thread of its own. The sound goes nowhere: it is neither kept nor sent, and no word of it is written down.
 *
 * It begins with [start], ends by itself, also when nobody reads, and [close] ends it at once. One for each time.
 */
internal class VoiceRecording(context: Context) : Closeable {
    sealed interface State {
        /** [ms] of the voice are learnt, of [VoiceLearner.SAVED_MS]. [silenced]: another app has the microphone, and nothing comes of it. */
        data class Reading(val ms: Int, val silenced: Boolean = false) : State
        class Learnt(val print: FloatArray) : State
        /** No one voice came of it. */
        data object Failed : State
        /** The microphone did not open, or was taken away. */
        data object Deaf : State
        /** The speaker model does not run on this phone. */
        data object Broken : State
    }

    private val app = context.applicationContext
    private val audio = app.getSystemService(AudioManager::class.java)
    private val thread = HandlerThread("fsb-voice-setup").apply { start() }
    private val handler = Handler(thread.looper)
    private val shown = MutableStateFlow<State>(State.Reading(0))
    val state: StateFlow<State> = shown

    /** Of the thread, and so is the rest. */
    private var over = false
    private var learnt = 0
    private var silenced = false
    /** A screen reader speaks, or did up to [againAt]. The sentences are read out to whoever cannot see them, by a voice that is not theirs. */
    private var readOut = false
    private var againAt = 0L
    private val speaker = SpeakerThread(open = { SpeakerModel.open(app) }, post = { handler.post(it) })
    private val later = Later { ms, then ->
        val due = Runnable { then() }
        handler.postDelayed(due, ms)
        Pending { handler.removeCallbacks(due) }
    }
    private val learner: VoiceLearner = VoiceLearner(speaker, later, object : VoiceLearner.Show {
        override fun learnt(ms: Int) { learnt = ms; tell() }
        // Another app that keeps the microphone is no noisy room.
        override fun done(print: FloatArray?) = end(if (print != null) State.Learnt(print) else if (silenced) State.Deaf else State.Failed)
        override fun broken() = end(State.Broken)
    })
    private val microphone: Microphone = Microphone(
        onFrame = { frame -> handler.post { if (!readOut && SystemClock.uptimeMillis() >= againAt) learner.frame(frame) } },
        onSilenced = { away -> handler.post { silenced = away; tell() } },
        playing = { learner.second },
        onLost = { handler.post { end(State.Deaf) } },
    )
    /** Whatever plays is no part of the voice, so it pauses meanwhile. */
    private val quiet = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE).build()
    private val players = object : AudioManager.AudioPlaybackCallback() {
        override fun onPlaybackConfigChanged(configs: List<AudioPlaybackConfiguration>) = heed(configs)
    }

    fun start() {
        now = this
        handler.post {
            if (over) return@post
            audio?.requestAudioFocus(quiet)
            audio?.registerAudioPlaybackCallback(players, handler)
            audio?.activePlaybackConfigurations?.let(::heed)
            if (microphone.open()) speaker.warm() else end(State.Deaf)
        }
    }

    private fun tell() {
        if (!over) shown.value = State.Reading(learnt, silenced)
    }

    private fun heed(configs: List<AudioPlaybackConfiguration>) {
        val speaks = configs.any { it.audioAttributes.usage == AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY }
        if (speaks == readOut) return
        readOut = speaks
        if (speaks) learner.gap() else againAt = SystemClock.uptimeMillis() + ECHO_MS
    }

    override fun close() {
        handler.post { end(null) }
        gone()
    }

    /** One that ends late does not count out the next one. */
    private fun gone() = synchronized(VoiceRecording) { if (now === this) now = null }

    private fun end(last: State?) {
        if (over) return
        over = true
        microphone.close()
        learner.close()
        speaker.close()
        audio?.unregisterAudioPlaybackCallback(players)
        audio?.abandonAudioFocusRequest(quiet)
        gone()
        if (last != null) shown.value = last
        thread.quitSafely()
    }

    companion object {
        /** What the microphone still hears of a voice from the speaker after it has ended. */
        private const val ECHO_MS = 300L

        @Volatile private var now: VoiceRecording? = null
        /** The owner's voice is being recorded: no agent may leave the page, and no talk begins. */
        val on: Boolean get() = now != null
    }
}
