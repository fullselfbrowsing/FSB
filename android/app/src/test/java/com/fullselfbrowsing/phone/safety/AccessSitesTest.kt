package com.fullselfbrowsing.phone.safety

import com.fullselfbrowsing.phone.capability.Backing
import com.fullselfbrowsing.phone.capability.Capability
import com.fullselfbrowsing.phone.capability.CapabilityCatalog
import com.fullselfbrowsing.phone.vault.VaultController
import com.fullselfbrowsing.phone.vault.VaultEntryRules
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Quick task 261216-600 (D-02, binding answer 5): a capability follows its target app's mode, and the vault
 * answers app_off or app_ask for those modes while a no-go app keeps the code it had. Checked against an
 * installed store, the way the service runs them.
 */
class AccessSitesTest {
    private val store = AppAccessStore(MemoryPrefs()) { 1_000_000_000L }

    @Before
    fun install() {
        assertTrue(store.setMode(OFF, AppAccess.Mode.Off))
        assertTrue(store.setMode(ASK, AppAccess.Mode.Ask))
        AppAccess.use(store)
    }

    @After
    fun reset() {
        AppAccess.use(null)
        AuditLog.use(null)
    }

    @Test
    fun searchOffersOnlyAppsThatAnswerAuto() {
        val all = listOf(OFF, ASK, MAIL, GMAIL).map { capability(it) }
        assertEquals(listOf(MAIL), CapabilityCatalog.offered(all).map { it.service })
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Auto))
        assertEquals(listOf(MAIL, GMAIL), CapabilityCatalog.offered(all).map { it.service })
    }

    @Test
    fun anInvokeAnswersTheTargetsModeAndANoGoTargetKeepsItsCode() {
        assertEquals(AppAccess.APP_OFF, CapabilityCatalog.targetRefusal(capability(OFF)))
        assertEquals(AppAccess.APP_ASK, CapabilityCatalog.targetRefusal(capability(ASK)))
        assertNull(CapabilityCatalog.targetRefusal(capability(MAIL)))
        assertEquals("app_shortcut_unavailable", CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Shortcut)))
        assertEquals("remote_input_unavailable", CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Reply)))
        assertEquals("capability_unavailable", CapabilityCatalog.targetRefusal(capability(GMAIL)))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Auto))
        assertNull(CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Shortcut)))
    }

    @Test
    fun theUnavailableCodeFollowsTheBacking() {
        assertEquals("remote_input_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.Reply)))
        assertEquals("app_shortcut_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.Shortcut)))
        assertEquals("capability_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.Intent)))
        assertEquals("capability_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.DeepLink)))
    }

    @Test
    fun theVaultAnswersTheAppsModeAndANoGoAppKeepsVaultUnavailable() {
        assertEquals(AppAccess.APP_OFF, VaultController.accessCode(OFF))
        assertEquals(AppAccess.APP_ASK, VaultController.accessCode(ASK))
        assertNull(VaultController.accessCode(MAIL))
        assertEquals("vault_unavailable", VaultController.accessCode(GMAIL))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Auto))
        assertNull(VaultController.accessCode(GMAIL))
    }

    @Test
    fun onlyANoGoAnswerRefusesASave() {
        assertFalse(VaultEntryRules.appAllowed(GMAIL))
        assertTrue(VaultEntryRules.appAllowed(OFF))
        assertTrue(VaultEntryRules.appAllowed(ASK))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Auto))
        assertTrue(VaultEntryRules.appAllowed(GMAIL))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Ask))
        assertTrue(VaultEntryRules.appAllowed(GMAIL))
        // The permission controller is locked whatever the store holds.
        assertFalse(VaultEntryRules.appAllowed("com.android.permissioncontroller"))
    }

    private fun capability(service: String, backing: Backing = Backing.Intent) =
        Capability("test.$service.${backing.name.lowercase()}", service, "A test capability", backing)

    private companion object {
        const val OFF = "com.example.off"
        const val ASK = "com.example.ask"
        const val MAIL = "com.example.mail"
        const val GMAIL = "com.google.android.gm"
    }
}
