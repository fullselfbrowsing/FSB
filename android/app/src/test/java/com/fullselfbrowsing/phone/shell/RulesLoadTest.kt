package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Review IN-02 of quick task 261216-600: the access prefs and the audit file are not read on the main thread. */
class RulesLoadTest {
    private val root = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test
    fun theRulesTabLoadsTheStoreAndThePendingListOffTheMainThread() {
        val panel = file("$root/shell/ControlPanel.kt")
        assertTrue(panel.contains("produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }"))
        assertTrue(panel.contains("value = withContext(Dispatchers.IO) { access.pending() }"))
        assertFalse(panel.contains("remember { AppAccess.install(context) }"))
        assertFalse(panel.contains("remember(revision, now) { access.pending() }"))
    }

    @Test
    fun theServiceLoadsTheStoreOffTheMainThreadAndTheVaultScreenNoLongerLoadsIt() {
        val service = file("$root/PhoneAccessibilityService.kt")
        val connected = service.substringAfter("override fun onServiceConnected() {").substringBefore("\n    }\n")
        assertTrue(connected.contains("AuditLog.install(filesDir).warm()"))
        assertTrue(connected.contains("observationHandler.post { AppAccess.install(this) }"))
        // The one call left on the main thread takes the store the post made, before any event is handled.
        assertTrue(connected.indexOf("observationHandler.post { AppAccess.install(this) }") < connected.indexOf("feedLaunchable()"))
        // VaultActivity keeps only the agent's authorization, which saves nothing, so it no longer loads the store.
        val vault = file("$root/shell/VaultActivity.kt")
        assertFalse(vault.contains("AppAccess.install("))
    }

    @Test
    fun theVaultFormsLoadTheStoreOffTheMainThreadBeforeTheyCheckAnApp() {
        // VaultActivity no longer loads it, so the forms do, as the Rules tab does; until then the save rule would
        // read only the fixed no-go list.
        val forms = file("$root/shell/VaultForms.kt")
        assertTrue(forms.contains("produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }"))
        assertFalse(forms.contains("remember { AppAccess.install(context) }"))
        assertTrue(forms.contains("saveEnabled = !busy && access != null"))
        assertTrue(forms.contains("saveEnabled = open && access != null"))
        assertTrue(forms.contains("if (access == null) null else rows?.filter { VaultEntryRules.appAllowed(it.pkg) }"))
    }

    @Test
    fun theTickLivesInThePendingCardAlone() {
        // Review IN-03: the 30-second tick and pending writes recompose the pending card, not every app row.
        val panel = file("$root/shell/ControlPanel.kt")
        val loaded = panel.substringAfter("private fun RulesLoaded(access: AppAccessStore) {").substringBefore("\n}\n")
        val card = panel.substringAfter("private fun PendingCard(").substringBefore("\n}\n")
        assertTrue(card.contains("delay(30_000)"))
        assertTrue(card.contains("produceState(emptyList<AppAccess.Request>(), revision(), now)"))
        assertTrue(card.contains("RulesCopy.askedAgo(request.at, now)"))
        assertFalse(loaded.contains("delay(30_000)"))
        assertFalse(Regex("\\bnow\\b").containsMatchIn(loaded))
        assertFalse(loaded.contains("access.pending()"))
        assertTrue(loaded.contains("PendingCard(access, { revision + pendingRevision }, rows != null, labels, icons)"))
        assertTrue(loaded.contains("if (key == AppAccess.PENDING_KEY) pendingRevision++ else revision++"))
    }

    private fun file(relative: String): String {
        val repo = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(repo, relative).readText()
    }
}
