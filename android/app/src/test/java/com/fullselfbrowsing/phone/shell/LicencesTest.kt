package com.fullselfbrowsing.phone.shell

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.util.TreeMap
import java.util.zip.ZipFile

/**
 * Quick task 261216-hhy, D-01 group 5, answers 3, 7 and 9, and amendment 18: the Open-source licences list against
 * what the app ships, its texts against `assets/licenses/`, and where each text came from.
 */
class LicencesTest {
    private val buildFile = "android/app/build.gradle.kts"
    private val assets = "android/app/src/main/assets/licenses"
    private val shell = "android/app/src/main/java/com/fullselfbrowsing/phone/shell"
    private val vaultGlyph = "android/app/src/main/res/drawable/ic_vault.xml"
    private val mlKitSha256 = "e9b45ff61aa848676acbf17cc816b2bc3dbf9ae1b57b92ea4018bb0a44347614"
    private val mplSha256 = "66a3107d5ad6a058aab753eaac2047ccb2ed0e39465dd0fe5844da3e300d5172"

    /**
     * The data files inside the dependency jars, outside `META-INF/`: each ships in the APK as a Java resource, and
     * each has been checked against the list. The value names the entry that covers it.
     */
    private val reviewedJarData = mapOf(
        "DebugProbesKt.bin" to "kotlinx.coroutines",
        "kotlin/annotation/annotation.kotlin_builtins" to "Kotlin standard library",
        "kotlin/collections/collections.kotlin_builtins" to "Kotlin standard library",
        "kotlin/concurrent/atomics/atomics.kotlin_builtins" to "Kotlin standard library",
        "kotlin/coroutines/coroutines.kotlin_builtins" to "Kotlin standard library",
        "kotlin/internal/internal.kotlin_builtins" to "Kotlin standard library",
        "kotlin/kotlin.kotlin_builtins" to "Kotlin standard library",
        "kotlin/ranges/ranges.kotlin_builtins" to "Kotlin standard library",
        "kotlin/reflect/reflect.kotlin_builtins" to "Kotlin standard library",
        "barcode-scanning.properties" to "ML Kit barcode scanning",
        "barcode-scanning-common.properties" to "ML Kit barcode scanning",
        "common.properties" to "ML Kit barcode scanning",
        "vision-common.properties" to "ML Kit barcode scanning",
        "vision-interfaces.properties" to "ML Kit barcode scanning",
        "play-services-mlkit-barcode-scanning.properties" to "ML Kit barcode scanning",
        "play-services-base.properties" to "Google Play services libraries ML Kit uses",
        "play-services-basement.properties" to "Google Play services libraries ML Kit uses",
        "play-services-tasks.properties" to "Google Play services libraries ML Kit uses",
        "image.properties" to "Google Play services libraries ML Kit uses",
        "firebase-annotations.properties" to "Other libraries these use",
        "firebase-components.properties" to "Other libraries these use",
        "firebase-encoders.properties" to "Other libraries these use",
        "firebase-encoders-json.properties" to "Other libraries these use",
        "transport-api.properties" to "Other libraries these use",
        "transport-backend-cct.properties" to "Other libraries these use",
        "transport-runtime.properties" to "Other libraries these use",
    )

