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
import com.fullselfbrowsing.phone.vault.NoScreenLockException
import com.fullselfbrowsing.phone.vault.OpResult
import com.fullselfbrowsing.phone.vault.Outcome
import com.fullselfbrowsing.phone.vault.PhoneVault
import com.fullselfbrowsing.phone.vault.PromptGap
import com.fullselfbrowsing.phone.vault.VaultFailure
import com.fullselfbrowsing.phone.vault.VaultKeyLostException
import com.fullselfbrowsing.phone.vault.VaultLock
import com.fullselfbrowsing.phone.vault.VaultMigration
import com.fullselfbrowsing.phone.vault.VaultRewrap
import com.fullselfbrowsing.phone.vault.VaultStore
import com.fullselfbrowsing.phone.vault.authenticateVault
import com.fullselfbrowsing.phone.vault.VaultEntry
import java.security.UnrecoverableKeyException
import java.util.Collections
import java.util.concurrent.Executors
import javax.crypto.Cipher

/**
 * The Vault tab's operations on the vault file, moved here from VaultActivity's settings mode; VaultActivity itself
 * was removed on 2026-12-16 (quick task 261216-pn6). On an updated vault (version 2, under the unlocked-device key)
 * they open no prompt: the tab's PIN or fingerprint unlock was the door.
 * On a vault not yet updated (version 1) each still opens one biometric prompt, until the owner runs updateKey, the
 * one-time update behind one prompt. One instance lives while the tab is unlocked: close() runs when the tab locks or
 * leaves the screen, cancels the prompt in flight, and keeps any further prompt or operation from starting, so a move
 * or a save started while unlocked stops there. A lock stops them as soon as it moves the lock generation, before
 * close() can run (stale).
 */
internal class VaultScreenOps(private val activity: ComponentActivity, private val openedIn: Int) {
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
     * True once nothing more may start or finish here: close() ran, or the tab locked after these operations opened
     * at lock generation [openedIn] (review 2 WR-03). Every lock that cancels a prompt comes from the activity's
     * onStop or a screen-off, and moves VaultLock.generation at once; close() runs only at the first recomposition
     * after ON_START, since Compose does not recompose a stopped activity. A prompt's answer that arrives in between,
     * a cancel, a dismissal or a success, reads the generation, as FingerprintUnlock and the reveal path do.
     */
    private fun stale(): Boolean = closed || VaultLock.generation != openedIn

    /**
     * One vault operation: the cipher (a first write wraps a new key), then the operation on the vault thread. On an
     * updated vault the cipher needs no prompt, so none opens (unprompted). On a vault not yet updated one prompt
     * releases it first (prompted), as before the update. done gets the value, or a sentence saying why nothing was
     * changed. The cipher is made off the main thread, since it reads the prefs and the file and asks the Keystore,
     * and the operation or its prompt starts on the main thread only while these operations are still open. A second
     * operation asked for while one is in flight is refused, so close() always reaches the one prompt that is open,
     * and a success that lands after the tab locked runs nothing.
     */
    fun <T : Any> operate(
        prompt: String,
        detail: String,
        verb: String,
        write: Boolean,
        op: (KeePassDatabase) -> OpResult<T>,
        done: (T?, String?) -> Unit,
    ) {
        if (stale()) return done(null, closedSentence(verb))
        // Two taps in one frame: the first owns the operation, and its prompt's cancel signal, on a vault not yet
        // updated, stays the one close() cancels.
        if (busy) return done(null, "Another vault operation is still running, so nothing was $verb.")
        val finish = { value: T?, stop: String? -> busy = false; done(value, stop) }
        busy = true
        offMain {
            val prepared = try {
                Result.success(VaultStore.operationCipher(activity, write, allowPrompt = true))
            } catch (error: Exception) {
                Result.failure(error)
            }
            onMain {
                val step = prepared.getOrNull()
                // An updated vault opens no prompt, so there is no gap after the last one to wait for.
                if (step is KeyStep.Ready && !step.prompt) unprompted(step, verb, op, finish)
                // Any tab prompt that closed just now, this one's own or the fingerprint switch's, gets its gap.
                else whenGapAllows(promptClosedAt) { prompted(prompt, detail, verb, prepared, op, finish) }
            }
        }
    }

