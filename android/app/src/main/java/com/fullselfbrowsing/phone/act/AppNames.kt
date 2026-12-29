package com.fullselfbrowsing.phone.act

import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.content.res.Configuration
import android.os.Build

/**
 * An app's name in the phone's own language, as its home screen shows it. The agent is told that name, and FSB's screens
 * show it, whatever language FSB itself is set to: from Android 13 the system would read it in FSB's.
 */
internal object AppNames {
    /** The phone's languages while FSB is set to one of its own, and otherwise null. */
    @Volatile var phone: Configuration? = null

    /** [pkg]'s name. Throws when this phone has no such app that FSB may see. */
    fun of(packages: PackageManager, pkg: String): String {
        val app = packages.getApplicationInfo(pkg, 0)
        return said(app.nonLocalizedLabel) ?: read(packages, app, app.labelRes) ?: packages.getApplicationLabel(app).toString()
    }

    /** The name under one icon on the home screen, which an app with several may give each. */
    fun of(packages: PackageManager, icon: ResolveInfo): String {
        val entry = icon.activityInfo
        val app = entry.applicationInfo
        return said(icon.nonLocalizedLabel) ?: read(packages, app, icon.labelRes)
            ?: said(entry.nonLocalizedLabel) ?: read(packages, app, entry.labelRes)
            ?: said(app?.nonLocalizedLabel) ?: read(packages, app, app?.labelRes ?: 0)
            ?: icon.loadLabel(packages).toString()
    }

    private fun said(text: CharSequence?): String? = text?.takeIf { phone != null }?.toString()?.trim()

    private fun read(packages: PackageManager, app: ApplicationInfo?, id: Int): String? {
        val phone = phone ?: return null
        if (id == 0 || app == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
        return runCatching { packages.getResourcesForApplication(app, phone).getText(id).toString().trim() }.getOrNull()
    }
}
