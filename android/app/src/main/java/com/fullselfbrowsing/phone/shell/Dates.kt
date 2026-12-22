package com.fullselfbrowsing.phone.shell

import android.text.format.DateFormat
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Short dates and hours, in the language of the words on screen. English reads "22 Nov" and "Wed, 16 Dec", as the design
 * writes them; another language takes its own order from the system.
 */
internal object Dates {
    private val locale: Locale get() = Words.locale

    /** "22 Nov". */
    fun day(date: LocalDate): String = format(date, "dMMM", "d MMM")

    /** "Feb 19": the onboarding's Paired until, on Done (D-17). */
    fun monthDay(date: LocalDate): String = format(date, "MMMd", "MMM d")

    /** "Wed, 16 Dec". */
    fun weekdayAndDay(date: LocalDate): String = format(date, "EEEdMMM", "EEE, d MMM")

    /** "Tue". */
    fun weekday(date: LocalDate): String = DateTimeFormatter.ofPattern("EEE", locale).format(date)

    /** "2 PM", or "14:00" on a phone set to a 24-hour clock. */
    fun hour(hour: Int, hour24: Boolean): String {
        val pattern = if (hour24) "HH:mm" else best("ha", "h a")
        return DateTimeFormatter.ofPattern(pattern, locale).format(LocalTime.of(hour, 0))
    }

    /** "Dec 21, 1:02 AM", or "Dec 21, 13:02" on a phone set to a 24-hour clock. */
    fun dayAndTime(at: Long, hour24: Boolean, zone: ZoneId = ZoneId.systemDefault()): String {
        val pattern = if (hour24) best("MMMdHm", "MMM d, HH:mm") else best("MMMdhm", "MMM d, h:mm a")
        return DateTimeFormatter.ofPattern(pattern, locale).format(Instant.ofEpochMilli(at).atZone(zone))
    }

    private fun format(date: LocalDate, skeleton: String, english: String): String =
        DateTimeFormatter.ofPattern(best(skeleton, english), locale).format(date)

    /** The system's own pattern may hold letters java.time does not read; those languages fall back to the English order. */
    private fun best(skeleton: String, english: String): String {
        if (locale.language == "en") return english
        val pattern = DateFormat.getBestDateTimePattern(locale, skeleton) ?: return english
        return if (runCatching { DateTimeFormatter.ofPattern(pattern, locale) }.isSuccess) pattern else english
    }
}
