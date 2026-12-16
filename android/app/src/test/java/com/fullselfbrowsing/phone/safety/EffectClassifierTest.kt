package com.fullselfbrowsing.phone.safety

import org.junit.Assert.assertEquals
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
}
