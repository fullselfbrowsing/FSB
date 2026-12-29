package com.fullselfbrowsing.phone.indicator

/**
 * Something that exists only while a switch is on. The service holds the volume chord's MediaSession in one, so
 * the session exists only while Volume down x3 is on in Settings: off, no MediaSession is created at all.
 */
internal class Attached<T : Any>(
    private val attach: () -> T,
    private val release: (T) -> Unit,
) {
    var attached: T? = null
        private set

    /** On attaches once, however often it is called; off releases what is attached. */
    fun apply(on: Boolean) {
        if (on) {
            if (attached == null) attached = attach()
        } else {
            attached?.let { held ->
                attached = null
                release(held)
            }
        }
    }
}
