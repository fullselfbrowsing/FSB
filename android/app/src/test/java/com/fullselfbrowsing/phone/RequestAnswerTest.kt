package com.fullselfbrowsing.phone

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Quick task 261216-600 review: how the service takes a Grant or a Deny from a request notification. */
class RequestAnswerTest {
    @Test
    fun aGrantOrDenyEndsTheStartedStateOnEveryInstance() {
        // Review WR-03: a bound instance left started would outlive turning FSB off in Accessibility.
        val start = body("override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {")
        val branch = start.substringAfter("intent.action == AppAccess.ACTION_DENY)) {").substringBefore("\n        }\n")
        assertTrue(branch.contains("answerRequest(intent)"))
        assertTrue(branch.contains("stopSelf(startId)"))
        assertTrue(branch.contains("return START_NOT_STICKY"))
        assertTrue(!branch.contains("active !== this"))
        // The kill switch is as it was.
        assertTrue(start.contains("if (intent?.action == KillSwitch.ACTION) stopAgent()"))
        assertTrue(start.trimEnd().endsWith("return START_STICKY"))
    }

    private fun body(signature: String): String {
        val service = service()
        val begin = service.indexOf(signature)
        assertTrue(signature, begin >= 0)
        return service.substring(begin, service.indexOf("\n    }\n", begin))
    }

    private fun service(): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt").readText()
    }
}
