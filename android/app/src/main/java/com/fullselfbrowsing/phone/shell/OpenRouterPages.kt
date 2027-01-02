package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.autopilot.OpenRouterAccount
import com.fullselfbrowsing.phone.autopilot.OpenRouterApi
import com.fullselfbrowsing.phone.autopilot.OpenRouterConnect
import com.fullselfbrowsing.phone.autopilot.RouterModel
import com.fullselfbrowsing.phone.autopilot.RouterModels
import com.fullselfbrowsing.phone.voice.ListenTo
import com.fullselfbrowsing.phone.voice.SavedVoice
import com.fullselfbrowsing.phone.voice.SpeakerModel
import com.fullselfbrowsing.phone.voice.VoiceLockStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/*
 * What the voice autopilot needs in Settings (Phase 14; `design/voice/app`): the API and Voice mode cards of Agent and
 * safety, the page that connects OpenRouter, and its two lists of models. The key goes from the field or the browser to
 * [OpenRouterAccount], which seals it. No page can read it back.
 */

/**
 * OpenRouter as it is set up, or null until it is read, which asks the Keystore and so is done off the main thread. It
 * follows each change, a sign-in that ended in the browser included.
 */
@Composable
internal fun openRouter(): OpenRouterAccount.State? {
    val app = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf(lastRead) }
    DisposableEffect(app) {
        fun read() = scope.launch { state = withContext(Dispatchers.IO) { OpenRouterAccount.of(app).state() }.also { lastRead = it } }
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> read() }
        val prefs = OpenRouterAccount.prefs(app)
        prefs.registerOnSharedPreferenceChangeListener(listener)
        read()
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return state
}

/** So that a page opens as it was, and nothing on it fades in. */
@Volatile private var lastRead: OpenRouterAccount.State? = null

private fun CoroutineScope.account(app: Context, change: OpenRouterAccount.() -> Unit) = settingsWrite { OpenRouterAccount.of(app).change() }

/**
 * API and Voice mode, the first two cards of Agent and safety (`SettingsAgent.dc.html`, `SettingsAgentApi.dc.html`), with
 * the FSB free trial's row, which the design does not have (D-17). Voice runs on the trial until OpenRouter is connected,
 * so the switch waits for nothing, and the model rows show the trial's two until there is a choice. Turning the switch on
 * asks for the microphone, and it stays off when that is refused (D-03): a tap on the notification's waveform later never
 * opens a dialog.
 */
@Composable
internal fun ColumnScope.VoiceSettings(open: (SettingsRoute) -> Unit) {
    val state = openRouter()
    val known = state ?: OpenRouterAccount.State()
    val on = known.connected
    // A trial that no talk has begun has nothing to ask about.
    val trial = freeTrial(ask = state?.trialOn == true && !on)
    SettingsSection {
        GroupHeading(SettingsCopy.API)
        SettingsCard {
            ValueRow(SettingsCopy.TRIAL, if (state == null) "" else trialValue(trial, used = !on)) { open(SettingsRoute.Trial) }
            CardDivider()
            SettingsRow(SettingsCopy.OPENROUTER, mark = RowMark(R.drawable.ic_openrouter, 10.dp), onClick = { open(SettingsRoute.OpenRouter) }) {
                when {
                    state == null -> Unit
                    on -> Connected()
                    else -> Text(SettingsCopy.CONNECT, style = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp, color = colors.primary))
                }
            }
            CardDivider()
            ValueRow(SettingsCopy.MODEL, known.works.name, enabled = on, waits = true) { open(SettingsRoute.ChatModel) }
            CardDivider()
            ValueRow(SettingsCopy.VOICE_MODEL, known.hears.name, enabled = on, note = SettingsCopy.SPEECH_TO_TEXT, waits = true) {
                open(SettingsRoute.VoiceModel)
            }
        }
    }
    VoiceSwitch(voiceTurn(state))
    VoiceLockChoice(open)
}

@Composable
private fun Connected() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.size(8.dp).background(Color(0xFF22C55E), RoundedCornerShape(50)))
        Text(SettingsCopy.CONNECTED, style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
    }
}

