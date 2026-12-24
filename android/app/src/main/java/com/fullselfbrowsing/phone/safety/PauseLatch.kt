package com.fullselfbrowsing.phone.safety

class PauseLatch(private val changed: (Boolean) -> Unit = {}) {
    @Volatile var paused: Boolean = false
        private set

    fun trip() {
        paused = true
        changed(true)
    }

    fun clearFromResumeControl() {
        paused = false
        changed(false)
    }
}
