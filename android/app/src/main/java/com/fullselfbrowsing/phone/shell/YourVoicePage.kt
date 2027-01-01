package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.pm.PackageManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.withResumed
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.autopilot.VoiceAutopilot
import com.fullselfbrowsing.phone.autopilot.VoiceFace
import com.fullselfbrowsing.phone.voice.ListenTo
import com.fullselfbrowsing.phone.voice.SavedVoice
import com.fullselfbrowsing.phone.voice.SpeakerModel
import com.fullselfbrowsing.phone.voice.VoiceLearner
import com.fullselfbrowsing.phone.voice.VoiceLockStore
import com.fullselfbrowsing.phone.voice.VoiceRecording
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Your voice, which the design does not have (issue 250): the owner reads a few sentences aloud, and from then on voice
 * listens to them alone ([com.fullselfbrowsing.phone.voice.ListenTo.ME]). Saving, replacing and deleting it ask for the
 * fingerprint or the PIN of the phone first ([confirmOwner]). A phone without a screen lock has neither, and no voice is
 * saved on one: whoever finds it could save theirs.
 *
 * Reading ends when the page or the app is left, or nobody reads, and nothing of it is kept then.
 */
@Composable
internal fun YourVoicePage(status: String, scroll: ScrollState, back: () -> Unit) {
    val activity = LocalActivity.current ?: return
    val app = activity.applicationContext
    val scope = rememberCoroutineScope()
    val store = remember { VoiceLockStore.of(app) }
    val tells = remember { SpeakerModel.isIn(app) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    /** The voice that is saved, or null until that is read. */
    var saved by remember { mutableStateOf<SavedVoice?>(null) }
    var recording by remember { mutableStateOf<VoiceRecording?>(null) }
    /** What became of the last try, and whether that is good news. */
    var told by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    var locks by remember { mutableStateOf(hasScreenLock(activity)) }
    /** Counts up when what is kept may have changed, or may be readable again. */
    var seen by remember { mutableIntStateOf(0) }
    /** Android was asked for the microphone, and it was refused. */
    var refused by rememberSaveable { mutableStateOf(false) }

    fun end() {
        recording?.close()
        recording = null
    }
    fun begin() {
        // Nothing would end it behind another app: that it left the front was told already.
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        // A talk that is on would take what is read for commands, and still hold the voice that is replaced.
        PhoneAccessibilityService.active?.voice?.stop()
        end()
        recording = VoiceRecording(app).also { it.start() }
    }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { given ->
        if (given) begin() else {
            told = SettingsCopy.VOICE_NO_MICROPHONE to false
            if (refused) microphoneSettings(activity)
            refused = true
        }
    }

    LaunchedEffect(seen) { saved = withContext(Dispatchers.IO) { store.saved() } }
    // With large type the button is far down, and what comes next is said at the top.
    LaunchedEffect(recording, told) { scroll.scrollTo(0) }
    // Back from Android's settings, where a screen lock may have been set.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { locks = hasScreenLock(activity) }
    // Or from the unlock that a voice nobody could read was waiting for.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { seen += 1 }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { end() }
    DisposableEffect(Unit) { onDispose { end() } }

    val now = recording
    if (now != null) {
        val state by now.state.collectAsState()
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f)) {
                SettingsPage(status, SettingsCopy.YOUR_VOICE, back, scroll) { Reading(state, cancel = ::end) }
            }
            Learned(state)
        }
        LaunchedEffect(state) {
            val last = state
            if (last is VoiceRecording.State.Reading) return@LaunchedEffect
            end()
            when (last) {
                is VoiceRecording.State.Learnt -> scope.launch {
                    val kept = withContext(Dispatchers.IO) { store.save(last.print) }
                    saved = if (kept) SavedVoice.READY else SavedVoice.NONE
                    told = if (kept) SettingsCopy.VOICE_DONE to true else SettingsCopy.VOICE_NOT_KEPT to false
                }
                // It was allowed to listen, or it would not have begun.
                VoiceRecording.State.Deaf -> told = VoiceCopy.why(VoiceAutopilot.NO_MICROPHONE) to false
                VoiceRecording.State.Broken -> told = VoiceCopy.why("speaker_model") to false
                else -> told = SettingsCopy.VOICE_FAILED to false
            }
        }
        return
    }
    SettingsPage(status, SettingsCopy.YOUR_VOICE, back, scroll) {
        SettingsSection {
            SettingsCard { FactsRow(SettingsCopy.YOUR_VOICE) { RowText(savedValue(saved)) } }
            told?.let { (text, good) -> Told(text, good) }
            if (tells && saved == SavedVoice.UNREADABLE) CardNote(SettingsCopy.VOICE_UNREADABLE, dangerHue())
            CardNote(SettingsCopy.VOICE_WHAT)
            CardNote(if (locks) SettingsCopy.VOICE_HOW else SettingsCopy.VOICE_NEEDS_LOCK)
        }
        if (tells) Primary(if (saved?.kept == true) SettingsCopy.VOICE_RECORD_AGAIN else SettingsCopy.VOICE_RECORD, enabled = locks && saved != null) {
            told = null
            scope.launch {
                if (!confirmOwner(activity)) return@launch
                if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) begin()
                else ask.launch(Manifest.permission.RECORD_AUDIO)
            }
        }
        if (saved?.kept == true) SettingsSection {
            SettingsCard {
                DangerRow(SettingsCopy.VOICE_DELETE) {
                    told = null
                    scope.launch {
                        if (!confirmOwner(activity)) return@launch
                        PhoneAccessibilityService.active?.voice?.stop()
                        // With it goes the choice to listen to it alone, and that lets everybody in.
                        val alone = store.listenTo == ListenTo.ME
                        withContext(Dispatchers.IO) { store.delete() }
                        saved = SavedVoice.NONE
                        seen += 1 // a read that is under way may still have found it
                        if (alone) told = SettingsCopy.VOICE_DELETED to true
                    }
                }
            }
        }
    }
}

