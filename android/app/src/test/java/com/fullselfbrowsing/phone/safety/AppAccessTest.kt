package com.fullselfbrowsing.phone.safety

import android.content.SharedPreferences
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.project.WindowFilter
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quick task 261216-600 (D-07): the owner's Off, Ask and Auto per app, and the Ask queue. */
class AppAccessTest {
    private var now = 1_000_000_000L
    private val prefs = MemoryPrefs()
    private val store = AppAccessStore(prefs) { now }

    @After
    fun reset() {
        AppAccess.use(null)
        AuditLog.use(null)
    }

    @Test
    fun theTwoSystemScreensArePlainAutoRows() {
        // Quick task 261216-pn4 (D-02): the permission controller and the package installer are Auto out of the box
        // and switchable like any app. Every agent touch in them still asks the owner first (EffectClassifier).
        for (pkg in listOf(
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
            "com.android.packageinstaller",
            "com.google.android.packageinstaller",
        )) {
            assertNull(pkg, store.answer(pkg))
            assertNull(pkg, store.answerTarget(pkg))
            assertNull(pkg, AppAccess.refusal(pkg, AppAccess.Policy()))
            assertFalse(pkg, AppAccess.sensitive(pkg))
            assertTrue(pkg, store.setMode(pkg, AppAccess.Mode.Off))
            assertEquals(pkg, AppAccess.APP_OFF, store.answer(pkg))
            assertTrue(pkg, store.setMode(pkg, AppAccess.Mode.Ask))
            assertEquals(pkg, AppAccess.APP_ASK, store.answer(pkg))
            assertTrue(pkg, store.setMode(pkg, AppAccess.Mode.Auto))
            assertNull(pkg, store.answer(pkg))
            assertTrue(pkg, store.setMode(pkg, AppAccess.Mode.Off))
            // The stored mode is read back by a new store over the same prefs.
            assertEquals(pkg, AppAccess.APP_OFF, AppAccessStore(prefs).answer(pkg))
        }
        // They have no launcher entry, so an Off default never covers them.
        val launcherOnly = AppAccessStore(MemoryPrefs(), { false }) { now }
        launcherOnly.setLaunchable(setOf("com.example.mail"))
        launcherOnly.setDefault(AppAccess.Mode.Off)
        assertEquals(AppAccess.APP_OFF, launcherOnly.answer("com.example.mail"))
        assertNull(launcherOnly.answer("com.android.permissioncontroller"))
        assertNull(launcherOnly.answer("com.google.android.permissioncontroller"))
    }

    @Test
    fun sensitiveAppsAreAutoOutOfTheBoxAndOffIsAPlainRefusal() {
        // Quick task 261216-pn4 (D-01, D-03): Sensitive is a badge only. Off answers app_off, never no_go.
        for (pkg in listOf("com.google.android.gm", "com.google.android.apps.messaging", "com.example.bankapp")) {
            assertTrue(pkg, AppAccess.sensitive(pkg))
            assertNull(pkg, AppAccess.refusal(pkg, AppAccess.Policy()))
            assertNull(pkg, store.answer(pkg))
            val expected = mapOf(
                AppAccess.Mode.Off to AppAccess.APP_OFF,
                AppAccess.Mode.Ask to AppAccess.APP_ASK,
                AppAccess.Mode.Auto to null,
            )
            for ((default, code) in expected) {
                assertEquals("$pkg at $default", code, AppAccess.refusal(pkg, AppAccess.Policy(default = default)))
            }
            for ((mode, code) in expected) {
                assertTrue("$pkg set to $mode", store.setMode(pkg, mode))
                assertEquals("$pkg set to $mode", code, store.answer(pkg))
            }
        }
    }

    @Test
    fun authenticatorAppsAreOffOutOfTheBoxWhateverTheDefault() {
        // Quick task 261221-5q5 (A1): known by package, with or without a store and before the launcher set is read.
        val known = listOf(
            "com.google.android.apps.authenticator2", "com.azure.authenticator", "com.authy.authy",
            "com.duosecurity.duomobile", "com.okta.android.auth", "com.beemdevelopment.aegis", "com.twofasapp",
            "org.fedorahosted.freeotp", "org.liberty.android.freeotpplus", "org.shadowice.flocke.andotp",
            "com.yubico.yubioath", "io.ente.auth", "io.ente.auth.independent", "proton.android.authenticator",
        )
        assertEquals(known.toSet(), SensitiveApps.authenticators)
        AppAccess.use(null)
        for (pkg in known) {
            assertEquals(pkg, AppAccess.APP_OFF, AppAccess.answer(pkg))
            assertEquals(pkg, AppAccess.APP_OFF, AppAccess.answerTarget(pkg))
            for (default in AppAccess.Mode.entries) {
                store.setDefault(default)
                assertEquals("$pkg at $default", AppAccess.APP_OFF, store.answer(pkg))
                assertEquals("$pkg at $default", AppAccess.APP_OFF, store.answerTarget(pkg))
                assertEquals("$pkg at $default", AppAccess.Mode.Off, store.mode(pkg))
            }
        }
        // Off queues no request, as for any app the owner set to Off.
        assertFalse(store.noteAsk(known.first()))
        AppAccess.use(store)
        assertTrue(AppAccess.hidden(known.first()))
        // The exception is authenticator apps only: these stay Auto.
        store.setDefault(AppAccess.Mode.Auto)
        for (pkg in listOf(
            "com.onepassword.android", "com.lastpass.lpandroid", "com.example.bankapp", "com.google.android.gm",
            "com.google.android.apps.messaging", "com.google.android.apps.walletnfcrel",
        )) {
            assertNull(pkg, store.answer(pkg))
            assertFalse(pkg, store.authenticator(pkg))
        }
    }

