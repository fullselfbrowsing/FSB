package com.fullselfbrowsing.phone.update

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat

/** Android's answers: how an install went, and that this app was replaced by another version of itself. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            val pending = goAsync()
            return Updates.replaced(app) { pending.finish() }
        }
        if (intent.action != ANSWER) return
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val question = if (status == PackageInstaller.STATUS_PENDING_USER_ACTION)
            IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) else null
        Updates.answered(app, status, intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, 0),
            intent.getBooleanExtra(BY_OWNER, false), question)
    }

    companion object {
        const val ANSWER = "com.fullselfbrowsing.phone.UPDATE_ANSWER"
        const val BY_OWNER = "byOwner"
    }
}
