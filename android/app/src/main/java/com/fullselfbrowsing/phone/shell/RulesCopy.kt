package com.fullselfbrowsing.phone.shell

import androidx.annotation.StringRes
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AuditLog
import java.time.Instant
import java.time.ZoneOffset

/**
 * The Safeguard tab's copy and its pure helpers. Rows carry a package so the tab can read its icon and mode, and a
 * label to show and search. The tab never shows or searches a package name.
 */
internal object RulesCopy {
    data class AppRow(val pkg: String, val label: String)

    /** A fixed row for one of Android's own screens, with every package name that screen is known by. */
    data class SystemRow(@StringRes val name: Int, val packages: List<String>) {
        val label: String get() = words(name)
    }

    val DEFAULT_TITLE: String get() = words(R.string.safeguard_default_title)
    val DEFAULT_BODY: String get() = words(R.string.safeguard_default_body)
    val DEFAULT_HINT: String get() = words(R.string.safeguard_default_hint)

    /** Under the default while Bypass permissions is on: Ask still shows on every row, but it asks for nothing. */
    val BYPASS: String get() = words(R.string.safeguard_bypass)
    val PENDING_TITLE: String get() = words(R.string.safeguard_pending_title)
    val PENDING_BODY: String get() = words(R.string.safeguard_pending_body)
    val PENDING_EMPTY: String get() = words(R.string.safeguard_pending_empty)
    /** Said when a Grant or Deny meets a request that expired or was already answered. */
    val NO_LONGER_PENDING: String get() = words(R.string.safeguard_no_longer_pending)
    val LOADING: String get() = words(R.string.safeguard_loading)
    val SEARCH_APPS: String get() = words(R.string.vault_search_apps)
    val LOADING_APPS: String get() = words(R.string.vault_loading_apps)
    val ALL_APPS: String get() = words(R.string.safeguard_all_apps)
    val NOTIFICATIONS: String get() = words(R.string.safeguard_notifications)
    val GRANT: String get() = words(R.string.safeguard_grant)
    val DENY: String get() = words(R.string.safeguard_deny)
    val GRANTED: String get() = words(R.string.safeguard_granted)
    val DENIED: String get() = words(R.string.safeguard_denied)
    val EXPORT: String get() = words(R.string.safeguard_export)
    val EXPORTED: String get() = words(R.string.safeguard_exported)
    val EXPORT_FAILED: String get() = words(R.string.safeguard_export_failed)
    val CLEAR: String get() = words(R.string.safeguard_clear)
    val CLEARED: String get() = words(R.string.safeguard_cleared)
    val SHOW_ALL: String get() = words(R.string.safeguard_all)
    val SHOW_FEWER: String get() = words(R.string.safeguard_fewer)
    val APPS_TITLE: String get() = words(R.string.safeguard_apps_title)

    /** Under the row of an authenticator app the owner has not set (quick task 261221-5q5). */
    val AUTHENTICATOR_HINT: String get() = words(R.string.safeguard_authenticator_hint)

    /** Under each of Android's own screens. That its taps wait for approval is said only while they do. */
    fun systemHint(bypass: Boolean): String = words(R.string.safeguard_system_hint).let { hint ->
        if (bypass) hint else sentences(hint, words(R.string.safeguard_system_asks))
    }

    val AUDIT_TITLE: String get() = words(R.string.safeguard_audit_title)
    val AUDIT_BODY: String get() = words(R.string.safeguard_audit_body)
    val AUDIT_EMPTY: String get() = words(R.string.safeguard_audit_empty)
    val CLEAR_TITLE: String get() = words(R.string.safeguard_clear_title)
    val CLEAR_BODY: String get() = words(R.string.safeguard_clear_body)

    /**
     * The permission controller and the package installer. They have no launcher entry, so they are fixed rows. They
     * do not follow the default: each is Auto until the owner sets it on its own row. A choice on a row writes every
     * package name listed, the com.google.android and com.android variants, so it holds whichever one the phone has.
     */
    val systemRows = listOf(
        SystemRow(
            R.string.safeguard_system_permissions,
            listOf("com.google.android.permissioncontroller", "com.android.permissioncontroller"),
        ),
        SystemRow(R.string.safeguard_system_installer, listOf("com.google.android.packageinstaller", "com.android.packageinstaller")),
    )

