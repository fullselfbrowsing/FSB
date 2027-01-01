package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.AppNames
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.indicator.CssMotion
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt

/*
 * The onboarding's steps that need no camera and no pairing of their own: Welcome, Access and Done
 * (android/design/onboarding/html/Main.html lines 247-287 and 354-381). Each draws its column for its plane on the stage,
 * with the shared parts in OnboardingParts.kt. Android's own screens are opened, never drawn (D-11): every page opens
 * through `openPage`, which shows a toast when the phone has no such page.
 */

/** Welcome's features (lines 252-254). */
private val BOLT = ObIcon(R.drawable.ic_ob_bolt, 16.6.dp, 19.dp)
private val ASKS = ObIcon(R.drawable.ic_ob_circle_check, 19.dp)
private val PLUG = ObIcon(R.drawable.ic_ob_plug, 14.3.dp, 19.dp)

/** Access's breadcrumb (line 272): the gear, and the chevron between its two names, turned right to left. */
private val GEAR = ObIcon(R.drawable.ic_ob_gear, 12.dp)
private val CHEVRON = ObIcon(R.drawable.ic_chevron, 5.6.dp, 9.dp, mirrors = true)

/** "FSB is on" (line 278), the blocked note's (line 280) and the Notifications row's (line 281). */
private val ON_CHECK = ObIcon(R.drawable.ic_ob_circle_check, 15.dp)
private val INFO = ObIcon(R.drawable.ic_ob_circle_info, 14.dp)
private val MORE_DOTS = ObIcon(R.drawable.ic_ob_ellipsis_vertical, 3.3.dp, 13.dp)
private val BELL = ObIcon(R.drawable.ic_ob_bell, 15.8.dp, 18.dp)

/** Where the blocked note's ellipsis goes in its words, and its inline content's name. */
private const val MORE_MARK = "\uFFFC"
private const val MORE_ICON = "more"

/**
 * FSB's accessibility service is on (D-14): running, or switched on in Android's settings and not started yet, read as
 * ConsentActivity reads it.
 */
internal fun fsbOn(context: Context): Boolean =
    PhoneAccessibilityService.active != null || NotificationAsk.serviceEnabled(
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES),
        context.packageName, PhoneAccessibilityService::class.java.name)

/** [fsbOn], read again whenever the service starts or stops and whenever the app comes back (D-14). */
@Composable
internal fun rememberFsbOn(): Boolean {
    val context = LocalContext.current
    val service by PhoneAccessibilityService.activeState.collectAsState()
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    return remember(service, resumes) { fsbOn(context) }
}

/**
 * Welcome (`.layer.mid`, lines 247-262; D-13, W1): the headline, the lead and the three features centred in the step,
 * then Get started, which moves on, and Skip setup for now. Its pane title is "Welcome" (UD-6).
 */
@Composable
internal fun WelcomeStep(host: OnboardingHost, actions: OnboardingActions) {
    ObPaneTitle(OnboardingCopy.name(0))
    val title = rememberFlight(0f)
    val lead = rememberFlight(.3f)
    val apps = rememberFlight(.5f)
    val asks = rememberFlight(.58f)
    val agent = rememberFlight(.66f)
    val go = rememberFlight(.8f)
    val skip = rememberFlight(.9f)
    Column(Modifier.fillMaxSize()) {
        // `.body` (line 29): the rest of the column, its content centred.
        Column(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.Center) {
            ObHeading(OnboardingCopy.WELCOME_TITLE, ObDisplay.H1, Modifier.flies(title))
            ObLead(OnboardingCopy.WELCOME_LEAD, Modifier.flies(lead), centred = true)
            FeatureList(listOf(
                ObFeature(BOLT, OnboardingCopy.FEATURE_APPS, OnboardingCopy.FEATURE_APPS_TEXT, apps),
                ObFeature(ASKS, OnboardingCopy.FEATURE_ASKS, OnboardingCopy.FEATURE_ASKS_TEXT, asks),
                ObFeature(PLUG, OnboardingCopy.FEATURE_AGENT, OnboardingCopy.FEATURE_AGENT_TEXT, agent),
            ))
        }
        ObNav { ObGo(OnboardingCopy.GET_STARTED, go, trailing = ObIcons.ARROW) { host.next() } }
        ObSkip(OnboardingCopy.SKIP, skip) { actions.skip() }
    }
}

