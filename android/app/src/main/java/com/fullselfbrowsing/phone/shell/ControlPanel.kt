package com.fullselfbrowsing.phone.shell

import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.TokenStore
import java.util.WeakHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * The last Safeguard request each activity's panel handled. The panel leaves the composition whenever it closes, which
 * drops its saveable state, so this lives as long as the activity, as the activity's request counter does.
 * Read and written on the main thread only.
 */
private val handledRulesRequests = WeakHashMap<Any, Int>()

/** The same for the last request to open the Updates page, from the updater's notification. */
private val handledUpdatesRequests = WeakHashMap<Any, Int>()

/**
 * The app's home screen once the onboarding is behind the phone, and open without a pairing too. [rulesRequest] counts
 * the times the activity was asked to open Safeguard (a request notification, or a Grant the service turned away). Only
 * a request this panel has not handled switches to the Safeguard tab, so a later opening of the panel starts on Overview
 * as usual, and [updatesRequest] does the same for the Updates page in Settings. [unpairs] is `HandsetState.unpairs`: an
 * Unpair this panel has not taken in yet, from Settings or from the computer while the phone is connected, returns it to
 * Overview from any tab, where the card shows the phone unpaired, and never opens the onboarding (D-02). [scan] opens the
 * onboarding at Pair, or at Access while FSB is off, and [guide], Help's Guided setup, opens it at Welcome (D-01).
 */
