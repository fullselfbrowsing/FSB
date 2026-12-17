package com.fullselfbrowsing.phone.safety

/**
 * The apps the Rules tab marks Sensitive: a hint only (quick task 261216-pn4). Each follows its mode like any other
 * app.
 */
object SensitiveApps {
    internal val nameFragments = listOf("bank", "wallet", "payment")
    internal val exact = setOf(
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

    fun matches(packageName: String): Boolean {
        if (packageName in exact) return true
        val lower = packageName.lowercase()
        return nameFragments.any(lower::contains)
    }
}
