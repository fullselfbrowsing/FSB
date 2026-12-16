package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.VaultModel
import org.junit.Assert.assertEquals
import org.junit.Test

/** The card form's badge reads the brand from the first digits typed, as FSB's brandOf does (B-IN-02). */
class BrandAsTypedTest {
    @Test fun theBadgeNamesTheBrandFromItsFirstDigits() {
        assertEquals("visa", brandAsTyped("4"))
        assertEquals("mastercard", brandAsTyped("51"))
        assertEquals("mastercard", brandAsTyped("2 2"))
        assertEquals("amex", brandAsTyped("37"))
        assertEquals("discover", brandAsTyped("6011"))
        assertEquals("discover", brandAsTyped("65"))
        assertEquals("discover", brandAsTyped("645"))
        assertEquals("diners", brandAsTyped("300"))
        assertEquals("diners", brandAsTyped("36"))
        assertEquals("jcb", brandAsTyped("35"))
        assertEquals("unknown", brandAsTyped(""))
        assertEquals("unknown", brandAsTyped("9"))
        assertEquals("unknown", brandAsTyped("643"))
    }

    @Test fun aWholeNumberGetsTheBrandItIsStoredWith() {
        for (number in listOf("4111 1111 1111 1111", "5555 5555 5555 4444", "378282246310005", "6011111111111117")) {
            assertEquals(number, VaultModel.detectBrand(number), brandAsTyped(number))
        }
    }
}