    @Test
    fun aRowTheOwnerSetAlwaysWinsOverTheAuthenticatorDefault() {
        val pkg = "com.google.android.apps.authenticator2"
        assertTrue(store.setMode(pkg, AppAccess.Mode.Auto))
        assertNull(store.answer(pkg))
        assertEquals(AppAccess.Mode.Auto, store.mode(pkg))
        // Read back by a new store, and one stored by an earlier build is kept: nothing is migrated.
        assertNull(AppAccessStore(prefs) { now }.answer(pkg))
        val older = MemoryPrefs().apply { edit().putString(AppAccess.MODE_PREFIX + pkg, "Auto").apply() }
        assertNull(AppAccessStore(older) { now }.answer(pkg))
        // Set to Ask it behaves like any other app: it queues, and a Grant sets it to Auto.
        assertTrue(store.setMode(pkg, AppAccess.Mode.Ask))
        assertEquals(AppAccess.APP_ASK, store.answer(pkg))
        assertTrue(store.noteAsk(pkg))
        assertTrue(store.grant(pkg))
        assertNull(store.answer(pkg))
        assertTrue(store.setMode(pkg, AppAccess.Mode.Off))
        assertEquals(AppAccess.APP_OFF, store.answer(pkg))
    }

    @Test
    fun aLauncherNameThatSaysAuthenticatorStartsOffToo() {
        val apps = listOf(
            Launchable("com.example.mail", "Mail"),
            Launchable("com.example.codes", "Acme AUTHENTICATOR"),
            Launchable("com.example.two", "Two"),
            Launchable("com.example.two", "Two authenticators"),
            Launchable("com.authy.authy", "Authy"),
        )
        val found = AppAccess.authenticatorsIn(apps)
        assertEquals(setOf("com.example.codes", "com.example.two", "com.authy.authy"), found)
        val named = AppAccessStore(MemoryPrefs(), labels = { error("a listed app is never asked for its names") }) { now }
        named.setLaunchable(AppAccess.Launchers(apps.map { it.packageName }.toSet(), setOf("com.example.home"), found))
        assertEquals(AppAccess.APP_OFF, named.answer("com.example.codes"))
        assertEquals(AppAccess.APP_OFF, named.answerTarget("com.example.two"))
        assertEquals(AppAccess.Mode.Off, named.mode("com.example.codes"))
        assertNull(named.answer("com.example.mail"))
        assertTrue(named.setMode("com.example.codes", AppAccess.Mode.Auto))
        assertNull(named.answer("com.example.codes"))
    }

    @Test
    fun aPackageMissingFromTheLauncherSetIsAskedForItsNamesOnceUntilTheNextRefresh() {
        val names = mutableMapOf("com.example.newcodes" to listOf("New Authenticator"), "com.example.newmail" to listOf("New Mail"))
        val asked = mutableListOf<String>()
        val checking = AppAccessStore(
            MemoryPrefs(),
            launcher = { it in names || it == "com.example.unnamed" },
            labels = { pkg -> asked += pkg; names[pkg].orEmpty() },
        ) { now }
        val fed = AppAccess.Launchers(setOf("com.example.mail"), setOf("com.example.home"))
        checking.setLaunchable(fed)
        repeat(2) {
            assertEquals(AppAccess.APP_OFF, checking.answer("com.example.newcodes"))
            assertNull(checking.answer("com.example.newmail"))
            // No launcher entry means no row under Safeguard, so a name never sets such a package to Off. The home app and
            // System UI are never asked either.
            assertNull(checking.answer("com.example.service"))
            assertNull(checking.answer("com.example.home"))
            assertNull(checking.answer("com.android.systemui"))
        }
        assertEquals(listOf("com.example.newcodes", "com.example.newmail"), asked)
        checking.setLaunchable(fed)
        assertEquals(AppAccess.APP_OFF, checking.answer("com.example.newcodes"))
        assertEquals(3, asked.size)
        // No name to read is not an answer to keep: the next check asks again.
        assertNull(checking.answer("com.example.unnamed"))
        names["com.example.unnamed"] = listOf("Authenticator")
        assertEquals(AppAccess.APP_OFF, checking.answer("com.example.unnamed"))
        val failing = AppAccessStore(MemoryPrefs(), labels = { error("no package manager") }) { now }
        assertNull(failing.answer("com.example.newcodes"))
    }

