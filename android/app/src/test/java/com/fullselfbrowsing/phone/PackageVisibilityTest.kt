package com.fullselfbrowsing.phone

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Quick task 261216-600: the apps the access default never covers have to be visible on Android 11 and later.
 * The default home app and the enabled keyboards are read through these `<queries>` entries, never through the
 * permission that sees every package.
 */
class PackageVisibilityTest {
    private val manifest get() = repoFile("android/app/src/main/AndroidManifest.xml").readText()

    private val intents: List<String>
        get() = manifest.substringAfter("<queries>").substringBefore("</queries>")
            .split("<intent>").drop(1)
            .map { it.substringBefore("</intent>").replace(Regex("\\s+"), " ").trim() }

    @Test fun theHomeAppIsVisible() {
        assertTrue(
            intents.toString(),
            intents.contains(
                "<action android:name=\"android.intent.action.MAIN\" /> " +
                    "<category android:name=\"android.intent.category.HOME\" />",
            ),
        )
    }

    @Test fun theKeyboardsAreVisible() {
        assertTrue(intents.toString(), intents.contains("<action android:name=\"android.view.InputMethod\" />"))
    }

    @Test fun theLauncherAndWebEntriesStayAndNoPackageSeesEverything() {
        assertTrue(
            intents.contains(
                "<action android:name=\"android.intent.action.MAIN\" /> " +
                    "<category android:name=\"android.intent.category.LAUNCHER\" />",
            ),
        )
        assertTrue(intents.any { it.contains("android.intent.action.VIEW") && it.contains("android:scheme=\"https\"") })
        assertFalse(manifest.contains("QUERY_" + "ALL_" + "PACKAGES"))
    }

    @Test fun theTwoSystemScreensAreVisibleByName() {
        // Quick task 261216-pn4 (A-02): the Safeguard tab's system rows read whether each name is installed, through
        // four explicit package entries, never the permission that sees every package.
        val queries = manifest.substringAfter("<queries>").substringBefore("</queries>")
        for (pkg in listOf(
            "com.google.android.permissioncontroller",
            "com.android.permissioncontroller",
            "com.google.android.packageinstaller",
            "com.android.packageinstaller",
        )) {
            assertTrue(pkg, queries.contains("<package android:name=\"$pkg\" />"))
        }
        assertFalse(manifest.contains("QUERY_" + "ALL_" + "PACKAGES"))
    }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
