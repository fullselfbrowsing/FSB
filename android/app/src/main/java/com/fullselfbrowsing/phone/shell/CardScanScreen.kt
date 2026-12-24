package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.CornerPathEffect
import android.graphics.Paint
import android.net.Uri
import android.os.SystemClock
import android.provider.Settings
import android.util.Size
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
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
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.doOnLayout
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.vault.CardPart
import com.fullselfbrowsing.phone.vault.CardReader
import com.fullselfbrowsing.phone.vault.CardScan
import com.fullselfbrowsing.phone.vault.SeenPart
import com.fullselfbrowsing.phone.vault.FrameWindow
import com.fullselfbrowsing.phone.vault.ScanHint
import com.fullselfbrowsing.phone.vault.ScannedCard
import com.fullselfbrowsing.phone.vault.SeenLine
import com.fullselfbrowsing.phone.vault.SeenWord
import com.fullselfbrowsing.phone.vault.Spot
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.brandAsTyped
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text as SeenText
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.delay
import java.time.YearMonth
import java.util.concurrent.Executors

/** Whether this phone has a camera to scan with. Without one the form offers no scan. */
internal fun hasCamera(context: Context): Boolean =
    context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

/**
 * Reads a card with the camera for the card form, over the Vault tab and inside its window, so the tab's capture block
 * and its lock both hold here, and a lock closes it. What it reads goes to the form by [onRead] and nowhere else: no
 * other screen, no file and no log. Each frame stays in memory until its text is read. ML Kit's bundled reader runs on
 * the phone. The form is only filled in; Save Card saves it.
 */
