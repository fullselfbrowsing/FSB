package com.fullselfbrowsing.phone.shell

import android.content.Intent
import android.content.res.Resources
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.core.graphics.drawable.toDrawable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.bridge.ParsedQr
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.safety.AppAccess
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

    /** Counts the requests to open the Rules tab: a request notification, or a Grant the service turned away. */
    private var rulesRequest by mutableIntStateOf(0)

    private val openScanner = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == RESULT_OK) {
            HandsetState.pairFailed.value = false
            val raw = result.data?.getStringExtra(PairScanActivity.RESULT_QR)
            scanned = raw?.let { PairingPayload.parse(it, System.currentTimeMillis()) }?.takeIf { it.ok }
            pairingStatus = if (scanned == null) "This pairing code expired. Scan a fresh code." else ""
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) openRulesFrom(intent)
        blankRecentsPreview()
        HandsetState.restore(this)
        enableEdgeToEdge()
        // Android 12+: the blank system splash (Theme.Fsb.Launch) goes when the first frame draws, with no exit
        // animation of its own over the brand fold's fade in.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.setOnExitAnimationListener { it.remove() }
        val splash = BrandFold.playsSplash(intent?.action, intent?.categories, savedInstanceState != null,
            getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true, isTaskRoot)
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
        val paused by HandsetState.paused.collectAsState()
        val reconnecting by HandsetState.reconnecting.collectAsState()
        val stopped by HandsetState.stopped.collectAsState()
        val pairFailed by HandsetState.pairFailed.collectAsState()
        val unreachable by HandsetState.unreachable.collectAsState()
        var panel by rememberSaveable { mutableStateOf(false) }
        val qr = scanned
        val scan = { openScanner.launch(Intent(this, PairScanActivity::class.java)) }
        val vault = { startActivity(Intent(this, VaultActivity::class.java)) }
        val stop = { PhoneAccessibilityService.active?.stopAgent(); Unit }
        BackHandler(qr != null || panel) { if (qr != null) scanned = null else panel = false }
        LaunchedEffect(rulesRequest) { if (rulesRequest > 0) panel = true }
        if (stopped.isNotEmpty() && qr == null) {
            Page {
                Header("Stopped")
                Panel(border = Color(0x73EF4444)) {
                    Text("■", color = Color(0xFFEF4444))
                    Hero("Agent stopped", "")
                    Text(stopped)
                    Text("Control is back with you. Pair again when you want the agent back.", color = colors.onSurfaceVariant)
                }
                Panel {
                    Text("FSB also stops on its own when", color = colors.onSurfaceVariant)
                    for (reason in listOf("Advanced Protection is on", "the phone is locked", "a blocked app comes to the front",
                        "pairing is lost", "the screen holds instructions aimed at the agent")) Text("•  $reason")
                }
                Primary("Pair again") { HandsetState.dismiss(this@ConsentActivity); panel = false; scan() }
                Secondary("Done") { HandsetState.dismiss(this@ConsentActivity); finish() }
            }
        } else if (panel && qr == null && bound) {
            ControlPanel(paused, scan, vault, stop, rulesRequest) { panel = false }
        } else if (bound && qr == null) {
            Page {
                Header(if (reconnecting) "Reconnecting" else if (paused) "Paused" else "Bound")
                Panel {
                    Row(Modifier.fillMaxWidth().background(colors.background, shape).padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
                        Text("Agent", fontFamily = mono)
                        Text("→", color = colors.primary)
                        Wordmark()
                        Text("→", color = colors.primary)
                        Text("Phone", fontFamily = mono)
                    }
                    Text(HandsetState.agent.collectAsState().value, fontSize = 22.sp)
                    Text(if (reconnecting) ConsentCopy.reconnectingText(unreachable)
                        else if (paused) "The agent is paused. Resume when you’re ready for it to act again."
                        else "Bound. The agent can drive other apps. A touch on the screen pauses it.")
                    if (paused) Primary("Resume agent") { PhoneAccessibilityService.active?.pauseLatch?.clearFromResumeControl() }
                    else Secondary("Pause agent") {
                        PhoneAccessibilityService.active?.apply {
                            gestureSink.cancelInFlight()
                            pauseLatch.trip()
                        }
                    }
                }
                if (pairFailed && !(reconnecting && unreachable)) Text(ConsentCopy.pairFailed)
                if (pairFailed || (reconnecting && unreachable)) Primary("Scan a fresh code", onClick = scan)
                Facts("Kill switch" to "Press volume down three times fast, or tap Stop in the notification.",
                    "Never opened by the agent" to blockedSummary)
                Secondary("Control panel") { panel = true }
                Secondary("Phone vault", onClick = vault)
                StopButton(stop)
            }
        } else Page {
            val label = ConsentCopy.agentLabel
            Header(if (qr == null) "Not paired" else "Review pairing")
            Badge(if (qr == null) label else "Code scanned")
            if (qr == null) Hero("Give your agent a real ", "phone.") else Hero("Pair with ", label)
            var remaining by remember(qr) { mutableLongStateOf(secondsRemaining(qr?.exp ?: 0L, System.currentTimeMillis())) }
            LaunchedEffect(qr) {
                if (qr != null) while (remaining > 0) {
                    delay(200)
                    remaining = secondsRemaining(qr.exp, System.currentTimeMillis())
                }
            }
            if (qr != null) Text("Code expires in %d:%02d".format(remaining / 60, remaining % 60), fontFamily = mono)
            Facts("What will run" to ConsentCopy.whatWillRun,
                "Task" to ConsentCopy.taskFor(qr?.purpose.orEmpty(), qr?.dial.orEmpty()),
                "Allowed packages" to ConsentCopy.allowedPackages, "Duration" to ConsentCopy.duration)
            val status = ConsentCopy.pairingStatus(pairingStatus, pairFailed && qr == null)
            if (status.isNotBlank()) Text(status)
            if (qr == null) {
                Text(ConsentCopy.restrictedSettings, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                Primary("Scan pairing QR", onClick = scan)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Secondary("Accessibility settings", Modifier.weight(1f)) { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    Secondary("Phone vault", Modifier.weight(1f), vault)
                }
            } else {
                if (remaining == 0L) {
                    Text("This pairing code expired.")
                    Primary("Scan a fresh code", onClick = scan)
                } else Primary("Allow pairing", onClick = ::authorizePair)
                Secondary("Cancel") { scanned = null }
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
        showing = true
    }

    override fun onStop() {
        showing = false
        super.onStop()
    }

    private fun authorizePair() {
        val qr = scanned ?: return
        scanned = null
        if (System.currentTimeMillis() > qr.exp) {
            pairingStatus = "This pairing code expired. Scan a fresh code."
            return
        }
        val service = PhoneAccessibilityService.active
        if (service == null) {
            PendingPair.save(filesDir, qr.token, qr.dial, qr.purpose, qr.exp, qr.fingerprint)
            pairingStatus = "Enable Full Self Browsing in Accessibility before the code expires."
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } else {
            service.pauseLatch.clearFromResumeControl()
            service.beginPair(qr.token, qr.dial, qr.purpose, qr.fingerprint)
            pairingStatus = "Pairing request sent."
        }
    }

    companion object {
        @Volatile internal var showing = false
            private set
    }
}

internal fun secondsRemaining(expiry: Long, now: Long) = ((expiry - now).coerceAtLeast(0L) + 999L) / 1000L
