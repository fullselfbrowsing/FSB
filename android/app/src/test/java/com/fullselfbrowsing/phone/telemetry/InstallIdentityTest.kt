package com.fullselfbrowsing.phone.telemetry

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread

class InstallIdentityTest {
    private val store = MemoryTelemetryStore()

    @Test
    fun theFirstCallMakesTheIdAndKeepsItOnTheDisk() {
        val id = InstallIdentity(store).getOrCreate()!!
        assertTrue(id, InstallIdentity.valid(id))
        assertEquals(id, store.disk[TelemetryStore.INSTALL])
        assertEquals(id, InstallIdentity(store).getOrCreate())
        assertEquals("made once", 1, store.writes)
    }

    @Test
    fun aStoredValueThatIsNoUuidV4IsReplaced() {
        for (bad in listOf("", "nope", "3f2a9c1d-0b7e-1c5a-9d1e-6a7b8c9d0e1f", "3f2a9c1d-0b7e-4c5a-7d1e-6a7b8c9d0e1f", "$INSTALL_ID\n")) {
            store.map[TelemetryStore.INSTALL] = bad
            assertEquals(INSTALL_ID, InstallIdentity(store) { INSTALL_ID }.getOrCreate())
        }
        store.map[TelemetryStore.INSTALL] = INSTALL_ID.uppercase()
        assertEquals("either case is one", INSTALL_ID.uppercase(), InstallIdentity(store).getOrCreate())
    }

    @Test
    fun anIdThatDidNotReachTheDiskIsNoneAndIsForgotten() {
        store.diskWorks = false
        assertNull(InstallIdentity(store).getOrCreate())
        assertFalse(TelemetryStore.INSTALL in store.map)
        store.works = false
        assertNull(InstallIdentity(store).getOrCreate())
    }

    @Test
    fun lookingAtTheIdMakesNone() {
        assertNull(InstallIdentity(store).stored())
        assertEquals("nothing written", 0, store.writes)
        store.map[TelemetryStore.INSTALL] = "nope"
        assertNull(InstallIdentity(store).stored())
        store.map[TelemetryStore.INSTALL] = INSTALL_ID
        assertEquals(INSTALL_ID, InstallIdentity(store).stored())
    }

    @Test
    fun callersAtOnceGetOneId() {
        val start = CountDownLatch(1)
        val ids = java.util.Collections.synchronizedSet(HashSet<String?>())
        val callers = List(8) { thread { start.await(); ids += InstallIdentity(store).getOrCreate() } }
        start.countDown()
        callers.forEach { it.join() }
        assertEquals(1, ids.size)
    }
}