@Composable
internal fun CardScanScreen(onRead: (ScannedCard) -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    // The screen the Vault tab is in. It keeps the camera's refusal, for this ask and the onboarding's.
    val activity = LocalActivity.current as? ConsentActivity
    val focus = LocalFocusManager.current
    var granted by remember { mutableStateOf(cameraAllowed(context)) }
    /** Refused for good, so Android asks no more and only its settings can change it. */
    var blocked by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    /** Android's prompt was launched from here and has not answered yet. */
    var asking by remember { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        asking = false
        granted = it
        // A dismissed prompt also comes back with no rationale: refused for good only after a refusal (review IN-55).
        val rationale = !it && activity?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == true
        val refusedBefore = activity?.cameraRefused == true
        activity?.cameraRefused = CameraAsk.refusedAfter(it, rationale, refusedBefore)
        blocked = CameraAsk.forGood(it, rationale, refusedBefore)
    }
    /** Android cancels a second ask while a prompt is open, and the first one's answer is lost, so it is ignored (WR-53). */
    fun askCamera() {
        if (asking) return
        asking = true
        // A rationale before the prompt is a refusal made elsewhere, as in Android's settings.
        if (activity?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == true) activity.cameraRefused = true
        ask.launch(Manifest.permission.CAMERA)
    }
    // Back from Android's settings, where the permission may have changed.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { granted = cameraAllowed(context) }
    LaunchedEffect(Unit) {
        focus.clearFocus()
        if (!granted) askCamera()
    }
    BackHandler(onBack = onClose)
    val scan = remember { ScanView() }
    val answer = scan.answer
    val read by rememberUpdatedState(onRead)
    LaunchedEffect(answer) {
        if (answer == null) return@LaunchedEffect
        delay(DONE_MS)
        read(answer)
    }
    Surface(Modifier.fillMaxSize(), color = colors.background) {
        BoxWithConstraints(Modifier.safeDrawingPadding()) {
            // The camera takes the room the rest leaves. With large text there is little, so the page scrolls instead.
            val room = maxHeight - 40.dp - 272.dp * maxOf(1f, LocalDensity.current.fontScale)
            val tall = room >= MIN_VIEW
            Column(Modifier.fillMaxSize().then(if (tall) Modifier else Modifier.verticalScroll(rememberScrollState()))
                .padding(horizontal = 24.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Hero(VaultCopy.HERO_SCAN)
                Text(VaultCopy.SCAN_INTRO, color = colors.onSurfaceVariant)
                val live = granted && !failed
                BoxWithConstraints((if (tall && live) Modifier.weight(1f) else Modifier.height(maxOf(room, MIN_VIEW)))
                    .fillMaxWidth().clip(shape).background(Color.Black)) {
                    val guide = guide(maxWidth, maxHeight)
                    if (live) {
                        CardCamera(scan) { failed = true }
                        Guide(guide, scan)
                        Hint(scan.hint, Modifier.align(Alignment.TopCenter).offset(y = guide.bottom.dp + 20.dp))
                        if (scan.hasLight) Light(scan, Modifier.align(Alignment.BottomEnd).padding(12.dp))
                    } else Corners(guide, Color.White)
                }
                if (live) {
                    Panel {
                        ScanRow(VaultCopy.SCAN_NUMBER, scan.parts[CardPart.Number])
                        ScanRow(VaultCopy.SCAN_EXPIRY, scan.parts[CardPart.Expiry])
                        ScanRow(VaultCopy.SCAN_NAME, scan.parts[CardPart.Name])
                    }
                } else if (failed) {
                    Text(ConsentCopy.CAMERA_FAILED)
                } else {
                    Primary(if (blocked) ConsentCopy.CAMERA_SETTINGS else ConsentCopy.ALLOW_CAMERA) {
                        if (blocked) openCameraSettings(context) else askCamera()
                    }
                }
                Secondary(VaultCopy.TYPE_INSTEAD, onClick = onClose)
            }
        }
    }
}

private fun cameraAllowed(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/**
 * App info leads to the Permissions page. It is left for under the file pickers' hold, so the tab is still unlocked and
 * the form still filled on the way back, a screen-off still locks it, and the agent is refused in between.
 */
private fun openCameraSettings(context: Context) {
    VaultLock.holdForPicker(SystemClock.elapsedRealtime())
    try {
        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    } catch (_: RuntimeException) {
        VaultLock.releaseHold()
    }
}

/** What the camera has read so far, for the screen to draw. Written on the main thread only. */
@Stable
private class ScanView {
    /** The words each row shows once its part was read twice. */
    val parts = mutableStateMapOf<CardPart, String>()
    /** Where each of those was last seen, in fractions of the camera view. */
    val places = mutableStateMapOf<CardPart, List<Spot>>()
    var hint by mutableStateOf(ScanHint.Looking)
    var answer by mutableStateOf<ScannedCard?>(null)
    var hasLight by mutableStateOf(false)
    var light by mutableStateOf(false)
    var camera: Camera? = null
    private var scan: CardScan? = null
    private var failures = 0

    /** Takes one frame's text in. [guide] is the card frame, and text well outside it is not the card's. */
    fun take(text: SeenText, window: FrameWindow, guide: Rect) {
        failures = 0
        if (answer != null) return
        val now = SystemClock.elapsedRealtime()
        val scan = scan ?: CardScan(now).also { scan = it }
        val found = CardReader.read(lines(text, window, guide), YearMonth.now())
        scan.add(found, now)
        for (part in CardPart.entries) {
            val value = scan.value(part) ?: continue
            parts[part] = shown(part, value)
            found[part]?.takeIf { it.value == value }?.let { places[part] = placed(it, window) }
        }
        hint = scan.hint(now)
        answer = scan.answer(now)
    }

    /** True once the reader failed on so many frames in a row that it will not start working. */
    fun missed(): Boolean = ++failures >= FAILED_FRAMES

    private fun placed(found: SeenPart, window: FrameWindow) = found.corners.map(window::inView)

    private fun shown(part: CardPart, value: String): String = when (part) {
        CardPart.Number -> listOfNotNull(VaultModel.BRAND_LABELS[brandAsTyped(value)]?.takeIf { brandAsTyped(value) != "unknown" },
            VaultCopy.lastFour(value.takeLast(4))).joinToString(" ")
        else -> value
    }
}

/** ML Kit's lines as the reader takes them, without those outside the card frame. */
private fun lines(text: SeenText, window: FrameWindow, guide: Rect): List<SeenLine> =
    text.textBlocks.flatMap { it.lines }.mapNotNull { line ->
        val words = line.elements.mapNotNull { word ->
            val corners = word.cornerPoints?.map { Spot(it.x.toFloat(), it.y.toFloat()) }?.takeIf { it.size == 4 } ?: return@mapNotNull null
            SeenWord(word.text, corners)
        }.filter { word ->
            val middle = window.inView(Spot(word.corners.map { it.x }.average().toFloat(), word.corners.map { it.y }.average().toFloat()))
            guide.contains(Offset(middle.x, middle.y))
        }
        if (words.isEmpty()) null else SeenLine(words)
    }

/**
 * The back camera's picture, filling the view, with each frame's text read on the phone. The camera stops with the
 * activity and when this leaves the composition. The picture and the frames share one crop, so a word's place in a
 * frame is its place on the screen.
 */
@OptIn(ExperimentalGetImage::class)
@Composable
private fun CardCamera(scan: ScanView, onFailed: () -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val view = remember { PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE } }
    AndroidView({ view }, Modifier.fillMaxSize().semantics { contentDescription = VaultCopy.CAMERA_VIEW })
    DisposableEffect(owner) {
        val executor = Executors.newSingleThreadExecutor()
        val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        var release: (() -> Unit)? = null
        var gone = false

        fun read(image: ImageProxy) {
            val media = image.image
            if (gone || media == null) return image.close()
            val window = image.cropRect.let { FrameWindow(it.left, it.top, it.right, it.bottom) }
            reader.process(InputImage.fromMediaImage(media, image.imageInfo.rotationDegrees))
                .addOnSuccessListener { if (!gone) scan.take(it, window, nearGuide(view)) }
                .addOnFailureListener { if (!gone && scan.missed()) onFailed() }
                .addOnCompleteListener { image.close() }
        }

        val starting = ProcessCameraProvider.getInstance(context)
        // The view's crop is known once it is laid out.
        view.doOnLayout {
            starting.addListener({
                if (gone) return@addListener
                runCatching {
                    val provider = starting.get()
                    val preview = Preview.Builder().setResolutionSelector(FRAMES).build().apply { surfaceProvider = view.surfaceProvider }
                    // Turned upright before it is read: ML Kit gives a word's place in the frame as it was handed over.
                    val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setOutputImageRotationEnabled(true).setResolutionSelector(FRAMES).build()
                    analysis.setAnalyzer(executor, ::read)
                    val both = UseCaseGroup.Builder().addUseCase(preview).addUseCase(analysis)
                    view.viewPort?.let(both::setViewPort)
                    release = { provider.unbind(preview, analysis) }
                    val camera = provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, both.build())
                    scan.camera = camera
                    scan.hasLight = camera.cameraInfo.hasFlashUnit()
                }.onFailure { onFailed() }
            }, ContextCompat.getMainExecutor(context))
        }
        onDispose {
            gone = true
            scan.camera = null
            scan.light = false
            release?.invoke()
            reader.close()
            executor.shutdown()
        }
    }
}

