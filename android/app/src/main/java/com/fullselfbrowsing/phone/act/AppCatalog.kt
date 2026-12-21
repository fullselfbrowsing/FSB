package com.fullselfbrowsing.phone.act

import android.content.Intent
import android.content.pm.PackageManager

data class Launchable(
    val packageName: String,
    val label: String,
)

class AppCatalog(
    @Volatile private var activities: List<Launchable> = emptyList(),
) {
    @Volatile private var refreshedAt: Long? = null

    fun list(): List<Launchable> = activities

    /** The app's first launcher name on one line, or null for a package that has none. */
    fun label(packageName: String): String? =
        activities.asSequence().filter { it.packageName == packageName }.map { oneLine(it.label) }
            .firstOrNull { it.isNotEmpty() }

    /** Reads the launchable apps again. [now] is elapsed time, used only to judge the list's age. */
    fun refresh(packageManager: PackageManager, now: Long) {
        activities = query(packageManager)
        refreshedAt = now
    }

    /** Reads the list again when it is older than [maxAgeMs], so an app installed since shows up. */
    fun refreshIfOlder(packageManager: PackageManager, now: Long, maxAgeMs: Long = MAX_AGE_MS) {
        val at = refreshedAt
        if (at == null || now - at >= maxAgeMs || now < at) refresh(packageManager, now)
    }

    /** Every launcher entry on the phone, or only [packageName]'s when it is given. */
    fun query(packageManager: PackageManager, packageName: String? = null): List<Launchable> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(packageName)
        return packageManager.queryIntentActivities(intent, 0).map { info ->
            Launchable(
                packageName = info.activityInfo.packageName,
                label = info.loadLabel(packageManager).toString(),
            )
        }
    }

    companion object {
        const val MAX_AGE_MS = 60_000L

        /**
         * Every app as one block, one `Label  app://package` line each, sorted by label. One block reads far
         * shorter than one object per app. An app with several launcher entries is one line with each name,
         * as in `Phone / Contacts  app://com.example.dialer`. A label's line breaks, spaces of any kind and
         * invisible characters become one space, so no label can start a line of its own.
         */
        fun block(apps: List<Launchable>): String =
            apps.groupBy { it.packageName }
                .map { (pkg, entries) ->
                    val names = entries.map { oneLine(it.label) }.filter { it.isNotEmpty() }.distinct()
                    names.joinToString(" / ").ifEmpty { pkg } to pkg
                }
                .sortedWith(compareBy({ it.first.lowercase() }, { it.second }))
                .joinToString("\n") { (label, pkg) -> "$label  app://$pkg" }

        private fun oneLine(label: String): String = label.replace(blank, " ").trim()

        private val blank = Regex("[\\s\\p{Z}\\p{Cc}\\p{Cf}]+")
    }
}