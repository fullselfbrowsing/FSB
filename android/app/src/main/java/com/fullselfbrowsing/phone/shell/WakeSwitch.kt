package com.fullselfbrowsing.phone.shell

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.session.WakeReady
import com.fullselfbrowsing.phone.vault.VaultKeyWrap
import com.fullselfbrowsing.phone.vault.VaultStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Allow agent to wake phone as Settings draws it (quick task 261223-30e): [ready] is whether FSB would do it, which is
 * more than the stored switch, and [saved] whether the vault holds a lock screen PIN, by its index alone. No PIN is read.
 */
internal data class WakeState(val ready: WakeReady, val saved: Boolean = false) {
    val on: Boolean get() = ready == WakeReady.On

    /** Why the switch is off though the owner turned it on, or null. */
    val note: String? get() = when (ready) {
        WakeReady.NeedsPin -> SettingsCopy.WAKE_NO_PIN
        WakeReady.PinFailed -> SettingsCopy.WAKE_PIN_FAILED
        WakeReady.On, WakeReady.Off -> null
    }

    /** What the question says about the PIN: that it failed, that it is saved, or what FSB does with it. */
    val question: String get() = when {
        saved && ready == WakeReady.PinFailed -> SettingsCopy.WAKE_ASK_FAILED
        saved -> SettingsCopy.WAKE_ASK_SAVED
        else -> SettingsCopy.WAKE_ASK
    }

    /** The question's button: the vault holds the PIN, or is about to. */
    val action: String get() = if (saved) SettingsCopy.WAKE_OPEN_VAULT else SettingsCopy.WAKE_ADD_PIN
}

/**
 * The switch's two ways. It and the Vault tab's Let the agent unlock this phone are one choice, stored together, so on a
 * phone with a secure screen lock it is only ever turned on by the Vault tab, once FSB has the PIN.
 */
internal object WakeSwitch {
    /** Whether turning it on needs the PIN: the phone has a secure screen lock, which FSB would have to open. */
    fun needsPin(context: Context): Boolean = VaultKeyWrap.secure(context)

    /** Off, with the copy of the PIN that works on a locked phone. The PIN itself stays in the vault. */
    fun turnOff(context: Context) = VaultStore.stopUnlocking(context) {}

    /** What the preferences alone say, for the first frame: the Keystore is not asked on the main thread. */
    internal fun stored(context: Context): WakeState = WakeState(runCatching {
        WakeReady.of(PhoneSettings.read(context).wakeForAgent, needsPin(context), PhoneSettings.autoUnlock(context),
            has = { true }, tripped = { false })
    }.getOrDefault(WakeReady.Off))

    /** The answer now. Not on the main thread. */
    internal fun read(context: Context): WakeState = WakeState(WakeReady.read(context),
        saved = runCatching { VaultStore.index(context).devicePins.isNotEmpty() }.getOrDefault(false))
}

/** [WakeState], read again on every change of [phone] and every return to the page, since a failed PIN changes it too. */
@Composable
internal fun wakeState(phone: PhoneSettings): WakeState {
    val context = LocalContext.current.applicationContext
    var returns by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { returns++ }
    val state by produceState(remember { WakeSwitch.stored(context) }, phone, returns) {
        value = withContext(Dispatchers.IO) { WakeSwitch.read(context) }
    }
    return state
}
