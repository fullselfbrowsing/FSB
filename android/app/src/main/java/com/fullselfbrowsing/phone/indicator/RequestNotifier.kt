package com.fullselfbrowsing.phone.indicator

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.shell.ConsentActivity

/**
 * Quick task 261216-600 (D-04): one notification per app the agent asked to use while it is set to Ask, tagged
 * with the package, in its own channel. Grant and Deny go to the service, which decides whether a Grant can be
 * the owner's. Grant asks for the device unlock on Android 12 and later, and the lock screen never names the app.
 */
object RequestNotifier {
    const val CHANNEL = "fsb-requests"
    const val ID = 7230

    private const val GRANT_REQUEST = 3
    private const val DENY_REQUEST = 4
    private const val OPEN_REQUEST = 5

    fun show(context: Context, pkg: String) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(CHANNEL, "Agent requests", NotificationManager.IMPORTANCE_HIGH)
        channel.description = "Asks you to let the agent use an app you set to Ask"
        manager.createNotificationChannel(channel)
        val label = runCatching {
            val packages = context.packageManager
            packages.getApplicationLabel(packages.getApplicationInfo(pkg, 0)).toString()
        }.getOrNull()?.takeIf { it.isNotBlank() } ?: pkg
        val grant = Notification.Action.Builder(
            Icon.createWithResource(context, R.drawable.ic_agent),
            "Grant",
            answer(context, AppAccess.ACTION_GRANT, GRANT_REQUEST, pkg),
        ).apply { if (Build.VERSION.SDK_INT >= 31) setAuthenticationRequired(true) }.build()
        val deny = Notification.Action.Builder(
            Icon.createWithResource(context, R.drawable.ic_agent),
            "Deny",
            answer(context, AppAccess.ACTION_DENY, DENY_REQUEST, pkg),
        ).build()
        // On the lock screen: no app name and no actions.
        val onLockScreen = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_agent)
            .setContentTitle("Agent asks to use an app")
            .build()
        // Android 11 cannot ask for the unlock before a lock-screen action runs, so there the request stays off
        // the lock screen entirely.
        val visibility = if (Build.VERSION.SDK_INT >= 31) Notification.VISIBILITY_PRIVATE else Notification.VISIBILITY_SECRET
        runCatching {
            manager.notify(
                pkg,
                ID,
                Notification.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_agent)
                    .setContentTitle("Agent asks to use $label")
                    .setContentText("Grant lets the agent use it. Deny clears the request.")
                    .setStyle(
                        Notification.BigTextStyle().bigText(
                            "Grant lets the agent use it. Deny clears the request. Tapping Grant pauses the agent " +
                                "until you resume it. If FSB cannot tell that you tapped it, Grant opens Safeguard instead.",
                        ),
                    )
                    .setContentIntent(openRules(context))
                    // Each in a group of its own, so Android never stacks requests where Grant and Deny do not show.
                    .setGroup("$CHANNEL.$pkg")
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(true)
                    .setVisibility(visibility)
                    .setPublicVersion(onLockScreen)
                    .addAction(grant)
                    .addAction(deny)
                    .build(),
            )
        }
    }

    fun cancel(context: Context, pkg: String) {
        runCatching { context.getSystemService(NotificationManager::class.java)?.cancel(pkg, ID) }
    }

    /** Every request notification, each by its package tag. The pending rows stay in the Safeguard tab. */
    fun cancelAll(context: Context) {
        runCatching {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            manager.activeNotifications.filter { it.id == ID }.forEach { manager.cancel(it.tag, ID) }
        }
    }

    /** Each package keeps its own intent: filterEquals compares the data, so two requests never collapse. */
    private fun answer(context: Context, action: String, requestCode: Int, pkg: String): PendingIntent =
        PendingIntent.getService(
            context,
            requestCode,
            Intent(context, PhoneAccessibilityService::class.java)
                .setAction(action)
                .setData(Uri.fromParts("package", pkg, null)),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun openRules(context: Context): PendingIntent = PendingIntent.getActivity(
        context,
        OPEN_REQUEST,
        Intent(context, ConsentActivity::class.java)
            .putExtra(AppAccess.EXTRA_OPEN_RULES, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}
