package com.fullselfbrowsing.phone.update

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import com.fullselfbrowsing.phone.update.UpdateStatus.Problem
import com.fullselfbrowsing.phone.update.UpdateStatus.Step
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** From GitHub's list to a file that may be installed, and what the page says on the way (quick task 261223-uld). */
class UpdaterTest {
    @get:Rule val folder = TemporaryFolder()

    private val bytes = ByteArray(200_000) { (it % 251).toByte() }
    private val dir by lazy { File(folder.root, "update") }
    private val store = UpdateStore(MemoryPrefs())
    private val installed = Signed("com.fullselfbrowsing.phone", 2000L, setOf(UpdateCheck.RELEASE_CERT))
    private var inside: Signed? = installed.copy(code = 3000L)
    private var answer: String? = list("0.3.0")
    private val seen = ArrayList<UpdateStatus>()
    private var now = UpdateStatus()

    private fun list(vararg versions: String) = JSONArray(versions.map { version ->
        JSONObject().put("tag_name", "android-v$version").put("draft", false).put("prerelease", false).put("assets", JSONArray(listOf(
            JSONObject().put("name", "fsb-for-android-v$version.apk").put("state", "uploaded").put("size", bytes.size)
                .put("browser_download_url", "https://github.com/fsb.apk"))))
    }).toString()

    private fun updater() = Updater(installed, store, { answer }, UpdateDownload(dir, room = { Long.MAX_VALUE }), { inside }) { change ->
        now = change(now)
        seen += now
    }

    /** Points the known release at [server], as only this test may. */
    private fun from(server: UpdateServer) {
        store.release = store.release!!.copy(url = server.url)
    }

    @Test
    fun aNewerReleaseIsShownAndKept() {
        assertTrue(updater().look())
        assertEquals(listOf(Step.Checking, Step.None), seen.map { it.step })
        assertEquals("0.3.0", now.release?.version)
        assertTrue(now.checked)
        assertFalse(now.ready)
        assertNull(now.problem)
        // It is known to the next process too.
        assertEquals("0.3.0", updater().rest().release?.version)
    }

    @Test
    fun theVersionInstalledOrAnOlderOneIsNoUpdate() {
        for (version in listOf("0.2.0", "0.1.0")) {
            answer = list(version)
            assertTrue(updater().look())
            assertNull(updater().known())
            assertEquals(UpdateStatus(checked = true), now)
        }
    }

    @Test
    fun aListThatCannotBeReadLeavesWhatWasKnown() {
        updater().look()
        for (nothing in listOf(null, "[]", "<html>")) {
            answer = nothing
            assertFalse(updater().look())
            assertEquals(Problem.Offline, now.problem)
            assertEquals("0.3.0", now.release?.version)
        }
        // Android stopped it: that is no trouble to tell the owner of.
        assertFalse(updater().look { true })
        assertNull(now.problem)
    }

    @Test
    fun aReleaseTakenBackIsNotInstalled() {
        updater().look()
        dir.mkdirs()
        File(dir, "3000.apk").writeBytes(bytes)
        assertNotNull(updater().ready())
        answer = list("0.2.0")
        updater().look()
        assertNull(updater().ready())
        updater().settle()
        assertEquals("and its APK goes", emptyList<String>(), dir.list()!!.toList())
    }

    @Test
    fun itBringsTheFileAndShowsHowFarItIs() {
        updater().look()
        seen.clear()
        UpdateServer { UpdateServer.file(it, bytes) }.use { server ->
            from(server)
            assertEquals(File(dir, "3000.apk"), updater().bring())
        }
        assertEquals(Step.Downloading, seen.first().step)
        assertEquals(0, seen.first().percent)
        val percents = seen.filter { it.step == Step.Downloading }.map { it.percent }
        assertEquals(percents.distinct().sorted(), percents)
        assertEquals(100, percents.last())
        assertTrue(now.ready)
        assertEquals(Step.None, now.step)
        // Read again before an install, without a word on the page about a download.
        seen.clear()
        assertNotNull(updater().bring())
        assertTrue(seen.none { it.step == Step.Downloading })
    }

