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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R

/*
 * The onboarding's steps that need no camera and no pairing: Welcome and Access (design/fsb/onboarding/html/Main.html
 * lines 247-287). Each draws its column for its plane on the stage, with the shared parts in OnboardingParts.kt. Android's
 * own screens are opened, never drawn (D-11): every page opens through `openPage`, which shows a toast when the phone
 * has no such page.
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
            NotificationsSwitch(notes, shows) {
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
    val name = OnboardingCopy.FULL_NAME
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
 * read as "Notifications" (UD-8), whose tap is the Settings tab's and never moves the step (A-n).
 */
@Composable
private fun NotificationsSwitch(item: ObItem, shows: Boolean, tap: () -> Unit) {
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
            BasicText(OnboardingCopy.NOTIFICATIONS_TEXT, style = obText(12.5.sp, 17.sp, color = palette.muted))
        }
        ObSwitch(shows)
    }
}
