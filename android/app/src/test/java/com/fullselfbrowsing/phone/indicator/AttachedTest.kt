package com.fullselfbrowsing.phone.indicator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

/** Quick task 261216-hhy (D-06): with Volume down x3 off, the service creates no MediaSession. */
class AttachedTest {
    private var attaches = 0
    private val released = ArrayList<Any>()
    private val holder = Attached({ Any().also { attaches++ } }, { released += it })

    @Test
    fun offOnAFreshHolderNeverAttaches() {
        holder.apply(false)
        holder.apply(false)
        assertEquals(0, attaches)
        assertEquals(0, released.size)
        assertNull(holder.attached)
    }

    @Test
    fun onTwiceAttachesOnce() {
        holder.apply(true)
        val first = holder.attached
        holder.apply(true)
        assertEquals(1, attaches)
        assertSame(first, holder.attached)
    }

    @Test
    fun offReleasesOnceAndOnAgainAttachesAnew() {
        holder.apply(true)
        val first = holder.attached!!
        holder.apply(false)
        holder.apply(false)
        assertEquals(listOf(first), released)
        assertNull(holder.attached)
        holder.apply(true)
        assertEquals(2, attaches)
        assertEquals(1, released.size)
        assertNotSame(first, holder.attached)
    }
}
