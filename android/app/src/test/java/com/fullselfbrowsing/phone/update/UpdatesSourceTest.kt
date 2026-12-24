package com.fullselfbrowsing.phone.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * What only Android can run in the updater, held in its source (quick task 261223-uld): what it asks Android for, who can
 * reach it, that no screen opens by itself, and that an install stays out of an agent's way.
 */
class UpdatesSourceTest {
    private val app = "android/app/src/main"
    private val phone = "$app/java/com/fullselfbrowsing/phone"
    private val manifest by lazy { updateSource("$app/AndroidManifest.xml") }
    private val updates by lazy { code("Updates.kt") }

    private fun code(name: String): String = updateSource("$phone/update/$name")
        .replace(Regex("/\\*[\\s\\S]*?\\*/"), "").lines().joinToString("\n") { it.substringBefore(" // ").let { l -> if (l.trim().startsWith("//")) "" else l } }

    private fun body(source: String, opener: String): String {
        assertEquals(opener, 1, source.split(opener).size - 1)
        return source.substringAfter(opener).substringBefore("\n    }\n")
    }

    private fun inOrder(source: String, vararg steps: String) {
        val at = steps.map { source.indexOf(it) }
        assertTrue(steps.zip(at).toString(), at.all { it >= 0 } && at.zipWithNext().all { (a, b) -> a < b })
    }

    @Test
    fun theManifestAsksForWhatAnUpdateNeedsAndNoMore() {
        for (needed in listOf("ACCESS_NETWORK_STATE", "REQUEST_INSTALL_PACKAGES", "UPDATE_PACKAGES_WITHOUT_USER_ACTION")) {
            assertEquals(needed, 1, Regex("<uses-permission android:name=\"android\\.permission\\.$needed\"").findAll(manifest).count())
        }
        for (never in listOf("RECEIVE_BOOT_COMPLETED", "REQUEST_DELETE_PACKAGES", "\"android.permission.INSTALL_PACKAGES\"", "WRITE_EXTERNAL_STORAGE")) {
            assertFalse(never, manifest.contains(never))
        }
        val job = manifest.substringAfter("android:name=\"com.fullselfbrowsing.phone.update.UpdateJob\"").substringBefore("/>")
        assertTrue(job.contains("android:permission=\"android.permission.BIND_JOB_SERVICE\""))
        assertTrue(job.contains("android:exported=\"false\""))
        val receiver = manifest.substringAfter("android:name=\"com.fullselfbrowsing.phone.update.UpdateReceiver\"").substringBefore("</receiver>")
        assertTrue(receiver.substringBefore(">").contains("android:exported=\"false\""))
        // Its own action is not in the filter: only FSB's own PendingIntent, which names the class, brings an answer.
        assertEquals(listOf("android.intent.action.MY_PACKAGE_REPLACED"),
            Regex("<action android:name=\"([^\"]+)\"").findAll(receiver).map { it.groupValues[1] }.toList())
    }

    @Test
    fun androidIsAskedForNoTapAndGivenAnFsbOnly() {
        val installer = code("UpdateInstaller.kt")
        val write = installer.substringAfter("fun write(context: Context, apk: File): Int? = runCatching {").substringBefore("}.getOrNull()")
        inOrder(write, "mySessions.forEach", "setAppPackageName(context.packageName)", "setSize(apk.length())",
            "if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)",
            "createSession(params)", "fsync(out)")
        assertFalse("writing installs nothing", write.contains("commit("))
        assertTrue(installer.contains("Intent(context, UpdateReceiver::class.java)"))
        // The one way to Android's installer is through Updates.hand, and each caller has the file from Updater.bring,
        // which has read its signature.
        val callers = File(System.getProperty("fsb.repo.root")!!, phone).walk().filter { it.extension == "kt" }
            .filter { it.readText().contains(Regex("UpdateInstaller\\.(write|commit)\\(")) }.map { it.name }.toList()
        assertEquals(listOf("Updates.kt"), callers)
        assertEquals("its declaration, the tap's and the idle job's", 3, Regex("\\bhand\\(").findAll(updates).count())
        assertTrue(updates.contains("val apk = updater.bringNewest() ?: return@run"))
        // The idle job names no network, so it takes only what is here.
        assertTrue(updates.contains("val apk = updater.waiting() ?: return false"))
    }

    @Test
    fun theAgentAndTheOwnerAreAskedForAgainRightBeforeTheInstall() {
        val hand = body(updates, "private fun hand(app: Context, updater: Updater, apk: File, byOwner: Boolean, still: () -> Boolean): Boolean {")
        // The version is on disk before the install, which ends this process.
        inOrder(hand, "UpdateInstaller.write(app, apk)", "!still()", "UpdateInstaller.letGo(app, session)", "handed = session",
            "store.installing = release.code", "UpdateInstaller.commit(app, session, byOwner)")
        assertTrue(body(updates, "private fun quietly(app: Context, updater: Updater, run: Run): Boolean {")
            .contains("byOwner = false) { !run.over && next(app, updater) == Next.Install }"))
        val tap = body(updates, "fun install(app: Context) = run(app) { updater ->")
        inOrder(tap, "if (agentAtWork()) return@run refuse(UpdateStatus.Problem.AgentAtWork)", "updater.bringNewest()",
            "byOwner = true) { !agentAtWork() }) refuse(UpdateStatus.Problem.AgentAtWork)")
    }

