package com.fullselfbrowsing.phone.update

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import java.io.File
import java.security.MessageDigest

/** What an app or an APK says it is: its package [name], its version [code], and the SHA-256 of each certificate it is signed with. */
internal data class Signed(val name: String, val code: Long, val signers: Set<String>)

/**
 * Whether a downloaded APK may be installed over this app (quick task 261223-uld). Android asks the same again and has
 * the last word, so this is here to never hand it a file that is not FSB, and to say so on the Updates page.
 */
internal object UpdateCheck {
    /**
     * The certificate of the owner's release key, which GitHub prints under every release. A build signed with another
     * key, as each one from `./gradlew` is, cannot take a release, so it never looks for one.
     */
    const val RELEASE_CERT = "f2ced6351d7d44381bb435ca100768819e4fc468fbd9be0d456ba264c6c85d8c"

    fun updatesItself(installed: Signed?): Boolean = installed?.signers == setOf(RELEASE_CERT)

    /** [apk] is this app, signed with the same key, newer, and the very version [release] names. */
    fun fits(installed: Signed, apk: Signed?, release: Release): Boolean =
        apk != null && apk.name == installed.name && apk.code == release.code && apk.code > installed.code &&
            installed.signers.isNotEmpty() && apk.signers == installed.signers

    fun installed(context: Context): Signed? = runCatching {
        signed(context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES))
    }.getOrNull()

    /** Null for a file that is no APK, or whose signature does not hold. */
    fun archive(context: Context, apk: File): Signed? = runCatching {
        context.packageManager.getPackageArchiveInfo(apk.path, PackageManager.GET_SIGNING_CERTIFICATES)?.let(::signed)
    }.getOrNull()

    private fun signed(info: PackageInfo): Signed = Signed(info.packageName, info.longVersionCode,
        info.signingInfo?.apkContentsSigners.orEmpty().map {
            UpdateDownload.hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray()))
        }.toSet())
}