/**
 * Access (`.layer`, lines 264-287; D-14, A1-A3, A-n): the step's words, then Android's Accessibility list as the design
 * draws it, with FSB's row, which opens Android's Accessibility settings, and an "Other app" row that only illustrates.
 * Under them, whether FSB is on; while it is off, the note for a blocked switch, which opens App info; and the
 * Notifications switch, the Settings tab's. Open settings becomes Continue once FSB is on: the step never moves on by
 * itself. Its pane title is "Turn on FSB" (UD-6).
 */
@Composable
internal fun AccessStep(host: OnboardingHost, actions: OnboardingActions) {
    ObPaneTitle(OnboardingCopy.ACCESS_TITLE)
    val context = LocalContext.current
    val activity = LocalActivity.current as? ConsentActivity
    val palette = LocalObPalette.current
    val on = host.flow.on
    val shows = agentNotificationShows() == true
    val openAccessibility = { openPage(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
    val eyebrow = rememberFlight(0f)
    val title = rememberFlight(.08f)
    val lead = rememberFlight(.2f)
    val card = rememberFlight(.38f)
    val message = rememberFlight(.46f)
    val notes = rememberFlight(.62f)
    val back = rememberFlight(.7f)
    val go = rememberFlight(.75f)
    val skip = rememberFlight(.8f)
    Column(Modifier.fillMaxSize()) {
        // `.body.high` (line 30): the rest of the column, from 27 below its top.
        Column(Modifier.weight(1f).fillMaxWidth().padding(top = 27.dp)) {
            ObEyebrow(OnboardingCopy.ACCESS_EYEBROW, Modifier.flies(eyebrow))
            ObHeading(OnboardingCopy.ACCESS_TITLE, ObDisplay.H2, Modifier.flies(title))
            ObLead(OnboardingCopy.ACCESS_LEAD, Modifier.flies(lead))
            SettingsList(card, on) {
                host.press(card)
                openAccessibility()
            }
            ObMessage(
                if (on) OnboardingCopy.FSB_ON else OnboardingCopy.CONFIRM,
                Modifier.flies(message),
                tone = if (on) ObTone.Ok else ObTone.Plain,
                icon = if (on) ON_CHECK else null,
            )
            if (!on) BlockedNote(palette)
            NotificationsSwitch(notes, shows, OnboardingCopy.NOTIFICATIONS_TEXT) {
                host.press(notes)
                notificationsTapped(context, activity)
            }
        }
        ObNav {
            ObBack(back) { host.back() }
            ObGo(
                if (on) OnboardingCopy.CONTINUE else OnboardingCopy.OPEN_SETTINGS,
                go,
                Modifier.weight(1f),
                trailing = if (on) ObIcons.ARROW else ObIcons.EXTERNAL,
            ) { if (on) host.next() else openAccessibility() }
        }
        ObSkip(OnboardingCopy.SKIP, skip) { actions.skip() }
    }
}

/**
 * `.set` (lines 57-75 and 271-274): 20 below the lead, raised and outlined, radius 16, padded 8 inside its border. The
 * breadcrumb, one TalkBack item (UD-29); FSB's row, a switch that is FSB on, read as "Full Self Browsing" with the click
 * label "Open settings" (UD-8), which [open]s Android's page; and the "Other app" row, hidden from TalkBack (UD-29).
 */
@Composable
private fun SettingsList(item: ObItem, on: Boolean, open: () -> Unit) {
    val palette = LocalObPalette.current
    val card = RoundedCornerShape(16.dp)
    val pill = RoundedCornerShape(999.dp)
    val row = RoundedCornerShape(11.dp)
    // As Android's own list has it, where a test build beside the real app has another name.
    val context = LocalContext.current
    val name = remember(context) { AppNames.of(context.packageManager, context.packageName) }
    val label = OnboardingCopy.OPEN_SETTINGS
    Column(
        Modifier
            .padding(top = 20.dp)
            .fillMaxWidth()
            .flies(item)
            .background(palette.raised, card)
            .border(1.dp, palette.line, card)
            .padding(9.dp),
    ) {
        // `.crumb` (line 58): a pill at least 32 high, 6 above the rows.
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 32.dp)
                .background(palette.bg, pill)
                .border(1.dp, palette.line, pill)
                .padding(horizontal = 14.dp)
                .semantics(mergeDescendants = true) {},
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val crumb = obText(12.sp, 16.sp, color = palette.muted)
            ObGlyph(GEAR, palette.muted)
            BasicText(OnboardingCopy.CRUMB_SETTINGS, style = crumb)
            ObGlyph(CHEVRON, palette.muted)
            BasicText(OnboardingCopy.CRUMB_ACCESSIBILITY, style = crumb)
        }
        Spacer(Modifier.height(6.dp))
        // `.srow.hl` (lines 59-60): FSB's row, which opens Android's Accessibility settings rather than switching.
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 58.dp)
                .background(palette.faint, row)
                .obClick(Role.Switch, onClickLabel = label, shape = row, onClick = open)
                .clearAndSetSemantics {
                    contentDescription = name
                    toggleableState = ToggleableState(on)
                }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // `.appic` (lines 61-62): the black icon with the wordmark in white.
            Box(
                Modifier
                    .size(38.dp)
                    .background(ObFixed.appIcon, RoundedCornerShape(10.dp))
                    .border(1.dp, palette.edge, RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center,
            ) { ObMark(14.5.dp, ObFixed.onAccent, described = false) }
            Column(Modifier.weight(1f)) {
                BasicText(name, style = obText(14.5.sp, 20.sp, FontWeight.W600, color = palette.ink))
                BasicText(if (on) OnboardingCopy.ON else OnboardingCopy.OFF, style = obText(12.5.sp, 17.sp, color = palette.muted))
            }
            ObSwitch(on, hint = !on)
        }
        // `.srow.dim` (lines 63, 68 and 75): an illustration of another app in the list, read by no one.
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 58.dp)
                .clearAndSetSemantics {}
                .padding(horizontal = 10.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(38.dp).border(1.dp, palette.line, RoundedCornerShape(10.dp)))
            Column(Modifier.weight(1f)) {
                BasicText(OnboardingCopy.OTHER_APP, style = obText(14.5.sp, 20.sp, FontWeight.W500, color = palette.muted))
                BasicText(OnboardingCopy.OFF, style = obText(12.5.sp, 17.sp, color = palette.muted))
            }
            ObSwitch(false, dim = true)
        }
    }
}

