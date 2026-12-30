package com.fullselfbrowsing.phone.project

import android.view.WindowManager
import android.view.accessibility.AccessibilityWindowInfo
import com.fullselfbrowsing.phone.BuildConfig
import com.fullselfbrowsing.phone.safety.AppAccess

object WindowFilter {
    fun keep(node: UiNode): Boolean = keep(node.packageName, node.windowType)

    fun keep(packageName: String, windowType: Int): Boolean {
        if (packageName == OWN_PACKAGE) return false
        if (windowType == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY ||
            windowType == WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
        ) return false
        // A pure read of the access snapshot: per node, so no prefs and no queued request.
        if (packageName.isNotEmpty() && AppAccess.answer(packageName) != null) return false
        return true
    }

    const val OWN_PACKAGE = BuildConfig.APPLICATION_ID
}
