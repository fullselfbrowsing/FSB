package com.fullselfbrowsing.phone.shell

import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
 * recording or recents card, the owner's or the agent's.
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
    // New each time the PIN is shown, so the digits wait for the flag every time.
    var secured by remember(shown) { mutableStateOf(false) }
    if (shown) {
        DisposableEffect(activity) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            secured = true
            onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
        }
    }
    if (shown && secured) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(SettingsCopy.TEST_PIN, Modifier.weight(1f), color = colors.onSurfaceVariant)
            Text(stored, fontFamily = mono, letterSpacing = 0.2.em)
        }
    }
}
