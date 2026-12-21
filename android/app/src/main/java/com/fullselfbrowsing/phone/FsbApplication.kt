package com.fullselfbrowsing.phone

import android.app.Application
import com.fullselfbrowsing.phone.shell.Words
import kotlin.concurrent.thread

/** The process: its words, before any screen or the service asks for one, and the leftovers of removed features. */
class FsbApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        Words.install(this)
        thread(name = "fsb-retired") { Retired.clean(this) }
    }
}
