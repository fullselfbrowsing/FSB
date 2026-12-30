# Design snapshot

Source: read-only files from `fullselfbrowsing/FSB` at `ca78f6fba74782114304987cebe52c1cae3b08fd` (PR #173, branch `while-we-were-here`).

Fetched:

- `DESIGN.md`
- `design-system/tokens/product-surface.css`
- `design-system/tokens/overlay.css`
- `design-system/tokens/typography.css`
- `design-system/tokens/spacing.css`
- `design-system/tokens/effects.css`
- `design-system/tokens/fonts.css`
- decisions 0002, 0003, 0008, 0011, 0012, 0014, 0015, and 0018
- Poppins 100 and 900 from `extension/assets/onboarding/fonts/`, plus the upstream license note

The phone does not load Google Fonts. `fonts.css` still records the specimen `@import`. The app vendors the two wordmark weights and uses the system sans for body text. Space Mono is not bundled.

Product accent is `#ff6b35`. Overlay accent is `#ff8c00`. They are not swapped.

The Android launcher foreground and Google Play listing icon use the version-free mark from `mcp/assets/fsb-mcp-icon.png` in Full Self Browsing at `1a9abc52d`. The adaptive foreground preserves the white lettering on transparency. The listing export fills the corners with black and carries an sRGB profile. The notification glyph follows the drawn B used in the FSB wordmark.

The README logo, `docs/assets/fsb-logo-light.svg` and `docs/assets/fsb-logo-dark.svg`, is a read-only copy of `docs/assets/` in Full Self Browsing at `1a9abc52d`.

## Showcase brand fold

The phone's launch splash copies the showcase's Home logo, where "Full Self-Browsing" folds into the FSB mark. These files are read-only copies from Full Self Browsing at `1a9abc52db57d1365b9d6318aa908f20d24afc82` (`main` on 2026-12-10), byte for byte:

- `showcase/brand-fold.component.scss`, from `showcase/angular/src/app/layout/brand-fold/`. It holds every timing and curve of the fold. `BrandFoldParityTest` fails if the phone's `BrandFold.TRACKS` drifts from it.
- `showcase/brand-fold.component.html` and `showcase/brand-fold.component.ts`, from the same folder. They hold the words, the split mark and the drawn B's path.
- `showcase/fsb-wordmark.css`, from `showcase/angular/src/styles/`. It holds the mark's geometry: thin F, heavy S, and a B 0.74em tall.
- `decisions/0023-home-brand-fold-and-agents-merge.md`, from `design-system/decisions/`. It records the fold and its one motion exception, the S's overshoot.

The splash keeps every per-part timing and curve. It is not a copy of the site's clock. The site holds the whole name for 2.2 s before the fold. The splash fades the name in over 250 ms, holds it until 1.2 s, folds by 1.86 s, holds the mark, and fades out by 2.5 s.

## Vault icon

The control panel's Vault tab, and the box on the vault's status card, use the vault glyph FSB's own vault section shows (`fa-vault`).

- Source: the npm package `@fortawesome/fontawesome-free` 6.6.0, file `svgs/solid/vault.svg`, code point U+E2C5.
- Licence: Font Awesome Free. Its icons are under CC BY 4.0, by Fonticons, Inc. The licence file is copied byte for byte to `icons/fontawesome-LICENSE.txt`, and the README credits the icon.
- SHA-256 of the SVG: `cb94e16cffaa5056f3ade1a72896735713bc7c6912e70773fabb6a8a480f1188`.
- Edits: its one path is copied unchanged into the VectorDrawable `android/app/src/main/res/drawable/ic_vault.xml`, with the SVG's 576 by 512 viewBox as the viewport. The fill is set to white, and the size to 18 by 16 dp. The navigation bar tints it like the other tab icons, which are stroked rather than filled.

## Licence texts in the app

The texts the app shows under Settings, Open-source licences, from `android/app/src/main/assets/licenses/`. Fetched on 2026-12-16, from GitHub with `gh api` and from the Gradle cache.

- `apache-2.0.txt`: the Apache License 2.0. From `keemobile/kotpass` at tag `0.13.0`, `kotpass/src/main/java/org/apache/commons/lang3/LICENSE.txt`, byte for byte. SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`.
- `commons-lang-NOTICE.txt`: Apache Commons Lang's NOTICE, under the Apache License 2.0. From `keemobile/kotpass` at tag `0.13.0`, `kotpass/src/main/java/org/apache/commons/lang3/NOTICE.txt`, byte for byte. SHA-256 `73c3dd73ad54910699e4e364345798d083a9126b9799663d4bdce8d7468b7f66`.
- `kotlin-xml-builder-LICENSE.txt`: the Apache License 2.0, as Kotlin Xml Builder ships it. From `keemobile/kotpass` at tag `0.13.0`, `kotpass/src/main/kotlin/org/redundent/kotlin/xml/LICENSE.txt`, byte for byte. It differs from `apache-2.0.txt` only in a leading blank line and in the appendix's placeholder brackets, `{}` rather than `[]`, so it is kept as its own file. SHA-256 `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1`.
- `mit-kotpass.txt`: the MIT License, "Copyright (c) 2021 Denis T.". From `keemobile/kotpass` at tag `0.13.0`, `LICENSE.txt` at the repository root, byte for byte. SHA-256 `67d2dd2de476750a80d5f86d03a1f98195c59cc4e033f69f4cd8f79d5a59fb1e`.
- `bouncycastle.txt`: the Bouncy Castle Licence. From `keemobile/kotpass` at tag `0.13.0`, the licence comment at the top of `kotpass/src/main/kotlin/app/keemobile/kotpass/cryptography/engines/Argon2Engine.kt` (lines 2 to 20). The comment markers and the `<p>` paragraph tags are removed, and the words are unchanged. SHA-256 `176580c5c17bc7430aef245da0aba30825265150c87b8fe786da46f0c27a809b`.
- `go-re2j.txt`: the Go licence, BSD-3-Clause style, that RE2/J carries. From `google/re2j` at tag `re2j-1.9`, `LICENSE`, byte for byte. SHA-256 `26a6133577cc8e48d7c002ac4d4a554786e7c0e1732e10f2db205e5e494c411b`.
- `mlkit-third-party-licenses.txt`: ML Kit's own notices for the 198 libraries its text recogniser includes. The entry `third_party_licenses.txt` of `text-recognition-16.0.1.aar` (`com.google.mlkit:text-recognition:16.0.1`) in the Gradle cache, byte for byte, 2,382,265 bytes, taken on 2026-12-21. It replaced the barcode scanner's file (`barcode-scanning-17.3.0.aar`, 98 libraries, taken on 2026-12-16): each of those 98 notices is in it with the same text. SHA-256 `b7d81734e6144858be69ba7538c0f4fcb9cc6a904437af90d6186abfe2a9627c`.
- `ofl-1.1-poppins.txt`: the SIL Open Font License 1.1. A byte copy of the vendored `fonts/poppins-license.txt`. SHA-256 `6be04893d770899a015649c7aa3b582f871b272f8747a92b78b17c3e5c8b2573`.
- `mpl-2.0.txt`: the Mozilla Public License 2.0, under which the Public Suffix List is published. OkHttp 5.5.1 ships that list as `assets/PublicSuffixDatabase.list` (132,737 bytes) in `okhttp-android-5.5.1.aar` (`com.squareup.okhttp3:okhttp:5.5.1` on Android), and neither that AAR nor its `classes.jar` carries a licence text, so the text comes from the list's own repository: `publicsuffix/list` at commit `19e7f321a5e762802c0604e4f0051acbebd04cbe` (`main` on 2026-12-16), `LICENSE`, byte for byte, 16,727 bytes, git blob `ee6256cdb62a765749a71aae3abea32884301cd1`. Fetched with `gh api` on 2026-12-16 (review B-WR-04). SHA-256 `66a3107d5ad6a058aab753eaac2047ccb2ed0e39465dd0fe5844da3e300d5172`.
- `litert-LICENSE.txt`: LiteRT's own licence, the Apache License 2.0 with the notice of Caffe's authors after it. The entry `LICENSE` of `litert-1.4.2.aar` (`com.google.ai.edge.litert:litert:1.4.2`) in the Gradle cache, byte for byte, taken on 2026-12-30. SHA-256 `71c6915d04265772a0339bed47276942c678b45cc01534210ebe6984fd1aec65`.
- `mit-farmhash.txt`: the MIT License of FarmHash, "Copyright (c) 2014 Google, Inc.", which is inside LiteRT and not among ML Kit's notices. From `google/farmhash` at commit `9d99331eb762e9ee22fd97d15a594525ad98310a`, `COPYING`, without its comment markers, taken on 2026-12-30. SHA-256 `e009411d3071b17aa584b365a279a97530eaa3d5c14976893d7a853d8409b2e8`.
- `mit-redimnet.txt`: the MIT License of ReDimNet's sound front end, "Copyright (c) 2024 ID R&D, Inc.", after which the voice lock's `LogMel.kt` is written. From `PalabraAI/redimnet2` at commit `c5bbe0b76e37df698c403f8844e41304ceab6307`, the comment at the top of `redimnet2/layers/features_tf.py`, without its comment markers, taken on 2026-12-30. SHA-256 `b35524e3435a35f74bfdf7461fee91ec92c6739b849d1c9167189d747f2446da`.

`LicencesTest` checks the list in `OpenSourceLicences.kt` against the `implementation` lines of `android/app/build.gradle.kts`, checks each hash above against its file, and checks that every file in that folder is named in the list and here. It also lists the data files inside the dependency jars on the unit tests' classpath and fails on one it has not seen, so a new one gets its licence checked. A file in an AAR's `assets/`, as the Public Suffix List is, is not on that classpath: AGP gives unit tests each AAR's `classes.jar` only, so the OkHttp entry is pinned to name the list instead.

## Phone app design

`phone/` holds the owner's design for the whole phone app, handed over on 2026-12-21 as `FSB for Android design.zip`. It is the visual source for the app's screens since Phase 11.

- `phone/html/`: one page per screen, dark as `<Name>.html` and light as `<Name>Light.html`, with every size, colour and word inline. 1 px is 1 dp on a 384 x 832 dp screen.
- `phone/screens.csv`: the list of screens and the page each belongs to.
- `phone/README.md`: the design's own notes. It was drawn from commit `823638a`, so its remark that telemetry has no code is out of date.

The zip's PNG exports and editable sources are not in git. The files are byte for byte from the zip and nothing in the app loads them. `html/assets/` also carries Roboto, Poppins and Droid Sans Mono, with their licences, so the pages draw as designed.

The app's icons for these pages, in `android/app/src/main/res/drawable/`, are drawn from the SVGs in that HTML:

- Font Awesome Free icons, by Fonticons, Inc., CC BY 4.0 (`icons/fontawesome-LICENSE.txt`): `ic_back`, `ic_bug`, `ic_chart_line`, `ic_chevron`, `ic_code`, `ic_discord`, `ic_external`, `ic_file`, `ic_gavel`, `ic_help`, `ic_history`, `ic_life_ring`, `ic_magnifier`, `ic_robot`, `ic_rocket`, `ic_route`, `ic_scale`, `ic_shield_half`, `ic_webwright` and `ic_x`. Each file says so in its first comment.
- The owner's own marks and line icons: `ic_check`, `ic_concierge`, `ic_download`, `ic_exit_full_screen`, `ic_full_screen`, `ic_lattice`, `ic_light`, `ic_lock`, `ic_lock_open`, `ic_no_recording`, `ic_phantomstream`, `ic_phantomstream_light`, `ic_play_badge`, `ic_qr`, `ic_scan_card`, `ic_trash` and `ic_version`.

## Onboarding design

`onboarding/` holds the owner's design for the app's first screens, handed over on 2026-12-22 as `FSB for Android onboarding.zip` (SHA-256 `bdbadb54cf13879d8841f0834fc081da34c594d74fb3fb480fba4578f215a9a6`). It replaces the pairing page, the scan screen and the review page, and it is the visual source for the onboarding since Phase 12. Where it and `phone/` differ on those screens, it wins.

- `onboarding/html/`: one page per screen, dark as `<Name>.html` and light as `<Name>Light.html`, with every size, colour and word inline. 1 px is 1 dp on a 384 x 832 dp screen, and the `Small` pages are 360 x 640. `Main.html` and `LiveLight.html` play the whole onboarding: their script holds the flight engine (`camera()`) and the steps' state (`Component`), which the app follows.
- `onboarding/screens.csv`: the list of screens and the page each belongs to.
- `onboarding/README.md`: the design's own notes.

As with `phone/`, the zip's PNG exports, its `index.html` and its editable sources are not in git, the files are byte for byte from the zip, and nothing in the app loads them. `html/assets/` carries the same fonts, licences and scripts as `phone/html/assets/`, byte for byte, and `agent-qr-code.webp`, the picture that stands in for the camera in the live pages.

The app differs from it in one thing by the owner's choice of 2026-12-22 (quick task 261223-32z): a step change takes 65% of the design's time, 386 ms forward, 339 ms back and 264 ms after a swipe, where the design has 594, 522 and 406. The curves and the path are the design's. The code keeps the design's numbers and applies `ObMotion.PACE` to them. The pauses, the hints and the motion inside a step keep the design's time. The blur in a flight is also taken in steps of a fifth instead of continuously, so that Android can keep a blurred picture between frames. At rest there is no blur and no difference.

The screens grouped "In Android's settings", and the camera and notification questions, are Android's own screens, drawn to show the way through them. The app opens them; it does not draw them.

The onboarding's icons, in `android/app/src/main/res/drawable/`, are drawn from the SVGs in `onboarding/html/Main.html`:

- Font Awesome Free icons, by Fonticons, Inc., CC BY 4.0 (`icons/fontawesome-LICENSE.txt`): `ic_ob_arrow_right`, `ic_ob_bell`, `ic_ob_bolt`, `ic_ob_check`, `ic_ob_circle_check`, `ic_ob_circle_info`, `ic_ob_circle_xmark`, `ic_ob_clock`, `ic_ob_clock_regular`, `ic_ob_comment`, `ic_ob_compass`, `ic_ob_ellipsis_vertical`, `ic_ob_forward`, `ic_ob_gear`, `ic_ob_hand_pointer`, `ic_ob_laptop`, `ic_ob_mobile`, `ic_ob_plug`, `ic_ob_power_off`, `ic_ob_qrcode`, `ic_ob_spinner`, `ic_ob_video_slash` and `ic_ob_wifi`. Each file says so in its first comment. `ic_ob_version` is the owner's own mark, the version triangle at a stroke of .8. The onboarding also reuses `ic_back`, `ic_chevron`, `ic_external`, `ic_shield_half` and `ic_agent`, whose paths are the design's own.

The agents' marks on Pair (owner, 2026-12-26) are not from the design, which has two letters in their place. They are the ones the browser's onboarding shows, from `extension/assets/onboarding/providers/`, and each is its company's own, shown to name the agent:

- `ic_mark_antigravity`, `ic_mark_claude`, `ic_mark_cline`, `ic_mark_cursor`, `ic_mark_openai` (Codex), `ic_mark_opencode` and `ic_mark_vscode`: the paths of the SVGs of those names, unchanged, with the lighter parts at the same .55. Cline's two eyes are rounded rectangles there and paths here. OpenCode's viewport starts at its mark, without the empty strip above it.
- `ic_mark_google` (Gemini CLI): Google's G as one outline. The browser has it as a picture, `google.png`.

## Locked phone and privacy screen design

`locked/` holds the owner's design for an agent working on a phone FSB woke, handed over on 2026-12-22 as `FSB for Android changes.zip` (SHA-256 `79eaff9108bbefbb21a4ae2aaf52405e17eee30a17d768bd3de28de982224ae6`). It is the visual source for the touch-to-lock layer and the privacy screen since quick task 261222-me6. `locked/html/TouchToLock.html` replaces `phone/html/TouchToLock.html`, which stays as the record of the pill it had before.

- `locked/html/TouchToLock.html`: the orange line around the screen and its tab, over the app the agent works in.
- `locked/html/PrivacyScreen.html`: the full cover of glowing pixels. Every pixel, letter, delay and keyframe is inline. `android/scripts/build-privacy-pixels.mjs` writes `android/app/src/main/java/com/fullselfbrowsing/phone/session/PrivacyPixels.kt` from it, and `PrivacyPixelsTest` reads the page again and fails if the two differ.
- `locked/html/LockScreen.html`, dark, and `LockScreenLight.html`: Android's own lock screen with FSB's existing notification. Nothing in the app draws it.
- `locked/README.md` and `locked/screens.csv`: the design's own notes and its list of screens, which also names the pages left out here.

The app differs from `PrivacyScreen.html` by the owner's choice of 2026-12-22 (quick task 261223-32z): everything behind the lit pixels is `#000000` and opaque. The page's `rgba(5, 3, 2, 0.955)`, its unlit grid, its two warm lights, the light behind the letter and the blur of the app under it are not drawn, and `PrivacyPixels.kt` leaves the unlit pixels out. The letters, sparks, specks, the patch where the agent taps, the loop's timing, the line, the tab and the glow at the edges are the design's.

As with `phone/`, the files are byte for byte from the zip and nothing in the app loads them. The zip's pictures, its film and its editable sources are not in git. Of its Settings pages, the ten that draw Agent and safety are in `settings/html/` (below); the others are the Settings design's own. `html/assets/` carries the same fonts, licences and `page.css` as `phone/html/assets/`, byte for byte.

## Settings design

`settings/` holds the owner's design for the Settings tab, handed over on 2026-12-22 as `FSB for Android settings.zip` (SHA-256 `ed33c6ab2a0ff8b69aea779193bf81517dea5ec196f30e0abe5e6bef805e9af9`). It is the visual source for Settings and Help since Phase 13. Where it and `phone/` differ on those screens, it wins.

- `settings/html/`: one page per screen, dark as `<Name>.html` and light as `<Name>Light.html` (Help's are `Help.html` and `HelpLight.html`), with every size, colour and word inline. 1 px is 1 dp on a screen 384 dp wide; pages taller than 832 dp scroll. Each page's script (`Component`) holds its state and its menus, and `Settings.html` holds the connection card's trace.
- The ten pages that draw Agent and safety, `SettingsAgent`, `SettingsAgentLocked`, `SettingsAgentMuted`, `SettingsModel` and `SettingsTimeout` with their light twins, come from the later `FSB for Android changes.zip` (above), byte for byte. They add the Privacy screen switch, and `SettingsAgentLocked` is new. Everything else on them is as it was (quick task 261222-me6).
- `settings/screens.csv`: the list of screens and the page each belongs to, without `SettingsAgentLocked`, which `locked/screens.csv` lists.
- `settings/README.md`: the design's own notes and measures.

The connection card's trace goes its own way in two things, by the owner's choice of 2026-12-23 (quick task 261223-ryv):

- Whenever a pairing is stored and the phone is not connected, the trace is the red flat line of `SettingsDisconnected.html`. `SettingsReconnecting.html` draws it grey with small blips. The design has no picture of the card with FSB off, where the app drew the grid alone until then.
- The beat follows the ping. The one in `Settings.html` is what a ping of about 125 ms draws, dot for dot; a quicker ping draws a lower, smoother one, and a slower ping a taller, more frequent one.

As with `phone/` and `onboarding/`, the zip's PNG exports, its `index.html` and its editable sources are not in git, the files are byte for byte from the zip, and nothing in the app loads them. `html/assets/` carries the same fonts, licences and scripts as `onboarding/html/assets/`, byte for byte. The PNGs (`screens/dark/` and `screens/light/`) and `source/` are kept, for comparison only, in the bilbao checkout at `.context/settings-design/FSB for Android settings/`.

The design draws two things the app leaves out, by the owner's choice (13-CONTEXT D-03): Background agents, under Developer, and the Blocked services page, under Legal.

Icons drawn from the design, in `android/app/src/main/res/drawable/`, each from an inline SVG in `settings/html/` with its path, viewBox and drawn size unchanged:

- `ic_st_back`: Font Awesome chevron-left, the Back on every sub-page. It mirrors in right to left.
- `ic_st_pulse`: the owner's pulse path, the round trip on the connection card and in the terminal's facts.
- `ic_st_palette`: Font Awesome palette, Appearance.
- `ic_st_globe`: Font Awesome globe, Language.
- `ic_st_terminal`: Font Awesome terminal, Agent and safety.
- `ic_st_circle_play`: Font Awesome circle-play, Session replay.
- `ic_st_user_shield`: Font Awesome user-shield, Privacy and data.
- `ic_st_screwdriver_wrench`: Font Awesome screwdriver-wrench, Developer.
- `ic_st_chevron_down`: Font Awesome chevron-down, the menu rows and Price as.
- `ic_st_rotate`: Font Awesome rotate, the Reconnecting spinner.
- `ic_st_newspaper`: Font Awesome newspaper, Help's All posts.

The Font Awesome icons are Font Awesome Free, by Fonticons, Inc., CC BY 4.0 (`icons/fontawesome-LICENSE.txt`), and each file says so in its first comment; `ic_st_pulse` credits the owner's design. Settings reuses `ic_ob_bell` (Notifications) and `ic_ob_check` (the checks), whose paths are the design's own, rather than copying them. It does not reuse `ic_back`, `ic_chevron` or `ic_shield_half`: their paths differ from the design's (13-CONTEXT D-40). It also reuses, unchanged and already recorded above, `ic_help` (the Help row) and `ic_scale` (the Legal row), Font Awesome Free, CC BY 4.0; `ic_external` (the rows that open a page outside the app), Font Awesome Free, CC BY 4.0; and `ic_version`, the owner's own mark, on the version line.

## Voice and API design

`voice/` holds the owner's design for continuous voice, its autopilot and the OpenRouter settings, handed over on 2026-12-24 as `FSB Android voice and API design.zip` (SHA-256 `ee2568cefc9f8cc54f1add653f4556ae8153651a4cb62c4b2530a780764b8f50`). It is the visual source for those screens since Phase 14. Where it and `settings/` differ on Agent and safety, it wins.

- `voice/continuous/`: the 17 pages of the pill, the glow and the notification while voice is on. `Main.dc.html` plays the whole of it, and its script holds the widths, the timings and the words.
- `voice/app/`: the 26 app screens it adds or changes, dark as `<Name>.dc.html` and light as `<Name>Light.dc.html`: Agent and safety with its API and Voice mode cards, the OpenRouter page, the two model lists, and the notification.
- `voice/README.md`: the design's own notes on behaviour.

Its icons are drawables of their own, each with the design's path:

- `ic_openrouter`: OpenRouter's mark, on the API card and the sign-in. It is OpenRouter's own, shown to name the service.
- `ic_refresh`: the owner's refresh, beside "All models".
- `ic_waveform` and `ic_voice_stop`: the notification's voice button, over `notification_voice`, the brand gradient.

The files are byte for byte from the zip and nothing in the app loads them. Every size, colour and word is inline, at 1 px for 1 dp on a 384 x 832 dp screen. Left out: the pictures, the zip's `index.html`, the two `canvas.json`, the fonts, which `settings/html/assets/` already has, and `support.js`, the design tool's own runtime, whose licence the zip does not state. Without it a page shows its source, not the screen. To see the screens, open the zip's `index.html`.
