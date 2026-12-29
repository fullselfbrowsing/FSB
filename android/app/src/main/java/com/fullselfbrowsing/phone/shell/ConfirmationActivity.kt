package com.fullselfbrowsing.phone.shell

import android.content.Context
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.indicator.PillPosition
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.safety.ConfirmationGate
import java.lang.ref.WeakReference
import kotlinx.coroutines.delay

class ConfirmationActivity : ComponentActivity() {
    override fun attachBaseContext(base: Context) = super.attachBaseContext(Languages.context(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        blankRecentsPreview()
        val id = intent.getStringExtra(PROMPT_ID)
        val generation = intent.getLongExtra(GENERATION, -1L)
        val service = PhoneAccessibilityService.active
        if (id == null || service == null || ConfirmationGate.process.promptId != id ||
            service.bridge.driver != generation
        ) {
            finish()
            return
        }
        val armAt = SystemClock.elapsedRealtime() + 700
        fun answer(confirm: Boolean) {
            if (confirm && SystemClock.elapsedRealtime() < armAt) return
            service.bridge.withSession(generation) { ConfirmationGate.process.resolvePrompt(id, confirm) }
            finish()
        }
        shown = WeakReference(this)
        left = false
        enableEdgeToEdge()
        // This old translucent theme leaves the system bars to Android, which paints them black over the app behind.
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                answer(false)
            }
        })
        val gate = ConfirmationGate.process
        window.decorView.postDelayed({
            if (!isDestroyed && gate.promptId == id) gate.refresh()
        }, gate.remainingMs())
        setContent {
            FsbProductTheme {
                ConfirmationSheet(
                    packageName = ConfirmationGate.process.pendingPackage,
                    payment = ConfirmationGate.process.pendingTool == "use_payment_method",
                    details = ConfirmationGate.process.pendingDetails,
                    onConfirm = { answer(true) },
                    onDismiss = { answer(false) },
                )
            }
        }
    }

    override fun onStop() {
        super.onStop()
        // Home was pressed over the question, and nothing leads back to it: the voice pill, with its Stop, may return.
        if (shown?.get() === this && !isFinishing) {
            left = true
            PhoneAccessibilityService.active?.ownScreenClosed()
        }
    }

    override fun onDestroy() {
        if (shown?.get() === this) {
            shown = null
            // Android closed it unanswered, as it does with a sheet that was left.
            if (!isChangingConfigurations && ConfirmationGate.process.promptId == intent.getStringExtra(PROMPT_ID)) left = true
            PhoneAccessibilityService.active?.ownScreenClosed()
        }
        super.onDestroy()
    }

    companion object {
        internal const val PROMPT_ID = "confirmation-prompt"
        internal const val GENERATION = "connection-generation"
        @Volatile private var shown: WeakReference<ConfirmationActivity>? = null

        fun finishIfShowing() {
            val activity = shown?.get() ?: return
            activity.runOnUiThread { activity.finish() }
        }

        fun isShowing(): Boolean = shown?.get() != null

        /** The question still waits, but its sheet is no longer on the screen. False again with the next question. */
        @Volatile internal var left = false
    }
}

/** The edge the sheet sits at: the pill's own, so the question shows where the agent's pill does. */
private fun PillPosition.alignment(): Alignment = if (top) Alignment.TopCenter else Alignment.BottomCenter

@Composable
private fun ConfirmationSheet(
    packageName: String?,
    payment: Boolean,
    details: String?,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    var armed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(700); armed = true }
    val title = ApprovalCopy.title(payment, details)
    Box(Modifier.fillMaxSize().background(Color(0x2E14120E)).safeDrawingPadding().padding(12.dp),
        // The sheet sits at the pill's edge.
        contentAlignment = PillPosition.of(appearance().pillPosition).alignment()) {
        Surface(Modifier.widthIn(max = 300.dp).fillMaxWidth(), shape = RoundedCornerShape(24.dp),
            color = Color.Black, contentColor = Color.White, border = BorderStroke(1.dp, Color(0x99FF8C00))) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(androidx.compose.ui.res.painterResource(com.fullselfbrowsing.phone.R.drawable.fsb_overlay_mark),
                        contentDescription = "FSB", tint = Color.White)
                    val voice by HandsetState.voiceOn.collectAsState()
                    val agent by HandsetState.agent.collectAsState()
                    Text((if (voice) ShellCopy.AUTOPILOT else ShellCopy.agent(agent)).uppercase(), Modifier.weight(1f).padding(start = 10.dp),
                        fontFamily = mono, fontSize = 10.sp, color = Color(0xFF94A3B8))
                }
                Text(title, fontSize = 18.sp)
                packageName?.let { Text(it, fontFamily = mono, color = Color(0xFF94A3B8)) }
                details?.let(ApprovalCopy::details)?.takeUnless { it == title }?.let { Text(it) }
                if (payment) Text(ApprovalCopy.CARD_BODY)
                if (!payment && details == null) Text(ApprovalCopy.WAITING)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onDismiss, Modifier.weight(1f).heightIn(min = 44.dp), shape = shape,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF242424), contentColor = Color.White)) {
                        Text(ApprovalCopy.DECLINE)
                    }
                    Button(onConfirm, Modifier.weight(1f).heightIn(min = 44.dp), enabled = armed, shape = shape,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFF7A1A), contentColor = Color(0xFF0B0B0D),
                            disabledContainerColor = Color(0xFF503018), disabledContentColor = Color.LightGray)) { Text(ApprovalCopy.confirm(payment, details)) }
                }
            }
        }
    }
}