@Composable
internal fun ControlPanel(scan: () -> Unit, stop: () -> Unit, rulesRequest: Int = 0, unpairs: Long = 0L, updatesRequest: Int = 0,
    guide: () -> Unit = {}) {
    var tab by rememberSaveable { mutableStateOf("Overview") }
    val context = LocalContext.current
    val bound by HandsetState.bound.collectAsState()
    val paused by HandsetState.paused.collectAsState()
    val reconnecting by HandsetState.reconnecting.collectAsState()
    val pairFailed by HandsetState.pairFailed.collectAsState()
    val unreachable by HandsetState.unreachable.collectAsState()
    val away by HandsetState.away.collectAsState()
    val agent by HandsetState.agent.collectAsState()
    val waiting by HandsetState.waiting.collectAsState()
    // Collected, so the Kill Switch and the header follow the service while the panel is open (review WR-01).
    val serviceOn = PhoneAccessibilityService.activeState.collectAsState().value != null
    // The secret is read only to learn whether one exists. It is never shown or logged. Read again on every
    // pairing, a re-pair while bound included (review WR-05).
    val bindingVersion by HandsetState.bindingVersion.collectAsState()
    val binding by produceState<Pair<Long?, Boolean>?>(null, bound, bindingVersion) {
        value = withContext(Dispatchers.IO) { TokenStore(context.filesDir).let { it.readExpiresAt() to (it.readSecret() != null) } }
    }
    // A tick each minute, so Today rolls over at midnight and the binding counts down, and reads Expired, while the
    // panel stays open (review IN-03).
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            delay(60_000L)
            value = System.currentTimeMillis()
        }
    }
    // A stored binding with time left while FSB is off in Accessibility is not "Not paired" (review IN-01).
    val pairedButOff = OverviewCopy.pairedButOff(bound, serviceOn, binding?.first, binding?.second == true, now)
    var watching by rememberSaveable { mutableStateOf<String?>(null) }
    // The Settings pages (D-29), above the player and the Unpair effect below, which sends them home: leaving the tab,
    // or the activity being made again, comes back on the page that was open, each page at its place. A choice there is
    // saved as it is tapped.
    var settings by rememberSaveable(stateSaver = SettingsStack.Saver) { mutableStateOf(SettingsStack.home()) }
    val settingsPages = rememberSaveableStateHolder()
    // Settings sent the owner to the Vault tab for the lock screen PIN that waking needs (quick task 261223-30e). It holds
    // until that tab is left, however it is left.
    var pinAsked by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(tab) { if (tab != "Vault") pinAsked = false }
    // The last Unpair this panel took in, saved with it, so an Unpair from before the panel was first drawn does not move it.
    var unpairsSeen by rememberSaveable { mutableStateOf(unpairs) }
    val owner: Any = LocalActivity.current ?: context
    LaunchedEffect(rulesRequest) {
        if (rulesRequest > (handledRulesRequests[owner] ?: 0)) {
            handledRulesRequests[owner] = rulesRequest
            watching = null
            tab = "Safeguard"
        }
    }
    LaunchedEffect(updatesRequest) {
        if (updatesRequest > (handledUpdatesRequests[owner] ?: 0)) {
            handledUpdatesRequests[owner] = updatesRequest
            watching = null
            settings = settingsPages.settle(settings, SettingsStack.push(SettingsStack.home(), SettingsRoute.Updates))
            tab = "Settings"
        }
    }
    // An Unpair, from Settings or from the computer while the phone is connected (review VG-01), lands on Overview from
    // any tab, the player and every Settings page included, also when it came while the onboarding showed over the panel
    // (D-02). The Settings pages go back to their home, so a removed pairing's Nearby terminal page cannot come back.
    // Every count is taken in, a lower one after a new process too, which moves nothing.
    LaunchedEffect(unpairs) {
        if (unpairedSince(unpairs, unpairsSeen)) {
            watching = null
            settings = settingsPages.settle(settings, SettingsStack.home())
            tab = "Overview"
        }
        unpairsSeen = unpairs
    }
    // Above the player, so returning from it keeps the list where it was. Each tab keeps its own place. Settings is
    // not among them: SettingsHost gives each of its pages a scroll of its own (D-29).
    val places = TABS.filter { it != "Settings" }.associateWith { rememberScrollState() }
    // Above the player too: a session swiped away can come back while another is watched.
    val bin = remember { SessionBin() }
    UndoTime(bin)
    BackHandler(watching != null) { watching = null }
    BackHandler(pinAsked && watching == null) { tab = "Settings" }
    val open = watching
    if (open != null) {
        // The player takes the whole panel. Back, or its own Back button, returns to the Sessions tab.
        RecordingPlayer(open) { watching = null }
        return
    }
    val status = overviewStatus(bound, reconnecting, paused, pairedButOff, waiting, away)
    // Back between the Settings pages, Help among them, is SettingsHost's.
    val cover = remember { PanelCover() }
    val over = cover.content
    // Under a cover the panel is out of reach, for TalkBack too.
    CompositionLocalProvider(LocalPanelCover provides cover) { Surface(Modifier.fillMaxSize().then(if (over != null) Modifier.clearAndSetSemantics {} else Modifier), color = colors.background) {
        // Over the foot of a page, which can be scrolled out from under it. The Overview cannot, and makes room for it.
        // It is moved between the two, so that changing tabs does not start its time again or have it read out twice.
        val message = remember(bin) { movableContentOf { at: Modifier ->
            val foot = at.padding(horizontal = 16.dp, vertical = 12.dp)
            if (bin.waiting != null) MessageBar(SessionBin.DELETED, foot, SessionBin.UNDO) { bin.undo() }
            // A video goes on being saved after the player is closed.
            else SaveMessage(foot)
        } }
        Column(Modifier.safeDrawingPadding()) {
            Box(Modifier.weight(1f)) {
                // The Overview is one screen: what shows how the phone is doing, and stops the agent, is never below the fold.
                if (tab == "Overview") OneScreen(places.getValue(tab), { Header(status) }) {
                    Overview(bound, paused, reconnecting, pairFailed, unreachable, agent, binding, pairedButOff, now, scan, stop)
                }
                // Settings draws its own scrolling pages, each with its own header, so it is not nested in the column below.
                // Help's Guided setup and the not-paired card's Pair open the onboarding (D-01).
                else if (tab == "Settings") SettingsHost(settings, settingsPages, { settings = it }, status, binding, now, pairedButOff, scan,
                    addPin = { pinAsked = true; tab = "Vault" }, guide)
                else Column(Modifier.fillMaxSize().verticalScroll(places.getValue(tab)).padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Header(status)
                    when (tab) {
                        "Sessions" -> Sessions(bin) { watching = it }
                        "Safeguard" -> Safeguard()
                        "Vault" -> VaultTab(pinAsked) { tab = "Settings" }
                    }
                }
                if (tab != "Overview") message(Modifier.align(Alignment.BottomCenter))
            }
            if (tab == "Overview") message(Modifier)
            NavigationBar(containerColor = colors.surface) {
                TABS.forEachIndexed { i, name ->
                    // Settings tapped on a Settings page goes back to its home; another tab keeps the page that was open.
                    NavigationBarItem(tab == name, { if (name == "Settings" && tab == "Settings") settings = settingsPages.settle(settings, SettingsStack.home()); tab = name }, icon = { Icon(painterResource(listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_vault, R.drawable.ic_settings)[i]), null) },
                        label = {
                            // A long name, as German's for Settings is, gets smaller before it would be cut off. Five names
                            // share the width, so the phone's larger text sizes move them only this far.
                            val largest = with(LocalDensity.current) { minOf(12.sp.toDp(), 14.dp) }
                            Text(ShellCopy.tab(name), maxLines = 1,
                                autoSize = TextAutoSize.StepBased(minOf(9.dp, largest).asText(), largest.asText(), .5.sp))
                        })
                }
            }
        }
    } }
    over?.invoke()
}

private val TABS = listOf("Overview", "Sessions", "Safeguard", "Vault", "Settings")

/**
 * Ends Undo when its time is up, longer for someone who asked the system for more time to act, and when the person leaves
 * the app or this panel.
 */
@Composable
private fun UndoTime(bin: SessionBin) {
    val access = LocalAccessibilityManager.current
    val waiting = bin.waiting
    LaunchedEffect(waiting) {
        if (waiting == null) return@LaunchedEffect
        delay(access?.calculateRecommendedTimeoutMillis(SessionBin.UNDO_MS, containsText = true, containsControls = true) ?: SessionBin.UNDO_MS)
        bin.empty()
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { bin.empty() }
    DisposableEffect(bin) { onDispose { bin.empty() } }
}

/** One of [options], each shown by its [name]. */
@Composable
internal fun Choice(options: List<String>, selected: String, enabled: Boolean = true, name: (String) -> String = { it },
    select: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { FilterChip(it == selected, { select(it) }, label = { Text(name(it)) }, enabled = enabled) }
    }
}

@Composable
internal fun Toggle(label: String, checked: Boolean, enabled: Boolean = true, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
        .toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = change),
        verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f).padding(end = 12.dp), color = if (enabled) Color.Unspecified else colors.onSurfaceVariant)
        Switch(checked, null, enabled = enabled)
    }
}
