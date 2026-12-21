package com.fullselfbrowsing.phone.shell

import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.os.Bundle
import android.os.Parcelable
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.capability.ReplyGrant

class ReplyGrantActivity : ComponentActivity() {
    private var registered = false

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Languages.context(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        blankRecentsPreview()
        val service = PhoneAccessibilityService.active
        if (service == null || intent.action != ACTION_SHARE_REPLY) {
            finish()
            return
        }
        val reply = runCatching {
            @Suppress("DEPRECATION")
            ReplyGrant.fromActivity(
                this,
                callingPackage,
                intent.getParcelableExtra<Parcelable>(EXTRA_ACTION) as? PendingIntent,
                intent.getParcelableExtra<Parcelable>(EXTRA_INPUT) as? RemoteInput,
                intent.getStringExtra(EXTRA_DESTINATION),
                service.bridge.connectionGeneration,
            )
        }.getOrNull()
        if (reply == null) {
            finish()
            return
        }
        registered = true
        opened += 1
        enableEdgeToEdge()
        setContent {
            FsbProductTheme {
                // The app's own background and ink: without them the words were black on Android's dark grey window.
                Surface(Modifier.fillMaxSize(), color = colors.background, contentColor = colors.onBackground) {
                    Column(
                        Modifier.windowInsetsPadding(WindowInsets.systemBars).verticalScroll(rememberScrollState()).padding(24.dp),
                    ) {
                        Text(ApprovalCopy.REPLY_TITLE, color = colors.primary)
                        Text(ApprovalCopy.replyApp(reply.packageName))
                        Text(ApprovalCopy.replyConversation(reply.destination))
                        Text(ApprovalCopy.REPLY_BODY)
                        Button(onClick = {
                            if (hasWindowFocus() && service.acceptReplyGrant(reply)) setResult(RESULT_OK)
                            finish()
                        }) { Text(ApprovalCopy.REPLY_SHARE) }
                        Button(onClick = { finish() }) { Text(SettingsCopy.CANCEL) }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        if (registered) opened -= 1
        super.onDestroy()
    }

    companion object {
        const val ACTION_SHARE_REPLY = "com.fullselfbrowsing.phone.SHARE_REPLY_ACTION"
        const val EXTRA_ACTION = "reply_action"
        const val EXTRA_INPUT = "remote_input"
        const val EXTRA_DESTINATION = "destination_label"
        @Volatile private var opened = 0

        fun isShowing(): Boolean = opened > 0
    }
}
