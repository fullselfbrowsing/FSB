package com.fullselfbrowsing.phone.vault

import android.content.SharedPreferences
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.UserNotAuthenticatedException
import com.fullselfbrowsing.phone.safety.MemoryPrefs
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.security.InvalidKeyException
import java.security.UnrecoverableKeyException
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The second vault key and the one-time update: which key the stored JSON names, when the old key may go, the
 * update's order on fakes, the commit that puts the version-1 blob back when its write fails, the wrap's version
 * field, and the key spec and screen-lock gate, which the Keystore cannot run under JUnit, pinned by source.
 */
class VaultRewrapTest {
    @Test fun theStoredJsonSaysWhichKeyWrapsTheVaultKey() {
        assertEquals(WrapKind.None, VaultRewrap.kindOf(null))
        assertEquals(WrapKind.Biometric, VaultRewrap.kindOf("{\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unlocked, VaultRewrap.kindOf("{\"v\":2,\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("{\"v\":3,\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("{\"v\":1,\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("not json"))
        // A version that only looks like 2 is not 2.
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("{\"v\":\"2\",\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("{\"v\":2.5,\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("{\"v\":null,\"iv\":\"a\",\"data\":\"b\"}"))
        assertEquals(WrapKind.Unknown, VaultRewrap.kindOf("[2]"))
    }

    @Test fun theOldKeyGoesOnlyWhenNoBlobAndNoReadableLegacyEntryNeedsIt() {
        assertTrue(VaultRewrap.sweepDue(WrapKind.None, legacyLeft = false))
        assertTrue(VaultRewrap.sweepDue(WrapKind.Unlocked, legacyLeft = false))
        for (kind in WrapKind.entries) assertFalse(kind.name, VaultRewrap.sweepDue(kind, legacyLeft = true))
        assertFalse(VaultRewrap.sweepDue(WrapKind.Biometric, legacyLeft = false))
        assertFalse(VaultRewrap.sweepDue(WrapKind.Unknown, legacyLeft = false))
    }

    /** The update's ports, with every call logged. The "wrap" is a plain Base64 copy; the Keystore is not here. */
    private class FakeRewrap(var stored: String? = V1) : VaultRewrap.Ports {
        val calls = mutableListOf<String>()
        val handed = mutableListOf<ByteArray>()
        var storedThrows = false
        var commitThrows = false
        var unwrapOldFails = false
        var createThrows: Exception? = null
        var wrapAs: String? = null
        var unwrapNewThrows = false
        var unwrapNewChanges = false
        var wrapThrows: Exception? = null
        var dropped = 0
        var commitAnswers = true
        var legacy = false
        var legacyThrows = false
        var deleteThrows = false
        var deleted = false

        override fun storedText(): String? {
            calls += "storedText"
            if (storedThrows) throw ClassCastException("not a string")
            return stored
        }

        override fun unwrapOld(): ByteArray {
            calls += "unwrapOld"
            if (unwrapOldFails) throw IllegalStateException("not unlocked")
            return KEY.copyOf().also { handed += it }
        }

        override fun createNew() {
            calls += "createNew"
            createThrows?.let { throw it }
        }

        override fun wrapNew(key: ByteArray): String {
            calls += "wrapNew"
            wrapThrows?.let { throw it }
            return wrapAs ?: JSONObject().put("v", 2).put("iv", "aXY=")
                .put("data", Base64.getEncoder().encodeToString(key)).toString()
        }

        override fun unwrapNew(blob: String): ByteArray {
            calls += "unwrapNew"
            if (unwrapNewThrows) throw IllegalStateException("refused")
            val back = Base64.getDecoder().decode(JSONObject(blob).getString("data"))
            if (unwrapNewChanges) back[0] = (back[0] + 1).toByte()
            return back.also { handed += it }
        }

        // The untested new key is deleted: the next update makes a fresh one, which works.
        override fun dropNew() {
            calls += "dropNew"
            dropped++
            unwrapNewThrows = false
            unwrapNewChanges = false
            wrapThrows = null
        }

        override fun commitIfStill(old: String, blob: String): Boolean {
            calls += "commitIfStill"
            if (commitThrows) throw IllegalStateException("disk")
            if (!commitAnswers || stored != old) return false
            stored = blob
            return true
        }

        override fun legacyLeft(): Boolean {
            calls += "legacyLeft"
            if (legacyThrows) throw IllegalStateException("prefs")
            return legacy
        }

        override fun deleteOld() {
            calls += "deleteOld"
            if (deleteThrows) throw IllegalStateException("keystore")
            deleted = true
        }

        fun allZeroed(): Boolean = handed.all { copy -> copy.all { it == 0.toByte() } }
    }

    @Test fun theUpdateWritesTheNewWrapBeforeTheOldKeyGoes() {
        val ports = FakeRewrap()
        assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(ports))
        assertEquals(
            listOf("storedText", "unwrapOld", "createNew", "wrapNew", "unwrapNew", "commitIfStill", "legacyLeft", "deleteOld"),
            ports.calls,
        )
        assertTrue(ports.deleted)
        // The stored blob is version 2 and holds the same vault key.
        assertEquals(WrapKind.Unlocked, VaultRewrap.kindOf(ports.stored))
        assertArrayEquals(KEY, Base64.getDecoder().decode(JSONObject(ports.stored!!).getString("data")))
        assertEquals(2, ports.handed.size)
        assertTrue(ports.allZeroed())
    }

    @Test fun theOldKeyStaysWhileALegacyEntryNeedsItOrTheCountFails() {
        val left = FakeRewrap().apply { legacy = true }
        assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(left))
        assertFalse(left.calls.contains("deleteOld"))
        assertEquals(WrapKind.Unlocked, VaultRewrap.kindOf(left.stored))
        assertTrue(left.allZeroed())

        // The vault is updated once the commit landed: a count that throws keeps the old key, and still says Updated.
        val unknown = FakeRewrap().apply { legacyThrows = true }
        assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(unknown))
        assertEquals("legacyLeft", unknown.calls.last())
        assertFalse(unknown.calls.contains("deleteOld"))
        assertTrue(unknown.allZeroed())

        // A delete that throws after the commit is left to the sweep.
        val stuck = FakeRewrap().apply { deleteThrows = true }
        assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(stuck))
        assertEquals("deleteOld", stuck.calls.last())
        assertTrue(stuck.allZeroed())
    }

    @Test fun anUpdatedOrEmptyVaultIsNotUpdatedAgain() {
        for (stored in listOf(V2, null, "{\"v\":3,\"iv\":\"a\",\"data\":\"b\"}", "not json")) {
            val ports = FakeRewrap(stored)
            assertEquals(stored, VaultRewrap.Result.NotPending, VaultRewrap.run(ports))
            assertEquals(listOf("storedText"), ports.calls)
            assertEquals(stored, ports.stored)
        }
    }

    @Test fun aNewKeyThePhoneRefusesCommitsNothing() {
        val noLock = FakeRewrap().apply { createThrows = NoScreenLockException() }
        assertEquals(VaultRewrap.Result.NoScreenLock, VaultRewrap.run(noLock))
        assertEquals(listOf("storedText", "unwrapOld", "createNew"), noLock.calls)
        assertEquals(V1, noLock.stored)
        assertTrue(noLock.allZeroed())

        for (thrown in listOf(VaultKeyRefusedException(), IllegalStateException("provider"))) {
            val refused = FakeRewrap().apply { createThrows = thrown }
            assertEquals(VaultRewrap.Result.Refused, VaultRewrap.run(refused))
            assertEquals(listOf("storedText", "unwrapOld", "createNew"), refused.calls)
            assertEquals(V1, refused.stored)
            assertTrue(refused.allZeroed())
        }
    }

    @Test fun aWrapThatDoesNotOpenToTheSameKeyCommitsNothing() {
        // Review 2 IN-01: a check that fails drops the new key, which nothing stored is under, so the next update
        // makes a fresh one rather than failing on the same one for ever.
        val changed = FakeRewrap().apply { unwrapNewChanges = true }
        assertEquals(VaultRewrap.Result.Refused, VaultRewrap.run(changed))
        assertEquals(listOf("storedText", "unwrapOld", "createNew", "wrapNew", "unwrapNew", "dropNew"), changed.calls)
        assertEquals(V1, changed.stored)
        assertEquals(2, changed.handed.size)
        assertTrue(changed.allZeroed())
        assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(changed))

        val throws = FakeRewrap().apply { unwrapNewThrows = true }
        assertEquals(VaultRewrap.Result.Refused, VaultRewrap.run(throws))
        assertEquals(listOf("storedText", "unwrapOld", "createNew", "wrapNew", "unwrapNew", "dropNew"), throws.calls)
        assertEquals(V1, throws.stored)
        assertTrue(throws.allZeroed())
        assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(throws))
        assertEquals(1, throws.dropped)

        // A wrap that throws drops the new key too, and answers as before: no screen lock, or refused.
        for ((error, result) in listOf(IllegalStateException("keystore") to VaultRewrap.Result.Refused,
            NoScreenLockException() to VaultRewrap.Result.NoScreenLock)) {
            val wrapFails = FakeRewrap().apply { wrapThrows = error }
            assertEquals(result, VaultRewrap.run(wrapFails))
            assertEquals(listOf("storedText", "unwrapOld", "createNew", "wrapNew", "dropNew"), wrapFails.calls)
            assertEquals(V1, wrapFails.stored)
            assertTrue(wrapFails.allZeroed())
            assertEquals(VaultRewrap.Result.Updated, VaultRewrap.run(wrapFails))
        }

        // A wrap that is not version 2 is never stored, and never checked.
        for (blob in listOf(V1, "{\"v\":3,\"iv\":\"a\",\"data\":\"b\"}", "not json")) {
            val wrong = FakeRewrap().apply { wrapAs = blob }
            assertEquals(blob, VaultRewrap.Result.Refused, VaultRewrap.run(wrong))
            assertEquals(listOf("storedText", "unwrapOld", "createNew", "wrapNew"), wrong.calls)
            assertEquals(V1, wrong.stored)
            assertTrue(wrong.allZeroed())
        }
    }

