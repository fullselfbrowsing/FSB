package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.act.Launchable
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AuditLog
import java.time.Instant
import java.time.ZoneOffset

/**
 * The Rules tab's copy and its pure helpers. Rows carry a package so the tab can read its icon and mode, and a
 * label to show and search. The tab never shows or searches a package name.
 */
internal object RulesCopy {
    data class AppRow(val pkg: String, val label: String)

    /** A fixed row for one of Android's own screens, with every package name that screen is known by. */
    data class SystemRow(val label: String, val packages: List<String>)

    const val DEFAULT_TITLE = "Default for apps you have not set"
    const val DEFAULT_BODY = "How the agent treats an app you have not set. Auto lets it use the app. Off keeps it out " +
        "until you change that. Ask holds each request until you grant it."
    const val DEFAULT_HINT = "Apps marked Sensitive, such as banking, email and password managers, follow " +
        "this default like any other app. Set one to Off or Ask below to keep it from the agent. Authenticator apps " +
        "do not follow it: they start Off until you set them below."
    const val PENDING_TITLE = "Pending requests"
    const val PENDING_BODY = "Requests waiting on your decision. Grant sets the app to Auto, and the agent can try " +
        "again. Deny clears the request."
    const val PENDING_EMPTY = "No pending requests. When the agent asks to use an app set to Ask, it shows here."
    /** Said when a Grant or Deny meets a request that expired or was already answered. */
    const val NO_LONGER_PENDING = "Request no longer pending"
    const val APPS_TITLE = "Apps"
    const val APPS_BODY = "Every app follows the default above unless you set it here. The permission controller " +
        "and the package installer, where this phone has them, do not: they stay Auto until you set them. Authenticator " +
        "apps do not either: they stay Off until you set them."

    /** Under the row of an authenticator app the owner has not set (quick task 261221-5q5). */
    const val AUTHENTICATOR_HINT = "Authenticator apps start Off, because their codes sign in to your other accounts. Set " +
        "this one to Ask or Auto to let the agent use it."
    const val SYSTEM_HINT = "Android's own screen. It does not follow the default above and stays Auto until you set " +
        "it here. While it is Auto, every tap the agent makes here waits for your approval on the phone."
    const val AUDIT_TITLE = "Audit log"
    const val AUDIT_BODY = "A record of the agent's access on this phone: refusals, approvals, capability calls, " +
        "vault fills, and your grants and denials. It never holds what was typed or what the screen showed."
    const val AUDIT_EMPTY = "No audit entries yet."
    const val CLEAR_TITLE = "Clear the audit log?"
    const val CLEAR_BODY = "This deletes every audit entry on this phone. Export it first if you want a copy."

    /**
     * The permission controller and the package installer. They have no launcher entry, so they are fixed rows. They
     * do not follow the default: each is Auto until the owner sets it on its own row. A choice on a row writes every
     * package name listed, the com.google.android and com.android variants, so it holds whichever one the phone has.
     */
    val systemRows = listOf(
        SystemRow(
            "Permission controller",
            listOf("com.google.android.permissioncontroller", "com.android.permissioncontroller"),
        ),
        SystemRow("Package installer", listOf("com.google.android.packageinstaller", "com.android.packageinstaller")),
    )

    /** The modes in the order the segmented control shows them. */
    val modes = listOf("Off", "Ask", "Auto")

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
        if (elapsed < 60_000L) return "asked just now"
        val minutes = elapsed / 60_000L
        if (minutes < 60L) return if (minutes == 1L) "asked 1 min ago" else "asked $minutes min ago"
        val hours = minutes / 60L
        return if (hours == 1L) "asked 1 hour ago" else "asked $hours hours ago"
    }

    /** One audit row as the tab shows it: time, app, tool, consent and outcome. */
    fun auditLine(time: String, app: String, entry: AuditLog.Entry): String =
        "$time · $app · ${entry.tool} · ${entry.consent} · ${entry.outcome}"

    /** The export's suggested name, with the UTC date as FSB's own export uses. */
    fun exportFileName(now: Long): String =
        "fsb-phone-audit-" + Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC).toLocalDate() + ".json"

    fun pendingPill(count: Int): String = "$count pending"

    /** The line under an app's row: why an authenticator app the owner has not set shows Off. None for any other. */
    fun hint(pkg: String, policy: AppAccess.Policy, authenticator: Boolean): String? =
        AUTHENTICATOR_HINT.takeIf { authenticator && pkg !in policy.modes }

    /** Sensitive for an app on the Sensitive list, a hint only; otherwise no badge. */
    fun badge(pkg: String): String? = if (AppAccess.sensitive(pkg)) "Sensitive" else null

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
