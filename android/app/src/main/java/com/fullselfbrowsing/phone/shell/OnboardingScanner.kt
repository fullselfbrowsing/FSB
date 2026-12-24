package com.fullselfbrowsing.phone.shell

import android.os.Build
import android.util.Log
import android.util.Size
import android.view.View
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size as GeometrySize
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.doOnLayout
import androidx.lifecycle.Observer
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.ColorTransition
import com.fullselfbrowsing.phone.indicator.CssMotion
import com.fullselfbrowsing.phone.indicator.FloatTransition
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/*
 * Pair's finder (android/design/onboarding/html/Main.html lines 89-104 and 296-303; D-15, Pattern 7): the dark box with its
 * four corners, and inside it the back camera, read for the pairing QR by ML Kit on the phone. The camera runs only
 * while Pair is the plane in focus and a scan is live, and it is let go the moment the scan ends: at a read, at a bad
 * code, at a failure, or at a step away, each of which freezes the picture first so the finder flies with it.
 */

/** The finder's metrics, each from its Main.html line. Positions are inside its 1 dp border, from its inner centre. */
internal object FinderSizes {
    /** `.finder{height:286px}` (line 89), its border included. */
    val HEIGHT = 286.dp
    /** `.finder{margin-top:14px}` (line 89). */
    val TOP = 14.dp
    /** `.finder{border-radius:16px}` (line 89). */
    val RADIUS = 16.dp
    /** `.finder{border:1px solid}` (line 89). */
    val BORDER = 1.dp

    /** The ghost QR's svg, `width="80.5" height="92"` (line 298). */
    val GHOST_W = 80.5.dp
    val GHOST_H = 92.dp

    /** `.finder .off{padding:0 64px}` (line 91). */
    val OFF_PADDING = 64.dp
    /** `.finder .off{gap:12px}` (line 91). */
    val OFF_GAP = 12.dp
    /** The camera message's video-slash, `width="32.5" height="26"` (line 299). */
    val OFF_ICON_W = 32.5.dp
    val OFF_ICON_H = 26.dp

    /** `.c{width:30px;height:30px}` (line 93). */
    val CORNER = 30.dp
    /** `.c.a{border-top-width:3px;border-left-width:3px}` (line 94). */
    val CORNER_LINE = 3.dp
    /** `.c.a{border-top-left-radius:6px}` (line 94): the outer curve. The inner one is 6 - 3. */
    val CORNER_RADIUS = 6.dp
    /** `.c.a{left:calc(50% - 106px)}` (line 94), and `.c.g`'s (line 97). */
    val CORNER_START = (-106).dp
    /** `.c.d{left:calc(50% + 76px)}` (line 95), and `.c.e`'s (line 96). */
    val CORNER_END = 76.dp
    /** `.c.a{top:36px}` (line 94), and `.c.d`'s (line 95). */
    val CORNER_TOP = 36.dp
    /** `.c.e{top:218px}` (line 96), and `.c.g`'s (line 97). */
    val CORNER_BOTTOM = 218.dp

    /** `.beam{width:208px}` (line 104). */
    val BEAM_W = 208.dp
    /** `.beam{height:2px}` (line 104). */
    val BEAM_H = 2.dp
    /** `.beam{border-radius:2px}` (line 104), which CSS and Skia both hold to half the beam's height. */
    val BEAM_RADIUS = 2.dp
    /** `.beam{left:calc(50% - 104px)}` (line 104). */
    val BEAM_START = (-104).dp
    /** `.beam{top:41px}` (line 104). */
    val BEAM_TOP = 41.dp
    /** `.beam{box-shadow:0 0 12px var(--primary),...}` (line 104). */
    val BEAM_GLOW = 12.dp
    /** `.beam{box-shadow:...,0 0 26px var(--strong)}` (line 104). */
    val BEAM_HALO = 26.dp

    /**
     * The four corners, a, d, e and g (lines 94-103), at their `left` and `top`, never mirrored, as CSS's `left` is not.
     * Each is drawn as a's band turned by [FinderCorner.quarter] quarter turns, and moves and turns once a code is read.
     */
    val CORNERS: List<FinderCorner> = listOf(
        FinderCorner(CORNER_START, CORNER_TOP, 0, 1.dp, 14.dp, -4f),
        FinderCorner(CORNER_END, CORNER_TOP, 1, (-11).dp, (-5).dp, -4f),
        FinderCorner(CORNER_END, CORNER_BOTTOM, 2, 3.dp, (-10).dp, -3f),
        FinderCorner(CORNER_START, CORNER_BOTTOM, 3, 8.dp, 2.dp, -3f),
    )
}

