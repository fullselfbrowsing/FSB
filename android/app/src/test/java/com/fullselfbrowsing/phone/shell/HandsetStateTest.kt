package com.fullselfbrowsing.phone.shell

import android.content.ContextWrapper
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class HandsetStateTest {
    private val prefs = MemoryPrefs()
    private val context = object : ContextWrapper(null) {
        override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = prefs
    }

    // HandsetState is one object for the process, so every test puts each flow back as it found it.
    private val bound = HandsetState.bound.value
    private val reconnecting = HandsetState.reconnecting.value
    private val pairFailed = HandsetState.pairFailed.value
    private val unreachable = HandsetState.unreachable.value
    private val paused = HandsetState.paused.value
    private val stopped = HandsetState.stopped.value
    private val agent = HandsetState.agent.value
    private val bindingVersion = HandsetState.bindingVersion.value
    private val waiting = HandsetState.waiting.value
    private val unpairs = HandsetState.unpairs.value

    @After fun restore() {
        HandsetState.bound.value = bound
        HandsetState.reconnecting.value = reconnecting
        HandsetState.pairFailed.value = pairFailed
        HandsetState.unreachable.value = unreachable
        HandsetState.paused.value = paused
        HandsetState.stopped.value = stopped
        HandsetState.agent.value = agent
        HandsetState.bindingVersion.value = bindingVersion
        HandsetState.waiting.value = waiting
        HandsetState.unpairs.value = unpairs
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
        HandsetState.pairFailed.value = true
        HandsetState.waiting.value = true
        HandsetState.stopped.value = "Stopped from the notification."
        HandsetState.agent.value = "Codex"
        val version = HandsetState.bindingVersion.value
        val count = HandsetState.unpairs.value

        HandsetState.unpaired()

        assertFalse(HandsetState.bound.value)
        assertFalse(HandsetState.reconnecting.value)
        assertFalse(HandsetState.unreachable.value)
        assertFalse(HandsetState.pairFailed.value)
        assertFalse(HandsetState.waiting.value)
        assertEquals(version + 1, HandsetState.bindingVersion.value)
        assertEquals(count + 1, HandsetState.unpairs.value)
        // A stop's reason and the agent's name are not the pairing's to clear.
        assertEquals("Stopped from the notification.", HandsetState.stopped.value)
        assertEquals("Codex", HandsetState.agent.value)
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
        HandsetState.paired(context, ConsentCopy.agentLabel)
        assertFalse(HandsetState.waiting.value)
        assertTrue(HandsetState.bound.value)
    }

    @Test fun aStopEndsTheWait() {
        HandsetState.waiting.value = true
        HandsetState.stop(context, "Test stop.")
        assertFalse(HandsetState.waiting.value)
        assertFalse(HandsetState.bound.value)
        assertEquals("Test stop.", prefs.getString("stopped", null))
    }
}
