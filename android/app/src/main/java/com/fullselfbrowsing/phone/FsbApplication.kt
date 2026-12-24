package com.fullselfbrowsing.phone

import android.app.Application
import android.content.res.Configuration
import com.fullselfbrowsing.phone.shell.Languages
import com.fullselfbrowsing.phone.update.Updates
import kotlin.concurrent.thread

/**
 * The process: its words, before any screen or the service asks for one, the leftovers of removed features, and the daily
 * look for a new version.
 */
class FsbApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        Languages.start(this)
        thread(name = "fsb-retired") { Retired.clean(this) }
        Updates.start(this)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        Languages.follow(this)
    }
}