/**
 * One corner of the finder: its box's start [x] from the inner centre and [top], how many quarter turns clockwise its
 * band is from a's, and its `.finder.sel` transform (lines 100-103), `translate(moveX, moveY) rotate(turn)` about its own
 * centre.
 */
@Immutable
internal class FinderCorner(val x: Dp, val top: Dp, val quarter: Int, val moveX: Dp, val moveY: Dp, val turn: Float)

/**
 * The finder's live preview, held so its picture can be frozen: at a read, a bad code or a step away from Pair. It also
 * keeps when the preview first streamed, which times the blur-in of the live picture and of the frame frozen from it.
 */
@Stable
internal class ScannerHandle {
    /** The live preview while the finder runs the camera, or null. */
    var view: PreviewView? = null

    /** When the preview first streamed, in milliseconds on the frame clock's time base, or null before it has. */
    var streamingAt: Long? by mutableStateOf(null)

    /** The preview's picture now, at the view's size, or null with no camera or before it streams. On the UI thread. */
    fun frame(): ImageBitmap? = runCatching { view?.bitmap }.getOrNull()?.asImageBitmap()
}

/** The ghost QR (line 298) and the camera message's icon (lines 299-300). */
private val GHOST = ObIcon(R.drawable.ic_ob_qrcode, FinderSizes.GHOST_W, FinderSizes.GHOST_H)
private val VIDEO_SLASH = ObIcon(R.drawable.ic_ob_video_slash, FinderSizes.OFF_ICON_W, FinderSizes.OFF_ICON_H)

/** The blur-in's frames: past the blur's .15 + .7 s and the scale's 1.1 s (lines 214-215), with room to land. */
private const val BLUR_IN_MS = 1_250L

/**
 * `.finder` (lines 89-104): the column's width, 286 high and 14 below what is above, a 1 dp border at radius 16 around
 * a fixed near-black fill, everything inside clipped to it. [modifier] is the flight's, inside the 14 above.
 *
 * What it shows for [scan] (UI-SPEC P1-P7):
 * - **The picture.** On the plane in focus while the scan is live, the camera, which nothing else composes (R-8). Else,
 *   while the scan is live, read or bad, [frame], the picture frozen from it, which is what flies. Either blurs in from
 *   the moment the preview streamed (`.cam`, lines 214-215), and is sharp at once when [calm].
 * - **The ghost QR,** idle or failed, and in place of a picture there is none of.
 * - **The camera message,** while the camera is refused (`CAMERA_OFF`) or refused for good (`CAMERA_SHUT`).
 * - **The corners,** white; once a code is read, green, each moved and turned about its own centre, and the border
 *   `primary`, over .25 s `ease` (line 213).
 * - **The beam,** while the scan is live, sweeping 200 down and back, at its top when calm.
 *
 * A bad code plays the recoil once. TalkBack hears only the camera message (UD-9): the result is the button's to say.
 * A decoded QR goes to [onCode] with the frame frozen at it; a camera that does not start or reports an error, or 30
 * frames in a row that cannot be read, to [onFailed].
 */
