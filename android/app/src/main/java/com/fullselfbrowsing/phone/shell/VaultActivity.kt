package com.fullselfbrowsing.phone.shell

import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.security.keystore.KeyPermanentlyInvalidatedException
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
import androidx.compose.material3.AlertDialog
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
import app.keemobile.kotpass.database.KeePassDatabase
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.vault.IndexEntry
import com.fullselfbrowsing.phone.vault.KeyStep
import com.fullselfbrowsing.phone.vault.LegacyRecord
import com.fullselfbrowsing.phone.vault.OpResult
import com.fullselfbrowsing.phone.vault.Outcome
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.PromptGap
import com.fullselfbrowsing.phone.vault.VaultEntryRules
import com.fullselfbrowsing.phone.vault.VaultFailure
import com.fullselfbrowsing.phone.vault.VaultKind
import com.fullselfbrowsing.phone.vault.VaultMigration
import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.VaultOps
import com.fullselfbrowsing.phone.vault.VaultRecovery
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.vault.authenticateVault
import java.util.concurrent.atomic.AtomicInteger

class VaultActivity : ComponentActivity() {
    private val authorizationId get() = intent.getStringExtra(AUTH_ID)
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private var requester: PhoneAccessibilityService? = null
    private var prompted = false
    private var saving: CancellationSignal? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The save rule reads the owner's app modes, even when the service is not running. They load off the main
        // thread; until they have, the save rule follows the fixed no-go list, which fails closed (review IN-02).
        val app = applicationContext
        Thread({ AppAccess.install(app) }, "fsb-access-load").start()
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
        var title by remember { mutableStateOf("") }
        var user by remember { mutableStateOf("") }
        var value by remember { mutableStateOf("") }
        var holder by remember { mutableStateOf("") }
        var expiry by remember { mutableStateOf("") }
        var cvv by remember { mutableStateOf("") }
        var status by remember { mutableStateOf("") }
        var moveStatus by remember { mutableStateOf("") }
        var authenticating by remember { mutableStateOf(false) }
        var entries by remember { mutableStateOf(VaultStore.index(this@VaultActivity).ownerEntries()) }
        var legacy by remember { mutableStateOf(PhoneVault(this@VaultActivity).entries().size) }
        var deleteEntryId by remember { mutableStateOf<String?>(null) }
        var recovery by remember { mutableStateOf(VaultStore.recoveryStep(this@VaultActivity)) }
        var legacyLost by remember { mutableStateOf(VaultStore.legacyLost(this@VaultActivity)) }
        var confirmNewVault by remember { mutableStateOf(false) }

        fun reload() {
            entries = VaultStore.index(this@VaultActivity).ownerEntries()
            legacy = PhoneVault(this@VaultActivity).entries().size
            recovery = VaultStore.recoveryStep(this@VaultActivity)
            legacyLost = VaultStore.legacyLost(this@VaultActivity)
        }

