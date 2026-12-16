package com.fullselfbrowsing.phone.act

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.view.Display
import androidx.core.graphics.scale
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit

object ScreenshotGrab {
    internal val gate = ScreenshotGate(
        ScreenshotGate.intervalFor(Build.VERSION.SDK_INT), SystemClock::uptimeMillis, Thread::sleep,
    )

    /**
     * The agent's capture. It waits out the system's screenshot interval, so a recorded still never costs it one.
     * With [quietly], the request runs on the main thread with FSB's overlay cleared, the way the extension hides
     * its overlays unless the agent asks for them.
     */
    fun grab(service: AccessibilityService, quietly: (((resume: () -> Unit) -> Unit) -> Unit)? = null): String? {
        if (Looper.myLooper() == Looper.getMainLooper()) return null
        var shot = Shot.NONE
        for (attempt in 0 until 3) {
            gate.acquire()
            val pending = Pending()
            if (quietly == null) {
                send(service, service.mainExecutor, pending::deliver)
            } else {
                quietly { resume ->
                    // The request goes out once the overlay has cleared, which may be after the reserved slot.
                    gate.stamp()
                    send(service, direct) { taken ->
                        resume()
                        pending.deliver(taken)
                    }
                }
            }
            shot = pending.await()
            if (!shot.tooSoon) break
            if (attempt == 1) gate.widen()
        }
        val bitmap = shot.bitmap ?: return null
        val stream = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 70, stream)
        bitmap.recycle()
        return Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
    }

    /**
     * The session recorder's capture. It gives way to the agent: inside the system's interval it takes nothing.
     * [quietly] runs the request on the main thread with the live overlay cleared. [taken] is called as soon as
     * the screen has been read, before the picture is encoded.
     */
    internal fun still(
        service: AccessibilityService,
        quietly: ((resume: () -> Unit) -> Unit) -> Unit,
        taken: () -> Unit = {},
    ): StillResult {
        if (Looper.myLooper() == Looper.getMainLooper() || !gate.tryAcquire()) return StillResult.Skipped
        val pending = Pending()
        quietly { resume ->
            gate.stamp()
            send(service, direct) { shot ->
                resume()
                taken()
                pending.deliver(shot)
            }
        }
        val shot = pending.await()
        if (shot.tooSoon) {
            gate.widen()
            return StillResult.Skipped
        }
        val bitmap = shot.bitmap ?: return StillResult.Failed
        val stream = ByteArrayOutputStream()
        val encoded = bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, STILL_QUALITY, stream)
        bitmap.recycle()
        return if (encoded) StillResult.Shot(stream.toByteArray(), shot.width, shot.height) else StillResult.Failed
    }

    private fun send(service: AccessibilityService, executor: Executor, deliver: (Shot) -> Unit) {
        try {
            service.takeScreenshot(
                Display.DEFAULT_DISPLAY,
                executor,
                object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(screenshot: AccessibilityService.ScreenshotResult) {
                        deliver(runCatching { scaled(screenshot) }.getOrDefault(Shot.NONE))
                    }

                    override fun onFailure(errorCode: Int) {
                        deliver(Shot(null, errorCode == AccessibilityService.ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT))
                    }
                },
            )
        } catch (_: Exception) {
            deliver(Shot.NONE)
        }
    }

    private fun scaled(screenshot: AccessibilityService.ScreenshotResult): Shot {
        val buffer = screenshot.hardwareBuffer
        val hardware = try {
            Bitmap.wrapHardwareBuffer(buffer, screenshot.colorSpace)
        } finally {
            buffer.close()
        } ?: return Shot.NONE
        val software = hardware.copy(Bitmap.Config.ARGB_8888, false) ?: hardware
        if (software !== hardware) hardware.recycle()
        val sourceWidth = software.width
        val sourceHeight = software.height
        val width = ScreenshotPolicy.WIDTH
        val height = ((sourceHeight * (width.toFloat() / sourceWidth.coerceAtLeast(1))).toInt()).coerceAtLeast(1)
        val scaled = if (sourceWidth == width) software else software.scale(width, height)
        if (scaled !== software) software.recycle()
        return Shot(scaled, false, sourceWidth, sourceHeight)
    }

    /** A screenshot, or why there is none. [width] and [height] are the screen's, before scaling. */
    private class Shot(val bitmap: Bitmap?, val tooSoon: Boolean, val width: Int = 0, val height: Int = 0) {
        companion object {
            val NONE = Shot(null, false)
        }
    }

    private class Pending {
        private val latch = CountDownLatch(1)
        private var shot: Shot? = null
        private var closed = false

        @Synchronized
        fun deliver(value: Shot) {
            // A screenshot that arrives after the wait ended has no reader.
            if (closed) value.bitmap?.recycle() else shot = value
            latch.countDown()
        }

        fun await(): Shot {
            latch.await(3, TimeUnit.SECONDS)
            return synchronized(this) {
                closed = true
                shot ?: Shot.NONE
            }
        }
    }

    /** The recorder copies and scales on the thread that delivers the screenshot, not on the main thread. */
    private val direct = Executor { it.run() }
    private const val STILL_QUALITY = 60
}
