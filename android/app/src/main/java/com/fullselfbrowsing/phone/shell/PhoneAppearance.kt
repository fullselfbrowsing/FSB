package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.fullselfbrowsing.phone.indicator.PillPosition

internal data class PhoneAppearance(
    val theme: String = "System",
    /** Where the agent's status pill docks: one of [PillPosition]'s keys, top right by default. */
    val pillPosition: String = PillPosition.DEFAULT.key,
    val highlights: Boolean = true,
    val ripples: Boolean = true,
    val recording: Boolean = true,
) {
    fun save(context: Context) {
        prefs(context).edit().putString("theme", theme).putString(PILL_POSITION, pillPosition).remove(LEGACY_BOTTOM)
            .putBoolean("highlights", highlights).putBoolean("ripples", ripples)
            .putBoolean("recording", recording).apply()
    }

    companion object {
        const val PILL_POSITION = "pillPosition"
        /** Before the six positions the pill was only at the top or the bottom, both centred. */
        private const val LEGACY_BOTTOM = "bottom"

        fun prefs(context: Context): SharedPreferences = context.getSharedPreferences("phone-appearance", Context.MODE_PRIVATE)
        fun read(context: Context) = with(prefs(context)) {
            PhoneAppearance(getString("theme", "System") ?: "System",
                PillPosition.stored(getString(PILL_POSITION, null), getBoolean(LEGACY_BOTTOM, false)).key,
                getBoolean("highlights", true), getBoolean("ripples", true), getBoolean("recording", true))
        }

        /** A drag on the pill during a run saves where it landed, as the extension's drop does. */
        fun savePillPosition(context: Context, position: PillPosition) {
            prefs(context).edit().putString(PILL_POSITION, position.key).remove(LEGACY_BOTTOM).apply()
        }
    }
}

@Composable
internal fun appearance(): PhoneAppearance {
    val context = LocalContext.current
    var value by remember { mutableStateOf(PhoneAppearance.read(context)) }
    DisposableEffect(context) {
        val prefs = PhoneAppearance.prefs(context)
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> value = PhoneAppearance.read(context) }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return value
}
