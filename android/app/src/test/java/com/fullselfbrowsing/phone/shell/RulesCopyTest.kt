package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.safety.AuditLog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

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

    @Test fun badgesNameTheLockedAndTheSensitiveApps() {
        assertEquals("Blocked", RulesCopy.badge("com.android.permissioncontroller"))
        assertEquals("Blocked", RulesCopy.badge("com.google.android.packageinstaller"))
        assertEquals("Sensitive", RulesCopy.badge("com.google.android.gm"))
        assertNull(RulesCopy.badge("com.example.mail"))
    }

    @Test fun thePendingPillCountsRequests() {
        assertEquals("3 pending", RulesCopy.pendingPill(3))
    }

    @Test fun theLockedRowsAreTheTwoSystemScreens() {
        assertEquals(listOf("Permission controller", "Package installer"), RulesCopy.lockedRows)
        assertEquals(listOf("Off", "Ask", "Auto"), RulesCopy.modes)
    }

    @Test fun theCopyIsPlainSentencesWithNoEmoji() {
        val titles = listOf(RulesCopy.DEFAULT_TITLE, RulesCopy.PENDING_TITLE, RulesCopy.APPS_TITLE, RulesCopy.AUDIT_TITLE,
            RulesCopy.CLEAR_TITLE)
        val sentences = listOf(RulesCopy.DEFAULT_BODY, RulesCopy.DEFAULT_HINT, RulesCopy.PENDING_BODY,
            RulesCopy.PENDING_EMPTY, RulesCopy.APPS_BODY, RulesCopy.BLOCKED_HINT, RulesCopy.AUDIT_BODY,
            RulesCopy.AUDIT_EMPTY, RulesCopy.CLEAR_BODY)
        // Review IN-08: the default covers every app with no mode of its own, not only new ones.
        assertEquals("Default for apps you have not set", RulesCopy.DEFAULT_TITLE)
        for (text in titles + sentences + RulesCopy.lockedRows) {
            assertTrue(text, text.isNotBlank())
            assertFalse(text, text.codePoints().anyMatch { it in 0x1F000..0x1FAFF || it in 0x2600..0x27BF })
            // Sentence case: only the first letter of the first word is a capital, apart from named modes.
            assertTrue(text, text.first().isUpperCase())
        }
        for (text in sentences) assertTrue(text, text.endsWith("."))
        for (text in titles) assertFalse(text, text.endsWith("."))
        // The audit log never promises more than it keeps.
        assertTrue(RulesCopy.AUDIT_BODY.contains("never holds what was typed"))
    }

    @Test fun theConsentFactsDescribePerAppAccess() {
        assertTrue(ConsentCopy.allowedPackages.contains("Auto under Rules"))
        assertTrue(blockedSummary.contains("until you change them under Rules"))
        assertFalse(ConsentCopy.allowedPackages.contains("no-go"))
    }
}
