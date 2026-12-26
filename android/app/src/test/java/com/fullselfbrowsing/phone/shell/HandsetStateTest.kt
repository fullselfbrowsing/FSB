package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.indicator.KillSwitch
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread

class HandsetStateTest {
    private val prefs = MemoryPrefs()
    /** The app's files folder, fresh for each test: where a binding is stored. */
    private val dir: File = Files.createTempDirectory("fsb-handset").toFile()
    private val context = object : ContextWrapper(null) {
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = prefs
        override fun getFilesDir(): File = dir
    }

    // HandsetState is one object for the process, so every test puts each flow back as it found it.
    private val bound = HandsetState.bound.value
    private val reconnecting = HandsetState.reconnecting.value
    private val pairFailed = HandsetState.pairFailed.value
    private val pairRefused = HandsetState.pairRefused.value
    private val unreachable = HandsetState.unreachable.value
    private val away = HandsetState.away.value
    private val paused = HandsetState.paused.value
    private val stopped = HandsetState.stopped.value
    private val agent = HandsetState.agent.value
    private val bindingVersion = HandsetState.bindingVersion.value
    private val waiting = HandsetState.waiting.value
    private val unpairs = HandsetState.unpairs.value
    private val onboarded = HandsetState.onboarded.value

    @After fun restore() {
        HandsetState.bound.value = bound
        HandsetState.reconnecting.value = reconnecting
        HandsetState.pairFailed.value = pairFailed
        HandsetState.pairRefused.value = pairRefused
        HandsetState.unreachable.value = unreachable
        HandsetState.away.value = away
        HandsetState.paused.value = paused
        HandsetState.stopped.value = stopped
        HandsetState.agent.value = agent
        HandsetState.bindingVersion.value = bindingVersion
        HandsetState.waiting.value = waiting
        HandsetState.unpairs.value = unpairs
        HandsetState.onboarded.value = onboarded
        dir.deleteRecursively()
    }

    /**
     * The flow is one object for the process and other tests move it without putting it back, so its value here says
     * nothing about how it starts (review A-IN-10). The declaration does.
     */
    @Test fun nothingIsWaitingAtFirst() {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        val source = File(root, "android/app/src/main/java/com/fullselfbrowsing/phone/shell/HandsetState.kt").readText()
        assertTrue(source.contains("\n    val waiting = MutableStateFlow(false)\n"))
    }

    @Test fun unpairingClearsTheConnectionStateAndMovesBothCountersOnByOne() {
        HandsetState.bound.value = true
        HandsetState.reconnecting.value = true
        HandsetState.unreachable.value = true
        HandsetState.away.value = true
        HandsetState.pairFailed.value = true
        HandsetState.pairRefused.value = true
        HandsetState.waiting.value = true
        HandsetState.stopped.value = "Stopped from the notification."
        HandsetState.agent.value = "Codex"
        val version = HandsetState.bindingVersion.value
        val count = HandsetState.unpairs.value

        HandsetState.unpaired()

        assertFalse(HandsetState.bound.value)
        assertFalse(HandsetState.reconnecting.value)
        assertFalse(HandsetState.unreachable.value)
        assertFalse(HandsetState.away.value)
        assertFalse(HandsetState.pairFailed.value)
        assertFalse(HandsetState.pairRefused.value)
        assertFalse(HandsetState.waiting.value)
        assertEquals(version + 1, HandsetState.bindingVersion.value)
        assertEquals(count + 1, HandsetState.unpairs.value)
        // A stop's reason and the agent's name are not the pairing's to clear.
        assertEquals("Stopped from the notification.", HandsetState.stopped.value)
        assertEquals("Codex", HandsetState.agent.value)
    }

    @Test fun pairingsAndUnpairsOnSeveralThreadsLoseNoCount() {
        // Review IN-53: paired() runs on OkHttp's reader thread and unpaired() on the observation thread or a worker, so
        // each counter moves on in one atomic update and no bump is lost.
        val version = HandsetState.bindingVersion.value
        val count = HandsetState.unpairs.value
        val rounds = 5_000
        val start = CountDownLatch(1)
        val threads = (0 until 8).map { i ->
            // Each pairing thread writes its own preferences, so only the counters are shared.
            val own = object : ContextWrapper(null) {
                private val mine = MemoryPrefs()
                override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = mine
                override fun getFilesDir(): File = dir
            }
            thread {
                start.await()
                repeat(rounds) { if (i % 2 == 0) HandsetState.paired(own, ConsentCopy.agentLabel) else HandsetState.unpaired() }
            }
        }
        start.countDown()
        threads.forEach { it.join() }
        assertEquals(version + 8L * rounds, HandsetState.bindingVersion.value)
        assertEquals(count + 4L * rounds, HandsetState.unpairs.value)
    }