/**
 * `.dash` (lines 82-85 and 280), shown only while FSB is off: 14 below the message, `faint` inside a 1 dp dashed `strong`
 * border of 3 dp dashes and 2 dp gaps (UD-17), radius 12, padded 12 14; the info icon 2 down, then the words 13/19 in
 * `second`, "Switch blocked?" in `ink` at 600 and "App info" in `hot` at 600, with the ellipsis icon in `ink` inline,
 * 3 each side and 2 below the baseline. The whole note opens App info, and TalkBack reads the sentence with "More
 * options" for the icon (UD-4).
 */
@Composable
private fun BlockedNote(palette: OnboardingPalette) {
    val host = LocalObHost.current
    val context = LocalContext.current
    val item = rememberFlight(.55f)
    val shape = RoundedCornerShape(12.dp)
    val blocked = OnboardingCopy.BLOCKED
    val shown = sentences(blocked, OnboardingCopy.blockedHow(MORE_MARK))
    val said = sentences(blocked, OnboardingCopy.blockedHow(OnboardingCopy.MORE_OPTIONS)).replace("*", "")
    val words = remember(shown, blocked, palette) { noteWords(shown, blocked, palette) }
    // The icon's box above the baseline, 3 + 3.3 + 3 wide and 13 - 2 high; the icon hangs 2 below it.
    val more = mapOf(MORE_ICON to InlineTextContent(Placeholder(9.3.dp.asText(), 11.dp.asText(), PlaceholderVerticalAlign.AboveBaseline)) {
        Box(Modifier.fillMaxSize().wrapContentSize(Alignment.TopCenter, unbounded = true)) { ObGlyph(MORE_DOTS, palette.ink) }
    })
    Row(
        Modifier
            .padding(top = 14.dp)
            .fillMaxWidth()
            .flies(item)
            .background(palette.faint, shape)
            .drawBehind {
                val line = 1.dp.toPx()
                val dash = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx()))
                drawRoundRect(palette.strong, Offset(line / 2f, line / 2f), Size(size.width - line, size.height - line),
                    CornerRadius(12.dp.toPx() - line / 2f), style = Stroke(line, pathEffect = dash))
            }
            .obClick(Role.Button, shape = shape) {
                host.press(item)
                openPage(context, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
            }
            .clearAndSetSemantics { contentDescription = said }
            .padding(horizontal = 15.dp, vertical = 13.dp),
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        ObGlyph(INFO, palette.primary, Modifier.padding(top = 2.dp))
        BasicText(words, Modifier.weight(1f), style = obText(13.sp, 19.sp, color = palette.second), inlineContent = more)
    }
}

