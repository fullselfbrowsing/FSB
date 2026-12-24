package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.brandAsTyped
import com.fullselfbrowsing.phone.vault.groupedNumber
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

    @Test fun aNumberIsSpacedAsItsCardPrintsIt() {
        assertEquals("4242 4242 4242 4242", groupedNumber("4242424242424242"))
        assertEquals("3782 822463 10005", groupedNumber("378282246310005"))
        assertEquals("3056 930902 5904", groupedNumber("30569309025904"))
        assertEquals("3530 1113 3330 0000", groupedNumber("3530111333300000"))
        // While it is typed, and past the usual length.
        assertEquals("4", groupedNumber("4"))
        assertEquals("4242 4", groupedNumber("42424"))
        assertEquals("3782 8", groupedNumber("37828"))
        assertEquals("4000 0000 0000 0000 123", groupedNumber("4000000000000000123"))
        // An imported number is spaced again, and what is not a number is shown as it is.
        assertEquals("4242 4242 4242 4242", groupedNumber("4242-4242-4242-4242"))
        assertEquals("ask me", groupedNumber("ask me"))
        assertEquals("", groupedNumber(""))
    }
}