    @Test
    fun aModeStoredBeforeThisTaskIsKept() {
        // D-01: a mode stored before 261216-pn4, such as an Off tapped while Gmail showed Off by default, is kept.
        prefs.edit().putString(AppAccess.MODE_PREFIX + "com.google.android.gm", "Off").apply()
        assertEquals(AppAccess.APP_OFF, AppAccessStore(prefs) { now }.answer("com.google.android.gm"))
    }

    @Test
    fun aStoreThatAnswersAutoIsNotOverruledByTheDefaultPolicy() {
        // Review: a granted Gmail must not turn back into a refusal through a fallback to the default policy.
        val gmail = "com.google.android.gm"
        store.setMode(gmail, AppAccess.Mode.Auto)
        AppAccess.use(store)
        assertNull(AppAccess.answer(gmail))
        assertNull(AppAccess.answerTarget(gmail))
        assertNull(AppAccess.refusingHandler(listOf(gmail)))
    }

    @Test
    fun aPlainAppFollowsItsMode() {
        val mail = "com.example.mail"
        assertNull(store.answer(mail))
        store.setMode(mail, AppAccess.Mode.Off)
        assertEquals(AppAccess.APP_OFF, store.answer(mail))
        store.setMode(mail, AppAccess.Mode.Ask)
        assertEquals(AppAccess.APP_ASK, store.answer(mail))
        assertFalse(AppAccess.sensitive(mail))
    }

    @Test
    fun theDefaultCoversLauncherAppsOnlyAndAnUnloadedSetFailsClosed() {
        store.setDefault(AppAccess.Mode.Off)
        assertEquals(AppAccess.APP_OFF, store.answer("com.example.plain"))
        store.setLaunchable(listOf("com.example.mail"))
        assertEquals(AppAccess.APP_OFF, store.answer("com.example.mail"))
        assertNull(store.answer("com.android.systemui"))
        assertEquals(AppAccess.Mode.Off, store.policy.default)
    }

    @Test
    fun aTargetIsALauncherAppEvenWhenInstalledAfterTheLastRefresh() {
        store.setDefault(AppAccess.Mode.Off)
        store.setLaunchable(listOf("com.example.mail"))
        assertEquals(AppAccess.APP_OFF, store.answerTarget("com.example.newapp"))
        // Review CR-02: on screen as well, so the two checks agree.
        assertEquals(AppAccess.APP_OFF, store.answer("com.example.newapp"))
    }

    @Test
    fun aPackageMissingFromTheLauncherSetIsCheckedOnceForALauncherActivityUntilTheNextRefresh() {
        // Review CR-02: a launcher app installed since the last refresh fails closed; a package with no launcher
        // activity, such as a service's overlay, stays out of the default.
        val launchers = setOf("com.example.newapp")
        val checked = mutableListOf<String>()
        val checking = AppAccessStore(MemoryPrefs(), launcher = { pkg -> checked += pkg; pkg in launchers }) { now }
        checking.setDefault(AppAccess.Mode.Off)
        checking.setLaunchable(AppAccess.Launchers(setOf("com.example.mail"), setOf("com.example.home")))
        for (pkg in listOf("com.example.newapp", "com.example.service")) {
            assertEquals(pkg, checking.answer(pkg), checking.answerTarget(pkg))
        }
        assertEquals(AppAccess.APP_OFF, checking.answer("com.example.newapp"))
        assertNull(checking.answer("com.example.service"))
        assertEquals(AppAccess.APP_OFF, checking.answer("com.example.mail"))
        // The launcher set, the home app, the keyboards and System UI are never asked about.
        assertNull(checking.answer("com.example.home"))
        assertNull(checking.answer("com.android.systemui"))
        assertEquals(listOf("com.example.newapp", "com.example.service"), checked)
        // Asked once per package, and again after the set is fed again.
        checking.setLaunchable(AppAccess.Launchers(setOf("com.example.mail"), setOf("com.example.home")))
        checking.answer("com.example.newapp")
        assertEquals(listOf("com.example.newapp", "com.example.service", "com.example.newapp"), checked)
        // A lookup that fails counts as a launcher app.
        val failing = AppAccessStore(MemoryPrefs(), launcher = { error("no package manager") }) { now }
        failing.setDefault(AppAccess.Mode.Off)
        failing.setLaunchable(listOf("com.example.mail"))
        assertEquals(AppAccess.APP_OFF, failing.answer("com.example.newapp"))
    }