/**
 * The blocked note's words: [shown] with its `*`-marked run as the App info link, [MORE_MARK] as the ellipsis icon, and
 * [bold], "Switch blocked?", in `ink` at 600.
 */
private fun noteWords(shown: String, bold: String, palette: OnboardingPalette): AnnotatedString {
    val words = buildAnnotatedString {
        shown.split('*').forEachIndexed { i, part ->
            val link = i % 2 == 1
            if (link) pushStyle(SpanStyle(fontWeight = FontWeight.W600, color = palette.hot))
            part.split(MORE_MARK).forEachIndexed { j, piece ->
                if (j > 0) appendInlineContent(MORE_ICON, OnboardingCopy.MORE_OPTIONS)
                append(piece)
            }
            if (link) pop()
        }
    }
    val at = words.text.indexOf(bold)
    if (at < 0) return words
    return AnnotatedString.Builder(words).apply {
        addStyle(SpanStyle(fontWeight = FontWeight.W600, color = palette.ink), at, at + bold.length)
    }.toAnnotatedString()
}

/**
 * `.tog` (lines 86-87 and 281): 10 below what is above, at least 60 high, raised and outlined, radius 12, padded 9 12 9
 * 14; the bell in `primary`, the words, and the switch, on only while the agent notification can show (UD-19). A switch
 * read as "Notifications" (UD-8), whose tap is the Settings tab's and never moves the step (A-n). [caption] says what the
 * notification is for on this step: Access's Kill, or Voice's waveform.
 */
