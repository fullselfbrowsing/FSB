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

    @Test
    fun theServiceRoutesEveryAnswerThroughThePureRoutingAndGrantsOnlyOnItsGrant() {
        // Review WR-06: pins the call, so a swapped latch, a dropped session check or an early grant fails here.
        val answer = body("private fun answerRequest(intent: Intent) {")
        val route = answer.indexOf("AppAccess.routeRequest(intent.action, pkg, pending, agentSessionLive(), pauseLatch.paused)")
        assertTrue(route >= 0)
        assertTrue(answer.contains("val pending = pkg != null && AppAccess.install(this).pending().any { it.pkg == pkg }"))
        // AppAccess.grant is called once, inside the Grant branch, after the routing.
        assertTrue(answer.split("AppAccess.grant(").size == 2)
        val grantBranch = answer.substringAfter("AppAccess.RequestAnswer.Grant ->").substringBefore("AppAccess.RequestAnswer.")
        assertTrue(grantBranch.contains("AppAccess.grant(this, pkg)"))
        assertTrue(answer.indexOf("AppAccess.grant(") > route)
        assertTrue(answer.substringAfter("AppAccess.RequestAnswer.OpenRules ->").substringBefore("\n").contains("openRules()"))
        val live = body("private fun agentSessionLive(): Boolean =")
        for (term in listOf("active === this", "bridge.connectionGeneration > 0L", "!bridge.dropped", "!bridge.isShutDown", "!supervisor.selfDisabled")) {
            assertTrue(term, live.contains(term))
        }
    }

    @Test
    fun aGrantOrDenyOnAStaleNotificationCancelsItAndSaysSo() {
        // Review WR-08: a Grant on an expired request granted nothing and said nothing.
        val answer = body("private fun answerRequest(intent: Intent) {")
        val stale = answer.substringAfter("AppAccess.RequestAnswer.Stale ->")
        assertTrue(stale.contains("RequestNotifier.cancel(this, pkg)"))
        assertTrue(stale.contains("noLongerPending()"))
        assertTrue(answer.contains("if (!AppAccess.deny(this, pkg)) noLongerPending()"))
        assertTrue(answer.contains("if (!AppAccess.grant(this, pkg)) noLongerPending()"))
        assertTrue(body("private fun noLongerPending() {").contains("RulesCopy.NO_LONGER_PENDING"))
        assertTrue(com.fullselfbrowsing.phone.shell.RulesCopy.NO_LONGER_PENDING == "Request no longer pending")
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