    @Test
    fun theServiceRefreshesTheLauncherSetWhenAnAppIsInstalledOrUpdated() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val service = java.io.File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
        val receiver = service.substringAfter("private val packageChanges = object : BroadcastReceiver() {").substringBefore("\n    }\n")
        assertTrue(receiver.contains("catalog.refresh(packageManager, SystemClock.elapsedRealtime())"))
        assertTrue(receiver.contains("feedLaunchable()"))
        assertTrue(service.contains("addAction(Intent.ACTION_PACKAGE_ADDED)"))
        assertTrue(service.contains("addAction(Intent.ACTION_PACKAGE_REPLACED)"))
        assertTrue(service.contains("unregisterReceiver(packageChanges)"))
        val install = java.io.File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/safety/AppAccess.kt").readText()
        assertTrue(install.contains("packages.getLaunchIntentForPackage(pkg) != null"))
        // Quick task 261221-5q5: the launcher names reach the store with the set, and an app installed since is asked
        // for the names its row will show.
        assertTrue(install.contains("AppCatalog().query(packages, pkg).map { it.label }"))
        assertTrue(service.contains("setLaunchable(AppAccess.launchableFrom(this, list))"))
    }

    @Test
    fun theHomeAppAndTheKeyboardAreNeverCaughtByTheDefault() {
        val launchers = AppAccess.launcherApps(
            listOf("com.example.mail", "com.example.launcher", "com.example.keyboard"),
            "com.example.launcher",
            listOf("com.example.keyboard"),
        )
        assertEquals(setOf("com.example.mail"), launchers)
        store.setDefault(AppAccess.Mode.Off)
        // Review CR-02: fed without them, home and the keyboard are packages missing from the set, which fail closed.
        store.setLaunchable(launchers)
        assertEquals(AppAccess.APP_OFF, store.answer("com.example.launcher"))
        assertEquals(AppAccess.APP_OFF, store.answer("com.example.mail"))

        // Fed as one value, the way the service feeds it, home and the keyboard stay out of the default.
        store.setLaunchable(AppAccess.Launchers(launchers, setOf("com.example.launcher", "com.example.keyboard")))
        assertNull(store.answer("com.example.keyboard"))
        assertNull(store.answer("com.example.launcher"))
        assertNull(store.answerTarget("com.example.launcher"))
        assertNull(store.answerTarget("com.example.keyboard"))
        assertEquals(AppAccess.APP_OFF, store.answerTarget("com.example.mail"))
        store.setDefault(AppAccess.Mode.Ask)
        assertFalse(store.noteAsk("com.example.launcher"))
        assertFalse(store.noteAsk("com.example.keyboard"))
        assertTrue(store.pending().isEmpty())
    }

    @Test
    fun theWindowFilterDropsAnAppThatIsNotAuto() {
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        AppAccess.use(store)
        assertFalse(WindowFilter.keep("com.example.ask", AccessibilityWindowInfo.TYPE_APPLICATION))
        assertTrue(WindowFilter.keep("com.example.mail", AccessibilityWindowInfo.TYPE_APPLICATION))
    }

    @Test
    fun theFirstHandlerThatMayNotOpenIsNamed() {
        store.setMode("com.example.off", AppAccess.Mode.Off)
        AppAccess.use(store)
        assertEquals("com.example.off" to AppAccess.APP_OFF, AppAccess.refusingHandler(listOf("com.example.mail", "com.example.off")))
        assertNull(AppAccess.refusingHandler(listOf("com.example.mail", "com.example.browser")))
        assertNull(AppAccess.refusingHandler(emptyList()))
    }

    @Test
    fun thisAppAndAnEmptyPackageAreNeverRefused() {
        store.setDefault(AppAccess.Mode.Off)
        assertNull(store.answer(WindowFilter.OWN_PACKAGE))
        assertNull(store.answer(""))
        assertNull(store.answerTarget(WindowFilter.OWN_PACKAGE))
        assertFalse(store.setMode(WindowFilter.OWN_PACKAGE, AppAccess.Mode.Off))
        assertFalse(store.setMode("not a package", AppAccess.Mode.Off))
    }

    @Test
    fun anAskIsQueuedOnceAndItsTimeRefreshesAfterAMinute() {
        val asked = mutableListOf<String>()
        store.onAsked = { asked += it }
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        assertTrue(store.noteAsk("com.example.ask"))
        assertEquals(listOf("com.example.ask"), asked)
        val first = now
        now += 30_000L
        assertFalse(store.noteAsk("com.example.ask"))
        assertEquals(first, store.pending().single().at)
        now += 30_000L
        assertFalse(store.noteAsk("com.example.ask"))
        assertEquals(now, store.pending().single().at)
        assertEquals(1, asked.size)
        assertFalse(store.noteAsk("com.example.mail"))
    }

    /** Quick task 261228-03e: Off is what the owner disallowed, and it is all that Bypass permissions leaves standing. */
    @Test
    fun whileBypassPermissionsIsOnAskAnswersAsAutoAndOffAsEver() {
        var on = false
        val asked = mutableListOf<String>()
        val cleared = mutableListOf<String>()
        val bypassing = AppAccessStore(prefs, bypass = { on }) { now }
        bypassing.onAsked = { asked += it }
        bypassing.setMode("com.example.ask", AppAccess.Mode.Ask)
        bypassing.setMode("com.example.off", AppAccess.Mode.Off)
        assertEquals(AppAccess.APP_ASK, bypassing.answer("com.example.ask"))
        assertTrue(bypassing.noteAsk("com.example.ask"))
        bypassing.onCleared = { cleared += it }
        on = true
        assertNull(bypassing.answer("com.example.ask"))
        assertNull(bypassing.answerTarget("com.example.ask"))
        // The request that waited goes on the next read, with its notification, and none is queued after it.
        assertTrue(bypassing.pending().isEmpty())
        assertEquals(listOf("com.example.ask"), cleared)
        assertFalse(bypassing.noteAsk("com.example.ask"))
        assertEquals(listOf("com.example.ask"), asked)
        // What the owner chose is kept, and the row still shows it.
        assertEquals(AppAccess.Mode.Ask, bypassing.mode("com.example.ask"))
        assertEquals(AppAccess.APP_OFF, bypassing.answer("com.example.off"))
        assertEquals(AppAccess.APP_OFF, bypassing.answerTarget("com.example.off"))
        assertEquals("an authenticator app no one has set", AppAccess.APP_OFF, bypassing.answer("com.authy.authy"))
        // The default for every other app is read the same way.
        bypassing.setDefault(AppAccess.Mode.Ask)
        assertNull(bypassing.answer("com.example.mail"))
        bypassing.setDefault(AppAccess.Mode.Off)
        assertEquals(AppAccess.APP_OFF, bypassing.answer("com.example.mail"))
        on = false
        assertEquals(AppAccess.APP_ASK, bypassing.answer("com.example.ask"))
    }

    @Test
    fun oldRequestsDropAndTheListHoldsFifty() {
        store.setDefault(AppAccess.Mode.Ask)
        assertTrue(store.noteAsk("com.example.old"))
        now += AppAccess.PENDING_TTL_MS
        assertTrue(store.pending().isEmpty())
        repeat(60) { index ->
            now += 1
            assertTrue(store.noteAsk("com.example.app$index"))
        }
        val pending = store.pending()
        assertEquals(AppAccess.PENDING_CAP, pending.size)
        assertEquals("com.example.app59", pending.first().pkg)
        assertEquals(pending.sortedByDescending { it.at }, pending)
    }

    @Test
    fun aRequestPushedOutByTheCapTakesItsNotificationWithIt() {
        // Review WR-02: an evicted request's notification would otherwise stay posted for good.
        val cleared = mutableListOf<String>()
        store.onCleared = { cleared += it }
        store.setDefault(AppAccess.Mode.Ask)
        cleared.clear()
        repeat(AppAccess.PENDING_CAP) { index ->
            now += 1
            assertTrue(store.noteAsk("com.example.app$index"))
        }
        assertTrue(cleared.isEmpty())
        now += 1
        assertTrue(store.noteAsk("com.example.late"))
        assertEquals(listOf("com.example.app0"), cleared)
        assertEquals(AppAccess.PENDING_CAP, store.pending().size)
        assertFalse(store.pending().any { it.pkg == "com.example.app0" })
    }

    @Test
    fun movingAnAppAwayFromAskClearsItsRequest() {
        val cleared = mutableListOf<String>()
        store.onCleared = { cleared += it }
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        cleared.clear()
        store.noteAsk("com.example.ask")
        store.setMode("com.example.ask", AppAccess.Mode.Off)
        assertTrue(store.pending().isEmpty())
        assertEquals(listOf("com.example.ask"), cleared)
    }

    @Test
    fun choosingAskAgainKeepsThePendingRequestAndItsNotification() {
        // Review WR-08: the notification went while the request stayed, and never came back.
        val cleared = mutableListOf<String>()
        store.onCleared = { cleared += it }
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        assertTrue(store.noteAsk("com.example.ask"))
        cleared.clear()
        assertTrue(store.setMode("com.example.ask", AppAccess.Mode.Ask))
        assertTrue(cleared.isEmpty())
        assertEquals(listOf("com.example.ask"), store.pending().map { it.pkg })
        // A request from the default Ask is kept too when the owner picks Ask for that app.
        store.setDefault(AppAccess.Mode.Ask)
        assertTrue(store.noteAsk("com.example.other"))
        assertTrue(store.setMode("com.example.other", AppAccess.Mode.Ask))
        assertTrue(cleared.isEmpty())
        assertTrue(store.setMode("com.example.other", AppAccess.Mode.Auto))
        assertEquals(listOf("com.example.other"), cleared)
    }

    @Test
    fun aRequestADayOldIsPrunedOnReadAndItsNotificationCancelledOnce() {
        // Review WR-08: the request left the list on read, and its notification stayed.
        val cleared = mutableListOf<String>()
        store.onCleared = { cleared += it }
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        store.setMode("com.example.fresh", AppAccess.Mode.Ask)
        assertTrue(store.noteAsk("com.example.ask"))
        now += AppAccess.PENDING_TTL_MS - 1
        assertTrue(store.noteAsk("com.example.fresh"))
        cleared.clear()
        assertEquals(listOf("com.example.fresh", "com.example.ask"), store.pending().map { it.pkg })
        assertTrue(cleared.isEmpty())
        now += 1
        assertEquals(listOf("com.example.fresh"), store.pending().map { it.pkg })
        assertEquals(listOf("com.example.ask"), cleared)
        assertEquals(listOf("com.example.fresh"), store.pending().map { it.pkg })
        assertEquals(listOf("com.example.ask"), cleared)
        // Pruned in prefs as well, so a new store does not see it.
        assertEquals(listOf("com.example.fresh"), AppAccessStore(prefs) { now }.pending().map { it.pkg })
    }

    @Test
    fun grantSetsAutoOnlyForAPendingRequest() {
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        assertFalse(store.grant("com.example.ask"))
        store.noteAsk("com.example.ask")
        assertTrue(store.grant("com.example.ask"))
        assertEquals(AppAccess.Mode.Auto, store.mode("com.example.ask"))
        assertNull(store.answer("com.example.ask"))
        assertTrue(store.pending().isEmpty())
        assertFalse(store.grant("com.example.ask"))
        assertFalse(store.grant("com.example.never"))
    }

    @Test
    fun denyClearsTheRequestAndKeepsThePackageQuietForTenMinutes() {
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        store.noteAsk("com.example.ask")
        assertTrue(store.deny("com.example.ask"))
        assertTrue(store.pending().isEmpty())
        assertEquals(AppAccess.APP_ASK, store.answer("com.example.ask"))
        assertFalse(store.deny("com.example.ask"))
        now += 9 * 60_000L
        assertFalse(store.noteAsk("com.example.ask"))
        assertTrue(store.pending().isEmpty())
        now += 2 * 60_000L
        assertTrue(store.noteAsk("com.example.ask"))
        assertEquals(listOf("com.example.ask"), store.pending().map { it.pkg })
    }

    @Test
    fun thePrefsKeysAreDefaultModeAndPending() {
        store.setDefault(AppAccess.Mode.Ask)
        store.setMode("com.example.mail", AppAccess.Mode.Ask)
        store.noteAsk("com.example.mail")
        assertEquals(setOf("default", "mode.com.example.mail", "pending"), prefs.all.keys)
        assertEquals("Ask", prefs.getString("default", null))
        val pending = JSONArray(prefs.getString("pending", null))
        assertEquals(1, pending.length())
        val row = pending.getJSONObject(0)
        assertEquals(setOf("pkg", "at"), row.keys().asSequence().toSet())
        assertEquals("com.example.mail", row.getString("pkg"))
        assertEquals(now, row.getLong("at"))

        // A second store over the same prefs reads the same policy and requests back.
        val again = AppAccessStore(prefs) { now }
        assertEquals(AppAccess.Mode.Ask, again.policy.default)
        assertEquals(AppAccess.APP_ASK, again.answer("com.example.mail"))
        assertEquals(store.pending(), again.pending())
    }

    @Test
    fun withNoStoreEveryAppButAnAuthenticatorIsAuto() {
        AppAccess.use(null)
        for (pkg in listOf(
            "com.google.android.gm",
            "com.android.permissioncontroller",
            "com.example.bankapp",
            "com.google.android.youtube.kids",
            "com.whatsapp",
            "com.google.android.calendar",
            "com.example.mail",
        )) {
            assertNull(pkg, AppAccess.answer(pkg))
            assertNull(pkg, AppAccess.answerTarget(pkg))
        }
        for (pkg in listOf("com.google.android.gm", "com.example.bankapp", "com.google.android.youtube.kids")) {
            assertTrue(pkg, AppAccess.sensitive(pkg))
        }
        for (pkg in listOf("com.android.permissioncontroller", "com.whatsapp", "com.google.android.calendar", "com.example.mail")) {
            assertFalse(pkg, AppAccess.sensitive(pkg))
        }
    }

    @Test
    fun hiddenCoversOffOnly() {
        store.setMode("com.example.off", AppAccess.Mode.Off)
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        AppAccess.use(store)
        assertFalse(AppAccess.hidden("com.google.android.gm"))
        store.setMode("com.google.android.gm", AppAccess.Mode.Off)
        assertTrue(AppAccess.hidden("com.google.android.gm"))
        assertTrue(AppAccess.hidden("com.example.off"))
        assertFalse(AppAccess.hidden("com.example.ask"))
        assertFalse(AppAccess.hidden("com.example.mail"))
    }

    @Test
    fun aRefusalQueuesOnlyAnAsk() {
        store.setMode("com.example.off", AppAccess.Mode.Off)
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        AppAccess.use(store)
        AppAccess.noteRefusal("com.example.off", "click", AppAccess.APP_OFF, "ordinary")
        assertTrue(store.pending().isEmpty())
        AppAccess.noteRefusal("com.example.ask", "click", AppAccess.APP_ASK, "ordinary")
        assertEquals(listOf("com.example.ask"), store.pending().map { it.pkg })
    }

    @Test
    fun everyRefusalWritesOneAuditRowWithItsConsentWord() {
        val log = AuditLog(java.nio.file.Files.createTempDirectory("fsb-audit").toFile(), { it.run() }) { now }
        store.setMode("com.example.off", AppAccess.Mode.Off)
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        AppAccess.use(store)
        AuditLog.use(log)
        AppAccess.noteRefusal("com.google.android.gm", "click", AppAccess.NO_GO, "ordinary")
        AppAccess.noteRefusal("com.example.off", "open_tab", AppAccess.APP_OFF, "ordinary")
        AppAccess.noteRefusal("com.example.ask", "get_page_snapshot", AppAccess.APP_ASK, "read")
        val rows = log.entries()
        assertEquals(listOf("com.google.android.gm", "com.example.off", "com.example.ask"), rows.map { it.pkg })
        assertEquals(listOf("blocked", "off", "ask"), rows.map { it.consent })
        assertEquals(listOf(AppAccess.NO_GO, AppAccess.APP_OFF, AppAccess.APP_ASK), rows.map { it.outcome })
        assertEquals(listOf("click", "open_tab", "get_page_snapshot"), rows.map { it.tool })
        assertEquals(listOf("ordinary", "ordinary", "read"), rows.map { it.effect })
    }

    @Test
    fun aNotificationGrantNeedsNoLiveSessionOrTheOwnersTouch() {
        assertTrue(AppAccess.grantNow(sessionLive = false, ownerTouched = false))
        assertTrue(AppAccess.grantNow(sessionLive = true, ownerTouched = true))
        assertTrue(AppAccess.grantNow(sessionLive = false, ownerTouched = true))
        // The agent's own click on Grant never trips the latch.
        assertFalse(AppAccess.grantNow(sessionLive = true, ownerTouched = false))
    }

    @Test
    fun aGrantOrDenyFromTheNotificationIsRoutedByWhetherItIsPendingAndWhoTapped() {
        // Review WR-06: the one control that keeps the agent from granting itself access.
        val grant = AppAccess.ACTION_GRANT
        val deny = AppAccess.ACTION_DENY
        val pkg = "com.example.ask"
        fun route(action: String?, pending: Boolean, live: Boolean, touched: Boolean, name: String? = pkg) =
            AppAccess.routeRequest(action, name, pending, live, touched)
        // Grant now: no live session, or the owner's touch tripped the latch.
        assertEquals(AppAccess.RequestAnswer.Grant, route(grant, pending = true, live = false, touched = false))
        assertEquals(AppAccess.RequestAnswer.Grant, route(grant, pending = true, live = true, touched = true))
        // Open Rules: a live session and no touch, which is what the agent's own click on Grant looks like.
        assertEquals(AppAccess.RequestAnswer.OpenRules, route(grant, pending = true, live = true, touched = false))
        // Deny acts whoever tapped it.
        for (live in listOf(true, false)) for (touched in listOf(true, false)) {
            assertEquals(AppAccess.RequestAnswer.Deny, route(deny, pending = true, live = live, touched = touched))
        }
        // Stale: no longer pending, whichever was tapped and whoever tapped it.
        for (action in listOf(grant, deny)) for (live in listOf(true, false)) for (touched in listOf(true, false)) {
            assertEquals(AppAccess.RequestAnswer.Stale, route(action, pending = false, live = live, touched = touched))
        }
        // Anything else is ignored.
        assertEquals(AppAccess.RequestAnswer.Ignore, route(grant, pending = true, live = false, touched = true, name = null))
        assertEquals(AppAccess.RequestAnswer.Ignore, route("com.fullselfbrowsing.phone.KILL", pending = true, live = false, touched = true))
        assertEquals(AppAccess.RequestAnswer.Ignore, route(null, pending = true, live = false, touched = true))
    }

    @Test
    fun aRequestNamesOnlyAPackage() {
        assertEquals("com.example.mail", AppAccess.requestPackage("com.example.mail"))
        assertNull(AppAccess.requestPackage(null))
        assertNull(AppAccess.requestPackage("bad pkg"))
        assertNull(AppAccess.requestPackage("com.example.mail/x"))
        assertNull(AppAccess.requestPackage(""))
        assertTrue(AppAccess.ACTION_GRANT != AppAccess.ACTION_DENY)
        for (name in listOf(AppAccess.ACTION_GRANT, AppAccess.ACTION_DENY, AppAccess.EXTRA_OPEN_RULES)) {
            assertTrue(name, name.startsWith("com.fullselfbrowsing.phone."))
        }
    }

    @Test
    fun grantAndDenyWriteOneRowOnlyWhenTheyActed() {
        val log = AuditLog(java.nio.file.Files.createTempDirectory("fsb-audit").toFile(), { it.run() }) { now }
        store.setMode("com.example.ask", AppAccess.Mode.Ask)
        store.setMode("com.example.other", AppAccess.Mode.Ask)
        assertTrue(store.noteAsk("com.example.ask"))
        assertTrue(store.noteAsk("com.example.other"))

        assertTrue(AppAccess.resolve(store, log, "com.example.ask", grant = true))
        assertEquals(AppAccess.Mode.Auto, store.mode("com.example.ask"))
        val granted = log.entries().single()
        assertEquals(listOf("com.example.ask", "grant", "ordinary", "granted", "ok"),
            listOf(granted.pkg, granted.tool, granted.effect, granted.consent, granted.outcome))

        now += 1
        assertTrue(AppAccess.resolve(store, log, "com.example.other", grant = false))
        assertEquals(AppAccess.Mode.Ask, store.mode("com.example.other"))
        val denied = log.entries().last()
        assertEquals(listOf("com.example.other", "deny", "denied", "ok"), listOf(denied.pkg, denied.tool, denied.consent, denied.outcome))

        // Nothing pending: nothing happens and nothing is written.
        now += AuditLog.REPEAT_MS
        assertFalse(AppAccess.resolve(store, log, "com.example.other", grant = true))
        assertFalse(AppAccess.resolve(store, log, "com.example.mail", grant = false))
        assertFalse(AppAccess.resolve(store, null, "com.example.mail", grant = true))
        assertEquals(2, log.entries().size)
        assertEquals(AppAccess.Mode.Ask, store.mode("com.example.other"))
    }

    @Test
    fun theConsentWordForEachAnswer() {
        assertEquals("auto", AppAccess.consentFor(null))
        assertEquals("blocked", AppAccess.consentFor(AppAccess.NO_GO))
        assertEquals("off", AppAccess.consentFor(AppAccess.APP_OFF))
        assertEquals("ask", AppAccess.consentFor(AppAccess.APP_ASK))
        assertEquals(setOf("no_go", "app_off", "app_ask"), AppAccess.ACCESS_CODES)
    }
}