@Composable
internal fun Finder(
    scan: ScanState,
    frame: ImageBitmap?,
    handle: ScannerHandle,
    calm: Boolean,
    onCode: (raw: String, frame: ImageBitmap?) -> Unit,
    onFailed: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalObPalette.current
    val active = LocalObActive.current
    val live = scan == ScanState.Live
    val found = scan == ScanState.Found
    val bad = scan == ScanState.Bad
    val pictured = live || found || bad
    val camera = active && live
    val still = if (!camera && pictured) frame else null
    val ghost = scan == ScanState.Idle || scan == ScanState.Fail || (pictured && !camera && still == null)
    val message = when (scan) {
        ScanState.Off -> OnboardingCopy.CAMERA_OFF
        ScanState.Shut -> OnboardingCopy.CAMERA_SHUT
        else -> null
    }

    // The border, the corners' colour and their turn (`.finder.sel`, lines 98-103), each its own CSS transition.
    val edgeTo = (if (found) palette.primary else palette.line).toArgb()
    val cornerTo = (if (found) ObFixed.codeRead else ObFixed.onAccent).toArgb()
    val turnTo = if (found) 1f else 0f
    val clock = remember { mutableLongStateOf(0L) }
    val edge = remember { ColorTransition(edgeTo) }
    val corner = remember { ColorTransition(cornerTo) }
    val turn = remember { FloatTransition(turnTo) }
    LaunchedEffect(edgeTo, cornerTo, turnTo, calm) {
        val now = withFrameMillis { it }
        ObMotion.FINDER.drive(edge, edgeTo, now, calm)
        ObMotion.FINDER.drive(corner, cornerTo, now, calm)
        ObMotion.FINDER.drive(turn, turnTo, now, calm)
        clock.longValue = now
        while (edge.running(clock.longValue) || corner.running(clock.longValue) || turn.running(clock.longValue)) {
            withFrameMillis { clock.longValue = it }
        }
    }

    // The recoil (`.finder.no`, line 222): once, on entering bad, never when calm.
    val recoiled = remember { mutableLongStateOf(0L) }
    LaunchedEffect(bad) {
        recoiled.longValue = 0L
        if (!bad || calm) return@LaunchedEffect
        val start = withFrameMillis { it }
        do {
            val t = withFrameMillis { it - start }
            recoiled.longValue = t
        } while (t < ObMotion.RECOIL_MS)
    }

    // The beam's sweep (line 201), from its top each time the camera goes live. Off the plane in focus it holds still.
    val swept = remember { mutableLongStateOf(0L) }
    val sweeping = camera && !calm
    LaunchedEffect(sweeping) {
        if (!sweeping) return@LaunchedEffect
        swept.longValue = 0L
        val start = withFrameMillis { it }
        while (true) withFrameMillis { swept.longValue = it - start }
    }

    // The blur-in (lines 214-215), from the moment the preview streamed, for the live picture and the frame frozen from
    // it alike, so a code read early sharpens on as the design's transition does.
    val streamed = handle.streamingAt
    val sinceStream = remember { mutableLongStateOf(0L) }
    LaunchedEffect(streamed, calm) {
        if (streamed == null) {
            sinceStream.longValue = 0L
            return@LaunchedEffect
        }
        if (calm) return@LaunchedEffect
        do {
            val t = withFrameMillis { (it - streamed).coerceAtLeast(0L) }
            sinceStream.longValue = t
        } while (t < BLUR_IN_MS)
    }

    val outer = RoundedCornerShape(FinderSizes.RADIUS)
    val inner = RoundedCornerShape(FinderSizes.RADIUS - FinderSizes.BORDER)
    Box(
        Modifier
            .padding(top = FinderSizes.TOP)
            .then(modifier)
            .fillMaxWidth()
            .height(FinderSizes.HEIGHT)
            .clearAndSetSemantics { if (message != null) contentDescription = message }
            // The whole finder recoils, its border and fill too, inside the flight's own layer.
            .graphicsLayer {
                val recoil = ObMotion.recoil(recoiled.longValue, calm)
                translationX = recoil.x * density
                scaleX = recoil.scale
                scaleY = recoil.scale
            }
            .drawWithContent {
                val radius = FinderSizes.RADIUS.toPx()
                drawRoundRect(ObFixed.finder, cornerRadius = CornerRadius(radius))
                drawContent()
                val b = FinderSizes.BORDER.toPx()
                drawRoundRect(Color(edge.value(clock.longValue)), Offset(b / 2f, b / 2f),
                    GeometrySize(size.width - b, size.height - b), CornerRadius(radius - b / 2f), style = Stroke(b))
            }
            // CSS's `overflow:hidden` clips at the padding box, inside the border, whose curve is 16 - 1.
            .padding(FinderSizes.BORDER)
            .clip(inner),
    ) {
        if (camera || still != null) {
            Box(
                Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        // A frame frozen before the preview ever streamed has no blur-in to finish.
                        val t = if (handle.streamingAt == null && !camera) Long.MAX_VALUE else sinceStream.longValue
                        val scale = ObMotion.camScale(t, calm)
                        scaleX = scale
                        scaleY = scale
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            // CSS `blur(r)` is a sigma; API 30 has no blur, and the scale still plays (UD-13).
                            val r = CssMotion.skiaRadius(ObMotion.camBlur(t, calm) * density)
                            renderEffect = if (r > 0f) BlurEffect(r, r, TileMode.Decal) else null
                        }
                    },
            ) {
                if (camera) ScannerView(handle, onCode, onFailed)
                else if (still != null) Image(still, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            }
        }
        if (ghost) ObGlyph(GHOST, ObFixed.ghostCode, Modifier.align(Alignment.Center))
        if (message != null) {
            // `.off` (line 91): a centred column, 12 apart, 64 in from each side.
            Column(
                Modifier.fillMaxSize().padding(horizontal = FinderSizes.OFF_PADDING),
                verticalArrangement = Arrangement.spacedBy(FinderSizes.OFF_GAP, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                ObGlyph(VIDEO_SLASH, ObFixed.cameraText)
                BasicText(message, style = obText(13.sp, 19.sp, color = ObFixed.cameraText, align = TextAlign.Center))
            }
        }
        Spacer(
            Modifier
                .fillMaxSize()
                .drawWithCache {
                    val box = FinderSizes.CORNER.toPx()
                    val line = FinderSizes.CORNER_LINE.toPx()
                    val curve = FinderSizes.CORNER_RADIUS.toPx()
                    val band = cornerBand(box, line, curve, (curve - line).coerceAtLeast(0f))
                    val glow = beamPaint(palette.primary, FinderSizes.BEAM_GLOW.toPx())
                    val halo = beamPaint(palette.strong, FinderSizes.BEAM_HALO.toPx())
                    onDrawBehind {
                        val middle = size.width / 2f
                        val now = clock.longValue
                        val tint = Color(corner.value(now))
                        val f = turn.value(now)
                        for (spot in FinderSizes.CORNERS) {
                            translate(middle + spot.x.toPx() + spot.moveX.toPx() * f, spot.top.toPx() + spot.moveY.toPx() * f) {
                                rotate(90f * spot.quarter + spot.turn * f, Offset(box / 2f, box / 2f)) { drawPath(band, tint) }
                            }
                        }
                        if (live) {
                            // `.beam` (line 104) under its two glows, the last-listed shadow drawn first.
                            val left = middle + FinderSizes.BEAM_START.toPx()
                            val top = FinderSizes.BEAM_TOP.toPx() + ObMotion.beamY(swept.longValue, calm).dp.toPx()
                            val right = left + FinderSizes.BEAM_W.toPx()
                            val bottom = top + FinderSizes.BEAM_H.toPx()
                            val r = FinderSizes.BEAM_RADIUS.toPx()
                            drawIntoCanvas {
                                it.nativeCanvas.drawRoundRect(left, top, right, bottom, r, r, halo)
                                it.nativeCanvas.drawRoundRect(left, top, right, bottom, r, r, glow)
                            }
                            drawRoundRect(palette.primary, Offset(left, top), GeometrySize(right - left, bottom - top), CornerRadius(r))
                        }
                    }
                },
        )
    }
}

