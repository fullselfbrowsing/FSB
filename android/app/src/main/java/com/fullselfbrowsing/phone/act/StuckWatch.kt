package com.fullselfbrowsing.phone.act

class StuckWatch {
    private var hash: String? = null
    private var count = 0

    fun note(value: String): String {
        if (value == hash) {
            count += 1
        } else {
            hash = value
            count = 1
        }
        return when {
            count >= 5 -> "force-stop"
            count >= 3 -> "stuck"
            else -> "continue"
        }
    }
}
