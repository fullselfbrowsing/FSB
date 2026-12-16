package com.fullselfbrowsing.phone.shell

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.PhoneAccessibilityService

/**
 * The screen an agent's fill opens for its one biometric prompt (AUTH_ID). The owner's vault screens live in the
 * control panel's Vault tab; without an authorization this screen closes at once.
 */
class VaultActivity : ComponentActivity() {
    private val authorizationId get() = intent.getStringExtra(AUTH_ID)
    private var requester: PhoneAccessibilityService? = null
    private var prompted = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (authorizationId == null) { finish(); return }
        // The prompt names the app and the entry being filled, so this screen stays out of every capture, the
        // owner's too.
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        setContent {
            FsbProductTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Text(
                        "Waiting for biometric approval",
                        modifier = Modifier.windowInsetsPadding(WindowInsets.systemBars).padding(24.dp),
                    )
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        VaultSurface.enter()
    }

    override fun onStop() {
        VaultSurface.leave()
        super.onStop()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        val id = authorizationId ?: return
        if (!hasFocus || prompted) return
        prompted = true
        requester = PhoneAccessibilityService.active
        val service = requester
        if (service == null) finish() else service.vault.authenticate(id, this, ::finish)
    }

    override fun onDestroy() {
        authorizationId?.let { requester?.vault?.activityClosed(it) }
        super.onDestroy()
    }

    companion object {
        internal const val AUTH_ID = "vaultAuthorizationId"
    }
}
