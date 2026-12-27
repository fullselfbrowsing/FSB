package com.fullselfbrowsing.phone.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Process
import kotlin.math.max

/**
 * Which way the microphone is opened. Android takes the phone's own sound out of what it hears only on the way it opens
 * for a call: on the way for speech, a phone such as the S24 leaves its echo canceller off, whatever effect an app asks
 * for. A video on the speaker was then heard louder than the user, and its words covered theirs (261225-mdm).
 *
 * The way for a call is taken while the phone plays sound, at once, and left [KEEP_MS] after the last of it, so that the
 * pause between two songs changes nothing. The rest of the time it is the way for speech, on which Android lets an
 * accessibility service listen even while a camera records.
 */
internal class EarChoice {
    private var quietMs = Int.MAX_VALUE / 2

    /** Whether the way for a call is right now, [passedMs] after the last time this was asked. */
    fun call(playing: Boolean, passedMs: Int): Boolean {
        quietMs = if (playing) 0 else minOf(quietMs + passedMs, Int.MAX_VALUE / 2)
        return quietMs < KEEP_MS
    }

    companion object {
        const val EVERY_MS = 500
        const val KEEP_MS = 5_000
    }
}

/**
 * The phone's microphone in frames of 20 ms, from -1 to 1, with the echo and the room's noise taken out where the phone
 * can. Nothing is kept: a frame is handed on and forgotten.
 *
 * [EarChoice] says for what it is opened, and it is opened anew when that changes. A phone call takes the microphone
 * away, and what comes then is silence, which is not handed on ([onSilenced]). Neither way of opening it takes it from
 * another app: Android leaves accessibility services out when it chooses who is heard.
 */
internal class Microphone(
    /** On the microphone's own thread. */
    private val onFrame: (FloatArray) -> Unit,
    /** Android took the microphone away for another app, or gave it back. */
    private val onSilenced: (Boolean) -> Unit = {},
    /** Whether the phone plays sound now. Asked on the microphone's thread too. */
    private val playing: () -> Boolean = { false },
    /** It listens: on the way for a call or for speech, and whether an echo canceller is on it. */
    private val onOpen: (call: Boolean, canceller: Boolean) -> Unit = { _, _ -> },
    /** The microphone stopped by itself, and gives nothing more. */
    private val onLost: () -> Unit,
) {
    /** The microphone as it is open now. */
    private class Ear(val record: AudioRecord, val call: Boolean, val effects: List<AudioEffect>)

    @Volatile private var ear: Ear? = null
    @Volatile private var silenced = false
    /** The phone refused the other way once, so this one stays. On the microphone's own thread. */
    private var fixed = false

    private val watcher = object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
            val open = ear?.record ?: return
            silence(configs.any { it.clientAudioSessionId == open.audioSessionId && it.isClientSilenced })
        }
    }

    private fun silence(now: Boolean) {
        if (now == silenced) return
        silenced = now
        onSilenced(now)
    }

    /** Whether it listens now. False without the permission, and when Android will not open it. */
    fun open(): Boolean {
        if (ear != null) return true
        val choice = EarChoice()
        val first = listen(choice.call(playing(), 0)) ?: return false
        silenced = false
        ear = first
        first.record.registerAudioRecordingCallback(Runnable::run, watcher)
        Thread({ run(first, choice) }, "fsb-microphone").start()
        return true
    }

    /** Off at once. No frame comes after it. */
    fun close() {
        synchronized(this) {
            val open = ear ?: return
            ear = null
            runCatching { open.record.unregisterAudioRecordingCallback(watcher) }
            runCatching { open.record.stop() } // ends the read, and with it the thread, which lets go of the rest
        }
    }

    /** Opens it for a [call] or for speech, or the other way where the phone refuses the first. */
    private fun listen(call: Boolean): Ear? = (record(call) ?: record(!call))?.also { made ->
        onOpen(made.call, made.effects.any { it is AcousticEchoCanceler && it.enabled })
    }

    @SuppressLint("MissingPermission") // asked by the caller; without it the record does not initialize
    private fun record(call: Boolean): Ear? {
        val least = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (least <= 0) return null
        val made = runCatching {
            AudioRecord.Builder()
                .setAudioSource(if (call) MediaRecorder.AudioSource.VOICE_COMMUNICATION else MediaRecorder.AudioSource.VOICE_RECOGNITION)
                .setAudioFormat(AudioFormat.Builder().setSampleRate(SAMPLE_RATE).setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(max(least, SAMPLE_RATE)) // half a second of room, for a busy phone
                .setPrivacySensitive(false) // the way for a call would keep the microphone from every other app
                .build()
        }.getOrNull() ?: return null
        if (made.state != AudioRecord.STATE_INITIALIZED) {
            made.release()
            return null
        }
        val open = Ear(made, call, clean(made.audioSessionId))
        runCatching { made.startRecording() }
        if (made.recordingState == AudioRecord.RECORDSTATE_RECORDING) return open
        release(open)
        return null
    }

    private fun clean(session: Int): List<AudioEffect> {
        val effects = mutableListOf<AudioEffect>()
        fun use(effect: () -> AudioEffect?) = runCatching { effect()?.also { it.enabled = true } }.getOrNull()?.let(effects::add)
        if (AcousticEchoCanceler.isAvailable()) use { AcousticEchoCanceler.create(session) }
        if (NoiseSuppressor.isAvailable()) use { NoiseSuppressor.create(session) }
        if (AutomaticGainControl.isAvailable()) use { AutomaticGainControl.create(session) }
        return effects
    }

    private fun release(ear: Ear) {
        ear.effects.forEach { effect -> runCatching { effect.release() } }
        ear.record.release()
    }

    private fun run(first: Ear, choice: EarChoice) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        var mine = first
        while (read(mine, choice)) mine = change(mine) ?: break
        val lost = synchronized(this) { (ear === mine).also { if (it) ear = null } }
        release(mine)
        if (lost) onLost()
    }

    /** Hands on what [mine] hears. True when it is to be opened the other way, false when it ended. */
    private fun read(mine: Ear, choice: EarChoice): Boolean {
        val samples = ShortArray(FRAME_SAMPLES)
        var passed = 0
        while (ear === mine) {
            var got = 0
            while (got < samples.size) {
                val count = mine.record.read(samples, got, samples.size - got)
                if (count <= 0) return false
                got += count
            }
            if (ear === mine && !silenced) onFrame(FloatArray(samples.size) { samples[it] / 32_768f })
            passed += FRAME_MS
            if (passed < EarChoice.EVERY_MS) continue
            if (choice.call(playing(), passed) != mine.call && !fixed) return true
            passed = 0
        }
        return false
    }

    /**
     * The other way in place of [old], or null when it was closed meanwhile or nothing opens any more. On a phone that
     * refuses the other way the old one opens again, and stays.
     */
    private fun change(old: Ear): Ear? {
        synchronized(this) {
            if (ear !== old) return null
            runCatching { old.record.unregisterAudioRecordingCallback(watcher) }
            runCatching { old.record.stop() }
            val next = listen(!old.call) ?: return null
            fixed = next.call == old.call
            ear = next
            release(old)
            next.record.registerAudioRecordingCallback(Runnable::run, watcher)
            silence(false)
            return next
        }
    }
}
