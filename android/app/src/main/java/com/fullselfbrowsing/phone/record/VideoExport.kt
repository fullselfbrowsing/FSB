package com.fullselfbrowsing.phone.record

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLExt
import android.opengl.GLES20
import android.opengl.GLUtils
import android.view.Surface
import java.io.FileDescriptor
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** How a recording becomes a video: its size in pixels, how many frames, and how many bits a second. */
internal data class VideoPlan(val width: Int, val height: Int, val frames: Int, val bitRate: Int) {
    /** The playback time frame [index] shows, in ms. */
    fun shows(index: Int): Long = index * 1_000L / FPS

    /** When frame [index] comes up in the video, in ns. */
    fun startsNs(index: Int): Long = index * 1_000_000_000L / FPS

    /** Roughly what the file will take. */
    val bytes: Long get() = bitRate / 8L * frames / FPS

    companion object {
        const val FPS = 30
        private const val SMALL_SIDE = 1_280

        /**
         * The plans to try for a [durationMs] long recording whose pictures are [width] by [height], best first. An
         * encoder takes even sizes only, and an older one may refuse a tall screen, so a smaller one follows.
         */
        fun of(width: Int, height: Int, durationMs: Long): List<VideoPlan> {
            val frames = (durationMs * FPS / 1_000).toInt().coerceAtLeast(1)
            val long = maxOf(width, height).coerceAtLeast(1)
            return listOf(long, minOf(long, SMALL_SIDE)).distinct().map { side ->
                val w = even(width.toLong() * side / long)
                val h = even(height.toLong() * side / long)
                // A tenth of a bit for each pixel shown: a still screen with a small moving pill needs no more.
                VideoPlan(w, h, frames, (w.toLong() * h * FPS / 10).coerceIn(1_000_000, 12_000_000).toInt())
            }
        }

        private fun even(size: Long): Int = (size.toInt() / 2 * 2).coerceAtLeast(2)
    }
}

/**
 * Writes a recording as an MP4 with the phone's own H.264 encoder. Each of [painters] paints one playback time on a canvas
 * as large as the video. Painting is most of the work, so they paint neighbouring frames at the same time, each on its own
 * thread and always forward in time. The frames go to the encoder in order, each with its own time, so the video runs at
 * the same pace however long it takes to make. One call, on one background thread.
 */
internal class VideoExport(private val plan: VideoPlan, private val painters: List<(Canvas, Long) -> Unit>) {
    /**
     * Writes the whole video to [file]. [step] is called before each frame with how much is done, 0 to 99, and stops the
     * work by throwing.
     */
    fun write(file: FileDescriptor, step: (Int) -> Unit) {
        val format = format(plan)
        val name = MediaCodecList(MediaCodecList.REGULAR_CODECS).findEncoderForFormat(format)
            ?: throw IOException("no encoder for ${plan.width}x${plan.height}")
        val muxer = MediaMuxer(file, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        val codec = try {
            MediaCodec.createByCodecName(name)
        } catch (failure: Exception) {
            muxer.release()
            throw failure
        }
        val movie = Movie(codec, muxer)
        val pictures = ArrayList<Bitmap>()
        val threads = Executors.newFixedThreadPool(painters.size)
        var input: EncoderInput? = null
        try {
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            val surface = EncoderInput(codec.createInputSurface(), plan.width, plan.height).also { input = it }
            codec.start()
            repeat(painters.size) { pictures.add(Bitmap.createBitmap(plan.width, plan.height, Bitmap.Config.ARGB_8888)) }
            val canvases = pictures.map(::Canvas)
            for (start in 0 until plan.frames step painters.size) {
                step((start * 100L / plan.frames).toInt())
                val some = start until minOf(start + painters.size, plan.frames)
                val painted = some.map { index ->
                    threads.submit {
                        canvases[index - start].drawColor(Color.BLACK)
                        painters[index - start](canvases[index - start], plan.shows(index))
                    }
                }
                for (index in some) {
                    painted[index - start].get()
                    surface.show(pictures[index - start], plan.startsNs(index))
                    movie.drain(end = false)
                }
            }
            codec.signalEndOfInputStream()
            movie.drain(end = true)
            movie.finish()
        } finally {
            // Their last frames may still be going when one of them, or the encoder, failed.
            threads.shutdownNow()
            threads.awaitTermination(5, TimeUnit.SECONDS)
            movie.release()
            runCatching { codec.stop() }
            codec.release()
            input?.release()
        }
    }

    /** The encoder's output on its way into the file. */
    private class Movie(private val codec: MediaCodec, private val muxer: MediaMuxer) {
        private val info = MediaCodec.BufferInfo()
        private var track = -1

        /** Moves what the encoder has ready into the file, and with [end] waits for the last of it. */
        fun drain(end: Boolean) {
            var idle = 0
            while (true) {
                val index = codec.dequeueOutputBuffer(info, if (end) WAIT_US else 0)
                when {
                    index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        track = muxer.addTrack(codec.outputFormat)
                        muxer.start()
                    }
                    index >= 0 -> {
                        idle = 0
                        val data = codec.getOutputBuffer(index)
                        // The codec's own settings are already in the format the track was added with.
                        val settings = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
                        if (data != null && info.size > 0 && !settings && track >= 0) muxer.writeSampleData(track, data, info)
                        codec.releaseOutputBuffer(index, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
                    }
                    index == MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if (!end) return
                        if (++idle > MAX_IDLE) throw IOException("the encoder stopped")
                    }
                }
            }
        }

        fun finish() {
            if (track < 0) throw IOException("the encoder made nothing")
            muxer.stop()
        }

        fun release() {
            runCatching { muxer.release() }
        }
    }

