# Measurements

The answers of the device test (Phase 1), one row for each question S1 to S17. This file is written by `node spike/harness/render.mjs` from the lines in `spike/results/`. It is never edited by hand, and `--check` fails when it was.

## Method

- A row is answered only by a line taken on the owner's iPhone in the shape the product will ship: installed with `devicectl`, started from its Home Screen icon, with the cable out and no debugger.
- The build that counts is the `default` one.
- A device line taken in any other way stands under "Taken another way" with how it was taken, and answers nothing.
- A simulator line is not evidence and answers nothing. Simulator lines are not kept in this repository.
- What was read on the Mac or seen by the owner is named as such, and answers no row by itself.
- A row or a part that no line answers reads "Not checked". A call that failed or was refused is no answer.
- Notes are written by hand in `spike/results/notes.json` and stand in their own column.

## Answers

| Number | Question | Answer | Evidence | Taken another way | Notes |
|---|---|---|---|---|---|
| S1 | Whether a development-signed runner starts from its icon with no cable, and whether it starts from the Mac over Wi-Fi. | Not checked |  |  |  |
| S2 | Whether the runner stays alive and answers through cable removal, app switches, lock and unlock, Low Power Mode and eight hours idle, and how much storage grew. | Not checked |  |  |  |
| S3 | When iOS's banner is on screen, whether the phone is usable by hand under it, whether the runner can close and reopen the automation session without dying, and what holding both volume buttons does. | Not checked |  |  |  |
| S4 | Read time (median and 90th percentile) and projected size on ten everyday apps, by the public call and by the private one. | Not checked |  |  |  |
| S5 | Whether web content is in the tree for Safari and for web views inside apps. | Not checked |  |  |  |
| S6 | Whether a content-keyed ref is the same for the same row after scroll-and-return in a recycled list. | Not checked |  |  |  |
| S7 | The success count out of 20 for tap by element, tap by point, long press, swipe, drag, Home, the app switcher and opening a link, and whether a path of several points and the other `press_key` keys work. | Not checked |  |  |  |
| S8 | For each of four field kinds and four scripts, which typing method delivers the exact text. The runs are made both within ten minutes of a restart and more than thirty minutes after one, because the fault is reported to hide after a restart. | Not checked |  |  |  |
| S9 | The cost of a screenshot against a full read, as the change signal after an action. | Not checked |  |  |  |
| S10 | What can be read with the screen locked, whether the display can be woken, and how the runner can tell that the phone is locked. | Not checked |  |  |  |
| S11 | Whether the runner can post a notification with Allow and Decline and receive the answer while another app is in front, which thread the answer arrives on, whether it arrives during an XCUITest call, and how FSB's own notification appears in the tree. | Not checked |  |  |  |
| S12 | Whether the runner can be signed with an App Group and a shared Keychain group and share a file and a key with the app, on the paid team and on a free Apple ID, and whether loopback between the two works if not. | Not checked |  |  |  |
| S13 | Whether the Local Network alert appears for the runner, and whether a socket to the Mac holds for hours with a ping every 25 s after the runner leaves the foreground. | Not checked |  |  |  |
| S14 | Battery per hour idle and under a ten-minute scripted loop, and heat. | Not checked |  |  |  |
| S15 | The steps and time to bring the runner back after a restart with the Mac nearby, whether the Mac remounts with no cable, whether iOS 27's "Pair with app" row exists and pairs, and whether a link from the app starts the runner as an icon tap does. | Not checked |  |  |  |
| S16 | How the bundle id of the front app is found when FSB did not open it, which call opens an app by bundle id, and whether any list of apps exists. | Not checked |  |  |  |
| S17 | Which system surfaces can be read and touched: the system's own alerts, permission prompts, the share sheet, Control Center, Notification Center and the keyboard. | Not checked |  |  |  |

## Choices Phase 3 builds on

- Sharing design (S12): Not checked
- Pairing-code route (S1): Not checked
- Session lifetime (S3): Not checked

## Details

### S1 (DT-S01)

- start by icon, default build: Not checked
- start by icon, embedded build: Not checked
- start by icon, installed by Xcode: Not checked
- start from the Mac, cable in: Not checked
- start from the Mac over Wi-Fi: Not checked
- start by link: Not checked
- background: Not checked
- pairing_route: Not checked
- image_mount: Not checked
- journal: Not checked

### S2 (DT-S02)

- cable: Not checked
- app_switch: Not checked
- lock: Not checked
- low_power: Not checked
- long_run: Not checked
- storage: Not checked
- closed_app: Not checked
- storage_screen: Not checked

### S3 (DT-S03)

- probe: Not checked
- cycle: Not checked
- volume_buttons: Not checked
- banner: Not checked
- by_hand: Not checked

### S4 (DT-S04)