    /** The coordinates on the build file's `implementation` lines. `testImplementation` lines are not shipped. */
    private fun shipped(): List<String> {
        val text = repoFile(buildFile).readText()
        val lines = Regex("""^\s*implementation\(""", RegexOption.MULTILINE).findAll(text).count()
        val coordinates = Regex("""^\s*implementation\((?:platform\()?"([^"]+)"""", RegexOption.MULTILINE)
            .findAll(text).map { it.groupValues[1] }.toList()
        assertEquals("every implementation line is a quoted coordinate", lines, coordinates.size)
        return coordinates
    }

    @Test
    fun everyImplementationLineOfTheBuildFileIsListedAtItsVersion() {
        val coordinates = shipped()
        assertTrue(coordinates.toString(), coordinates.size >= 12)
        assertTrue(coordinates.contains("com.google.re2j:re2j:1.9"))
        assertTrue(coordinates.contains("androidx.compose:compose-bom:2026.11.01"))
        assertFalse("test-only libraries are not shipped", coordinates.any { it.startsWith("junit:") || it.startsWith("org.json:") })
        for (hasGlyph in listOf(false, true)) {
            val entries = OpenSourceLicences.all(hasGlyph)
            for (coordinate in coordinates) {
                val entry = entries.singleOrNull { coordinate in it.artifacts }
                assertTrue("$coordinate is listed once", entry != null)
                val version = coordinate.split(":").getOrNull(2)
                if (version != null) assertTrue("${entry!!.name} shows $version", entry.version.contains(version))
            }
            val byModule = coordinates.associateBy { it.split(":").take(2).joinToString(":") }
            for (entry in entries) for (artifact in entry.artifacts) {
                val module = artifact.split(":").take(2).joinToString(":")
                val built = byModule[module]
                assertTrue("${entry.name} lists $artifact, which the build file does not ship", built != null)
                assertEquals("${entry.name} lists $module at the build file's version", built, artifact)
            }
        }
    }

    @Test
    fun theIndirectAndBundledLibrariesAreNamed() {
        val names = OpenSourceLicences.all(false).map { it.name }
        for (wanted in listOf("Okio", "kotlinx.coroutines", "Kotlin standard library", "AndroidX", "Google Play services",
            "RE2/J", "ML Kit", "kotpass", "Bouncy Castle", "Apache Commons Lang 3", "Kotlin Xml Builder", "Poppins")) {
            assertTrue("$wanted in $names", names.any { it.contains(wanted) })
        }
        val kotpass = OpenSourceLicences.all(false).single { it.name == "kotpass" }
        for (bundled in listOf("Bouncy Castle", "Apache Commons Lang 3", "Kotlin Xml Builder")) {
            assertTrue(bundled, kotpass.notice.contains(bundled))
        }
        val commons = OpenSourceLicences.all(false).single { it.name.startsWith("Apache Commons Lang 3") }
        assertTrue(commons.textAssets.containsAll(listOf("commons-lang-NOTICE.txt", "apache-2.0.txt")))
        assertEquals(names.size, names.toSet().size)
    }

    @Test
    fun everyTextIsInTheAppAndEveryTextInTheAppIsNamed() {
        val dir = repoFile(assets)
        assertEquals(OpenSourceLicences.DIRECTORY, dir.name)
        val named = OpenSourceLicences.all(true).flatMap { it.textAssets }.toSet()
        for (name in named) assertTrue(name, File(dir, name).isFile && File(dir, name).length() > 0)
        val present = dir.listFiles().orEmpty().filter { it.isFile }.map { it.name }.toSet()
        assertEquals("no orphan texts", named, present)
    }

    @Test
    fun thePoppinsAndMlKitTextsAreExactCopies() {
        assertArrayEquals(repoFile("design/fsb/fonts/poppins-license.txt").readBytes(),
            repoFile("$assets/ofl-1.1-poppins.txt").readBytes())
        assertEquals(mlKitSha256, sha256(repoFile("$assets/mlkit-third-party-licenses.txt")))
    }

    @Test
    fun okHttpsPublicSuffixListIsListedUnderTheMozillaPublicLicence() {
        // Review B-WR-04: OkHttp ships the Public Suffix List as assets/PublicSuffixDatabase.list, and the list is
        // MPL 2.0. An AAR's assets are not on the unit tests' classpath, so this entry is pinned by name.
        val entries = OpenSourceLicences.all(false)
        val okHttp = entries.single { it.name == "OkHttp" }
        assertTrue(okHttp.notice, okHttp.notice.contains("Public Suffix List"))
        val list = entries.single { it.name.startsWith("Public Suffix List") }
        assertEquals(entries.indexOf(okHttp) + 1, entries.indexOf(list))
        assertTrue(list.licence.startsWith("Mozilla Public License 2.0"))
        assertTrue(list.notice.contains("PublicSuffixDatabase.list"))
        assertTrue(list.notice.contains("https://publicsuffix.org/list/"))
        assertEquals(listOf("mpl-2.0.txt"), list.textAssets)
        val text = repoFile("$assets/mpl-2.0.txt")
        assertEquals(mplSha256, sha256(text))
        assertTrue(text.readText().startsWith("Mozilla Public License Version 2.0\n"))
        assertTrue(repoFile("design/fsb/PROVENANCE.md").readText().contains("`publicsuffix/list` at commit"))
    }

    @Test
    fun everyDataFileInsideADependencyJarHasHadItsLicenceChecked() {
        // A Java resource a library carries ships in the APK beside its classes, and may come under a licence of
        // its own. A new one fails here until it is checked against the list and added above.
        val jars = dependencyJars()
        assertTrue("the dependency jars are on the classpath: ${jars.size}", jars.size >= 50)
        val found = TreeMap<String, String>()
        for (jar in jars) ZipFile(jar).use { zip ->
            for (entry in zip.entries()) {
                val name = entry.name
                if (!entry.isDirectory && !name.endsWith(".class") && !name.startsWith("META-INF/")) {
                    found.putIfAbsent(name, jar.name)
                }
            }
        }
        val unseen = found.keys - reviewedJarData.keys
        assertTrue("not yet checked for a licence: " + unseen.joinToString { "$it in ${found[it]}" }, unseen.isEmpty())
        assertEquals("no longer shipped", emptySet<String>(), reviewedJarData.keys - found.keys)
        val names = OpenSourceLicences.all(false).map { it.name }.toSet()
        for ((file, entry) in reviewedJarData) assertTrue("$file is covered by $entry", entry in names)
    }

    @Test
    fun fontAwesomeIsListedOnlyWithTheVaultGlyph() {
        fun hasFontAwesome(list: List<Licence>) = list.any { it.name.contains("Font Awesome") }
        assertTrue(hasFontAwesome(OpenSourceLicences.all(true)))
        assertFalse(hasFontAwesome(OpenSourceLicences.all(false)))
        assertEquals(OpenSourceLicences.all(false), OpenSourceLicences.all(true).filterNot { it.name.contains("Font Awesome") })
        val glyph = repoFile(vaultGlyph).isFile
        assertEquals(glyph, hasFontAwesome(OpenSourceLicences.all(glyph)))
        // This task adds no Font Awesome file: its credit has no text in the app.
        assertTrue(OpenSourceLicences.all(true).single { it.name.contains("Font Awesome") }.textAssets.isEmpty())
    }

    @Test
    fun theProvenanceNamesEveryTextAndItsHash() {
        val provenance = repoFile("design/fsb/PROVENANCE.md").readText()
        val heading = "\n## Licence texts in the app\n"
        assertTrue(provenance.contains(heading))
        val section = provenance.substringAfter(heading).substringBefore("\n## ")
        for (file in repoFile(assets).listFiles().orEmpty().filter { it.isFile }) {
            assertTrue(file.name, section.contains("`${file.name}`"))
            assertTrue("${file.name} hash", section.contains(sha256(file)))
        }
        assertTrue(section.contains("LicencesTest"))
        assertTrue(section.contains(buildFile))
    }

    @Test
    fun theDialogLooksTheGlyphUpByNameAndReadsTextsOffTheMainThread() {
        val source = repoFile("$shell/LicencesDialog.kt").readText()
        assertTrue(source.contains("getIdentifier(\"ic_vault\", \"drawable\""))
        assertFalse("the glyph may not exist, so R cannot name it", source.contains("R.drawable"))
        val reads = Regex("""assets\.open\(""").findAll(source).map { it.range.first }.toList()
        assertEquals(1, reads.size)
        val io = blocks(source, "withContext(Dispatchers.IO) {")
        assertTrue(io.isNotEmpty())
        for (read in reads) assertTrue("assets.open at $read is inside withContext(Dispatchers.IO)", io.any { read in it })
        assertTrue(source.indexOf("produceState") in 0 until source.indexOf("withContext(Dispatchers.IO) {"))
        assertTrue(source.contains("DialogProperties(usePlatformDefaultWidth = false)"))
        assertTrue(source.contains("LazyColumn"))
        assertTrue(source.contains("Secondary(OpenSourceLicences.TITLE)"))
    }

    @Test
    fun theSettingsTabOpensTheListDirectlyAboveTheVersion() {
        val lines = repoFile("$shell/SettingsTab.kt").readLines()
        val version = lines.indexOfFirst { it.trim().startsWith("Text(\"▽\"") }
        assertTrue(version > 0)
        assertEquals("LicencesRow()", lines[version - 1].trim())
        assertEquals(1, lines.count { it.contains("LicencesRow()") })
        val data = lines.indexOfFirst { it.contains("Group(SettingsCopy.DATA)") }
        assertTrue(data in 0 until version - 1)
    }

    @Test
    fun theWordsAreSentenceCaseWithNoEmojiOrExclamation() {
        for (word in listOf(OpenSourceLicences.TITLE, OpenSourceLicences.CLOSE, OpenSourceLicences.LOADING)) {
            assertTrue(word, word.isNotEmpty() && word.first().isUpperCase() && !word.contains("!") && !hasEmoji(word))
        }
        for (entry in OpenSourceLicences.all(true)) {
            for (text in listOf(entry.name, entry.version, entry.licence, entry.notice)) {
                assertFalse(text, text.contains("!") || hasEmoji(text))
            }
            assertTrue(entry.name, entry.name.isNotBlank() && entry.licence.isNotBlank() && entry.notice.isNotBlank())
        }
    }

    /** `android/check-forbidden.mjs` reads only code and XML, so its needles are checked against the texts here. */
    @Test
    fun noTextCarriesAForbiddenNeedleOrEmoji() {
        val script = repoFile("android/check-forbidden.mjs").readText()
        val array = script.substringAfter("const needles = [").substringBefore("];")
        val needles = array.lines().map { it.trim() }.filter { it.startsWith("'") }
            .map { line -> Regex("'([^']*)'").findAll(line).joinToString("") { it.groupValues[1] } }
        assertEquals(12, needles.size)
        for (file in repoFile(assets).listFiles().orEmpty().filter { it.isFile }) {
            val text = file.readText()
            for (needle in needles) assertFalse("${file.name} names a forbidden word", text.contains(needle))
            assertFalse("${file.name} has an emoji", hasEmoji(text))
        }
    }

    private fun hasEmoji(text: String): Boolean =
        text.codePoints().anyMatch { it in 0x1F000..0x1FAFF || it in 0x2600..0x27BF }

    /** The ranges of the brace blocks that each [opener], which ends in `{`, starts. */
    private fun blocks(source: String, opener: String): List<IntRange> {
        val found = ArrayList<IntRange>()
        var from = 0
        while (true) {
            val at = source.indexOf(opener, from)
            if (at < 0) break
            val open = at + opener.length - 1
            var depth = 0
            var end = open
            while (end < source.length) {
                if (source[end] == '{') depth++
                if (source[end] == '}' && --depth == 0) break
                end++
            }
            found += open..end
            from = open + 1
        }
        return found
    }

    /**
     * The jars the app's dependencies put on the unit tests' classpath, from Gradle's cache and its transforms, less
     * the test-only libraries and the platform's stub `android.jar`. AGP gives unit tests each AAR's `classes.jar`
     * only, so an AAR's `assets/` is not here.
     */
    private fun dependencyJars(): List<File> {
        val testOnly = Regex("""^(junit|hamcrest-core|json)-[\d.]+\.jar$""")
        return System.getProperty("java.class.path").orEmpty().split(File.pathSeparator).map(::File)
            .filter { jar ->
                val path = jar.invariantSeparatorsPath
                jar.isFile && jar.name.endsWith(".jar") && ("/files-2.1/" in path || "/transforms/" in path)
            }
            .filterNot { it.name == "android.jar" || testOnly.matches(it.name) }
    }

    private fun sha256(file: File): String =
        MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }

    private fun repoFile(relative: String): File {
        val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
        return File(root, relative)
    }
}
