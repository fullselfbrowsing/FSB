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
 * The phone's microphone in frames of 20 ms, from -1 to 1, with the echo and the room's noise taken out where the phone
 * can. Nothing is kept: a frame is handed on and forgotten.
 *
 * The source is the one for speech. Android gives it to an app with an accessibility service even while another app
 * listens too, such as a camera. A phone call takes the microphone away, and what comes then is silence, which is not
 * handed on ([onSilenced]).
 */
internal class Microphone(
    /** On the microphone's own thread. */
    private val onFrame: (FloatArray) -> Unit,
    /** Android took the microphone away for another app, or gave it back. */
    private val onSilenced: (Boolean) -> Unit = {},
    /** The microphone stopped by itself, and gives nothing more. */
    private val onLost: () -> Unit,
) {
    @Volatile private var record: AudioRecord? = null
    @Volatile private var silenced = false
    private val effects = mutableListOf<AudioEffect>()

    private val watcher = object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
            val open = record ?: return
            val now = configs.any { it.clientAudioSessionId == open.audioSessionId && it.isClientSilenced }
            if (now == silenced) return
            silenced = now
            onSilenced(now)
        }
    }

    /** Whether it listens now. False without the permission, and when Android will not open it. */
    @SuppressLint("MissingPermission") // asked by the caller; without it the record does not initialize
    fun open(): Boolean {
        if (record != null) return true
        val least = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (least <= 0) return false
        val made = runCatching {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, max(least, SAMPLE_RATE)) // half a second of room, for a busy phone
        }.getOrNull() ?: return false
        if (made.state != AudioRecord.STATE_INITIALIZED) {
            made.release()
            return false
        }
        clean(made.audioSessionId)
        runCatching { made.startRecording() }
        if (made.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            release(made)
            return false
        }
        record = made
        silenced = false
        made.registerAudioRecordingCallback(Runnable::run, watcher)
        Thread({ read(made) }, "fsb-microphone").start()
        return true
    }

    /** Off at once. No frame comes after it. */
    fun close() {
        val open = record ?: return
        record = null
        runCatching { open.unregisterAudioRecordingCallback(watcher) }
        runCatching { open.stop() } // ends the read, and with it the thread, which lets go of the rest
    }

    private fun clean(session: Int) {
        fun use(effect: () -> AudioEffect?) = runCatching { effect()?.also { it.enabled = true } }.getOrNull()?.let(effects::add)
        if (AcousticEchoCanceler.isAvailable()) use { AcousticEchoCanceler.create(session) }
        if (NoiseSuppressor.isAvailable()) use { NoiseSuppressor.create(session) }
        if (AutomaticGainControl.isAvailable()) use { AutomaticGainControl.create(session) }
    }

    private fun release(record: AudioRecord) {
        effects.forEach { effect -> runCatching { effect.release() } }
        effects.clear()
        record.release()
    }

    private fun read(open: AudioRecord) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        val samples = ShortArray(FRAME_SAMPLES)
        try {
            while (record === open) {
                var got = 0
                while (got < samples.size) {
                    val count = open.read(samples, got, samples.size - got)
                    if (count <= 0) return
                    got += count
                }
                if (record === open && !silenced) onFrame(FloatArray(samples.size) { samples[it] / 32_768f })
            }
        } finally {
            val lost = record === open
            if (lost) record = null
            release(open)
            if (lost) onLost()
        }
    }
}
