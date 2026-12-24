package com.fullselfbrowsing.phone.update

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import java.io.File

/**
 * Hands an APK to Android to install over this app (quick task 261223-uld). From Android 12 it asks for no tap, which
 * Android grants an app that updates itself, holds `UPDATE_PACKAGES_WITHOUT_USER_ACTION` and may install apps. Android
 * answers [UpdateReceiver], and a finished install ends this process.
 */
internal object UpdateInstaller {
    fun allowed(context: Context): Boolean = runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)

    /** Gives Android its copy of [apk], in a session that installs nothing yet. The session, or null when it would not take it. */
    fun write(context: Context, apk: File): Int? = runCatching {
        val installer = context.packageManager.packageInstaller
        // One that was never confirmed is let go, with the copy of the APK it holds.
        installer.mySessions.forEach { left -> letGo(context, left.sessionId) }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { session ->
                session.openWrite("fsb.apk", 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
            }
        } catch (failed: Exception) {
            letGo(context, id)
            throw failed
        }
        id
    }.getOrNull()

    /** Has Android install [session]. False when it would not. [byOwner] is a tap on the Updates page, which may be asked to confirm. */
    fun commit(context: Context, session: Int, byOwner: Boolean): Boolean = runCatching {
        context.packageManager.packageInstaller.openSession(session).use { it.commit(answerTo(context, session, byOwner).intentSender) }
    }.onFailure { letGo(context, session) }.isSuccess

    fun letGo(context: Context, session: Int) {
        runCatching { context.packageManager.packageInstaller.abandonSession(session) }
    }

    /** Mutable, since Android writes its answer into it, and so it names its receiver, which no other app can reach. */
    @SuppressLint("InlinedApi")
    private fun answerTo(context: Context, session: Int, byOwner: Boolean): PendingIntent = PendingIntent.getBroadcast(
        context, session,
        Intent(context, UpdateReceiver::class.java).setAction(UpdateReceiver.ANSWER).putExtra(UpdateReceiver.BY_OWNER, byOwner),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
    )
}