@Composable
internal fun NotificationsSwitch(item: ObItem, shows: Boolean, caption: String, tap: () -> Unit) {
    val palette = LocalObPalette.current
    val shape = RoundedCornerShape(12.dp)
    val name = OnboardingCopy.NOTIFICATIONS
    Row(
        Modifier
            .padding(top = 10.dp)
            .fillMaxWidth()
            .heightIn(min = 60.dp)
            .flies(item)
            .background(palette.raised, shape)
            .border(1.dp, palette.line, shape)
            .obClick(Role.Switch, shape = shape, onClick = tap)
            .clearAndSetSemantics {
                contentDescription = name
                toggleableState = ToggleableState(shows)
            }
            // CSS draws the border outside the padding; here it is drawn over it, so the padding grows by 1.
            .padding(start = 15.dp, top = 10.dp, end = 13.dp, bottom = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ObGlyph(BELL, palette.primary)
        Column(Modifier.weight(1f)) {
            BasicText(name, style = obText(14.5.sp, 20.sp, FontWeight.W600, color = palette.ink))
            BasicText(caption, style = obText(12.5.sp, 17.sp, color = palette.muted))
        }
        ObSwitch(shows)
    }
}

/** What Done shows of the binding (D-17): the computer's address over Wi-Fi, null over USB, and its last day. */
internal data class DoneSetup(val link: String?, val until: LocalDate?)

/**
 * What Done shows: skipped, paired or, with [voice], set up without a computer; whether FSB is on, whether Explore FSB was
 * pressed, and the binding read for it.
 */
internal data class DoneLook(val skipped: Boolean, val on: Boolean, val opened: Boolean, val setup: DoneSetup, val voice: Boolean = false) {
    companion object {
        fun of(flow: Onboarding, setup: DoneSetup): DoneLook = DoneLook(flow.skipped, flow.on, flow.opened, setup, flow.voice)
    }
}

/**
 * Done off focus (review DF-01): while Done is the step it shows the flow as it is, and while it is not, what it last
 * showed as the step, until it is the step again. So a Done left flies away as it was: Back from a skipped Done clears
 * the skip at once, and the plane going away still says "Set up later.", not the paired Done's words. Before Done was
 * ever the step, it shows the flow as it is.
 */
internal class DoneHeld {
    private var last: DoneLook? = null

    /** What Done shows, given [now], what the flow says, and whether Done is the step, [current]. */
    fun look(current: Boolean, now: DoneLook): DoneLook = if (current) now else last ?: now

    /** Once a frame with [now] is applied: kept as what Done last showed as the step. */
    fun drawn(current: Boolean, now: DoneLook) {
        if (current) last = now
    }
}

/**
 * Done (`.layer.end`, lines 354-381; D-03, D-17, D1-D3): the badge, the heading and the lead, then the setup as two
 * columns of groups, read from the stored binding: how and to what this phone is paired, that FSB has its access, and
 * until when; or, when the setup was skipped, that it is not paired and whether FSB is on; or, set up without a computer,
 * that voice is on and what it runs on (owner, 2026-12-26, not in the design). Then Explore FSB, which says
 * "FSB is running", lights the large wordmark and, 1.4 s later, opens the panel at Overview. Under the column, and never
 * scaled with it, the large wordmark and the version. Its pane title is its heading (UD-6).
 */
@Composable
internal fun DoneStep(host: OnboardingHost, actions: OnboardingActions) {
    val flow = host.flow
    val context = LocalContext.current
    // The binding's purpose, dial and expiry, read off the main thread on every pairing and every Unpair. Only these:
    // the token and the binding's secret are never read here (T-12-14).
    val bindingVersion by HandsetState.bindingVersion.collectAsState()
    val setup by produceState(DoneSetup(null, null), bindingVersion) {
        value = withContext(Dispatchers.IO) {
            val store = TokenStore(context.filesDir)
            val link = OnboardingFlow.link(store.readPurpose() ?: PairingPayload.PURPOSE, store.readDial() ?: PairingPayload.LOOPBACK)
            val until = store.readExpiresAt()?.let { Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()).toLocalDate() }
            DoneSetup(link, until)
        }
    }
    // Off focus, Done shows what it last showed as the step, so it flies away as it was (review DF-01).
    val current = flow.step == ObStep.Done
    val now = DoneLook.of(flow, setup)
    val held = remember { DoneHeld() }
    val look = held.look(current, now)
    SideEffect { held.drawn(current, now) }
    val skipped = look.skipped
    ObPaneTitle(if (skipped) OnboardingCopy.LATER_TITLE else OnboardingCopy.DONE_TITLE)
    // Every plane stays composed: the hold is cancelled the moment Done stops being the step (review WR-01). It goes by
    // the flow, not by what Done shows.
    ExploreHold(flow.opened && flow.step == ObStep.Done, actions)
    val badge = rememberFlight(0f)
    val title = rememberFlight(.1f)
    val lead = rememberFlight(.2f)
    val cta = rememberFlight(.55f)
    // `.end .body` (line 129): the column's content centred, 62 above the layer's padding.
    Column(
        Modifier.fillMaxSize().padding(bottom = 62.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        DoneBadge(badge, skipped)
        ObHeading(if (skipped) OnboardingCopy.LATER_TITLE else OnboardingCopy.DONE_TITLE, ObDisplay.End, Modifier.flies(title))
        ObLead(if (skipped) OnboardingCopy.LATER_LEAD else OnboardingCopy.DONE_LEAD, Modifier.flies(lead), centred = true)
        when {
            skipped -> LaterGroups(look.on)
            look.voice -> VoiceGroups()
            else -> SetupGroups(look.setup)
        }
        ObGo(
            if (look.opened) OnboardingCopy.RUNNING else OnboardingCopy.EXPLORE,
            cta,
            Modifier.padding(top = 34.dp),
            state = if (look.opened) GoState.Done else GoState.Ready,
            leading = if (look.opened) null else COMPASS,
        ) { host.update { it.open() } }
        if (!skipped) MoreLine(if (look.voice) OnboardingCopy.VOICE_LEAD else OnboardingCopy.MORE)
    }
    VastMark(look.opened)
    VersionMeta()
}

/** Done's icons (lines 357, 366, 368, 374 and 375). */
private val BADGE_CHECK = ObIcon(R.drawable.ic_ob_check, 21.dp, 24.dp)
private val LATER = ObIcon(R.drawable.ic_ob_forward, 22.dp)
private val GRANTED_CHECK = ObIcon(R.drawable.ic_ob_circle_check, 14.dp)
private val COMPASS = ObIcon(R.drawable.ic_ob_compass, 17.dp)
private val COMMENT = ObIcon(R.drawable.ic_ob_comment, 14.dp)
private val VERSION_MARK = ObIcon(R.drawable.ic_ob_version, 8.dp)

/**
 * Explore FSB's hold (D-03, R-4, UD-18): 1.4 s after it is pressed, calm or not, the host's Explore, the newest it was
 * given. It ends unopened if [opened] turns false first, as it does when the step leaves Done.
 */
@Composable
private fun ExploreHold(opened: Boolean, given: OnboardingActions) {
    val actions by rememberUpdatedState(given)
    LaunchedEffect(opened) {
        if (!opened) return@LaunchedEffect
        delay(OnboardingFlow.OPENED_MS)
        actions.explore()
    }
}

/**
 * `.badge` (lines 130-131): a 60 circle, 22 above the heading. Paired, the accent gradient with a ring of 8 in `soft` over
 * the `halo` shadow, and a white check; skipped, `raised` with a ring of 8 in `ghost`, and the forward icon in `second`.
 * Hidden from TalkBack.
 */
@Composable
private fun DoneBadge(item: ObItem, skipped: Boolean) {
    val palette = LocalObPalette.current
    val gradient = remember(palette) { cssAngleBrush(135f, listOf(palette.primary, palette.tint)) }
    val ring = if (skipped) palette.ghost else palette.soft
    Box(
        Modifier
            .padding(bottom = 22.dp)
            .size(60.dp)
            .flies(item)
            .then(if (skipped) Modifier else Modifier.obShadow(palette.halo, 30.dp))
            // `0 0 0 8px`: the circle grown by 8, under the fill.
            .drawBehind { drawCircle(ring, size.minDimension / 2f + 8.dp.toPx()) }
            .then(if (skipped) Modifier.background(palette.raised, CircleShape) else Modifier.background(gradient, CircleShape))
            .clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        if (skipped) ObGlyph(LATER, palette.second) else ObGlyph(BADGE_CHECK, ObFixed.onAccent)
    }
}

/** The paired setup's four groups (lines 362-365): Connection, Computer, Access and Paired until. */
@Composable
private fun SetupGroups(setup: DoneSetup) {
    val palette = LocalObPalette.current
    val connection = rememberFlight(.3f)
    val computer = rememberFlight(.37f)
    val access = rememberFlight(.44f)
    val until = rememberFlight(.51f)
    GroupGrid {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SetupGroup(OnboardingCopy.GROUP_CONNECTION, connection) {
                GroupValue(if (setup.link != null) OnboardingCopy.WIFI else OnboardingCopy.USB)
            }
            // `.gv.m` (line 137): the address, or "Computer" over USB, in mono 14, left to right.
            SetupGroup(OnboardingCopy.GROUP_COMPUTER, computer) {
                LeftToRight {
                    BasicText(setup.link ?: OnboardingCopy.COMPUTER,
                        style = obText(14.sp, 22.sp, family = FontFamily.Monospace, color = palette.ink, align = TextAlign.Center))
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SetupGroup(OnboardingCopy.GROUP_ACCESS, access) {
                ObGlyph(GRANTED_CHECK, palette.ok)
                GroupValue(OnboardingCopy.GRANTED)
            }
            SetupGroup(OnboardingCopy.GROUP_UNTIL, until) { GroupValue(setup.until?.let { Dates.monthDay(it) }.orEmpty()) }
        }
    }
}

/** The skipped setup's two groups (lines 371-372): Computer, not paired, and Access, granted or off. */
@Composable
private fun LaterGroups(on: Boolean) {
    val computer = rememberFlight(.3f)
    val access = rememberFlight(.37f)
    GroupGrid {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SetupGroup(OnboardingCopy.GROUP_COMPUTER, computer) { GroupValue(OnboardingCopy.NOT_PAIRED) }
            SetupGroup(OnboardingCopy.GROUP_ACCESS, access) { GroupValue(if (on) OnboardingCopy.GRANTED else OnboardingCopy.OFF) }
        }
    }
}

/**
 * The four groups of a setup without a computer: Voice, what it runs on, Access and Computer. The step before is left only
 * with voice on. A phone that was paired before still is.
 */
@Composable
private fun VoiceGroups() {
    val palette = LocalObPalette.current
    val account = openRouter()
    val bound by HandsetState.bound.collectAsState()
    val voice = rememberFlight(.3f)
    val runs = rememberFlight(.37f)
    val access = rememberFlight(.44f)
    val computer = rememberFlight(.51f)
    GroupGrid {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SetupGroup(OnboardingCopy.name(ObStep.Allow.ordinal, voice = true), voice) {
                ObGlyph(GRANTED_CHECK, palette.ok)
                GroupValue(OnboardingCopy.ON)
            }
            SetupGroup(OnboardingCopy.GROUP_RUNS, runs) {
                GroupValue(if (account?.connected == true) SettingsCopy.OPENROUTER else SettingsCopy.TRIAL)
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SetupGroup(OnboardingCopy.GROUP_ACCESS, access) {
                ObGlyph(GRANTED_CHECK, palette.ok)
                GroupValue(OnboardingCopy.GRANTED)
            }
            SetupGroup(OnboardingCopy.GROUP_COMPUTER, computer) {
                GroupValue(if (bound) OnboardingCopy.PAIRED else OnboardingCopy.NOT_PAIRED)
            }
        }
    }
}

/** `.groups` (line 133): two equal columns across the column, 32 below the lead, rows 22 apart and columns 12. */
@Composable
private fun GroupGrid(rows: @Composable () -> Unit) =
    Column(Modifier.padding(top = 32.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(22.dp)) { rows() }

/**
 * One group (lines 134-138), half the row and one TalkBack item (UD-30): its label 11/14 at 600 and .18em, uppercase,
 * in `muted`, which TalkBack reads as written; a 24 x 1.5 rule in `primary`, 10 below it and 11 above the value; and the
 * value's row, centred, its items 7 apart.
 */
@Composable
private fun RowScope.SetupGroup(label: String, item: ObItem, value: @Composable RowScope.() -> Unit) {
    val palette = LocalObPalette.current
    Column(
        Modifier.weight(1f).flies(item).semantics(mergeDescendants = true) {},
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        BasicText(
            label.uppercase(Words.locale),
            Modifier.fillMaxWidth().clearAndSetSemantics { text = AnnotatedString(label) }.cssSpacing(11.sp, .18f, .5f),
            style = obText(11.sp, 14.sp, FontWeight.W600, .18f, color = palette.muted, align = TextAlign.Center),
        )
        Spacer(Modifier.padding(top = 10.dp, bottom = 11.dp).size(24.dp, 1.5.dp).background(palette.primary, RoundedCornerShape(2.dp)))
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
            content = value,
        )
    }
}

/** A group's value (`.gv`, line 136): 16/22 in `ink` unless [style] says otherwise, centred if it wraps. */
@Composable
private fun RowScope.GroupValue(text: String, style: TextStyle? = null) {
    val palette = LocalObPalette.current
    BasicText(text, Modifier.weight(1f, fill = false), style = style ?: obText(16.sp, 22.sp, color = palette.ink, align = TextAlign.Center))
}

/** `.more` (lines 140-141 and 375), unless skipped: 16 below the button, the comment icon in `primary`, then [text] 13.5/20 in `second`. */
@Composable
private fun MoreLine(text: String) {
    val palette = LocalObPalette.current
    val item = rememberFlight(.62f)
    Row(
        Modifier.fillMaxWidth().flies(item).padding(top = 16.dp).semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ObGlyph(COMMENT, palette.primary)
        BasicText(text, Modifier.weight(1f, fill = false),
            style = obText(13.5.sp, 20.sp, color = palette.second, align = TextAlign.Center))
    }
}

/**
 * `.vast` (lines 142-146 and 217): the wordmark at 224 across the layer, its bottom 72 below the layer's, faded out
 * from 22% to 74% of its height, over a 360 wide halo at its top. It is `ink` at 10% until Explore FSB, then `primary`
 * at 36%, with the halo from .5 to full, over 1.4 s `ease`; lit at once when calm (R-4). Hidden from TalkBack.
 */
@Composable
private fun VastMark(opened: Boolean) {
    val host = LocalObHost.current
    val palette = LocalObPalette.current
    val item = rememberFlight(.7f)
    val lit = remember { mutableFloatStateOf(if (opened) 1f else 0f) }
    LaunchedEffect(opened) {
        if (!opened) {
            lit.floatValue = 0f
            return@LaunchedEffect
        }
        val start = withFrameMillis { it }
        do {
            val now = withFrameMillis { ObMotion.vastLit(it - start, host.calm) }
            lit.floatValue = now
        } while (now < 1f)
    }
    val dim = palette.ink.copy(alpha = palette.ink.alpha * .1f).toArgb()
    val bright = palette.primary.copy(alpha = palette.primary.alpha * .36f).toArgb()
    val shine = palette.shine
    Box(Modifier.fillMaxSize().clearAndSetSemantics {}, contentAlignment = Alignment.BottomCenter) {
        Box(
            Modifier
                .offset(y = 72.dp)
                .fillMaxWidth()
                .flies(item)
                .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                .drawWithContent {
                    drawContent()
                    drawRect(Brush.verticalGradient(.22f to Color.Black, .74f to Color.Black.copy(alpha = 0f)), blendMode = BlendMode.DstIn)
                }
                .drawBehind {
                    // `.halo`: an ellipse 360 wide and 80% of the mark high at the mark's top, `shine` to clear (UD-27).
                    val rx = 360.dp.toPx() / 2f
                    val ry = size.height * .8f / 2f
                    val middle = Offset(size.width / 2f, ry)
                    scale(1f, ry / rx, middle) {
                        drawCircle(Brush.radialGradient(0f to shine, 1f to shine.copy(alpha = 0f), center = middle, radius = rx), rx, middle,
                            alpha = .5f + .5f * lit.floatValue)
                    }
                },
            contentAlignment = Alignment.TopCenter,
        ) {
            // The mark is drawn in one colour and given its colour in draw, where SrcIn keeps only the letters' cover, so
            // the light-up redraws it each frame without recomposing it (review WR-03). That one colour is `ink`, so the
            // letters' edges are the ones the resting mark had. The layer is as wide as the box, so it cuts off no more.
            Box(
                Modifier
                    .fillMaxWidth()
                    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                    .drawWithContent {
                        drawContent()
                        drawRect(Color(CssMotion.mix(dim, bright, lit.floatValue)), blendMode = BlendMode.SrcIn)
                    },
                contentAlignment = Alignment.TopCenter,
            ) { ObMark(224.dp, palette.ink, described = false) }
        }
    }
}

/**
 * `.meta` (lines 147-148 and 380): centred 28 above the layer's bottom, the version's triangle in `second` on the
 * baseline, 6 before the version, mono 12/16 at .3em in `second`. TalkBack hears "Version" and the number, once. The
 * number is read as VersionLine reads it.
 */
@Composable
private fun VersionMeta() {
    val context = LocalContext.current
    val palette = LocalObPalette.current
    val item = rememberFlight(.5f)
    val version = remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty() }
    val said = OnboardingCopy.version(version)
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
        Row(
            Modifier
                .padding(bottom = 28.dp)
                .fillMaxWidth()
                .flies(item)
                .clearAndSetSemantics {
                    contentDescription = said
                    role = Role.Image
                },
            horizontalArrangement = Arrangement.Center,
        ) {
            ObGlyph(VERSION_MARK, palette.second, Modifier.alignBy { it.measuredHeight })
            Spacer(Modifier.width(6.dp))
            Spaced(version, obText(12.sp, 16.sp, spacing = .3f, family = FontFamily.Monospace, color = palette.second),
                Modifier.alignBy(FirstBaseline))
        }
    }
}

