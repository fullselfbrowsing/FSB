package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R

/**
 * One component the app ships, as the Settings tab's Open-source licences list shows it.
 *
 * [textAssets] are file names under `assets/licenses/`, and may be empty. [artifacts] are the Maven coordinates
 * exactly as `android/app/build.gradle.kts` writes them on its `implementation` lines, and are empty for a library
 * that comes in through another one. [version] is empty for an entry that groups several libraries, whose versions
 * are in [notice] instead.
 */
internal data class Licence(
    val name: String,
    val version: String,
    val licence: String,
    val notice: String,
    val textAssets: List<String>,
    val artifacts: List<String>,
)

/**
 * Every component in the APK and the licence it comes under, data a library ships included: OkHttp's Public Suffix
 * List is MPL 2.0, not Apache (review B-WR-04). `LicencesTest` checks this list against the `implementation` lines
 * of `android/app/build.gradle.kts`, checks that every text named here is in `assets/licenses/` and that every text
 * there is named here, and checks the data files inside the dependency jars against the ones already reviewed. The
 * indirect versions are the ones Gradle resolves for the release build
 * (`:app:dependencies --configuration releaseRuntimeClasspath`), and `LicencesTest` checks each one against the jars
 * Gradle puts on the unit tests' classpath, which for this build are the same.
 */
internal object OpenSourceLicences {
    val TITLE: String get() = words(R.string.licences_title)
    val CAPTION: String get() = words(R.string.licences_caption)
    const val DIRECTORY = "licenses"
    val LOADING: String get() = words(R.string.settings_loading_price_as)

    private const val APACHE = "Apache License 2.0"
    private const val APACHE_TEXT = "apache-2.0.txt"
    private const val MPL_TEXT = "mpl-2.0.txt"

    /** The text reader's notices. They hold every one of the barcode scanner's, word for word. */
    private const val ML_KIT_TEXT = "mlkit-third-party-licenses.txt"
    private const val AOSP = "The Android Open Source Project"

