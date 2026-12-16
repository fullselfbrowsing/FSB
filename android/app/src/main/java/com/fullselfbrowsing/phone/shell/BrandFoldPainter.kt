package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.Shader
import android.graphics.Typeface
import androidx.core.graphics.PathParser
import androidx.core.graphics.withClip
import androidx.core.graphics.withSave
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.indicator.CssMotion
import kotlin.math.roundToInt

/**
 * Draws one [BrandFold.Frame] on a native canvas, as the showcase's browser paints the fold: each word's initial, its
 * part of the mark over it, the F's scan line, then the word's tail, in DOM order. Lengths come from [BrandFold] in em,
 * times the type size, and the site's px values scale by type size / 24 (it sets the fold at 1.5rem).
 *
 * The name is the system sans at weight 800, as `.fsbx` sets it. The mark's F and S are the vendored Poppins 100 and
 * 900, and its B is the drawn path. Each glyph is drawn alone at its pen position, never as a run: the site puts every
 * letter in its own box, and the line reads left to right in every locale.
 */
internal class BrandFoldPainter(context: Context, private val ink: Int) {
    private val accent = argb(FsbTokens.productAccent)
    private val tint = argb(FsbTokens.productTint)

    private val nameFace: Typeface = Typeface.create(Typeface.DEFAULT, 800, false)
    private val text = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply { typeface = nameFace }
    private val thin = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
        typeface = context.resources.getFont(R.font.poppins_100)
    }
    private val black = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
        typeface = context.resources.getFont(R.font.poppins_900)
    }
    private val shaded = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply { typeface = nameFace }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeJoin = Paint.Join.ROUND
        strokeWidth = BrandFold.B_STROKE
    }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG)

    private val b: Path = PathParser.createPathFromPathData(BrandFold.B_PATH)
    private val bMeasure = PathMeasure(b, false)
    private val bLength = bMeasure.length
    private val traced = Path()
    private val blurs = HashMap<Int, BlurMaskFilter>()

    private var widthPx = -1f
    private var heightPx = -1f
    private var em = 0f
    private lateinit var metrics: BrandFold.Metrics
    /** "Self": the S's gradient, and each gradient letter's glyph cut to its box with the gradient in its own space. */
    private lateinit var sGradient: Shader
    private var selfGlyphs: List<Path> = emptyList()
    private var selfGradients: List<Shader> = emptyList()

    /** Draws [frame] centred on a [width] by [height] canvas in px. */
    fun draw(canvas: Canvas, frame: BrandFold.Frame, width: Float, height: Float, density: Float) {
        if (width <= 0f || height <= 0f) return
        prepare(width, height, density)
        val m = metrics
        val l = BrandFold.layout(m, frame)
        val centreX = width / 2f
        val baseline = height / 2f + BrandFold.BASELINE_DROP_EM * em
        val textTop = baseline - m.nameTop * em
        val markTop = baseline - m.markTop * em
        val capTop = baseline - m.capTop * em
        val alpha = frame.name
        fun x(emX: Float) = centreX + emX * em

        // Full -> F. The scan wipes the bold F from the top (`inset(p 0 0 0)`) and shows the thin F above it
        // (`inset(0 0 1-p 0)`), each clipped to its own box.
        val fLeft = x(l.capLeft[0])
        if (frame.fText < 1f) {
            canvas.withClip(fLeft, textTop + frame.fText * em, fLeft + m.initials[0] * em, textTop + em) {
                glyph(canvas, text, "F", fLeft, baseline, ink, alpha)
            }
        }
        if (frame.fMark > 0f) {
            canvas.withClip(fLeft, markTop, fLeft + m.marks[0] * em, markTop + frame.fMark * em) {
                glyph(canvas, thin, "F", fLeft, baseline, ink, alpha)
            }
        }
        if (frame.scanAlpha > 0f) scan(canvas, fLeft, fLeft + l.capWidth[0] * em, capTop + frame.scan * em, frame.scanAlpha * alpha)
        tail(canvas, 0, frame, l, centreX, baseline, textTop, alpha)

        // Self -> S. Ink sweeps in from the right over the gradient S, which fades as the heavy S settles in.
        val sLeft = x(l.capLeft[1])
        if (frame.sText > 0f) {
            val right = sLeft + m.initials[1] * em
            val inkLeft = right - frame.sweep * m.initials[1] * em
            val a = frame.sText * alpha
            if (frame.sweep < 1f) {
                canvas.withClip(sLeft, textTop, inkLeft, textTop + em) {
                    shaded.shader = sGradient
                    shaded.alpha = (a * 255f).roundToInt()
                    canvas.withSave {
                        translate(sLeft, baseline)
                        drawText("S", 0f, 0f, shaded)
                    }
                }
            }
            if (frame.sweep > 0f) {
                canvas.withClip(inkLeft, textTop, right, textTop + em) { glyph(canvas, text, "S", sLeft, baseline, ink, a) }
            }
        }
        if (frame.sMark > 0f) {
            canvas.withSave {
                scale(frame.sScale, frame.sScale, sLeft + BrandFold.S_ORIGIN_X * m.marks[1] * em,
                    markTop + BrandFold.S_ORIGIN_Y * em)
                glyph(canvas, black, "S", sLeft, baseline, ink, frame.sMark * alpha)
            }
        }
        tail(canvas, 1, frame, l, centreX, baseline, textTop, alpha)

        // Browsing -> B. The text B blurs away while the drawn B is traced, filled, and let go of its outline.
        val bLeft = x(l.capLeft[2])
        if (frame.bText > 0f) {
            text.maskFilter = blur(frame.bBlur * BrandFold.BLUR_EM * em)
            glyph(canvas, text, "B", bLeft, baseline, ink, frame.bText * alpha)
            text.maskFilter = null
        }
        if (frame.bMark > 0f) mark(canvas, frame, bLeft, baseline, alpha)
        tail(canvas, 2, frame, l, centreX, baseline, textTop, alpha)
    }

    /** One tail: its letters right-aligned in a box that closes to nothing, clipped on x only (`overflow-x: clip`). */
    private fun tail(canvas: Canvas, i: Int, frame: BrandFold.Frame, l: BrandFold.Layout, centreX: Float, baseline: Float,
                     textTop: Float, alpha: Float) {
        val width = l.tailWidth[i] * em
        if (width <= 0f) return
        val word = BrandFold.WORDS[i]
        val boxLeft = centreX + l.tailLeft[i] * em
        canvas.withClip(boxLeft, -FAR, boxLeft + width, FAR) {
            var pen = centreX + l.contentLeft[i] * em
            for (j in word.tail.indices) {
                val a = frame.letterAlpha(j) * alpha
                if (a > 0f) letter(canvas, word, j, pen, baseline, textTop, frame, a)
                pen += metrics.tails[i][j] * em
            }
        }
    }

    /**
     * Tail letter [j] at [pen]: `translateX(-0.35em) scale(0.55)` about `0 70%` of its box, blurred before the
     * transform as CSS filters are, so the blur shrinks with the letter. "elf" are cut to their boxes and filled with
     * the one gradient of Self, as `background-clip: text` paints them.
     */
    private fun letter(canvas: Canvas, word: BrandFold.Word, j: Int, pen: Float, baseline: Float, textTop: Float,
                       frame: BrandFold.Frame, a: Float) {
        val move = frame.letterMove(j)
        val factor = CssMotion.lerp(1f, BrandFold.LETTER_SCALE, move)
        val originY = textTop + BrandFold.LETTER_ORIGIN_Y * em
        val filter = blur(frame.letterBlur(j) * BrandFold.BLUR_EM * em)
        canvas.withSave {
            translate(pen + BrandFold.LETTER_SHIFT_EM * em * move, originY)
            scale(factor, factor)
            translate(0f, baseline - originY)
            if (j < word.gradient) {
                fill.shader = selfGradients[j]
                fill.alpha = (a * 255f).roundToInt()
                fill.maskFilter = filter
                drawPath(selfGlyphs[j], fill)
                fill.shader = null
                fill.maskFilter = null
            } else {
                text.maskFilter = filter
                text.color = CssMotion.fade(ink, a)
                drawText(word.tail, j, j + 1, 0f, 0f, text)
                text.maskFilter = null
            }
        }
    }

    /** The F's scan line, its top edge [y] down from the cap's top, with its two glows, all at [a] as one layer. */
    private fun scan(canvas: Canvas, capLeft: Float, capRight: Float, y: Float, a: Float) {
        val s = em / BrandFold.SITE_FONT_PX
        val left = capLeft - BrandFold.SCAN_OVERHANG_EM * em
        val right = capRight + BrandFold.SCAN_OVERHANG_EM * em
        val top = y + BrandFold.SCAN_MARGIN_PX * s
        val bottom = top + BrandFold.SCAN_HEIGHT_PX * s
        val radius = minOf(BrandFold.SCAN_RADIUS_PX * s, (bottom - top) / 2f)
        val far = CssMotion.shadowSigma(BrandFold.GLOW_FAR_PX * s)
        val near = CssMotion.shadowSigma(BrandFold.GLOW_NEAR_PX * s)
        val reach = 3f * far
        canvas.saveLayerAlpha(left - reach, top - reach, right + reach, bottom + reach, (a * 255f).roundToInt())
        glow.maskFilter = blur(far)
        glow.color = CssMotion.fade(accent, BrandFold.GLOW_FAR_ALPHA)
        canvas.drawRoundRect(left, top, right, bottom, radius, radius, glow)
        glow.maskFilter = blur(near)
        glow.color = accent
        canvas.drawRoundRect(left, top, right, bottom, radius, radius, glow)
        glow.maskFilter = null
        canvas.drawRoundRect(left, top, right, bottom, radius, radius, glow)
        canvas.restore()
    }

    /**
     * The mark's B: the path in its viewBox (-3 -3 78 103), 0.74em tall with its bottom on the baseline, clipped to
     * that viewport as the svg is. Its outline is traced from the start (`stroke-dashoffset` over `pathLength="1"`),
     * then it fills, then the outline fades. The trace is always an open segment, even when whole: a browser's dash
     * over a closed path leaves butt ends at the start corner, not a join.
     */
    private fun mark(canvas: Canvas, frame: BrandFold.Frame, capLeft: Float, baseline: Float, alpha: Float) {
        val k = BrandFold.B_HEIGHT_EM * em / BrandFold.B_VIEW_H
        canvas.withSave {
            translate(capLeft + BrandFold.B_MARGIN_EM * em, baseline - BrandFold.B_HEIGHT_EM * em)
            scale(k, k)
            translate(-BrandFold.B_VIEW_X, -BrandFold.B_VIEW_Y)
            clipRect(BrandFold.B_VIEW_X, BrandFold.B_VIEW_Y, BrandFold.B_VIEW_X + BrandFold.B_VIEW_W,
                BrandFold.B_VIEW_Y + BrandFold.B_VIEW_H)
            val a = frame.bMark * alpha
            if (frame.bFill > 0f) {
                fill.color = CssMotion.fade(ink, a * frame.bFill)
                drawPath(b, fill)
            }
            if (frame.bTrace > 0f && frame.bStroke > 0f) {
                traced.rewind()
                bMeasure.getSegment(0f, bLength * minOf(frame.bTrace, 1f), traced, true)
                stroke.color = CssMotion.fade(ink, a * frame.bStroke)
                drawPath(traced, stroke)
            }
        }
    }

    private fun glyph(canvas: Canvas, paint: Paint, letter: String, x: Float, baseline: Float, color: Int, a: Float) {
        paint.color = CssMotion.fade(color, a)
        canvas.drawText(letter, x, baseline, paint)
    }

    /** A CSS blur of standard deviation [sigma] px, as Skia's radius, cached by quarter px like FeedbackPainter's. */
    private fun blur(sigma: Float): BlurMaskFilter? {
        // A radius that rounds to 0 is no blur: BlurMaskFilter(0f) throws.
        val key = (CssMotion.skiaRadius(sigma) * 4).roundToInt()
        if (key <= 0) return null
        return blurs.getOrPut(key) { BlurMaskFilter(key / 4f, BlurMaskFilter.Blur.NORMAL) }
    }

    /**
     * Sizes the type for the canvas and measures each face at that size. Advances come from `measureText`, a float
     * that counts the space, one letter at a time as the site's boxes hold them.
     */
    private fun prepare(width: Float, height: Float, density: Float) {
        if (width == widthPx && height == heightPx) return
        widthPx = width
        heightPx = height
        val reference = measure(REFERENCE_PX)
        em = BrandFold.fontPx(width, height, density, reference.nameWidth)
        val m = measure(em)
        metrics = m

        // linear-gradient(135deg, accent, tint) over the "Self" box: as wide as S + "elf", one line box tall.
        val line = BrandFold.gradientLine(BrandFold.gradientWidth(m) * em, em)
        val offsets = BrandFold.gradientOffsets(m)
        fun gradient(offset: Float): Shader = LinearGradient(
            line[0] - offset * em, line[1] - m.nameTop * em, line[2] - offset * em, line[3] - m.nameTop * em,
            accent, tint, Shader.TileMode.CLAMP,
        )
        sGradient = gradient(0f)
        val self = BrandFold.WORDS[1]
        selfGradients = (0 until self.gradient).map { gradient(offsets[it + 1]) }
        selfGlyphs = (0 until self.gradient).map { j ->
            val glyph = Path()
            text.getTextPath(self.tail, j, j + 1, 0f, 0f, glyph)
            val box = Path().apply {
                addRect(0f, -m.nameTop * em, m.tails[1][j] * em, (1f - m.nameTop) * em, Path.Direction.CW)
            }
            glyph.op(box, Path.Op.INTERSECT)
            glyph
        }
    }

    private fun measure(px: Float): BrandFold.Metrics {
        text.textSize = px
        shaded.textSize = px
        thin.textSize = px
        black.textSize = px
        val initials = FloatArray(3) { text.measureText(BrandFold.WORDS[it].initial.toString()) / px }
        val tails = BrandFold.WORDS.map { word -> FloatArray(word.tail.length) { j -> text.measureText(word.tail, j, j + 1) / px } }
        // Poppins gives the mark's advances only. Its line box, like the name's, comes from the system sans
        // (BrandFold.Metrics).
        val name = text.fontMetrics
        return BrandFold.Metrics(
            initials = initials,
            tails = tails,
            markF = thin.measureText("F") / px,
            markS = black.measureText("S") / px,
            nameAscent = -name.ascent / px,
            nameDescent = name.descent / px,
            markAscent = -name.ascent / px,
            markDescent = name.descent / px,
        )
    }

    private companion object {
        /** The size the name is first measured at, to find its width in em. */
        const val REFERENCE_PX = 100f
        /** Far enough off the canvas that a clip on x leaves y open. */
        const val FAR = 1e6f

        fun argb(hex: String): Int = (0xFF000000L or hex.toLong(16)).toInt()
    }
}
