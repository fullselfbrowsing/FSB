package com.fullselfbrowsing.phone.voice

import android.content.Context
import java.io.Closeable
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import java.util.concurrent.Executors
import kotlin.math.sqrt
import org.tensorflow.lite.Interpreter

/** Tells voices apart: the signature of the voice in [LockLimits.PIECE] samples, of length 1, or null when there is none to be had. */
internal fun interface VoicePrint {
    fun of(piece: FloatArray): FloatArray?
}

/** [VoicePrint] for the voice's thread: it answers later, there. [done] gets null when it failed. */
internal fun interface VoicePrints {
    fun ask(piece: FloatArray, done: (FloatArray?) -> Unit)
}

/**
 * The speaker model, ReDimNet2-B0 without its sound front end, which is [LogMel]. It runs on the phone, and nothing it is
 * given leaves it. `android/scripts/voice-lock/` says how its file is made. One thread at a time.
 */
internal class SpeakerModel private constructor(private val model: Interpreter) : VoicePrint, Closeable {
    private val picture = ByteBuffer.allocateDirect(LogMel.BANDS * LogMel.steps(LockLimits.PIECE) * Float.SIZE_BYTES).order(ByteOrder.nativeOrder())
    private val told = Array(1) { FloatArray(SIZE) }

    override fun of(piece: FloatArray): FloatArray? {
        require(piece.size == LockLimits.PIECE) { "a piece is ${LockLimits.PIECE} samples, not ${piece.size}" }
        picture.rewind()
        picture.asFloatBuffer().put(LogMel.of(piece))
        model.run(picture, told)
        return unit(told[0])
    }

    override fun close() = model.close()

    companion object {
        const val ASSET = "redimnet2-b0-1500ms.tflite"
        /** How many numbers a signature has. */
        const val SIZE = 192

        /** Whether this build carries the model. Its file is not in git while its licence is open. */
        fun isIn(context: Context): Boolean = runCatching { context.assets.openFd(ASSET).close() }.isSuccess

        /** Null without its file, and on a phone that cannot run it. */
        fun open(context: Context): SpeakerModel? = runCatching {
            val file = context.assets.openFd(ASSET).use { asset ->
                asset.createInputStream().use { it.channel.map(FileChannel.MapMode.READ_ONLY, asset.startOffset, asset.declaredLength) }
            }
            SpeakerModel(Interpreter(file, Interpreter.Options().setNumThreads(1)))
        }.getOrNull()
    }
}

/** [values] at length 1, or null when they are no direction at all. */
internal fun unit(values: FloatArray): FloatArray? {
    val length = sqrt(values.sumOf { it.toDouble() * it })
    if (!length.isFinite() || length < 1e-6) return null
    return FloatArray(values.size) { (values[it] / length).toFloat() }
}

/**
 * The model on a thread of its own, so that neither the microphone nor the voice's thread waits for it. It is opened with
 * the first piece, or by [warm], and [close] lets it go on that same thread, after the piece at hand.
 *
 * [ask], [warm] and [close] are called on the voice's thread, and [post] runs the answers there.
 */
internal class SpeakerThread(private val open: () -> VoicePrint?, private val post: (() -> Unit) -> Unit) : VoicePrints {
    private val worker = lazy { Executors.newSingleThreadExecutor { Thread(it, "fsb-speaker").apply { isDaemon = true } } }
    private var closed = false

    /** Of the worker's thread. */
    private val print = lazy { runCatching(open).getOrNull() }

    fun warm() {
        if (!closed) worker.value.execute { print.value }
    }

    override fun ask(piece: FloatArray, done: (FloatArray?) -> Unit) {
        if (closed) return
        worker.value.execute {
            val told = runCatching { print.value?.of(piece) }.getOrNull()
            post { done(told) }
        }
    }

    fun close() {
        if (closed) return
        closed = true
        if (!worker.isInitialized()) return
        worker.value.execute { if (print.isInitialized()) runCatching { (print.value as? Closeable)?.close() } }
        worker.value.shutdown()
    }
}
