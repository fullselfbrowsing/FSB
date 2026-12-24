package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R

/**
 * Figures as the words around them write them: "1,234.5" in English, "1.234,5" in German. The dollar sign, and the K, M
 * and B of a short figure, stay as they are in every language.
 */
internal object Figures {
    /** "1,234,567". */
    fun grouped(n: Long): String = String.format(Words.locale, "%,d", n)

    /** Always [decimals] of them: "2.0". */
    fun fixed(value: Double, decimals: Int): String = String.format(Words.locale, "%.${decimals}f", value)

    /** [decimals] at most: "2", "2.5". */
    fun upTo(value: Double, decimals: Int): String {
        val text = fixed(value, decimals)
        return if (decimals > 0) text.trimEnd('0').trimEnd { !it.isDigit() } else text
    }

    /** "$1.2346". */
    fun cost(usd: Double, decimals: Int = 4): String = "$" + fixed(usd, decimals)

    /**
     * "100.0%" before the first request. Otherwise floored to one decimal, unlike FSB's rounding, so one failed
     * request in 2,000 or more reads 99.9%, never 100.0% (review IN-02).
     */
    fun rate(ok: Long, requests: Long): String {
        val tenths = if (requests <= 0L) 1000L else ok.coerceIn(0L, requests) * 1000L / requests
        return percent(fixed(tenths / 10.0, 1))
    }

    /** "92%", with the space some languages put before the sign. */
    fun percent(figure: String): String = words(R.string.percent, figure)
}
