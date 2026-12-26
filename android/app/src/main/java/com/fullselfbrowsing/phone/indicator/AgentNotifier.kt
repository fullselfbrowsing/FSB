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
import android.view.View
import android.widget.RemoteViews
import com.fullselfbrowsing.phone.shell.ConsentActivity
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.shell.ConsentCopy
import com.fullselfbrowsing.phone.shell.HandsetState
import com.fullselfbrowsing.phone.shell.NoticeCopy
import com.fullselfbrowsing.phone.shell.OverviewCopy
import com.fullselfbrowsing.phone.shell.ShellCopy
import com.fullselfbrowsing.phone.voice.VoiceService

/**
 * The agent notification's one line. A session that was interrupted waits for the owner whatever the connection does, so
 * it comes before that, as on the Overview.
 *
 * The line stands in the shade all day, so it says quietly that no terminal is there (owner, 2026-12-25). While the owner
 * can speak to FSB nothing is missing without one, and it is "FSB is ready". Otherwise "Reconnecting" is for a drop that
 * may be over in a moment, and once the phone is [away] it is "Away", as in the app's header, though the phone goes on
 * dialling. A dropped binding that waits for the owner, with Reconnect automatically off, is "Agent disconnected", since
 * nothing retries.
 */
internal fun notificationState(bound: Boolean, reconnecting: Boolean, paused: Boolean, waiting: Boolean = false,
    interrupted: Boolean = false, voice: VoiceButton = VoiceButton.NONE, away: Boolean = false): String = when {
    voice == VoiceButton.STOP -> NoticeCopy.AUTOPILOT_ON
    bound && interrupted -> NoticeCopy.PAUSED
    voice == VoiceButton.START && (!bound || reconnecting) -> NoticeCopy.READY
    !bound -> NoticeCopy.WAITING
    reconnecting && waiting -> NoticeCopy.DISCONNECTED
    reconnecting -> if (away) NoticeCopy.AWAY else NoticeCopy.RECONNECTING
    paused -> NoticeCopy.PAUSED
    else -> NoticeCopy.CONNECTED
}

/** Whether the notification offers Resume agent: only beside "Agent paused", while the agent waits for the owner. */
internal fun notificationResumes(bound: Boolean, reconnecting: Boolean, paused: Boolean, interrupted: Boolean): Boolean =
    bound && (interrupted || (paused && !reconnecting))

/** The round button beside Kill: the waveform that starts the voice autopilot, the square that ends it, or none. */
internal enum class VoiceButton { NONE, START, STOP }

/**
 * [ready]: continuous voice is on in Settings, with a key and the microphone allowed. While a terminal's agent holds the
 * phone, or waits for the owner to resume it, there is no waveform (owner, 2026-12-24): one agent works at a time.
 */
internal fun voiceButton(ready: Boolean, on: Boolean, held: Boolean, waits: Boolean): VoiceButton = when {
    on -> VoiceButton.STOP
    ready && !held && !waits -> VoiceButton.START
    else -> VoiceButton.NONE
}

/**
 * The stopped notification: its title, and the text under it. The owner's own stop is one line, since they know
 * why; any other stop keeps its reason.
 */
internal fun stoppedNotice(reason: String): Pair<String, String?> =
    if (reason == KillSwitch.BY_OWNER) NoticeCopy.YOU_STOPPED to null else ConsentCopy.STOPPED_TITLE to ShellCopy.stopReason(reason)

