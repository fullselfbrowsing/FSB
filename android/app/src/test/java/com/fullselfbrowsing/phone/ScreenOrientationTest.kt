package com.fullselfbrowsing.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/**
 * Quick task 261216-fhw: the app's own screens are portrait only, so turning the phone never rotates them.
 * The approval sheet is one exception. It is shown over the app the agent drives, and fixing its
 * orientation would rotate that app mid-action, change its layout and invalidate the agent's refs.
 * Quick task 261216-j18 adds the other: the protected session's wake screen, which sits over that app too.
 */
class ScreenOrientationTest {
    private val manifest get() = repoFile("android/app/src/main/AndroidManifest.xml").readText()

    @Test fun everyScreenButTheApprovalSheetIsPortrait() {
        val screens = activities(manifest)
        assertTrue(
            screens.keys.toString(),
            screens.keys.containsAll(listOf("ConsentActivity", "PairScanActivity", "ReplyGrantActivity")),
        )
        assertEquals(emptyList<String>(), unlockedScreens(manifest))
        for ((name, activity) in screens) {
            if (name in APPROVAL_SHEET) continue
            assertEquals(name, "portrait", activity.getAttributeNS(ANDROID, "screenOrientation"))
        }
    }

    @Test fun theApprovalSheetKeepsTheOrientationOfTheAppBehindIt() {
        val sheet = activities(manifest)["ConfirmationActivity"]
        assertTrue("ConfirmationActivity is missing from the manifest", sheet != null)
        assertFalse(sheet!!.hasAttributeNS(ANDROID, "screenOrientation"))
        assertEquals("@android:style/Theme.Translucent.NoTitleBar", sheet.getAttributeNS(ANDROID, "theme"))
    }

    @Test fun theWakeScreenKeepsTheOrientationOfTheAppBehindIt() {
        val wake = activities(manifest)["WakeActivity"]
        assertTrue("WakeActivity is missing from the manifest", wake != null)
        assertFalse(wake!!.hasAttributeNS(ANDROID, "screenOrientation"))
        assertEquals("@android:style/Theme.Translucent.NoTitleBar", wake.getAttributeNS(ANDROID, "theme"))
        assertEquals(setOf("ConfirmationActivity", "WakeActivity"), APPROVAL_SHEET)
    }

    @Test fun aScreenAddedLaterWithoutPortraitFails() {
        val withNewScreen = manifest.replace(
            "</application>",
            "<activity android:name=\"com.fullselfbrowsing.phone.shell.NewActivity\" android:exported=\"false\" />" +
                "<activity android:name=\"com.fullselfbrowsing.phone.shell.FlipActivity\" " +
                "android:screenOrientation=\"sensorPortrait\" android:exported=\"false\" />" +
                "</application>",
        )
        assertEquals(listOf("NewActivity", "FlipActivity"), unlockedScreens(withNewScreen))
    }

    @Test fun nothingInTheCodeTurnsTheScreenOrHandlesARotationItself() {
        for ((name, activity) in activities(manifest)) {
            assertFalse(name, activity.hasAttributeNS(ANDROID, "configChanges"))
        }
        val sources = repoFile("android/app/src/main/java").walk().filter { it.isFile && it.extension == "kt" }
        val setters = sources.filter { it.readText().contains("requestedOrientation") }.map { it.name }.toList()
        assertEquals(emptyList<String>(), setters)
    }

    /** The screens in [xml], other than the approval sheet and the wake screen, that do not declare portrait. */
    private fun unlockedScreens(xml: String): List<String> =
        activities(xml)
            .filter { (name, activity) -> name !in APPROVAL_SHEET && activity.getAttributeNS(ANDROID, "screenOrientation") != "portrait" }
            .keys.toList()

    /** Every `<activity>` in [xml] by its simple class name, in manifest order. */
    private fun activities(xml: String): Map<String, Element> {
        val factory = DocumentBuilderFactory.newInstance().apply {
            isNamespaceAware = true
            setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        }
        val nodes = factory.newDocumentBuilder().parse(xml.byteInputStream()).getElementsByTagName("activity")
        return (0 until nodes.length).map { nodes.item(it) as Element }
            .associateBy { it.getAttributeNS(ANDROID, "name").substringAfterLast('.') }
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }

    private companion object {
        const val ANDROID = "http://schemas.android.com/apk/res/android"
        /** The screens shown over the app the agent drives, which keep its orientation. */
        val APPROVAL_SHEET = setOf("ConfirmationActivity", "WakeActivity")
    }
}