    @Test fun aFailedCommitOrAnOldKeyThatWillNotOpenLeavesVersionOne() {
        val failed = FakeRewrap().apply { commitAnswers = false }
        assertEquals(VaultRewrap.Result.Failed, VaultRewrap.run(failed))
        assertEquals(listOf("storedText", "unwrapOld", "createNew", "wrapNew", "unwrapNew", "commitIfStill"), failed.calls)
        assertEquals(V1, failed.stored)
        assertFalse(failed.deleted)
        assertTrue(failed.allZeroed())

        val locked = FakeRewrap().apply { unwrapOldFails = true }
        assertEquals(VaultRewrap.Result.Failed, VaultRewrap.run(locked))
        assertEquals(listOf("storedText", "unwrapOld"), locked.calls)
        assertEquals(V1, locked.stored)
        assertTrue(locked.handed.isEmpty())
    }

    /** Review IN-07: the stored read and the commit can throw as well as fail. */
    @Test fun aStoredReadOrACommitThatThrowsLeavesVersionOneAndZeroesTheKey() {
        val unread = FakeRewrap().apply { storedThrows = true }
        assertEquals(VaultRewrap.Result.Failed, VaultRewrap.run(unread))
        assertEquals(listOf("storedText"), unread.calls)
        assertEquals(V1, unread.stored)
        assertTrue(unread.handed.isEmpty())
        assertFalse(unread.deleted)

        val thrown = FakeRewrap().apply { commitThrows = true }
        assertEquals(VaultRewrap.Result.Failed, VaultRewrap.run(thrown))
        assertEquals(listOf("storedText", "unwrapOld", "createNew", "wrapNew", "unwrapNew", "commitIfStill"), thrown.calls)
        assertEquals(V1, thrown.stored)
        assertFalse(thrown.deleted)
        // The old key's copy and the check's copy.
        assertEquals(2, thrown.handed.size)
        assertTrue(thrown.allZeroed())
    }

