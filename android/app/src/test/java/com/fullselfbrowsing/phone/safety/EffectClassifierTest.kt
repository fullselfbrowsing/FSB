package com.fullselfbrowsing.phone.safety

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class EffectClassifierTest {
    @Test
    fun pairingADeviceAsksFirst() {
        // Review IN-02 of quick task 261216-11l: Bluetooth's "Pair new device" can share contacts and call
        // history, or add a device that controls the phone.
        assertEquals(Effect.PermissionGrant, EffectClassifier.classify("Pair new device", "click"))
        assertEquals(Effect.PermissionGrant, EffectClassifier.classify("PAIR", "click"))
        // A word that only contains it is not a pairing.
        assertEquals(Effect.Ordinary, EffectClassifier.classify("Repair shop", "click"))
        assertEquals(Effect.Ordinary, EffectClassifier.classify("Pairs well with", "click"))
        assertEquals(Effect.Send, EffectClassifier.classify("Send", "click"))
    }

    @Test
    fun systemScreenNamesBothScreensByTheirSuffix() {
        // Quick task 261216-pn4 (A-03): the screen is the effect, whatever its button says.
        for (pkg in listOf(
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
            "COM.GOOGLE.ANDROID.PERMISSIONCONTROLLER",
        )) {
            assertEquals(pkg, Effect.PermissionGrant, EffectClassifier.systemScreen(pkg))
        }
        for (pkg in listOf("com.android.packageinstaller", "com.google.android.packageinstaller")) {
            assertEquals(pkg, Effect.Install, EffectClassifier.systemScreen(pkg))
        }
        // The suffix keeps its dot: a bare word or a longer name is not the screen.
        for (pkg in listOf("com.example.mail", "permissioncontroller", "com.example.permissioncontrollerapp", null)) {
            assertNull(pkg, EffectClassifier.systemScreen(pkg))
        }
    }
}
