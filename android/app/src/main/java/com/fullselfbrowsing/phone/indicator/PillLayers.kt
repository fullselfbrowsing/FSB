package com.fullselfbrowsing.phone.indicator

import android.graphics.Canvas
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.os.Build
import kotlin.math.roundToInt

/** Draws one element of a pill as CSS draws one under an animation: faded, scaled and blurred. For [PillPainter] and [VoicePillPainter]. */
internal class PillLayers(private val density: Float) {
    private val blurs = HashMap<Int, RenderEffect>()

    /**
     * Draws [content] at ([left], [top]) faded, scaled about ([pivotX], [pivotY]) and blurred, as a
     * CSS keyframe animation does to one element. The blur needs a hardware layer and API 31.
     */
    fun draw(
        canvas: Canvas, node: RenderNode, left: Float, top: Float, w: Float, h: Float, pivotX: Float, pivotY: Float,
        alpha: Float, scale: Float, blur: Float, content: (Canvas, Float, Float) -> Unit,
    ) {
        if (alpha <= 0f) return
        if (!canvas.isHardwareAccelerated) {
            canvas.save()
            canvas.scale(scale, scale, left + pivotX, top + pivotY)
            canvas.saveLayerAlpha(left - w, top - h, left + 2 * w, top + 2 * h, (alpha * 255).roundToInt())
            content(canvas, left, top)
            canvas.restore()
            canvas.restore()
            return
        }
        val pad = px(TEXT_PAD_DP)
        val nodeW = (w + 2 * pad).roundToInt().coerceAtLeast(1)
        val nodeH = (h + 2 * pad).roundToInt().coerceAtLeast(1)
        node.setPosition(0, 0, nodeW, nodeH)
        node.translationX = left - pad
        node.translationY = top - pad
        node.pivotX = pad + pivotX
        node.pivotY = pad + pivotY
        node.scaleX = scale
        node.scaleY = scale
        node.alpha = alpha.coerceIn(0f, 1f)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) node.setRenderEffect(blurOf(blur))
        val recording = node.beginRecording(nodeW, nodeH)
        content(recording, pad, pad)
        node.endRecording()
        canvas.drawRenderNode(node)
    }

    /** A blur of [sigma] dp, as `filter: blur()` draws it, or none on API 30. */
    fun blurOf(sigma: Float): RenderEffect? {
        if (sigma <= 0f || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        val radius = CssMotion.skiaRadius(px(sigma))
        if (radius <= 0f) return null
        val key = (radius * 4).roundToInt()
        return blurs.getOrPut(key) { RenderEffect.createBlurEffect(key / 4f, key / 4f, Shader.TileMode.DECAL) }
    }

    private fun px(dp: Float) = dp * density

    private companion object {
        /** Room around the element for its blur. */
        const val TEXT_PAD_DP = 12f
    }
}
