package com.fullselfbrowsing.phone.record

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.ZoneOffset

class VideoExportTest {
    @Test fun aVideoIsAsLargeAsTheRecordingsPictures() {
        val plan = VideoPlan.of(720, 1560, 5_800).first()
        assertEquals(720 to 1560, plan.width to plan.height)
        assertEquals(174, plan.frames)
        assertEquals(3_369_600, plan.bitRate)
    }

    @Test fun anEncoderGetsEvenSizesOnly() {
        for ((w, h) in listOf(721 to 1561, 719 to 1559, 1080 to 2341, 1 to 1, 1559 to 719)) {
            for (plan in VideoPlan.of(w, h, 1_000)) {
                assertEquals("$w x $h: ${plan.width}", 0, plan.width % 2)
                assertEquals("$w x $h: ${plan.height}", 0, plan.height % 2)
                assertTrue(plan.width >= 2 && plan.height >= 2)
            }
        }
    }

    @Test fun aSmallerSizeWithTheSameShapeFollowsForAnOlderEncoder() {
        val (large, small) = VideoPlan.of(1080, 2340, 1_000)
        assertEquals(1080 to 2340, large.width to large.height)
        assertEquals(1280, small.height)
        assertEquals(1080f / 2340, small.width.toFloat() / small.height, .01f)
        // Nothing smaller to offer when the first already is.
        assertEquals(1, VideoPlan.of(540, 1200, 1_000).size)
    }

    @Test fun everyFrameCarriesItsOwnTimeAtThirtyASecond() {
        val plan = VideoPlan.of(720, 1560, 2_000).first()
        assertEquals(60, plan.frames)
        assertEquals(0L, plan.startsNs(0))
        assertEquals(1_000_000_000L, plan.startsNs(30))
        assertEquals(1_000L, plan.shows(30))
        // Never past the end of the recording.
        assertTrue(plan.shows(plan.frames - 1) < 2_000)
        assertTrue((1 until plan.frames).all { plan.startsNs(it) > plan.startsNs(it - 1) })
        // A recording with no length still makes a video.
        assertEquals(1, VideoPlan.of(720, 1560, 0).first().frames)
    }

    @Test fun theSizeOnThePhoneIsKnownBeforeItIsMade() {
        val plan = VideoPlan.of(720, 1560, 60_000).first()
        assertEquals(plan.bitRate / 8L * 60, plan.bytes)
    }

    @Test fun aVideoIsNamedAfterItsAppAndWhenTheSessionStarted() {
        val at = java.time.LocalDateTime.of(2026, 12, 21, 1, 2).toInstant(ZoneOffset.UTC).toEpochMilli()
        assertEquals("FSB Clock 2026-12-21 01.02.mp4", Gallery.nameFor("Clock", at, ZoneOffset.UTC))
        assertEquals("FSB 2026-12-21 01.02.mp4", Gallery.nameFor("", at, ZoneOffset.UTC))
        // An app's own name cannot leave the folder or change the ending.
        assertEquals("FSB etc passwd 2026-12-21 01.02.mp4", Gallery.nameFor("../../etc/passwd", at, ZoneOffset.UTC))
        assertEquals("FSB a b 2026-12-21 01.02.mp4", Gallery.nameFor("a\n:b", at, ZoneOffset.UTC))
        assertTrue(Gallery.nameFor("x".repeat(300), at, ZoneOffset.UTC).length < 80)
    }

    @Test fun aVideoIsOnlyShownToOtherAppsWhenItIsWhole() {
        val gallery = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone/record/Gallery.kt").readText()
        val save = gallery.substringAfter("fun save(").substringBefore("\n    }\n")
        val pending = save.indexOf("IS_PENDING, 1")
        val written = save.indexOf("write(it.fileDescriptor)")
        assertTrue(pending in 0 until written)
        assertTrue(save.indexOf("IS_PENDING, 0") > written)
        // Stopped or failed, nothing is left behind.
        assertTrue(save.contains("resolver.delete(uri, null, null)"))
        // The app's own video needs no storage permission.
        val manifest = repoFile("android/app/src/main/AndroidManifest.xml").readText()
        for (permission in listOf("READ_MEDIA_VIDEO", "WRITE_EXTERNAL_STORAGE", "READ_EXTERNAL_STORAGE", "MANAGE_EXTERNAL_STORAGE")) {
            assertFalse(permission, manifest.contains(permission))
        }
    }

    @Test fun onlyThePersonSavesAVideo() {
        // No tool, setting or bridge frame reaches the export: the player's button is its one caller.
        val root = repoFile("android/app/src/main/java/com/fullselfbrowsing/phone")
        val callers = root.walk().filter { it.extension == "kt" && it.readText().contains("VideoSaves.start(") }.map { it.name }.toList()
        assertEquals(listOf("SaveVideo.kt"), callers)
        val using = root.walk().filter { it.extension == "kt" && Regex("""\bSaveButton\(""").containsMatchIn(it.readText()) }.map { it.name }.toSet()
        assertEquals(setOf("SaveVideo.kt", "RecordingPlayer.kt"), using)
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
