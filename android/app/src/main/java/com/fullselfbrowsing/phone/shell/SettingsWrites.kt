package com.fullselfbrowsing.phone.shell

import android.content.Context
import com.fullselfbrowsing.phone.record.DebugLog
import com.fullselfbrowsing.phone.telemetry.TelemetryGate
import com.fullselfbrowsing.phone.update.Updates
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * How a Settings choice is saved (D-28). There is no Save bar and no "Saved" toast: a choice is written when it is
 * tapped, and the switch or the check is the feedback. The pages read the stores back through [phoneSettings] and
 * [appearance], whose listeners fire for every write, an agent's through its `settings` tool included, so an open
 * page shows that write at once too.
 *
 * Each write reads its store fresh, changes it and saves it under [lock]. A page never saves a copy it holds: a drag on
 * the pill writes its position, so a held copy could put an older value back (13-RESEARCH.md Pitfall 3). The agent's
 * `settings` tool ([AgentSettings]) also saves a whole store, from the service thread, and it reads and saves under the
 * same [lock], so neither side can put back an older value of a setting the other has just changed (review IN-01).
 *
 * The functions run on the caller's thread, so the JVM tests them with in-memory prefs. Pages call them off the main
 * thread through [settingsWrite]. Price as and Language are not here: Price as saves through `UsageMeter.savePriceAs`
 * (13-09), and Language calls `Languages.choose` on the main thread, last, since it makes the screen again (13-08).
 */
internal object SettingsWrites {
    /**
     * The one lock for a read-change-save of [PhoneSettings] or [PhoneAppearance]: these writes and [AgentSettings]'
     * take it. It is held for the read, the save and, in [phone], the three followers. The agent's write takes it while
     * the bridge's client lock may be held, so nothing done under it may wait for that lock.
     */
    internal val lock = Any()

    /**
     * The phone's own settings: read fresh, change, save, then the three followers, the first two in the order the Save bar's draft ran
     * them. A flipped reporting switch clears what was counted before it, and Debug mode turned off deletes its log
     * (D-24, D-37), here as well as in the service's listener, because the service may be off in Accessibility. A
     * follower that fails leaves the saved choice as it is.
     */
    fun phone(context: Context, change: (PhoneSettings) -> PhoneSettings) {
        synchronized(lock) {
            val next = change(PhoneSettings.read(context))
            next.save(context)
            runCatching { TelemetryGate.of(context).check() }
            runCatching { DebugLog.of(context).follow(next.debugMode) }
            runCatching { Updates.follow(context) }
        }
    }

    /** The app's appearance: read fresh, change, save. It has no followers. */
    fun look(context: Context, change: (PhoneAppearance) -> PhoneAppearance) {
        synchronized(lock) {
            change(PhoneAppearance.read(context)).save(context)
        }
    }
}

/**
 * Runs one Settings write off the main thread, and lets it finish whatever happens to the page that asked for it.
 * The write starts before the tap's frame ends, and a page that leaves at once cannot cancel it (13-RESEARCH.md
 * Pitfall 4). Price as, which goes back as it saves, runs the same launch inline around `UsageMeter.savePriceAs`
 * rather than through this. Pages call it as
 * `scope.settingsWrite { SettingsWrites.phone(app) { it.copy(...) } }`, with `app` the application's context and
 * `scope` the page's own `rememberCoroutineScope()`. That scope is cancelled as soon as the page leaves; the write still
 * finishes only because it starts undispatched and runs in [NonCancellable]. The block holds the application's
 * context alone, so nothing of the page is held while it runs.
 */
internal fun CoroutineScope.settingsWrite(block: () -> Unit): Job =
    launch(start = CoroutineStart.UNDISPATCHED) { withContext(NonCancellable + Dispatchers.IO) { block() } }
