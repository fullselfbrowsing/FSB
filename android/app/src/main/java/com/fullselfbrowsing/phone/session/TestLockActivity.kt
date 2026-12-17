package com.fullselfbrowsing.phone.session

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.shell.FsbProductTheme
import com.fullselfbrowsing.phone.shell.colors
import com.fullselfbrowsing.phone.shell.dangerHue
import com.fullselfbrowsing.phone.shell.orange
import com.fullselfbrowsing.phone.shell.shape
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.lang.ref.WeakReference

/**
 * FSB's own test lock screen (quick task 261216-j18, D-07), in debug builds only: a PIN keypad that stands in for a
 * secure lock, so a protected session can be tried without the phone's real lock. It is shown after a wake when Test
 * lock screen is on in Settings, and it takes the synthetic test PIN ([TestLockPin]), never the phone's own.
 *
 * The owner types the PIN, or Auto-Login ([AutoLogin]) presses the keys by itself through their accessibility nodes:
 * each digit key is described "Digit N" and the button "Unlock". The entry is drawn as dots only. The screen is
 * FLAG_SECURE, so it is in no screenshot, recording or recents card, and Back does nothing.
 *
 * [passed] says the right PIN was entered. The session counts it only after its own [TestLockScreen.show] in the same
 * wake, and the port forgets it on every show and dismiss ([reset]).
 */
internal class TestLockActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Before any content: the keypad and the dots stay out of every capture, the agent's and the owner's.
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        // A release build never shows it, and a session that already dismissed it ends it at once.
        if (!BuildConfig.DEBUG || !wanted) {
            finish()
            return
        }
        current = WeakReference(this)
        title = HEADING
        enableEdgeToEdge()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = Unit
        })
        setContent {
            FsbProductTheme {
                // Read off the main thread. Until it is read, no key is shown, so Auto-Login waits and tries again.
                // Read again after each write of the PIN: a screen that opened before the first save's commit was done
                // read none, and takes the PIN once it is stored (review B-IN-05).
                val written by TestLockPin.written.collectAsState()
                val read by produceState<Pair<Boolean, String?>>(false to null, written) {
                    value = true to withContext(Dispatchers.IO) { TestLockPin.read(applicationContext) }
                }
                Surface(Modifier.fillMaxSize()) {
                    TestLock(read.first, read.second) { pass() }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (!wanted) {
            finish()
            return
        }
        if (current?.get() === this) showing = true
    }

    override fun onPause() {
        // Finishing: Android may take a while to destroy it, and until then the agent's screen calls are refused.
        if (isFinishing && current?.get() === this) showing = false
        super.onPause()
    }

    override fun onDestroy() {
        if (current?.get() === this) {
            current = null
            showing = false
        }
        super.onDestroy()
    }

    /** The right PIN: counted only for the screen the session asked for, which then goes away. */
    private fun pass() {
        if (wanted && current?.get() === this) passed = true
        finish()
    }

    companion object {
        const val HEADING = "Test lock screen"
        const val NOT_YOUR_LOCK = "This is FSB’s test lock, not your phone’s lock. Enter the test PIN from Settings."
        const val WRONG_PIN = "Wrong PIN"
        const val UNLOCK = "Unlock"
        const val DELETE = "Delete"
        const val DIGIT = "Digit "
        const val LENGTH = 6

        @Volatile private var current: WeakReference<TestLockActivity>? = null

        /** Set by the session before it starts the screen, and cleared by [finishIfShowing]. */
        @Volatile
        internal var wanted: Boolean = false

        /** True while the screen is up, until FSB asks it to finish or it finishes. */
        @Volatile
        var showing: Boolean = false
            private set

        /** True once the right PIN was entered on the screen the session asked for, until [reset]. */
        @Volatile
        var passed: Boolean = false
            private set

        /** Forgets a pass, so one from an earlier wake never counts. */
        fun reset() {
            passed = false
        }

        /** Finishes the screen, from any thread, and one still starting. It stops counting as shown at once. */
        fun finishIfShowing() {
            wanted = false
            showing = false
            val activity = current?.get() ?: return
            activity.runOnUiThread { activity.finish() }
        }
    }
}

/** The heading, the dots, and once the PIN is [read], the keypad and Unlock. */
@Composable
private fun TestLock(read: Boolean, pin: String?, pass: () -> Unit) {
    var entry by remember { mutableStateOf("") }
    var wrong by remember { mutableStateOf(false) }
    fun press(digit: Char) {
        wrong = false
        if (entry.length < TestLockActivity.LENGTH) entry += digit
    }
    fun submit() {
        // No PIN stored reads as a wrong entry: Save Settings with Test lock screen on to make one.
        if (pin != null && entry == pin) {
            pass()
        } else {
            entry = ""
            wrong = true
        }
    }
    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.systemBars).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Text(TestLockActivity.HEADING, fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold)
        Text(TestLockActivity.NOT_YOUR_LOCK, Modifier.widthIn(max = 320.dp), textAlign = TextAlign.Center,
            color = colors.onSurfaceVariant)
        Dots(entry.length)
        Text(if (wrong) TestLockActivity.WRONG_PIN else "", Modifier.heightIn(min = 20.dp), color = dangerHue())
        if (read) {
            for (row in listOf("123", "456", "789")) {
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    for (digit in row) Key(digit.toString(), TestLockActivity.DIGIT + digit) { press(digit) }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.CenterVertically) {
                Spacer(Modifier.size(KEY))
                Key("0", TestLockActivity.DIGIT + "0") { press('0') }
                Key(TestLockActivity.DELETE, TestLockActivity.DELETE, small = true) {
                    wrong = false
                    entry = entry.dropLast(1)
                }
            }
            Button(
                { submit() },
                Modifier.fillMaxWidth().widthIn(max = 320.dp).heightIn(min = 52.dp)
                    .semantics { contentDescription = TestLockActivity.UNLOCK },
                shape = shape,
                colors = ButtonDefaults.buttonColors(containerColor = orange, contentColor = Color(0xFF141110)),
            ) { Text(TestLockActivity.UNLOCK, fontWeight = FontWeight.SemiBold) }
        }
    }
}

/** One dot for each of the six digits, filled as they are entered. The digits themselves are never drawn. */
@Composable
private fun Dots(entered: Int) {
    Row(
        Modifier.clearAndSetSemantics { contentDescription = "Entered $entered of ${TestLockActivity.LENGTH} digits" },
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        repeat(TestLockActivity.LENGTH) { index ->
            val ink = colors.onSurface
            Box(Modifier.size(14.dp).clip(CircleShape).background(if (index < entered) ink else Color.Transparent)
                .border(1.dp, ink, CircleShape))
        }
    }
}

/** A round key whose accessibility node is described [description], which Auto-Login looks for. */
@Composable
private fun Key(label: String, description: String, small: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.size(KEY).clip(CircleShape).border(1.dp, colors.outlineVariant, CircleShape)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { Text(label, fontSize = if (small) 14.sp else 24.sp) }
}

private val KEY = 72.dp
