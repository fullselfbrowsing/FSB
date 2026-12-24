package com.fullselfbrowsing.phone.update

import java.io.File

/** What the Updates page shows. */
internal data class UpdateStatus(
    /** The version to go to, or null when this one is the newest known. */
    val release: Release? = null,
    val step: Step = Step.None,
    /** Of the download, 0 to 100. */
    val percent: Int = 0,
    /** [release] is on the phone. */
    val ready: Boolean = false,
    /** GitHub was asked and answered. */
    val checked: Boolean = false,
    val problem: Problem? = null,
) {
    enum class Step { None, Checking, Downloading, Installing }

    /** Why the last thing asked for did not happen. */
    enum class Problem { Offline, NoRoom, Wrong, AgentAtWork, Failed }
}

/**
 * Looks for a newer version of FSB and brings it to the phone (quick task 261223-uld). It installs nothing itself: a
 * file it returns has been through [UpdateCheck], and [Updates] hands it to Android.
 *
 * Each call may wait for the network for minutes, so [Updates] runs them one at a time on a thread of its own.
 */
internal class Updater(
    private val installed: Signed,
    private val store: UpdateStore,
    private val feed: (stopped: () -> Boolean) -> String?,
    private val download: UpdateDownload,
    private val archive: (File) -> Signed?,
    private val show: ((UpdateStatus) -> UpdateStatus) -> Unit,
) {
    /** The newest release GitHub named, when it is newer than this app. */
    fun known(): Release? = store.release?.takeIf { it.code > installed.code }

    /** That release's APK, when all of it is on the phone. */
    fun ready(): File? = known()?.let(download::kept)

    /** What the page shows while nothing is under way. A version this phone could not take says so until it is tried again. */
    fun rest(): UpdateStatus = UpdateStatus(known(), ready = ready() != null, checked = store.checked,
        problem = if (known() != null && store.failed == known()?.code) UpdateStatus.Problem.Failed else null)

    /** Asks GitHub. False when it could not be asked, and then what was known stays known. */
    fun look(stopped: () -> Boolean = { false }): Boolean {
        show { it.copy(step = UpdateStatus.Step.Checking, problem = null) }
        // A list that names no version of the app reads as no answer: there is always the release this app came from.
        val newest = feed(stopped)?.let(ReleaseFeed::newest)
        if (newest != null) {
            store.release = newest
            store.checked = true
        }
        show { if (newest == null && !stopped()) rest().copy(problem = UpdateStatus.Problem.Offline) else rest() }
        return newest != null
    }

    /**
     * For the owner's tap on Install. What was known may be days old, or taken back since, so GitHub is asked again first.
     * With no answer, a version that is on the phone already is still good.
     */
    fun bringNewest(): File? = if (look() || ready() != null) bring() else null

    /** Brings the known release, or null with the reason on the page. */
    fun bring(stopped: () -> Boolean = { false }): File? {
        val release = known() ?: return null
        if (ready() == null) show { it.copy(release = release, step = UpdateStatus.Step.Downloading, percent = 0, problem = null) }
        var percent = 0
        val brought = download.bring(release, stopped) { got ->
            val now = (got * 100 / release.size).toInt()
            if (now != percent) {
                percent = now
                show { it.copy(percent = now) }
            }
        }
        val problem = when (brought) {
            is Brought.Whole -> return take(brought.apk, release)
            Brought.Wrong -> UpdateStatus.Problem.Wrong
            Brought.Offline -> UpdateStatus.Problem.Offline
            Brought.NoRoom -> UpdateStatus.Problem.NoRoom
            Brought.Stopped -> null
        }
        show { rest().copy(problem = problem) }
        return null
    }

    /**
     * The APK that waited here for the phone to be out of use, perhaps for days, read again. Nothing is brought in its
     * place, since the phone may be on mobile data by now: the next daily look does that.
     */
    fun waiting(): File? {
        val release = known() ?: return null
        return download.sound(release)?.let { take(it, release) }
    }

    /** [apk] when it may be installed over this app, or null with the reason on the page. */
    private fun take(apk: File, release: Release): File? {
        val inside = archive(apk)
        val problem = when {
            UpdateCheck.fits(installed, inside, release) -> null
            // Byte for byte the release's file, so only reading it went wrong. It stays for another try.
            inside == null && release.sha256 != null -> UpdateStatus.Problem.Failed
            else -> {
                // Another try would bring the same.
                download.clear()
                store.failed = release.code
                UpdateStatus.Problem.Wrong
            }
        }
        show { if (problem == null) rest() else rest().copy(problem = problem) }
        return apk.takeIf { problem == null }
    }

    /** This app was replaced, by an update or by hand: what it brought is not needed any more. */
    fun settle() {
        if (ready() == null) download.clear(known())
    }
}