/** Voice as it stands, and the way to turn it on and off: for its switch in Settings and for the onboarding's Voice step. */
internal class VoiceTurn(
    /** Null until it is read. */
    val state: OpenRouterAccount.State?,
    /** On, and FSB may hear: a permission taken away in Android's settings shows as off too. */
    val on: Boolean,
    /** Android was asked for the microphone, and it was refused. */
    val refused: Boolean,
    val turn: (Boolean) -> Unit,
) {
    /**
     * Where the words go while voice is on. It is in view wherever voice can be turned on (D-16, D-17). Until the account is
     * read it is the account's line, as no trial is promised to somebody who has a key.
     */
    val where: String get() = if (state?.connected != false) SettingsCopy.VOICE_WHERE else SettingsCopy.VOICE_WHERE_TRIAL
}

/** Refused for good, Android shows no prompt and only its settings can change it. A first refusal has a rationale. */
internal fun microphoneSettings(activity: Activity) {
    if (activity.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) return
    openPage(activity, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** Turning voice on asks for the microphone first, and voice stays off when that is refused (D-03). */
@Composable
internal fun voiceTurn(state: OpenRouterAccount.State?): VoiceTurn {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val activity = LocalActivity.current
    fun allowed() = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    var hears by remember { mutableStateOf(allowed()) }
    var refused by rememberSaveable { mutableStateOf(false) }
    // Back from Android's settings, where the permission may have changed.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { hears = allowed() }
    fun turn(on: Boolean) = scope.account(app) { voice(on) }.invokeOnCompletion { PhoneAccessibilityService.active?.voiceReady() }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { given ->
        hears = given
        if (given) {
            refused = false
            turn(true)
        } else {
            if (refused) activity?.let(::microphoneSettings)
            refused = true
        }
    }
    return VoiceTurn(state, on = state?.voice == true && hears, refused = refused && !hears) { on ->
        when {
            !on -> turn(false)
            hears -> turn(true)
            else -> ask.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
}

@Composable
private fun VoiceSwitch(voice: VoiceTurn) {
    SettingsSection {
        GroupHeading(SettingsCopy.VOICE_MODE)
        SettingsCard { SwitchRow(SettingsCopy.VOICE_ENABLE, voice.on, enabled = voice.state != null, waits = true) { on -> voice.turn(on) } }
        CardNote(voice.where)
        if (voice.refused) CardNote(SettingsCopy.VOICE_NO_MICROPHONE)
    }
}

/**
 * Whom voice listens to, which the design does not have (issue 250). A build without the speaker model cannot tell voices
 * apart and has no such row, unless a voice was saved or chosen in another one: then nobody is heard, and that has to end
 * here, and the voice can be deleted.
 *
 * Whoever holds the phone may choose the saved voice, and only its owner may let others in again ([confirmOwner]). What
 * is kept decides that, and never what this page shows of it, which can be older.
 */
@Composable
private fun VoiceLockChoice(open: (SettingsRoute) -> Unit) {
    val activity = LocalActivity.current ?: return
    val app = activity.applicationContext
    val scope = rememberCoroutineScope()
    val store = remember { VoiceLockStore.of(app) }
    val tells = remember { SpeakerModel.isIn(app) }
    var choice by remember { mutableStateOf(store.listenTo) }
    var seen by remember { mutableIntStateOf(0) }
    /** The voice that is saved, or null until that is read. */
    val saved by produceState<SavedVoice?>(null, seen) { value = withContext(Dispatchers.IO) { store.saved() } }
    // Another screen of FSB's may have changed both meanwhile.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        choice = store.listenTo
        seen += 1
    }
    if (!tells && choice != ListenTo.ME && !store.kept) return
    fun set(to: ListenTo) {
        store.listenTo = to
        choice = to
    }
    SettingsSection {
        SettingsCard {
            MenuRow(SettingsCopy.LISTEN_TO, choice, ListenTo.entries.filter { tells || it != ListenTo.STARTER }, SettingsCopy::listenTo) { to ->
                when {
                    store.loosens(to) -> scope.launch { if (confirmOwner(activity)) set(to) }
                    to == ListenTo.ME && to != store.listenTo && saved != SavedVoice.READY -> open(SettingsRoute.YourVoice)
                    else -> set(to)
                }
            }
            if (tells || store.kept) {
                CardDivider()
                ValueRow(SettingsCopy.YOUR_VOICE, savedValue(saved)) { open(SettingsRoute.YourVoice) }
            }
        }
        when (choice) {
            ListenTo.ME -> when {
                !tells -> CardNote(SettingsCopy.LISTEN_ME_NO_MODEL, dangerHue())
                saved == null || saved == SavedVoice.READY -> CardNote(SettingsCopy.LISTEN_ME_NOTE)
                else -> CardNote(SettingsCopy.LISTEN_ME_NONE, dangerHue())
            }
            ListenTo.STARTER -> CardNote(SettingsCopy.LISTEN_STARTER_NOTE)
            ListenTo.EVERYONE -> Unit
        }
    }
}

// ---- the connection ----

/** OpenRouter (`SettingsApi.dc.html`, `SettingsApiOn.dc.html`): a sign-in or a key, or what is connected and its end. */
@Composable
internal fun OpenRouterPage(status: String, scroll: ScrollState, back: () -> Unit) {
    val state = openRouter()
    SettingsPage(status, SettingsCopy.OPENROUTER, back, scroll) {
        when {
            state == null -> Unit
            state.connected -> ConnectedPart(state)
            else -> ConnectPart()
        }
    }
}

@Composable
private fun ColumnScope.ConnectPart() {
    val context = LocalContext.current
    val app = context.applicationContext
    val scope = rememberCoroutineScope()
    val step by OpenRouterConnect.step.collectAsState()
    // Never saved with the page: Android writes that down.
    var typed by remember { mutableStateOf("") }
    var checking by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }

    SettingsSection {
        SettingsCard {
            if (step == OpenRouterConnect.Step.WAITING) SignInWaits()
            else AccentRow(SettingsCopy.SIGN_IN, mark = RowMark(R.drawable.ic_openrouter, 16.dp), enabled = !checking) {
                OpenRouterConnect.begin(app) { went -> if (went) SettingsCopy.SIGN_IN_PAGE else SettingsCopy.SIGN_IN_PAGE_NOT }
                    ?.let { openLink(context, it) }
            }
        }
        if (step == OpenRouterConnect.Step.FAILED) CardNote(SettingsCopy.SIGN_IN_FAILED, dangerHue())
    }
    SettingsSection {
        GroupHeading(SettingsCopy.OR_KEY)
        SecretField(typed, SettingsCopy.API_KEY, SettingsCopy.SHOW_KEY, SettingsCopy.HIDE_KEY, SettingsCopy.API_KEY, null,
            KeyboardType.Password, enabled = !checking, error = problem != null) {
            typed = it
            problem = null
        }
        problem?.let { CardNote(it, dangerHue()) }
        KeyHint()
        Spacer(Modifier.height(16.dp))
        val ready = typed.isNotBlank() && step != OpenRouterConnect.Step.WAITING
        Box(Modifier.graphicsLayer { alpha = if (ready || checking) 1f else SettingsMotion.WAITING_ALPHA }) {
            Primary(if (checking) SettingsCopy.CHECKING else SettingsCopy.CONNECT, faded = true, enabled = ready && !checking) {
                val key = typed.trim()
                checking = true
                scope.launch {
                    val answer = withContext(Dispatchers.IO) {
                        OpenRouterApi().check(key).let {
                            if (it == OpenRouterApi.Check.GOOD && !OpenRouterAccount.of(app).connect(key, OpenRouterAccount.By.KEY)) null else it
                        }
                    }
                    checking = false
                    problem = when (answer) {
                        OpenRouterApi.Check.GOOD -> null.also { typed = "" }
                        OpenRouterApi.Check.REFUSED -> SettingsCopy.KEY_REFUSED
                        OpenRouterApi.Check.NO_ANSWER -> SettingsCopy.KEY_NO_ANSWER
                        null -> SettingsCopy.KEY_NOT_KEPT
                    }
                }
            }
        }
    }
}

/** "Get one at openrouter.ai/keys. Kept on this phone.", with the address as a link. */
@Composable
private fun KeyHint() {
    val links = LocalUriHandler.current
    val accent = colors.primary
    val (before, after) = SettingsCopy.keyWhere(KEYS_PAGE).split(KEYS_PAGE, limit = 2).let { it.first() to it.getOrElse(1) { "" } }
    Text(buildAnnotatedString {
        append(before)
        withLink(LinkAnnotation.Clickable("keys", TextLinkStyles(SpanStyle(color = accent))) { runCatching { links.openUri("https://$KEYS_PAGE") } }) {
            append(KEYS_PAGE)
        }
        append(after)
    }, Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp), style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
}

private const val KEYS_PAGE = "openrouter.ai/keys"

@Composable
private fun SignInWaits() {
    Row(Modifier.fillMaxWidth().heightIn(min = SettingsSizes.ROW_MIN).padding(horizontal = SettingsSizes.ROW_PAD_H),
        horizontalArrangement = Arrangement.spacedBy(SettingsSizes.ROW_GAP), verticalAlignment = Alignment.CenterVertically) {
        val turn = turning()
        val rail = colors.outlineVariant
        val arc = colors.primary
        Spacer(Modifier.size(18.dp).graphicsLayer { rotationZ = turn() }.drawBehind {
            val w = 2.dp.toPx()
            val at = Offset(w / 2f, w / 2f)
            val box = Size(size.width - w, size.height - w)
            drawArc(rail, 0f, 360f, false, at, box, style = Stroke(w))
            drawArc(arc, -135f, 90f, false, at, box, style = Stroke(w))
        })
        Text(SettingsCopy.SIGN_IN_WAITS, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
            style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurface))
        RowAction(SettingsCopy.CANCEL) { OpenRouterConnect.cancel() }
    }
}

/** A button of words at a row's end: 48 high, 12 past the row's padding, in the accent at 14 weight 500. */
@Composable
private fun RowAction(label: String, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val corner = RoundedCornerShape(12.dp)
    Box(Modifier.offset(x = 12.dp).height(48.dp).pressedWash(source, corner).settingsFocusRing(source)
        .clickable(source, indication = null, role = Role.Button, onClick = onClick).padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center) {
        Text(label, style = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp, color = colors.primary))
    }
}

