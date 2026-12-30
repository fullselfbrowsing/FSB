plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The one number to change for a release. Its tag on main is android-v<appVersion> (android/docs/releasing.md).
val appVersion = "0.1.0"

// `-PvoiceTest` on the command line builds "FSB voice test", an app of its own beside the FSB that is on the phone already,
// signed with this computer's debug key: ./gradlew :app:assembleRelease -PvoiceTest
val voiceTest = providers.gradleProperty("voiceTest").map { it != "false" }.getOrElse(false)

android {
    namespace = "com.fullselfbrowsing.phone"
    // Compose BOM 2026.11.01 and core-ktx 1.19.1 require API 37.1+.
    // targetSdk stays 36 so the app does not opt into newer runtime behavior.
    compileSdk = 37
    compileSdkMinor = 2

    defaultConfig {
        applicationId = "com.fullselfbrowsing.phone" + if (voiceTest) ".voicetest" else ""
        manifestPlaceholders["appLabel"] = if (voiceTest) "FSB voice test" else "Full Self Browsing"
        buildConfigField("boolean", "VOICE_TEST", "$voiceTest")
        minSdk = 30
        targetSdk = 36
        // Android refuses an update whose code is lower, so the code follows the version: 0.1.0 is 1000, 1.2.3 is 1002003.
        versionCode = appVersion.split(".").map(String::toInt)
            .let { (major, minor, patch) -> major * 1_000_000 + minor * 1_000 + patch }
        versionName = appVersion
    }

    buildTypes {
        release {
            // Phones on Android 11 and later use ARM, and the two Intel kinds of ML Kit's libraries are 35 MB.
            // A debug build keeps them, for an emulator on an Intel computer.
            ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
            if (voiceTest) signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.11.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-lifecycle:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.google.re2j:re2j:1.9")
    implementation("app.keemobile:kotpass:0.13.0")
    implementation("com.google.ai.edge.litert:litert:1.4.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}

tasks.withType<Test>().configureEach {
    val repo = rootProject.projectDir.parentFile
    systemProperty("fsb.repo.root", repo.absolutePath)
    // The tests read these as files, so that a change to one, the server's included, runs them again.
    inputs.files(
        listOf(
            "mcp/src", "mcp/test", "mcp/ai", "mcp/data", "extension/ai/tool-definitions.js",
            "android/app/src/main", "android/app/build.gradle.kts", "android/design", "android/spike", "android/README.md",
        ).map(repo::resolve),
    ).withPropertyName("repoFiles").withPathSensitivity(PathSensitivity.RELATIVE)
}

val checkForbidden = tasks.register<Exec>("checkForbidden") {
    workingDir = rootProject.projectDir
    commandLine("node", "check-forbidden.mjs")
}

tasks.configureEach {
    if (name == "check" || name == "testDebugUnitTest") {
        dependsOn(checkForbidden)
    }
}
