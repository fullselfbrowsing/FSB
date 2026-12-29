package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.update.Release
import com.fullselfbrowsing.phone.update.UpdateStatus
import com.fullselfbrowsing.phone.update.UpdateStatus.Problem
import com.fullselfbrowsing.phone.update.UpdateStatus.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** What the Updates page says (quick task 261223-uld). */
class UpdatesCopyTest {
    private val release = Release("0.3.0", 3000L, "https://github.com/fsb.apk", 108_234_624L, null)

    @Test
    fun everyStateHasItsLine() {
        val lines = mapOf(
            UpdateStatus() to "Not checked yet",
            UpdateStatus(checked = true) to "This is the latest version",
            UpdateStatus(step = Step.Checking) to "Checking for a new version",
            UpdateStatus(release, checked = true) to "0.3.0 is available",
            UpdateStatus(release, step = Step.Downloading, percent = 42) to "Downloading 0.3.0: 42%",
            UpdateStatus(release, ready = true) to "0.3.0 is ready to install",
            UpdateStatus(release, step = Step.Installing, ready = true) to "Installing 0.3.0. FSB closes for a moment.",
            UpdateStatus(problem = Problem.Offline, checked = true) to "Couldn’t reach GitHub. Try again later.",
            UpdateStatus(release, problem = Problem.NoRoom) to "Not enough free storage for the update.",
            UpdateStatus(release, problem = Problem.Wrong) to "The download wasn’t the right file, so FSB deleted it.",
            UpdateStatus(release, ready = true, problem = Problem.AgentAtWork) to "An agent is working. Try again when it’s done.",
            UpdateStatus(release, ready = true, problem = Problem.Failed) to "This phone couldn’t install 0.3.0. Try again.",
        )
        for ((status, line) in lines) assertEquals(line, UpdatesCopy.line(status))
        assertEquals("each its own", lines.size, lines.values.toSet().size)
    }

    @Test
    fun installShowsTheSizeWhateverElseThePageSays() {
        // So a tap on mobile data is a choice, also right after a download that failed.
        assertEquals("103 MB", UpdatesCopy.size(release))
        val page = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/UpdatesPage.kt")
        assertTrue(page.contains("value = if (now.ready) null else UpdatesCopy.size(release)"))
    }

    @Test
    fun theHintSaysWhenItAsksAndWhenItInstalls() {
        for (said in listOf("Once a day", "Wi-Fi", "GitHub", "no agent is working")) assertTrue(said, UpdatesCopy.AUTO_HINT.contains(said))
        assertTrue(UpdatesCopy.PERMISSION.contains("only once"))
        assertEquals("FSB is now 0.3.0", NoticeCopy.updated("0.3.0"))
        assertEquals("FSB 0.3.0 is ready", NoticeCopy.updateReady("0.3.0"))
    }

    @Test
    fun theInstallGoesThroughAndroidsOneTimePage() {
        val page = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/shell/UpdatesPage.kt")
        assertTrue(page.contains("Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES"))
        // The wish outlives the process, which that page may end, and is used once.
        assertTrue(page.contains("var asked by rememberSaveable { mutableStateOf(false) }"))
        val back = page.substringAfter("LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {").substringBefore("\n    }\n")
        assertTrue(back.indexOf("asked = false") < back.indexOf("if (allowed) Updates.install(app)"))
        assertTrue(page.contains("SettingsWrites.phone(app) { it.copy(autoUpdate = on) }"))
    }

    private fun repoFile(relative: String): String {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative).readText()
    }
}