    private companion object {
        const val WAIT_US = 10_000L
        /** Ten seconds without the last frames means they are not coming. */
        const val MAX_IDLE = 1_000

        fun format(plan: VideoPlan): MediaFormat =
            MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, plan.width, plan.height).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, plan.bitRate)
                setInteger(MediaFormat.KEY_FRAME_RATE, VideoPlan.FPS)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709)
                setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED)
                setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
            }
    }
}

/**
 * The encoder's input surface with OpenGL on it, which is what lets each picture carry its own time: a canvas locked on
 * the surface would stamp it with the clock. Used on the thread that made it.
 */
private class EncoderInput(private val surface: Surface, private val width: Int, private val height: Int) {
    private val display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
    private var context = EGL14.EGL_NO_CONTEXT
    private var window = EGL14.EGL_NO_SURFACE
    private var texture = 0
    private var sized = false

    init {
        try {
            open()
        } catch (failure: Throwable) {
            release()
            throw failure
        }
    }

    private fun open() {
        val version = IntArray(2)
        check(EGL14.eglInitialize(display, version, 0, version, 1), "initialize")
        val configs = arrayOfNulls<EGLConfig>(1)
        val count = IntArray(1)
        val wanted = intArrayOf(
            EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE,
        )
        check(EGL14.eglChooseConfig(display, wanted, 0, configs, 0, 1, count, 0) && count[0] > 0, "config")
        context = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT,
            intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
        check(context != EGL14.EGL_NO_CONTEXT, "context")
        window = EGL14.eglCreateWindowSurface(display, configs[0], surface, intArrayOf(EGL14.EGL_NONE), 0)
        check(window != EGL14.EGL_NO_SURFACE, "surface")
        check(EGL14.eglMakeCurrent(display, window, window, context), "current")

        val program = GLES20.glCreateProgram()
        GLES20.glAttachShader(program, shader(GLES20.GL_VERTEX_SHADER, VERTEX))
        GLES20.glAttachShader(program, shader(GLES20.GL_FRAGMENT_SHADER, FRAGMENT))
        GLES20.glLinkProgram(program)
        GLES20.glUseProgram(program)
        val names = IntArray(1)
        GLES20.glGenTextures(1, names, 0)
        texture = names[0]
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texture)
        for (filter in intArrayOf(GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_TEXTURE_MAG_FILTER)) {
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, filter, GLES20.GL_NEAREST)
        }
        for (edge in intArrayOf(GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_TEXTURE_WRAP_T)) {
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, edge, GLES20.GL_CLAMP_TO_EDGE)
        }
        val corners = GLES20.glGetAttribLocation(program, "corner")
        GLES20.glEnableVertexAttribArray(corners)
        GLES20.glVertexAttribPointer(corners, 2, GLES20.GL_FLOAT, false, 0, CORNERS)
        GLES20.glViewport(0, 0, width, height)
    }

    /** Sends [picture] to the encoder as the frame that comes up at [atNs]. */
    fun show(picture: Bitmap, atNs: Long) {
        if (sized) GLUtils.texSubImage2D(GLES20.GL_TEXTURE_2D, 0, 0, 0, picture)
        else GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, picture, 0)
        sized = true
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
        EGLExt.eglPresentationTimeANDROID(display, window, atNs)
        check(EGL14.eglSwapBuffers(display, window), "swap")
    }

    fun release() {
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        if (window != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, window)
        if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
        surface.release()
    }

    private fun shader(type: Int, source: String): Int {
        val shader = GLES20.glCreateShader(type)
        GLES20.glShaderSource(shader, source)
        GLES20.glCompileShader(shader)
        return shader
    }

    private fun check(done: Boolean, what: String) {
        if (!done) throw IOException("egl $what ${EGL14.eglGetError()}")
    }

    private companion object {
        /** From `eglext.h`: the config's surfaces can go to a video encoder. */
        const val EGL_RECORDABLE_ANDROID = 0x3142
        // A bitmap's first row is its top and a texture's is its foot, so the picture is turned over here.
        const val VERTEX = "attribute vec2 corner; varying vec2 at;" +
            "void main() { gl_Position = vec4(corner, 0.0, 1.0); at = vec2(corner.x + 1.0, 1.0 - corner.y) / 2.0; }"
        const val FRAGMENT = "precision mediump float; varying vec2 at; uniform sampler2D picture;" +
            "void main() { gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0); }"
        val CORNERS: ByteBuffer = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).apply {
            asFloatBuffer().put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f))
        }
    }
}