    /**
     * The second half of operate over an updated vault, on the main thread: no prompt; the operation runs on the
     * vault thread with the cipher the unlocked-device key gave. A tab that locked while the cipher was made, or a
     * screen that closed, runs nothing.
     */
    private fun <T : Any> unprompted(
        step: KeyStep.Ready,
        verb: String,
        op: (KeePassDatabase) -> OpResult<T>,
        finish: (T?, String?) -> Unit,
    ) {
        if (stale() || activity.isFinishing || activity.isDestroyed) return finish(null, closedSentence(verb))
        VaultStore.run(activity, step, step.cipher, op) { outcome ->
            when (outcome) {
                is Outcome.Done -> finish(outcome.value, null)
                is Outcome.Failed -> finish(null, stopped(outcome.failure, verb))
            }
        }
    }

    /**
     * The second half of operate on a vault not yet updated, on the main thread: the prompt over the prepared cipher,
     * then the operation. A refused or blocked key step, or one that failed, says why and opens no prompt.
     */
    private fun <T : Any> prompted(
        prompt: String,
        detail: String,
        verb: String,
        prepared: Result<KeyStep>,
        op: (KeePassDatabase) -> OpResult<T>,
        finish: (T?, String?) -> Unit,
    ) {
        val step = prepared.getOrElse { error ->
            return finish(null, when (error) {
                is KeyPermanentlyInvalidatedException -> invalidated(verb)
                // As VaultKeyWrap.invalidated(prefs) reads it, so the sentence agrees with the recovery panel.
                is UnrecoverableKeyException -> invalidated(verb)
                // The version-1 key is gone, as after a removed screen lock (review 2 WR-01).
                is VaultKeyLostException -> invalidated(verb)
                else -> "Biometric authorization is unavailable, so nothing was $verb."
            })
        }
        // The tab locked while the cipher was made: no prompt opens.
        if (stale() || activity.isFinishing || activity.isDestroyed) return finish(null, closedSentence(verb))
        when (step) {
            KeyStep.Refused -> return finish(null, stopped(VaultFailure.NoKey, verb))
            is KeyStep.Blocked -> return finish(null, stopped(step.failure, verb))
            is KeyStep.Ready -> Unit
        }
        val signal = CancellationSignal().also { cancel = it }
        val shown = VaultSurface.promptOpened()
        try {
            authenticateVault(activity, prompt, detail, step.cipher, signal) { authenticated ->
                shown()
                promptClosedAt = SystemClock.uptimeMillis()
                if (cancel === signal) cancel = null
                // The tab locked, even with the activity stopped and close() not yet run: a success already queued reads
                // and writes nothing, and a prompt the lock cancelled says the screen closed, not that it was
                // dismissed (review IN-09, review 2 WR-03).
                if (stale()) return@authenticateVault finish(null, closedSentence(verb))
                if (authenticated == null) return@authenticateVault finish(null, "Not unlocked, so nothing was $verb.")
                VaultStore.run(activity, step, authenticated, op) { outcome ->
                    when (outcome) {
                        is Outcome.Done -> finish(outcome.value, null)
                        is Outcome.Failed -> finish(null, stopped(outcome.failure, verb))
                    }
                }
            }
        } catch (_: Exception) {
            shown()
            cancel = null
            finish(null, "Biometric authorization is unavailable, so nothing was $verb.")
        }
    }