    @Test
    fun aTapOnInstallAsksGithubAgainFirst() {
        updater().look()
        dir.mkdirs()
        val here = File(dir, "3000.apk").apply { writeBytes(bytes) }
        assertEquals(here, updater().bringNewest())
        answer = null
        assertEquals("GitHub is away, and the file is here", here, updater().bringNewest())
        here.delete()
        assertNull("GitHub is away, and nothing is here", updater().bringNewest())
        assertEquals(Problem.Offline, now.problem)
        // Taken back since: an older page can no longer install it, even when its file is here.
        here.writeBytes(bytes)
        answer = list("0.2.0")
        assertNull(updater().bringNewest())
        assertEquals(UpdateStatus(checked = true), now)
    }

    @Test
    fun aFileThatIsNoFsbIsDeletedAndNotTriedAgainByItself() {
        updater().look()
        for (other in listOf(null, installed.copy(code = 3000L, signers = setOf("ab")), installed.copy(name = "com.example", code = 3000L), installed)) {
            inside = other
            UpdateServer { UpdateServer.file(it, bytes) }.use { server ->
                from(server)
                store.failed = 0L
                assertNull(updater().bring())
            }
            assertEquals(Problem.Wrong, now.problem)
            assertEquals(3000L, store.failed)
            assertEquals(emptyList<String>(), dir.list()!!.toList())
        }
        // The next process still says that this phone could not take it.
        assertEquals(Problem.Failed, updater().rest().problem)
        // A newer version starts afresh.
        answer = list("0.3.0", "0.4.0")
        updater().look()
        assertNull(now.problem)
    }

    @Test
    fun aFileThatWaitedIsReadAgainAndNeverReplacedByItself() {
        updater().look()
        assertNull("nothing is here", updater().waiting())
        store.release = store.release!!.copy(sha256 = UpdateDownload.hex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes)))
        dir.mkdirs()
        val here = File(dir, "3000.apk").apply { writeBytes(bytes) }
        assertEquals(here, updater().waiting())
        // The very file of the release, which could not be read this once: it stays, and the version is not given up.
        inside = null
        assertNull(updater().waiting())
        assertEquals(Problem.Failed, now.problem)
        assertTrue(here.exists())
        assertEquals(0L, store.failed)
        inside = installed.copy(code = 3000L)
        assertEquals(here, updater().waiting())
        assertNull(now.problem)
        // It went bad on the phone: it goes, and the next daily look brings it again.
        here.writeBytes(bytes.copyOf().also { it[7] = 0 })
        assertNull(updater().waiting())
        assertFalse(here.exists())
        assertEquals(0L, store.failed)
    }

    @Test
    fun aDropOrAStopIsNotAFailedVersion() {
        updater().look()
        UpdateServer { null }.use { server ->
            from(server)
            assertNull(updater().bring())
        }
        assertEquals(Problem.Offline, now.problem)
        assertNull(updater().bring { true })
        assertNull(now.problem)
        assertEquals(Step.None, now.step)
        assertEquals(0L, store.failed)
    }

    @Test
    fun nothingNewerBringsNothing() {
        assertNull(updater().bring())
        assertEquals(emptyList<UpdateStatus>(), seen)
    }

    @Test
    fun afterAnUpdateItsFilesGoAndANewerOnesStay() {
        store.release = Release("0.2.0", 2000L, "https://github.com/fsb.apk", bytes.size.toLong(), null)
        dir.mkdirs()
        File(dir, "2000.apk").writeBytes(bytes)
        updater().settle()
        assertEquals(emptyList<String>(), dir.list()!!.toList())
        store.release = Release("0.3.0", 3000L, "https://github.com/fsb.apk", bytes.size.toLong(), null)
        for (name in listOf("2000.apk", "3000.part")) File(dir, name).writeBytes(ByteArray(10))
        updater().settle()
        assertEquals(listOf("3000.part"), dir.list()!!.toList())
    }
}
