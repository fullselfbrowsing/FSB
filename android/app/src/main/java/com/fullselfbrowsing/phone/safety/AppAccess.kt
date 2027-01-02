package com.fullselfbrowsing.phone.safety

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.view.inputmethod.InputMethodManager
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.indicator.RequestNotifier
import com.fullselfbrowsing.phone.project.WindowFilter
import com.fullselfbrowsing.phone.record.PackageMemory
import com.fullselfbrowsing.phone.shell.PhoneSettings
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Quick task 261216-600 gave each app a mode, Off, Ask or Auto, the way FSB's consent policy sets each origin, and
 * quick task 261216-pn4 made every app Auto out of the box. A package's answer is app_off, app_ask, or null when
 * the agent may use it.
 *
 * Off answers app_off and Ask answers app_ask for every app, sensitive or not. Those two are refusals with words;
 * neither stops the agent. no_go is no longer produced here. The default covers launcher apps only, so System UI,
 * the home screen, the keyboards, the permission controller and the package installer are never caught by it. The
 * last two are Auto unless the owner sets them, and every tap the agent makes in them asks the owner first, through
 * EffectClassifier.systemScreen.
 *
 * Authenticator apps are the exception (quick task 261221-5q5, the owner's choice on 2026-12-21): with no mode of
 * their own they are Off, whatever the default. A stored mode always wins, so a row the owner set stays as set, and
 * one set to Auto or Ask behaves like any other app's.
 *
 * While Bypass permissions is on in Settings, Ask answers as Auto does, nothing is queued, and only Off still refuses
 * (quick task 261228-03e, the owner's choice on 2026-12-27).
 */
object AppAccess {
    enum class Mode { Off, Ask, Auto }

    data class Policy(val default: Mode = Mode.Auto, val modes: Map<String, Mode> = emptyMap())

    data class Request(val pkg: String, val at: Long)

    /**
     * The launcher apps the default covers, read as a set of package names. It also carries the default home app
     * and the enabled keyboards, which the default never covers, and the [authenticators] among the apps, which start
     * Off, so one call feeds all three to [AppAccessStore].
     */
    class Launchers(
        val apps: Set<String>,
        val excluded: Set<String>,
        val authenticators: Set<String> = emptySet(),
    ) : Set<String> by apps {
        override fun equals(other: Any?): Boolean = apps == other
        override fun hashCode(): Int = apps.hashCode()
        override fun toString(): String = apps.toString()
    }

    /** No longer produced by app access since 261216-pn4; kept as ResultWords words it and old audit rows hold it. */
    const val NO_GO = "no_go"
    const val APP_OFF = "app_off"
    const val APP_ASK = "app_ask"
    val ACCESS_CODES = setOf(NO_GO, APP_OFF, APP_ASK)

    const val PREFS = "app-access"
    const val DEFAULT_KEY = "default"
    const val MODE_PREFIX = "mode."
    const val PENDING_KEY = "pending"
    const val PENDING_TTL_MS = 86_400_000L
    const val PENDING_CAP = 50
    const val DENY_QUIET_MS = 600_000L
    const val ASK_REFRESH_MS = 60_000L

    /** The request notification's Grant and Deny, sent to the service with the data `package:<pkg>`. */
    const val ACTION_GRANT = "com.fullselfbrowsing.phone.GRANT"
    const val ACTION_DENY = "com.fullselfbrowsing.phone.DENY"

    /** Opens FSB on the Safeguard tab. */
    const val EXTRA_OPEN_RULES = "com.fullselfbrowsing.phone.OPEN_RULES"

    /** Tools that leave the app in front. Without a ref they pass an Off or Ask app in front; their target is checked. */
    val LEAVE_TOOLS = setOf("open_tab", "navigate", "switch_tab", "close_tab", "back", "go_back")

    /**
     * System UI and the share sheet (the framework's before Android 13, its own package after). The default never
     * covers them, even before the launcher set is first read (binding answer 1). The home app and the keyboards
     * are kept out by [launchableFrom].
     */
    val NEVER_DEFAULT = setOf("com.android.systemui", "android", "com.android.intentresolver")

    /** On the Sensitive list: the Safeguard tab shows a Sensitive badge, a hint only. It follows its mode like any app. */
    fun sensitive(pkg: String): Boolean = SensitiveApps.matches(pkg)

    /** The owner's own mode for [pkg]; without one, Off for an [authenticator] and [policy]'s default for the rest. */
    fun modeOf(
        pkg: String,
        policy: Policy,
        launchable: Boolean = true,
        authenticator: Boolean = SensitiveApps.authenticator(pkg),
    ): Mode =
        policy.modes[pkg] ?: when {
            authenticator -> Mode.Off
            launchable -> policy.default
            else -> Mode.Auto
        }

    /** Pure: the refusal code for [pkg] under [policy], or null when the agent may use it. */
    fun refusal(
        pkg: String,
        policy: Policy,
        launchable: Boolean = true,
        authenticator: Boolean = SensitiveApps.authenticator(pkg),
    ): String? {
        if (pkg.isEmpty() || pkg == WindowFilter.OWN_PACKAGE) return null
        return when (modeOf(pkg, policy, launchable, authenticator)) {
            Mode.Auto -> null
            Mode.Ask -> APP_ASK
            Mode.Off -> APP_OFF
        }
    }

    /** Pure: the launcher catalog without the home app and the keyboards, which the default never covers. */
    fun launcherApps(catalog: Collection<String>, home: String?, inputMethods: Collection<String>): Set<String> =
        catalog.toSet() - setOfNotNull(home) - inputMethods.toSet()

    /** Pure: the packages in [catalog] that are authenticator apps, by package or by any of their launcher names. */
    fun authenticatorsIn(catalog: Collection<Launchable>): Set<String> =
        catalog.filter { SensitiveApps.authenticator(it.packageName, it.label) }.mapTo(linkedSetOf()) { it.packageName }

    /**
     * [launcherApps] with the default home app and the enabled keyboards read from the platform. Only the
     * resolved default home counts, never every HOME handler: Settings carries a fallback HOME activity and must
     * stay under the default.
     */
    fun launchableFrom(context: Context, catalog: Collection<Launchable>): Launchers {
        val home = runCatching {
            context.packageManager.resolveActivity(
                Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME),
                PackageManager.MATCH_DEFAULT_ONLY,
            )?.activityInfo?.packageName
        }.getOrNull()
        val keyboards = runCatching {
            context.getSystemService(InputMethodManager::class.java)?.enabledInputMethodList?.map { it.packageName }
        }.getOrNull().orEmpty()
        return Launchers(
            launcherApps(catalog.map { it.packageName }, home, keyboards),
            setOfNotNull(home) + keyboards,
            authenticatorsIn(catalog),
        )
    }

    /** The first handler that may not open, with its code, or null when every one may (or there are none). */
    fun refusingHandler(handlers: List<String>): Pair<String, String>? {
        for (pkg in handlers) {
            val code = answerTarget(pkg) ?: continue
            return pkg to code
        }
        return null
    }

    /** Pure: the package a Grant or Deny names in its `package:` data, or null when it is not a package name. */
    fun requestPackage(schemeSpecificPart: String?): String? =
        schemeSpecificPart?.takeIf { PackageMemory.packagePattern.matches(it) }

    /**
     * Pure: whether a Grant from the notification may grant. The agent can open the shade and click Grant like any
     * other node, and its gestures never trip the pause latch, while a real touch does. So with a live agent
     * session only a tripped latch shows the owner tapped it; otherwise the Grant opens Safeguard instead.
     */
    fun grantNow(sessionLive: Boolean, ownerTouched: Boolean): Boolean = !sessionLive || ownerTouched

    /** What a Grant or Deny from a request notification does. */
    enum class RequestAnswer { Grant, Deny, OpenRules, Stale, Ignore }

    /**
     * Pure: the routing of a Grant or Deny from a request notification (review WR-06). Anything but those two
     * actions with a package is ignored. A request no longer pending is stale, whichever was tapped. Deny clears it.
     * A Grant grants only when [grantNow] says the owner tapped it, and otherwise opens Safeguard, where the agent
     * cannot act.
     */
    fun routeRequest(action: String?, pkg: String?, pending: Boolean, sessionLive: Boolean, ownerTouched: Boolean): RequestAnswer =
        when {
            pkg == null || (action != ACTION_GRANT && action != ACTION_DENY) -> RequestAnswer.Ignore
            !pending -> RequestAnswer.Stale
            action == ACTION_DENY -> RequestAnswer.Deny
            grantNow(sessionLive, ownerTouched) -> RequestAnswer.Grant
            else -> RequestAnswer.OpenRules
        }

    /** The consent word the audit log keeps for an access answer. */
    fun consentFor(code: String?): String = when (code) {
        NO_GO -> "blocked"
        APP_OFF -> "off"
        APP_ASK -> "ask"
        else -> "auto"
    }

    @Volatile var current: AppAccessStore? = null
        private set

    /**
     * The process's one store, over the application context's prefs. A newly queued Ask posts its notification,
     * and a request that clears takes its notification away. The Safeguard tab changes modes while the service may
     * not be running, so neither depends on the service.
     */
    @Synchronized
    fun install(context: Context): AppAccessStore {
        current?.let { return it }
        val app = context.applicationContext ?: context
        val packages = app.packageManager
        val store = AppAccessStore(
            app.getSharedPreferences(PREFS, Context.MODE_PRIVATE),
            // Seen through the MAIN/LAUNCHER entry in <queries>. A lookup that fails counts as a launcher app.
            launcher = { pkg -> runCatching { packages.getLaunchIntentForPackage(pkg) != null }.getOrDefault(true) },
            // The same launcher names the set is read from, so an app installed since is judged as its row will be.
            labels = { pkg -> runCatching { AppCatalog().query(packages, pkg).map { it.label } }.getOrDefault(emptyList()) },
            bypass = { PhoneSettings.bypass(app) },
        )
        store.onAsked = { pkg ->
            Handler(Looper.getMainLooper()).post {
                // A request answered before this ran posts nothing.
                if (store.pending().any { it.pkg == pkg }) RequestNotifier.show(app, pkg)
            }
        }
        store.onCleared = { pkg -> RequestNotifier.cancel(app, pkg) }
        current = store
        return store
    }

    /** Tests only: puts a store in place, or takes it away with null. */
    @Synchronized
    internal fun use(store: AppAccessStore?) {
        current = store
    }

    /**
     * The answer for an app on screen. With no store every app is Auto but the authenticator apps known by package. A
     * store that answers null means Auto and must stay null: it never falls back to the default policy.
     */
    fun answer(pkg: String): String? {
        val s = current
        return if (s != null) s.answer(pkg) else refusal(pkg, Policy())
    }

    /** The answer for an app the agent asks to open: always checked as a launcher app unless home or a keyboard. */
    fun answerTarget(pkg: String): String? {
        val s = current
        return if (s != null) s.answerTarget(pkg) else refusal(pkg, Policy(), true)
    }

    /**
     * The owner's rules, for the settings tool: the default, and each app of [packages] whose mode is another one. An
     * app it does not name follows the default (quick task 261221-5vr).
     */
    fun rules(packages: Collection<String>): Map<String, Any> {
        val s = current
        val policy = s?.policy ?: Policy()
        val apps = packages.filter { it != WindowFilter.OWN_PACKAGE }.toSortedSet()
            .associateWith { s?.mode(it) ?: modeOf(it, policy) }.filterValues { it != policy.default }
        return mapOf("default" to policy.default.name, "apps" to apps.mapValues { (_, mode) -> mode.name })
    }

    /** Hidden from listings: an app set to Off. An Ask app stays listed so its refusal can queue a request. */
    fun hidden(pkg: String): Boolean = answer(pkg) == APP_OFF

    /** Grant from the notification or the Safeguard tab: only while pending, the app goes to Auto. */
    fun grant(context: Context, pkg: String): Boolean =
        resolve(install(context), AuditLog.install(context.filesDir), pkg, grant = true)

    /** Deny from the notification or the Safeguard tab: only while pending, the request clears. */
    fun deny(context: Context, pkg: String): Boolean =
        resolve(install(context), AuditLog.install(context.filesDir), pkg, grant = false)

    /** The testable core of [grant] and [deny]: the store's answer, and one audit row when it acted. */
    internal fun resolve(store: AppAccessStore, log: AuditLog?, pkg: String, grant: Boolean): Boolean {
        val done = if (grant) store.grant(pkg) else store.deny(pkg)
        if (done) {
            log?.record(
                pkg,
                if (grant) "grant" else "deny",
                "ordinary",
                consent = if (grant) "granted" else "denied",
                outcome = "ok",
            )
        }
        return done
    }

    /**
     * The one hook every access refusal at an agent call goes through. An Ask queues a request, and every
     * refusal writes one audit row: the package, the tool, the effect kind, the consent word and the code.
     */
    fun noteRefusal(packageName: String, tool: String, code: String, effect: String) {
        if (code == APP_ASK) current?.noteAsk(packageName)
        AuditLog.current?.record(packageName, tool, effect, consent = consentFor(code), outcome = code)
    }
}

/**
 * The owner's modes and the pending Ask requests, in SharedPreferences [AppAccess.PREFS] under the keys
 * [AppAccess.DEFAULT_KEY], [AppAccess.MODE_PREFIX] plus a package, and [AppAccess.PENDING_KEY] (a JSON array of
 * `{pkg, at}`). Reads go through the volatile [policy] snapshot and never touch prefs; every write takes the lock,
 * rebuilds the snapshot inside it, and calls [onAsked] or [onCleared] after leaving it.
 */
class AppAccessStore(
    private val prefs: SharedPreferences,
    /**
     * Whether a package missing from the last launcher set has a launcher activity: one installed or updated since,
     * for one (review CR-02). Asked once per package until the set is fed again. True, failing closed, in a test.
     */
    private val launcher: (String) -> Boolean = { true },
    /** The launcher names of a package missing from the last launcher set, to tell an authenticator app by its name. */
    private val labels: (String) -> List<String> = { emptyList() },
    /** Bypass permissions: an app set to Ask answers as one set to Auto, and one set to Off as ever (quick task 261228-03e). */
    private val bypass: () -> Boolean = { false },
    private val clock: () -> Long = System::currentTimeMillis,
) {
    /** A package was newly queued. */
    @Volatile var onAsked: (String) -> Unit = {}

    /** A package's request or mode changed: its notification, if any, goes. */
    @Volatile var onCleared: (String) -> Unit = {}

    @Volatile var policy: AppAccess.Policy = readPolicy()
        private set

    /** Each new launcher set starts its own cache of [launcher] and [labels] answers, so a refresh drops them all. */
    private class Scope(val launchable: Set<String>, val excluded: Set<String>, val authenticators: Set<String>) {
        val checked = ConcurrentHashMap<String, Boolean>()
        val named = ConcurrentHashMap<String, Boolean>()
    }

    @Volatile private var scope = Scope(emptySet(), emptySet(), emptySet())

    // Guarded by this.
    private var requests: List<AppAccess.Request> = readRequests()
    private val deniedAt = HashMap<String, Long>()

    /**
     * The launcher apps the default covers, the home app and keyboards it never covers, and the launcher apps whose
     * name makes them authenticator apps.
     */
    fun setLaunchable(
        packages: Collection<String>,
        excluded: Collection<String> = emptySet(),
        authenticators: Collection<String> = emptySet(),
    ) {
        scope = Scope(packages.toSet(), excluded.toSet(), authenticators.toSet())
    }

    fun setLaunchable(launchers: AppAccess.Launchers) =
        setLaunchable(launchers.apps, launchers.excluded, launchers.authenticators)

    /** An app on screen. The same answer as [answerTarget]: see [covered]. */
    fun answer(pkg: String): String? =
        AppAccess.refusal(pkg, policy, covered(pkg), authenticator(pkg)).takeUnless { it == AppAccess.APP_ASK && bypass() }

    /** An app the agent asks to open. The same answer as [answer], so a check on screen and a check on open agree. */
    fun answerTarget(pkg: String): String? = answer(pkg)

    /**
     * Whether [pkg] is an authenticator app: by its package, or by a launcher name that says so. Names count only for
     * an app the default covers, which has a row under Safeguard, so the owner can always change what a name decided. A
     * package missing from the set is asked for its launcher names once, and again after the set is fed again; a
     * package with no name to read is not kept, so it is asked again.
     */
    internal fun authenticator(pkg: String): Boolean {
        if (SensitiveApps.authenticator(pkg)) return true
        val s = scope
        if (pkg in s.launchable) return pkg in s.authenticators
        if (!covered(pkg)) return false
        s.named[pkg]?.let { return it }
        val names = runCatching { labels(pkg) }.getOrDefault(emptyList())
        if (names.isEmpty()) return false
        return names.any { SensitiveApps.authenticator(pkg, it) }.also { s.named[pkg] = it }
    }

    /**
     * Whether the default covers [pkg]. A package in the launcher set is covered. The home app, the keyboards and
     * [AppAccess.NEVER_DEFAULT] never are. Before the set is first read every other package is, which fails closed.
     * A package missing from the set, installed since it was read for one, is covered when it has a launcher activity.
     */
    private fun covered(pkg: String): Boolean {
        val s = scope
        if (pkg in s.launchable) return true
        if (pkg in s.excluded || pkg in AppAccess.NEVER_DEFAULT) return false
        if (s.launchable.isEmpty()) return true
        return s.checked.getOrPut(pkg) { runCatching { launcher(pkg) }.getOrDefault(true) }
    }

    /** The effective mode of a launcher row. */
    fun mode(pkg: String): AppAccess.Mode = AppAccess.modeOf(pkg, policy, true, authenticator(pkg))

    /**
     * False for an invalid package or this app. Choosing Ask again keeps a pending request and its notification;
     * any other mode clears them (review WR-08).
     */
    fun setMode(pkg: String, mode: AppAccess.Mode): Boolean {
        if (!valid(pkg)) return false
        val cleared = synchronized(this) {
            policy = policy.copy(modes = policy.modes + (pkg to mode))
            val gone = save(live(clock())) { putString(AppAccess.MODE_PREFIX + pkg, mode.name) }
            if (mode == AppAccess.Mode.Ask) gone else gone + pkg
        }
        clear(cleared)
        return true
    }

    fun setDefault(mode: AppAccess.Mode) {
        val cleared = synchronized(this) {
            policy = policy.copy(default = mode)
            save(live(clock())) { putString(AppAccess.DEFAULT_KEY, mode.name) }
        }
        clear(cleared)
    }

    /**
     * Queues an Ask for [pkg]. True only when it is newly queued. A package already pending only has its time
     * refreshed, once a minute at most. After a Deny the package is not queued again for [AppAccess.DENY_QUIET_MS],
     * while its refusal still applies.
     */
    fun noteAsk(pkg: String): Boolean {
        if (!valid(pkg)) return false
        // A request the cap of fifty pushes out, or one that expired, takes its notification with it (review WR-02).
        var gone: Set<String> = emptySet()
        val added = synchronized(this) {
            if (answerTarget(pkg) != AppAccess.APP_ASK) return false
            val now = clock()
            val denied = deniedAt[pkg]
            if (denied != null) {
                if (now >= denied && now - denied < AppAccess.DENY_QUIET_MS) return false
                deniedAt.remove(pkg)
            }
            val live = live(now)
            val existing = live.firstOrNull { it.pkg == pkg }
            if (existing != null) {
                if (now - existing.at >= AppAccess.ASK_REFRESH_MS) {
                    gone = save(live.map { if (it.pkg == pkg) AppAccess.Request(pkg, now) else it }.sortedByDescending { it.at })
                }
                false
            } else {
                gone = save((listOf(AppAccess.Request(pkg, now)) + live).take(AppAccess.PENDING_CAP))
                true
            }
        }
        clear(gone)
        if (added) onAsked(pkg)
        return added
    }

    /**
     * Newest first: under a day old, one per package, still answering app_ask, at most [AppAccess.PENDING_CAP]. A
     * request this read drops, a day old for one, is pruned and its notification cancelled (review WR-08).
     */
    fun pending(): List<AppAccess.Request> {
        var gone: Set<String> = emptySet()
        val list = synchronized(this) {
            val live = live(clock())
            if (live != requests) gone = save(live)
            live
        }
        clear(gone)
        return list
    }

    /** Only while pending: the app goes to Auto and its request clears. */
    fun grant(pkg: String): Boolean {
        val cleared = synchronized(this) {
            if (live(clock()).none { it.pkg == pkg }) return false
            policy = policy.copy(modes = policy.modes + (pkg to AppAccess.Mode.Auto))
            save(live(clock())) { putString(AppAccess.MODE_PREFIX + pkg, AppAccess.Mode.Auto.name) } + pkg
        }
        clear(cleared)
        return true
    }

    /** Only while pending: the request clears and the package stays quiet for [AppAccess.DENY_QUIET_MS]. */
    fun deny(pkg: String): Boolean {
        val cleared = synchronized(this) {
            val now = clock()
            val live = live(now)
            if (live.none { it.pkg == pkg }) return false
            deniedAt[pkg] = now
            save(live.filterNot { it.pkg == pkg }) + pkg
        }
        clear(cleared)
        return true
    }

    private fun clear(packages: Set<String>) {
        val callback = onCleared
        packages.forEach { callback(it) }
    }

    /** Called with the lock held. */
    private fun live(now: Long): List<AppAccess.Request> = requests
        .asSequence()
        .filter { now - it.at < AppAccess.PENDING_TTL_MS }
        .filter { answerTarget(it.pkg) == AppAccess.APP_ASK }
        .sortedByDescending { it.at }
        .distinctBy { it.pkg }
        .take(AppAccess.PENDING_CAP)
        .toList()

    /**
     * Called with the lock held. Writes [list] as the pending requests, with any [change], in one edit.
     * Returns the packages whose request went.
     */
    private fun save(list: List<AppAccess.Request>, change: SharedPreferences.Editor.() -> Unit = {}): Set<String> {
        val gone = requests.mapTo(linkedSetOf()) { it.pkg } - list.mapTo(linkedSetOf()) { it.pkg }
        requests = list
        val editor = prefs.edit()
        editor.change()
        editor.putString(AppAccess.PENDING_KEY, encode(list))
        editor.apply()
        return gone
    }

    private fun valid(pkg: String): Boolean =
        pkg != WindowFilter.OWN_PACKAGE && PackageMemory.packagePattern.matches(pkg)

    private fun readPolicy(): AppAccess.Policy {
        val all = runCatching { prefs.all }.getOrNull().orEmpty()
        val default = modeNamed(all[AppAccess.DEFAULT_KEY]) ?: AppAccess.Mode.Auto
        val modes = HashMap<String, AppAccess.Mode>()
        for ((key, value) in all) {
            if (!key.startsWith(AppAccess.MODE_PREFIX)) continue
            val pkg = key.removePrefix(AppAccess.MODE_PREFIX)
            val mode = modeNamed(value) ?: continue
            // A mode stored for any valid package is read back as it was, never migrated (quick task 261216-pn4).
            if (valid(pkg)) modes[pkg] = mode
        }
        return AppAccess.Policy(default, modes)
    }

    private fun readRequests(): List<AppAccess.Request> {
        val raw = runCatching { prefs.getString(AppAccess.PENDING_KEY, null) }.getOrNull() ?: return emptyList()
        val array = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        return (0 until array.length()).mapNotNull { index ->
            val item = array.optJSONObject(index) ?: return@mapNotNull null
            val pkg = item.optString("pkg")
            val at = item.optLong("at", -1L)
            if (valid(pkg) && at >= 0) AppAccess.Request(pkg, at) else null
        }
    }

    private fun encode(list: List<AppAccess.Request>): String {
        val array = JSONArray()
        list.forEach { array.put(JSONObject().put("pkg", it.pkg).put("at", it.at)) }
        return array.toString()
    }

    private fun modeNamed(value: Any?): AppAccess.Mode? = AppAccess.Mode.entries.firstOrNull { it.name == value }
}