    /**
     * The one-time update of a vault not yet updated (D-04): one prompt over the version-1 key, then
     * VaultStore.updateKey wraps the vault key again under the unlocked-device key, on the vault thread. Built like
     * operate: refused while closed or busy, the cipher made off the main thread, the prompt opened after the gap and
     * only while these operations are still open, and a success that lands after the tab locked updates nothing. done
     * gets the sentence the tab shows.
     */
    fun updateKey(done: (String) -> Unit) {
        if (stale()) return done(closedSentence("updated"))
        if (busy) return done("Another vault operation is still running, so nothing was updated.")
        val finish = { sentence: String -> busy = false; done(sentence) }
        busy = true
        offMain {
            val prepared = try {
                Result.success(VaultStore.updateCipher(activity))
            } catch (error: Exception) {
                Result.failure(error)
            }
            // The tab's own fingerprint unlock may have closed just now: the update's prompt waits for its gap.
            onMain { whenGapAllows(promptClosedAt) { promptUpdate(prepared, finish) } }
        }
    }

    /** The second half of updateKey, on the main thread: the update's one prompt, then the update itself. */
    private fun promptUpdate(prepared: Result<Cipher?>, finish: (String) -> Unit) {
        val cipher = prepared.getOrElse { error ->
            return finish(when (error) {
                is KeyPermanentlyInvalidatedException -> invalidated("updated")
                // As VaultKeyWrap.invalidated(prefs) reads it, so the sentence agrees with the recovery panel.
                is UnrecoverableKeyException -> invalidated("updated")
                // The version-1 key is gone, as after a removed screen lock: no update can run (review 2 WR-01).
                is VaultKeyLostException -> invalidated("updated")
                is NoScreenLockException -> VaultCopy.NO_SCREEN_LOCK
                // A missing version-1 key, or any other Keystore refusal: nothing was written.
                else -> VaultCopy.updateResult(VaultRewrap.Result.Failed)
            })
        } ?: return finish(VaultCopy.updateResult(VaultRewrap.Result.NotPending))
        // The tab locked while the cipher was made: no prompt opens.
        if (stale() || activity.isFinishing || activity.isDestroyed) return finish(closedSentence("updated"))
        val signal = CancellationSignal().also { cancel = it }
        val shown = VaultSurface.promptOpened()
        try {
            authenticateVault(activity, VaultCopy.UPDATE_TITLE, VaultCopy.CARD_TITLE, cipher, signal) { authenticated ->
                shown()
                promptClosedAt = SystemClock.uptimeMillis()
                if (cancel === signal) cancel = null
                // The tab locked, even with the activity stopped and close() not yet run: a success already queued
                // updates nothing, and a prompt the lock cancelled leaves no offer of the update on the Locked tab
                // (review IN-09, review 2 WR-03).
                if (stale()) return@authenticateVault finish(closedSentence("updated"))
                if (authenticated == null) return@authenticateVault finish(VaultCopy.UPDATE_CANCELLED)
                VaultStore.updateKey(activity, authenticated) { result -> finish(VaultCopy.updateResult(result)) }
            }
        } catch (_: Exception) {
            shown()
            cancel = null
            finish("Biometric authorization is unavailable, so nothing was updated.")
        }
    }

    /**
     * Moves the earlier vault's entries: one prompt reads each, then one operation writes them all into the vault
     * file, which on a vault not yet updated asks once more. The old copies are deleted by that operation, and only
     * after the file and its index are written. Once it ends, the earlier key is swept if nothing needs it now. A
     * cancel anywhere, the tab locking or the screen closing stops the move with nothing deleted and the values
     * read so far dropped. The prefs, the Keystore and the package manager are asked off the main thread; only the
     * prompts run on it.
     */
    fun moveLegacy(done: (String) -> Unit) {
        if (stale()) return done(closedSentence("moved"))
        if (busy) return done("Another vault operation is still running, so nothing was moved.")
        busy = true
        LegacyMove(done).start()
    }

