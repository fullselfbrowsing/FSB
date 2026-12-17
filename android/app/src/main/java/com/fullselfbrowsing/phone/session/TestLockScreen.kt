package com.fullselfbrowsing.phone.session

import android.content.Intent
import android.os.Handler
import android.os.Looper
import com.fullselfbrowsing.phone.PhoneAccessibilityService
import com.fullselfbrowsing.phone.shell.PhoneSettings

/**
 * The test lock port on Android (quick task 261216-j18, D-07): FSB's own [TestLockActivity], armed by Test lock
 * screen in Settings and filled by [AutoLogin] when Enable Auto-Login is on. Both switches read as off in a release
 * build, so there it is never armed.
 *
 * The session calls it from its own thread, or from the thread that stops it, so the screen is started on the main
 * thread and nothing here waits. A pass never outlives its wake: [show] and [dismiss] both forget it.
 */
internal class TestLockScreen(private val service: PhoneAccessibilityService) : TestLockPort {
    private val main = Handler(Looper.getMainLooper())

    override val armed: Boolean get() = PhoneSettings.read(service).testLock
    override val autoLogin: Boolean get() = PhoneSettings.read(service).autoLogin
    override val showing: Boolean get() = TestLockActivity.showing
    override val passed: Boolean get() = TestLockActivity.passed

    override fun show() {
        TestLockActivity.reset()
        // Wanted at once: a dismiss that comes before the screen starts still ends it.
        TestLockActivity.wanted = true
        main.post {
            if (!TestLockActivity.wanted) return@post
            runCatching {
                service.startActivity(Intent(service, TestLockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    override fun autoFill(): Boolean = TestLockPin.read(service)?.let { AutoLogin.fill(service, it) } ?: false

    override fun dismiss() {
        TestLockActivity.reset()
        TestLockActivity.finishIfShowing()
    }
}
