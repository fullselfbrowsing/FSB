package com.fullselfbrowsing.phone.safety

import android.content.Context
import android.os.Build
import android.security.advancedprotection.AdvancedProtectionManager

class AdvancedProtectionQueryFailed(cause: Throwable) : RuntimeException(cause)

object AdvancedProtectionProbe {
    fun enabled(context: Context): Boolean? {
        if (Build.VERSION.SDK_INT < 36) return null
        return try {
            val manager = context.getSystemService(AdvancedProtectionManager::class.java) ?: return null
            manager.isAdvancedProtectionEnabled
        } catch (missing: ClassNotFoundException) {
            null
        } catch (missing: NoClassDefFoundError) {
            null
        } catch (error: Throwable) {
            throw AdvancedProtectionQueryFailed(error)
        }
    }
}
