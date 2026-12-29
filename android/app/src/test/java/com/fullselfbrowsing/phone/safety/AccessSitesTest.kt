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
 * Quick task 261216-600 (D-02, binding answer 5): a capability and the vault follow the target app's mode, app_off
 * or app_ask. Since quick task 261216-pn4 every app is Auto out of the box. Checked against an installed store, the
 * way the service runs them.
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
        assertEquals(listOf(MAIL, GMAIL), CapabilityCatalog.offered(all).map { it.service })
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Off))
        assertEquals(listOf(MAIL), CapabilityCatalog.offered(all).map { it.service })
    }

    @Test
    fun anInvokeAnswersTheTargetsMode() {
        assertEquals(AppAccess.APP_OFF, CapabilityCatalog.targetRefusal(capability(OFF)))
        assertEquals(AppAccess.APP_ASK, CapabilityCatalog.targetRefusal(capability(ASK)))
        assertNull(CapabilityCatalog.targetRefusal(capability(MAIL)))
        assertNull(CapabilityCatalog.targetRefusal(capability(GMAIL)))
        assertNull(CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Shortcut)))
        assertNull(CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Reply)))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Off))
        assertEquals(AppAccess.APP_OFF, CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Shortcut)))
        assertEquals(AppAccess.APP_OFF, CapabilityCatalog.targetRefusal(capability(GMAIL, Backing.Reply)))
    }

    @Test
    fun theUnavailableCodeFollowsTheBacking() {
        assertEquals("remote_input_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.Reply)))
        assertEquals("app_shortcut_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.Shortcut)))
        assertEquals("capability_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.Intent)))
        assertEquals("capability_unavailable", CapabilityCatalog.unavailableCode(capability(MAIL, Backing.DeepLink)))
    }

    @Test
    fun theVaultAnswersTheAppsMode() {
        assertEquals(AppAccess.APP_OFF, VaultController.accessCode(OFF))
        assertEquals(AppAccess.APP_ASK, VaultController.accessCode(ASK))
        assertNull(VaultController.accessCode(MAIL))
        assertNull(VaultController.accessCode(GMAIL))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Off))
        assertEquals(AppAccess.APP_OFF, VaultController.accessCode(GMAIL))
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Ask))
        assertEquals(AppAccess.APP_ASK, VaultController.accessCode(GMAIL))
    }

    @Test
    fun anAuthenticatorAppIsRefusedAtEverySiteUntilItsRowIsSet() {
        // Quick task 261221-5q5 (A1): no capability is offered or run for it and the vault fills nothing there.
        assertEquals(listOf(MAIL), CapabilityCatalog.offered(listOf(AUTHY, MAIL).map { capability(it) }).map { it.service })
        assertEquals(AppAccess.APP_OFF, CapabilityCatalog.targetRefusal(capability(AUTHY)))
        assertEquals(AppAccess.APP_OFF, VaultController.accessCode(AUTHY))
        assertEquals(AUTHY to AppAccess.APP_OFF, AppAccess.refusingHandler(listOf(MAIL, AUTHY)))
        assertTrue(VaultEntryRules.appAllowed(AUTHY))
        assertTrue(store.setMode(AUTHY, AppAccess.Mode.Auto))
        assertEquals(listOf(AUTHY, MAIL), CapabilityCatalog.offered(listOf(AUTHY, MAIL).map { capability(it) }).map { it.service })
        assertNull(CapabilityCatalog.targetRefusal(capability(AUTHY)))
        assertNull(VaultController.accessCode(AUTHY))
    }

    @Test
    fun appAccessNeverRefusesASave() {
        // Quick task 261216-pn4 (A-01): a sensitive app, a system screen and an Off or Ask app can all hold a saved
        // login. Fills there are still refused with app_off or app_ask.
        for (app in listOf(GMAIL, OFF, ASK, "com.android.permissioncontroller", "com.example.bankapp")) {
            assertTrue(app, VaultEntryRules.appAllowed(app))
        }
        assertTrue(store.setMode(GMAIL, AppAccess.Mode.Off))
        assertTrue(VaultEntryRules.appAllowed(GMAIL))
        assertFalse(VaultEntryRules.appAllowed("com.fullselfbrowsing.phone"))
        assertFalse(VaultEntryRules.appAllowed("not a package"))
    }

    private fun capability(service: String, backing: Backing = Backing.Intent) =
        Capability("test.$service.${backing.name.lowercase()}", service, "A test capability", backing)

    private companion object {
        const val OFF = "com.example.off"
        const val ASK = "com.example.ask"
        const val MAIL = "com.example.mail"
        const val GMAIL = "com.google.android.gm"
        const val AUTHY = "com.authy.authy"
    }
}
