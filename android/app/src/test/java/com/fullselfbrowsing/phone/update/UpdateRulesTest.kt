package com.fullselfbrowsing.phone.update

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** When the updater acts by itself, which file it may hand to Android, and what it remembers (quick task 261223-uld). */
class UpdateRulesTest {
    private fun next(auto: Boolean = true, ready: Boolean = true, failed: Boolean = false, silent: Boolean = true,
        agent: Boolean = false, inFront: Boolean = false) = UpdateRules.next(auto, ready, failed, silent, agent, inFront)

    @Test
    fun itInstallsOnlyWhenNothingIsInTheWay() {
        assertEquals(Next.Install, next())
        assertEquals("an agent is at work", Next.Wait, next(agent = true))
        assertEquals("FSB is open", Next.Wait, next(inFront = true))
        assertEquals("the switch is off", Next.Stop, next(auto = false))
        assertEquals("nothing is ready", Next.Stop, next(ready = false))
        assertEquals("this phone could not take it", Next.Stop, next(failed = true))
        // Of all the ways the six can stand, one installs.
        val all = (0 until 64).map { n -> List(6) { n shr it and 1 == 1 } }
        assertEquals(1, all.count { UpdateRules.next(it[0], it[1], it[2], it[3], it[4], it[5]) == Next.Install })
    }

    @Test
    fun aVersionThatNeedsATapIsToldWhateverElseGoesOn() {
        assertEquals(Next.Tell, next(silent = false))
        assertEquals("a quiet notification is in nobody's way", Next.Tell, next(silent = false, agent = true, inFront = true))
        assertEquals(Next.Stop, next(silent = false, auto = false))
        assertEquals(Next.Stop, next(silent = false, failed = true))
        assertEquals(Next.Stop, next(silent = false, ready = false))
    }

    @Test
    fun onlyAndroidTwelveAndLaterCanInstallWithNoTap() {
        assertFalse(UpdateRules.silent(30, allowed = true, needsTap = false))
        for (sdk in listOf(31, 34, 37)) {
            assertTrue(UpdateRules.silent(sdk, allowed = true, needsTap = false))
            assertFalse("the owner has not let FSB install apps", UpdateRules.silent(sdk, allowed = false, needsTap = false))
            assertFalse("Android asked for a tap for this version", UpdateRules.silent(sdk, allowed = true, needsTap = true))
        }
    }

    private val release = Release("0.3.0", 3000L, "https://github.com/fsb.apk", 10L, null)
    private val installed = Signed("com.fullselfbrowsing.phone", 2000L, setOf(UpdateCheck.RELEASE_CERT))
    private val newer = installed.copy(code = 3000L)

    @Test
    fun onlyTheSameAppWithTheSameKeyAndTheVersionPromisedFits() {
        assertTrue(UpdateCheck.fits(installed, newer, release))
        val refused = mapOf(
            "no APK" to null,
            "another package" to newer.copy(name = "com.example.other"),
            "another key" to newer.copy(signers = setOf("ab")),
            "one key more" to newer.copy(signers = installed.signers + "ab"),
            "no signature" to newer.copy(signers = emptySet()),
            "another version than the release's" to newer.copy(code = 3001L),
        )
        for ((why, apk) in refused) assertFalse(why, UpdateCheck.fits(installed, apk, release))
        assertFalse("this version", UpdateCheck.fits(newer, newer, release))
        assertFalse("an older version", UpdateCheck.fits(installed.copy(code = 4000L), newer, release))
        assertFalse("two unsigned", UpdateCheck.fits(installed.copy(signers = emptySet()), newer.copy(signers = emptySet()), release))
    }

    @Test
    fun onlyACopyWithTheReleaseKeyUpdatesItself() {
        assertTrue(UpdateCheck.updatesItself(installed))
        assertFalse(UpdateCheck.updatesItself(null))
        assertFalse("a build from this computer", UpdateCheck.updatesItself(installed.copy(signers = setOf("ab"))))
        assertFalse(UpdateCheck.updatesItself(installed.copy(signers = installed.signers + "ab")))
        // The certificate GitHub prints under the first release.
        val published = checkNotNull(javaClass.getResource("/update/releases.json")).readText()
        assertTrue(published.contains("Signing certificate SHA-256: `${UpdateCheck.RELEASE_CERT}`"))
    }

    @Test
    fun theStoreKeepsWhatItIsGiven() {
        val prefs = MemoryPrefs()
        val store = UpdateStore(prefs)
        assertNull(store.release)
        assertFalse(store.checked)
        assertEquals(listOf(0L, 0L, 0L, 0L), listOf(store.failed, store.needsTap, store.told, store.installing))
        store.release = release
        store.checked = true
        store.failed = 1L
        store.needsTap = 2L
        store.told = 3L
        store.installing = 4L
        val again = UpdateStore(prefs)
        assertEquals(release, again.release)
        assertTrue(again.checked)
        assertEquals(listOf(1L, 2L, 3L, 4L), listOf(again.failed, again.needsTap, again.told, again.installing))
        store.release = null
        assertNull(again.release)
    }
}
