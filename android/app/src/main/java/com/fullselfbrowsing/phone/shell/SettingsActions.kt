package com.fullselfbrowsing.phone.shell

import android.content.Context
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.bridge.PendingPair
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.record.PackageMemory
import com.fullselfbrowsing.phone.record.RecordingStore
import com.fullselfbrowsing.phone.record.SessionJournal
import com.fullselfbrowsing.phone.record.UsageMeter
import java.io.File

/**
 * The Settings tab's four actions, each run at once after its confirm. With FSB on in Accessibility, each goes
 * through the running service, which owns the socket, the session in progress and the stores. With FSB off, the
 * service is not there to own anything, and each works on the files directly.
 *
 * None of them turns FSB off in Accessibility, and each touches only what it names: Unpair never deletes the vault,
 * the recordings, app memory or usage.
 */
internal object SettingsActions {
    /** Runs Unpair's file work off the main thread. Tests run it in place. */
    @Volatile internal var offMain: (Runnable) -> Unit = { work -> Thread(work, "fsb-unpair").start() }

    /**
     * Unpair this phone, called on the main thread. Strips only the stored secret and deletes a pending pair; the
     * device id and the rest of the binding's record stay. With the service running, it also closes the socket,
     * keeping the bridge for the next pairing, and ends the open session as partial. Either way the files are
     * written off the main thread (review B-IN-11), and once the secret is gone the control panel returns to Overview
     * through [HandsetState.unpairs] (D-02).
     */
    fun unpair(context: Context) {
        val service = PhoneAccessibilityService.active
        if (service != null) {
            service.unpair()
            return
        }
        val files = context.filesDir
        offMain(Runnable {
            // A secret that cannot be stripped from its file goes with the file: no binding outlives an Unpair.
            if (runCatching { KillSwitch.revoke(files) }.isFailure) File(files, KillSwitch.SESSION_FILE).delete()
            File(files, PendingPair.FILE).delete()
            HandsetState.unpaired()
        })
    }

    /**
     * Delete all recordings, off the main thread: every saved session row and recording. Returns the larger of the
     * rows and the recordings removed, so a recording with no row still counts, or -1 when the journal could not be
     * written. The rows go first, and a recording whose row the write could not remove stays with it. A session
     * being recorded right now goes on and is saved when it ends.
     */
    fun deleteAllRecordings(context: Context): Int {
        PhoneAccessibilityService.active?.let { return it.deleteAllSessions() }
        val journal = SessionJournal(File(context.filesDir, SessionJournal.FILE))
        val rows = journal.deleteAll()
        val recordings = RecordingStore(File(context.filesDir, RecordingStore.DIRECTORY)).deleteAll(journal.ids())
        return if (rows < 0) rows else maxOf(rows, recordings)
    }

    /** Clear app memory, off the main thread: only what memory keeps of each app, its file and the file's temporary copy. */
    fun clearAppMemory(context: Context) {
        val service = PhoneAccessibilityService.active
        if (service != null) {
            service.clearMemory()
            return
        }
        PackageMemory(File(context.filesDir, PackageMemory.FILE)).clear()
    }

    /**
     * Reset usage metrics, off the main thread: installing the meter reads its store. Only the usage counts go; the
     * "Price as" model stays. The meter is the process's one, so this is the same with the service on or off.
     */
    fun resetUsage(context: Context) {
        UsageMeter.install(context).reset()
    }
}
