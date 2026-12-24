---
phase: 03-nearby-phone
plan: 01
subsystem: android-shell
tags: [android, compose, accessibility, design-tokens]

requires: []
provides:
  - One Android module at android/ with the consent screen and accessibility service declaration
  - Product accent ff6b35 and overlay accent ff8c00 in FsbTokens
  - Forbidden-declaration scan wired into the unit-test task
affects: [03-nearby-phone, indicator, safety, bridge]

tech-stack:
  added: [AGP 9.5.3, Kotlin 2.2.10, Compose BOM 2026.11.01, activity-compose 1.13.0, core-ktx 1.19.1]
  patterns: [FsbTokens as the only palette, forbidden needles built by concatenation, cleartext limited to loopback]

key-files:
  created:
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/shell/FsbTokens.kt
    - android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt
    - android/check-forbidden.mjs
    - design/fsb/PROVENANCE.md
  modified:
    - android/app/build.gradle.kts

key-decisions:
  - "compileSdk is 37.2 because Compose BOM 2026.11.01 and core-ktx 1.19.1 refuse API 36; targetSdk stays 36"
  - "Wordmark uses vendored Poppins 100 and 900; body text stays the system sans and Google Fonts are not loaded"

patterns-established:
  - "FsbTokens.dynamicColor is false and the theme never calls dynamic color schemes"
  - "check-forbidden.mjs fails the Gradle test graph if a forbidden declaration appears under src/main"

requirements-completed: [TS-SERVICE, TS-NOT-TOOL, TS-VISIBILITY, TS-CONSENT, RD-DESIGN]

duration: 8 min
completed: 2026-12-02
---

# Phase 3 Plan 01: Consent shell Summary

**Consent screen in the product palette `#ff6b35`, with an accessibility service that is not declared as a tool and a scan that fails the test graph on forbidden manifest strings**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-02T04:31:13Z
- **Completed:** 2026-12-02T04:39:14Z
- **Tasks:** 3
- **Files modified:** 46

## Accomplishments

- One Gradle module at `android/`, applicationId `com.fullselfbrowsing.phone`, minSdk 30, targetSdk 36, Kotlin 2.2.10, AGP 9.5.3
- Consent activity names what will run, the task, allowed packages, duration, and the App info restricted-settings tap
- Service XML sets the five required flags; `FLAG_INPUT_METHOD_EDITOR` is applied in code only on API 33+
- PR #173 tokens snapshotted at `ca78f6fba74782114304987cebe52c1cae3b08fd`

## Task Commits

Each task was committed atomically:

1. **Task 1: Failing consent and token tests on a compiling module** - `78b55a6` (test)
2. **Task 2: Product-token consent screen** - `ff6b05b` (feat)
3. **Task 3: Service declaration and forbidden-string scan** - `5cc5796` (feat)

## Files Created/Modified

- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt` - Launcher consent screen, edge-to-edge, product accent
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/FsbTokens.kt` - Product and overlay palettes
- `android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentCopy.kt` - Four consent facts and restricted-settings sentence
- `android/app/src/main/java/com/fullselfbrowsing/phone/PhoneAccessibilityService.kt` - Service that adds the IME flag on API 33+
- `android/app/src/main/AndroidManifest.xml` - Launcher, service, launcher query, connectedDevice
- `android/check-forbidden.mjs` - Concatenated-needle scan of `src/main`
- `design/fsb/` - Token snapshot, decisions, and vendored Poppins wordmark weights

## Decisions Made

- compileSdk is 37 with minor 2. The required Compose BOM and core-ktx 1.19.1 will not compile against API 36. targetSdk stays 36.
- activity-compose 1.13.0 is pinned because the Compose BOM does not manage that artifact.
- Poppins 100 and 900 are vendored for the wordmark. Body text uses the system sans. Google Fonts are not loaded at runtime.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Raised compileSdk to 37.2**
- **Found during:** Task 2 (Product-token consent screen)
- **Issue:** Compose BOM 2026.11.01 and core-ktx 1.19.1 require compileSdk 37.1 or newer. API 36 cannot compile the locked dependencies.
- **Fix:** Installed platform 37.2 and set `compileSdk = 37` with `compileSdkMinor = 2`. targetSdk remains 36.
- **Files modified:** android/app/build.gradle.kts
- **Verification:** `:app:testDebugUnitTest --tests com.fullselfbrowsing.phone.shell.ConsentShellTest` passed
- **Committed in:** ff6b05b

**2. [Rule 3 - Blocking] Pinned activity-compose 1.13.0**
- **Found during:** Task 2
- **Issue:** The Compose BOM does not publish a version for `androidx.activity:activity-compose`, so an unversioned dependency does not resolve.
- **Fix:** Pinned the current stable 1.13.0, which matches the BOM's Compose 1.13 line.
- **Files modified:** android/app/build.gradle.kts
- **Verification:** Same unit test passed
- **Committed in:** ff6b05b

**3. [Rule 2 - Missing Critical] Added the service description string and wrapper scripts**
- **Found during:** Tasks 1 and 3
- **Issue:** The accessibility service description must be a string resource, and `./gradlew` needs the wrapper jar and scripts.
- **Fix:** Added `strings.xml`, the Gradle wrapper, and `android/.gitignore` so build output stays untracked.
- **Files modified:** android/app/src/main/res/values/strings.xml, android/gradlew, android/.gitignore
- **Verification:** Forbidden scan and unit test passed
- **Committed in:** 78b55a6 and 5cc5796

---

**Total deviations:** 3 auto-fixed (2 blocking, 1 missing critical)
**Impact on plan:** Required to compile the locked BOM and to declare a valid service. No gesture, pairing, or Play listing was added.

## Issues Encountered

None. The Android SDK was not on PATH; platform 36, platform 37.2, and build-tools 36.0.0 were installed with sdkmanager. JVM tests ran. No emulator was started.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 03-02. The service connects and sets the IME flag, but it does not yet post the foreground notification or show the overlay badge.

## Self-Check: PASSED

- FOUND: android/app/src/main/AndroidManifest.xml
- FOUND: android/app/src/main/res/xml/accessibility_service_config.xml
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/FsbTokens.kt
- FOUND: android/app/src/main/java/com/fullselfbrowsing/phone/shell/ConsentActivity.kt
- FOUND: android/check-forbidden.mjs
- FOUND: design/fsb/PROVENANCE.md
- FOUND: 78b55a6
- FOUND: ff6b05b
- FOUND: 5cc5796

## Known Stubs

None. The service does not gesture or start a foreground notification yet; that is the next plan, not an empty data path.

---
*Phase: 03-nearby-phone*
*Completed: 2026-12-02*
