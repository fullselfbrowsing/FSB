package com.fullselfbrowsing.phone.act

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri

/**
 * Quick task 261216-600: the apps that would open a web address. An http or https target is checked against
 * these, since a link can open straight into an app the owner set to Off or Ask. The intent checked here is the
 * one [PlatformGestureSink.openUrl] launches, so the checked set and the opened set are the same.
 */
internal object UrlHandlers {
    /** ACTION_VIEW, browsable, in a new task. BROWSABLE keeps it to the handlers the manifest's queries can see. */
    fun viewIntent(uri: Uri): Intent = Intent(Intent.ACTION_VIEW, uri)
        .addCategory(Intent.CATEGORY_BROWSABLE)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /**
     * Pure: the default handler alone when it is one of the candidates. Otherwise the system would show its
     * chooser (it resolves to the platform itself), and any candidate could open the address.
     */
    fun pick(resolved: String?, candidates: List<String>): List<String> =
        if (resolved != null && resolved in candidates) listOf(resolved) else candidates

    /** The packages that would open [url]: empty for an address that is not http or https, or cannot be read. */
    fun of(packageManager: PackageManager, url: String): List<String> {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return emptyList()
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return emptyList()
        return runCatching {
            val intent = viewIntent(uri)
            val candidates = packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
                .mapNotNull { it.activityInfo?.packageName }
                .distinct()
            val resolved = packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
            pick(resolved, candidates)
        }.getOrDefault(emptyList())
    }
}
