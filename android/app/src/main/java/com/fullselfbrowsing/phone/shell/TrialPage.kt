package com.fullselfbrowsing.phone.shell

import android.content.SharedPreferences
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.autopilot.FsbTrial
import com.fullselfbrowsing.phone.autopilot.OpenRouterAccount
import kotlin.math.floor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * The FSB free trial in Settings (owner, 2026-12-26): its row on the API card, and its page. The owner's designs have
 * neither, so both are made of the rows, cards and notes that Settings has.
 */

/**
 * How the trial stands, as it was last told. With [ask] FSB's server is asked too, once, and its answer shows when it
 * comes. Nothing is asked while the owner's own account is connected: then nothing of theirs goes to FSB's server.
 */
@Composable
internal fun freeTrial(ask: Boolean): FsbTrial.View {
    val app = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val trial = remember(app) { FsbTrial.of(app) }
    var view by remember { mutableStateOf(trial.view()) }
    DisposableEffect(app) {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> scope.launch { view = trial.view() } }
        val prefs = OpenRouterAccount.prefs(app)
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    LaunchedEffect(ask) {
        if (ask) withContext(Dispatchers.IO) { trial.refresh() }
        view = trial.view()
    }
    return view
}

/** What stands at the end of the trial's row. [used]: voice runs on it, as no account is connected. */
internal fun trialValue(view: FsbTrial.View, used: Boolean): String = when {
    !used -> SettingsCopy.TRIAL_UNUSED
    view.phase == FsbTrial.Phase.OVER -> SettingsCopy.TRIAL_OVER
    view.reason != null -> SettingsCopy.TRIAL_WAITS
    else -> SettingsCopy.trialLeft(left(view))
}

/** How the trial stands, in a sentence: the days it has left, that it has not begun, or why it cannot be used. */
internal fun trialLine(view: FsbTrial.View): String = when {
    view.reason != null -> VoiceCopy.why(view.reason)
    view.phase == FsbTrial.Phase.ACTIVE && view.daysLeft != null -> SettingsCopy.trialDays(view.daysLeft)
    else -> SettingsCopy.TRIAL_NEW
}

/** Rounded down, so that a trial with a part of a cent left does not say it has a whole one. */
private fun left(view: FsbTrial.View): String = Figures.cost(floor(view.leftUsd * 100 + ROUNDING) / 100, 2)

private const val ROUNDING = 1e-6

/** FSB free trial: what is left, what it is, how long it lasts, and where the words and the screens go. */
@Composable
internal fun TrialPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val context = LocalContext.current
    val account = openRouter()
    val used = account?.connected != true
    val view = freeTrial(ask = account != null && used)
    SettingsPage(status, SettingsCopy.TRIAL, back, scroll) {
        SettingsSection {
            SettingsCard { TrialMeter(view, used) }
            CardNote(SettingsCopy.TRIAL_WHAT)
            CardNote(SettingsCopy.trialTerms(view.days, Figures.cost(view.limitUsd, 2)))
            CardNote(SettingsCopy.TRIAL_DATA)
        }
        SettingsSection {
            SettingsCard { OutsideRow(HelpCopy.PRIVACY, note = HelpCopy.PRIVACY_CAPTION) { openLink(context, HelpLinks.PRIVACY) } }
        }
    }
}

/** What is left, in words and as a bar, which says nothing the words do not. It does not move, so it needs no calm. */
@Composable
private fun TrialMeter(view: FsbTrial.View, used: Boolean) {
    Column(
        Modifier.fillMaxWidth().padding(SettingsSizes.ROW_PAD_H).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(SettingsCopy.trialMeter(left(view), Figures.cost(view.limitUsd, 2)),
            style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurface))
        val round = RoundedCornerShape(50)
        val share = (view.leftUsd / view.limitUsd).toFloat().coerceIn(0f, 1f)
        Box(Modifier.fillMaxWidth().height(8.dp).background(colors.outlineVariant, round)) {
            if (share > 0f) Box(Modifier.fillMaxWidth(share).fillMaxHeight().background(colors.primary, round))
        }
        Text(if (used) trialLine(view) else SettingsCopy.TRIAL_UNUSED,
            style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
    }
}