    @Test
    fun anAgentAtWorkIsEveryWayOneCanBe() {
        val service = updateSource("$phone/PhoneAccessibilityService.kt")
        val busy = service.substringAfter("internal fun agentAtWork(): Boolean").substringBefore("\n\n")
        for (one in listOf("bridge.lease.inUse(", "protectedSession.state.live", "supervisor.gate.isPending", "triggers.watching()")) {
            assertTrue(one, busy.contains(one))
        }
    }

    @Test
    fun onlyTheOwnersOwnNoIsTakenAsOne() {
        // Android gives Play Protect's no the same status as the owner's, so it counts as theirs only for a question shown.
        val answered = body(updates, "fun answered(app: Context, status: Int, session: Int, byOwner: Boolean, question: Intent?) {")
        assertTrue(answered.contains("status == PackageInstaller.STATUS_FAILURE_ABORTED && session == asked -> shown.value = updater.rest()"))
        inOrder(answered, "asked = session", "startActivity(", "if (handed != 0 && session != handed) return@run", "handed = -1",
            "UpdateInstaller.letGo(app, session)", "if (byOwner) store.told = 0L", "store.failed = code", "if (!byOwner) tell(app, updater)")
        // What FSB is now has a notification of its own, which the next look does not take away.
        val notifier = code("UpdateNotifier.kt")
        assertTrue(notifier.contains("?.cancel(READY)"))
        assertFalse(notifier.contains("cancel(UPDATED)"))
    }

    @Test
    fun workThatBreaksLeavesNoStepOnThePage() {
        val attempt = body(updates, "private fun attempt(app: Context, work: (Updater) -> Unit) {")
        inOrder(attempt, "runCatching { work(updater) }.onFailure {", "val rest = updater.rest()", "shown.value =")
        assertEquals("a tap's work and a job's go through it", 3, Regex("\\battempt\\(app").findAll(updates).count())
    }

    @Test
    fun noScreenOpensByItself() {
        val all = File(System.getProperty("fsb.repo.root")!!, "$phone/update").listFiles()!!.map { it.name }
        assertEquals(listOf("Updates.kt"), all.filter { code(it).contains("startActivity(") })
        assertEquals(1, updates.split("startActivity(").size - 1)
        val answered = body(updates, "fun answered(app: Context, status: Int, session: Int, byOwner: Boolean, question: Intent?) {")
        assertTrue(answered.trim().startsWith(
            "if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && byOwner && question != null && ConsentActivity.showing) {"))
        // Its notification makes no sound and has no full screen.
        val notifier = code("UpdateNotifier.kt")
        assertTrue(notifier.contains("NotificationManager.IMPORTANCE_LOW"))
        assertFalse(notifier.contains("setFullScreenIntent"))
    }

    @Test
    fun theJobsKeepOffMobileDataAndOutOfTheWay() {
        val job = code("UpdateJob.kt")
        val daily = body(job.replace("\n        }\n", "\n    }\n"), "fun daily(context: Context) {")
        inOrder(daily, "if (jobs.getPendingJob(DAILY) != null) return", "setPeriodic(DAY_MS)",
            "setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)", "setRequiresBatteryNotLow(true)")
        val idle = body(job.replace("\n        }\n", "\n    }\n"), "fun idle(context: Context) {")
        assertTrue(idle.contains("setRequiresDeviceIdle(true)"))
        // Android refuses an idle job with a backoff of its own.
        assertFalse(job.contains("setBackoffCriteria"))
        assertTrue(body(updates, "private fun follow(app: Context, updater: Updater) {").trim().startsWith("if (!auto(app)) return UpdateJob.none(app)"))
        assertTrue(body(updates, "private fun daily(app: Context, updater: Updater, run: Run) {").trim().startsWith("if (!auto(app) ||"))
    }

    @Test
    fun aBuildWithAnotherKeyDoesNothing() {
        assertTrue(updates.contains("UpdateCheck.installed(app)?.takeIf(UpdateCheck::updatesItself) ?: return null"))
        // The row is drawn only where the updater is.
        val home = updateSource("$phone/shell/SettingsTab.kt")
        assertTrue(home.contains("Updates.offered.collectAsState()"))
        assertTrue(home.substringBefore("open(SettingsRoute.Updates)").substringAfter("open(SettingsRoute.Privacy)").contains("if (updates) {"))
        assertTrue(updateSource("$phone/FsbApplication.kt").contains("Updates.start(this)"))
    }

    @Test
    fun itTalksToGithubAloneAndLogsNothing() {
        for (file in File(System.getProperty("fsb.repo.root")!!, "$phone/update").listFiles()!!) {
            val text = file.readText()
            assertTrue(file.name, text.codePoints().allMatch { it < 0x2190 })
            assertFalse("${file.name} logs", Regex("\\bLog\\.[deiwv]\\(|println\\(").containsMatchIn(text))
            for (url in Regex("https?://[^\"\\s)]+").findAll(code(file.name)).map { it.value }) {
                assertTrue("${file.name} $url", url.startsWith("https://api.github.com/repos/fullselfbrowsing/FSB-for-Android/") || url == "https://github.com/")
            }
        }
    }
}
