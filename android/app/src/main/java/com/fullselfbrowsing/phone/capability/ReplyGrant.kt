package com.fullselfbrowsing.phone.capability

import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import com.fullselfbrowsing.phone.safety.AppAccess
import java.util.UUID

internal class ReplyGrant private constructor(
    val packageName: String,
    val destination: String,
    private val action: PendingIntent,
    private val input: RemoteInput,
    val generation: Long,
    private val expiresAt: Long,
) {
    val id = UUID.randomUUID().toString()
    val capability = Capability("remote-input.$id", packageName, "Send a reply to the shared conversation", Backing.Reply, "text")

    fun isValid(context: Context): Boolean =
        SystemClock.elapsedRealtime() < expiresAt && verifiedCreator(context, packageName, action)

    fun send(context: Context, message: String) {
        val intent = Intent()
        RemoteInput.addResultsToIntent(
            arrayOf(input),
            intent,
            Bundle().apply { putCharSequence(input.resultKey, message) },
        )
        action.send(context, 0, intent)
    }

    companion object {
        private const val LIFETIME_MS = 120_000L

        fun fromActivity(
            context: Context,
            caller: String?,
            action: PendingIntent?,
            input: RemoteInput?,
            destination: String?,
            generation: Long,
        ): ReplyGrant? {
            if (caller == null || action == null || input == null || destination == null ||
                !visibleText(destination, 100) || '\n' in destination || !input.allowFreeFormInput ||
                !input.resultKey.matches(Regex("[A-Za-z0-9_.-]{1,80}")) ||
                !verifiedCreator(context, caller, action)
            ) return null
            return ReplyGrant(caller, destination, action, input, generation, SystemClock.elapsedRealtime() + LIFETIME_MS)
        }

        private fun verifiedCreator(context: Context, owner: String, action: PendingIntent): Boolean {
            if (Build.VERSION.SDK_INT < 31 || !packageNamePattern.matches(owner) || owner == context.packageName ||
                AppAccess.hidden(owner) || action.creatorPackage != owner ||
                action.creatorUserHandle != Process.myUserHandle() || action.isImmutable || !action.isBroadcast
            ) return false
            return runCatching { context.packageManager.getPackageUid(owner, 0) == action.creatorUid }
                .getOrDefault(false)
        }
    }
}
