package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Resources
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.core.graphics.drawable.toDrawable
import androidx.compose.ui.unit.dp
import androidx.lifecycle.withResumed
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.bridge.ParsedQr
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.vault.VaultLock
import kotlinx.coroutines.delay

internal class PairReviewModel : androidx.lifecycle.ViewModel() {
    var scanned by mutableStateOf<ParsedQr?>(null)
    var status by mutableStateOf("")
}

class ConsentActivity : ComponentActivity() {
    private val review by viewModels<PairReviewModel>()
    private var scanned: ParsedQr?
        get() = review.scanned
        set(value) { review.scanned = value }
    private var pairingStatus: String
        get() = review.status
        set(value) { review.status = value }

    /** Counts the requests to open the Safeguard tab: a request notification, or a Grant the service turned away. */
    private var rulesRequest by mutableIntStateOf(0)

    private val openScanner = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == RESULT_OK) {
            HandsetState.pairFailed.value = false
            val raw = result.data?.getStringExtra(PairScanActivity.RESULT_QR)
            scanned = raw?.let { PairingPayload.parse(it, System.currentTimeMillis()) }?.takeIf { it.ok }
            pairingStatus = if (scanned == null) ConsentCopy.EXPIRED_SCAN_FRESH else ""
        }
    }

    /**
     * The one-time notification permission ask. Whatever the answer, it is not asked again. Granted, denied or
     * dismissed, the ask is over once this screen has focus again (review WR-02).
     */
    private val notificationAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        notificationAnswered = true
        if (hasWindowFocus()) notificationAskOpenedAt = 0L
    }

    /** The ask's answer arrived, so focus coming back to this screen closes it. */
    private var notificationAnswered = false

    /** Whether this launch plays the brand fold, so the notification ask waits until it is done. */
    private var splashPlays = false

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Languages.context(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) openRulesFrom(intent)
        // An ask still open when the process went away stays open for the screen that gets its answer.
        savedInstanceState?.getLong(NOTIFICATION_ASK, 0L)?.takeIf { it > 0L }?.let { notificationAskOpenedAt = it }
        blankRecentsPreview()
        HandsetState.restore(this)
        enableEdgeToEdge()
        // Android 12+: the blank system splash (Theme.Fsb.Launch) goes when the first frame draws, with no exit
        // animation of its own over the brand fold's fade in.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.setOnExitAnimationListener { it.remove() }
        val splash = BrandFold.playsSplash(intent?.action, intent?.categories, savedInstanceState != null,
            getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true, isTaskRoot)
        splashPlays = splash
        setContent {
            FsbProductTheme {
                LaunchTheme()
                // The window behind the screens follows the in-app appearance too, for the frames a resize shows it.
                val background = colors.background
                SideEffect { window.setBackgroundDrawable(background.toArgb().toDrawable()) }
                // Not `showing`: ConsentActivity.showing is what PhoneAccessibilityService reads.
                var splashing by remember { mutableStateOf(splash) }
                val bound by HandsetState.bound.collectAsState()
                Box(Modifier.fillMaxSize()) {
                    Box(if (splashing) Modifier.underSplash() else Modifier) { Shell() }
                    if (splashing) BrandFoldSplash(bound) { splashing = false }
                }
            }
        }
    }

    /**
     * The screen under the splash: hidden from accessibility services, and closed to keyboard focus, so a hardware
     * keyboard cannot reach Pause or Stop through the splash. A touch never gets there: the splash takes every one.
     */
    private fun Modifier.underSplash(): Modifier =
        clearAndSetSemantics { }.focusProperties { onEnter = { cancelFocusChange() } }.focusGroup()

    /**
     * Android 12+ draws the next launch's system splash from the theme set here, so it matches the in-app appearance
     * when that overrides the system's: Light, Dark, or the manifest's day-night theme for System.
     */
    @Composable
    private fun LaunchTheme() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val theme = appearance().theme
        LaunchedEffect(theme) {
            splashScreen.setSplashScreenTheme(when (theme) {
                "Light" -> R.style.Theme_Fsb_Launch_Light
                "Dark" -> R.style.Theme_Fsb_Launch_Dark
                else -> Resources.ID_NULL
            })
        }
    }

    @Composable
    private fun Shell() {
        val bound by HandsetState.bound.collectAsState()
        val stopped by HandsetState.stopped.collectAsState()
        val pairFailed by HandsetState.pairFailed.collectAsState()
        var panel by rememberSaveable { mutableStateOf(false) }
        val qr = scanned
        val scan = { openScanner.launch(Intent(this, PairScanActivity::class.java)) }
        val stop = { PhoneAccessibilityService.active?.stopAgent(); Unit }
        BackHandler(backReturns(qr != null, panel, bound)) { if (qr != null) scanned = null else panel = false }
        // The Unpair counter lives as long as the process; the last one seen is saved with the screen.
        val unpairs by HandsetState.unpairs.collectAsState()
        var unpairsSeen by rememberSaveable { mutableStateOf(HandsetState.unpairs.value) }
        // Each effect runs PanelHold, which ShellScreenTest drives through every case: a Safeguard request opens the
        // panel; a binding lets go of a panel opened before pairing, so losing it lands on the pairing page; and each
        // Unpair lands there too, even after a Safeguard request and with FSB off (amendment 16).
        fun hold(change: PanelHold.() -> PanelHold) {
            val next = PanelHold(panel, unpairsSeen).change()
            panel = next.panel
            unpairsSeen = next.unpairsSeen
        }
        LaunchedEffect(rulesRequest) { hold { onRulesRequest(rulesRequest) } }
        LaunchedEffect(bound) { hold { onBound(bound) } }
        LaunchedEffect(unpairs) { hold { onUnpairs(unpairs) } }
        SideEffect { panelShown = shellScreen(stopped.isNotEmpty(), qr != null, bound, panel) == ShellScreen.Panel }
        when (shellScreen(stopped.isNotEmpty(), qr != null, bound, panel)) {
            ShellScreen.Stopped -> Page {
                Header("Stopped")
                Panel(border = Color(0x73EF4444)) {
                    Text("■", color = Color(0xFFEF4444))
                    Hero(ConsentCopy.STOPPED_TITLE)
                    Text(ShellCopy.stopReason(stopped))
                    Text(ConsentCopy.STOPPED_BODY, color = colors.onSurfaceVariant)
                }
                Panel {
                    Text(ConsentCopy.STOPS_ON_ITS_OWN, color = colors.onSurfaceVariant)
                    for (reason in listOf(ConsentCopy.STOPS_PROTECTION, ConsentCopy.STOPS_LOCKED,
                        ConsentCopy.STOPS_LOST, ConsentCopy.STOPS_INSTRUCTIONS)) Text("•  $reason")
                }
                Primary(ConsentCopy.PAIR_AGAIN) { HandsetState.dismiss(this@ConsentActivity); panel = false; scan() }
                Secondary(ConsentCopy.DONE) { HandsetState.dismiss(this@ConsentActivity); finish() }
            }
            ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus) { status, toOverview ->
                PairingPage(null, pairFailed, scan, status, toOverview)
            }
            ShellScreen.Review -> PairingPage(qr, pairFailed, scan) { panel = true }
            ShellScreen.Pairing -> {
                AskForNotificationsOnce()
                PairingPage(null, pairFailed, scan) { panel = true }
            }
        }
    }

    /**
     * Asks for the notification permission once, from the pairing page, and only while FSB is off in Accessibility:
     * that is a first run's moment, and with FSB on the Settings tab's Notifications switch asks instead (see
     * [NotificationAsk]). The ask waits for the splash, and then for this screen to be in front: from the
     * background the dialog could be held back and reach the front later, after FSB is on (review WR-02).
     */
    @Composable
    private fun AskForNotificationsOnce() {
        LaunchedEffect(Unit) {
            if (splashPlays) delay(BrandFold.TOTAL_MS)
            lifecycle.withResumed { askForNotificationsIfDue() }
        }
    }

    /**
     * Every check is read at the moment of asking, with this screen resumed. The enabled check reads the owner's
     * own setting, which also covers a service the system has not bound yet. The flag is written before the dialog
     * opens, so whatever happens next it is not asked again, and the ask is marked open before it starts.
     */
    private fun askForNotificationsIfDue() {
        val prefs = getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE)
        val granted = checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val enabled = NotificationAsk.serviceEnabled(
            Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES),
            packageName, PhoneAccessibilityService::class.java.name)
        if (!NotificationAsk.due(Build.VERSION.SDK_INT, granted, prefs.getBoolean(NotificationAsk.ASKED_KEY, false),
                PhoneAccessibilityService.active != null, enabled)) return
        prefs.edit().putBoolean(NotificationAsk.ASKED_KEY, true).apply()
        notificationAnswered = false
        notificationAskOpenedAt = SystemClock.elapsedRealtime()
        try {
            notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)
        } catch (_: RuntimeException) {
            // Nothing opened, so nothing is open. It is not asked again; the Settings tab offers the switch.
            notificationAskOpenedAt = 0L
        }
    }

    /**
     * The Settings tab's Notifications switch, when [NotificationAsk.askFromSettings] says to ask: Android 13 and
     * later, not granted, never asked. Unlike the pairing page's ask, this one may run with FSB on in Accessibility.
     * The flag is written before the dialog opens, so it is not asked again, and the ask is marked open before it
     * starts, so agent requests are refused while it shows ([awaitingNotificationPermission]). A launch that fails
     * leaves nothing open and opens the app's notification settings instead.
     */
    internal fun askForNotificationsFromSettings() {
        getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE).edit().putBoolean(NotificationAsk.ASKED_KEY, true).apply()
        notificationAnswered = false
        notificationAskOpenedAt = SystemClock.elapsedRealtime()
        try {
            notificationAsk.launch(Manifest.permission.POST_NOTIFICATIONS)
        } catch (_: RuntimeException) {
            notificationAskOpenedAt = 0L
            runCatching {
                startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            }
        }
    }

    /**
     * The pairing page, and the review of a scanned code. Its second row opens the control panel. [status] is the
     * header's, for the page as Guided setup shows it on a phone that may be paired already.
     */
    @Composable
    private fun PairingPage(qr: ParsedQr?, pairFailed: Boolean, scan: () -> Unit, status: String = "Not paired", openPanel: () -> Unit) {
        Page {
            val label = ShellCopy.agent(ConsentCopy.agentLabel)
            Header(if (qr == null) status else "Review pairing")
            Badge(if (qr == null) label else ConsentCopy.CODE_SCANNED)
            Hero(if (qr == null) ConsentCopy.HERO_PAIR else ConsentCopy.reviewHero(label))
            var remaining by remember(qr) { mutableLongStateOf(secondsRemaining(qr?.exp ?: 0L, System.currentTimeMillis())) }
            LaunchedEffect(qr) {
                if (qr != null) while (remaining > 0) {
                    delay(200)
                    remaining = secondsRemaining(qr.exp, System.currentTimeMillis())
                }
            }
            if (qr != null) Text(ConsentCopy.expiresIn(remaining), fontFamily = mono)
            Facts(ConsentCopy.WHAT_WILL_RUN to ConsentCopy.whatWillRun,
                ConsentCopy.TASK to ConsentCopy.taskFor(qr?.purpose.orEmpty(), qr?.dial.orEmpty()),
                ConsentCopy.ALLOWED_PACKAGES to ConsentCopy.allowedPackages, ConsentCopy.DURATION to ConsentCopy.duration)
            val outcome = ConsentCopy.pairingStatus(pairingStatus, pairFailed && qr == null)
            if (outcome.isNotBlank()) Text(outcome)
            if (qr == null) {
                Text(ConsentCopy.restrictedSettings, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                Primary(ConsentCopy.SCAN, onClick = scan)
                ButtonPair { half ->
                    Secondary(ConsentCopy.ACCESSIBILITY, half) { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    Secondary(ConsentCopy.OVERVIEW, half, onClick = openPanel)
                }
            } else {
                if (remaining == 0L) {
                    Text(ConsentCopy.EXPIRED)
                    Primary(ConsentCopy.SCAN_FRESH, onClick = scan)
                } else Primary(ConsentCopy.ALLOW, onClick = ::authorizePair)
                Secondary(ConsentCopy.CANCEL) { scanned = null }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openRulesFrom(intent)
    }

    private fun openRulesFrom(intent: Intent?) {
        if (intent?.getBooleanExtra(AppAccess.EXTRA_OPEN_RULES, false) == true) rulesRequest += 1
    }

    override fun onStart() {
        super.onStart()
        touched()
        showing = true
        // Back within a picker hold keeps the Vault tab unlocked; back after it, or with the clock gone back, locks it.
        VaultLock.cameBack(SystemClock.elapsedRealtime())
    }

    /** A touch or a key in this window. The service adds what a dialog's window or the keyboard takes. */
    override fun onUserInteraction() {
        super.onUserInteraction()
        touched()
    }

    override fun onStop() {
        showing = false
        // Leaving the app locks the Vault tab, unless the tab just opened a file picker. Rotation does not count.
        if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())
        super.onStop()
        if (!isChangingConfigurations) PhoneAccessibilityService.active?.ownScreenClosed()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && notificationAnswered) notificationAskOpenedAt = 0L
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        // An answered ask is not carried into the next screen, which never sees the answer.
        outState.putLong(NOTIFICATION_ASK, if (notificationAnswered) 0L else notificationAskOpenedAt)
    }

    override fun onDestroy() {
        if (!isChangingConfigurations || notificationAnswered) notificationAskOpenedAt = 0L
        super.onDestroy()
    }

    private fun authorizePair() {
        val qr = scanned ?: return
        scanned = null
        if (System.currentTimeMillis() > qr.exp) {
            pairingStatus = ConsentCopy.EXPIRED_SCAN_FRESH
            return
        }
        val service = PhoneAccessibilityService.active
        if (service == null) {
            PendingPair.save(filesDir, qr.token, qr.dial, qr.purpose, qr.exp, qr.fingerprint)
            pairingStatus = ConsentCopy.ENABLE_FIRST
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } else {
            service.pauseLatch.clearFromResumeControl()
            service.beginPair(qr.token, qr.dial, qr.purpose, qr.fingerprint)
            pairingStatus = ConsentCopy.SENT
        }
    }

    companion object {
        @Volatile internal var showing = false
            private set

        /** The shell shows the control panel: not pairing, not a code under review, not the stop screen. */
        @Volatile internal var panelShown = false
            private set

        /** When the owner last touched this app or came back to it, in elapsed realtime (quick task 261221-5vr). */
        @Volatile private var touchedAt = 0L

        internal fun touched() {
            touchedAt = SystemClock.elapsedRealtime()
        }

        /** How long this app has been left alone. */
        internal val quietMs: Long get() = SystemClock.elapsedRealtime() - touchedAt

        private const val NOTIFICATION_ASK = "notification-ask-opened-at"

        /** When FSB's own notification ask opened, in elapsed realtime, or 0 while none is open. */
        @Volatile private var notificationAskOpenedAt = 0L

        /**
         * FSB's own notification permission ask is open: launched, not answered, and younger than
         * [NotificationAsk.OPEN_MS]. While it is, agent requests are refused because a device screen counts as
         * visible, as for [PairScanActivity.awaitingCameraPermission]. It closes on any answer once this screen has
         * focus again, when the screen is destroyed, and at the time limit.
         */
        internal val awaitingNotificationPermission: Boolean
            get() = NotificationAsk.open(notificationAskOpenedAt, SystemClock.elapsedRealtime())
    }
}

internal fun secondsRemaining(expiry: Long, now: Long) = ((expiry - now).coerceAtLeast(0L) + 999L) / 1000L
