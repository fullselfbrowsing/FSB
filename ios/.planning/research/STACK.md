# Stack Research

**Domain:** The iPhone twin of FSB for Android: an XCUITest runner that stays on the phone, plus a SwiftUI app, answering the existing `fsb-mcp-server` as a phone of kind `ios`
**Researched:** 2026-12-28
**Confidence:** MEDIUM overall. HIGH for what the SDK and this repository say. MEDIUM for how Xcode builds and signs the runner, which was read in source and not built. LOW for anything that only a phone can show.

Nothing in this document has been run on an iPhone or on a simulator. No Xcode project exists yet, so nothing was built either. Every claim below says how it was checked.

The stack is Apple's own frameworks and our own code. No outside library is needed to start. One piece of outside code, Argon2, is on the critical path of the vault phase and needs the owner's decision (see [Needs the owner's approval](#needs-the-owners-approval)).

Decisions already made are not reopened here: Swift 6 language mode, SwiftUI, a checked-in `.xcodeproj` with an app target and a UI-test target, two local packages, `NWConnection` with `NWProtocolWebSocket`, an own KDBX codec, deployment target iOS 26.0, development signing on team `36L722DZ7X`.

## How claims are marked

| Mark | Meaning |
|---|---|
| Mac | Read on this Mac, in Xcode 27.3 or the iPhoneOS 27.3 SDK. The file is named |
| Repo | Read in a source file of this repository. The path is given |
| Jar | Read in the bytecode of kotpass 0.13.0 in this Mac's Gradle cache, with `javap` |
| Web | Taken from a web page, named in [Sources](#sources) |
| Plan | Carried over from `sources/architecture.md` and not checked again |
| Memory | From training knowledge only. Treat as a hypothesis |
| Reasoned | An inference from the marks above, with no direct evidence |

Each mark comes with HIGH, MEDIUM or LOW.

## Recommended Stack

### Core Technologies

| Technology | Version, or iOS that introduced it | Purpose | Why | Confidence, how checked |
|---|---|---|---|---|
| Xcode | 27.3 (build 27C47) | Build, sign, test | The version on the owner's Mac. The hosted runner carries the same build | HIGH, Mac (`xcodebuild -version`); Web for the runner |
| Swift compiler | 6.4.4 | Language | Ships in Xcode 27.3 | HIGH, Mac (`xcrun swift --version`) |
| Swift language mode | 6 (`SWIFT_VERSION = 6.0`) | Data-race checking as errors | Decided. A new Xcode project defaults to `5.0`, so this is set by hand | HIGH, Mac (Xcode's own templates) |
| iOS SDK | 27.3 | Compile against | The only iOS SDK in Xcode 27.3 | HIGH, Mac (`xcodebuild -showsdks`) |
| Deployment target | iOS 26.0, both targets | Floor | Decided. Every API below exists at 26.0. One call, the microphone tap, has a replacement that exists only from 27.0 | HIGH, Mac (availability read per API) |
| SwiftUI | iOS 26 level | The app's screens | Decided. The runner has no screens | Plan |
| XCTest + XCUIAutomation | The frameworks in Xcode 27.3 (`XCUIAutomation.framework` 27.3) | The runner: one test that never returns, and every read and touch | The only public engine that reads and drives other apps. `XCUIAutomation` is a module of its own and can be imported without `XCTest` | HIGH, Mac (platform `Developer/Library/Frameworks`, module map, Xcode's Swift Testing UI-test template imports it alone) |
| Network.framework: `NWConnection`, `NWProtocolWebSocket` | `NWProtocolWebSocket` from iOS 13.0 | The one socket to the computer | Decided. It takes a TLS verify block, so a self-signed leaf can be accepted by its hash | HIGH, Mac (`Network.swiftinterface:20-21`) |
| Security: `sec_protocol_options_set_verify_block` | Declared in `SecProtocolOptions.h:767` | Certificate pinning | Replaces the system's trust check with ours | HIGH, Mac |
| Security: Keychain (`SecItem*`) | iOS 4.0 for the two `ThisDeviceOnly` classes used; iOS 8.0 for the passcode-set class | Vault key, pairing secret, OpenRouter key | The system store whose items can be tied to the lock state and to this phone | HIGH, Mac (`SecItem.h:578-598, 611-616`) |
| CryptoKit | iOS 13.0 | SHA-256, SHA-512, HMAC-SHA256, random keys | In the SDK. It has no AES-CBC, no AES-ECB and no bare ChaCha20 | HIGH, Mac (`CryptoKit.swiftinterface`) |
| CommonCrypto | Long-standing | AES-256-ECB and AES-256-CBC for KDBX | The only SDK source of these two modes | HIGH, Mac (`CommonCryptor.h:132-154`) |
| zlib | 1.2.12, module `zlib` | GZip inside KDBX | In both the iPhoneOS and macOS SDKs, so the codec tests run on a Mac | HIGH, Mac (`usr/include/zlib.h:46`, `zlib.modulemap`, `libz.tbd`) |
| Foundation `URLSession` | iOS 7 (Memory) | HTTPS to OpenRouter and to FSB's trial server | Those hosts have public certificates. The ban on `URLSession` covers the pinned socket only | HIGH for the call shape, Repo; Memory for the version |
| VisionKit `DataScannerViewController` | iOS 16.0 | The pairing QR | Decided. One view controller does camera and decode | HIGH, Mac (`VisionKit.swiftinterface:295-297`) |
| Vision `RecognizeTextRequest` | iOS 18.0 | Card scan | Decided. Our own parser reads the lines, as `CardReader.kt` does on Android | HIGH, Mac (`Vision.swiftinterface:2190-2191`) |
| AVFAudio `AVAudioEngine` input tap | iOS 8.0 for `installTapOnBus:bufferSize:format:block:`, which the 27.3 SDK marks deprecated from iOS 27.0. Its replacement, with an `error:` argument, exists only from iOS 27.0 | Microphone, 16 kHz mono | The twin of Android's `AudioRecord` at 16,000 Hz. On iOS 26 only the older call exists, so use it alone, or branch once on iOS 27 | HIGH, Mac for both declarations (`AVAudioNode.h:117, 160`); Reasoned for the fit |
| AVFoundation `AVAssetWriter`, H.264 | iOS 4.1; `AVVideoCodecTypeH264` iOS 11.0 | Session MP4 | Decided | HIGH, Mac (`AVAssetWriter.h:50`, `AVVideoSettings.h:44`) |
| Photos, add-only access | iOS 14 | Save the MP4 | `PHAccessLevelAddOnly` asks for nothing but adding | HIGH, Mac (`PHPhotoLibrary.h:32,74`) |
| UserNotifications | `.authenticationRequired` declared in `UNNotificationAction.h:17` | Approvals, Pause, Stop, the standing notice | The runner cannot draw over other apps | HIGH, Mac for the API; Plan for the design |
| LocalAuthentication | `LAPolicyDeviceOwnerAuthentication` in `LAContext.h:58` | Guards the Vault tab | Twin of Android's PIN or fingerprint on the tab | HIGH, Mac |
| String Catalog (`.xcstrings`) and `xcstringstool` | Tool present in Xcode 27.3 | 957 strings, 15 plurals, 14 languages | Decided. `xcstringstool compile` can validate the generated catalog | HIGH, Mac (`xcrun xcstringstool --help`); Repo for the counts |
| Swift Testing, with XCTest where XCTest is required | `Testing.framework` in the macOS, iPhoneOS and simulator platforms of Xcode 27.3 | Tests | See [Tests and CI](#tests-and-ci) | HIGH, Mac |

### What replaces each Android library

Read in `android/app/build.gradle.kts:55-71` (Repo, HIGH).

| Android | iPhone | Note |
|---|---|---|
| Kotlin 2.2.10, coroutines | Swift 6, actors and structured concurrency | Port file by file |
| Compose BOM 2026.11.01, Material3 | SwiftUI | Tokens generated from `design-system/tokens/*.css` |
| OkHttp 5.5.1, the device socket | `NWConnection` + `NWProtocolWebSocket` | See [The socket](#the-socket) |
| OkHttp 5.5.1, HTTPS calls | `URLSession`, ephemeral configuration | No cache and no cookies, so nothing said lands on disk |
| CameraX 1.7.0 + ML Kit barcode 17.3.0 | `DataScannerViewController` | Not supported in the simulator (Memory, MEDIUM) |
| ML Kit text recognition 16.0.1 | `RecognizeTextRequest` + own parser | |
| kotpass 0.13.0 | Own KDBX codec | See [KDBX](#kdbx) |
| RE2/J 1.9 | Nothing in the SDK is linear-time | A gap the plan does not name. See [Trigger patterns](#trigger-patterns) |
| AndroidKeyStore AES-GCM | Keychain | See [Keychain](#keychain) |
| AndroidX biometric 1.1.0 | LocalAuthentication | |
| `org.json` | `JSONSerialization` and `Codable` | `JSONEncoder` writes `/` as `\/` unless `.withoutEscapingSlashes` is set (HIGH, run on this Mac). Shared vectors that compare text need it |
| okio | `Data` | |
| JUnit 4.13.2 | Swift Testing | |
| `AccessibilityService` | XCUIAutomation | Behind the same two seams |
| `AudioRecord`, 16 kHz mono PCM | `AVAudioEngine` input tap, converted to 16 kHz mono | |
| `strings.xml` | String Catalog | Android's codes `in`, `iw`, `pt-rBR`, `zh-rCN`, `zh-rTW` become `id`, `he`, `pt-BR`, `zh-Hans`, `zh-Hant` (Repo for the folders; Memory for the Apple codes) |

### Project shape

| Piece | What it is | Imports | Linked into |
|---|---|---|---|
| `FSB` | App target, SwiftUI | SwiftUI, VisionKit, Vision, AVFoundation, Photos, LocalAuthentication, `FSBPhoneCore` | The app |
| `FSBRunner` | UI-test bundle target | XCTest, `FSBAutomation`, `FSBPhoneCore` | Xcode's test host, which becomes `FSBRunner-Runner.app` |
| `Packages/FSBPhoneCore`, target `FSBPhoneCore` | Ported logic | Foundation only | Both |
| `Packages/FSBPhoneCore`, target `FSBKdbx` | The vault codec | Foundation, CryptoKit, CommonCrypto, zlib | Both |
| `Packages/FSBAutomation` | Everything that calls XCUITest | XCUIAutomation, `FSBPhoneCore` | The runner only |

Two points differ from the plan's wording.

- **The codec is a second target, not part of the Foundation-only one.** It needs CryptoKit, CommonCrypto and zlib. Keeping it apart lets a test enforce "Foundation only" on `FSBPhoneCore` by scanning imports, as `android/spike/check.mjs` does for the spike. All three modules exist on macOS, so `swift test` still covers the codec on a Mac. (HIGH, Mac for the modules; Reasoned for the split.)
- **`FSBAutomation` as a package is unproven.** A target that imports XCUIAutomation needs `ENABLE_TESTING_SEARCH_PATHS = YES`. Xcode's `.xctest` product types set it; its default elsewhere is `NO` (HIGH, Mac: `ProductTypes.xcspec:353`, `CoreBuildSystem.xcspec:3680-3682`). Whether Xcode sets it for a package library target that imports XCUIAutomation was not found: the SwiftPM file read for it does not mention the setting (Web, LOW). If Phase 3 finds it does not build, compile the same sources straight into the `FSBRunner` target. "Linked only into the runner" then holds by construction.

Package manifests: `// swift-tools-version: 6.2`, `platforms: [.iOS(.v26), .macOS(.v26)]` for `FSBPhoneCore` and `[.iOS(.v26)]` for `FSBAutomation`, `swiftLanguageModes: [.v6]`, and no `.defaultIsolation`. `.iOS(.v26)` and `.defaultIsolation` need tools version 6.2; `.v27` needs 6.4 and is not needed. (HIGH, Mac: `PackageDescription.swiftinterface:87-88, 572-574, 653-655`.)

Use project format `objectVersion = 77`, as the Safari project does, so folders sync with the file system and the project file changes less often (Repo: `safari/FSB/FSB.xcodeproj/project.pbxproj:6`; Reasoned for the benefit).

### Build settings

Setting names and values were read in Xcode 27.3's build specifications and templates on this Mac. No project was built with them.

| Setting | `FSB` (app) | `FSBRunner` (UI-test) | Why | Confidence, how checked |
|---|---|---|---|---|
| `SWIFT_VERSION` | `6.0` | `6.0` | Swift 6 mode. Xcode's new-project default is `5.0` | HIGH, Mac (`Base_ProjectSettings.xctemplate` sets `5.0`; `SwiftUI Document App Base.xctemplate` sets `6.0`) |
| `SWIFT_DEFAULT_ACTOR_ISOLATION` | `MainActor` | `nonisolated` | The app is UI code. The runner holds the socket, the pings and the watchdog, and XCUITest calls block the main actor for seconds, so nothing in the runner may land on the main actor unless it says `@MainActor` | HIGH, Mac for the values (`Swift.xcspec:644-658`: `nonisolated` or `MainActor`, default `nonisolated`; `App Base.xctemplate` sets `MainActor`; `UI Test Bundle Base.xctemplate` sets nothing). Reasoned for the choice |
| `SWIFT_UPCOMING_FEATURE_NONISOLATED_NONSENDING_BY_DEFAULT` | `YES` | `NO` | With it on, a plain `async` function runs on its caller's actor. In the runner the caller is often the main actor | HIGH, Mac for the name (`Swift.xcspec`, default `$(SWIFT_APPROACHABLE_CONCURRENCY)`); Memory + Reasoned for the effect, MEDIUM |
| `SWIFT_UPCOMING_FEATURE_INFER_ISOLATED_CONFORMANCES` | `YES` | `NO` | Same family; keep the runner explicit | Same |
| `SWIFT_APPROACHABLE_CONCURRENCY` | `YES` | `NO` | The umbrella over the two rows above. Xcode's new-project default is `YES`. The spec gives it a condition that names Swift 4, 4.2 and 5 only, so set the two rows above explicitly and do not rely on it | HIGH, Mac (`Swift.xcspec:565-572`, `Base_ProjectSettings.xctemplate`); whether the umbrella acts in Swift 6 mode was not built and checked |
| `SWIFT_UPCOMING_FEATURE_MEMBER_IMPORT_VISIBILITY` | `YES` | `YES` | Xcode's default for new projects | HIGH, Mac |
| `IPHONEOS_DEPLOYMENT_TARGET` | `26.0` | `26.0` | Decided | Plan |
| `TARGETED_DEVICE_FAMILY` | `1` | `1` | iPhone only. The runner's device family is copied from the test target | Web, MEDIUM (swift-build source) |
| `CODE_SIGN_STYLE` | `Automatic` | `Automatic` | What the Safari project uses with this team | HIGH, Repo (`safari/FSB/FSB.xcodeproj/project.pbxproj:546`) |
| `DEVELOPMENT_TEAM` | `$(FSB_TEAM)` | `$(FSB_TEAM)` | `36L722DZ7X` by default, from one xcconfig file that an untracked `Local.xcconfig` can override, so nobody edits the project to sign with their own Apple ID | HIGH, Repo for the team (`project.pbxproj:547`); Reasoned for the xcconfig |
| `CODE_SIGN_IDENTITY` | `Apple Development` | `Apple Development` | Only development profiles allow `get-task-allow` | Plan |
| `PRODUCT_BUNDLE_IDENTIFIER` | `$(FSB_BUNDLE_PREFIX).phone` | `$(FSB_BUNDLE_PREFIX).phone.runner` | The runner app on the phone gets the test bundle's identifier plus `.xctrunner`. The names are a proposal for the owner | Web, MEDIUM for the suffix (a secondary source; matches WebDriverAgent's `...Runner.xctrunner`) |
| `CODE_SIGN_ENTITLEMENTS` | `FSB/FSB.entitlements` | `FSBRunner/FSBRunner.entitlements` | See the next section | Web, MEDIUM |
| `ENABLE_TESTING_SEARCH_PATHS` | `NO` | `YES` (the product type's default) | | HIGH, Mac |
| `ENABLE_USER_SCRIPT_SANDBOXING` | `YES` | `YES` | Xcode's default. Keep script phases out of both targets | HIGH, Mac |
| `LOCALIZATION_PREFERS_STRING_CATALOGS` | `YES` | `YES` | Xcode's default | HIGH, Mac |
| Target application of the UI-test target | n/a | None | The runner drives any app, not ours | Memory, MEDIUM |
| `SKIP_COPYING_TEST_FRAMEWORKS` | n/a | Unset until Phase 1 decides | It stops Xcode copying XCTest's frameworks into the runner. iCTRL deletes those copies so the runner binds to the phone's own. The setting would do that without a delete step | Mac for the name (string in `SWBCore`); Web for the effect, MEDIUM; untested |

`SWIFT_STRICT_CONCURRENCY` is not set: the spec says it is "always 'complete' when in the Swift 6 language mode" (HIGH, Mac: `Swift.xcspec:641`).

### The runner's Info.plist and entitlements

How Xcode makes the runner, from two sources that agree: the open-source build system (Web: `swift-build`, `main` branch, read through a fetched summary) and the strings and specs of the build system inside Xcode 27.3 on this Mac (`XCTRUNNER_PRODUCT_NAME`, `$(PRODUCT_NAME)-Runner.app`, `RunnerEntitlements.plist`, `WRAPPEDPRODUCTBUNDLEIDENTIFIER`, `TESTPRODUCTBUNDLEIDENTIFIER`, `Xcode/Agents/XCTRunner.app`). Confidence MEDIUM: read, not built.

1. Xcode copies `Platforms/iPhoneOS.platform/Developer/Library/Xcode/Agents/XCTRunner.app` to `FSBRunner-Runner.app`, leaving out `RunnerEntitlements.plist`, `version.plist` and the old signature.
2. It expands four names in the template's `Info.plist` (the wrapped and the test product's name and bundle identifier) and copies one key, `UIDeviceFamily`, from the test target. No build setting adds any other key.
3. It copies XCTest's frameworks into the runner's `Frameworks` folder, unless `SKIP_COPYING_TEST_FRAMEWORKS` is set.
4. It signs the runner with the entitlements of the test bundle. The base is the template's `RunnerEntitlements.plist`.

What the template holds on this Mac (HIGH, Mac, `plutil -p`):

- `RunnerEntitlements.plist` is `get-task-allow = true` and nothing else.
- `Info.plist` is a binary plist. It sets `NSAllowsArbitraryLoads = true`, `UIBackgroundModes = ["continuous"]`, `MinimumOSVersion = 17.0`, and a usage description for the local network, the camera, the microphone, adding photos, speech recognition and Face ID. Every description reads "Access is necessary for automated testing."

So the two halves of the question have different answers.

**Entitlements: set them before the build.** Put the App Group and the Keychain group in `FSBRunner/FSBRunner.entitlements` and name that file in the UI-test target's `CODE_SIGN_ENTITLEMENTS`. By step 4 the runner is signed with them, and automatic signing makes the profile. This corrects the plan's line that extra keys need an edit after the build: for entitlements they should not. (MEDIUM, Web. Phase 1's question S12 is the device proof.)

**Info.plist: edit after the build, then sign the runner again.** No setting reaches it (step 2). The edit is needed for the runner's display name and icon, for the Local Network sentence people see in the alert, for an `FSBAppGroup` key, and for translated `InfoPlist` strings. The recipe, not run:

```bash
# 1. Build. Xcode signs with the team and makes the profile.
xcodebuild build-for-testing -project ios/FSB.xcodeproj -scheme FSBRunner \
  -destination 'generic/platform=iOS' -derivedDataPath ios/build -allowProvisioningUpdates
R=ios/build/Build/Products/Debug-iphoneos/FSBRunner-Runner.app

# 2. Keep the entitlements Xcode signed it with.
codesign -d --entitlements - --xml "$R" > ios/build/runner.entitlements

# 3. Edit. plutil, never sed: the file is a binary plist.
plutil -replace CFBundleDisplayName -string "FSB Runner" "$R/Info.plist"
plutil -replace NSLocalNetworkUsageDescription -string "<FSB's sentence>" "$R/Info.plist"

# 4. Sign the outer app again. Nested code keeps its own signatures.
codesign --force --sign "Apple Development" \
  --entitlements ios/build/runner.entitlements --generate-entitlement-der "$R"
```

The same script serves people who sign for themselves: they build with `CODE_SIGNING_ALLOWED=NO`, then sign the frameworks, the `.xctest` bundle and the app, in that order, with their own identity, profile and entitlements. (Memory, MEDIUM for `codesign` behaviour; not run.)

A possible shortcut, untested: `XCTRUNNER_PATH` (HIGH, Mac, that the setting exists: `ProductTypes.xcspec:358`) can point Xcode at another copy of the runner template. A build step could copy Apple's template out of the local Xcode, edit that copy's `Info.plist`, and let Xcode sign once. It is undocumented, so treat it as LOW and keep the recipe above as the baseline. Apple's template must never be checked in.

### The socket

What the server expects was read in `mcp/src/lan-listener.ts`, `mcp/src/bridge.ts`, `mcp/src/phone/` and `android/.../bridge/` (Repo, HIGH). The iPhone column names members read in `Network.swiftinterface:20-124` and `ws_options.h` (Mac, HIGH that they exist). How they behave against the real listener is untested, so the Phase 3 interop check must assert each row.

| The server expects | Where | On the iPhone |
|---|---|---|
| `wss`, TLS 1.2 or later, a self-signed certificate | `lan-listener.ts:111` | `NWParameters(tls:)`; `sec_protocol_options_set_min_tls_protocol_version` to TLS 1.2 |
| The phone pins the leaf: base64url of the SHA-256 of its DER, 43 characters, no hostname check | `pair-qr.ts:30`, `PinnedTls.kt:20-30`, `PairingPayload.kt:6` | `sec_protocol_options_set_verify_block`. In the block: first certificate of `sec_protocol_metadata_access_peer_certificate_chain`, `sec_certificate_copy_ref`, `SecCertificateCopyData`, `SHA256`, compare in constant time with the 32 decoded bytes. Never call `SecTrustEvaluateWithError`: a self-signed leaf fails it |
| Only private and loopback peers | `lan-listener.ts:78, 119-131` | Nothing to send. Set `requiredInterfaceType = .wifi` so the dial never leaves over cellular |
| No subprotocol | `lan-listener.ts:117` gives `ws` no protocol handler; `bridge.ts:1419-1422` says the phone offers none | Do not call `setSubprotocols` |
| `Origin: fsb-device://<deviceId>` on a sign-in socket, none on a pairing socket | Sent by Android: `BridgeClient.kt:1184, 1198, 1281-1283`. **The Wi-Fi listener does not read it**: its upgrade handler checks the peer address only (`lan-listener.ts:127-135`). The hub port does use it | `setAdditionalHeaders([("Origin", "fsb-device://<deviceId>")])` on sign-in sockets, for parity. The same text goes in the frame's `origin` field. Whether Network.framework adds an `Origin` of its own is unknown (LOW); log the upgrade request once in the interop check |
| First frame within 4 s, at most 4,096 bytes: `device:pair {token}` or `device:auth {secret, origin, name?}` | `lan-listener.ts:39, 238, 244-248, 269, 329` | Send it in the `.ready` state handler, before any ping |
| At most 16 MiB per frame from the phone | `lan-listener.ts:41, 117` | A 720-pixel JPEG in base64 is far below it. Set `maximumMessageSize` to 16 MiB for what the phone receives; the default is 0, which means no limit (`ws_options.h:303-319`) |
| No compression | `lan-listener.ts:117` sets none | Nothing. The options class has three properties and three methods (`Network.swiftinterface:72-88`), and none is for compression |
| A WebSocket ping every 30 s; no pong by the next one and the server ends the socket | `bridge.ts:727, 2279-2325` | `autoReplyPing = true`. Without it the phone is dropped within a minute. With it, pings are still delivered to the receive loop, which must skip them (`ws_options.h:265-283`) |
| The phone's own heartbeat every 25 s: `{id, type: "mcp:ping", payload: {ts}}`, with a string `id` and an object `payload`. Answer: `{type: "mcp:pong", ts}`. After the first one, 90 s without another ends the socket | `BridgeClient.kt:829-833, 1143`; `bridge.ts:728, 2692-2711, 2308-2315` | A 25 s timer inside the socket actor, never on the main actor. 2 s while Settings watches the round trip (`FAST_PING_MS`) |
| Android also sends a WebSocket ping every 25 s and fails the socket when no pong returns | `BridgeClient.kt:1268-1270` | Send opcode `.ping` with `setPongHandler` every 25 s; no pong before the next means cancel and dial again |
| Close 1008 "Pairing token rejected"; 1008 "Pairing ended", which means stop for good; 1013 "Try again later" and "Too many browsers attached"; 1011 "Pairing could not be stored" | `lan-listener.ts:222, 278, 299, 387`; `bridge.ts:3192`; `BridgeClient.kt:1156-1166` | Read `closeCode` on a `.close` message, and the reason from its content. Two 1008 closes differ only by reason text. `CloseCode.Defined` has no 1013 (`ws_options.h:86-176`), so how 1013 arrives is unknown (LOW): treat any unknown code as "retry with backoff" and test it |
| Backoff 2, 4, 8, 16, 30 s; "stalled" after 5 tries | `BridgeClient.kt:259, 1146` | Port |
| Text frames of JSON only | `lan-listener.ts:234-242` | Opcode `.text` |

The handshake limits on the server side are 8 waiting sockets, 64 connections and 10 s (`lan-listener.ts:37-45`). Give the phone's dial a 10 s limit too.

### KDBX

**FSB's own vault file, as Android writes it.** Read in `VaultFile.kt:45-88`, `KdbxHeaderCheck.kt:60-104, 348-354` (Repo, HIGH) and in kotpass 0.13.0's `EncoderKt`, `KeyTransform`, `AesKdf`, `DatabaseInnerHeader`, `EncryptionSaltGenerator$ChaCha20` and `ContentBlocks` (Jar, HIGH). The extension writes the same header (`extension/vault/kdbx-engine.js:594-638`, Repo, HIGH).

| Part | Value |
|---|---|
| Version | KDBX 4.0. Signatures `0x9AA2D903`, `0xB54BFB67` |
| Credentials | A random 32-byte key, used as a raw key file with no password. Composite key = SHA-256(key) |
| KDF | AES-KDF, 1 round, 32-byte seed. Each 16-byte half is AES-256-ECB encrypted under the seed, then SHA-256. An own file with more than 1,000 rounds is refused |
| Outer cipher | AES-256-CBC, PKCS7. An own file may also be ChaCha20, which the header check allows |
| Compression | GZip, the full gzip format |
| Outer header fields | 2 cipher id, 3 compression, 4 master seed, 7 encryption IV, 11 KDF parameters (a variant dictionary: `$UUID`, `R`, `S`), 12 public custom data if present, 0 end. Field length is 32-bit in KDBX 4 |
| After the header | SHA-256 of the header, then HMAC-SHA256 of the header |
| Keys | Master key = SHA-256(master seed + transformed key). HMAC base = SHA-512(master seed + transformed key + `0x01`). Block key = SHA-512(block index as 8 bytes + HMAC base) |
| Payload | HMAC block stream over the ciphertext, blocks of 1,048,576 bytes, each with its own HMAC-SHA256, ended by an empty block |
| Inner header | 1 stream id = 3 (ChaCha20), 2 stream key of 64 random bytes, 3 binaries, 0 end |
| Protected values | XOR with ChaCha20, RFC 7539 form. Key = first 32 bytes of SHA-512(stream key), nonce = the next 12 |
| Content | KeePass XML, UTF-8 |
| Fresh on every save | Master seed, IV, KDF seed, inner stream key (`VaultFile.kt:161`) |

**Which framework supplies each primitive** (Mac, HIGH):

| Primitive | Source |
|---|---|
| SHA-256, SHA-512, HMAC-SHA256 | CryptoKit |
| AES-256-ECB (the KDF), AES-256-CBC with PKCS7 (the payload) | CommonCrypto: `kCCAlgorithmAES` with `kCCOptionECBMode`, or with `kCCOptionPKCS7Padding` |
| GZip | zlib, window bits 15 + 16 |
| ChaCha20 as a bare stream | **Own code**, about 100 lines, checked with the RFC 8439 vectors. CryptoKit has only `ChaChaPoly`, whose counter starts at 1, and CommonCrypto has none |
| Random bytes | `SystemRandomNumberGenerator` or `SecRandomCopyBytes` |
| XML read | Foundation `XMLParser`, with our own depth and size limits (the port of Android's `StreamGuard`) |
| XML write | Own serializer. A tab, U+2028 and U+0085 must survive, which the fixtures test (`android/app/src/test/resources/kdbx/README.md:39-46`) |
| Variant dictionary, headers, block stream | Own code over `Data` |

**The plan is wrong on one point: Argon2 is not for other apps' files only.** FSB's own export, the only way a vault leaves a phone, is KDBX 4.0 with AES-256 and **Argon2d**: 64 MiB, 2 lanes, 2 to 100 iterations, version `0x13`, a 32-byte salt (Repo, HIGH: `VaultExport.kt:66-78, 157-163`; `kdbx-engine.js:124-131`; `kdbx/README.md:93-98`). The own file cannot move between phones as it is, because its key is wrapped by a hardware key that never leaves the phone. So Phase 8's exit check, "the Android vault file opens on iPhone and back", needs Argon2d to read Android's export and to write one that matches FSB's. No Apple framework has Argon2 or BLAKE2 (Mac, HIGH: no match in CommonCrypto's headers or in `CryptoKit.swiftinterface`).

What each kind of file adds:

| File | Adds to the codec |
|---|---|
| FSB's own vault file | The table above |
| FSB's export, from Android or the extension | Argon2d, with BLAKE2b inside it. Password credentials: composite key = SHA-256(SHA-256(password)) |
| Files from other apps, as Android imports them | Argon2id; ChaCha20 as the outer cipher; KDBX 3.1 (Salsa20 inner stream, SHA-256 hashed blocks, stream start bytes); key files (XML 1.0 and 2.0, 32 raw bytes, 64 hex characters); KDBX 4.1 fields. Twofish is refused by name, as on Android (`KdbxHeaderCheck.kt:325`) |

The import limits to port: 25 MiB file, Argon2 at most 1 GiB, 100 iterations and 16 lanes, AES-KDF at most 1,000,000,000 rounds (`KdbxHeaderCheck.kt:51-58`). Android caps Argon2 memory by half the Java heap. The iPhone twin is `os_proc_available_memory()` (Mac, HIGH that it exists: `os/proc.h:87`; Reasoned for the fit).

Tests: the fixtures already in `android/app/src/test/resources/kdbx/` cover Argon2d, Argon2id, ChaCha20, KDBX 3.1, 4.0 and 4.1 and key files. One is missing: an own-format file with a known 32-byte key. Add one written by a Kotlin test, read it in Swift, and do the reverse.

### Keychain

| Item | Class | Access | Why | Confidence |
|---|---|---|---|---|
| Vault key, 32 bytes | Generic password, never synchronised | `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly` | Readable only while unlocked, never restored to another phone, absent on a phone with no passcode, and deleted when the passcode is removed. That is Android's rule set: the key exists only with a secure screen lock, and Android 12 to 14 delete it with the lock (`VaultKeyWrap.kt:29-31, 63-64, 186-189`). The "key lost" recovery flow then ports unchanged | HIGH, Mac for what the class does (`SecItem.h`, the comment on this constant); Reasoned for the match |
| Pairing secret, device id, dial address, fingerprint, `.local` name | Generic password, never synchronised | `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` | **Not when-unlocked.** The runner must dial again while the phone is locked, after a Wi-Fi change for example, and a when-unlocked item cannot be read then. Android keeps these in a plain private file (`TokenStore.kt:15-22`), so this is still stronger | HIGH, Mac for the classes; Reasoned for the need |
| OpenRouter key | Generic password, never synchronised | `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` | Read once when a voice task starts, with the phone in hand | Reasoned, MEDIUM |

The brief named when-unlocked-this-device-only for the vault key. It works. The passcode-set class is the closer twin, for the reasons in the table. On a phone with no passcode a when-unlocked item is readable at any time, which is the case Android refuses.

**Access groups.** Both targets list one shared group first in `keychain-access-groups`, written as `$(AppIdentifierPrefix)$(FSB_BUNDLE_PREFIX).phone.shared` in the entitlements files. Code never names it: "the first item in this list is the default access group", so a `SecItemAdd` with no `kSecAttrAccessGroup` lands in the shared group in both processes (HIGH, Mac: `SecItem.h:201-217`). That keeps group ids out of the code, as `ios/AGENTS.md` requires. The App Group id is `group.$(FSB_BUNDLE_PREFIX).phone` in the entitlements, and reaches the code through an `FSBAppGroup` key in each `Info.plist`: a build setting for the app, the post-build edit for the runner. If S12 fails, none of this is used and the runner owns all state.

**Is Secure Enclave wrapping the equivalent of Android's key? Close, and not needed.**

- What makes Android's key "hardware-backed and usable only while unlocked" is already true of a Keychain item in the classes above: its data is sealed by a key tied to this device and the passcode, and iOS withholds it while the phone is locked. The header says only "Item data can only be accessed while the device is unlocked" (Mac, HIGH). The mechanism behind it is from Apple's security guide (Memory, MEDIUM).
- A Secure Enclave key is the closer structural twin, since the key itself never leaves hardware. The SDK offers it as `SecureEnclave.P256` and `kSecAttrTokenIDSecureEnclave` (Mac, HIGH). It is P-256 only, not AES, so wrapping the vault key means ECDH or ECIES, not AES-GCM as on Android.
- It costs a second code path, because `SecureEnclave.isAvailable` is false in the simulator (Memory, MEDIUM) and nothing of it runs in `swift test` on a Mac. Whether two processes of one team can both use one enclave key was not checked (LOW).
- Recommendation: the Keychain item alone for the first release. Record enclave wrapping as later hardening, not as parity work.

The Vault tab is guarded by `LAContext.evaluatePolicy(.deviceOwnerAuthentication)`, not by access control on the item. The runner must read the key with no prompt, because logins fill with no prompt on Android.

### Speech

**To stay identical: the same cloud calls, through `URLSession`.** Read in `voice/Transcription.kt`, `autopilot/FsbTrial.kt` and `autopilot/OpenRouterChat.kt` (Repo, HIGH).

| Call | Android does | iPhone |
|---|---|---|
| Speech with the owner's key | `POST https://openrouter.ai/api/v1/audio/transcriptions`, multipart: `file` = `speech.wav` (`audio/wav`), `model`, `response_format` (`verbose_json` for Whisper), and for Whisper `temperature = 0` and a `provider` order. Headers `Authorization: Bearer`, `x-session-id` | The same request. The multipart body is built by hand |
| Speech on the free trial | `POST https://full-selfbrowsing.com/api/trial/v1/audio/transcriptions`, the WAV as the body, header `X-FSB-Response-Format` | The same |
| Chat | `POST https://openrouter.ai/api/v1/chat/completions`, not streamed with a key, streamed on the trial | The same. The trial's stream is read line by line |
| Clip | 16 kHz, mono, 16-bit PCM in a 44-byte WAV header (`Transcription.kt:166-179`) | `AVAudioEngine` tap, converted to 16 kHz mono, and the same header written by a port of `wav()` |
| Partial words | The clip so far is sent again every 700 ms; 8 s and 20 s time limits | Port |

The silence rules (`SpeechText.kt`) read Whisper's own `no_speech_prob` and `avg_logprob`, so they port only if the same model answers. That is the main reason to keep the cloud call.

**What the SDK offers on the phone, as a later option.** `SpeechAnalyzer` (an actor), `SpeechTranscriber` with `.volatileResults` and `.fastResults`, `DictationTranscriber`, `SpeechDetector` and `AssetInventory` are all in the SDK from iOS 26 (Mac, HIGH: `Speech.swiftinterface:31-33, 226-228, 265-267, 344-346, 378-380`). They would give partial words natively, with no key and no network. Against them: the languages are whatever `SpeechTranscriber.supportedLocales` returns at run time, which may not cover FSB's 14; models download through `AssetInventory`; and the silence rules would need a second form. Not for the first release. The older `SFSpeechRecognizer` is not a candidate.

Where the microphone may run when FSB is not in front is open (Plan: contested), and belongs to Phase 11's research. `AudioRecordingIntent` is in the SDK from iOS 18.0 (Mac, HIGH: `AppIntents.swiftinterface:16932-16933`).

### Tests and CI

**Swift Testing for `FSBPhoneCore` and `FSBKdbx`; XCTest only where XCTest is required.**

- Swift Testing ships in Xcode 27.3 for macOS, iPhoneOS and the simulator (Mac, HIGH). Its parameterised tests fit shared JSON vectors: one test function, one reported case per vector (Memory, MEDIUM for the fit).
- XCTest stays for the runner's never-ending test, since the runner is an XCTest bundle and the pattern is `@MainActor func testRun() async throws` (Plan), and for the simulator UI suite. Xcode 27.3 does have a Swift Testing template for UI tests (Mac, HIGH), but nothing is known about a test that never returns under it.
- `swift test` runs both kinds in one command (Memory, MEDIUM).

**Reading files from elsewhere in the repository.** Kotlin gets a system property: `android/app/build.gradle.kts:74-75` sets `fsb.repo.root` to the repository root, and 100 test files read it (Repo, HIGH). The Swift twin is one helper in the test target:

1. the environment variable `FSB_REPO_ROOT`, when set;
2. otherwise walk up from `#filePath` to the first folder that holds both `mcp/src` and `android/app`.

`#filePath` is the test file's absolute path on the machine that compiled it, so this holds wherever tests run on the machine that built them: `swift test` on a Mac and on the hosted runner. It does not hold on a phone, so nothing that runs on a device may read the repository. SwiftPM resources cannot reach outside a target's own folder (Memory, MEDIUM), so the vectors are read by path, not bundled. Server pins read `mcp/src` the same way.

**The hosted runner.** From the image's own page, version 20261216.0451.1 (Web, MEDIUM: one fetch, summarised by a model).

| Fact | Value | Consequence |
|---|---|---|
| Label | `xcode-27`, arm64, macOS 27.0.1 | |
| Xcode 27.3 | Build 27C47, the build on this Mac, at `/Applications/Xcode_27.3_Release_Candidate.app` | **It is not the default.** The default is Xcode 27.1. The job must select 27.3 and then assert that `xcodebuild -version` prints `27C47`. The path will change when the image renames it, so find it by pattern |
| Simulator runtimes | iOS 27.0, 27.1, 27.2 | Run the simulator suite on iOS 27.2. This Mac lists iOS 27.3 (`xcrun simctl list runtimes`), so local and hosted differ by a point release |
| iOS 26 runtimes | None listed | **This corrects the plan**, which says hosted simulators exist for 26 and 27. The 26.0 floor is checked by compiling only. "Supported" already means checked on a real phone |
| Node.js | 24.24.0 | Enough for the `ios` scripts. Write them for Node 20 anyway, so the root test chain can call them |
| Also there | xcbeautify 3.2.1, Homebrew | Not required |

What the one job runs: `swift test` for the package; `xcodebuild build-for-testing` for a generic iOS device with `CODE_SIGNING_ALLOWED=NO`, which proves the runner compiles for a phone; a small simulator suite; and the strings script in `--check` mode.

### Trigger patterns

Android compiles the agent's `regex` condition, up to 256 characters, with RE2/J (`trigger/TriggerCondition.kt:83-88`, Repo, HIGH). RE2 runs in linear time and has no backreferences or lookaround. The SDK's engines, `NSRegularExpression` and Swift's `Regex`, backtrack and accept both (Memory, MEDIUM). So the same pattern could be accepted on one phone and refused on the other, and a hostile pattern could stall the runner.

Recommendation, to settle in Phase 10's research: `NSRegularExpression`, which is in Foundation, behind our own type that refuses before compiling what RE2 refuses, stops a match at a deadline through the progress callback of `enumerateMatches`, and is pinned by a shared vector file of patterns that both phones must accept, refuse and match alike. (Reasoned, LOW to MEDIUM.)

## Supporting Libraries

None. What a library would do is our own code:

| Need | Own code | Size | Checked by |
|---|---|---|---|
| Bare ChaCha20 | RFC 8439 block function and counter | About 100 lines | RFC 8439 vectors |
| KDBX container | Headers, variant dictionary, HMAC block stream, inner header, XML | The bulk of Phase 8 | The fixtures, and an own-format file exchanged with Kotlin |
| Salsa20, for KDBX 3.1 imports | Core and stream | About 60 lines | The two 3.1 fixtures |
| Card text parser | Port of `CardReader.kt` | | Shared vectors |
| WAV header, multipart body, event-stream reader | Small ports | | Unit tests |
| Strings converter | Node script, `strings.xml` to `.xcstrings`, with `--check` | | `xcstringstool compile`, and a language test like Android's `LanguagesTest` |

## Development Tools

| Tool | Purpose | Notes |
|---|---|---|
| `xcodebuild` | Build, `build-for-testing`, simulator tests | `-allowProvisioningUpdates` for the owner's signed build |
| `swift test` | The packages, on a Mac | No phone and no simulator |
| `codesign`, `plutil` | Finish and sign the runner | In `ios/scripts/` |
| `xcrun devicectl` (699.4 on this Mac) | Install and launch on the phone | It cannot tap or type (Plan). No iPhone was known to it when the plan was written |
| `xcrun xcstringstool` | Validate the String Catalog | |
| `xcrun simctl` | Simulators | A simulator pass is not device evidence |
| Node | The `ios/scripts/*.mjs` | Node 20-compatible code |

Two things seen on this Mac today that Phase 1 should check before its first signed build:

- `security find-identity -v -p codesigning` printed "0 valid identities found" in this shell. The plan's appendix recorded one identity. It may only be this shell's view of the keychain (LOW).
- `xcrun simctl list runtimes` lists iOS 27.3 (24C64). The plan's appendix recorded no runtime.

## Installation

Nothing is installed from a package manager. These are the commands as designed. Only the first two were run.

```bash
# Toolchain (run today: Xcode 27.3, build 27C47; Swift 6.4.4)
xcodebuild -version
xcrun swift --version

# Core logic and the codec, on a Mac
swift test --package-path ios/Packages/FSBPhoneCore

# Compile check for a phone, no signing (CI)
xcodebuild build-for-testing -project ios/FSB.xcodeproj -scheme FSBRunner \
  -destination 'generic/platform=iOS' -derivedDataPath ios/build CODE_SIGNING_ALLOWED=NO

# Simulator suite (CI: iOS 27.2 on the hosted image)
xcodebuild test -project ios/FSB.xcodeproj -scheme FSBSimulatorTests \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.2'

# Strings
node ios/scripts/strings-to-catalog.mjs --check
```

## Alternatives Considered

| Recommended | Alternative | When the alternative is right |
|---|---|---|
| `NWConnection` + `NWProtocolWebSocket` (iOS 13) | `NetworkConnection<WebSocket>` with `TLS().certificateValidator`, new in iOS 26 (Mac, HIGH: `Network.swiftinterface:1401-1409, 1637-1651, 1928-1940`) | It is also Network.framework, it is async, and it has `ping()` and `close(code:reason:)`. Take it in Phase 3 only if the callback form fights Swift 6 isolation. Every pinning example and field report is for the older form, so start there |
| `URLSession` for OpenRouter | The pinned `NWConnection` stack | Never. Those hosts use public certificates |
| Keychain item for the vault key | Secure Enclave P-256 wrap | Later hardening, if the owner wants the key bound to hardware by structure and not only by class |
| Entitlements through `CODE_SIGN_ENTITLEMENTS` | Writing entitlements after the build | Only for people who sign for themselves, whose team prefix differs |
| Info.plist edit and one more signature | `XCTRUNNER_PATH` to an edited template | If Phase 3 shows it works; it saves the second signature |
| Vendored reference Argon2 in C | A Swift port of kotpass's Argon2, or our own from RFC 9106 | See the approval list. Our own needs no approval and costs a few days |
| Swift Testing | XCTest everywhere | If Phase 3 finds a tool that cannot report Swift Testing results |
| Cloud Whisper | `SpeechAnalyzer` on the phone | A later release, for use with no network or no key |
| `NSRegularExpression` behind a guard | Our own linear-time matcher for RE2's syntax | If Phase 10 finds the two phones cannot be kept alike with a guard |
| `FSBAutomation` as a package | Its sources in the `FSBRunner` target | If Xcode will not build a package that imports XCUIAutomation |
| Project format 77 | A classic project file | Never needed on Xcode 27 |

## What NOT to Use

| Avoid | Why | Use instead |
|---|---|---|
| App Store, TestFlight, ad hoc or enterprise builds | A UI-test runner must be development-signed | Development signing, sideload |
| The owner's team for other people's phones | Licence terms and the 100-phone cap | Each person's own Apple ID |
| A listener on the network in the runner | The runner dials out only | The outgoing socket |
| `URLSession` for the pinned socket | It cannot accept a self-signed leaf by hash in the way the plan needs | `NWConnection` with a verify block |
| `SecTrustEvaluateWithError` in the verify block | A self-signed leaf fails it | Compare the SHA-256 of the leaf |
| A subprotocol on the socket | The phone offers none; the listener has no handler for one | Leave it unset |
| `kSecAttrAccessibleWhenUnlocked...` for the pairing secret | The runner cannot dial again on a locked phone | `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` |
| The classes without `ThisDeviceOnly`, or a synchronised item | The secret would travel in backups or iCloud | The `ThisDeviceOnly` classes |
| `kSecAttrAccessGroup` or an App Group id in code | Signing tools rewrite them | The default group; a key in `Info.plist` |
| `MainActor` default isolation in the runner or in either package | XCUITest calls block the main actor for seconds, and pings must not wait | `nonisolated`, and `@MainActor` only where XCUITest is called |
| `sed` on the runner's `Info.plist` | It is a binary plist | `plutil` |
| Apple's `XCTRunner.app` checked into the repository | It is Apple's code | Copy it from the local Xcode at build time |
| CryptoKit's `ChaChaPoly` for KDBX | Its counter starts at 1 and it adds a tag | Our own ChaCha20 |
| The Compression framework for KDBX | Its zlib mode is raw deflate, with no gzip header or checksum | zlib with window bits 15 + 16 |
| `JSONEncoder` defaults where text is compared | `/` becomes `\/` | `.withoutEscapingSlashes` |
| KeePassKit, KDBXKit or another Swift KDBX library | One maintainer or GPL (Plan) | The own codec |
| WebDriverAgent, Appium, Maestro as a dependency | A second engine and a second protocol | Our runner on XCUIAutomation |
| A JavaScript runtime for the voice loop | A second runtime in the runner | The Swift port |
| XcodeGen, Tuist | Needs approval and hides the project | The checked-in project |
| An MCP SDK on the phone | The phone is not an MCP peer | The `{id, type, payload}` envelope |
| `SFSpeechRecognizer` | The older recogniser; it is neither identical to Android nor the current API | Cloud Whisper now, `SpeechAnalyzer` later |
| Swift's `Regex` or `NSRegularExpression` unguarded on an agent's pattern | Backtracking, and a wider syntax than RE2 | The guarded type |
| Beta or release-candidate tools as a pin | | Xcode 27.3, build 27C47, by build number |

## Stack Patterns by Variant

**If the runner can be signed with the groups (S12 passes):**
- An App Group folder for files, the shared Keychain group for secrets, Darwin notifications as the change signal (`CFNotificationCenterGetDarwinNotifyCenter` and `notify.h` are in the SDK: Mac, HIGH).

**If it cannot:**
- The runner owns all state. The app talks to it over loopback, with `acceptLocalOnly` on the listener. No entitlements file on the UI-test target.

**If the public XCUITest calls meet the read bar (S4):**
- Public calls only. The private fast path stays behind the seam, unbuilt.

**If the phone's own XCTest frameworks must be used (iCTRL's technique):**
- Try `SKIP_COPYING_TEST_FRAMEWORKS` before a delete step.

**In the simulator:**
- No Secure Enclave, no `DataScannerViewController`, no Local Network enforcement, no hardware buttons. The pairing code comes from the Mac at launch, as it does on a phone until Phase 7.

**For people who sign for themselves:**
- `Local.xcconfig` with their team and bundle prefix, the unsigned build, and the signing script.

## Version Compatibility

| This | Goes with | Notes |
|---|---|---|
| Xcode 27.3 (27C47) | Swift 6.4.4, iOS SDK 27.3 | This Mac runs macOS 27.2.1; the hosted image runs macOS 27.0.1 |
| `swift-tools-version: 6.2` | `.iOS(.v26)`, `.macOS(.v26)`, `.defaultIsolation` | 6.4 would add `.v27`, which nothing here needs |
| Deployment target 26.0 | `SpeechAnalyzer` and `NetworkConnection` (26.0), `RecognizeTextRequest` (18.0), `AudioRecordingIntent` (18.0), `XCUIApplication.open(_:)` (16.4), `DataScannerViewController` (16.0), `PHAccessLevel` (14), `NWProtocolWebSocket` and CryptoKit (13.0) | One availability question in our code: the microphone tap. Its older call is deprecated from 27.0 and its replacement is 27.0 only (`AVAudioNode.h:117, 160`) |
| Xcode's runner template | Built with the 27.2 SDK; `MinimumOSVersion` 17.0 | The built runner may keep 17.0 whatever the target says (Reasoned, LOW). The post-build edit can set 26.0 |
| `XCUIAutomation.framework` 27.3 in Xcode | The phone's own copy on iOS 27.x | Which copy the runner binds to is Phase 1's question |
| Hosted image 20261216 | Xcode 27.0 to 27.3; simulators iOS 27.0 to 27.2 | No iOS 26 simulator; 27.3 is not the default Xcode |
| zlib 1.2.12 | iPhoneOS and macOS SDKs | |
| kotpass 0.13.0 on Android | The own codec | Both must open the other's own-format file and export |
| `ws` on the server | `NWProtocolWebSocket` | Untested together. The interop check is the proof |

## Needs the owner's approval

1. **Argon2, by the start of Phase 8.** Without it no FSB export can be read or written, so the vault cannot move between phones. Three ways:
   - vendor the reference C from `phc-winner-argon2`, CC0 or Apache-2.0 (Plan for the licence). Recommended: it is the reference, and it is fast;
   - port kotpass's `Argon2Engine` and `Blake2bDigest` to Swift. MIT, and it is the code the Android app already runs (Jar);
   - write it from RFC 9106 with no outside code. This needs no approval and costs a few days. It is the fallback if the answer is no.
2. **Any copy of iCTRL's source** (Apache-2.0). Techniques only until then.
3. **The two Poppins font files** (100 and 900, OFL) for the wordmark, the same two the Android app carries.
4. **Phase 13's tools** for mounting the disk image on the phone. iCTRL uses a 215 MB Rust library, another app and a third-party mirror of Apple's files (Plan). Any of them is outside code.
5. **RE2 itself**, only if Phase 10 finds the guarded matcher cannot keep the phones alike. Not recommended.

Not approvals, but the owner's to decide: the two bundle identifiers proposed above, and whether to publish an unsigned build (already in the plan).

## What this research changes in the plan

1. Argon2 is on the vault phase's critical path, not an import extra.
2. The runner's entitlements can be set before the build; only its `Info.plist` needs the edit.
3. The Wi-Fi listener does not read `Origin`. Send it for parity.
4. `autoReplyPing` must be on, or the server drops the phone within a minute.
5. The pairing secret needs the after-first-unlock class; the vault key fits the passcode-set class best.
6. The hosted image has no iOS 26 simulator, and Xcode 27.3 is not its default.
7. Android's RE2/J has no counterpart in the SDK.
8. The codec is its own target, so "Foundation only" stays checkable.
9. `SWIFT_VERSION` is `5.0` in a new project; set `6.0` by hand, and set the two concurrency features explicitly on the runner.
10. iOS 26 added a second, async WebSocket API in Network.framework.
11. The microphone tap call the plan would reach for is deprecated from iOS 27.0, and its replacement does not exist on iOS 26.

## Open questions

- Does Xcode build a package target that imports XCUIAutomation? (Phase 3)
- Does the runner take the UI-test target's entitlements, and do the App Group and Keychain group work in it? (Phase 1, S12)
- How does `NWProtocolWebSocket` report close 1013, and is the close reason in the message content? (Phase 3 interop check)
- Does Network.framework send an `Origin` header of its own? (Phase 3)
- Does `SWIFT_APPROACHABLE_CONCURRENCY` act in Swift 6 mode? Avoided by setting the two features directly.
- Does a never-returning test behave the same under the settings above? (Phase 1)
- Does this Mac have a usable signing identity? (Phase 1)
- Do the phone's 14 languages all exist in `SpeechTranscriber.supportedLocales`? Only matters for the later option.

## Sources

Read on this Mac (HIGH):

- `xcodebuild -version`, `xcodebuild -showsdks`, `xcrun swift --version`, `sw_vers`, `xcrun simctl list runtimes`, `xcrun devicectl --version`
- `Xcode.app/.../iPhoneOS.platform/Developer/Library/Xcode/Agents/XCTRunner.app`: `Info.plist`, `RunnerEntitlements.plist`
- Xcode's build specifications in `SWBBuildService.bundle`: `Swift.xcspec`, `ProductTypes.xcspec`, `DarwinProductTypes.xcspec`, `CoreBuildSystem.xcspec`; strings of `SWBCore` and `SWBTaskConstruction`
- Xcode's project templates: `Base_ProjectSettings`, `App Base`, `UI Test Bundle Base` (with its XCTest and Swift Testing sources), `SwiftUI Document App Base`
- iPhoneOS 27.3 SDK: `Network.swiftinterface`, `ws_options.h`, `SecProtocolOptions.h`, `SecProtocolMetadata.h`, `SecProtocolTypes.h`, `SecItem.h`, `SecAccessControl.h`, `SecTrust.h`, `SecCertificate.h`, `CryptoKit.swiftinterface`, `CommonCrypto/*.h`, `zlib.h`, `Speech.swiftinterface`, `Vision.swiftinterface`, `VisionKit.swiftinterface`, `AppIntents.swiftinterface`, `PHPhotoLibrary.h`, `AVAssetWriter.h`, `AVVideoSettings.h`, `AVAudioNode.h`, `UNNotificationAction.h`, `LAContext.h`, `os/proc.h`
- Platform frameworks: `XCUIAutomation.framework` (headers, module map, `Info.plist`), `Testing.framework`, `XCTest.framework`
- `PackageDescription.swiftinterface` in the toolchain
- A four-line Swift script run on the Mac, for `JSONEncoder`'s slash escaping

Read in this repository (HIGH):

- `mcp/src/lan-listener.ts`, `mcp/src/bridge.ts`, `mcp/src/phone/device-session.ts`, `mcp/src/phone/pair-qr.ts`, `mcp/src/tools/screenshots.ts`
- `android/app/src/main/java/com/fullselfbrowsing/phone/bridge/` (`BridgeClient.kt`, `PinnedTls.kt`, `TokenStore.kt`, `PairingPayload.kt`, `Envelope.kt`)
- `.../vault/` (`KdbxHeaderCheck.kt`, `VaultFile.kt`, `VaultKeyWrap.kt`, `VaultExport.kt`), `.../voice/Transcription.kt`, `.../autopilot/` (`FsbTrial.kt`, `OpenRouterChat.kt`, `OpenRouterApi.kt`), `.../trigger/TriggerCondition.kt`
- `android/app/build.gradle.kts`, `android/app/src/test/resources/kdbx/README.md`, `android/app/src/main/res/values*/`
- `extension/vault/kdbx-engine.js`
- `safari/FSB/FSB.xcodeproj/project.pbxproj`, `.github/workflows/`
- kotpass 0.13.0, bytecode read with `javap` from `~/.gradle/caches`

Web (MEDIUM unless said; each was one fetch, summarised by a model):

- [actions/runner-images README](https://raw.githubusercontent.com/actions/runner-images/main/README.md): the `xcode-27` label
- [xcode-27 image contents](https://raw.githubusercontent.com/actions/runner-images/main/images/macos/xcode-27-arm64-Readme.md): Xcode builds, the default Xcode, simulator runtimes, Node
- [swift-build, ProductTypes.swift](https://raw.githubusercontent.com/swiftlang/swift-build/main/Sources/SWBCore/SpecImplementations/ProductTypes.swift): where the runner's entitlements come from
- [swift-build, XCTestProductTypeTaskProducer.swift](https://raw.githubusercontent.com/swiftlang/swift-build/main/Sources/SWBTaskConstruction/TaskProducers/OtherTaskProducers/XCTestProductTypeTaskProducer.swift): how the runner is copied, its `Info.plist` expanded, and signed
- [SwiftPM, PackagePIFProjectBuilder+Modules.swift](https://raw.githubusercontent.com/swiftlang/swift-package-manager/main/Sources/SwiftBuildSupport/PackagePIFProjectBuilder+Modules.swift): no mention of testing search paths found (LOW; "not found" in one file is not "does not exist")
- [rules_apple pull request 3093](https://github.com/bazelbuild/rules_apple/pull/3093): the `.xctrunner` suffix (LOW, secondary)
- [simpool pull request 35](https://github.com/bitomule/simpool/pull/35): the runner template's `Info.plist` is binary (confirmed on this Mac)

Carried from `sources/architecture.md` and not checked again: everything about behaviour on a phone, iCTRL, Apple's licence terms, the Swift KDBX libraries, the Argon2 licence, and the CI cost.

---

*Stack research for: FSB for iPhone, an on-phone XCUITest runner and a SwiftUI app as the second phone kind*
*Researched: 2026-12-28*