/** What stands at the end of the row of the saved voice. */
internal fun savedValue(saved: SavedVoice?): String = when (saved) {
    null -> ""
    SavedVoice.NONE -> SettingsCopy.VOICE_NOT_SAVED
    SavedVoice.READY, SavedVoice.UNREADABLE -> SettingsCopy.VOICE_SAVED
}

/** With large type it wraps, and leaves the row's title its room. */
@Composable
private fun RowText(text: String) =
    Text(text, Modifier.widthIn(max = 160.dp), textAlign = TextAlign.End, style = settingsText(15.sp, 21.sp, color = colors.onSurface))

/** What became of it, said by a screen reader too. */
@Composable
private fun Told(text: String, good: Boolean) {
    Box(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) { CardNote(text, if (good) successHue() else dangerHue()) }
}

/** The sentences, all of them at once, so that nobody waits for the next one or loses the one they are reading. */
@Composable
private fun ColumnScope.Reading(state: VoiceRecording.State, cancel: () -> Unit) {
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    if ((state as? VoiceRecording.State.Reading)?.silenced == true) Told(VoiceCopy.of(VoiceFace.Line.Silenced), good = false)
    SettingsSection {
        GroupHeading(SettingsCopy.VOICE_READ)
        SettingsCard {
            Column(Modifier.padding(SettingsSizes.ROW_PAD_H), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                for (sentence in SettingsCopy.VOICE_SENTENCES.lines())
                    Text(sentence, style = settingsText(17.sp, 25.sp, color = colors.onSurface))
            }
        }
        CardNote(SettingsCopy.VOICE_READ_MORE)
    }
    Secondary(SettingsCopy.CANCEL, onClick = cancel)
}

/**
 * How much is learnt, under the page and not on it, so that it is in view while the last sentences are read. It does not
 * move by itself, so it needs no calm. A screen reader is told each quarter: it would talk into the recording otherwise.
 */
@Composable
private fun Learned(state: VoiceRecording.State) {
    val share = if (state is VoiceRecording.State.Reading) state.ms / VoiceLearner.SAVED_MS.toFloat() else 1f
    val quarter = (share * 4).toInt() / 4f
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 16.dp)
        .clearAndSetSemantics { progressBarRangeInfo = ProgressBarRangeInfo(quarter, 0f..1f) },
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val round = RoundedCornerShape(50)
        Box(Modifier.fillMaxWidth().height(8.dp).background(colors.outlineVariant, round)) {
            if (share > 0f) Box(Modifier.fillMaxWidth(share).fillMaxHeight().background(colors.primary, round))
        }
        Text(SettingsCopy.voiceLearned(Figures.percent(Figures.grouped((share * 100).toLong()))),
            style = settingsText(13.sp, 18.sp, FontWeight.Medium, .15.sp, color = colors.onSurfaceVariant))
    }
}

/** Whether the phone has a PIN, a pattern or a password. */
internal fun hasScreenLock(activity: Activity): Boolean = activity.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true

/**
 * Asks for the fingerprint or the phone's PIN, before anything that changes whom voice listens to. A phone without a screen
 * lock has nothing to ask for, so there it is true at once.
 */
internal suspend fun confirmOwner(activity: Activity): Boolean {
    if (!hasScreenLock(activity)) return true
    // No agent acts until FSB is in front again, and a touch on the prompt is not the owner taking over from one.
    val shown = VaultSurface.promptOpened()
    return try {
        prompted(activity) && inFront(activity)
    } finally {
        shown()
    }
}

/** Whether [activity] is in front, which it is not at once after a prompt that was a page of the phone's own. */
private suspend fun inFront(activity: Activity): Boolean {
    val lifecycle = (activity as? LifecycleOwner)?.lifecycle ?: return false
    return withTimeoutOrNull(FRONT_MS) { lifecycle.withResumed { true } } == true
}

private const val FRONT_MS = 5_000L

private suspend fun prompted(activity: Activity): Boolean = suspendCancellableCoroutine { waiting ->
    val signal = CancellationSignal()
    waiting.invokeOnCancellation { signal.cancel() }
    fun answer(right: Boolean) {
        if (waiting.isActive) waiting.resume(right)
    }
    try {
        BiometricPrompt.Builder(activity)
            .setTitle(SettingsCopy.VOICE_CONFIRM)
            .setSubtitle(SettingsCopy.VOICE_CONFIRM_DETAIL)
            .setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)
            .build()
            .authenticate(signal, activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = answer(false)
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = answer(true)
            })
    } catch (_: Exception) {
        answer(false)
    }
}