/** `animation: turn .9s linear infinite`, in degrees, or none with motion off. */
@Composable
private fun turning(on: Boolean = true): () -> Float {
    val calm = rememberCalm()
    val since = remember { mutableLongStateOf(0L) }
    LaunchedEffect(calm, on) {
        since.longValue = 0L
        if (calm || !on) return@LaunchedEffect
        val start = withFrameMillis { it }
        while (true) withFrameMillis { since.longValue = it - start }
    }
    return { (since.longValue % TURN_MS) * 360f / TURN_MS }
}

private const val TURN_MS = 900L

@Composable
private fun ColumnScope.ConnectedPart(state: OpenRouterAccount.State) {
    val app = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    var asking by rememberSaveable { mutableStateOf(false) }
    SettingsSection {
        SettingsCard {
            FactsRow(SettingsCopy.CONNECTED_WITH) {
                Text(if (state.by == OpenRouterAccount.By.SIGN_IN) SettingsCopy.BY_SIGN_IN else SettingsCopy.API_KEY,
                    style = settingsText(15.sp, 21.sp, spacing = .1.sp, color = colors.onSurfaceVariant))
            }
            CardDivider()
            FactsRow(SettingsCopy.KEY) {
                Text(leftToRight(SettingsCopy.keyTail(state.tail)), style = settingsText(14.sp, 21.sp, spacing = (-.22).sp, family = mono, color = colors.onSurfaceVariant))
            }
        }
    }
    SettingsSection { SettingsCard { DangerRow(SettingsCopy.DISCONNECT) { asking = true } } }
    if (asking) {
        ConfirmPanel(SettingsCopy.DISCONNECT_TITLE, SettingsCopy.DISCONNECT_BODY, SettingsCopy.DISCONNECT, cancel = { asking = false }) {
            asking = false
            scope.account(app) { disconnect() }
        }
    }
}

