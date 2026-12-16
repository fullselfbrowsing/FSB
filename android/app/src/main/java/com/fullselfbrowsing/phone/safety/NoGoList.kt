package com.fullselfbrowsing.phone.safety

object NoGoList {
    internal val nameFragments = listOf("bank", "wallet", "payment")
    internal val systemSuffixes = listOf("permissioncontroller", "packageinstaller")
    internal val exact = setOf(
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.google.android.apps.walletnfcrel",
        "com.paypal.android.p2pmobile",
        "com.google.android.apps.authenticator2",
        "com.google.android.apps.messaging",
        "com.google.android.gm",
        "com.onepassword.android",
        "com.lastpass.lpandroid",
        "com.google.android.apps.fitness",
        "com.google.android.youtube.kids",
        "com.google.android.apps.kids.familylink",
    )

    fun refuses(packageName: String): Boolean {
        if (packageName in exact) return true
        val lower = packageName.lowercase()
        return systemSuffixes.any(lower::endsWith) || nameFragments.any(lower::contains)
    }

    /** The permission controller and the package installer: refused always, and never switchable. */
    fun locked(packageName: String): Boolean = systemSuffixes.any(packageName.lowercase()::endsWith)
}
