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
    private val mlKitSha256 = "b7d81734e6144858be69ba7538c0f4fcb9cc6a904437af90d6186abfe2a9627c"
    private val mplSha256 = "66a3107d5ad6a058aab753eaac2047ccb2ed0e39465dd0fe5844da3e300d5172"

    /**
     * Each indirect version the list names, by its words in the list, and the jars that show Gradle resolved it, as
     * `artifact-version`, the way Gradle's cache and its transforms name them (review B-IN-07).
     */
    private val indirectJars = mapOf(
        "Lifecycle 2.10.0" to listOf("lifecycle-process-2.10.0", "lifecycle-viewmodel-2.10.0"),
        "SavedState 1.5.0" to listOf("savedstate-ktx-1.5.0"),
        "Annotation 1.10.0" to listOf("annotation-jvm-1.10.0"),
        "Collection 1.6.0" to listOf("collection-jvm-1.6.0"),
        "Media3 1.9.0" to listOf("media3-common-1.9.0"),
        "AppCompat 1.6.1" to listOf("appcompat-1.6.1"),
        "Fragment 1.3.6" to listOf("fragment-1.3.6"),
        "Window 1.5.0" to listOf("window-1.5.0"),
        "Okio 3.18.1" to listOf("okio-jvm-3.18.1"),
        "Kotlin standard library 2.2.21" to listOf("kotlin-stdlib-2.2.21"),
        "kotlinx.coroutines 1.9.0" to listOf("kotlinx-coroutines-core-jvm-1.9.0", "kotlinx-coroutines-android-1.9.0"),
        "ML Kit common 18.11.0" to listOf("common-18.11.0"),
        "vision common 17.3.0" to listOf("vision-common-17.3.0"),
        "vision interfaces 16.3.0" to listOf("vision-interfaces-16.3.0"),
        "barcode scanning common 17.0.0" to listOf("barcode-scanning-common-17.0.0"),
        "bundled scanner 18.3.1" to listOf("play-services-mlkit-barcode-scanning-18.3.1"),
        "bundled Latin models 17.0.0" to listOf("text-recognition-bundled-common-17.0.0"),
        "text recognition 19.0.1" to listOf("play-services-mlkit-text-recognition-19.0.1"),
        "common part 19.1.0" to listOf("play-services-mlkit-text-recognition-common-19.1.0"),
        "Base 18.5.0" to listOf("play-services-base-18.5.0"),
        "Basement 18.4.0" to listOf("play-services-basement-18.4.0"),
        "Tasks 18.2.0" to listOf("play-services-tasks-18.2.0"),
        "image library 1.0.0-beta1" to listOf("image-1.0.0-beta1"),
        "Guava 33.3.1-android" to listOf("guava-33.3.1-android"),
        "failureaccess 1.0.2" to listOf("failureaccess-1.0.2"),
        "Dagger 2.59" to listOf("dagger-2.59"),
        "Jakarta Inject 2.0.1" to listOf("jakarta.inject-api-2.0.1"),
        "javax.inject 1" to listOf("javax.inject-1"),
        "Firebase components 16.1.0" to listOf("firebase-components-16.1.0"),
        "annotations 16.0.0" to listOf("firebase-annotations-16.0.0"),
        "encoders 16.1.0" to listOf("firebase-encoders-16.1.0"),
        "encoders JSON 17.1.0" to listOf("firebase-encoders-json-17.1.0"),
        "Google data transport 2.2.1, 2.2.6 and 2.3.3" to
            listOf("transport-api-2.2.1", "transport-runtime-2.2.6", "transport-backend-cct-2.3.3"),
        "kotlinx.serialization 1.7.3" to listOf("kotlinx-serialization-core-jvm-1.7.3"),
        "atomicfu 0.28.0" to listOf("atomicfu-jvm-0.28.0"),
        "JetBrains annotations 23.0.0" to listOf("annotations-23.0.0"),
        "JSpecify 1.0.1" to listOf("jspecify-1.0.1"),
        "Error Prone annotations 2.28.0" to listOf("error_prone_annotations-2.28.0"),
        "J2ObjC annotations 3.0.0" to listOf("j2objc-annotations-3.0.0"),
        "AutoValue annotations 1.6.3" to listOf("auto-value-annotations-1.6.3"),
        "JSR 305 3.0.2" to listOf("jsr305-3.0.2"),
        "Checker Framework qualifiers 3.43.0" to listOf("checker-qual-3.43.0"),
    )

    /** Compose's own jars have no version in their names, so these are read from the file AndroidX puts in each. */
    private val composeVersionFiles = mapOf(
        "UI 1.13.0" to "META-INF/androidx.compose.ui_ui.version",
        "Material 3 1.5.0" to "META-INF/androidx.compose.material3_material3.version",
    )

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
        "text-recognition.properties" to "ML Kit text recognition",
        "text-recognition-bundled-common.properties" to "ML Kit text recognition",
        "play-services-mlkit-text-recognition.properties" to "ML Kit text recognition",
        "play-services-mlkit-text-recognition-common.properties" to "ML Kit text recognition",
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
    fun everyIndirectVersionTheListNamesIsTheOneGradleResolves() {
        // Review B-IN-07: the versions of libraries that come in through others are typed into the list by hand, so
        // each is checked against the jars Gradle put on the unit tests' classpath. That is the debug variant's
        // runtime classpath, which for this build is the release one's: the build file has no variant's own
        // dependencies.
        val entries = OpenSourceLicences.all(true)
        val shown = entries.joinToString("\n") { "${it.name} ${it.version} ${it.notice}" }
        val stems = dependencyJars().flatMap { val stem = it.name.removeSuffix(".jar"); listOf(stem, stem.removeSuffix("-runtime")) }.toSet()
        for ((words, jars) in indirectJars) {
            assertTrue("the list names $words", shown.contains(words))
            for (jar in jars) assertTrue("$words: $jar is not what Gradle resolves", jar in stems)
        }
        val loader = requireNotNull(javaClass.classLoader)
        for ((words, file) in composeVersionFiles) {
            assertTrue("the list names $words", shown.contains(words))
            val found = loader.getResources(file).toList().map { it.readText().trim() }.toSet()
            assertEquals(words, setOf(words.substringAfterLast(' ')), found)
        }
        // Every version the list shows is checked here or by the build file's test, except the two kotpass carries
        // inside its own jar and the vault glyph's, which is not a library. A licence's own number is not a version.
        val version = Regex("""\b\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9]+)?\b""")
        val checked = (indirectJars.keys + composeVersionFiles.keys).flatMap { words -> version.findAll(words).map { it.value } }.toSet() +
            shipped().mapNotNull { it.split(":").getOrNull(2) }
        val inside = setOf("Apache Commons Lang 3, in kotpass", "Kotlin Xml Builder, in kotpass", "Font Awesome Free, icons")
        for (entry in entries.filterNot { it.name in inside }) {
            val text = "${entry.name} ${entry.version} ${entry.notice}".replace(Regex("""License \d+\.\d+"""), "")
            for (shownVersion in version.findAll(text).map { it.value }) {
                assertTrue("${entry.name} shows $shownVersion, which nothing checks", shownVersion in checked)
            }
        }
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
    fun fontAwesomeIsListedAlwaysAndNamesTheVaultOnlyWithItsGlyph() {
        // D-40: the onboarding and Settings icons are Font Awesome Free and always ship, so the credit is always listed.
        fun fontAwesome(list: List<Licence>) = list.single { it.name.contains("Font Awesome") }
        val withVault = fontAwesome(OpenSourceLicences.all(true))
        val without = fontAwesome(OpenSourceLicences.all(false))
        for (credit in listOf(withVault, without)) {
            assertEquals("Font Awesome Free, icons", credit.name)
            assertEquals("CC BY 4.0", credit.licence)
            assertTrue(credit.notice, credit.notice.startsWith("Icons by Fonticons, Inc.: the onboarding and Settings icons"))
            assertTrue(credit.notice, credit.notice.endsWith(". https://fontawesome.com/license/free"))
            // No Font Awesome file is in the app: its credit has no text.
            assertTrue(credit.textAssets.isEmpty())
            assertTrue(credit.artifacts.isEmpty())
        }
        assertTrue(withVault.notice, withVault.notice.contains("Settings icons, from the owner's design, and the vault icon, from 6.6.0."))
        assertFalse(without.notice, without.notice.contains("vault icon"))
        // The glyph changes the credit's words and nothing else.
        val others = { list: List<Licence> -> list.filterNot { it.name.contains("Font Awesome") } }
        assertEquals(others(OpenSourceLicences.all(false)), others(OpenSourceLicences.all(true)))
        assertEquals(OpenSourceLicences.all(false).size, OpenSourceLicences.all(true).size)
        assertEquals(OpenSourceLicences.all(true).last(), withVault)
        // The app carries the glyph, so the list it shows names the vault icon.
        assertTrue(repoFile(vaultGlyph).isFile)
        val source = repoFile("$shell/OpenSourceLicences.kt").readText()
        assertFalse("the credit is not wrapped in the glyph's if", source.contains("if (hasVaultGlyph) {"))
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
        assertFalse("the glyph may not exist, so R cannot name it", source.contains("R.drawable.ic_vault"))
        val reads = Regex("""assets\.open\(""").findAll(source).map { it.range.first }.toList()
        assertEquals(1, reads.size)
        val io = blocks(source, "withContext(Dispatchers.IO) {")
        assertTrue(io.isNotEmpty())
        for (read in reads) assertTrue("assets.open at $read is inside withContext(Dispatchers.IO)", io.any { read in it })
        assertTrue(source.indexOf("produceState") in 0 until source.indexOf("withContext(Dispatchers.IO) {"))
        assertTrue(source.contains("DialogProperties(usePlatformDefaultWidth = false)"))
        assertTrue(source.contains("LazyColumn"))
        assertTrue(source.contains("LinkRow(R.drawable.ic_file, OpenSourceLicences.TITLE, OpenSourceLicences.CAPTION)"))
    }

    @Test
    fun thePagesLookTheGlyphUpByNameAndReadTextsOffTheMainThread() {
        val source = repoFile("$shell/LicencePages.kt").readText()
        assertTrue(source.contains("getIdentifier(\"ic_vault\", \"drawable\""))
        assertFalse("the glyph may not exist, so R cannot name it", source.contains("R.drawable.ic_vault"))
        val reads = Regex("""assets\.open\(""").findAll(source).map { it.range.first }.toList()
        assertEquals(1, reads.size)
        val io = blocks(source, "withContext(Dispatchers.IO) {")
        assertEquals(1, io.size)
        for (read in reads) assertTrue("assets.open at $read is inside withContext(Dispatchers.IO)", io.any { read in it })
        val produce = source.indexOf("produceState<List<String>?>(null, entry) {")
        assertTrue(produce in 0 until io.single().first)
        // Each file is read on its own, so one that cannot be read leaves the others, and each is split on IO too.
        val block = source.substring(io.single().first, io.single().last + 1)
        assertTrue(block.contains("runCatching {"))
        assertTrue(block.contains(".flatMap(::licenceParagraphs)"))
        assertTrue(block.contains("\"\${OpenSourceLicences.DIRECTORY}/\$name\""))
        // Never an empty page: Loading until the texts arrive, then the unreadable line when none could be read.
        assertTrue(source.contains("read == null -> LicenceParagraph(OpenSourceLicences.LOADING)"))
        assertTrue(source.contains("read.isEmpty() -> LicenceParagraph(SettingsCopy.LICENCE_UNREADABLE)"))
        assertTrue(source.contains("LeftToRight {"))
        // The pages are Settings pages, not a dialog over one.
        for (gone in listOf("AlertDialog", "Dialog(", "TextButton", "LazyColumn", "OpenSourceLicences.CLOSE", "fontFamily = mono")) {
            assertFalse(gone, source.contains(gone))
        }
        assertTrue(source.contains("SettingsPage(status, OpenSourceLicences.TITLE, back, scroll) {"))
        assertTrue(source.contains("SettingsPage(status, licence?.let { licenceTitle(it.licence) } ?: OpenSourceLicences.TITLE, back, scroll) {"))
        // An entry opens its text only when it has one (UD-10), by its name, which the route keeps.
        assertTrue(source.contains("val hasText = entry.textAssets.isNotEmpty()"))
        assertTrue(source.contains("LicenceRow(entry, if (hasText) ({ open(entry.name) }) else null)"))
        // D-34: sans 13/19 muted paragraphs, 12 apart, breaking a long word with no hyphen.
        assertTrue(source.contains("settingsText(13.sp, 19.sp, spacing = .15.sp, color = colors.onSurfaceVariant)"))
        assertTrue(source.contains(".copy(lineBreak = LineBreak.Simple, hyphens = Hyphens.None)"))
        assertTrue(source.contains("private val PARAGRAPH_GAP = 12.dp"))
        assertTrue(source.contains("verticalArrangement = Arrangement.spacedBy(PARAGRAPH_GAP)"))
        // ML Kit's notices are drawn a step at a time, near the end of the page only, never all in one frame.
        assertTrue(source.contains("private const val PARAGRAPH_STEP = 40"))
        assertTrue(source.contains("derivedStateOf { scroll.maxValue - scroll.value <= 2 * scroll.viewportSize }"))
        assertTrue(source.contains("if (nearTheEnd && shown < paragraphs.size) shown = minOf(shown + PARAGRAPH_STEP, paragraphs.size)"))
        assertTrue(source.contains("for (index in 0 until minOf(shown, paragraphs.size)) LicenceParagraph(paragraphs[index])"))
    }

    @Test
    fun paragraphsJoinLinesAndSplitOnBlankLines() {
        assertEquals(listOf("A B", "C", "D"), licenceParagraphs("A\nB\n\n\nC\n  \nD"))
        assertEquals(listOf("one two", "three"), licenceParagraphs("\n\n  one  \r\n\ttwo\r\n\r\nthree\n\n"))
        assertEquals(emptyList<String>(), licenceParagraphs(""))
        assertEquals(emptyList<String>(), licenceParagraphs(" \n\t\n"))
        assertEquals("Apache License 2.0", licenceTitle("Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0"))
        assertEquals("MIT", licenceTitle("MIT"))
        assertEquals("Mozilla Public License 2.0", licenceTitle("Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/"))
        assertEquals("ML Kit Terms of Service", licenceTitle("ML Kit Terms of Service, https://developers.google.com/ml-kit/terms"))
        // Only a trailing address goes: a licence named in words after a comma keeps them.
        assertEquals("Apache License 2.0, and the MIT License for the Checker Framework qualifiers",
            licenceTitle("Apache License 2.0, and the MIT License for the Checker Framework qualifiers"))
        // Every entry's title is its licence's name, with no address left in it.
        for (entry in OpenSourceLicences.all(true)) {
            val title = licenceTitle(entry.licence)
            assertTrue(entry.name, title.isNotBlank() && !title.contains("://"))
        }
    }

    @Test
    fun everyNamedTextIsReadable() {
        val dir = repoFile(assets)
        val withText = OpenSourceLicences.all(true).filter { it.textAssets.isNotEmpty() }
        assertTrue("${withText.size}", withText.size >= 15)
        for (entry in withText) for (name in entry.textAssets) {
            val file = File(dir, name)
            assertTrue("${entry.name}: $name", file.isFile)
            val paragraphs = licenceParagraphs(file.readText())
            assertTrue("${entry.name}: $name has paragraphs", paragraphs.isNotEmpty())
            assertTrue("${entry.name}: $name", paragraphs.none { it.isBlank() || it.contains('\n') })
        }
        // The Apache text opens as the design's first paragraphs do.
        val apache = licenceParagraphs(File(dir, "apache-2.0.txt").readText())
        assertEquals("Apache License Version 2.0, January 2004 http://www.apache.org/licenses/", apache[0])
        assertEquals("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION", apache[1])
        assertEquals("1. Definitions.", apache[2])
    }

    /**
     * D-26, D-27: Legal opens Open-source licences, its last row after the two policies, and the host routes the list
     * and each licence's text as pages of the Settings stack. The home has no licences row of its own.
     */
    @Test
    fun legalOpensTheListAndTheHostRoutesItsTexts() {
        val privacy = repoFile("$shell/PrivacyPages.kt").readText()
        assertTrue(privacy.contains("internal fun LegalPage("))
        val legal = privacy.substringAfter("internal fun LegalPage(").substringBefore("\n}\n")
        val policy = legal.indexOf("HelpLinks.PRIVACY")
        assertTrue(policy >= 0)
        assertTrue(legal.indexOf("SettingsRow(OpenSourceLicences.TITLE") > policy)
        assertFalse(repoFile("$shell/SettingsTab.kt").readText().contains("LicencesRow()"))
        val host = repoFile("$shell/SettingsHost.kt").readText()
        assertTrue(host.contains("SettingsRoute.Licences -> LicencesPage("))
        assertTrue(host.contains("is SettingsRoute.LicenceText -> LicenceTextPage("))
        // The list opens an entry's text by its name, which the text page looks up again.
        assertTrue(host.contains("LicencesPage(status, scroll, back) { open(SettingsRoute.LicenceText(it)) }"))
    }

    @Test
    fun theWordsAreSentenceCaseWithNoEmojiOrExclamation() {
        for (word in listOf(OpenSourceLicences.TITLE, OpenSourceLicences.CAPTION, OpenSourceLicences.CLOSE, OpenSourceLicences.LOADING)) {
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