    /** One run of moveLegacy. Its fields are read on the main thread, after the work that set them posted back. */
    private inner class LegacyMove(private val done: (String) -> Unit) {
        // Added to off the main thread, read on it once that work has posted back.
        private val records = Collections.synchronizedList(ArrayList<LegacyRecord>())
        private var legacy: PhoneVault? = null
        private var entries: List<VaultEntry> = emptyList()

        private fun finish(sentence: String) {
            busy = false
            // No readable earlier entry may be left now, so fsb.phone.vault.aes may be needed by nothing (A-01).
            VaultStore.sweepOldKey(activity)
            done(sentence)
        }

        private fun gone(): Boolean = stale() || activity.isFinishing || activity.isDestroyed

        fun start() {
            offMain {
                // Nothing here may throw on the worker: a failed read moves nothing and still posts back.
                legacy = runCatching { PhoneVault(activity) }.getOrNull()
                entries = legacy?.let { vault -> runCatching { vault.entries() }.getOrNull() }.orEmpty()
                onMain { next(0) }
            }
        }

        private fun next(index: Int) {
            if (gone()) {
                records.clear()
                return finish("The screen closed, so nothing was moved.")
            }
            // A reader that could not be made read no entries, so this only guards the type.
            val vault = legacy ?: return write()
            if (index == entries.size) return write()
            val entry = entries[index]
            offMain {
                val cipher = try {
                    Result.success(vault.decryptOperation(entry))
                } catch (error: Exception) {
                    // Every earlier entry was under this one key, so none of them can be read again. They stay.
                    if (error is KeyPermanentlyInvalidatedException) runCatching { VaultStore.markLegacyLost(activity) }
                    Result.failure(error)
                }
                onMain { whenGapAllows(promptClosedAt) { promptFor(vault, index, entry, cipher) } }
            }
        }

        private fun promptFor(vault: PhoneVault, index: Int, entry: VaultEntry, prepared: Result<Cipher>) {
            if (gone()) {
                records.clear()
                return finish("The screen closed, so nothing was moved.")
            }
            val cipher = prepared.getOrElse { error ->
                if (error is KeyPermanentlyInvalidatedException) {
                    records.clear()
                    return finish("A new fingerprint enrollment locked the earlier vault's entries on this phone, so they cannot be moved. They stay where they were.")
                }
                // This entry cannot be read; it stays where it is and the rest move.
                return next(index + 1)
            }
            val signal = CancellationSignal().also { cancel = it }
            val shown = VaultSurface.promptOpened()
            try {
                authenticateVault(activity, "Move saved entry ${index + 1} of ${entries.size}", "${entry.app}  ${entry.masked}",
                    cipher, signal) { authenticated ->
                    shown()
                    promptClosedAt = SystemClock.uptimeMillis()
                    if (cancel === signal) cancel = null
                    if (authenticated == null) {
                        records.clear()
                        return@authenticateVault finish("Not unlocked, so nothing was moved.")
                    }
                    // A success already queued when the tab locked decrypts nothing.
                    if (gone()) {
                        records.clear()
                        return@authenticateVault finish("The screen closed, so nothing was moved.")
                    }
                    offMain {
                        runCatching {
                            vault.use(entry, authenticated) { username, value ->
                                records += LegacyRecord(entry.id, entry.app, entry.kind, username, value)
                                true
                            }
                        }
                        // The next prompt, or the write's, starts only once this one has closed.
                        onMain { afterPromptCloses { next(index + 1) } }
                    }
                }
            } catch (_: Exception) {
                shown()
                cancel = null
                records.clear()
                finish("Biometric authorization is unavailable, so nothing was moved.")
            }
        }

        private fun write() {
            if (records.isEmpty()) return finish("No saved entry could be read, so nothing was moved.")
            val batch = records.toList()
            records.clear()
            offMain {
                val labels = batch.map { it.app }.distinct().associateWith(::appLabel)
                onMain {
                    busy = false
                    operate("Save to phone vault", "${batch.size} saved ${entriesWord(batch.size)}", "moved", write = true,
                        op = { db -> VaultMigration.migrate(db, batch) { labels[it] } }) { _, stop ->
                        if (stop != null) return@operate done(stop)
                        busy = true
                        offMain {
                            val left = runCatching { PhoneVault(activity).entries().size }.getOrDefault(0)
                            onMain {
                                // An entry that could not be read, or one whose old copy was kept because the index did
                                // not commit, is still in the earlier vault, and a later move finishes it.
                                finish(if (left == 0) "Every saved entry is in the new vault." else "$left saved ${entriesWord(left)} stayed in the earlier vault and can be moved again.")
                            }
                        }
                    }
                }
            }
        }
    }

