package com.fullselfbrowsing.phone.indicator

import android.content.Context
import android.content.Intent
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.view.KeyEvent

class VolumeChord(
    private val now: () -> Long = { System.currentTimeMillis() },
    private val revoke: () -> Unit,
) {
    private val downs = ArrayDeque<Long>()

    fun note(keyCode: Int) {
        if (keyCode != VOLUME_DOWN) return
        val at = now()
        downs.addLast(at)
        while (downs.isNotEmpty() && at - downs.first() > WINDOW_MS) {
            downs.removeFirst()
        }
        if (downs.size >= 3) {
            downs.clear()
            revoke()
        }
    }

    fun attach(context: Context): MediaSession {
        val session = MediaSession(context, "fsb-agent")
        session.setCallback(object : MediaSession.Callback() {
            override fun onMediaButtonEvent(mediaButtonIntent: Intent): Boolean {
                val event = readKey(mediaButtonIntent)
                if (event?.action == KeyEvent.ACTION_DOWN) note(event.keyCode)
                return true
            }
        })
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, 0L, 1f)
                .build(),
        )
        session.isActive = true
        return session
    }

    private fun readKey(intent: Intent): KeyEvent? {
        return if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT)
        }
    }

    companion object {
        const val VOLUME_DOWN = KeyEvent.KEYCODE_VOLUME_DOWN
        const val WINDOW_MS = 800L
    }
}