    /** The modes in the order the segmented control shows them. */
    val modes = listOf("Off", "Ask", "Auto")

    /** A mode's name on screen. The modes themselves are what the settings keep. */
    fun mode(mode: String): String = when (mode) {
        "Off" -> words(R.string.safeguard_off)
        "Ask" -> words(R.string.safeguard_ask)
        "Auto" -> words(R.string.safeguard_auto)
        else -> mode
    }

    /**
     * One row per package, its launcher names joined as `AppCatalog.block` joins them ("Phone / Contacts"), or the
     * package when it has none. This app has no row. Sorted by label, ignoring case, then by package.
     */
    fun appRows(apps: List<Launchable>, own: String): List<AppRow> =
        apps.groupBy { it.packageName }
            .filterKeys { it != own }
            .map { (pkg, entries) ->
                val names = entries.map { it.label.replace(blank, " ").trim() }.filter { it.isNotEmpty() }.distinct()
                AppRow(pkg, names.joinToString(" / ").ifEmpty { pkg })
            }
            .sortedWith(compareBy({ it.label.lowercase() }, { it.pkg }))

    /** Rows whose label holds [query], ignoring case. A blank query keeps every row. Package names never match. */
    fun search(rows: List<AppRow>, query: String): List<AppRow> {
        val needle = query.trim()
        if (needle.isEmpty()) return rows
        return rows.filter { it.label.contains(needle, ignoreCase = true) }
    }

    /** How long ago a request was made. A time in the future reads as just now. */
    fun askedAgo(at: Long, now: Long): String {
        val elapsed = now - at
        if (elapsed < 60_000L) return words(R.string.safeguard_asked_now)
        val minutes = elapsed / 60_000L
        if (minutes < 60L) return wordsFor(R.plurals.safeguard_asked_minutes, minutes)
        return wordsFor(R.plurals.safeguard_asked_hours, minutes / 60L)
    }

    /** One audit row as the tab shows it: time, app, tool, consent and outcome. */
    fun auditLine(time: String, app: String, entry: AuditLog.Entry): String =
        "$time · $app · ${entry.tool} · ${entry.consent} · ${entry.outcome}"

    /** The export's suggested name, with the UTC date as FSB's own export uses. */
    fun exportFileName(now: Long): String =
        "fsb-phone-audit-" + Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC).toLocalDate() + ".json"

    fun pendingPill(count: Int): String = wordsFor(R.plurals.safeguard_pending_count, count)

    /** The line under an app's row: why an authenticator app the owner has not set shows Off. None for any other. */
    fun hint(pkg: String, policy: AppAccess.Policy, authenticator: Boolean): String? =
        AUTHENTICATOR_HINT.takeIf { authenticator && pkg !in policy.modes }

    /** Sensitive for an app on the Sensitive list, a hint only; otherwise no badge. */
    fun badge(pkg: String): String? = if (AppAccess.sensitive(pkg)) words(R.string.safeguard_sensitive) else null

    /**
     * The mode a system row shows, or null when the row is not shown: until [installed], the row's names this phone
     * has, is read, and when the phone has none of them. Access is answered per package name, so the row shows what
     * the phone applies to the name or names it has: each one's stored mode, or Auto. Two installed names that
     * disagree, after a Grant that wrote only the name that asked, show the more open of the two, so the row never
     * shows Off or Ask while one of its own installed names answers Auto. A phone whose screen has its maker's own
     * name has neither name, and the row is hidden: a choice there would write names the phone does not use, while its
     * screen answers Auto and still asks for approval on every tap. Only the row's own two names are read. On a phone
     * that has one of them installed while the screen itself runs under another name, the row shows that name's mode,
     * which the screen does not answer; that is a known limit (round 3, IN-05). These screens are not launcher apps,
     * so the default never covers them (review WR-01 and IN-03, and the re-review's WR-02).
     */
    fun systemMode(row: SystemRow, policy: AppAccess.Policy, installed: Set<String>?): AppAccess.Mode? {
        if (installed == null) return null
        return row.packages.filter { it in installed }.maxOfOrNull { AppAccess.modeOf(it, policy, launchable = false) }
    }

    private val blank = Regex("[\\s\\p{Z}\\p{Cc}\\p{Cf}]+")
}