/**
 * Corner a's band in a [box]-square (`.c.a`, line 94): [line] wide along its top and its start, its outer corner a
 * quarter circle of [outer], its inner one of [inner]. The other corners are this band turned.
 */
private fun cornerBand(box: Float, line: Float, outer: Float, inner: Float): Path = Path().apply {
    moveTo(box, 0f)
    lineTo(outer, 0f)
    arcTo(Rect(0f, 0f, 2f * outer, 2f * outer), 270f, -90f, false)
    lineTo(0f, box)
    lineTo(line, box)
    lineTo(line, line + inner)
    arcTo(Rect(line, line, line + 2f * inner, line + 2f * inner), 180f, 90f, false)
    lineTo(box, line)
    close()
}

/** A beam glow, a CSS `0 0 <blur>` shadow in [color]: the blur's sigma is half of it, as a Skia radius in px (Pitfall 7). */
private fun beamPaint(color: Color, blur: Float): android.graphics.Paint =
    android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color.toArgb()
        val radius = CssMotion.skiaRadius(CssMotion.shadowSigma(blur))
        // A radius of 0 is no blur, and BlurMaskFilter refuses it.
        if (radius > 0f) maskFilter = android.graphics.BlurMaskFilter(radius, android.graphics.BlurMaskFilter.Blur.NORMAL)
    }

/**
 * The back camera inside the finder, as the old scan screen ran it (D-15): a `PreviewView` in COMPATIBLE mode, a TextureView
 * that the flights and the blur-in can scale, fade and blur (A2, A13), filling the finder; and 1080p frames, the latest
 * only, read for QR codes alone on one thread.
 *
 * The camera is bound to the activity's lifecycle while this is composed, so it pauses on App info and comes back with
 * the activity, and it is let go when this leaves: unbound, its state no longer watched, the scanner closed, the thread
 * shut down (T-12-19). The first code read, good or bad, latches it, as the design stops on it; 30 frames in a row that
 * fail latch it as a failure, and so does a camera whose state reports an error, which sends no frame (review WR-55).
 * Only an error's class name is ever written to the system log (T-12-18).
 */
