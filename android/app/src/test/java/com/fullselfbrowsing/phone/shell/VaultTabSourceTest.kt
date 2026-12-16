package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The Vault tab's wiring, read from the sources: the fourth tab and the Overview row that opens it, the capture
 * block and the surface count while it shows, the lock on leaving the app, VaultActivity's one remaining mode, and
 * the names a vault screen and the PIN lock may never use.
 */
class VaultTabSourceTest {
    private val root = "android/app/src/main/java/com/fullselfbrowsing/phone"

    @Test fun theVaultIsTheFourthTabAndTheOverviewRowOpensIt() {
        val panel = source("shell/ControlPanel.kt")
        for (expression in listOf(
            "listOf(\"Overview\", \"Sessions\", \"Rules\", \"Vault\", \"Settings\")",
            "listOf(R.drawable.ic_overview, R.drawable.ic_sessions, R.drawable.ic_rules, R.drawable.ic_vault, R.drawable.ic_settings)",
            "\"Vault\" -> VaultTab(",
            "val openVault = { tab = \"Vault\" }",
            "Secondary(OverviewCopy.SAVED_LOGINS, onClick = openVault)",
        )) assertTrue(expression, panel.contains(expression))
        assertFalse(panel.contains("vault: () -> Unit"))
        // Before the Settings branch, which is the else.
        val branches = panel.substringAfter("when (tab) {")
        assertTrue(branches.indexOf("\"Vault\" -> VaultTab(") in 0 until branches.indexOf("else -> {"))
    }

    @Test fun noVaultScreenKeepsCopiesOrLogsAndTheLockLogsNothing() {
        val screens = File(repo(), "$root/shell").listFiles { file ->
            file.name.endsWith(".kt") && (file.name.startsWith("Vault") || file.name == "PinBoxes.kt")
        }!!.toList()
        val names = screens.map { it.name }.toSet()
        assertTrue("$names", names.containsAll(listOf("VaultTab.kt", "VaultScreenOps.kt", "VaultCopy.kt", "VaultSurface.kt",
            "VaultActivity.kt", "PinBoxes.kt")))
        val logging = listOf("Log.", "println", "printStackTrace", "AuditLog")
        for (file in screens) {
            val text = file.readText()
            for (name in listOf("rememberSaveable", "SelectionContainer", "Clipboard", "SecureOff", "LazyColumn") + logging) {
                assertFalse("${file.name} names $name", text.contains(name))
            }
        }
        val lock = source("vault/VaultLock.kt")
        for (name in logging) assertFalse("VaultLock.kt names $name", lock.contains(name))
    }

    @Test fun theTabBlocksCaptureCountsAsASurfaceAndClosesItsOperationsWhenItLocks() {
        val tab = source("shell/VaultTab.kt")
        for (expression in listOf(
            "DisposableEffect(",
            "addFlags(WindowManager.LayoutParams.FLAG_SECURE)",
            "clearFlags(WindowManager.LayoutParams.FLAG_SECURE)",
            "VaultSurface.enter()",
            "VaultSurface.leave()",
            "VaultLock.state.collectAsState()",
            "remember(activity, unlocked) { VaultScreenOps(activity) }",
            "ops.close()",
        )) assertTrue(expression, tab.contains(expression))
        // The flag is lifted on dispose, in the same effect that set it.
        val secure = tab.substringAfter("addFlags(WindowManager.LayoutParams.FLAG_SECURE)").substringBefore("\n    }\n")
        assertTrue(secure.contains("onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }"))
        val surface = tab.substringAfter("var counted = false").substringBefore("\n    }\n")
        assertTrue(surface.contains("Lifecycle.Event.ON_START && !counted"))
        assertTrue(surface.contains("Lifecycle.Event.ON_STOP && counted"))
        assertTrue(surface.contains("if (counted) VaultSurface.leave()"))
        assertTrue(tab.contains("DisposableEffect(ops) { onDispose { ops.close() } }"))
    }

    @Test fun vaultActivityKeepsOnlyItsAuthorizationMode() {
        val activity = source("shell/VaultActivity.kt")
        for (expression in listOf("if (authorizationId == null) { finish(); return }", "AUTH_ID", "VaultSurface.enter()",
            "VaultSurface.leave()")) {
            assertTrue(expression, activity.contains(expression))
        }
        for (gone in listOf("VaultSettings", "OutlinedTextField", "moveLegacy", "startNewVault", "visibleScreens")) {
            assertFalse(gone, activity.contains(gone))
        }
        // It closes before any content is set.
        val create = activity.substringAfter("override fun onCreate(").substringBefore("\n    }\n")
        assertTrue(create.indexOf("if (authorizationId == null) { finish(); return }") in 0 until create.indexOf("setContent"))
    }

    @Test fun leavingTheAppLocksTheTabButARotationDoesNot() {
        val consent = source("shell/ConsentActivity.kt")
        val stop = consent.substringAfter("override fun onStop() {").substringBefore("\n    }\n")
        assertTrue(stop.contains("if (!isChangingConfigurations) VaultLock.leave(SystemClock.elapsedRealtime())"))
        assertTrue(stop.indexOf("VaultLock.leave(") < stop.indexOf("super.onStop()"))
        val start = consent.substringAfter("override fun onStart() {").substringBefore("\n    }\n")
        assertTrue(start.contains("VaultLock.cameBack(SystemClock.elapsedRealtime())"))
        assertTrue(consent.contains("ShellScreen.Panel -> ControlPanel(scan, stop, rulesRequest, pairingStatus)"))
    }

    @Test fun thePinLockNeverTouchesAKeyAndTheVaultNeverTouchesTheLock() {
        val lock = source("vault/VaultLock.kt")
        for (name in listOf("Cipher", "KeyStore", "SecretKeySpec", "VaultKeyWrap", "operationCipher", "VaultStore")) {
            assertFalse("VaultLock.kt names $name", lock.contains(name))
        }
        for (expression in listOf("MessageDigest.isEqual", "clearPassword()", "commit()", "Intent.ACTION_SCREEN_OFF",
            "RECEIVER_NOT_EXPORTED", "\"PBKDF2WithHmacSHA256\"", "\"fsb-vault-lock\"")) {
            assertTrue(expression, lock.contains(expression))
        }
        // The counted try is on disk before the derivation runs.
        val verify = lock.substringAfter("fun verify(pin: CharArray): PinResult {").substringBefore("\n    }\n")
        assertTrue(verify.indexOf(".putInt(FAILURES, counted)") in 0 until verify.indexOf("derive(pin, salt, count)"))
        for (name in listOf("VaultStore.kt", "VaultSequence.kt", "VaultFile.kt", "VaultKeyWrap.kt", "VaultController.kt")) {
            assertFalse("$name names VaultLock", source("vault/$name").contains("VaultLock"))
        }
    }

    @Test fun theDeniedGroupsAreStoredOnTheVaultThreadWithinTheirCap() {
        val store = source("vault/VaultStore.kt")
        val set = store.substringAfter("fun setDenied(").substringBefore("\n    }\n")
        for (expression in listOf("executor.execute", "GROUP_ID::matches", "MAX_DENIED", "VaultIndex.DENIED", ".commit()",
            "main.post { done(saved) }")) {
            assertTrue(expression, set.contains(expression))
        }
    }

    private fun source(name: String): String = File(repo(), "$root/$name").readText()

    private fun repo(): String = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
}