/** The card frame in the view: a card's shape, a little above the middle, as large as fits. In dp. */
private fun guide(width: Dp, height: Dp): Rect {
    val across = minOf(width.value - 32f, (height.value - 120f) * CARD_SHAPE, 480f)
    val down = across / CARD_SHAPE
    val left = (width.value - across) / 2
    val top = ((height.value - down) / 2 - 18f).coerceAtLeast(12f)
    return Rect(left, top, left + across, top + down)
}

/** The card frame with a margin of a tenth of its width, in fractions of the view: text outside it is ignored. */
private fun nearGuide(view: PreviewView): Rect {
    val density = view.resources.displayMetrics.density
    val width = view.width / density
    val height = view.height / density
    val near = guide(Dp(width), Dp(height)).let { it.inflate(it.width * .1f) }
    return Rect(near.left / width, near.top / height, near.right / width, near.bottom / height)
}

/** What lies over the picture: the shade around the card frame, its corners, the parts already read, and the sweep. */
@Composable
private fun Guide(guide: Rect, scan: ScanView) {
    val done = scan.answer != null
    val edge by animateColorAsState(if (done) FsbTokens.color(FsbTokens.darkSuccess) else Color.White, tween(200), label = "edge")
    Canvas(Modifier.fillMaxSize()) {
        val hole = RoundRect(guide.inPixels(this), CornerRadius(16.dp.toPx()))
        drawPath(Path().apply {
            fillType = PathFillType.EvenOdd
            addRect(Rect(Offset.Zero, size))
            addRoundRect(hole)
        }, Color.Black.copy(alpha = .42f))
    }
    for (part in CardPart.entries) Seen(scan.places[part])
    Corners(guide, edge)
    if (!done) Sweep(guide)
}

