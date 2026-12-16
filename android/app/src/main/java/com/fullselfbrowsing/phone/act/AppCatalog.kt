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

    fun query(packageManager: PackageManager): List<Launchable> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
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
         * shorter than one object per app. An app with several launcher entries is listed once.
         */
        fun block(apps: List<Launchable>): String =
            apps.distinctBy { it.packageName }
                .map { it.label.replace(Regex("\\s+"), " ").trim().ifEmpty { it.packageName } to it.packageName }
                .sortedWith(compareBy({ it.first.lowercase() }, { it.second }))
                .joinToString("\n") { (label, pkg) -> "$label  app://$pkg" }
    }
}