@OptIn(ExperimentalGetImage::class)
@Composable
private fun ScannerView(handle: ScannerHandle, onCode: (raw: String, frame: ImageBitmap?) -> Unit, onFailed: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val read by rememberUpdatedState(onCode)
    val failed by rememberUpdatedState(onFailed)
    val view = remember {
        PreviewView(context).apply {
            // Before any surface is asked for (A13).
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            scaleType = PreviewView.ScaleType.FILL_CENTER
            // A picture of the room has nothing to read (UD-9).
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        }
    }
    AndroidView({ view }, Modifier.fillMaxSize().clearAndSetSemantics { })
    DisposableEffect(owner) {
        handle.view = view
        handle.streamingAt = null
        val main = ContextCompat.getMainExecutor(context)
        val executor = Executors.newSingleThreadExecutor()
        // The pairing code is the only symbol read. Made here, as CardCamera makes its reader, so it is always closed.
        val scanner = BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build())
        var release: (() -> Unit)? = null
        var stopWatching: (() -> Unit)? = null
        val gone = AtomicBoolean(false)
        val latched = AtomicBoolean(false)
        /** Frames read in a row that failed. Touched only on the main thread, where the scanner's listeners run. */
        var failedFrames = 0

        val streaming = Observer<PreviewView.StreamState> { state ->
            if (state == PreviewView.StreamState.STREAMING && handle.streamingAt == null) {
                handle.streamingAt = System.nanoTime() / 1_000_000L
            }
        }
        view.previewStreamState.observe(owner, streaming)

        /** A scanner that fails on every frame says so, instead of looking like it is still searching. */
        fun frameFailed(error: Exception) {
            if (gone.get()) return
            failedFrames++
            if (failedFrames == 1 || failedFrames == OnboardingFlow.FAILED_FRAMES) {
                Log.w(TAG, "Frame not read: ${error.javaClass.simpleName}")
            }
            if (failedFrames >= OnboardingFlow.FAILED_FRAMES && latched.compareAndSet(false, true)) failed()
        }

        fun analyse(image: ImageProxy) {
            val media = image.image
            if (media == null || gone.get() || latched.get()) return image.close()
            try {
                scanner.process(InputImage.fromMediaImage(media, image.imageInfo.rotationDegrees))
                    .addOnSuccessListener { codes ->
                        if (gone.get()) return@addOnSuccessListener
                        failedFrames = 0
                        val code = codes.firstNotNullOfOrNull { it.rawValue } ?: return@addOnSuccessListener
                        if (latched.compareAndSet(false, true)) read(code, handle.frame())
                    }
                    .addOnFailureListener(::frameFailed)
                    .addOnCompleteListener { image.close() }
            } catch (error: RuntimeException) {
                image.close()
                main.execute { frameFailed(error) }
            }
        }

        val starting = ProcessCameraProvider.getInstance(context)
        // The view port is known once the view is laid out.
        view.doOnLayout {
            starting.addListener({
                if (gone.get()) return@addListener
                runCatching {
                    val provider = starting.get()
                    val preview = Preview.Builder().setResolutionSelector(SCAN_FRAMES).build()
                        .apply { surfaceProvider = view.surfaceProvider }
                    val analysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setResolutionSelector(SCAN_FRAMES)
                        .build()
                    analysis.setAnalyzer(executor, ::analyse)
                    val group = UseCaseGroup.Builder().addUseCase(preview).addUseCase(analysis)
                    view.viewPort?.let(group::setViewPort)
                    release = { provider.unbind(preview, analysis) }
                    val camera = provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, group.build())
                    // A camera that binds and then does not open, in use, disabled by policy or failed, says so only in
                    // its state: no frame ever comes to fail on (review WR-55). Any error ends the scan as a failure.
                    val watch = Observer<CameraState> { state ->
                        if (state.error != null && !gone.get() && latched.compareAndSet(false, true)) failed()
                    }
                    camera.cameraInfo.cameraState.observe(owner, watch)
                    stopWatching = { camera.cameraInfo.cameraState.removeObserver(watch) }
                }.onFailure { if (!gone.get() && latched.compareAndSet(false, true)) failed() }
            }, main)
        }

        onDispose {
            gone.set(true)
            view.previewStreamState.removeObserver(streaming)
            stopWatching?.invoke()
            release?.invoke()
            scanner.close()
            executor.shutdown()
            handle.view = null
        }
    }
}

/**
 * The pairing code's frames, as the old scan screen asked and CardScanScreen's `FRAMES` ask: the Wi-Fi code is a version 10 QR,
 * 57 modules wide, read off a computer screen, and CameraX's default 640 x 480 leaves too few pixels per module.
 */
private val SCAN_FRAMES = ResolutionSelector.Builder()
    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
    .setResolutionStrategy(ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
    .build()

private const val TAG = "FsbPairScan"
