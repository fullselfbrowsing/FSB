package com.fullselfbrowsing.phone

/**
 * What this phone is called: the name its owner gave it in Android's settings, or its model. The phone says it when it
 * signs in to a computer it is paired with, and in nothing else: not in a log, and not in the usage reports.
 */
internal object DeviceName {
    /** The longest name the server keeps. A longer one it drops whole. */
    const val MAX = 64

    fun of(chosen: String?, model: String): String = said(chosen) ?: said(model).orEmpty()

    /** [text] as it may be sent, or null. A name that reads as instructions to an agent is not, as for an app's label. */
    private fun said(text: String?): String? {
        val name = Diagnostics.label(text.orEmpty().trim())
        val cut = if (name.length > MAX && name[MAX - 1].isHighSurrogate()) MAX - 1 else MAX
        return name.take(cut).trim().ifEmpty { null }
    }
}