    /**
     * A SharedPreferences over a MemoryPrefs, which is final, so this delegates. Its editors apply to memory on
     * commit, as Android's do, and with failFirst the first commit then answers false, as Android's does when the
     * disk write fails after memory changed.
     */
    private class DiskPrefs(
        private val memory: SharedPreferences,
        private val failFirst: Boolean,
        private val throwFirst: Boolean = false,
    ) : SharedPreferences by memory {
        var commits = 0

        override fun edit(): SharedPreferences.Editor = DiskEditor(memory.edit())

        private inner class DiskEditor(private val inner: SharedPreferences.Editor) : SharedPreferences.Editor {
            override fun putString(key: String, value: String?) = also { inner.putString(key, value) }
            override fun putStringSet(key: String, values: Set<String>?) = also { inner.putStringSet(key, values) }
            override fun putInt(key: String, value: Int) = also { inner.putInt(key, value) }
            override fun putLong(key: String, value: Long) = also { inner.putLong(key, value) }
            override fun putFloat(key: String, value: Float) = also { inner.putFloat(key, value) }
            override fun putBoolean(key: String, value: Boolean) = also { inner.putBoolean(key, value) }
            override fun remove(key: String) = also { inner.remove(key) }
            override fun clear() = also { inner.clear() }
            override fun apply() = inner.apply()

            override fun commit(): Boolean {
                commits++
                inner.commit()
                // As a RuntimeException from inside Android's commit(), after commitToMemory changed memory.
                if (throwFirst && commits == 1) throw IllegalStateException("write failed")
                return !(failFirst && commits == 1)
            }
        }
    }

    private fun holding(text: String, failFirst: Boolean = false, throwFirst: Boolean = false): DiskPrefs {
        val memory = MemoryPrefs()
        memory.edit().putString(VaultIndex.KEY, text).commit()
        return DiskPrefs(memory, failFirst, throwFirst)
    }

    @Test fun theCommitStoresTheNewWrapOnlyOverTheOldOne() {
        val prefs = holding(V1)
        assertTrue(commitWrappedKeyIfStill(prefs, V1, V2))
        assertEquals(V2, prefs.getString(VaultIndex.KEY, null))
        assertEquals(1, prefs.commits)

        // Another text stored: nothing is written.
        val other = holding(OTHER_V1)
        assertFalse(commitWrappedKeyIfStill(other, V1, V2))
        assertEquals(OTHER_V1, other.getString(VaultIndex.KEY, null))
        assertEquals(0, other.commits)

        val empty = DiskPrefs(MemoryPrefs(), failFirst = false)
        assertFalse(commitWrappedKeyIfStill(empty, V1, V2))
        assertNull(empty.getString(VaultIndex.KEY, null))
        assertEquals(0, empty.commits)
    }

    @Test fun aCommitWhoseDiskWriteFailsPutsTheVersionOneBlobBack() {
        val prefs = holding(V1, failFirst = true)
        assertFalse(commitWrappedKeyIfStill(prefs, V1, V2))
        // Memory reads version 1 again, so no sweep in this process deletes the key the file on disk still needs.
        val stored = prefs.getString(VaultIndex.KEY, null)
        assertEquals(V1, stored)
        val kind = VaultRewrap.kindOf(stored)
        assertEquals(WrapKind.Biometric, kind)
        assertFalse(VaultRewrap.sweepDue(kind, legacyLeft = false))
        assertEquals(2, prefs.commits)
    }

    @Test fun aCommitThatThrowsAfterMemoryChangedPutsTheVersionOneBlobBack() {
        // Review IN-04: SharedPreferencesImpl.writeToFile catches only IOException and XmlPullParserException.
        val prefs = holding(V1, throwFirst = true)
        assertFalse(commitWrappedKeyIfStill(prefs, V1, V2))
        val stored = prefs.getString(VaultIndex.KEY, null)
        assertEquals(V1, stored)
        assertFalse(VaultRewrap.sweepDue(VaultRewrap.kindOf(stored), legacyLeft = false))
        assertEquals(2, prefs.commits)
    }

    /**
     * Review 2 IN-02: a first write's commit changes memory before it writes the disk, as the update's does. One that
     * answers false, or throws after memory changed, takes the key back out of memory, so the next write in this
     * process cannot save the file under a key the disk never held.
     */
    @Test fun aFirstWritesCommitThatFailsOrThrowsLeavesNoKeyInMemory() {
        val fresh = DiskPrefs(MemoryPrefs(), failFirst = false)
        assertTrue(commitFirstWrappedKey(fresh, V2))
        assertEquals(V2, fresh.getString(VaultIndex.KEY, null))
        assertEquals(1, fresh.commits)

        // A key already stored: nothing is written over it.
        val held = holding(V2)
        assertFalse(commitFirstWrappedKey(held, OTHER_V1))
        assertEquals(V2, held.getString(VaultIndex.KEY, null))
        assertEquals(0, held.commits)

        for ((fails, throws) in listOf(true to false, false to true)) {
            val prefs = DiskPrefs(MemoryPrefs(), failFirst = fails, throwFirst = throws)
            assertFalse(commitFirstWrappedKey(prefs, V2))
            assertFalse("fails=$fails throws=$throws", prefs.contains(VaultIndex.KEY))
            assertNull(prefs.getString(VaultIndex.KEY, null))
            assertEquals(2, prefs.commits)
        }
        val store = source("vault/VaultStore.kt")
        assertTrue(store.contains("override fun commitKeyIfAbsent(blob: String): Boolean = commitFirstWrappedKey(prefs, blob)"))
        assertTrue(store.indexOf("internal fun commitFirstWrappedKey(") in 0 until store.indexOf("internal object VaultStore {"))
    }