private fun Rect.inPixels(scope: DrawScope): Rect = with(scope) { Rect(left.dp.toPx(), top.dp.toPx(), right.dp.toPx(), bottom.dp.toPx()) }

/** The four corners of the card frame. */
@Composable
private fun Corners(guide: Rect, color: Color) {
    Canvas(Modifier.fillMaxSize()) {
        val at = guide.inPixels(this)
        val round = 16.dp.toPx()
        val arm = 36.dp.toPx()
        val path = Path()
        for ((x, sideways) in listOf(at.left to 1f, at.right to -1f)) for ((y, down) in listOf(at.top to 1f, at.bottom to -1f)) {
            path.moveTo(x, y + arm * down)
            path.lineTo(x, y + round * down)
            // A quarter circle, as a curve: .5523 of the radius from the corner's sides.
            val lean = round * (1f - .5523f)
            path.cubicTo(x, y + lean * down, x + lean * sideways, y, x + round * sideways, y)
            path.lineTo(x + arm * sideways, y)
        }
        drawPath(path, color, style = Stroke(3.dp.toPx(), cap = StrokeCap.Round))
    }
}

/** A line that goes down and up the card frame while the camera looks. It rests at the top when animations are off. */
@Composable
private fun Sweep(guide: Rect) {
    val moves = remember { ValueAnimator.areAnimatorsEnabled() }
    val at = if (moves) rememberInfiniteTransition(label = "sweep").animateFloat(0f, 1f,
        infiniteRepeatable(tween(1600, easing = CubicBezierEasing(.42f, 0f, .58f, 1f)), RepeatMode.Reverse), label = "sweep").value else 0f
    Canvas(Modifier.fillMaxSize()) {
        val inside = guide.inPixels(this)
        val y = inside.top + 5.dp.toPx() + at * (inside.height - 8.dp.toPx())
        val start = Offset(inside.left + 4.dp.toPx(), y)
        val end = Offset(inside.right - 4.dp.toPx(), y)
        for ((width, wash) in listOf(14f to .08f, 9f to .14f, 5f to .24f)) drawLine(orange.copy(alpha = wash), start, end, width.dp.toPx(), StrokeCap.Round)
        drawLine(orange, start, end, 2.dp.toPx())
    }
}