        Page {
            Hero("Phone ", "vault")
            Text(
                "Saved on this phone in one KeePass file that your fingerprint opens each time it is used. The agent " +
                    "sees titles, usernames, and a card's brand, last four, holder and expiry, never a password, card " +
                    "number or security code.",
                color = colors.onSurfaceVariant,
            )
            if (recovery == VaultRecovery.Step.OfferNewVault) {
                Panel {
                    Text("A new fingerprint enrollment locked the vault on this phone. Its saved entries cannot be opened here.")
                    Text(
                        "Start a new vault to save entries again. The saved entries in the locked vault are deleted.",
                        color = colors.onSurfaceVariant,
                    )
                    Primary("Start a new vault", enabled = !authenticating) { confirmNewVault = true }
                }
            }
            if (confirmNewVault) {
                AlertDialog(
                    onDismissRequest = { confirmNewVault = false },
                    title = { Text("Start a new vault?") },
                    text = { Text("The saved entries in the locked vault will be deleted from this phone. This cannot be undone.") },
                    confirmButton = {
                        TextButton({
                            confirmNewVault = false
                            authenticating = true
                            status = ""
                            VaultStore.startNewVault(this@VaultActivity) { started ->
                                authenticating = false
                                status = if (started) "A new, empty vault is ready." else "The new vault could not be started. Try again."
                                reload()
                            }
                        }) { Text("Delete and start new") }
                    },
                    dismissButton = { TextButton({ confirmNewVault = false }) { Text("Cancel") } },
                )
            }
            if (legacy > 0 || moveStatus.isNotEmpty()) {
                Panel {
                    if (legacy > 0 && legacyLost) {
                        Text("$legacy saved ${entriesWord(legacy)} from the earlier vault cannot be moved")
                        Text(
                            "A new fingerprint enrollment locked them on this phone, so they cannot be read. They stay " +
                                "where they were.",
                            color = colors.onSurfaceVariant,
                        )
                    } else if (legacy > 0) {
                        Text("Move $legacy ${entriesWord(legacy)} to the new vault")
                        Text(
                            "Each saved entry asks for your fingerprint once to read it, then once more to save them " +
                                "all. Until then the agent cannot use them.",
                            color = colors.onSurfaceVariant,
                        )
                        Primary("Move ${entriesWord(legacy)}", enabled = !authenticating) {
                            authenticating = true
                            moveStatus = ""
                            moveLegacy { sentence ->
                                authenticating = false
                                moveStatus = sentence
                                reload()
                            }
                        }
                    }
                    if (moveStatus.isNotEmpty()) Text(moveStatus)
                }
            }
            Panel {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(kind == VaultKind.Login, { kind = VaultKind.Login; value = ""; cvv = "" },
                        label = { Text("Login") }, enabled = !authenticating)
                    FilterChip(kind == VaultKind.Card, { kind = VaultKind.Card; value = "" },
                        label = { Text("Card") }, enabled = !authenticating)
                }
                OutlinedTextField(app, { app = it.take(255) }, label = { Text("Android package") },
                    singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                val isCard = kind == VaultKind.Card
                if (!isCard) {
                    OutlinedTextField(title, { title = it.take(VaultModel.MAX_TITLE_LENGTH) },
                        label = { Text("Title (optional)") },
                        singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(user, { user = it.take(VaultModel.MAX_USERNAME_LENGTH) }, label = { Text("Username") },
                        singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                }
                OutlinedTextField(
                    value = value,
                    onValueChange = { value = it.take(VaultEntryRules.MAX_PASSWORD_LENGTH) },
                    label = { Text(if (isCard) "Card number" else "Password") },
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = if (isCard) KeyboardType.NumberPassword else KeyboardType.Password),
                    singleLine = true,
                    enabled = !authenticating,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (isCard) {
                    OutlinedTextField(holder, { holder = it.take(VaultModel.MAX_NAME_LENGTH) },
                        label = { Text("Name on card (optional)") },
                        singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(expiry, { expiry = it.take(7) }, label = { Text("Expiry (MM/YY)") },
                        singleLine = true, enabled = !authenticating, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(
                        value = cvv,
                        onValueChange = { cvv = it.take(4) },
                        label = { Text("Security code (optional)") },
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        singleLine = true,
                        enabled = !authenticating,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Primary("Save entry", enabled = !authenticating) {
                    val pkg = app.trim()
                    val add: ((KeePassDatabase) -> OpResult<String>)? = if (isCard) {
                        VaultEntryRules.card(pkg, value, holder, expiry, cvv)?.let(VaultOps::addCard)
                    } else {
                        VaultEntryRules.login(pkg, title, user, value, appLabel(pkg))?.let(VaultOps::addLogin)
                    }
                    if (add == null) {
                        status = "Check the package and entry fields."
                        return@Primary
                    }
                    authenticating = true
                    status = ""
                    operate("Save to phone vault", pkg, "saved", add) { id, stop ->
                        authenticating = false
                        status = stop ?: "Entry saved."
                        if (id != null) {
                            value = ""
                            user = ""
                            title = ""
                            holder = ""
                            expiry = ""
                            cvv = ""
                        }
                        reload()
                    }
                }
            }
            if (status.isNotEmpty()) Text(status)

            Text("SAVED", fontFamily = mono)
            if (entries.isEmpty()) Text("No saved entries.")
            for (entry in entries) {
                Panel {
                    Text(entry.title)
                    Text(entry.apps.firstOrNull() ?: "No app", fontFamily = mono)
                    val detail = detailOf(entry)
                    if (detail.isNotEmpty()) Text(detail, color = colors.onSurfaceVariant)
                    if (entry.hidden) Text("Hidden from the agent", color = colors.onSurfaceVariant)
                    if (deleteEntryId == entry.id) {
                        Row {
                            TextButton(onClick = {
                                deleteEntryId = null
                                authenticating = true
                                status = ""
                                operate("Remove from phone vault", entry.title, "removed", VaultOps.delete(entry.id)) { gone, stop ->
                                    authenticating = false
                                    status = stop ?: if (gone == true) "Entry removed." else "That entry was already gone."
                                    reload()
                                }
                            }, enabled = !authenticating) { Text("Confirm removal") }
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

    /**
     * One vault operation behind one prompt: the write cipher (a first write wraps a new key), the prompt, then
     * the operation on the vault thread. done gets the value, or a sentence saying why nothing was changed.
     */
    private fun <T : Any> operate(
        prompt: String,
        detail: String,
        verb: String,
        op: (KeePassDatabase) -> OpResult<T>,
        done: (T?, String?) -> Unit,
    ) {
        val step = try {
            VaultStore.operationCipher(this, write = true)
        } catch (_: KeyPermanentlyInvalidatedException) {
            return done(null, invalidated(verb))
        } catch (_: Exception) {
            return done(null, "Biometric authorization is unavailable, so nothing was $verb.")
        }
        if (step !is KeyStep.Ready) return done(null, "The vault file on this phone has no key, so nothing was $verb.")
        val cancel = CancellationSignal().also { saving = it }
        try {
            authenticateVault(this, prompt, detail, step.cipher, cancel) { authenticated ->
                if (saving === cancel) saving = null
                if (authenticated == null) return@authenticateVault done(null, "Not unlocked, so nothing was $verb.")
                VaultStore.run(this, step, authenticated, op) { outcome ->
                    when (outcome) {
                        is Outcome.Done -> done(outcome.value, null)
                        is Outcome.Failed -> done(null, stopped(outcome.failure, verb))
                    }
                }
            }
        } catch (_: Exception) {
            saving = null
            done(null, "Biometric authorization is unavailable, so nothing was $verb.")
        }
    }

    /**
     * Moves the earlier vault's entries: one prompt reads each, then one operation writes them all into the vault
     * file. The old copies are deleted by that operation, and only after the file and its index are written. A
     * cancel anywhere stops the move with nothing deleted and the values read so far dropped.
     */
    private fun moveLegacy(done: (String) -> Unit) {
        val legacy = PhoneVault(this)
        val entries = legacy.entries()
        val records = ArrayList<LegacyRecord>()

        fun write() {
            if (records.isEmpty()) return done("No saved entry could be read, so nothing was moved.")
            val batch = records.toList()
            records.clear()
            val labels = batch.map { it.app }.distinct().associateWith(::appLabel)
            operate("Save to phone vault", "${batch.size} saved ${entriesWord(batch.size)}", "moved",
                { db -> VaultMigration.migrate(db, batch) { labels[it] } }) { _, stop ->
                if (stop != null) return@operate done(stop)
                val left = PhoneVault(this).entries().size
                // An entry that could not be read, or one whose old copy was kept because the index did not
                // commit, is still in the earlier vault, and a later move finishes it.
                done(if (left == 0) "Every saved entry is in the new vault." else "$left saved ${entriesWord(left)} stayed in the earlier vault and can be moved again.")
            }
        }

        fun next(index: Int) {
            if (isFinishing || isDestroyed) {
                records.clear()
                return done("The screen closed, so nothing was moved.")
            }
            if (index == entries.size) return write()
            val entry = entries[index]
            val cipher = try {
                legacy.decryptOperation(entry)
            } catch (_: KeyPermanentlyInvalidatedException) {
                // Every earlier entry was under this one key, so none of them can be read again. They stay.
                records.clear()
                VaultStore.markLegacyLost(this)
                return done("A new fingerprint enrollment locked the earlier vault's entries on this phone, so they cannot be moved. They stay where they were.")
            } catch (_: Exception) {
                // This entry cannot be read; it stays where it is and the rest move.
                return next(index + 1)
            }
            val cancel = CancellationSignal().also { saving = it }
            try {
                authenticateVault(this, "Move saved entry ${index + 1} of ${entries.size}", "${entry.app}  ${entry.masked}",
                    cipher, cancel) { authenticated ->
                    if (saving === cancel) saving = null
                    if (authenticated == null) {
                        records.clear()
                        return@authenticateVault done("Not unlocked, so nothing was moved.")
                    }
                    runCatching {
                        legacy.use(entry, authenticated) { username, value ->
                            records += LegacyRecord(entry.id, entry.app, entry.kind, username, value)
                            true
                        }
                    }
                    // The next prompt, or the write's, starts only once this one has closed.
                    afterPromptCloses { next(index + 1) }
                }
            } catch (_: Exception) {
                saving = null
                records.clear()
                done("Biometric authorization is unavailable, so nothing was moved.")
            }
        }

        next(0)
    }

    /**
     * Runs next once the prompt that just succeeded has closed. The system prompt is its own window, so this screen
     * has its window focus back only when the prompt is gone; next runs once it has, and at least
     * PromptGap.MIN_MS after the success, or after PromptGap.MAX_MS whatever the focus. A screen that is finishing
     * or gone runs next at once, which stops the move there and drops what it read.
     */
    private fun afterPromptCloses(next: () -> Unit) {
        val succeeded = SystemClock.uptimeMillis()
        val check = object : Runnable {
            override fun run() {
                val since = SystemClock.uptimeMillis() - succeeded
                if (isFinishing || isDestroyed || PromptGap.ready(hasWindowFocus(), since)) next()
                else main.postDelayed(this, PromptGap.POLL_MS)
            }
        }
        main.postDelayed(check, PromptGap.POLL_MS)
    }

    private fun appLabel(pkg: String): String? = runCatching {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    }.getOrNull()?.takeIf { it.isNotBlank() && it != pkg }

    private fun detailOf(entry: IndexEntry): String {
        if (entry.kind == VaultKind.Login) return entry.username
        val brand = VaultModel.BRAND_LABELS[entry.cardBrand] ?: VaultModel.BRAND_LABELS.getValue("unknown")
        return if (entry.last4.isEmpty()) brand else "$brand •••• ${entry.last4}"
    }

    private fun entriesWord(count: Int): String = if (count == 1) "entry" else "entries"

    private fun invalidated(verb: String): String =
        "A new fingerprint enrollment locked the vault on this phone, so nothing was $verb. You can start a new vault on this screen."

    private fun stopped(failure: VaultFailure, verb: String): String = when (failure) {
        VaultFailure.KeyRace -> "The vault changed while this was saving, so nothing was $verb. Try again."
        VaultFailure.Unreadable -> "The vault file could not be opened, so nothing was $verb."
        VaultFailure.OpError -> "Nothing was $verb."
    }

    companion object {
        internal const val AUTH_ID = "vaultAuthorizationId"
        private val visibleScreens = AtomicInteger()
        internal val visible: Boolean get() = visibleScreens.get() > 0
    }
}
