package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Test

class PairCopyTest {
    @Test
    fun theCodesCountdownReadsMinutesAndSeconds() {
        assertEquals("Code expires in 0:07", ConsentCopy.expiresIn(7))
        assertEquals("Code expires in 1:05", ConsentCopy.expiresIn(65))
    }
}
