package com.fullselfbrowsing.phone.shell

import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.security.keystore.KeyPermanentlyInvalidatedException
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.keemobile.kotpass.database.KeePassDatabase
import com.fullselfbrowsing.phone.vault.KeyStep
import com.fullselfbrowsing.phone.vault.LegacyRecord
import com.fullselfbrowsing.phone.vault.OpResult
import com.fullselfbrowsing.phone.vault.Outcome
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.PromptGap
import com.fullselfbrowsing.phone.vault.VaultFailure
import com.fullselfbrowsing.phone.vault.VaultMigration
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.vault.authenticateVault
import java.security.UnrecoverableKeyException

/**
 * The Vault tab's operations on the vault file, each behind exactly one biometric prompt, moved here from
 * VaultActivity's settings mode. One instance lives while the tab is unlocked: close() runs when the tab locks or
 * leaves the screen, cancels the prompt in flight, and keeps any further prompt from starting, so a move or a save
 * started while unlocked stops there.
 */
internal class VaultScreenOps(private val activity: ComponentActivity) {
    private val main = Handler(Looper.getMainLooper())
    private var cancel: CancellationSignal? = null

    /** True while a prompt or an operation is in flight. */
    var busy by mutableStateOf(false)

    var closed = false
        private set

    fun close() {
        closed = true
        cancel?.cancel()
        cancel = null
    }

    /**
     * One vault operation behind one prompt: the cipher (a first write wraps a new key), the prompt, then the
     * operation on the vault thread. done gets the value, or a sentence saying why nothing was changed.
     */
    fun <T : Any> operate(
        prompt: String,
        detail: String,
        verb: String,
        write: Boolean,
        op: (KeePassDatabase) -> OpResult<T>,
        done: (T?, String?) -> Unit,
    ) {
        if (closed) return done(null, "The screen closed, so nothing was $verb.")
        val finish = { value: T?, stop: String? -> busy = false; done(value, stop) }
        busy = true
        val step = try {
            VaultStore.operationCipher(activity, write)
        } catch (_: KeyPermanentlyInvalidatedException) {
            return finish(null, invalidated(verb))
        } catch (_: UnrecoverableKeyException) {
            // As VaultKeyWrap.invalidated reads it, so the sentence agrees with the recovery panel.
            return finish(null, invalidated(verb))
        } catch (_: Exception) {
            return finish(null, "Biometric authorization is unavailable, so nothing was $verb.")
        }
        if (step !is KeyStep.Ready) return finish(null, "The vault file on this phone has no key, so nothing was $verb.")
        val signal = CancellationSignal().also { cancel = it }
        try {
            authenticateVault(activity, prompt, detail, step.cipher, signal) { authenticated ->
                if (cancel === signal) cancel = null
                if (authenticated == null) return@authenticateVault finish(null, "Not unlocked, so nothing was $verb.")
                VaultStore.run(activity, step, authenticated, op) { outcome ->
                    when (outcome) {
                        is Outcome.Done -> finish(outcome.value, null)
                        is Outcome.Failed -> finish(null, stopped(outcome.failure, verb))
                    }
                }
            }
        } catch (_: Exception) {
            cancel = null
            finish(null, "Biometric authorization is unavailable, so nothing was $verb.")
        }
    }

    /**
     * Moves the earlier vault's entries: one prompt reads each, then one operation writes them all into the vault
     * file. The old copies are deleted by that operation, and only after the file and its index are written. A
     * cancel anywhere, the tab locking or the screen closing stops the move with nothing deleted and the values
     * read so far dropped.
     */
    fun moveLegacy(done: (String) -> Unit) {
        val legacy = PhoneVault(activity)
        val entries = legacy.entries()
        val records = ArrayList<LegacyRecord>()
        val finish = { sentence: String -> busy = false; done(sentence) }
        busy = true

        fun write() {
            if (records.isEmpty()) return finish("No saved entry could be read, so nothing was moved.")
            val batch = records.toList()
            records.clear()
            val labels = batch.map { it.app }.distinct().associateWith(::appLabel)
            busy = false
            operate("Save to phone vault", "${batch.size} saved ${entriesWord(batch.size)}", "moved", write = true,
                op = { db -> VaultMigration.migrate(db, batch) { labels[it] } }) { _, stop ->
                if (stop != null) return@operate done(stop)
                val left = PhoneVault(activity).entries().size
                // An entry that could not be read, or one whose old copy was kept because the index did not
                // commit, is still in the earlier vault, and a later move finishes it.
                done(if (left == 0) "Every saved entry is in the new vault." else "$left saved ${entriesWord(left)} stayed in the earlier vault and can be moved again.")
            }
        }

        fun next(index: Int) {
            if (closed || activity.isFinishing || activity.isDestroyed) {
                records.clear()
                busy = false
                return done("The screen closed, so nothing was moved.")
            }
            if (index == entries.size) return write()
            val entry = entries[index]
            val cipher = try {
                legacy.decryptOperation(entry)
            } catch (_: KeyPermanentlyInvalidatedException) {
                // Every earlier entry was under this one key, so none of them can be read again. They stay.
                records.clear()
                VaultStore.markLegacyLost(activity)
                return finish("A new fingerprint enrollment locked the earlier vault's entries on this phone, so they cannot be moved. They stay where they were.")
            } catch (_: Exception) {
                // This entry cannot be read; it stays where it is and the rest move.
                return next(index + 1)
            }
            val signal = CancellationSignal().also { cancel = it }
            try {
                authenticateVault(activity, "Move saved entry ${index + 1} of ${entries.size}", "${entry.app}  ${entry.masked}",
                    cipher, signal) { authenticated ->
                    if (cancel === signal) cancel = null
                    if (authenticated == null) {
                        records.clear()
                        return@authenticateVault finish("Not unlocked, so nothing was moved.")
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
                cancel = null
                records.clear()
                finish("Biometric authorization is unavailable, so nothing was moved.")
            }
        }

        next(0)
    }

    /**
     * Runs next once the prompt that just succeeded has closed. The system prompt is its own window, so the screen
     * has its window focus back only when the prompt is gone; next runs once it has, and at least
     * PromptGap.MIN_MS after the success, or after PromptGap.MAX_MS whatever the focus. Closed operations, or a
     * screen that is finishing or gone, run next at once, which stops the move there and drops what it read.
     */
    fun afterPromptCloses(next: () -> Unit) {
        val succeeded = SystemClock.uptimeMillis()
        val check = object : Runnable {
            override fun run() {
                val since = SystemClock.uptimeMillis() - succeeded
                if (closed || activity.isFinishing || activity.isDestroyed || PromptGap.ready(activity.hasWindowFocus(), since)) next()
                else main.postDelayed(this, PromptGap.POLL_MS)
            }
        }
        main.postDelayed(check, PromptGap.POLL_MS)
    }

    private fun appLabel(pkg: String): String? = runCatching {
        val pm = activity.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    }.getOrNull()?.takeIf { it.isNotBlank() && it != pkg }

    private fun invalidated(verb: String): String =
        "A new fingerprint enrollment locked the vault on this phone, so nothing was $verb. You can start a new vault on this screen."

    private fun stopped(failure: VaultFailure, verb: String): String = when (failure) {
        VaultFailure.KeyRace -> "The vault changed while this was saving, so nothing was $verb. Try again."
        VaultFailure.Unreadable -> "The vault file could not be opened, so nothing was $verb."
        VaultFailure.OpError -> "Nothing was $verb."
    }

    companion object {
        fun entriesWord(count: Int): String = if (count == 1) "entry" else "entries"
    }
}
