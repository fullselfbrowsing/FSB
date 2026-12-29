package com.fullselfbrowsing.phone.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.shell.ConsentActivity
import com.fullselfbrowsing.phone.shell.PhoneSettings
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

/**
 * FSB updating itself, put together for Android (quick task 261223-uld). Once a day, on Wi-Fi, it asks GitHub for a newer
 * release, brings its APK and has Android install it while the phone is out of use. The Updates page in Settings shows
 * where that stands, and does the same on a tap.
 *
 * Only a copy signed with the owner's release key does any of this. Everything runs one at a time on one thread, so a
 * tap and a job never bring or install at once.
 */
internal object Updates {
    /** One run for a job, which Android may stop. */
    class Run {
        private val stopped = AtomicBoolean()
        val over: Boolean get() = stopped.get()

        fun stop() {
            stopped.set(true)
            // Only its own call: another run's, or the owner's, goes on.
            if (current === this) {
                feed.cancel()
                download?.cancel()
            }
        }
    }

    private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "fsb-update").apply { isDaemon = true } }
    private val feed = ReleaseFeed()
    @Volatile private var download: UpdateDownload? = null
    @Volatile private var current: Run? = null

    /** The session Android was last asked to install: 0 when this process asked for none, -1 once that one was let go. */
    @Volatile private var handed = 0

    /** The session whose question the owner has in front of them. A no to it is theirs, and not Android's. */
    @Volatile private var asked = 0

    /** Made on [worker] and used only there. Null for a build that takes no release. */
    private var made: Updater? = null

    private val here = MutableStateFlow(false)
    private val shown = MutableStateFlow(UpdateStatus())

    /** Whether this copy of FSB updates itself: it is signed with the release key. Known a moment after the process starts. */
    val offered: StateFlow<Boolean> = here
    val status: StateFlow<UpdateStatus> = shown

    /** The process started: the page's first words, and the jobs, which Android forgets when the phone restarts. */
    fun start(app: Context) = run(app) { updater ->
        shown.value = updater.rest()
        here.value = true
        follow(app, updater)
    }

    /** The owner's switch may have changed. */
    fun follow(app: Context) = run(app) { follow(app, it) }

    /** Check now. */
    fun check(app: Context) = run(app) { it.look() }

    /** Install, on the owner's tap: it brings the APK first when it is not here, on any network. */
    fun install(app: Context) = run(app) { updater ->
        if (agentAtWork()) return@run refuse(UpdateStatus.Problem.AgentAtWork)
        UpdateStore.of(app).failed = 0L
        val apk = updater.bringNewest() ?: return@run
        // The download may have taken minutes.
        if (!hand(app, updater, apk, byOwner = true) { !agentAtWork() }) refuse(UpdateStatus.Problem.AgentAtWork)
    }

    /** One of [UpdateJob]'s two. [done] is told whether to run it again later. */
    fun job(app: Context, idle: Boolean, run: Run, done: (again: Boolean) -> Unit) = worker.execute {
        current = run
        var again = false
        attempt(app) { updater ->
            if (run.over) Unit else if (idle) again = quietly(app, updater, run) else {
                daily(app, updater, run)
                // The owner asked for none of this, so what went wrong is not theirs to read later.
                shown.value = updater.rest()
            }
        }
        current = null
        done(again)
    }

    /** This app was replaced by another version of itself. [done] is called when what that leaves is settled. */
    fun replaced(app: Context, done: () -> Unit) = worker.execute {
        runCatching {
            updater(app)?.let { updater ->
                val store = UpdateStore.of(app)
                val byItself = store.installing == BuildConfig.VERSION_CODE.toLong()
                store.installing = 0L
                updater.settle()
                shown.value = updater.rest()
                UpdateNotifier.cancel(app)
                if (byItself) UpdateNotifier.updated(app, BuildConfig.VERSION_NAME)
            }
        }
        done()
    }

    /**
     * Android's answer to an install. [question] is the screen it wants to show: only the owner's own tap opens it, and only
     * while FSB is still in front of them. Otherwise nothing opens by itself, and a notification says a version is ready.
     */
    fun answered(app: Context, status: Int, session: Int, byOwner: Boolean, question: Intent?) {
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && byOwner && question != null && ConsentActivity.showing) {
            // Android has the question now. Left unanswered, a new tap on Install asks it again.
            asked = session
            run(app) { shown.value = it.rest() }
            runCatching { app.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            return
        }
        if (status == PackageInstaller.STATUS_SUCCESS) return
        run(app) { updater ->
            // Letting go of an older session is answered too, and says nothing about this one.
            if (handed != 0 && session != handed) return@run
            val store = UpdateStore.of(app)
            val code = store.installing
            store.installing = 0L
            when {
                status == PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    handed = -1
                    UpdateInstaller.letGo(app, session)
                    store.needsTap = code
                    shown.value = updater.rest()
                    // A tap on Install is answered, also for a version the owner was told of before.
                    if (byOwner) store.told = 0L
                    tell(app, updater)
                }
                // The owner said no to Android's question. Play Protect's no has the same status, and no question before it.
                status == PackageInstaller.STATUS_FAILURE_ABORTED && session == asked -> shown.value = updater.rest()
                status == PackageInstaller.STATUS_FAILURE_STORAGE ->
                    shown.value = updater.rest().copy(problem = UpdateStatus.Problem.NoRoom)
                else -> {
                    if (code != 0L) store.failed = code
                    shown.value = updater.rest()
                    // It is not tried again by itself, so the owner hears of it. The page says what happened.
                    if (!byOwner) tell(app, updater)
                }
            }
        }
    }

    private fun follow(app: Context, updater: Updater) {
        if (!auto(app)) return UpdateJob.none(app)
        UpdateJob.daily(app)
        settle(app, updater)
    }

    private fun daily(app: Context, updater: Updater, run: Run) {
        if (!auto(app) || !updater.look(run::over)) return
        val release = updater.known()
        if (release == null) {
            // Nothing newer, or a release that was taken back: its APK goes too, and so does the word that it is ready.
            updater.settle()
            return UpdateNotifier.cancel(app)
        }
        if (UpdateStore.of(app).failed == release.code) return
        if (updater.bring(run::over) != null) settle(app, updater)
    }

    /** What to do with a version that is ready: tell the owner now, or have it installed once the phone is out of use. */
    private fun settle(app: Context, updater: Updater) {
        when (next(app, updater)) {
            Next.Stop -> Unit
            Next.Tell -> tell(app, updater)
            Next.Wait, Next.Install -> UpdateJob.idle(app)
        }
    }

    /** The phone is out of use. True to come back the next time it is. */
    private fun quietly(app: Context, updater: Updater, run: Run): Boolean {
        when (next(app, updater)) {
            Next.Stop -> Unit
            Next.Tell -> tell(app, updater)
            Next.Wait -> return true
            Next.Install -> {
                val apk = updater.waiting() ?: return false
                return !hand(app, updater, apk, byOwner = false) { !run.over && next(app, updater) == Next.Install }
            }
        }
        return false
    }

    private fun next(app: Context, updater: Updater): Next {
        val store = UpdateStore.of(app)
        val code = updater.known()?.code
        return UpdateRules.next(
            auto = auto(app),
            ready = updater.ready() != null,
            failed = store.failed == code,
            silent = UpdateRules.silent(Build.VERSION.SDK_INT, UpdateInstaller.allowed(app), needsTap = store.needsTap == code),
            agent = agentAtWork(),
            inFront = ConsentActivity.showing,
        )
    }

    /**
     * Gives [apk] to Android and has it installed. Android's copy takes some seconds, in which an agent or the owner may
     * come back, so [still] is asked last. False when it says no, and then nothing is installed.
     */
    private fun hand(app: Context, updater: Updater, apk: File, byOwner: Boolean, still: () -> Boolean): Boolean {
        val release = updater.known() ?: return true
        val store = UpdateStore.of(app)
        shown.update { it.copy(step = UpdateStatus.Step.Installing) }
        val session = UpdateInstaller.write(app, apk)
        if (session != null && !still()) {
            UpdateInstaller.letGo(app, session)
            shown.value = updater.rest()
            return false
        }
        if (session != null) {
            handed = session
            store.installing = release.code
            if (UpdateInstaller.commit(app, session, byOwner)) return true
            store.installing = 0L
        }
        shown.value = updater.rest().copy(problem = UpdateStatus.Problem.Failed)
        return true
    }

    /** One notification for each version. */
    private fun tell(app: Context, updater: Updater) {
        val release = updater.known() ?: return
        val store = UpdateStore.of(app)
        if (store.told == release.code) return
        store.told = release.code
        UpdateNotifier.ready(app, release.version)
    }

    private fun refuse(problem: UpdateStatus.Problem) = shown.update { it.copy(problem = problem) }

    private fun auto(app: Context) = PhoneSettings.read(app).autoUpdate

    private fun agentAtWork(): Boolean = PhoneAccessibilityService.active?.agentAtWork() == true

    /** Runs [work] after what is already under way. */
    private fun run(context: Context, work: (Updater) -> Unit) {
        val app = context.applicationContext ?: context
        worker.execute { attempt(app, work) }
    }

    /**
     * On [worker]. Nothing here may take FSB's process, and the service in it, down. Work that breaks, as on a storage
     * error, leaves no step standing on the page, which would keep its button off.
     */
    private fun attempt(app: Context, work: (Updater) -> Unit) {
        val updater = runCatching { updater(app) }.getOrNull() ?: return
        runCatching { work(updater) }.onFailure {
            runCatching {
                val rest = updater.rest()
                val begun = shown.value.step != UpdateStatus.Step.None && rest.release != null
                shown.value = if (begun) rest.copy(problem = UpdateStatus.Problem.Failed) else rest
            }
        }
    }

    private fun updater(app: Context): Updater? {
        made?.let { return it }
        val installed = UpdateCheck.installed(app)?.takeIf(UpdateCheck::updatesItself) ?: return null
        val bring = UpdateDownload(File(app.noBackupFilesDir, "update"))
        download = bring
        return Updater(installed, UpdateStore.of(app), feed::read, bring, { UpdateCheck.archive(app, it) }) { change -> shown.update(change) }
            .also { made = it }
    }
}
