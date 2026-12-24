package com.fullselfbrowsing.phone.shell

import androidx.compose.ui.graphics.Color

object FsbTokens {
    const val productAccent = "ff6b35"
    const val productHover = "e55a2b"
    const val productTint = "ff8c42"
    const val overlayAccent = "ff8c00"
    const val lightBackground = "fffdfb"
    const val lightText = "1f1a17"
    const val darkBackground = "000000"
    const val darkText = "f1f5f9"
    const val overlayPill = "000000"
    const val overlayText = "f1f5f9"
    const val acting = "ff6600"
    const val done = "34d399"
    const val guarded = "f5a524"
    const val success = "10b981"
    const val warning = "d97706"
    const val danger = "dc2626"
    const val info = "0891b2"
    const val darkSuccess = "81c784"
    const val darkWarning = "e6b844"
    const val darkDanger = "e57373"
    const val darkInfo = "4dd0e1"
    const val card = "ffffff"
    const val hairline = "291d14"

    const val dynamicColor = false

    const val radiusSm = 8
    const val radiusMd = 12
    const val radiusLg = 18
    const val radiusXl = 24
    const val radiusPill = 999

    const val motionFastMs = 150
    const val motionMediumMs = 250
    const val motionSlowMs = 400

    fun color(hex: String): Color {
        val rgb = hex.removePrefix("#").toLong(16)
        return Color(0xFF000000 or rgb)
    }
}
