package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.res.Resources
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.core.graphics.drawable.toDrawable
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.vault.VaultLock

class ConsentActivity : ComponentActivity() {
    /** The onboarding's memory across a configuration change: the code Pair read, the camera's answer and the steps. */
    private val onboarding by viewModels<OnboardingModel>()

    /** Counts the requests to open the Safeguard tab: a request notification, or a Grant the service turned away. */
    private var rulesRequest by mutableIntStateOf(0)

    /** Counts the requests to open the Updates page: a tap on the updater's notification. */
    private var updatesRequest by mutableIntStateOf(0)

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

    /**
     * The onboarding's camera question (D-20). Its answer has come back, so focus coming back to this screen closes
     * [awaitingCameraPermission]. The answer goes to the onboarding, refused for good when Android will not ask again,
     * which is read only here, after a result: before the first ask it reads the same as after a second refusal.
     */
    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        cameraAsking = false
        permissionResultReceived = true
        if (hasWindowFocus()) cameraAskOpenedAt = 0L
        // A dismissed prompt also comes back with no rationale: refused for good only after a refusal (review IN-55).
        val rationale = !granted && shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        val refusedBefore = cameraRefused
        cameraRefused = CameraAsk.refusedAfter(granted, rationale, refusedBefore)
        onboarding.cameraAnswered(granted, CameraAsk.forGood(granted, rationale, refusedBefore))
    }

    /**
     * The camera was refused since it was last granted, as Android's rationale showed: kept in the handset prefs, so
     * Android's next answer with no rationale reads as refused for good, not as a dismissed prompt (review IN-55). The
     * vault's card scan asks for the same permission, so it reads and keeps this one too.
     */
    internal var cameraRefused: Boolean
        get() = getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE).getBoolean(CameraAsk.REFUSED_KEY, false)
        set(value) = getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE).edit().putBoolean(CameraAsk.REFUSED_KEY, value).apply()

    /** An answer to the camera question came back, or none will, so focus coming back to this screen closes it. */
    private var permissionResultReceived = false

    /**
     * Android's camera prompt was launched from this screen and has not answered yet. While it has not, another ask is
     * ignored (review WR-53). One per screen, so a screen that went away cannot block the next one's ask.
     */
    private var cameraAsking = false

    /** The brand fold plays over the shell. The onboarding takes key focus only once it has gone (Pitfall 11). */
    private var splashOn by mutableStateOf(false)

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Languages.context(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            openRulesFrom(intent)
            openUpdatesFrom(intent)
            askUnlockFrom(intent)
        }
        // An ask still open when the process went away stays open for the screen that gets its answer.
        savedInstanceState?.getLong(NOTIFICATION_ASK, 0L)?.takeIf { it > 0L }?.let { notificationAskOpenedAt = it }
        // So does the camera question, from the time it opened, with whether its answer had come back (D-20, review
        // WR-54).
        savedInstanceState?.getLong(CAMERA_ASK, 0L)?.takeIf { it > 0L }?.let { cameraAskOpenedAt = it }
        permissionResultReceived = savedInstanceState?.getBoolean(CAMERA_RESULT) == true
        blankRecentsPreview()
        HandsetState.restore(this)
        enableEdgeToEdge()
        // Android 12+: the blank system splash (Theme.Fsb.Launch) goes when the first frame draws, with no exit
        // animation of its own over the brand fold's fade in.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.setOnExitAnimationListener { it.remove() }
        val splash = BrandFold.playsSplash(intent?.action, intent?.categories, savedInstanceState != null,
            getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true, isTaskRoot)
        // From the first frame, so the onboarding under the splash never takes key focus.
        splashOn = splash
        setContent {
            FsbProductTheme {
                LaunchTheme()
                // The window behind the screens follows the in-app appearance too, for the frames a resize shows it.
                val background = colors.background
                SideEffect { window.setBackgroundDrawable(background.toArgb().toDrawable()) }
                // Not `showing`: ConsentActivity.showing is what PhoneAccessibilityService reads.
                var splashing by remember { mutableStateOf(splash) }
                SideEffect { splashOn = splashing }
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

    /**
     * The shell: the stop screen, the onboarding or the control panel, as [shellScreen] decides (D-18).
     * - A first run holds the onboarding open until Done, so a pairing on the way does not swap it for the panel. After
     *   Done or Skip the app opens on Overview, and an Unpair lands there too (D-02).
     * - Overview's Pair, the unpaired scan button and the stop screen's Pair again open it at Pair, or at Access while
     *   FSB is off. Help's Guided setup opens it at Welcome (D-01). Back from Welcome returns to the panel only when it
     *   was opened from there; otherwise it leaves the app (D-19).
     * - The panel keeps its place under the onboarding, so Back lands where Guided setup was pressed. Explore FSB starts
     *   it afresh, on Overview (D-03).
     * - Opening and closing the onboarding drop all it held: the code, its frame, the camera's answer and the steps.
     */
    @Composable
    private fun Shell() {
        val bound by HandsetState.bound.collectAsState()
        val onboarded by HandsetState.onboarded.collectAsState()
        val stopped by HandsetState.stopped.collectAsState()
        // For the panel, which returns to Overview on an Unpair it has not taken in yet (D-02).
        val unpairs by HandsetState.unpairs.collectAsState()
        var panel by rememberSaveable { mutableStateOf(false) }
        var opened by rememberSaveable { mutableStateOf(false) }
        var entry by rememberSaveable { mutableStateOf(ObStep.Welcome) }
        var fromPanel by rememberSaveable { mutableStateOf(false) }
        val panelState = rememberSaveableStateHolder()
        fun open(at: ObStep, panelBehind: Boolean) {
            onboarding.reset()
            entry = at
            fromPanel = panelBehind
            opened = true
        }
        fun close() {
            onboarding.reset()
            opened = false
        }
        val actions = remember {
            OnboardingActions(
                // Skip on a phone that has a binding: back to the panel (UD-25).
                skip = ::close,
                // Done's Explore FSB: the panel afresh, on Overview (D-03, UD-18).
                explore = { panelState.removeState("panel"); close() },
                // Back from Welcome, when the onboarding was opened from the panel (D-19).
                leave = ::close,
                askCamera = ::requestCamera,
                cameraSettings = ::openCameraSettings,
            )
        }
        val scan = { open(OnboardingFlow.entry(false, fsbOn(this@ConsentActivity)), panelBehind = true) }
        val stop = { PhoneAccessibilityService.active?.stopAgent(); Unit }
        // A bound phone never sees the onboarding, even before the onboarded flag's migration has run (D-02).
        val screen = shellScreen(stopped.isNotEmpty(), onboarded || bound, opened, panel)
        LaunchedEffect(rulesRequest) { if (rulesRequest > 0) panel = true }
        LaunchedEffect(updatesRequest) { if (updatesRequest > 0) panel = true }
        // A first run holds the onboarding open until Done: reaching Done, or a pairing on the way, writes the onboarded
        // flag, which would otherwise swap it for the panel at once. It runs after the Safeguard request's effect, and
        // a request taken in the same frame opens the panel instead.
        LaunchedEffect(screen) {
            if (screen == ShellScreen.Onboarding && !opened && !panel) {
                entry = ObStep.Welcome
                fromPanel = false
                opened = true
            }
        }
        SideEffect { panelShown = screen == ShellScreen.Panel }
        when (screen) {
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
                    for (reason in listOf(ConsentCopy.STOPS_PROTECTION, ConsentCopy.STOPS_LOST,
                        ConsentCopy.STOPS_INSTRUCTIONS)) Text("•  $reason")
                }
                Primary(ConsentCopy.PAIR_AGAIN) {
                    HandsetState.dismiss(this@ConsentActivity)
                    panel = false
                    open(OnboardingFlow.entry(false, fsbOn(this@ConsentActivity)), panelBehind = false)
                }
                Secondary(ConsentCopy.DONE) { HandsetState.dismiss(this@ConsentActivity); finish() }
            }
            ShellScreen.Panel -> panelState.SaveableStateProvider("panel") {
                ControlPanel(scan, stop, rulesRequest, unpairs, updatesRequest) { open(ObStep.Welcome, panelBehind = true) }
            }
            ShellScreen.Onboarding -> OnboardingPages(entry, onboarding, actions, focusReady = !splashOn, backLeaves = fromPanel)
        }
    }

    /**
     * A Notifications switch, the Settings tab's or the onboarding's Access step's, when [NotificationAsk.askFromSettings]
     * says to ask: Android 13 and later, not granted, never asked. It may run with FSB on in Accessibility. The flag is
     * written before the dialog opens, so it is not asked again, and the ask is marked open before it starts, so agent
     * requests are refused while it shows ([awaitingNotificationPermission]). A launch that fails leaves nothing open
     * and opens the app's notification settings instead.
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
     * Asks Android for the camera, for the onboarding's Pair step (D-20, Pattern 8). The question is marked open before
     * the prompt opens, so agent requests are refused while it shows, and no answer counts as received until one comes
     * back.
     *
     * A question that cannot open is answered as refused for good, rather than let out of the click: this activity
     * shares its process with the accessibility service, which would stop with it (review B-IN-05). Nothing opened, so
     * the question closes, and an answer counts as received, so the question that Open settings then opens for App info
     * closes once this screen has focus again.
     *
     * A second tap before the prompt shows asks nothing (review WR-53): Android answers a request made while another is
     * open at once, as a cancellation, which would close the question under the real prompt and show Shut there.
     */
    internal fun requestCamera() {
        if (cameraAsking) return
        cameraAsking = true
        // A rationale before the prompt is a refusal made elsewhere, in Settings or on an earlier visit (review IN-55).
        if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) cameraRefused = true
        permissionResultReceived = false
        cameraAskOpenedAt = SystemClock.elapsedRealtime()
        try {
            cameraPermission.launch(Manifest.permission.CAMERA)
        } catch (_: RuntimeException) {
            cameraAsking = false
            cameraAskOpenedAt = 0L
            permissionResultReceived = true
            onboarding.cameraAnswered(false, true)
        }
    }

    /**
     * App info, for a camera refused for good (D-15). Its Permissions page belongs to the permission controller, so the
     * question covers it as it covers the prompt. App info sends no answer back, so the question closes by focus, once
     * this screen has it again, and that needs an answer counted as received; or at the time limit, when the person went
     * on from App info to another app (review WR-54). A build without the page leaves nothing open and says so in a
     * toast, as [openPage] does.
     */
    internal fun openCameraSettings() {
        permissionResultReceived = true
        cameraAskOpenedAt = SystemClock.elapsedRealtime()
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        } catch (_: RuntimeException) {
            cameraAskOpenedAt = 0L
            Toast.makeText(applicationContext, SettingsCopy.NO_SETTINGS_PAGE, Toast.LENGTH_SHORT).show()
        }
    }

    /**
     * A launch to this screen while it is open: every sender adds SINGLE_TOP. A Safeguard request opens the Safeguard
     * tab. Any other intent, such as the agent notification's, only becomes this screen's intent, so an open onboarding
     * stays on its step (review WR-56).
     */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openRulesFrom(intent)
        openUpdatesFrom(intent)
        askUnlockFrom(intent)
    }

    /**
     * Resume agent was tapped on the notification over the lock screen: Android asks for the unlock, and with it the agent
     * goes on and this screen leaves. Any app can open this one with the extra, so the service, which took the tap, says
     * whether there is one to answer (`ResumeAsk`). Asked once the screen has a place in its task, or Android drops it.
     */
    private fun askUnlockFrom(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_UNLOCK, false) != true) return
        intent.removeExtra(EXTRA_UNLOCK)
        window.decorView.post {
            getSystemService(KeyguardManager::class.java)?.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() = unlocked()

                /** There was no lock left to open: the owner was quicker. */
                override fun onDismissError() = unlocked()

                private fun unlocked() {
                    if (PhoneAccessibilityService.active?.resumeUnlocked() == true) moveTaskToBack(true)
                }
            })
        }
    }

    private fun openRulesFrom(intent: Intent?) {
        if (intent?.getBooleanExtra(AppAccess.EXTRA_OPEN_RULES, false) == true) rulesRequest += 1
    }

    private fun openUpdatesFrom(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_OPEN_UPDATES, false) == true) updatesRequest += 1
    }

    override fun onStart() {
        super.onStart()
        touched()
        screens.started()
        // A computer that is away is looked for again: its address may have changed while nobody looked.
        PhoneAccessibilityService.active?.lookAgain()
        // Back within a picker hold keeps the Vault tab unlocked; back after it, or with the clock gone back, locks it.
        VaultLock.cameBack(SystemClock.elapsedRealtime())
    }

    /**
     * The agent notification again. Android drops what FSB posts before it may show notifications, and tells nobody once
     * it may: with voice ready before that was answered, nothing else would post it, and the waveform would never come.
     */
    override fun onResume() {
        super.onResume()
        PhoneAccessibilityService.active?.refreshNotification()
    }

    /** A touch or a key in this window. The service adds what a dialog's window or the keyboard takes. */
    override fun onUserInteraction() {
        super.onUserInteraction()
        touched()
    }

    override fun onStop() {
        // Only this instance: another one started in front still counts (review WR-56).
        screens.stopped()
        // Leaving the app locks the Vault tab, unless the tab just opened a file picker. Rotation does not count.
        if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())
        super.onStop()
        if (!isChangingConfigurations) PhoneAccessibilityService.active?.ownScreenClosed()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && notificationAnswered) notificationAskOpenedAt = 0L
        if (hasFocus && permissionResultReceived) cameraAskOpenedAt = 0L
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        // An answered ask is not carried into the next screen, which never sees the answer.
        outState.putLong(NOTIFICATION_ASK, if (notificationAnswered) 0L else notificationAskOpenedAt)
        // The camera question is carried with the time it opened, so the limit still counts from there, and with whether
        // its answer had come back: App info sends none, and only focus or the limit closes it.
        outState.putLong(CAMERA_ASK, cameraAskOpenedAt)
        outState.putBoolean(CAMERA_RESULT, permissionResultReceived)
    }

    override fun onDestroy() {
        if (!isChangingConfigurations || notificationAnswered) notificationAskOpenedAt = 0L
        if (!isChangingConfigurations) cameraAskOpenedAt = 0L
        super.onDestroy()
    }

    companion object {
        /** Sent with the screen's own intent when Resume agent was tapped over the lock screen (quick task 261223-30e). */
        internal const val EXTRA_UNLOCK = "unlock"

        /** Sent by the updater's notification, to open the Updates page (quick task 261223-uld). */
        internal const val EXTRA_OPEN_UPDATES = "com.fullselfbrowsing.phone.OPEN_UPDATES"

        /** This screen's started instances (review WR-56). Only onStart and onStop move it. */
        private val screens = StartedScreens()

        /**
         * FSB's own screen is in front: one of its instances is started. PhoneAccessibilityService reads it (D-20). A new
         * instance can start before an old one stops, and the old one's stop does not hide it (review WR-56).
         */
        internal val showing: Boolean get() = screens.any

        /** The shell shows the control panel: not the onboarding, which is FSB's own screen (D-20), not the stop screen. */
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
        private const val CAMERA_ASK = "camera-ask-opened-at"
        private const val CAMERA_RESULT = "camera-permission-result"

        /** When FSB's own notification ask opened, in elapsed realtime, or 0 while none is open. */
        @Volatile private var notificationAskOpenedAt = 0L

        /**
         * FSB's own notification permission ask is open: launched, not answered, and younger than
         * [NotificationAsk.OPEN_MS]. While it is, agent requests are refused because a device screen counts as
         * visible, as for [awaitingCameraPermission]. It closes on any answer once this screen has focus again, when
         * the screen is destroyed, and at the time limit.
         */
        internal val awaitingNotificationPermission: Boolean
            get() = NotificationAsk.open(notificationAskOpenedAt, SystemClock.elapsedRealtime())

        /** When the onboarding's camera question opened, in elapsed realtime, or 0 while none is open (review WR-54). */
        @Volatile private var cameraAskOpenedAt = 0L

        /**
         * The onboarding's camera question is open (D-20): the system prompt, or App info, whose Permissions page also
         * belongs to the permission controller. While it is, agent requests are refused because a device screen counts
         * as visible. It opens before either does, and closes once an answer has come back and this screen has focus
         * again, when this screen is destroyed other than for a configuration change, when nothing opened, and at
         * [NotificationAsk.OPEN_MS] ([CameraAsk.open], review WR-54).
         */
        internal val awaitingCameraPermission: Boolean
            get() = CameraAsk.open(cameraAskOpenedAt, SystemClock.elapsedRealtime())
    }
}

internal fun secondsRemaining(expiry: Long, now: Long) = ((expiry - now).coerceAtLeast(0L) + 999L) / 1000L
