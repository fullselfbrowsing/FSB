package com.fullselfbrowsing.phone.act

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.view.Display
import androidx.annotation.RequiresApi
import androidx.core.graphics.scale
import com.fullselfbrowsing.phone.project.Bounds
import com.fullselfbrowsing.phone.project.CaptureMask
import com.fullselfbrowsing.phone.project.ShownWindows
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
     * its overlays unless the agent asks for them. [mask] is read before the request and again once the picture is
     * back: every window either read names is painted black before the picture is encoded, and a refusal from either
     * read means no picture. [shortEdge] is the picture's short side from Settings; a smaller screen is never scaled up.
     * [part] keeps only that part of the screen (quick task 261221-6gm). It is cut from the full-size picture once the
     * windows are painted, so it is as sharp as the screen up to [shortEdge], and nothing painted out comes back.
     * With [behind], FSB's overlay is up and stays up: the picture is put together from the windows under it. When that
     * gives none, the next try clears the overlay as [quietly] does, but never the privacy screen.
     */
    internal fun grab(
        service: AccessibilityService,
        quietly: (((resume: () -> Unit) -> Unit) -> Unit)? = null,
        mask: () -> CaptureMask = { CaptureMask.NONE },
        shortEdge: Int = ScreenshotPolicy.WIDTH,
        part: Bounds? = null,
        behind: Behind? = null,
    ): Captured? {
        if (Looper.myLooper() == Looper.getMainLooper()) return null
        val before = mask() as? CaptureMask.Paint ?: return null
        val size = { w: Int, h: Int -> if (part == null) ScreenshotPolicy.agentSize(w, h, shortEdge) else w to h }
        var shot: Shot
        var windows = behind
        var early = 0
        while (true) {
            gate.acquire()
            val pending = Pending()
            val under = windows
            if (under != null) {
                sendBehind(service, under, size, pending::deliver)
            } else if (quietly == null) {
                send(service, service.mainExecutor, size, pending::deliver)
            } else {
                quietly { resume ->
                    // The request goes out once the overlay has cleared, which may be after the reserved slot.
                    gate.stamp()
                    send(service, direct, size) { taken ->
                        resume()
                        pending.deliver(taken)
                    }
                }
            }
            shot = pending.await()
            if (shot.tooSoon) {
                early += 1
                if (early == 2) gate.widen()
                if (early == 3) break
            } else {
                if (shot.bitmap != null || under == null || under.cover) break
                windows = null
            }
        }
        val painted = masked(shot, before, mask()) ?: return null
        val bitmap = if (part == null) painted else cut(painted, part, shortEdge) ?: return null
        val stream = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 70, stream)
        val captured = Captured(Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP), bitmap.width, bitmap.height)
        bitmap.recycle()
        return captured
    }

    /** [part] of a full-size picture, scaled as a whole one is, or null when none of it is on the picture. */
    private fun cut(whole: Bitmap, part: Bounds, shortEdge: Int): Bitmap? {
        val area = ScreenshotPolicy.inside(part, Bounds(0, 0, whole.width, whole.height))
        if (area == null) {
            whole.recycle()
            return null
        }
        val piece = Bitmap.createBitmap(whole, area.left, area.top, area.right - area.left, area.bottom - area.top)
        if (piece !== whole) whole.recycle()
        val (width, height) = ScreenshotPolicy.agentSize(piece.width, piece.height, shortEdge)
        val scaled = if (piece.width == width && piece.height == height) piece else piece.scale(width, height)
        if (scaled !== piece) piece.recycle()
        return scaled
    }

    /**
     * The session recorder's capture. It gives way to the agent: inside the system's interval it takes nothing.
     * [quietly] runs the request on the main thread with the live overlay cleared. [taken] is called as soon as
     * the screen has been read, before the picture is encoded. [mask] is read as for [grab]; a refusal fails the still.
     * [wide] is how many pixels the picture is across, from Settings. [behind] is as for [grab], but a still never
     * clears the overlay when the windows give no picture: it is skipped, and the next one catches up.
     */
    internal fun still(
        service: AccessibilityService,
        quietly: ((resume: () -> Unit) -> Unit) -> Unit,
        taken: () -> Unit = {},
        mask: () -> CaptureMask = { CaptureMask.NONE },
        wide: Int = ScreenshotPolicy.WIDTH,
        behind: Behind? = null,
    ): StillResult {
        if (Looper.myLooper() == Looper.getMainLooper()) return StillResult.Skipped
        val before = mask() as? CaptureMask.Paint ?: return StillResult.Failed
        if (!gate.tryAcquire()) return StillResult.Skipped
        val pending = Pending()
        val size = { w: Int, h: Int -> ScreenshotPolicy.stillSize(w, h, wide) }
        if (behind != null) {
            gate.stamp()
            sendBehind(service, behind, size) { shot ->
                taken()
                pending.deliver(shot)
            }
        } else quietly { resume ->
            gate.stamp()
            send(service, direct, size) { shot ->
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
        if (shot.bitmap == null && behind != null && !behind.cover) return StillResult.Skipped
        val bitmap = masked(shot, before, mask()) ?: return StillResult.Failed
        val stream = ByteArrayOutputStream()
        val encoded = bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, STILL_QUALITY, stream)
        bitmap.recycle()
        return if (encoded) StillResult.Shot(stream.toByteArray(), shot.width, shot.height) else StillResult.Failed
    }

    /**
     * The picture with every window [before] and [after] name painted black, or null, with the picture recycled, when
     * [after] refuses or the rectangles cannot be placed on it. Review CR-01 of quick task 261216-600.
     */
    private fun masked(shot: Shot, before: CaptureMask.Paint, after: CaptureMask): Bitmap? {
        val bitmap = shot.bitmap ?: return null
        val rects = (after as? CaptureMask.Paint)?.let { painted ->
            ShownWindows.pixels((before + painted).rects, shot.width, shot.height, bitmap.width, bitmap.height)
        }
        if (rects == null) {
            bitmap.recycle()
            return null
        }
        if (rects.isEmpty()) return bitmap
        val target = if (bitmap.isMutable) bitmap else bitmap.copy(Bitmap.Config.ARGB_8888, true)
        if (target !== bitmap) bitmap.recycle()
        if (target == null) return null
        val canvas = Canvas(target)
        val black = Paint().apply {
            color = Color.BLACK
            style = Paint.Style.FILL
        }
        rects.forEach { canvas.drawRect(it.left.toFloat(), it.top.toFloat(), it.right.toFloat(), it.bottom.toFloat(), black) }
        return target
    }

    private fun send(
        service: AccessibilityService,
        executor: Executor,
        size: (Int, Int) -> Pair<Int, Int>,
        deliver: (Shot) -> Unit,
    ) {
        try {
            service.takeScreenshot(
                Display.DEFAULT_DISPLAY,
                executor,
                object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(screenshot: AccessibilityService.ScreenshotResult) {
                        deliver(runCatching { scaled(screenshot, size) }.getOrDefault(Shot.NONE))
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

    /**
     * The picture under FSB's overlay, which Android's screenshot would show too: one picture of each window, put where
     * the window is. An app or keyboard that cannot be taken means no picture, and a secure one is as [WindowParts.whole]
     * says. What is behind a menu or a dialog is asked for only when it shows, and the ground is black where nothing answers.
     */
    private fun sendBehind(
        service: AccessibilityService,
        behind: Behind,
        size: (Int, Int) -> Pair<Int, Int>,
        deliver: (Shot) -> Unit,
    ) {
        val screen = behind.screen()
        val parts = behind.parts().sortedBy { it.layer }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || screen == null || parts.none { it.needed }) {
            deliver(Shot.NONE)
            return
        }
        WindowShots(parts, PARTS_WAIT_MS) { taken, tooSoon ->
            if (tooSoon || !WindowParts.whole(parts, taken, behind.cover)) {
                taken.forEach { it.picture?.recycle() }
                deliver(Shot(null, tooSoon))
                return@WindowShots
            }
            val front = runCatching { together(screen, parts.zip(taken)) }.getOrNull()
            if (front == null) {
                deliver(Shot.NONE)
                return@WindowShots
            }
            val open = WindowParts.open(front.width, front.height) { x, y -> Color.alpha(front.getPixel(x, y)) }
            val under = if (open) runCatching(behind.under).getOrDefault(emptyList()) else emptyList()
            if (under.isEmpty()) {
                deliver(runCatching { grounded(front, null, size) }.getOrDefault(Shot.NONE))
                return@WindowShots
            }
            WindowShots(under, UNDER_WAIT_MS) { below, _ ->
                // One that cannot be drawn hides what is behind it: a page the app has left must not show through.
                val seen = under.zip(below).takeLastWhile { it.second.picture != null }
                below.forEach { one -> if (seen.none { it.second === one }) one.picture?.recycle() }
                val back = runCatching { together(screen, seen) }.getOrNull()
                deliver(runCatching { grounded(front, back, size) }.getOrDefault(Shot.NONE))
            }.send(service)
        }.send(service)
    }

    /**
     * One picture of each of [parts], each answered on a thread of its own choosing. [done] has them once, in their order,
     * and recycles them: when the last one is in, or after [within] with what is there. A frozen or hung app never answers.
     */
    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private class WindowShots(
        private val parts: List<WindowPart>,
        private val within: Long,
        private val done: (taken: List<Taken<Bitmap>>, tooSoon: Boolean) -> Unit,
    ) {
        private val taken = arrayOfNulls<Taken<Bitmap>>(parts.size)
        private var waiting = parts.size
        private var tooSoon = false
        @Volatile private var over = false

        fun send(service: AccessibilityService) {
            // Not put together on the main thread, which is drawing the cover.
            Handler(Looper.getMainLooper()).postDelayed({ if (!over) Thread(::finish, "fsb-picture").start() }, within)
            parts.forEachIndexed { index, part ->
                try {
                    service.takeScreenshotOfWindow(part.id, direct, object : AccessibilityService.TakeScreenshotCallback {
                        override fun onSuccess(screenshot: AccessibilityService.ScreenshotResult) =
                            answered(index, Taken(runCatching { wrapped(screenshot) }.getOrNull()), false)

                        override fun onFailure(errorCode: Int) = answered(
                            index, Taken(null, secure = errorCode == AccessibilityService.ERROR_TAKE_SCREENSHOT_SECURE_WINDOW),
                            errorCode == AccessibilityService.ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT,
                        )
                    })
                } catch (_: Exception) {
                    answered(index, Taken(null), false)
                }
            }
        }

        private fun answered(index: Int, one: Taken<Bitmap>, early: Boolean) {
            val last = synchronized(this) {
                if (over) {
                    one.picture?.recycle()
                    return
                }
                taken[index] = one
                if (early) tooSoon = true
                waiting -= 1
                waiting == 0
            }
            if (last) finish()
        }

        private fun finish() {
            synchronized(this) {
                if (over) return
                over = true
            }
            done(taken.map { it ?: Taken(null) }, tooSoon)
        }
    }

    /**
     * [pictures] on a clear picture of the [screen], lowest first, each where its window is, and a secure window black in
     * its place. It recycles them.
     */
    private fun together(screen: Bounds, pictures: List<Pair<WindowPart, Taken<Bitmap>>>): Bitmap = try {
        val whole = Bitmap.createBitmap(screen.right - screen.left, screen.bottom - screen.top, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(whole)
        val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
        val black = Paint().apply { color = Color.BLACK }
        for ((part, one) in pictures) {
            if (one.secure) canvas.drawRect(
                part.frame.left.toFloat(), part.frame.top.toFloat(), part.frame.right.toFloat(), part.frame.bottom.toFloat(), black,
            )
            val picture = (one.picture ?: continue).copy(Bitmap.Config.ARGB_8888, false) ?: throw IllegalStateException("no copy")
            val at = WindowParts.place(picture.width, picture.height, part.frame)
            canvas.drawBitmap(picture, null, Rect(at.left, at.top, at.right, at.bottom), smooth)
            picture.recycle()
        }
        whole
    } finally {
        pictures.forEach { it.second.picture?.recycle() }
    }

    /** [front] over [back] over black, at [size]'s answer for the screen's size. It recycles both. */
    private fun grounded(front: Bitmap, back: Bitmap?, size: (Int, Int) -> Pair<Int, Int>): Shot {
        val whole = Bitmap.createBitmap(front.width, front.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(whole)
        canvas.drawColor(Color.BLACK)
        for (picture in listOfNotNull(back, front)) {
            canvas.drawBitmap(picture, 0f, 0f, null)
            picture.recycle()
        }
        val (wide, high) = size(whole.width, whole.height)
        val shot = if (whole.width == wide && whole.height == high) whole else whole.scale(wide, high)
        val answer = Shot(shot, false, whole.width, whole.height)
        if (shot !== whole) whole.recycle()
        return answer
    }

    private fun wrapped(screenshot: AccessibilityService.ScreenshotResult): Bitmap? {
        val buffer = screenshot.hardwareBuffer
        return try {
            Bitmap.wrapHardwareBuffer(buffer, screenshot.colorSpace)
        } finally {
            buffer.close()
        }
    }

    /** The screenshot as a software bitmap at [size]'s answer for the screen's size, unscaled when that is the same. */
    private fun scaled(screenshot: AccessibilityService.ScreenshotResult, size: (Int, Int) -> Pair<Int, Int>): Shot {
        val hardware = wrapped(screenshot) ?: return Shot.NONE
        val software = hardware.copy(Bitmap.Config.ARGB_8888, false) ?: hardware
        if (software !== hardware) hardware.recycle()
        val sourceWidth = software.width
        val sourceHeight = software.height
        val (width, height) = size(sourceWidth, sourceHeight)
        val scaled = if (sourceWidth == width && sourceHeight == height) software else software.scale(width, height)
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

    /** How long a picture waits for its windows, well inside what [Pending] waits for the whole of it. */
    private const val PARTS_WAIT_MS = 2_000L

    /** How long it then waits for the windows behind a menu or a dialog. */
    private const val UNDER_WAIT_MS = 200L
}
