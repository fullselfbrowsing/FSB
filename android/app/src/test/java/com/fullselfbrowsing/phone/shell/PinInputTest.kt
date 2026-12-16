package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertEquals
import org.junit.Test

class PinInputTest {
    @Test fun aPasteIntoAPartFilledRowReplacesItFromTheFirstBox() {
        assertEquals("654321", pinInput("12", "12654321", 6))
        assertEquals("654321", pinInput("", "654321", 6))
        // A paste with spaces or dashes keeps its digits, cut to the row.
        assertEquals("654321", pinInput("1", "1654-3219", 6))
        assertEquals("98", pinInput("1234", "123498", 6))
    }

    @Test fun typingAndDeletingEditTheRowInPlace() {
        assertEquals("123", pinInput("12", "123", 6))
        assertEquals("1", pinInput("12", "1", 6))
        assertEquals("12", pinInput("12", "12a", 6))
        // A seventh digit on a full row changes nothing.
        assertEquals("123456", pinInput("123456", "1234567", 6))
        // A paste over a selection is the field as it now reads.
        assertEquals("777777", pinInput("123456", "777777", 6))
    }
}