/** A frame around a part that was read, on the card where it was last seen. */
@Composable
private fun Seen(place: List<Spot>?) {
    val shows by animateFloatAsState(if (place == null) 0f else 1f, tween(150), label = "seen")
    if (place == null) return
    Canvas(Modifier.fillMaxSize().alpha(shows)) {
        val corners = place.map { Offset(it.x * size.width, it.y * size.height) }
        val along = (corners[1] - corners[0]).let { it / it.getDistance().coerceAtLeast(1f) }
        val down = (corners[3] - corners[0]).let { it / it.getDistance().coerceAtLeast(1f) }
        val wide = along * 6.dp.toPx()
        val high = down * 3.dp.toPx()
        val box = Path().apply {
            listOf(corners[0] - wide - high, corners[1] + wide - high, corners[2] + wide + high, corners[3] - wide + high)
                .forEachIndexed { i, at -> if (i == 0) moveTo(at.x, at.y) else lineTo(at.x, at.y) }
            close()
        }.asAndroidPath()
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { pathEffect = CornerPathEffect(6.dp.toPx()) }
        drawIntoCanvas { canvas ->
            paint.color = orange.copy(alpha = .16f).toArgb()
            canvas.nativeCanvas.drawPath(box, paint)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 1.5.dp.toPx()
            paint.color = orange.toArgb()
            canvas.nativeCanvas.drawPath(box, paint)
        }
    }
}

/** What to do now, under the card frame. TalkBack reads each change. */
@Composable
private fun Hint(hint: ScanHint, modifier: Modifier) {
    val words = when (hint) {
        ScanHint.Looking -> VaultCopy.SCAN_LOOKING
        ScanHint.Steady -> VaultCopy.SCAN_STEADY
        ScanHint.Hard -> VaultCopy.SCAN_HARD
        ScanHint.Done -> VaultCopy.SCAN_DONE
    }
    Text(words, modifier.padding(horizontal = 16.dp).widthIn(max = 260.dp).background(OVER_PICTURE, RoundedCornerShape(18.dp))
        .padding(horizontal = 14.dp, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
        color = Color.White, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = .2.sp, textAlign = TextAlign.Center)
}

/** The camera's light, on or off. */
@Composable
private fun Light(scan: ScanView, modifier: Modifier) {
    Box(modifier.size(48.dp).clip(CircleShape).background(if (scan.light) Color.White else OVER_PICTURE)
        .toggleable(scan.light, role = Role.Switch) {
            scan.light = it
            scan.camera?.cameraControl?.enableTorch(it)
        }.semantics { contentDescription = VaultCopy.LIGHT }, contentAlignment = Alignment.Center) {
        Icon(painterResource(R.drawable.ic_light), null, tint = if (scan.light) FsbTokens.color(FsbTokens.lightText) else Color.White)
    }
}

/** A part of the card: an empty ring, then a check and what was read. */
@Composable
private fun ScanRow(label: String, value: String?) {
    val shows by animateFloatAsState(if (value == null) 0f else 1f, tween(150), label = "read")
    val ring = colors.outline.copy(alpha = .7f)
    val fill = successHue()
    val tick = colors.surface
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Canvas(Modifier.size(20.dp)) {
            drawCircle(ring, 8.6.dp.toPx(), style = Stroke(1.6.dp.toPx()), alpha = 1f - shows)
            drawCircle(fill, 10.dp.toPx(), alpha = shows)
            val check = Path().apply {
                moveTo(5.8.dp.toPx(), 10.4.dp.toPx())
                lineTo(8.6.dp.toPx(), 13.2.dp.toPx())
                lineTo(14.2.dp.toPx(), 7.2.dp.toPx())
            }
            drawPath(check, tick, alpha = shows, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        Text(label, Modifier.weight(1f), fontSize = 14.sp, lineHeight = 20.sp, color = colors.onSurfaceVariant)
        if (value != null) Text(value, Modifier.alpha(shows), fontSize = 14.sp, lineHeight = 20.sp)
    }
}

/** The pairing scanner's frame size: small print needs the pixels. */
private val FRAMES = ResolutionSelector.Builder()
    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
    .setResolutionStrategy(ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
    .build()

/** The ink behind words and buttons over the camera's picture. */
private val OVER_PICTURE = Color(0xC7141110)

/** A card is 304 by 192 in the design, near the 85.6 by 54 mm of a real one. */
private const val CARD_SHAPE = 304f / 192f
private const val FAILED_FRAMES = 30
private const val DONE_MS = 1_100L
private val MIN_VIEW = 280.dp
