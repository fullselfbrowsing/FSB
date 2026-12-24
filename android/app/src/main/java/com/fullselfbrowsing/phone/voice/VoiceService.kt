package com.fullselfbrowsing.phone.voice

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.indicator.AgentNotifier

/**
 * Lets FSB hear while another app is in front. Android gives a service the microphone only when the user started it by
 * something they can see, which the waveform on the notification is, and shows its own green dot for as long as it runs.
 * It holds the microphone's foreground type and nothing else: what is said and done is the autopilot's
 * ([com.fullselfbrowsing.phone.autopilot.VoiceAutopilot]), in the accessibility service.
 *
 * It shows the agent notification, under the same id, so there is one notification and not two.
 */
class VoiceService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val phone = PhoneAccessibilityService.active
        when {
            phone == null -> stopSelf()
            intent?.action == STOP -> {
                phone.voice.stop()
                // Listening may be over while a task goes on. Then this was started for the tap alone.
                stopSelf()
            }
            intent?.action != START -> stopSelf()
            // On a locked phone anyone can reach the notification, so the unlock comes first.
            !phone.voiceMayStart() -> {
                stopSelf()
                phone.askUnlockForVoice()
            }
            hold(phone) -> {
                phone.closeShade()
                phone.voice.start()
            }
            else -> {
                // The tap is answered all the same: the pill says that there is no microphone.
                stopSelf()
                phone.closeShade()
                phone.voice.start(hears = false)
            }
        }
        return START_NOT_STICKY
    }

    /** False when Android does not give the microphone: the permission is gone, or the tap was too long ago. */
    private fun hold(phone: PhoneAccessibilityService): Boolean = runCatching {
        startForeground(AgentNotifier.ID, phone.agentNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    }.isSuccess

    override fun onDestroy() {
        // The notification stays: it is the accessibility service's.
        stopForeground(STOP_FOREGROUND_DETACH)
        PhoneAccessibilityService.active?.voice?.unheld()
        super.onDestroy()
    }

    companion object {
        const val START = "com.fullselfbrowsing.phone.VOICE_START"
        const val STOP = "com.fullselfbrowsing.phone.VOICE_STOP"

        fun intent(context: Context, action: String): Intent = Intent(context, VoiceService::class.java).setAction(action)

        /** Lets the microphone go, once voice is over. */
        fun end(context: Context) {
            context.stopService(Intent(context, VoiceService::class.java))
        }
    }
}
