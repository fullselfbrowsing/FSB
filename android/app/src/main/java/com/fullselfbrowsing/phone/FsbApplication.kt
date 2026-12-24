package com.fullselfbrowsing.phone

import android.app.Application
import android.content.res.Configuration
import com.fullselfbrowsing.phone.shell.Languages
import kotlin.concurrent.thread

/** The process: its words, before any screen or the service asks for one, and the leftovers of removed features. */
class FsbApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        Languages.start(this)
        thread(name = "fsb-retired") { Retired.clean(this) }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        Languages.follow(this)
    }
}
