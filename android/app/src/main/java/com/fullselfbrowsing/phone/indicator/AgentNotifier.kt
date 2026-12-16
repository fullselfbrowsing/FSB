package com.fullselfbrowsing.phone.indicator

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import com.fullselfbrowsing.phone.shell.ConsentActivity
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.shell.HandsetState

/**
 * The agent notification's state, in the order the notification has always checked it. A dropped binding that waits
 * for the owner, with Reconnect automatically off, is "Disconnected", since nothing retries.
 */
internal fun notificationState(bound: Boolean, reconnecting: Boolean, paused: Boolean, waiting: Boolean = false): String = when {
    !bound -> "Waiting for pairing"
    reconnecting -> if (waiting) "Disconnected" else "Reconnecting to terminal"
    paused -> "Paused"
    else -> "Bound"
}

/** The agent notification's text: the state, then what Kill does. */
internal fun notificationText(state: String) = "$state. Kill stops the agent and turns FSB off."

class AgentNotifier(
    private val service: Service,
    private val badge: OverlayBadge,
) {
    fun startBound() {
        val manager = service.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL, "Agent", NotificationManager.IMPORTANCE_DEFAULT)
        channel.description = "Shows while a nearby agent can drive other apps"
        manager.createNotificationChannel(channel)
        service.startForeground(ID, statusNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        badge.show(service)
    }

    fun refresh() {
        service.getSystemService(NotificationManager::class.java).notify(ID, statusNotification())
    }

    /**
     * Puts the notification back after the owner swipes it away, which Android 14 and later allow for a foreground
     * service's notification. It is posted as the foreground notification again, so it stays ongoing and red; if
     * the system refuses that, it is posted as a plain update.
     */
    fun repost() {
        runCatching {
            service.startForeground(ID, statusNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        }.onFailure { refresh() }
    }

    private fun statusNotification(): Notification {
        val kill = PendingIntent.getService(
            service,
            1,
            Intent(service, service.javaClass).setAction(KillSwitch.ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val repost = PendingIntent.getService(
            service,
            REPOST_REQUEST,
            Intent(service, service.javaClass).setAction(KillSwitch.REPOST),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val text = notificationText(
            notificationState(HandsetState.bound.value, HandsetState.reconnecting.value, HandsetState.paused.value,
                HandsetState.waiting.value),
        )
        val builder = Notification.Builder(service, CHANNEL)
            .setSmallIcon(R.drawable.ic_agent)
            .setContentTitle("Full Self Browsing")
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setColor(KillSwitch.RED.toInt())
            .setColorized(true)
            .setContentIntent(openControls())
            .setDeleteIntent(repost)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(service, R.drawable.ic_agent),
                    "Kill",
                    kill,
                ).build(),
            )
        // minSdk is 30; Android 12 and later may otherwise hold a foreground service's notification back for seconds.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return builder.build()
    }

    private fun openControls(): PendingIntent = PendingIntent.getActivity(service, 2,
        Intent(service, ConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun setActing() {
        badge.setActing()
    }

    fun clearActing() {
        badge.clearActing()
    }

    fun showStopped(explanation: String) {
        val manager = service.getSystemService(NotificationManager::class.java)
        manager.notify(
            STOPPED_ID,
            Notification.Builder(service, CHANNEL)
                .setSmallIcon(R.drawable.ic_agent)
                .setContentTitle("Agent stopped")
                .setContentIntent(openControls())
                .setContentText(explanation)
                .setStyle(Notification.BigTextStyle().bigText(explanation))
                .setAutoCancel(true)
                .build(),
        )
    }

    companion object {
        const val CHANNEL = "fsb-agent"
        const val ID = 7225
        private const val STOPPED_ID = 7226

        /** 1 (Kill) and 2 (open controls) are taken here, and 3, 4 and 5 by RequestNotifier. */
        private const val REPOST_REQUEST = 6
    }
}