    /**
     * The list in the order Open-source licences shows it. Font Awesome is listed always: the onboarding and Settings
     * icons are its icons and always ship (D-40). [hasVaultGlyph], whether the app carries the vault glyph, only adds
     * the vault icon to its credit.
     */
    fun all(hasVaultGlyph: Boolean): List<Licence> = buildList {
        add(Licence("Jetpack Compose", "BOM 2026.11.01: UI 1.13.0, Material 3 1.5.0", APACHE, AOSP, listOf(APACHE_TEXT),
            listOf("androidx.compose:compose-bom:2026.11.01", "androidx.compose.ui:ui", "androidx.compose.material3:material3")))
        add(Licence("AndroidX Activity", "1.13.0", APACHE, AOSP, listOf(APACHE_TEXT),
            listOf("androidx.activity:activity-compose:1.13.0")))
        add(Licence("AndroidX Core", "1.19.1", APACHE, AOSP, listOf(APACHE_TEXT),
            listOf("androidx.core:core-ktx:1.19.1")))
        add(Licence("CameraX", "1.7.0", APACHE, AOSP, listOf(APACHE_TEXT),
            listOf("androidx.camera:camera-camera2:1.7.0", "androidx.camera:camera-lifecycle:1.7.0",
                "androidx.camera:camera-view:1.7.0")))
        add(Licence("Other AndroidX libraries", "", APACHE,
            "$AOSP. Lifecycle 2.10.0, SavedState 1.5.0, Annotation 1.10.0, Collection 1.6.0, Media3 1.9.0, " +
                "AppCompat 1.6.1, Fragment 1.3.6, Window 1.5.0, and the smaller AndroidX libraries these use.",
            listOf(APACHE_TEXT), emptyList()))
        add(Licence("OkHttp", "5.5.1", APACHE, "Square, Inc. It ships the Public Suffix List, listed next, which comes " +
            "under the Mozilla Public License 2.0.", listOf(APACHE_TEXT), listOf("com.squareup.okhttp3:okhttp:5.5.1")))
        add(Licence("Public Suffix List, in OkHttp", "", "Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/",
            "Mozilla Foundation and the list's contributors. OkHttp ships the list as PublicSuffixDatabase.list. Its " +
                "source form is at https://publicsuffix.org/list/ and https://github.com/publicsuffix/list.",
            listOf(MPL_TEXT), emptyList()))
        add(Licence("Okio", "3.18.1", APACHE, "Square, Inc.", listOf(APACHE_TEXT), emptyList()))
        add(Licence("Kotlin standard library", "2.2.21", APACHE,
            "JetBrains s.r.o. and Kotlin Programming Language contributors", listOf(APACHE_TEXT), emptyList()))
        add(Licence("kotlinx.coroutines", "1.9.0", APACHE, "JetBrains s.r.o.", listOf(APACHE_TEXT), emptyList()))
        add(Licence("RE2/J", "1.9", "Go licence (BSD-3-Clause style)", "The Go Authors", listOf("go-re2j.txt"),
            listOf("com.google.re2j:re2j:1.9")))
        add(Licence("ML Kit barcode scanning", "17.3.0", "ML Kit Terms of Service, https://developers.google.com/ml-kit/terms",
            "Google LLC. With ML Kit common 18.11.0, vision common 17.3.0, vision interfaces 16.3.0, barcode scanning " +
                "common 17.0.0 and the bundled scanner 18.3.1. ML Kit's own notices for the libraries it includes follow.",
            listOf(ML_KIT_TEXT), listOf("com.google.mlkit:barcode-scanning:17.3.0")))
        add(Licence("ML Kit text recognition", "16.0.1", "ML Kit Terms of Service, https://developers.google.com/ml-kit/terms",
            "Google LLC. It reads a card for the vault, on the phone. With the bundled Latin models 17.0.0, text recognition " +
                "19.0.1 and its common part 19.1.0. ML Kit's own notices for the libraries it includes follow.",
            listOf(ML_KIT_TEXT), listOf("com.google.mlkit:text-recognition:16.0.1")))
        add(Licence("Google Play services libraries ML Kit uses", "",
            "Android Software Development Kit License, https://developer.android.com/studio/terms.html",
            "Google LLC. Base 18.5.0, Basement 18.4.0, Tasks 18.2.0, and the ML Kit image library 1.0.0-beta1.",
            emptyList(), emptyList()))
        add(Licence("Other libraries these use", "", "$APACHE, and the MIT License for the Checker Framework qualifiers",
            "Guava 33.3.1-android with failureaccess 1.0.2, Dagger 2.59, Jakarta Inject 2.0.1, javax.inject 1, " +
                "Firebase components 16.1.0, annotations 16.0.0, encoders 16.1.0 and encoders JSON 17.1.0, " +
                "Google data transport 2.2.1, 2.2.6 and 2.3.3, kotlinx.serialization 1.7.3, atomicfu 0.28.0, " +
                "JetBrains annotations 23.0.0, JSpecify 1.0.1, Error Prone annotations 2.28.0, J2ObjC annotations 3.0.0, " +
                "AutoValue annotations 1.6.3, JSR 305 3.0.2 and Checker Framework qualifiers 3.43.0. " +
                "The Checker Framework's MIT text is among ML Kit's notices.",
            listOf(APACHE_TEXT), emptyList()))
        add(Licence("LiteRT", "1.4.2", APACHE, "Google LLC and The TensorFlow Authors. It runs the voice lock's model, on the phone. " +
            "Its licence and that of FarmHash, which is inside it, follow, then ML Kit's own notices, which hold those of the " +
            "other libraries inside it.",
            listOf("litert-LICENSE.txt", "mit-farmhash.txt", ML_KIT_TEXT), listOf("com.google.ai.edge.litert:litert:1.4.2")))
        add(Licence("ReDimNet, sound front end", "", "MIT License",
            "Copyright (c) 2024 ID R&D, Inc. The voice lock's picture of a sound is written after features_tf.py in " +
                "https://github.com/PalabraAI/redimnet2.",
            listOf("mit-redimnet.txt"), emptyList()))
        add(Licence("kotpass", "0.13.0", "MIT License",
            "Copyright (c) 2021 Denis T. It carries three libraries, listed next: Bouncy Castle, " +
                "Apache Commons Lang 3 and Kotlin Xml Builder.",
            listOf("mit-kotpass.txt"), listOf("app.keemobile:kotpass:0.13.0")))
        add(Licence("Bouncy Castle, in kotpass", "", "Bouncy Castle Licence",
            "Copyright (c) 2000-2021 The Legion Of The Bouncy Castle Inc. Its Argon2, BLAKE2b, ChaCha, Salsa20 and " +
                "Twofish code.",
            listOf("bouncycastle.txt"), emptyList()))
        add(Licence("Apache Commons Lang 3, in kotpass", "3.17.0", APACHE,
            "Copyright 2001-2024 The Apache Software Foundation", listOf("commons-lang-NOTICE.txt", APACHE_TEXT), emptyList()))
        add(Licence("Kotlin Xml Builder, in kotpass", "1.9.3", APACHE, "redundent",
            listOf("kotlin-xml-builder-LICENSE.txt"), emptyList()))
        add(Licence("Poppins", "Weights 100 and 900", "SIL Open Font License 1.1",
            "Copyright 2020 The Poppins Project Authors. The wordmark only.", listOf("ofl-1.1-poppins.txt"), emptyList()))
        val vault = if (hasVaultGlyph) ", and the vault icon, from 6.6.0" else ""
        add(Licence("Font Awesome Free, icons", "", "CC BY 4.0",
            "Icons by Fonticons, Inc.: the onboarding and Settings icons$vault. " +
                "https://fontawesome.com/license/free", emptyList(), emptyList()))
    }
}