    /**
     * Runs next once the prompt that just succeeded has closed. The system prompt is its own window, so the screen
     * has its window focus back only when the prompt is gone; next runs once it has, and at least
     * PromptGap.MIN_MS after the success, or after PromptGap.MAX_MS whatever the focus. Closed operations, or a
     * screen that is finishing or gone, run next at once, which stops the move there and drops what it read.
     */
    fun afterPromptCloses(next: () -> Unit) {
        val succeeded = SystemClock.uptimeMillis()
        main.postDelayed({ whenGapAllows(succeeded) { next() } }, PromptGap.POLL_MS)
    }

    /**
     * Runs next now, or once PromptGap allows a prompt after one that closed at [closedAt] (uptime ms), polled on the
     * main thread. Closed operations, or a screen that is finishing or gone, run next at once, and next stops there.
     */
    private fun whenGapAllows(closedAt: Long, next: () -> Unit) {
        val check = object : Runnable {
            override fun run() {
                val since = SystemClock.uptimeMillis() - closedAt
                if (stale() || activity.isFinishing || activity.isDestroyed || PromptGap.ready(activity.hasWindowFocus(), since)) next()
                else main.postDelayed(this, PromptGap.POLL_MS)
            }
        }
        check.run()
    }

    /**
     * Holds busy for a prompt the tab opens itself, the fingerprint switch's, so no operation prompt starts beside
     * it. False while closed or while another prompt or operation is in flight. release() gives it back.
     */
    fun claim(): Boolean {
        if (stale() || busy) return false
        busy = true
        return true
    }

    fun release() {
        busy = false
    }

    /** Keystore, prefs and package-manager work, on the one fsb-vault-screen thread, in the order asked. */
    private fun offMain(work: () -> Unit) {
        worker.execute(work)
    }

    /** Back on the main thread, where the prompts and the screen's state live. */
    private fun onMain(work: () -> Unit) {
        main.post(work)
    }

    private fun closedSentence(verb: String): String = "The screen closed, so nothing was $verb."

    private fun appLabel(pkg: String): String? = runCatching {
        val pm = activity.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    }.getOrNull()?.takeIf { it.isNotBlank() && it != pkg }

    private fun invalidated(verb: String): String =
        "A new fingerprint enrollment or a removed screen lock locked the vault on this phone, so nothing was $verb. " +
            "You can start a new vault on this screen."

    private fun stopped(failure: VaultFailure, verb: String): String = when (failure) {
        VaultFailure.KeyRace -> "The vault changed while this was saving, so nothing was $verb. Try again."
        VaultFailure.Unreadable -> "The vault file could not be opened, so nothing was $verb."
        VaultFailure.OpError -> "Nothing was $verb."
        VaultFailure.NoKey -> "The vault file on this phone has no key, so nothing was $verb."
        VaultFailure.UpdatePending -> "The vault needs its one-time update first, so nothing was $verb."
        VaultFailure.NoScreenLock -> "This phone has no screen lock, so nothing was $verb. ${VaultCopy.NO_SCREEN_LOCK}"
        VaultFailure.DeviceLocked -> "The phone was locked, so nothing was $verb."
        VaultFailure.KeyLost ->
            "The vault's key is no longer on this phone, so nothing was $verb. You can start a new vault on this screen."
        VaultFailure.KeyRefused -> "This phone refused the vault's key, so nothing was $verb."
        VaultFailure.UnknownVersion -> "This version of FSB cannot read the vault on this phone, so nothing was $verb."
    }

    companion object {
        /**
         * When the last of the tab's biometric prompts closed, in uptime ms: the operations', the move's, the
         * update's, and the tab key's (VaultTab's tabKeyPrompt). The next prompt of any of them waits for PromptGap
         * after it.
         */
        @Volatile var promptClosedAt = 0L

        private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "fsb-vault-screen").apply { isDaemon = true } }

        fun entriesWord(count: Int): String = if (count == 1) "entry" else "entries"
    }
}
