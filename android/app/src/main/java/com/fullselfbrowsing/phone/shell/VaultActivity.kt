package com.fullselfbrowsing.phone.shell

import android.os.Bundle
import android.os.CancellationSignal
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.authenticateVault
import java.util.concurrent.atomic.AtomicInteger

class VaultActivity : ComponentActivity() {
    private val vault by lazy { PhoneVault(this) }
    private val authorizationId get() = intent.getStringExtra(AUTH_ID)
    private var requester: PhoneAccessibilityService? = null
    private var prompted = false
    private var saving: CancellationSignal? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // A password or card number is typed here, so this one screen stays out of every capture, the owner's too.
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        setContent {
            FsbProductTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    if (authorizationId == null) VaultSettings() else {
                        Text(
                            "Waiting for biometric approval",
                            modifier = Modifier.windowInsetsPadding(WindowInsets.systemBars).padding(24.dp),
                        )
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        visibleScreens.incrementAndGet()
    }

    override fun onStop() {
        visibleScreens.decrementAndGet()
        super.onStop()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        val id = authorizationId ?: return
        if (!hasFocus || prompted) return
        prompted = true
        requester = PhoneAccessibilityService.active
        val service = requester
        if (service == null) finish() else service.vault.authenticate(id, this, ::finish)
    }

    override fun onDestroy() {
        saving?.cancel()
        authorizationId?.let { requester?.vault?.activityClosed(it) }
        super.onDestroy()
    }

    @Composable
    private fun VaultSettings() {
        var kind by remember { mutableStateOf(VaultKind.Login) }
        var app by remember { mutableStateOf("") }
        var user by remember { mutableStateOf("") }
        var value by remember { mutableStateOf("") }
        var status by remember { mutableStateOf("") }
        var authenticating by remember { mutableStateOf(false) }
        var entries by remember { mutableStateOf(vault.entries()) }
        var deleteEntryId by remember { mutableStateOf<String?>(null) }

        Page {
            Hero("Phone ", "vault")
            Text("Saved on this phone behind biometrics. The agent sees IDs and masked details only.", color = colors.onSurfaceVariant)
            Panel {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(kind == VaultKind.Login, { kind = VaultKind.Login; value = "" },
                        label = { Text("Login") }, enabled = !authenticating)
                    FilterChip(kind == VaultKind.Card, { kind = VaultKind.Card; value = "" },
                        label = { Text("Card") }, enabled = !authenticating)
                }
                OutlinedTextField(app, { app = it.take(255) }, label = { Text("Android package") },
                    singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                if (kind == VaultKind.Login) {
                    OutlinedTextField(user, { user = it.take(320) }, label = { Text("Username") },
                        singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                }
                val isCard = kind == VaultKind.Card
                OutlinedTextField(
                    value = value,
                    onValueChange = { value = it.take(512) },
                    label = { Text(if (isCard) "Card number" else "Password") },
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = if (isCard) KeyboardType.NumberPassword else KeyboardType.Password),
                    singleLine = true,
                    enabled = !authenticating,
                    modifier = Modifier.fillMaxWidth(),
                )
                Primary("Save entry",
                    enabled = !authenticating,
                    onClick = {
                        val savedUser = if (isCard) "" else user
                        val savedValue = if (isCard) value.filterNot { it == ' ' || it == '-' } else value
                        val entry = vault.newEntry(app.trim(), kind, savedUser, savedValue)
                        if (entry == null) {
                            status = "Check the package and entry fields."
                        } else {
                            authenticating = true
                            status = ""
                            val cancel = CancellationSignal().also { saving = it }
                            try {
                                val cipher = vault.encryptOperation()
                                authenticateVault(this@VaultActivity, "Save to phone vault", entry.app, cipher, cancel) { authenticated ->
                                    if (!authenticating) return@authenticateVault
                                    val saved = authenticated != null && runCatching {
                                        vault.store(entry, authenticated, savedUser, savedValue)
                                    }.getOrDefault(false)
                                    authenticating = false
                                    saving = null
                                    status = if (saved) "Entry saved." else "Entry was not saved."
                                    if (saved) {
                                        value = ""
                                        user = ""
                                        entries = vault.entries()
                                    }
                                }
                            } catch (_: Exception) {
                                authenticating = false
                                saving = null
                                status = "Biometric authorization is unavailable."
                            }
                        }
                    },
                )
            }
            if (status.isNotEmpty()) Text(status)

            Text("SAVED", fontFamily = mono)
            if (entries.isEmpty()) Text("No saved entries.")
            for (entry in entries) {
                Panel {
                    Text(entry.app, fontFamily = mono)
                    Text(entry.masked)
                    if (deleteEntryId == entry.id) {
                        Row {
                            TextButton(onClick = {
                                status = if (vault.remove(entry.id)) "Entry removed." else "Entry was not removed."
                                deleteEntryId = null
                                entries = vault.entries()
                            }) { Text("Confirm removal") }
                            TextButton(onClick = { deleteEntryId = null }) { Text("Cancel") }
                        }
                    } else {
                        TextButton(onClick = { deleteEntryId = entry.id }, enabled = !authenticating) { Text("Remove") }
                    }
                }
            }
            Secondary("Done") { finish() }
        }
    }

    companion object {
        internal const val AUTH_ID = "vaultAuthorizationId"
        private val visibleScreens = AtomicInteger()
        internal val visible: Boolean get() = visibleScreens.get() > 0
    }
}