/**
 * [text] in [style] with its letter spacing shown only between its letters, as `.meta .v`'s end margin of -.3em leaves
 * it (Pitfall 10). Android may add the spacing half before and half after each letter, or leave it off at the line's
 * ends: what it added at the ends is measured against the same text with no spacing, and cut off evenly.
 */
@Composable
private fun Spaced(text: String, style: TextStyle, modifier: Modifier = Modifier) {
    val measurer = rememberTextMeasurer(cacheSize = 2)
    BasicText(
        text,
        modifier.layout { measurable, constraints ->
            val shown = measurable.measure(constraints.copy(minWidth = 0))
            fun width(of: TextStyle) = measurer.measure(text, of, softWrap = false, maxLines = 1, density = this,
                layoutDirection = layoutDirection).multiParagraph.intrinsics.maxIntrinsicWidth
            val each = style.letterSpacing.value * style.fontSize.toPx()
            val letters = text.codePointCount(0, text.length)
            val ends = if (letters == 0 || each <= 0f) 0f
                else ((width(style) - width(style.copy(letterSpacing = 0.sp))) - (letters - 1) * each).coerceIn(0f, each)
            layout((shown.width - ends).roundToInt().coerceAtLeast(0), shown.height) { shown.place((-ends / 2f).roundToInt(), 0) }
        },
        style = style,
        softWrap = false,
        maxLines = 1,
    )
}