// ---- the models ----

/** The models under the recommended one: the [chosen] one first where the list does not have it, then those that match. */
internal fun routerRows(models: List<RouterModel>, best: RouterModel, chosen: RouterModel, query: String): List<RouterModel> {
    val others = models.filter { it.id != best.id }
    val all = if (chosen.id == best.id || others.any { it.id == chosen.id }) others else listOf(chosen) + others
    return all.filter { matches(it, query) }
}

internal fun matches(model: RouterModel, query: String): Boolean = "${model.name} ${model.id}".lowercase().contains(query.trim().lowercase())

/**
 * Model and Voice model (`SettingsApiModels.dc.html`, `SettingsApiVoice.dc.html`): the recommended one, which needs no
 * list, and every other that OpenRouter has for it. A tap chooses, and the page stays.
 */
@Composable
internal fun RouterModelPage(status: String, scroll: ScrollState, voices: Boolean, back: () -> Unit) {
    val app = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val state = openRouter()
    var models by remember { mutableStateOf(if (voices) RouterModels.voice else RouterModels.chat) }
    var loading by remember { mutableStateOf(models == null) }
    fun load() {
        loading = true
        scope.launch {
            models = withContext(Dispatchers.IO) { RouterModels.load(voices) }
            loading = false
        }
    }
    LaunchedEffect(voices) { if (models == null) load() }
    val search = rememberTextFieldState()
    val query = search.text.toString()
    val chosen = state?.let { if (voices) it.voiceModel else it.model }
    val pick = { model: RouterModel -> scope.account(app) { if (voices) chooseVoice(model) else choose(model) }; Unit }

    SettingsPage(status, if (voices) SettingsCopy.VOICE_MODEL else SettingsCopy.MODEL, back, scroll) {
        SearchField(search, enabled = true, label = if (voices) SettingsCopy.SEARCH_VOICE_MODELS else SettingsCopy.SEARCH_MODELS)
        val best = (if (voices) RouterModel.VOICE else RouterModel.CHAT).let { own -> models?.firstOrNull { it.id == own.id } ?: own }
        if (matches(best, query)) SettingsSection {
            GroupHeading(SettingsCopy.RECOMMENDED)
            SettingsCard(Modifier.selectableGroup()) { ModelRow(best, chosen, pick) }
        }
        SettingsSection {
            ListHead(when {
                loading -> SettingsCopy.DISCOVERING
                query.isBlank() -> models?.let { SettingsCopy.found(it.size) }.orEmpty()
                else -> ""
            }, loading, ::load)
            val list = models
            when {
                loading -> LoadingRows(MODEL_SKELETON)
                list == null -> SettingsCard { ListFailed(::load) }
                else -> {
                    val rows = remember(list, chosen, query) { routerRows(list, best, chosen ?: best, query) }
                    // Hundreds of rows are drawn as the page nears them.
                    var shown by remember(query) { mutableIntStateOf(ROWS) }
                    LaunchedEffect(scroll.value, scroll.maxValue, rows.size) {
                        if (shown < rows.size && scroll.maxValue - scroll.value < NEAR_PX) shown += ROWS
                    }
                    SettingsCard(Modifier.selectableGroup()) {
                        if (rows.isEmpty()) EmptyRow(SettingsCopy.NO_MATCHING_MODELS)
                        rows.take(shown).forEachIndexed { at, model ->
                            key(model.id) {
                                if (at > 0) CardDivider()
                                ModelRow(model, chosen, pick)
                            }
                        }
                    }
                }
            }
        }
    }
}

