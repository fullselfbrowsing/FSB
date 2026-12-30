package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AuditLog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class RulesCopyTest {
    private val own = "com.fullselfbrowsing.phone"

    @Test fun appRowsGroupAPackagesLauncherNamesAndDropThisApp() {
        val rows = RulesCopy.appRows(listOf(
            Launchable("com.example.dialer", "Phone"),
            Launchable("com.example.dialer", "Contacts"),
            Launchable("com.example.dialer", "Phone"),
            Launchable(own, "FSB"),
            Launchable("com.example.zebra", "zebra"),
            Launchable("com.example.apple", "Apple"),
            Launchable("com.example.blank", "  "),
        ), own)
        assertEquals(listOf(
            RulesCopy.AppRow("com.example.apple", "Apple"),
            RulesCopy.AppRow("com.example.blank", "com.example.blank"),
            RulesCopy.AppRow("com.example.dialer", "Phone / Contacts"),
            RulesCopy.AppRow("com.example.zebra", "zebra"),
        ), rows)
        assertTrue(rows.none { it.pkg == own })
    }

    @Test fun appRowsSortByLabelIgnoringCaseThenByPackage() {
        val rows = RulesCopy.appRows(listOf(
            Launchable("com.b", "mail"),
            Launchable("com.a", "Mail"),
            Launchable("com.c", "Calendar"),
        ), own)
        assertEquals(listOf("com.c", "com.a", "com.b"), rows.map { it.pkg })
    }

    @Test fun searchMatchesLabelsIgnoringCaseAndNeverPackageNames() {
        val rows = listOf(RulesCopy.AppRow("com.google.android.gm", "Gmail"),
            RulesCopy.AppRow("com.example.maps", "Maps"))
        assertEquals(listOf("Gmail"), RulesCopy.search(rows, "GMA").map { it.label })
        assertEquals(listOf("Gmail"), RulesCopy.search(rows, "  mail ").map { it.label })
        assertEquals(emptyList<RulesCopy.AppRow>(), RulesCopy.search(rows, "com.google"))
        assertEquals(emptyList<RulesCopy.AppRow>(), RulesCopy.search(rows, "example"))
        assertEquals(rows, RulesCopy.search(rows, ""))
        assertEquals(rows, RulesCopy.search(rows, "   "))
    }

    @Test fun askedAgoReadsInMinutesThenHours() {
        val now = 10_000_000L
        assertEquals("asked just now", RulesCopy.askedAgo(now, now))
        assertEquals("asked just now", RulesCopy.askedAgo(now - 59_000, now))
        assertEquals("asked 1 min ago", RulesCopy.askedAgo(now - 60_000, now))
        assertEquals("asked 2 min ago", RulesCopy.askedAgo(now - 120_000, now))
        assertEquals("asked 59 min ago", RulesCopy.askedAgo(now - 59 * 60_000, now))
        assertEquals("asked 1 hour ago", RulesCopy.askedAgo(now - 60 * 60_000, now))
        assertEquals("asked 3 hours ago", RulesCopy.askedAgo(now - 3 * 3_600_000, now))
        assertEquals("asked just now", RulesCopy.askedAgo(now + 3_600_000, now))
    }

    @Test fun theExportFileNameCarriesTheUtcDate() {
        assertEquals("fsb-phone-audit-1970-01-01.json", RulesCopy.exportFileName(0L))
        // 2026-12-16 23:30 UTC stays on the 16th whatever the phone's zone.
        assertEquals("fsb-phone-audit-2026-12-16.json", RulesCopy.exportFileName(1_797_463_800_000L))
    }

    @Test fun anAuditLineJoinsTimeAppToolConsentAndOutcome() {
        val entry = AuditLog.Entry(0L, "com.example.mail", "click", "ordinary", "ask", "app_ask")
        assertEquals("10:42 · Mail · click · ask · app_ask", RulesCopy.auditLine("10:42", "Mail", entry))
    }

    @Test fun badgesNameOnlyTheSensitiveApps() {
        // Quick task 261216-pn4 (D-04): Sensitive is the only badge, a hint only. The two system screens have none.
        for (pkg in listOf(
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
            "com.android.packageinstaller",
            "com.google.android.packageinstaller",
        )) {
            assertNull(pkg, RulesCopy.badge(pkg))
        }
        for (pkg in listOf("com.google.android.gm", "com.google.android.apps.messaging", "com.example.bankapp")) {
            assertEquals(pkg, "Sensitive", RulesCopy.badge(pkg))
        }
        assertNull(RulesCopy.badge("com.example.mail"))
    }

    @Test fun thePendingPillCountsRequests() {
        assertEquals("3 pending", RulesCopy.pendingPill(3))
    }

    @Test fun theSystemRowsNameBothPackagesOfEachScreen() {
        // Quick task 261216-pn4 (A-02): the two system screens are switchable rows, Auto by default, and a choice
        // writes every package name of the screen.
        assertEquals(listOf("Permission controller", "Package installer"), RulesCopy.systemRows.map { it.label })
        assertEquals(
            listOf(
                listOf("com.google.android.permissioncontroller", "com.android.permissioncontroller"),
                listOf("com.google.android.packageinstaller", "com.android.packageinstaller"),
            ),
            RulesCopy.systemRows.map { it.packages },
        )
        assertEquals(listOf("Off", "Ask", "Auto"), RulesCopy.modes)

        val (permissions, installer) = RulesCopy.systemRows
        val google = setOf("com.google.android.permissioncontroller")
        val aosp = setOf("com.android.permissioncontroller")
        // Auto out of the box, and not covered by the default: neither screen is a launcher app.
        assertEquals(AppAccess.Mode.Auto, RulesCopy.systemMode(permissions, AppAccess.Policy(), google))
        assertEquals(
            AppAccess.Mode.Auto,
            RulesCopy.systemMode(installer, AppAccess.Policy(), setOf("com.google.android.packageinstaller")),
        )
        assertEquals(
            AppAccess.Mode.Auto,
            RulesCopy.systemMode(permissions, AppAccess.Policy(default = AppAccess.Mode.Off), google),
        )
        // Review IN-03: nothing to show until the installed names are read.
        assertNull(RulesCopy.systemMode(permissions, AppAccess.Policy(), null))
        // A choice on the row writes both names.
        val off = AppAccess.Policy(modes = permissions.packages.associateWith { AppAccess.Mode.Off })
        assertEquals(AppAccess.Mode.Off, RulesCopy.systemMode(permissions, off, google))
        assertEquals(AppAccess.Mode.Off, RulesCopy.systemMode(permissions, off, aosp))
        // Re-review WR-02: with neither name on the phone, as where the screen has its maker's own name, the row is
        // hidden, whatever is stored. The screen there answers Auto, so a stored Off or Ask must not be shown.
        assertNull(RulesCopy.systemMode(permissions, off, emptySet()))
        assertNull(RulesCopy.systemMode(permissions, AppAccess.Policy(), emptySet()))
        assertNull(RulesCopy.systemMode(installer, off, setOf("com.samsung.android.packageinstaller")))
        // A Grant from an Ask request writes only the name that asked, so the installed name wins.
        val split = AppAccess.Policy(modes = mapOf(
            "com.google.android.permissioncontroller" to AppAccess.Mode.Ask,
            "com.android.permissioncontroller" to AppAccess.Mode.Auto,
        ))
        assertEquals(AppAccess.Mode.Auto, RulesCopy.systemMode(permissions, split, aosp))
        assertEquals(AppAccess.Mode.Ask, RulesCopy.systemMode(permissions, split, google))
        // Review WR-01: both installed and disagreeing show the more open one.
        assertEquals(AppAccess.Mode.Auto, RulesCopy.systemMode(permissions, split, permissions.packages.toSet()))
        // Only the other name stored: the installed name is not stored, so it answers Auto, and the row says so.
        val one = AppAccess.Policy(modes = mapOf("com.android.packageinstaller" to AppAccess.Mode.Ask))
        assertEquals(AppAccess.Mode.Auto, RulesCopy.systemMode(installer, one, setOf("com.google.android.packageinstaller")))
        assertNull(RulesCopy.systemMode(installer, one, emptySet()))
        // A row is shown only with one of its names installed, and then never Off or Ask when one of them answers
        // Auto, whatever is stored.
        val modes = listOf(null) + AppAccess.Mode.values().toList()
        for (row in RulesCopy.systemRows) for (a in modes) for (b in modes) {
            val policy = AppAccess.Policy(
                default = AppAccess.Mode.Off,
                modes = listOfNotNull(a?.let { row.packages[0] to it }, b?.let { row.packages[1] to it }).toMap(),
            )
            val sets = listOf(emptySet<String>(), setOf(row.packages[0]), setOf(row.packages[1]), row.packages.toSet())
            for (installedNames in sets) {
                val anyAuto = installedNames.any { AppAccess.refusal(it, policy, launchable = false) == null }
                val shown = RulesCopy.systemMode(row, policy, installedNames)
                assertEquals("$a $b $installedNames", installedNames.isEmpty(), shown == null)
                if (anyAuto) assertEquals("$a $b $installedNames", AppAccess.Mode.Auto, shown)
            }
        }
    }

    @Test fun theCopyIsPlainSentencesWithNoEmoji() {
        val titles = listOf(RulesCopy.DEFAULT_TITLE, RulesCopy.PENDING_TITLE, RulesCopy.APPS_TITLE, RulesCopy.AUDIT_TITLE,
            RulesCopy.CLEAR_TITLE)
        val sentences = listOf(RulesCopy.DEFAULT_BODY, RulesCopy.DEFAULT_HINT, RulesCopy.PENDING_BODY,
            RulesCopy.PENDING_EMPTY, RulesCopy.AUTHENTICATOR_HINT, RulesCopy.systemHint(bypass = false),
            RulesCopy.systemHint(bypass = true), RulesCopy.BYPASS, RulesCopy.AUDIT_BODY,
            RulesCopy.AUDIT_EMPTY, RulesCopy.CLEAR_BODY)
        // Review IN-08: the default covers every app with no mode of its own, not only new ones.
        assertEquals("Default for apps you have not set", RulesCopy.DEFAULT_TITLE)
        for (text in titles + sentences + RulesCopy.systemRows.map { it.label }) {
            assertTrue(text, text.isNotBlank())
            assertFalse(text, text.codePoints().anyMatch { it in 0x1F000..0x1FAFF || it in 0x2600..0x27BF })
            // Each text starts with a capital (review B IN-08: that is all this checks).
            assertTrue(text, text.first().isUpperCase())
        }
        for (text in sentences) assertTrue(text, text.endsWith("."))
        for (text in titles) assertFalse(text, text.endsWith("."))
        // The audit log never promises more than it keeps.
        assertTrue(RulesCopy.AUDIT_BODY.contains("never holds what was typed"))
        // Quick task 261216-pn4 (D-07): nothing is blocked. Quick task 261221-5q5: only authenticator apps start Off.
        assertTrue(RulesCopy.DEFAULT_HINT.contains("Authenticator apps do not follow it: they start Off until you set them below."))
        assertTrue(RulesCopy.AUTHENTICATOR_HINT.contains("start Off"))
        assertFalse(RulesCopy.DEFAULT_HINT.contains("always blocked"))
        assertTrue(RulesCopy.DEFAULT_HINT.contains("Off or Ask"))
        // Review B WR-03 and IN-02: the two system rows never follow the default, and the sheet is promised only
        // while a row is Auto.
        // Plan 11-06: each system row says so itself, so a phone without the screen has no sentence about it either.
        val hint = RulesCopy.systemHint(bypass = false)
        assertTrue(hint.contains("does not follow the default"))
        assertTrue(hint.contains("While it is Auto, every tap"))
        assertFalse(hint.contains("no app icon"))
    }

    @Test fun whileBypassPermissionsIsOnTheTabSaysSoAndPromisesNoApproval() {
        // Quick task 261228-03e: a tap on a system screen then waits for nobody, so its row stops saying that it does.
        val asks = RulesCopy.systemHint(bypass = false)
        val runs = RulesCopy.systemHint(bypass = true)
        assertTrue(asks, asks.startsWith("$runs "))
        assertTrue(asks, asks.endsWith("waits for your approval on the phone."))
        assertFalse(runs, runs.contains("approval"))
        assertEquals("Bypass permissions is on in Settings: Ask works as Auto, and only Off keeps the agent out.", RulesCopy.BYPASS)
        val panel = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/SafeguardTab.kt").readText()
        // Read through the settings' own listener, so the tab follows the switch.
        assertTrue(panel.contains("val bypass = phoneSettings().bypassPermissions"))
        // Right under the default's three choices, where Ask still shows, and before the default's own note.
        val first = panel.substringAfter("Text(RulesCopy.DEFAULT_TITLE").substringBefore("PendingCard(")
        val said = first.indexOf("if (bypass) Text(RulesCopy.BYPASS, fontSize = 13.sp, color = killWarning())")
        assertTrue(said in first.indexOf("Choice(RulesCopy.modes")..first.indexOf("Text(RulesCopy.DEFAULT_HINT"))
        assertTrue(panel.contains("RulesCopy.systemHint(bypass), shownMode.name)"))
    }

    @Test fun theConsentFactsDescribePerAppAccess() {
        // TS-CONSENT: the Allow step's "Reads the screen and taps" fact carries the per-app promise (Phase 12). Its
        // words are the owner's design (D-05) and replace the old pairing page's allowed-packages line.
        assertFalse(OnboardingCopy.FACT_TAPS_TEXT.contains("no-go"))
        // Quick task 261221-5q5: only authenticator apps are kept from the agent out of the box.
        assertTrue(OnboardingCopy.FACT_TAPS_TEXT.contains("every app but authenticator apps"))
        // The owner changes that app by app, and the fact names where.
        assertTrue(OnboardingCopy.FACT_TAPS_TEXT.contains("Safeguard"))
    }

    @Test fun anAuthenticatorRowSaysWhyItIsOffUntilTheOwnerSetsIt() {
        val pkg = "com.authy.authy"
        assertEquals(RulesCopy.AUTHENTICATOR_HINT, RulesCopy.hint(pkg, AppAccess.Policy(), authenticator = true))
        for (mode in AppAccess.Mode.entries) {
            assertNull("$mode", RulesCopy.hint(pkg, AppAccess.Policy(modes = mapOf(pkg to mode)), authenticator = true))
        }
        assertNull(RulesCopy.hint("com.example.mail", AppAccess.Policy(), authenticator = false))
        val panel = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/SafeguardTab.kt").readText()
        // The row shows what the store answers for the app, by its package and its launcher names.
        assertTrue(panel.contains("val authenticator = access.authenticator(row.pkg)"))
        assertTrue(panel.contains("AppAccess.modeOf(row.pkg, policy, authenticator = authenticator)"))
        assertTrue(panel.contains("val hint = RulesCopy.hint(row.pkg, policy, authenticator)"))
        assertTrue(panel.contains("AppAccess.launchableFrom(context, raw)"))
    }

    @Test fun theRulesTabNamesNoBlockedApp() {
        // Quick task 261216-pn4 (D-02, D-07): the system screens are switchable rows that write both of their names,
        // show the mode of the names this phone has, and wait until those are read (review B IN-08).
        val panel = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/SafeguardTab.kt").readText()
        assertTrue(panel.contains("RulesCopy.systemRows"))
        assertTrue(panel.contains("val installedSystem by produceState<Set<String>?>(null) {"))
        assertTrue(panel.contains("val shownMode = RulesCopy.systemMode(row, policy, installedSystem)"))
        assertTrue(panel.contains("row.packages.forEach { access.setMode(it, AppAccess.Mode.valueOf(mode)) }"))
        for (gone in listOf("AppAccess.locked", "lockedRows", "BLOCKED_HINT", "\"Blocked\"")) {
            assertFalse(gone, panel.contains(gone))
        }
    }

    @Test fun peopleAndTheAgentReadSafeguardAndNeverRules() {
        // Plan 11-06: the tab was called Rules. Names in the code keep it; words on screen, in notices and in the
        // agent's answers do not.
        val root = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone")
        val quoted = Regex("\"(?:[^\"\\\\\n]|\\\\.)*\"")
        val left = root.walk().filter { it.extension == "kt" }.flatMap { file ->
            file.readLines().filter { !it.trim().startsWith("*") && !it.trim().startsWith("/") }
                .flatMap { line -> quoted.findAll(line.substringBefore(" // ")).map { it.value } }
                .filter { Regex("""\bRules\b""").containsMatchIn(it) }.map { file.name + ": " + it }
        }.toList()
        assertEquals(emptyList<String>(), left)
        assertEquals(emptyList<String>(), TestWords.english.every().filter { Regex("""\bRules\b""").containsMatchIn(it) })
        val tab = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/SafeguardTab.kt").readText()
        assertTrue(tab.contains("Text(RulesCopy.LOADING,"))
        assertEquals("Loading safeguards.", RulesCopy.LOADING)
        // The facts card went with the redesign: the approvals themselves are unchanged.
        assertFalse(tab.contains("Facts("))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