/** A SharedPreferences held in memory, for tests of [AppAccessStore]. Editors apply on apply() or commit(). */
class MemoryPrefs : SharedPreferences {
    private val values = LinkedHashMap<String, Any?>()

    override fun getAll(): Map<String, *> = synchronized(values) { LinkedHashMap(values) }
    override fun getString(key: String?, defValue: String?): String? = synchronized(values) { values[key] as? String ?: defValue }
    @Suppress("UNCHECKED_CAST")
    override fun getStringSet(key: String?, defValues: Set<String>?): Set<String>? =
        synchronized(values) { values[key] as? Set<String> ?: defValues }
    override fun getInt(key: String?, defValue: Int): Int = synchronized(values) { values[key] as? Int ?: defValue }
    override fun getLong(key: String?, defValue: Long): Long = synchronized(values) { values[key] as? Long ?: defValue }
    override fun getFloat(key: String?, defValue: Float): Float = synchronized(values) { values[key] as? Float ?: defValue }
    override fun getBoolean(key: String?, defValue: Boolean): Boolean = synchronized(values) { values[key] as? Boolean ?: defValue }
    override fun contains(key: String?): Boolean = synchronized(values) { key in values }
    override fun edit(): SharedPreferences.Editor = MemoryEditor()
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

    private inner class MemoryEditor : SharedPreferences.Editor {
        private val changes = LinkedHashMap<String, Any?>()
        private var clearAll = false

        override fun putString(key: String, value: String?) = also { changes[key] = value }
        override fun putStringSet(key: String, values: Set<String>?) = also { changes[key] = values?.toSet() }
        override fun putInt(key: String, value: Int) = also { changes[key] = value }
        override fun putLong(key: String, value: Long) = also { changes[key] = value }
        override fun putFloat(key: String, value: Float) = also { changes[key] = value }
        override fun putBoolean(key: String, value: Boolean) = also { changes[key] = value }
        override fun remove(key: String) = also { changes[key] = null }
        override fun clear() = also { clearAll = true }
        override fun commit(): Boolean {
            apply()
            return true
        }

        override fun apply() {
            synchronized(values) {
                if (clearAll) values.clear()
                changes.forEach { (key, value) -> if (value == null) values.remove(key) else values[key] = value }
            }
        }
    }
}