    @Test fun theWrapIsVersionTwoAndOpensOnlyUnderItsAad() {
        val secret = SecretKeySpec(ByteArray(32) { it.toByte() }, "AES")
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret) }
        val blob = VaultKeyWrap.wrap(cipher, KEY)
        assertEquals(WrapKind.Unlocked, VaultRewrap.kindOf(blob))
        val json = JSONObject(blob)
        assertEquals(setOf("v", "iv", "data"), json.keys().asSequence().toSet())
        val decoder = Base64.getDecoder()
        val iv = decoder.decode(json.getString("iv"))
        val data = decoder.decode(json.getString("data"))
        val open = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret, GCMParameterSpec(128, iv)) }
        open.updateAAD(VaultKeyWrap.WRAP_AAD.encodeToByteArray())
        assertArrayEquals(KEY, open.doFinal(data))
        // Without the AAD it does not open, so a wrapped key can never pass for a legacy entry.
        val bare = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret, GCMParameterSpec(128, iv)) }
        try {
            bare.doFinal(data)
            fail("the wrap opened without its AAD")
        } catch (_: AEADBadTagException) {
        }
    }

    @Test fun theNewKeyIsUsableOnlyWhileUnlockedAndAsksForNoAuthentication() {
        val wrap = source("vault/VaultKeyWrap.kt")
        assertEquals(1, Regex("KeyGenParameterSpec\\.Builder\\(").findAll(wrap).count())
        assertTrue(wrap.contains("KeyGenParameterSpec.Builder(UNLOCKED_ALIAS"))
        val spec = wrap.substringAfter("KeyGenParameterSpec.Builder(UNLOCKED_ALIAS").substringBefore(".build()")
        for (call in listOf(".setUnlockedDeviceRequired(true)", "BLOCK_MODE_GCM", "ENCRYPTION_PADDING_NONE", "setKeySize(256)")) {
            assertTrue(call, spec.contains(call))
        }
        for (name in listOf("setUserAuthentication", "setInvalidatedByBiometricEnrollment", "StrongBox")) {
            assertFalse("VaultKeyWrap.kt names $name", wrap.contains(name))
        }
        assertTrue(wrap.contains("private const val BIOMETRIC_ALIAS = \"fsb.phone.vault.aes\""))
        assertTrue(wrap.contains("private const val UNLOCKED_ALIAS = \"fsb.phone.vault.key\""))
        assertTrue(wrap.contains("const val WRAP_AAD = \"fsb.phone.vault.key\\nv1\""))
        assertEquals("fsb.phone.vault.key\nv1", VaultKeyWrap.WRAP_AAD)
        // Every use of either key, the round trip's included, is bound to the AAD.
        val aad = Regex("updateAAD\\(WRAP_AAD").findAll(wrap).count()
        assertTrue(aad > 0)
        assertEquals(aad, Regex("\\.doFinal\\(").findAll(wrap).count())
        // Every wrap is version 2.
        assertTrue(wrap.substringAfter("fun wrap(cipher: Cipher, vaultKey: ByteArray): String {").substringBefore("\n    }\n")
            .contains(".put(\"v\", 2)"))
    }

    @Test fun theNewKeyIsMadeAndUsedOnlyBehindAScreenLockAndProvedFirst() {
        val wrap = source("vault/VaultKeyWrap.kt")
        val secure = wrap.substringAfter("fun secure(context: Context): Boolean =").substringBefore("\n\n")
        assertTrue(secure.contains("isDeviceSecure == true"))
        val unlocked = wrap.substringAfter("fun unlockedKey(context: Context, create: Boolean): SecretKey? {").substringBefore("\n    }\n")
        assertTrue(unlocked.trimStart().startsWith("if (!secure(context)) throw NoScreenLockException()"))
        assertTrue(unlocked.indexOf("if (!secure(context))") in 0 until unlocked.indexOf("getKey("))
        // A fresh key is proved with one wrap and unwrap before use; one that fails is deleted and refused.
        assertTrue(unlocked.indexOf("generateKey()") in 0 until unlocked.indexOf("check(roundTrips(made))"))
        val refused = unlocked.substringAfter("} catch (error: Exception) {")
        assertTrue(refused.indexOf("deleteUnlockedKey()") in 0 until refused.indexOf("throw VaultKeyRefusedException(error)"))
        // A key is wrapped only with the unlocked-device key, made when missing.
        val wrapOp = wrap.substringAfter("fun wrapOperation(context: Context): Cipher {").substringBefore("\n    }\n")
        assertTrue(wrapOp.contains("unlockedKey(context, create = true)"))
        assertTrue(wrapOp.contains("Cipher.ENCRYPT_MODE"))
        // The earlier key is only read: getKey, never made again.
        val biometric = wrap.substringAfter("fun biometricKey(): SecretKey =").substringBefore("\n\n")
        assertTrue(biometric.contains("keystore().getKey(BIOMETRIC_ALIAS, null)"))
        assertFalse(wrap.contains("KeyGenParameterSpec.Builder(BIOMETRIC_ALIAS"))
        // The unwrap picks its key by the stored version: a missing version-2 key is lost, an unknown version unreadable.
        val unwrapOp = wrap.substringAfter("fun unwrapOperation(context: Context, prefs: SharedPreferences): Cipher {").substringBefore("\n    }\n")
        assertTrue(unwrapOp.contains("WrapKind.Biometric -> biometricKey()"))
        assertTrue(unwrapOp.contains("WrapKind.Unlocked -> unlockedKey(context, create = false) ?: throw VaultKeyLostException()"))
        assertTrue(unwrapOp.contains("else -> error(\"unreadable wrapped vault key\")"))
        // The version-2 probe asks getKey only, never a Cipher. Only no key under the alias is gone: anything getKey
        // throws, an UnrecoverableKeyException included, is the Keystore failing to answer (review WR-01).
        val probe = wrap.substringAfter("fun invalidated(prefs: SharedPreferences): Boolean").substringBefore("WrapKind.Biometric ->")
        assertTrue(probe.contains("WrapKind.Unlocked -> unlockedKeyGone()"))
        val gone = wrap.substringAfter("fun unlockedKeyGone(): Boolean = try {").substringBefore("\n    }\n")
        assertTrue(gone.trimStart().startsWith("keystore().getKey(UNLOCKED_ALIAS, null) !is SecretKey"))
        assertFalse(gone.contains("Cipher.getInstance"))
        assertFalse(gone.contains("UnrecoverableKeyException"))
        assertEquals(1, gone.split("catch (").size - 1)
        assertTrue(gone.substringAfter("} catch (_: Exception) {").trimStart().startsWith("false"))
        val rest = wrap.substringAfter("WrapKind.Biometric -> biometricLost()\n        WrapKind.None -> biometricInvalidated()")
        assertTrue(rest.trimStart().startsWith("WrapKind.Unknown -> false"))
        // Deleting either key never throws.
        for (name in listOf("fun deleteUnlockedKey() {", "fun deleteBiometricKey() {")) {
            assertTrue(name, wrap.substringAfter(name).substringBefore("\n    }\n").trimStart().startsWith("runCatching { keystore().deleteEntry("))
        }
    }

    @Test fun theStoreTakesItsKeyStepByTheStoredVersion() {
        val store = source("vault/VaultStore.kt")
        assertTrue(store.contains("fun operationCipher(context: Context, write: Boolean, allowPrompt: Boolean)"))
        assertFalse(Regex("allowPrompt: Boolean\\s*=").containsMatchIn(store))
        val op = store.substringAfter("fun operationCipher(context: Context, write: Boolean, allowPrompt: Boolean)").substringBefore("\n    }\n")
        // Version 1 with no prompt allowed is the update still pending, without a Keystore call.
        val biometric = op.substringAfter("WrapKind.Biometric ->").substringBefore("WrapKind.Unlocked ->")
        val blocked = biometric.indexOf("KeyStep.Blocked(VaultFailure.UpdatePending)")
        assertTrue(biometric.indexOf("if (!allowPrompt)") in 0 until blocked)
        assertTrue(blocked in 0 until biometric.indexOf("unwrapOperation("))
        assertTrue(biometric.contains("KeyStep.Ready(VaultKeyWrap.unwrapOperation(context, prefs), wrapping = false, prompt = true)"))
        assertEquals(1, Regex("prompt = true").findAll(op).count())
        // Version 2 and a first write need no prompt, and go through the classifier.
        val unlocked = op.substringAfter("WrapKind.Unlocked ->").substringBefore("WrapKind.Unknown -> KeyStep.Blocked(VaultFailure.UnknownVersion)")
        assertTrue(unlocked.trimStart().startsWith("classified(context, stored = true) {"))
        assertTrue(unlocked.contains("KeyStep.Ready(VaultKeyWrap.unwrapOperation(context, prefs), wrapping = false, prompt = false)"))
        val wrapBranch = op.substringAfter("VaultSequence.KeyChoice.Wrap ->").substringBefore("VaultSequence.KeyChoice.Refused ->")
        assertTrue(wrapBranch.trimStart().startsWith("classified(context, stored = false) {"))
        assertTrue(wrapBranch.contains("{ it is KeyPermanentlyInvalidatedException || it is UnrecoverableKeyException }"))
        assertTrue(wrapBranch.contains("replaceOrphanKey(context)"))
        assertTrue(wrapBranch.contains("wrapping = true,\n                    prompt = false,"))
        assertTrue(op.contains("VaultSequence.KeyChoice.Refused -> KeyStep.Refused"))
        // Review IN-02: a stored key this version cannot read says so, and nothing stored is refused as before.
        assertTrue(op.contains("WrapKind.Unknown -> KeyStep.Blocked(VaultFailure.UnknownVersion)\n                WrapKind.None -> KeyStep.Refused"))
        assertFalse(op.contains("WrapKind.None, WrapKind.Unknown"))
    }

    /**
     * Review 2 WR-01: a version-1 blob whose old key is gone opens nowhere, so the update can never run over it. It is
     * lost, like a key a new enrollment invalidated: the tab offers the new vault, not the update card, and a fill is
     * refused as vault_key_invalidated before the screen lock is asked about, never as vault_update_pending.
     */
    @Test fun aVersionOneVaultWhoseOldKeyIsGoneIsLostAndNeverPendingAnUpdate() {
        val wrap = source("vault/VaultKeyWrap.kt")
        // Gone is getKey answering no key; any throw is the Keystore failing to answer, as for version 2.
        val gone = wrap.substringAfter("fun biometricKeyGone(): Boolean = try {").substringBefore("\n    }\n")
        assertTrue(gone.trimStart().startsWith("keystore().getKey(BIOMETRIC_ALIAS, null) !is SecretKey"))
        assertFalse(gone.contains("Cipher.getInstance"))
        assertEquals(1, gone.split("catch (").size - 1)
        assertTrue(gone.substringAfter("} catch (_: Exception) {").trimStart().startsWith("false"))
        assertTrue(wrap.contains("fun biometricLost(): Boolean = biometricKeyGone() || biometricInvalidated()"))
        // The stored version-1 blob reads its key's loss either way; nothing stored keeps the enrollment check only.
        val invalidated = wrap.substringAfter("fun invalidated(prefs: SharedPreferences): Boolean = when (kind(prefs)) {").substringBefore("\n    }\n")
        assertTrue(invalidated.contains("WrapKind.Biometric -> biometricLost()"))
        assertTrue(invalidated.contains("WrapKind.None -> biometricInvalidated()"))
        // The tab's operations and the update hear a missing key as lost, not as biometrics unavailable.
        val key = wrap.substringAfter("fun biometricKey(): SecretKey =").substringBefore("\n\n")
        assertTrue(key.contains("?: throw VaultKeyLostException()"))
        assertFalse(key.contains("error("))
        // So the recovery step offers the new vault over the stored blob and its file, which hides the update card.
        assertEquals(VaultRecovery.Step.OfferNewVault, VaultRecovery.step(invalidated = true, hasKey = true, hasFile = true))
        assertEquals(VaultRecovery.Step.OfferNewVault, VaultRecovery.step(invalidated = true, hasKey = true, hasFile = false))
        // And a fill hears the loss first, whatever the screen lock, and never that an update is pending.
        for (secure in listOf(true, false)) {
            var asked = 0
            val code = probeCode(WrapKind.Biometric, secure, { asked++; true }) { throw AssertionError("no key step for version 1") }
            assertEquals("vault_key_invalidated", code)
            assertEquals(1, asked)
        }
        val store = source("vault/VaultStore.kt")
        assertTrue(store.contains("probeCode(wrapKind(app), screenLock(app), VaultKeyWrap::biometricLost) {"))
        assertTrue(store.contains("override fun keyInvalidated(): Boolean = VaultKeyWrap.invalidated(prefs)"))
        assertTrue(store.contains("VaultKeyWrap.invalidated(prefs(context)),"))
    }

    /**
     * Review IN-06: on Android 12 to 14 removing the screen lock deletes the new key. With no lock, a stored vault
     * whose key is gone is lost, and only then; a first write, or a key that is still there, is told to set a lock.
     */
    @Test fun aKeyGoneWithTheScreenLockIsLostNotARetry() {
        val store = source("vault/VaultStore.kt")
        val classified = store.substringAfter("private fun classified(context: Context, stored: Boolean, make: () -> KeyStep.Ready): KeyStep {")
            .substringBefore("\n    }\n")
        val noLock = classified.substringAfter("if (!screenLock(context)) {").substringBefore("\n        }\n")
        assertTrue(noLock.contains(
            "return KeyStep.Blocked(if (stored && VaultKeyWrap.unlockedKeyGone()) VaultFailure.KeyLost else VaultFailure.NoScreenLock)"))
        // Before anything else is asked, and before the step itself.
        assertTrue(classified.indexOf("if (!screenLock(context)) {") in 0 until classified.indexOf("make()"))
        // A stored vault says so; a first write never loses a vault.
        val op = store.substringAfter("fun operationCipher(context: Context, write: Boolean, allowPrompt: Boolean)").substringBefore("\n    }\n")
        assertEquals(1, op.split("classified(context, stored = true)").size - 1)
        assertEquals(1, op.split("classified(context, stored = false)").size - 1)
        assertTrue(op.substringAfter("WrapKind.Unlocked ->").trimStart().startsWith("classified(context, stored = true)"))
        assertTrue(op.substringAfter("VaultSequence.KeyChoice.Wrap ->").trimStart().startsWith("classified(context, stored = false)"))
        // That probe is getKey alone, which works with no lock; a lost key is a fill's vault_unreadable, whose words
        // send the owner to the Vault tab, never vault_needs_screen_lock's promise to try again.
        assertEquals("vault_unreadable", fillCode(VaultFailure.KeyLost))
        val tab = File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/shell/VaultTab.kt").readText()
        val card = tab.substringAfter("private fun KeyUpdate(").substringBefore("\n}\n")
        // The tab's screen-lock line gives way to the recovery panel when the key is gone.
        assertTrue(card.indexOf("if (status.recovery == VaultRecovery.Step.OfferNewVault) return") in 0 until card.indexOf("if (!status.screenLock) {"))
    }

    /** keyFailure's arms, run on the exceptions themselves: only a key that is gone is lost. */
    @Test fun onlyAMissingOrInvalidatedKeyIsLost() {
        val never = { _: InvalidKeyException -> false }
        val always = { _: InvalidKeyException -> true }
        assertEquals(VaultFailure.NoScreenLock, keyFailure(NoScreenLockException(), always))
        assertEquals(VaultFailure.KeyRefused, keyFailure(VaultKeyRefusedException(), always))
        assertEquals(VaultFailure.KeyRefused, keyFailure(VaultKeyRefusedException(IllegalStateException("round trip")), always))
        // No key under the alias, or one the Keystore says is invalidated for good.
        assertEquals(VaultFailure.KeyLost, keyFailure(VaultKeyLostException(), always))
        assertEquals(VaultFailure.KeyLost, keyFailure(KeyPermanentlyInvalidatedException(), always))
        // Review WR-01: AOSP answers a missing key with null, and throws UnrecoverableKeyException for every other
        // keystore2 failure, so on this key it is a Keystore that did not answer, never a lost vault.
        assertEquals(VaultFailure.Unreadable, keyFailure(UnrecoverableKeyException("Failed to obtain information about key"), always))
        assertEquals(VaultFailure.Unreadable, keyFailure(UnrecoverableKeyException(), never))
        // A locked phone: LOCKED, or a generic InvalidKeyException whose Keystore code says so.
        assertEquals(VaultFailure.DeviceLocked, keyFailure(UserNotAuthenticatedException(), never))
        assertEquals(VaultFailure.DeviceLocked, keyFailure(InvalidKeyException("keystore"), always))
        assertEquals(VaultFailure.Unreadable, keyFailure(InvalidKeyException("keystore"), never))
        // An invalidated key is lost whatever the lock check would say, and a lock error never is.
        assertEquals(VaultFailure.KeyLost, keyFailure(KeyPermanentlyInvalidatedException(), never))
        assertEquals(VaultFailure.DeviceLocked, keyFailure(UserNotAuthenticatedException(), always))
        for (error in listOf(IllegalStateException("provider"), java.security.KeyStoreException("busy"),
            java.io.IOException("disk"), javax.crypto.AEADBadTagException("tag"), RuntimeException())) {
            assertEquals(error.toString(), VaultFailure.Unreadable, keyFailure(error, always))
        }
        // Nothing but the two key-gone exceptions reads as lost.
        val lost = listOf(NoScreenLockException(), VaultKeyRefusedException(), VaultKeyLostException(),
            KeyPermanentlyInvalidatedException(), UnrecoverableKeyException(), UserNotAuthenticatedException(),
            InvalidKeyException(), IllegalStateException())
            .filter { keyFailure(it, always) == VaultFailure.KeyLost || keyFailure(it, never) == VaultFailure.KeyLost }
            .map { it.javaClass.simpleName }
        assertEquals(listOf("VaultKeyLostException", "KeyPermanentlyInvalidatedException"), lost)
    }

    @Test fun aLockedPhoneIsNeverALostKey() {
        val store = source("vault/VaultStore.kt")
        val classified = store.substringAfter("private fun classified(context: Context, stored: Boolean, make: () -> KeyStep.Ready): KeyStep {")
            .substringBefore("\n    }\n")
        assertTrue(classified.trimStart().startsWith("if (!screenLock(context)) {"))
        // One catch, and keyFailure reads it, with the store's own lock check.
        assertEquals(1, classified.split("} catch (").size - 1)
        assertTrue(classified.contains("} catch (error: Exception) {\n            KeyStep.Blocked(keyFailure(error, ::deviceLocked))"))
        // keyFailure sits outside the VaultStore object, so a JVM test loads it alone, and names no failure but its own.
        assertTrue(store.indexOf("internal fun keyFailure(") in 0 until store.indexOf("internal object VaultStore {"))
        val arms = store.substringAfter("internal fun keyFailure(").substringBefore("\n}\n")
        assertTrue(arms.contains("is VaultKeyLostException, is KeyPermanentlyInvalidatedException -> VaultFailure.KeyLost"))
        assertFalse(arms.contains("UnrecoverableKeyException ->"))
        assertEquals(1, arms.split("VaultFailure.KeyLost").size - 1)
        val locked = store.substringAfter("private fun deviceLocked(error: InvalidKeyException): Boolean {").substringBefore("\n    }\n")
        assertTrue(locked.contains("Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU"))
        assertTrue(locked.contains("error.cause as? android.security.KeyStoreException ?: return false"))
        assertTrue(locked.contains("numericErrorCode == android.security.KeyStoreException.ERROR_USER_AUTHENTICATION_REQUIRED"))
    }

    @Test fun fillsTakeTheirKeyStepOnTheVaultThreadWithNoPrompt() {
        val store = source("vault/VaultStore.kt")
        val run = store.substringAfter("    fun <T> runUnprompted(").substringBefore("\n    }\n")
        val step = run.indexOf("operationCipher(app, write, allowPrompt = false)")
        assertTrue(run.indexOf("executor.execute {") in 0 until step)
        assertTrue(step < run.indexOf("main.post { done(outcome) }"))
        assertFalse(run.contains("authenticateVault"))
        assertTrue(run.contains("if (step.prompt) {\n                            Outcome.Failed(VaultFailure.UpdatePending)"))
        assertTrue(run.contains("VaultSequence.run(ports(app, step.cipher), step.wrapping, counted)"))
        assertTrue(run.contains("KeyStep.Refused -> Outcome.Failed(VaultFailure.NoKey)"))
        assertTrue(run.contains("is KeyStep.Blocked -> Outcome.Failed(step.failure)"))
        assertTrue(run.contains("if (outcome is Outcome.Done && changed) countChange(prefs(app))"))
    }

    @Test fun theUpdateRunsOnTheVaultThreadThroughItsPorts() {
        val store = source("vault/VaultStore.kt")
        val update = store.substringAfter("fun updateKey(context: Context, authenticated: Cipher, done: (VaultRewrap.Result) -> Unit) {")
            .substringBefore("\n    }\n")
        assertTrue(update.indexOf("executor.execute {") in 0 until update.indexOf("VaultRewrap.run(rewrapPorts("))
        assertTrue(update.contains("VaultRewrap.Result.Failed"))
        assertTrue(update.contains("main.post { done(result) }"))
        val cipher = store.substringAfter("fun updateCipher(context: Context): Cipher? {").substringBefore("\n    }\n")
        assertTrue(cipher.trimStart().startsWith("if (!screenLock(context)) throw NoScreenLockException()"))
        assertTrue(cipher.contains("if (VaultKeyWrap.kind(prefs) != WrapKind.Biometric) return null"))
        val ports = store.substringAfter("private fun rewrapPorts(context: Context, authenticated: Cipher): VaultRewrap.Ports {").substringBefore("\n    }\n")
        for (binding in listOf(
            "override fun storedText(): String? = prefs.getString(VaultIndex.KEY, null)",
            "override fun unwrapOld(): ByteArray = VaultKeyWrap.unwrap(authenticated, prefs)",
            "VaultKeyWrap.unlockedKey(context, create = true)",
            "override fun wrapNew(key: ByteArray): String = VaultKeyWrap.wrap(VaultKeyWrap.wrapOperation(context), key)",
            "override fun unwrapNew(blob: String): ByteArray = VaultKeyWrap.unwrapBlob(context, blob)",
            "override fun commitIfStill(old: String, blob: String): Boolean = commitWrappedKeyIfStill(prefs, old, blob)",
            "override fun legacyLeft(): Boolean = this@VaultStore.legacyLeft(context)",
            "override fun deleteOld() = VaultKeyWrap.deleteBiometricKey()",
        )) {
            assertTrue(binding, ports.contains(binding))
        }
        val left = store.substringAfter("private fun legacyLeft(context: Context): Boolean =").substringBefore("\n\n")
        assertTrue(left.contains("PhoneVault(context).entries().isNotEmpty()"))
        assertTrue(left.contains("!legacyLost(context)"))
        // The commit sits outside the VaultStore object, so a JVM test loads it alone.
        assertTrue(store.indexOf("internal fun commitWrappedKeyIfStill(") in 0 until store.indexOf("internal object VaultStore {"))
        // The rewrap is pure.
        val rewrap = source("vault/VaultRewrap.kt")
        assertFalse(rewrap.contains("import android."))
        assertTrue(rewrap.contains("runCatching { ports.legacyLeft() }.getOrDefault(true)"))
    }

    /**
     * Review IN-07: a wipe that failed keeps the unlocked-device key, and the next first write reuses it. That write
     * proves its wrap before it commits (VaultSequenceTest.aReusedKeyWhoseWrapDoesNotOpenCommitsNothingAndIsDropped),
     * through the ports bound here.
     */
    @Test fun theOldKeyIsSweptAfterEveryResetAndOnlyAWipeThatHeldDeletesTheUnlockedKey() {
        val store = source("vault/VaultStore.kt")
        val sweep = store.substringAfter("private fun sweepNow(context: Context) {").substringBefore("\n    }\n")
        assertTrue(sweep.trimStart().startsWith("runCatching {"))
        assertTrue(sweep.contains("if (VaultRewrap.sweepDue(wrapKind(context), legacyLeft(context))) VaultKeyWrap.deleteBiometricKey()"))
        assertTrue(store.substringAfter("fun sweepOldKey(context: Context) {").substringBefore("\n    }\n").contains("executor.execute { sweepNow(app) }"))
        // Forgot PIN and Delete vault: the wipe, then the unlocked-device key, then the sweep, before done.
        val wipe = store.substringAfter("fun resetVault(").substringBefore("\n    }\n")
        val reset = wipe.indexOf("VaultRecovery.reset(")
        val unlocked = wipe.indexOf("VaultKeyWrap.deleteUnlockedKey()")
        val swept = wipe.indexOf("sweepNow(app)")
        assertTrue(reset in 0 until unlocked)
        assertTrue(unlocked < swept)
        assertTrue(swept < wipe.indexOf("main.post { done(wiped) }"))
        assertTrue(wipe.substring(reset, unlocked).contains("if (wiped) {"))
        assertEquals(1, wipe.split("VaultKeyWrap.deleteUnlockedKey()").size - 1)
        // A first write's check of its wrap uses the unlocked-device key itself, and a failed check drops that key.
        val ports = store.substringAfter("private fun ports(context: Context, cipher: Cipher): VaultPorts {").substringBefore("\n    }\n")
        assertTrue(ports.contains("override fun unwrapNew(blob: String): ByteArray = VaultKeyWrap.unwrapBlob(context, blob)"))
        // Only while nothing is stored under the key (review 2 IN-01).
        assertTrue(ports.contains("override fun dropNewKey() {\n                if (!prefs.contains(VaultIndex.KEY)) VaultKeyWrap.deleteUnlockedKey()"))
        val rewrapPorts = store.substringAfter("private fun rewrapPorts(context: Context, authenticated: Cipher): VaultRewrap.Ports {").substringBefore("\n    }\n")
        assertTrue(rewrapPorts.contains("override fun dropNew() {\n                if (VaultKeyWrap.kind(prefs) == WrapKind.Biometric) VaultKeyWrap.deleteUnlockedKey()"))
        val sequence = source("vault/VaultSequence.kt").substringAfter("if (wrapping) {").substringBefore("} else {")
        val check = sequence.indexOf("if (!opensTo(ports, blob, made)) {")
        assertTrue(check in sequence.indexOf("ports.wrap(made)") until sequence.indexOf("ports.commitKeyIfAbsent(blob)"))
        assertTrue(sequence.substring(check).substringBefore("}").contains("ports.dropNewKey()"))
        val wrapFailed = sequence.substringAfter("ports.wrap(made)").substringBefore("if (!opensTo(")
        assertTrue(wrapFailed.indexOf("ports.dropNewKey()") in 0 until wrapFailed.indexOf("return Outcome.Failed(VaultFailure.OpError)"))
        // Start a new vault retires both keys.
        val retire = store.substringAfter("private fun retireKeys(context: Context) {").substringBefore("\n    }\n")
        val steps = listOf("VaultKeyWrap.biometricInvalidated()", "markLegacyLostNow(context)", "VaultKeyWrap.deleteUnlockedKey()", "sweepNow(context)")
        val at = steps.map { retire.indexOf(it) }
        assertTrue(at.toString(), at.all { it >= 0 } && at == at.sorted())
        assertTrue(store.contains("override fun replaceKey() = this@VaultStore.retireKeys(context)"))
    }

    private fun source(name: String): String =
        File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()

    private companion object {
        val KEY = ByteArray(32) { (it * 7 + 3).toByte() }
        const val V1 = "{\"iv\":\"aXY=\",\"data\":\"ZGF0YQ==\"}"
        const val OTHER_V1 = "{\"iv\":\"b3RoZXI=\",\"data\":\"ZGF0YQ==\"}"
        const val V2 = "{\"v\":2,\"iv\":\"aXY=\",\"data\":\"ZGF0YQ==\"}"
    }
}
