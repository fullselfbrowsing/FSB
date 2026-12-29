package com.fullselfbrowsing.phone.shell

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.R

/*
 * The onboarding without a computer (owner, 2026-12-26). The owner's design pairs a computer and has no such step, so it is
 * made of the parts of Allow, whose place it takes: the eyebrow, the heading, the facts, the message and the buttons.
 */

private val TRIAL = ObIcon(R.drawable.ic_ob_bolt, 14.9.dp, 17.dp)
private val ACCOUNT = ObIcon(R.drawable.ic_ob_plug, 12.8.dp, 17.dp)
private val WHERE = ObIcon(R.drawable.ic_shield_half, 17.dp)
private val STOPS = ObIcon(R.drawable.ic_ob_power_off, 17.dp)
private val WAVEFORM = ObIcon(R.drawable.ic_waveform, 18.dp)
private val IS_ON = ObIcon(R.drawable.ic_ob_circle_check, 15.dp)
private val REFUSED = ObIcon(R.drawable.ic_ob_circle_xmark, 15.dp)

/**
 * Voice, the fourth step when "No computer? Talk to FSB" was tapped on Pair: what voice runs on, where the words go and how
 * to stop it, all in view before "Turn on voice" (D-17). The button turns on the switch that Agent and safety has, which asks
 * for the microphone first and stays off when that is refused (D-03). Once voice is on it says Continue: the step never
 * moves on by itself, as Access does not.
 *
 * - **On the free trial:** limited usage and the days until it expires, or why it cannot be used now. FSB's server is asked
 *   how the trial stands while the step shows, as the trial's page in Settings asks it.
 * - **With an account connected:** OpenRouter, and nothing is asked of FSB's server.
 * - **FSB switched off meanwhile:** nothing would listen, so Access asks for it again, as Allow does (review WR-51).
 *
 * The waveform is in FSB's notification, so while that cannot show, its switch is here as on Access. Its pane title is "Talk
 * to FSB" (UD-6).
 */
@Composable
internal fun VoiceStep(host: OnboardingHost, actions: OnboardingActions) {
    ObPaneTitle(OnboardingCopy.VOICE_TITLE)
    val context = LocalContext.current
    val activity = LocalActivity.current as? ConsentActivity
    val flow = host.flow
    val voice = voiceTurn(openRouter())
    val account = voice.state?.connected == true
    val trial = freeTrial(ask = flow.step == ObStep.Allow && voice.state?.connected == false)
    val shows = agentNotificationShows()
    // Once it was missing its row stays, so nothing moves as it is switched on.
    var missing by remember { mutableStateOf(false) }
    LaunchedEffect(shows) { if (shows == false) missing = true }
    LaunchedEffect(voice.on) { host.update { it.speaking(voice.on) } }
    val ready = flow.speaks && flow.on

    fun turnOn() {
        if (!fsbOn(context)) host.update { it.fsbOff() } else if (voice.state != null) voice.turn(true)
    }

    val eyebrow = rememberFlight(0f)
    val title = rememberFlight(.08f)
    val lead = rememberFlight(.16f)
    val first = rememberFlight(.3f)
    val second = rememberFlight(.37f)
    val third = rememberFlight(.44f)
    val notes = rememberFlight(.51f)
    val say = rememberFlight(.6f)
    val back = rememberFlight(.7f)
    val go = rememberFlight(.75f)
    val foot = rememberFlight(.8f)
    Column(Modifier.fillMaxSize()) {
        // `.body` (line 29): the rest of the column, its content centred.
        Column(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.Center) {
            ObEyebrow(OnboardingCopy.VOICE_EYEBROW, Modifier.flies(eyebrow))
            ObHeading(OnboardingCopy.VOICE_TITLE, ObDisplay.H2, Modifier.flies(title))
            ObLead(OnboardingCopy.VOICE_LEAD, Modifier.flies(lead))
            FactList(listOf(
                if (account) ObFact(ACCOUNT, SettingsCopy.OPENROUTER, AnnotatedString(SettingsCopy.CONNECTED), first)
                else ObFact(TRIAL, SettingsCopy.TRIAL, AnnotatedString(trial.reason?.let(VoiceCopy::why) ?: OnboardingCopy.voiceTrial(trial.days)), first),
                ObFact(WHERE, OnboardingCopy.VOICE_WHERE_TITLE, AnnotatedString(voice.where), second),
                ObFact(STOPS, OnboardingCopy.FACT_STOPS, AnnotatedString(OnboardingCopy.FACT_STOPS_TEXT), third),
            ))
            if (missing) NotificationsSwitch(notes, shows == true, OnboardingCopy.VOICE_NOTIFICATIONS_TEXT) {
                host.press(notes)
                notificationsTapped(context, activity)
            }
            // `.say` (line 78): at least 32 high, so nothing moves as the message comes and goes.
            Box(Modifier.flies(say).fillMaxWidth().heightIn(min = ObSizes.SAY_MIN)) {
                when {
                    ready -> ObMessage(OnboardingCopy.VOICE_ON, tone = ObTone.Ok, icon = IS_ON)
                    voice.refused -> ObMessage(SettingsCopy.VOICE_NO_MICROPHONE, tone = ObTone.Bad, icon = REFUSED)
                }
            }
        }
        ObNav {
            ObBack(back) { host.back() }
            ObGo(
                if (ready) OnboardingCopy.CONTINUE else OnboardingCopy.VOICE_TURN_ON,
                go,
                Modifier.weight(1f),
                leading = if (ready) null else WAVEFORM,
                trailing = if (ready) ObIcons.ARROW else null,
            ) { if (ready) host.next() else turnOn() }
        }
        ObFoot(if (ready) null else OnboardingCopy.SKIP, foot) { actions.skip() }
    }
}
