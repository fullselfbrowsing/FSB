# Device gap

What only the owner's iPhone can show. A build, a test on the Mac or a run on the simulator closes none of these lines.

- Status is `open`, `partly answered` or `answered`. A line leaves `open` only for results taken on the owner's iPhone, which stand in `spike/results/` and in `spike/MEASUREMENTS.md`.
- Evidence names the results file, and the plan that finishes the line while it is `partly answered`.
- Owner's leave holds the owner's words and the date for a line that the phase may close without.

## Phase 1: device test

| ID | Requirement | Check | Status | Evidence | Owner's leave |
|---|---|---|---|---|---|
| P0 | RD-SPIKE | The signed spike installs on the iPhone, and its results file comes back with `devicectl` | open |  |  |
| P1 | DT-S01 | Five starts recorded separately: the icon, the icon on a build Xcode installed, `devicectl` over Wi-Fi, a link, and alive after the first move to the background. The route for the pairing code | open |  |  |
| P2 | DT-S02 | Alive and answering through cable removal, app switches, lock and unlock, Low Power Mode and eight hours. Free space and container size before and after | open |  |  |
| P3 | DT-S03 | The banner, the phone used by hand under it, the session closed and reopened ten times, and both volume buttons | open |  |  |
| P4 | DT-S04 | Read time (median and 90th percentile) and projected size on the ten apps, by the public and the private call | open |  |  |
| P5 | DT-S05 | Web content in the tree: Safari, and a web view inside an app | open |  |  |
| P6 | DT-S06 | The same key for the same row after scroll-and-return | open |  |  |
| P7 | DT-S07 | 20 of 20 for each gesture and button, a path of several points, and the other keys | open |  |  |
| P8 | DT-S08 | Four field kinds by four scripts by each method, within ten minutes of a restart and more than thirty minutes after. The secure field's marker searched for in the log | open |  |  |
| P9 | DT-S09 | The cost of a screenshot against a full read | open |  |  |
| P10 | DT-S10 | What is readable when locked, the wake, and the lock signal | open |  |  |
| P11 | DT-S11 | A notification with two actions, the thread, an answer during an XCUITest call, a stale notification, the runner's own notification in the tree, and the owner's four timings | open |  |  |
| P12 | DT-S12 | Signed with an App Group and a Keychain group, a file and a key shared both ways, again after a re-sign, a free Apple ID if the owner says so, and loopback if sharing fails | open |  |  |
| P13 | DT-S13 | The Local Network alert, and the socket held for hours with a ping every 25 s | open |  |  |
| P14 | DT-S14 | Battery per hour idle and under the ten-minute loop, and heat | open |  |  |
| P15 | DT-S15 | Steps and time back after a restart, a remount with no cable, "Pair with app", and the link start | open |  |  |
| P16 | DT-S16 | The right front app in 50 of 50 switches, the launch call, any list of apps, and the probe cost at 50, 200 and 500 ids | open |  |  |
| P17 | DT-S17 | System alerts, permission prompts, the share sheet, Control Center, Notification Center and the keyboard, read and touched | open |  |  |
| P18 | DT-GO | The owner's written go or no-go against the stop rules (S1, S2, S7, S8, S16) | open |  |  |