private const val ROWS = 40
private const val NEAR_PX = 3_000

/** The skeleton's bar widths in dp, as `SettingsApiModels.dc.html` has them. */
private val MODEL_SKELETON = listOf(140 to 120, 118 to 98, 132 to 112, 126 to 106, 150 to 130, 120 to 100)

@Composable
private fun ModelRow(model: RouterModel, chosen: RouterModel?, pick: (RouterModel) -> Unit) =
    RadioRow(model.name, model.id, selected = model.id == chosen?.id, noteMono = true) { pick(model) }

/** "All models", how many there are, and the button that asks OpenRouter again. */
@Composable
private fun ListHead(found: String, loading: Boolean, again: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp).height(48.dp).offset(y = (-4).dp), verticalAlignment = Alignment.CenterVertically) {
        Text(SettingsCopy.ALL_MODELS, Modifier.weight(1f).semantics { heading() },
            style = settingsText(14.sp, 20.sp, FontWeight.Medium, .1.sp, color = colors.primary))
        Text(found, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            style = settingsText(13.sp, 18.sp, spacing = .15.sp, color = colors.onSurfaceVariant))
        val source = remember { MutableInteractionSource() }
        val round = RoundedCornerShape(24.dp)
        val turn = turning(loading)
        Box(Modifier.size(48.dp).pressedWash(source, round, enabled = !loading).settingsFocusRing(source)
            .clickable(source, indication = null, enabled = !loading, role = Role.Button, onClick = again)
            .semantics { contentDescription = SettingsCopy.REFRESH_MODELS }, contentAlignment = Alignment.Center) {
            Icon(painterResource(R.drawable.ic_refresh), null, Modifier.size(18.dp).graphicsLayer { rotationZ = turn() },
                tint = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun ListFailed(again: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = SettingsSizes.ROW_MIN).padding(horizontal = SettingsSizes.ROW_PAD_H),
        horizontalArrangement = Arrangement.spacedBy(SettingsSizes.ROW_GAP), verticalAlignment = Alignment.CenterVertically) {
        Text(SettingsCopy.MODELS_FAILED, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Assertive },
            style = settingsText(15.sp, 21.sp, FontWeight.Medium, .1.sp, color = colors.onSurface))
        RowAction(SettingsCopy.TRY_AGAIN, again)
    }
}
