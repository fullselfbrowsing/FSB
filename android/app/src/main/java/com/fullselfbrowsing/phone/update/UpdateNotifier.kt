package com.fullselfbrowsing.phone.update

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.shell.ConsentActivity
import com.fullselfbrowsing.phone.shell.NoticeCopy

/**
 * The updater's one notification, in a channel of its own that makes no sound: a version is ready and wants a tap, or
 * FSB was updated. A tap opens the Updates page. The second takes the first one's place.
 */
internal object UpdateNotifier {
    const val CHANNEL = "fsb-updates"
    private const val ID = 7231

    /** 1 to 8 are taken by AgentNotifier and RequestNotifier. */
    private const val OPEN_REQUEST = 9

    fun ready(context: Context, version: String) = show(context, NoticeCopy.updateReady(version), NoticeCopy.UPDATE_TAP)

    fun updated(context: Context, version: String) = show(context, NoticeCopy.updated(version), null)

    fun cancel(context: Context) {
        runCatching { context.getSystemService(NotificationManager::class.java)?.cancel(ID) }
    }

    private fun show(context: Context, title: String, text: String?) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(CHANNEL, NoticeCopy.UPDATES, NotificationManager.IMPORTANCE_LOW)
        channel.description = NoticeCopy.UPDATES_ABOUT
        runCatching {
            manager.createNotificationChannel(channel)
            manager.notify(ID, Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_agent)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(open(context))
                // Apart from the agent's, which holds Kill: Android would otherwise stack the two.
                .setGroup(CHANNEL)
                .setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .build())
        }
    }

    private fun open(context: Context): PendingIntent = PendingIntent.getActivity(
        context, OPEN_REQUEST,
        Intent(context, ConsentActivity::class.java)
            .putExtra(ConsentActivity.EXTRA_OPEN_UPDATES, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}
