package com.fullselfbrowsing.phone.safety

/**
 * The apps the Safeguard tab marks Sensitive: a hint only (quick task 261216-pn4). Each follows its mode like any other
 * app. The authenticator apps are the one exception: they start Off (quick task 261221-5q5).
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

    /**
     * The authenticator apps by package, since the names of several do not say what they are. Aegis, andOTP and Ente
     * Auth are listed under the package names their own builds use.
     */
    internal val authenticators = setOf(
        "com.google.android.apps.authenticator2",
        "com.azure.authenticator",
        "com.authy.authy",
        "com.duosecurity.duomobile",
        "com.okta.android.auth",
        "com.beemdevelopment.aegis",
        "com.twofasapp",
        "org.fedorahosted.freeotp",
        "org.liberty.android.freeotpplus",
        "org.shadowice.flocke.andotp",
        "com.yubico.yubioath",
        "io.ente.auth",
        "io.ente.auth.independent",
        "proton.android.authenticator",
    )

    fun matches(packageName: String): Boolean {
        if (packageName in exact) return true
        val lower = packageName.lowercase()
        return nameFragments.any(lower::contains)
    }

    /**
     * An app that shows one-time codes: one of [authenticators], or any app whose name says "authenticator". Its
     * codes sign in to the owner's other accounts, so it starts Off (quick task 261221-5q5). Password managers, banks,
     * email and messages are not covered.
     */
    fun authenticator(packageName: String, label: String? = null): Boolean =
        packageName in authenticators || label?.contains("authenticator", ignoreCase = true) == true
}