class AgentNotifier(
    private val service: Service,
    private val badge: OverlayBadge,
    /** A terminal's agent holds the phone now. */
    private val held: () -> Boolean = { false },
) {
    fun startBound() {
        channel()
        service.startForeground(ID, statusNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        badge.show(service)
    }

    /** Makes the channel, or gives it its name in the words' language now. */
    private fun channel() {
        val channel = NotificationChannel(CHANNEL, NoticeCopy.CHANNEL, NotificationManager.IMPORTANCE_DEFAULT)
        channel.description = NoticeCopy.CHANNEL_ABOUT
        service.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    /** The notification and its channel again, in the words' language now. */
    fun renew() {
        channel()
        refresh()
    }

    fun refresh() {
        service.getSystemService(NotificationManager::class.java).notify(ID, statusNotification())
    }

    /**
     * Puts the notification back after the owner swipes it away, which Android 14 and later allow for a foreground
     * service's notification. It is posted as the foreground notification again, so it stays ongoing; if the
     * system refuses that, it is posted as a plain update.
     */
    fun repost() {
        runCatching {
            service.startForeground(ID, statusNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        }.onFailure { refresh() }
    }

    /** The notification as it stands, for the voice service, which shows the same one. */
    fun current(): Notification = statusNotification()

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
        val resume = PendingIntent.getService(
            service,
            RESUME_REQUEST,
            Intent(service, service.javaClass).setAction(KillSwitch.RESUME),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val interrupted = HandsetState.interrupted.value
        val waits = notificationResumes(HandsetState.bound.value, HandsetState.reconnecting.value, HandsetState.paused.value, interrupted)
        val voice = voiceButton(HandsetState.voiceReady.value, HandsetState.voiceOn.value, held(), waits)
        val state = notificationState(HandsetState.bound.value, HandsetState.reconnecting.value, HandsetState.paused.value,
            HandsetState.waiting.value, interrupted, voice, HandsetState.away.value)
        // While the autopilot listens the owner's next words resume it, and there is no room for a second button.
        val resumes = waits && voice != VoiceButton.STOP
        val speak = PendingIntent.getService(
            service,
            VOICE_REQUEST,
            VoiceService.intent(service, if (voice == VoiceButton.STOP) VoiceService.STOP else VoiceService.START),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        // One line with Kill on it needs a layout of FSB's own; Android still draws the icon and the frame, in its own
        // colours. Android opens out the notification at the top of the shade by itself, so the opened view is the same
        // line, with Android's own Kill, and Resume agent, under it as a second way to the same.
        // In a group of its own: Android otherwise stacks it with an app request, and the stack hides Kill.
        val line = RemoteViews(service.packageName, R.layout.notification_agent).apply {
            setTextViewText(R.id.agent_state, state)
            setViewVisibility(R.id.agent_resume, if (resumes) View.VISIBLE else View.GONE)
            setTextViewText(R.id.agent_resume_label, OverviewCopy.RESUME)
            setContentDescription(R.id.agent_resume, OverviewCopy.RESUME)
            setOnClickPendingIntent(R.id.agent_resume, resume)
            setViewVisibility(R.id.agent_voice, if (voice == VoiceButton.NONE) View.GONE else View.VISIBLE)
            setImageViewResource(R.id.agent_voice_icon, if (voice == VoiceButton.STOP) R.drawable.ic_voice_stop else R.drawable.ic_waveform)
            setContentDescription(R.id.agent_voice, if (voice == VoiceButton.STOP) NoticeCopy.VOICE_STOP_SAID else NoticeCopy.VOICE_START_SAID)
            setOnClickPendingIntent(R.id.agent_voice, speak)
            setTextViewText(R.id.agent_kill_label, OverviewCopy.KILL)
            setContentDescription(R.id.agent_kill, NoticeCopy.KILL_SAID)
            setOnClickPendingIntent(R.id.agent_kill, kill)
        }
        val builder = Notification.Builder(service, CHANNEL)
            .setSmallIcon(R.drawable.ic_agent)
            .setContentTitle(state)
            .setContentText(NoticeCopy.KILL_EXPLAINS)
            .setStyle(Notification.DecoratedCustomViewStyle())
            .setCustomContentView(line)
            .setCustomBigContentView(line)
            .setGroup(CHANNEL)
            .setShowWhen(false)
            .setContentIntent(openControls())
            .setDeleteIntent(repost)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            // On a lock screen that hides private notifications this one still shows whole, with Kill on it: an agent may
            // be waiting to wake the phone. It names the agent's state and nothing it does.
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (resumes) builder.addAction(action(OverviewCopy.RESUME, resume)
            // From the lock screen Android asks for the unlock first. The row's own button cannot ask, so the service does.
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAuthenticationRequired(true) }.build())
        builder.addAction(action(OverviewCopy.KILL, kill).build())
        // minSdk is 30; Android 12 and later may otherwise hold a foreground service's notification back for seconds.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return builder.build()
    }

    private fun action(label: String, sent: PendingIntent) =
        Notification.Action.Builder(Icon.createWithResource(service, R.drawable.ic_agent), label, sent)

    /**
     * The app, from the agent notification and the stopped one. With SINGLE_TOP, as every sender to it has, an open
     * screen gets the intent and stays where it is; CLEAR_TOP alone finished it and started a new one, which lost an
     * open onboarding and its pairing (review WR-56).
     */
    private fun openControls(): PendingIntent = PendingIntent.getActivity(service, CONTROLS_REQUEST,
        Intent(service, ConsentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun setActing() {
        badge.setActing()
    }

    fun clearActing() {
        badge.clearActing()
    }

    fun showStopped(reason: String) {
        val (title, why) = stoppedNotice(reason)
        val builder = Notification.Builder(service, CHANNEL)
            .setSmallIcon(R.drawable.ic_agent)
            .setContentTitle(title)
            .setContentIntent(openControls())
            .setShowWhen(false)
            .setAutoCancel(true)
        why?.let { builder.setContentText(it).setStyle(Notification.BigTextStyle().bigText(it)) }
        service.getSystemService(NotificationManager::class.java).notify(STOPPED_ID, builder.build())
    }

    companion object {
        const val CHANNEL = "fsb-agent"
        const val ID = 7225
        private const val STOPPED_ID = 7226

        /** 1 (Kill), 7 (open controls) and 8 (Resume) are taken here, 3, 4 and 5 by RequestNotifier, and 2 is left unused. */
        private const val REPOST_REQUEST = 6
        private const val RESUME_REQUEST = 8
        private const val VOICE_REQUEST = 9

        /**
         * Open controls, since review WR-56. Not 2, which older builds sent with CLEAR_TOP alone: FLAG_UPDATE_CURRENT
         * replaces only the extras of a record Android still holds, so a record left from before an update would keep
         * those flags.
         */
        private const val CONTROLS_REQUEST = 7
    }
}
