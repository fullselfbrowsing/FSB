package com.fullselfbrowsing.phone.shell

import android.animation.ValueAnimator
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The launch splash, over the app's first screen: [BrandFold] played once, 2.5 s, then [onDone]. It covers the screen
 * in the theme's background and swallows every touch. While an agent is [bound], the first touch starts the fade out,
 * so Pause and Stop are a quarter second away. TalkBack reads it as the name.
 *
 * Only the canvas and the layer read the clock, so a frame redraws without recomposing. With animations off, the
 * splash shows the name, then the mark at the fold's start, and cuts away at 2.5 s, as the site's reduced-motion
 * rules trade the two at once. Leaving the app ends it.
 */
@Composable
internal fun BrandFoldSplash(bound: Boolean, onDone: () -> Unit) {
    val context = LocalContext.current
    val reduced = remember { BrandFold.reducedMotion(ValueAnimator.areAnimatorsEnabled()) }
    val background = colors.background
    val ink = colors.onBackground.toArgb()
    val painter = remember(ink) { BrandFoldPainter(context, ink) }
    var elapsed by remember { mutableLongStateOf(0L) }
    var fadeFrom by remember { mutableStateOf<Long?>(null) }
    val agentBound by rememberUpdatedState(bound)
    val done by rememberUpdatedState(onDone)

    // Leaving the app mid-splash ends it: coming back shows the screen, not a fold that jumped ahead while the frame
    // clock was paused.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { done() }

    LaunchedEffect(Unit) {
        if (reduced) {
            val tapped = snapshotFlow { fadeFrom }
            if (withTimeoutOrNull(BrandFold.FOLD_AT_MS) { tapped.first { it != null } } == null) {
                elapsed = BrandFold.FOLD_AT_MS
                withTimeoutOrNull(BrandFold.TOTAL_MS - BrandFold.FOLD_AT_MS) { tapped.first { it != null } }
            }
        } else {
            var start = -1L
            while (true) {
                val now = withFrameNanos { it }
                if (start < 0L) start = now
                elapsed = (now - start) / 1_000_000L
                if (elapsed >= BrandFold.endsAt(reduced = false, fadeFromMs = fadeFrom)) break
            }
        }
        done()
    }

    Box(
        Modifier
            .fillMaxSize()
            .graphicsLayer { alpha = BrandFold.layerAlpha(elapsed, reduced, fadeFrom) }
            .background(background)
            .pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        event.changes.forEach { it.consume() }
                        fadeFrom = BrandFold.onPointer(event.type == PointerEventType.Press, agentBound, elapsed, fadeFrom)
                    }
                }
            }
            .clearAndSetSemantics { contentDescription = BrandFold.NAME },
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val frame = BrandFold.frame(elapsed, reduced, fadeFrom)
            drawIntoCanvas { painter.draw(it.nativeCanvas, frame, size.width, size.height, density) }
        }
        // Still while the name folds: what is installed. It stays where it was when the BETA badge was drawn 9 under it.
        VersionLine(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 61.dp))
    }
}