    @Test fun everyUnpairMovesTheCounterEvenWhenAlreadyUnbound() {
        // Amendment 16: the shell leaves the panel for the pairing page on every Unpair, bound or not.
        HandsetState.bound.value = false
        val count = HandsetState.unpairs.value
        HandsetState.unpaired()
        HandsetState.unpaired()
        assertEquals(count + 2, HandsetState.unpairs.value)
        assertFalse(HandsetState.bound.value)
    }

    @Test fun pairingEndsTheWait() {
        HandsetState.waiting.value = true
        HandsetState.away.value = true
        HandsetState.paired(context, ConsentCopy.agentLabel)
        assertFalse(HandsetState.waiting.value)
        assertFalse(HandsetState.away.value)
        assertTrue(HandsetState.bound.value)
    }

    @Test fun aStopEndsTheWait() {
        HandsetState.waiting.value = true
        HandsetState.away.value = true
        HandsetState.stop(context, "Test stop.")
        assertFalse(HandsetState.waiting.value)
        assertFalse(HandsetState.away.value)
        assertFalse(HandsetState.bound.value)
        assertEquals("Test stop.", prefs.getString("stopped", null))
    }

    // D-18: the onboarded flag, and the one-time migration for a phone paired before it existed.

    @Test fun pairedWritesOnboarded() {
        HandsetState.onboarded.value = false
        HandsetState.paired(context, ConsentCopy.agentLabel)
        assertTrue(prefs.getBoolean("onboarded", false))
        assertTrue(HandsetState.onboarded.value)
    }

    @Test fun restoreMigratesAStoredBindingOnce() {
        TokenStore(dir).write("s", "d", 0L)
        assertFalse(prefs.contains("onboarded"))
        HandsetState.onboarded.value = false
        HandsetState.restore(context)
        assertTrue(prefs.getBoolean("onboarded", false))
        assertTrue(HandsetState.onboarded.value)
        // An Unpair, or Kill, strips the binding's secret and keeps the rest (review IN-51). The flag it was counted by
        // stays, so the app goes on opening on Overview.
        KillSwitch.revoke(dir)
        assertEquals(null, TokenStore(dir).readSecret())
        assertEquals("d", TokenStore(dir).readDeviceId())
        HandsetState.onboarded.value = false
        HandsetState.restore(context)
        assertTrue(prefs.getBoolean("onboarded", false))
        assertTrue(HandsetState.onboarded.value)
    }

    @Test fun aBindingUnpairedBeforeTheFlagExistedDoesNotCount() {
        // D-18 counts a live binding only, one that still has its secret. A phone unpaired before the flag existed kept
        // its device id and lost its secret, so it opens on the onboarding once (review IN-51).
        TokenStore(dir).write("s", "d", 0L)
        KillSwitch.revoke(dir)
        HandsetState.onboarded.value = true
        HandsetState.restore(context)
        assertFalse(prefs.contains("onboarded"))
        assertFalse(HandsetState.onboarded.value)
    }

    @Test fun restoreWithoutBindingStaysFalse() {
        HandsetState.onboarded.value = true
        HandsetState.restore(context)
        assertFalse(prefs.contains("onboarded"))
        assertFalse(HandsetState.onboarded.value)
    }

    @Test fun unpairedKeepsOnboarded() {
        HandsetState.paired(context, ConsentCopy.agentLabel)
        HandsetState.unpaired()
        assertTrue(HandsetState.onboarded.value)
        assertTrue(prefs.getBoolean("onboarded", false))
        // The next launch, with no binding left, still counts the phone as onboarded.
        HandsetState.restore(context)
        assertTrue(HandsetState.onboarded.value)
    }

    @Test fun onboardedWritesTheFlag() {
        HandsetState.onboarded.value = false
        HandsetState.onboarded(context)
        assertTrue(prefs.getBoolean("onboarded", false))
        assertTrue(HandsetState.onboarded.value)
        HandsetState.restore(context)
        assertTrue(HandsetState.onboarded.value)
    }
}