| App | Call | Depth | Reads | Median | 90th percentile | Nodes | Depth seen | Bytes | Projected tokens (estimate) |
|---|---|---|---|---|---|---|---|---|---|
| settings | Not checked |  |  |  |  |  |  |  |  |
| messages | Not checked |  |  |  |  |  |  |  |  |
| mail | Not checked |  |  |  |  |  |  |  |  |
| maps | Not checked |  |  |  |  |  |  |  |  |
| appstore | Not checked |  |  |  |  |  |  |  |  |
| photos | Not checked |  |  |  |  |  |  |  |  |
| safari | Not checked |  |  |  |  |  |  |  |  |
| owner_swiftui | Not checked |  |  |  |  |  |  |  |  |
| owner_crossplatform | Not checked |  |  |  |  |  |  |  |  |
| owner_game | Not checked |  |  |  |  |  |  |  |  |

The screen of 600 rows in the fixture, `fixture:eager`:

| Screen | Call | Depth | Reads | Median | 90th percentile | Nodes | Depth seen | Bytes | Projected tokens (estimate) |
|---|---|---|---|---|---|---|---|---|---|
| eager | public | all | Not checked |  |  |  |  |  |  |
| eager | private | all | Not checked |  |  |  |  |  |  |
| eager | private | 12 | Not checked |  |  |  |  |  |  |
| eager | private | 4 | Not checked |  |  |  |  |  |  |

### S5 (DT-S05)

- fixture_webview: Not checked
- safari: Not checked

### S6 (DT-S06)

- same_key: Not checked

### S7 (DT-S07)

| Gesture | Target | Call | Landed | Mean | Slowest | Slowest proof |
|---|---|---|---|---|---|---|
| tap_element | uikit_button | public | Not checked |  |  |  |
| tap_element | swiftui_row | public | Not checked |  |  |  |
| tap_element | safari_link | public | Not checked |  |  |  |
| tap_element | keyboard_key | public | Not checked |  |  |  |
| tap_point | uikit_button | public | Not checked |  |  |  |
| tap_point | uikit_button | private | Not checked |  |  |  |
| tap_point | swiftui_row | public | Not checked |  |  |  |
| tap_point | swiftui_row | private | Not checked |  |  |  |
| tap_point | safari_link | public | Not checked |  |  |  |
| tap_point | safari_link | private | Not checked |  |  |  |
| tap_point | keyboard_key | public | Not checked |  |  |  |
| tap_point | keyboard_key | private | Not checked |  |  |  |
| long_press | long_press_target | public | Not checked |  |  |  |
| long_press | long_press_target | private | Not checked |  |  |  |
| swipe | swipe_target | public | Not checked |  |  |  |
| drag | drop_zone | public | Not checked |  |  |  |
| home | springboard | public | Not checked |  |  |  |
| app_switcher | springboard | public | Not checked |  |  |  |
| open_link | safari_page | public | Not checked |  |  |  |

- one tap path, 20 of 20 on all four targets: Not checked
- multi_point_path: Not checked
- key_home: Not checked
- key_app_switcher: Not checked
- key_return: Not checked
- key_delete: Not checked
- key_space: Not checked
- key_tab: Not checked
- key_text_a: Not checked
- key_text_1: Not checked
- key_back_edge_swipe: Not checked
- key_back_button: Not checked
- key_volume_up: Not checked
- key_volume_down: Not checked
- key_action: Not checked
- key_camera: Not checked
- lock: Not checked

### S8 (DT-S08)

early: Not checked

between: Not checked

late: Not checked

after_eight_hours: Not checked

### S9 (DT-S09)

- cost: Not checked

### S10 (DT-S10)

- signal: Not checked
- lock: Not checked
- read_locked: Not checked
- wake: Not checked
- display_woke: Not checked

### S11 (DT-S11)

- authorize: Not checked
- answer: Not checked
- own_tree: Not checked
- stale: Not checked
- in_hand: Not checked
- other_app: Not checked
- locked: Not checked
- face_down: Not checked

### S12 (DT-S12)

- signing: Not checked
- probe: Not checked
- file: Not checked
- key: Not checked
- loopback: Not checked
- resigned: Not checked
- resigned_free: Not checked

### S13 (DT-S13)

- connect: Not checked
- wrong_pin: Not checked
- hold: Not checked
- alert: Not checked

### S14 (DT-S14)

- idle: Not checked
- loop: Not checked
- heat: Not checked

### S15 (DT-S15)

- remount_no_cable: Not checked
- connection: Not checked

### S16 (DT-S16)

- front_app: Not checked
- switch_series: Not checked
- launch_app: Not checked
- app_list: Not checked
- probe_cost: Not checked

### S17 (DT-S17)

- permission_alert: Not checked
- notification_banner: Not checked
- notification_center: Not checked
- share_sheet: Not checked
- control_center: Not checked
- keyboard: Not checked
- auto_press: Not checked
