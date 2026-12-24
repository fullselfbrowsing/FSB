package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ConsentShellTest {
    @Test
    fun everyPairingIsWithANearbyTerminal() {
        assertEquals("Nearby terminal", ConsentCopy.agentLabel)
    }

    @Test
    fun aFailedWifiPairTellsThePersonToScanAFreshCode() {
        assertEquals("Could not reach the computer on this Wi-Fi. Scan a fresh code.", ConsentCopy.pairFailed)
    }

    @Test
    fun wifiPairingAddsNoPermissionAndNoCleartextRule() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        assertFalse(manifest.contains("CHANGE_WIFI_MULTICAST_STATE"))
        assertFalse(manifest.contains("NEARBY_WIFI_DEVICES"))
        assertFalse(manifest.contains("ACCESS_FINE_LOCATION"))
        val network = repoFile("android/app/src/main/res/xml/network_security_config.xml").readText()
        // Cleartext stays limited to loopback. The Wi-Fi path is TLS.
        assertTrue(network.contains("127.0.0.1"))
        assertFalse(network.contains("192.168"))
        assertFalse(Regex("cleartextTrafficPermitted=\"true\"").findAll(network).count() > 1)
    }

    @Test
    fun productAccentIsNotTheOverlayAccent() {
        assertEquals("ff6b35", FsbTokens.productAccent)
        assertEquals("ff8c00", FsbTokens.overlayAccent)
        assertNotEquals(FsbTokens.productAccent, FsbTokens.overlayAccent)
        assertFalse(FsbTokens.dynamicColor)
    }

    @Test
    fun serviceXmlHasTheRequiredFlags() {
        val xml = repoFile("android/app/src/main/res/xml/accessibility_service_config.xml").readText()
        assertTrue(xml.contains("canRetrieveWindowContent"))
        assertTrue(xml.contains("canPerformGestures"))
        assertTrue(xml.contains("canTakeScreenshot"))
        assertTrue(xml.contains("flagRetrieveInteractiveWindows"))
        assertTrue(xml.contains("flagReportViewIds"))
        assertFalse(xml.contains("is" + "Accessibility" + "Tool"))
        assertFalse(xml.contains("flagInputMethodEditor"))
        assertFalse(xml.contains("flagRequest" + "FilterKeyEvents"))
    }

    @Test
    fun manifestQueriesLauncherAndKeepsCleartextLocal() {
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains("com.fullselfbrowsing.phone"))
        assertTrue(manifest.contains("android.intent.action.MAIN"))
        assertTrue(manifest.contains("android.intent.category.LAUNCHER"))
        assertTrue(manifest.contains("connectedDevice"))
        assertTrue(manifest.contains("accessibility_service_config"))
        assertFalse(manifest.contains("usesCleartextTraffic"))
        assertFalse(manifest.contains("is" + "Accessibility" + "Tool"))
        assertFalse(manifest.contains("QUERY_" + "ALL_" + "PACKAGES"))
    }

    @Test
    fun cameraSettingsAreOpenedUnderTheSamePermissionFlagAsThePrompt() {
        // App info's Permissions page is the permission controller, so agent requests are refused while it shows. The
        // onboarding's camera question and App info are ConsentActivity's (Phase 12, D-20). The activity cannot run in a
        // unit test, so where the question opens and closes is pinned here; when it closes by itself is CameraAskTest's.
        val consent = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt").readText()
        val opens = "cameraAskOpenedAt = SystemClock.elapsedRealtime()"
        val closes = "cameraAskOpenedAt = 0L"
        val opener = consent.substringAfter("internal fun openCameraSettings() {").substringBefore("\n    }\n")
        val launch = opener.indexOf("ACTION_APPLICATION_DETAILS_SETTINGS")
        // App info sends no answer back, so the question closes by focus, which needs an answer counted as received, or
        // at the time limit.
        assertTrue(opener.indexOf("permissionResultReceived = true") in 0 until launch)
        assertTrue(opener.indexOf(opens) in 0 until launch)
        // A page that cannot open leaves nothing open.
        val unopened = opener.substringAfter("catch (")
        assertTrue(unopened.contains(closes))
        assertTrue(unopened.contains("SettingsCopy.NO_SETTINGS_PAGE"))
        assertEquals(1, Regex("ACTION_APPLICATION_DETAILS_SETTINGS").findAll(consent).count())
        // The question: open before the launch, and a launch that fails is answered as refused for good, not
        // thrown out of the click into the process the accessibility service shares (review B-IN-05).
        val asker = consent.substringAfter("internal fun requestCamera() {").substringBefore("\n    }\n")
        val ask = asker.indexOf("cameraPermission.launch(Manifest.permission.CAMERA)")
        assertTrue(asker.indexOf("permissionResultReceived = false") in 0 until asker.indexOf(opens))
        assertTrue(asker.indexOf(opens) in 0 until ask)
        val failed = asker.substringAfter("catch (")
        for (step in listOf(closes, "permissionResultReceived = true", "cameraAnswered(false, true)")) {
            assertTrue(step, failed.contains(step))
        }
        assertFalse(Regex("\\bthrow\\b").containsMatchIn(asker))
        assertFalse(Regex("\\bthrow\\b").containsMatchIn(opener))
        // The answer, with focus: the question closes once an answer has come and this screen has focus again.
        val answer = consent.substringAfter("private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->")
            .substringBefore("\n    }\n")
        assertTrue(answer.contains("permissionResultReceived = true"))
        assertTrue(answer.contains("if (hasWindowFocus()) $closes"))
        // Refused for good by the answer's rationale, after a refusal (review IN-55): aCameraDismissedIsAskedAgain.
        assertTrue(answer.contains("onboarding.cameraAnswered(granted, CameraAsk.forGood(granted, rationale, refusedBefore))"))
        assertTrue(consent.contains("if (hasFocus && permissionResultReceived) $closes"))
        // Kept across a configuration change from the time it opened, as the notification ask is, and closed when the
        // screen goes for good (review WR-54).
        for (line in listOf("outState.putLong(CAMERA_ASK, cameraAskOpenedAt)",
            "outState.putBoolean(CAMERA_RESULT, permissionResultReceived)",
            "savedInstanceState?.getLong(CAMERA_ASK, 0L)?.takeIf { it > 0L }?.let { cameraAskOpenedAt = it }",
            "permissionResultReceived = savedInstanceState?.getBoolean(CAMERA_RESULT) == true",
            "private const val CAMERA_ASK = \"camera-ask-opened-at\"",
            "private const val CAMERA_RESULT = \"camera-permission-result\"",
            "@Volatile private var cameraAskOpenedAt = 0L")) {
            assertTrue(line, consent.contains(line))
        }
        val destroy = consent.substringAfter("override fun onDestroy() {").substringBefore("\n    }\n")
        assertTrue(destroy.contains("if (!isChangingConfigurations) $closes"))
        // The flag the service reads is the open window, never past its limit, and nothing sets it but the open time:
        // two opens, the restore, and five closes, every place the old flag was cleared (review WR-54).
        assertTrue(consent.contains("internal val awaitingCameraPermission: Boolean\n            get() = CameraAsk.open(cameraAskOpenedAt, SystemClock.elapsedRealtime())"))
        assertFalse(Regex("awaitingCameraPermission\\s*=").containsMatchIn(consent))
        assertFalse(consent.contains("CAMERA_REQUEST"))
        val writes = Regex("(?<!var )cameraAskOpenedAt = ([^\\n]+)").findAll(consent).map { it.groupValues[1].trim() }.toList()
        assertEquals(writes.toString(), 2, writes.count { it == "SystemClock.elapsedRealtime()" })
        assertEquals(writes.toString(), 5, writes.count { it == "0L" })
        assertEquals(writes.toString(), 8, writes.size)
        // The Pair step reaches both only through the activity's actions.
        assertTrue(consent.contains("askCamera = ::requestCamera"))
        assertTrue(consent.contains("cameraSettings = ::openCameraSettings"))
    }

    @Test
    fun aSecondCameraAskWaitsForTheFirstAnswer() {
        // Review WR-53: Android answers a request made while one is open at once, as a cancellation, which would close
        // the question under the real prompt and show Shut. The activity cannot run in a unit test, so the guard is
        // pinned: one per screen, so no stale flag of another screen can block an ask; checked before anything changes;
        // and cleared by the answer, first, and by a launch that failed.
        val consent = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt").readText()
        val declared = consent.indexOf("    private var cameraAsking = false\n")
        assertTrue(declared in 0 until consent.indexOf("companion object {"))
        assertEquals(1, Regex("var cameraAsking").findAll(consent).count())
        val asker = consent.substringAfter("internal fun requestCamera() {").substringBefore("\n    }\n")
        val body = asker.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }
        assertEquals("if (cameraAsking) return", body.first())
        assertEquals("cameraAsking = true", body[1])
        assertTrue(asker.indexOf("cameraAsking = true") < asker.indexOf("cameraPermission.launch("))
        assertTrue(asker.substringAfter("catch (").contains("cameraAsking = false"))
        val answer = consent.substringAfter("private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->")
            .substringBefore("\n    }\n")
        assertEquals("cameraAsking = false", answer.lines().map { it.trim() }.first { it.isNotEmpty() && !it.startsWith("//") })
    }

    /**
     * Review IN-55: a dismissed camera prompt comes back as a refusal for good does, with no rationale, and Android asks
     * again. Which answer is which is CameraAskTest's; the activity cannot run in a unit test, so how it reads Android's
     * rationale and keeps the refusal is pinned here.
     */
    @Test
    fun aCameraDismissedIsAskedAgain() {
        val consent = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt").readText()
        val answer = consent.substringAfter("private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->")
            .substringBefore("\n    }\n")
        // The rationale after the answer, and the refusal kept before it: read, then written, then the answer applied.
        val order = listOf(
            "val rationale = !granted && shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)",
            "val refusedBefore = cameraRefused",
            "cameraRefused = CameraAsk.refusedAfter(granted, rationale, refusedBefore)",
            "onboarding.cameraAnswered(granted, CameraAsk.forGood(granted, rationale, refusedBefore))",
        ).map { answer.indexOf(it) }
        assertTrue(order.toString(), order.first() >= 0 && order.zipWithNext().all { (a, b) -> a < b })
        // A rationale before the prompt is a refusal made elsewhere, kept after the guard and before the launch.
        val asker = consent.substringAfter("internal fun requestCamera() {").substringBefore("\n    }\n")
        val before = asker.indexOf("if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) cameraRefused = true")
        assertTrue(before in asker.indexOf("cameraAsking = true") until asker.indexOf("cameraPermission.launch("))
        // A prompt that cannot open still shows Shut, with App info.
        assertTrue(asker.substringAfter("catch (").contains("onboarding.cameraAnswered(false, true)"))
        // Kept in the handset prefs, which nothing clears (NotificationAskTest), and nowhere else.
        assertTrue(consent.contains("get() = getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE).getBoolean(CameraAsk.REFUSED_KEY, false)"))
        assertTrue(consent.contains("set(value) = getSharedPreferences(NotificationAsk.PREFS, MODE_PRIVATE).edit().putBoolean(CameraAsk.REFUSED_KEY, value).apply()"))
        val main = repoFile("android/app/src/main/java")
        val users = main.walk().filter { it.isFile && it.readText().contains("REFUSED_KEY") }.map { it.name }.toSet()
        assertEquals(setOf("CameraAsk.kt", "ConsentActivity.kt"), users)
        assertEquals(1, Regex("shouldShowRequestPermissionRationale\\(Manifest\\.permission\\.CAMERA\\)\\) cameraRefused = true")
            .findAll(consent).count())
    }

    /**
     * Review IN-55 again, in the vault's card scan: it asks for the same permission, so it reads a dismissed prompt by the
     * same rule, and its refusals and the onboarding's are one stored flag (261223-pzw).
     */
    @Test
    fun aCardScanCameraDismissedIsAskedAgain() {
        val scan = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/CardScanScreen.kt").readText()
        // The flag is the activity's: this file may not touch preferences (VaultTabSourceTest).
        assertTrue(scan.contains("val activity = LocalActivity.current as? ConsentActivity"))
        val answer = scan.substringAfter("val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {")
            .substringBefore("\n    }\n")
        val order = listOf(
            "asking = false",
            "val rationale = !it && activity?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == true",
            "val refusedBefore = activity?.cameraRefused == true",
            "activity?.cameraRefused = CameraAsk.refusedAfter(it, rationale, refusedBefore)",
            "blocked = CameraAsk.forGood(it, rationale, refusedBefore)",
        ).map { answer.indexOf(it) }
        assertTrue(order.toString(), order.first() >= 0 && order.zipWithNext().all { (a, b) -> a < b })
        // One ask for the first prompt and the button. A second while a prompt opens would lose its answer (WR-53).
        val asker = scan.substringAfter("fun askCamera() {").substringBefore("\n    }\n")
        val steps = listOf(
            "if (asking) return",
            "asking = true",
            "if (activity?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == true) activity.cameraRefused = true",
            "ask.launch(Manifest.permission.CAMERA)",
        ).map { asker.indexOf(it) }
        assertTrue(steps.toString(), steps.first() >= 0 && steps.zipWithNext().all { (a, b) -> a < b })
        assertEquals("one launch, behind the guard", 1, Regex("ask\\.launch\\(").findAll(scan).count())
        assertTrue(scan.contains("if (!granted) askCamera()"))
        assertTrue(scan.contains("if (blocked) openCameraSettings(context) else askCamera()"))
        // No rationale alone is not a refusal for good.
        assertFalse(scan.contains("(Manifest.permission.CAMERA) == false"))
    }

    /**
     * Review WR-56: every launch of the app reaches an open screen in place. CLEAR_TOP without SINGLE_TOP finishes a
     * standard screen and starts a new one, which loses an open onboarding and its pairing. A source pin, because only
     * Android reads launch flags. StartedScreensTest covers the count the service reads as `ConsentActivity.showing`.
     */
    @Test
    fun everyLaunchOfTheAppReachesAnOpenScreenInPlace() {
        val main = repoFile("android/app/src/main/java")
        val senders = main.walk().filter { it.isFile && it.extension == "kt" }.flatMap { file ->
            val text = file.readText()
            Regex("""Intent\(\w+, ConsentActivity::class\.java\)""").findAll(text).map { found ->
                val statement = text.substring(found.range.last + 1).substringBefore("\n\n")
                file.name to statement.substringAfter(".addFlags(", "").substringBefore(")").replace(Regex("\\s+"), " ").trim()
            }
        }.toList()
        assertEquals(setOf("AgentNotifier.kt", "PhoneAccessibilityService.kt", "RequestNotifier.kt", "UpdateNotifier.kt"),
            senders.map { it.first }.toSet())
        for ((file, flags) in senders) {
            assertEquals(file, "Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP",
                flags.removeSuffix(","))
        }
        // The notification's own request code: under FLAG_UPDATE_CURRENT, a record from an older build keeps its flags.
        val notifier = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/indicator/AgentNotifier.kt").readText()
        assertTrue(notifier.contains("PendingIntent.getActivity(service, CONTROLS_REQUEST,"))
        assertTrue(notifier.contains("private const val CONTROLS_REQUEST = 7\n"))
        assertFalse(notifier.contains("getActivity(service, 2,"))
        // An open screen given an intent that is neither a Safeguard nor an Updates request only takes it as its intent: an open
        // onboarding stays on its step.
        val consent = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt").readText()
        val newIntent = consent.substringAfter("override fun onNewIntent(intent: Intent) {").substringBefore("\n    }\n")
        assertEquals(listOf("super.onNewIntent(intent)", "setIntent(intent)", "openRulesFrom(intent)", "openUpdatesFrom(intent)",
            "askUnlockFrom(intent)"),
            newIntent.lines().map { it.trim() }.filter { it.isNotEmpty() })
        assertEquals("if (intent?.getBooleanExtra(AppAccess.EXTRA_OPEN_RULES, false) == true) rulesRequest += 1",
            consent.substringAfter("private fun openRulesFrom(intent: Intent?) {").substringBefore("\n    }\n").trim())
        assertEquals("if (intent?.getBooleanExtra(EXTRA_OPEN_UPDATES, false) == true) updatesRequest += 1",
            consent.substringAfter("private fun openUpdatesFrom(intent: Intent?) {").substringBefore("\n    }\n").trim())
    }

    @Test
    fun noPagePromisesMoreThanTheRulesDo() {
        // Review IN-08: the owner can switch every app, and a launcher icon can still open one that is Off. The
        // Overview's "Kept from the agent" row went with the redesign (Phase 11).
        val consent = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt").readText()
        val panel = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/OverviewTab.kt").readText()
        for (gone in listOf("Never opened by the agent", "always blocked", "a blocked app comes to the front", "would stop the agent")) {
            assertFalse(gone, TestWords.english.every().any { it.contains(gone) })
            for (page in listOf(consent, panel)) assertFalse(gone, page.contains(gone))
        }
        val readme = repoFile("android/README.md").readText()
        assertFalse(readme.contains("new apps follow a default"))
        assertTrue(readme.contains("an app you have not set follows a default you choose"))
        // Quick task 261216-pn4: every app is Auto out of the box, nothing is blocked, and the shade's limit is
        // stated once, in the README.
        assertFalse(readme.contains("The permission screen and the package installer are always blocked."))
        assertTrue(readme.contains("Off or Ask"))
        assertEquals(1, readme.lines().count { it.contains("shade") })
        // TS-CONSENT: the Allow step's fact says where the agent may act (Phase 12), and no more than the rules do.
        assertFalse(OnboardingCopy.FACT_TAPS_TEXT.contains("always blocked"))
        assertFalse(OnboardingCopy.FACT_TAPS_TEXT.contains("start Off"))
        val ask = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/NotificationAsk.kt").readText()
        assertFalse(ask.contains("always blocked"))
        assertFalse(ask.contains("would stop the agent"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root")
            ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
