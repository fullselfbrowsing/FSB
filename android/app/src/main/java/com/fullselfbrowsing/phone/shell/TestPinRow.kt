package com.fullselfbrowsing.phone.shell

import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import com.fullselfbrowsing.phone.session.TestLockPin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The test lock screen's PIN in Settings (quick task 261216-j18, D-07), so the owner can type it by hand. It is read
 * off the main thread and never made here: the first save with Test lock screen on makes it. The digits show only
 * behind Show test PIN, which is not saved, and only once the window is FLAG_SECURE, so they are in no screenshot,
 * recording or recents card, the owner's or the agent's. Turning Show test PIN off removes the digits first and the
 * flag two frames later (review B-IN-04).
 *
 * It reads the PIN again when the saved Test lock screen switch changes and after each write of the PIN, which the
 * save makes after it stores the switch (plan check W-H).
 */
@Composable
internal fun TestPinRow() {
    val context = LocalContext.current
    val testLock = phoneSettings().testLock
    val written by TestLockPin.written.collectAsState()
    // Whether it has been read, and the PIN. Until the first read, the row shows nothing.
    val read by produceState<Pair<Boolean, String?>>(false to null, testLock, written) {
        value = true to withContext(Dispatchers.IO) { TestLockPin.read(context) }
    }
    if (!read.first) return
    val stored = read.second
    if (stored == null) {
        Hint(SettingsCopy.NO_PIN)
        return
    }
    var shown by remember { mutableStateOf(false) }
    Toggle(SettingsCopy.SHOW_PIN, shown) { shown = it }
    val activity = LocalActivity.current ?: return
    // Review B-IN-04: the window manager does not apply a flag change in step with the next frame, so the flag is not
    // cleared in the pass that removes the digits. It is held for two frames after Show test PIN goes off, so a frame
    // without the digits has been drawn first. Leaving the tab still clears it at once, as the Vault tab does, so the
    // flag the Vault tab sets is never cleared late.
    var held by remember { mutableStateOf(false) }
    LaunchedEffect(shown) {
        if (shown) {
            held = true
        } else if (held) {
            withFrameNanos {}
            withFrameNanos {}
            held = false
        }
    }
    // True only while the window is FLAG_SECURE, so the digits wait for the flag every time.
    var secured by remember { mutableStateOf(false) }
    if (shown || held) {
        DisposableEffect(activity) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            secured = true
            onDispose {
                secured = false
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
        }
    }
    if (shown && secured) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(SettingsCopy.TEST_PIN, Modifier.weight(1f), color = colors.onSurfaceVariant)
            Text(stored, fontFamily = mono, letterSpacing = 0.2.em)
        }
    }
}
