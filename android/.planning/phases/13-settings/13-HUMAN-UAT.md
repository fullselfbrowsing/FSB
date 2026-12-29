---
status: partial
phase: 13-settings
source: [13-VERIFICATION.md]
started: 2026-12-23T01:54:46Z
updated: 2026-12-23T01:54:46Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Round trip against a real computer over Wi-Fi (the LAN listener, wss://<address>:7227): open the Settings home, then Nearby terminal
expected: The card shows a live ms with the pulse and an orange trace that moves; Nearby terminal's Round trip shows the same ms; line 2 reads '<address>:7227 · Wi-Fi' as 01 Settings and 02 Nearby terminal draw it
why human: The emulator only ran a cable binding against a throwaway terminal on 7391; a Wi-Fi binding and the real hub need the owner's computer (DEVICE-GAP Phase 13 items 1, 14)
result: [pending]

### 2. The same over the cable, with the reverse install --phone sets up
expected: Line 2 reads '127.0.0.1:7225 · USB cable'; ms and trace as over Wi-Fi
why human: Needs the owner's computer and its real FSB hub (DEVICE-GAP item 2)
result: [pending]

### 3. Ping cadence on a real phone: Settings home and Nearby terminal in front, then another tab, another Settings page, screen off, app in the background
expected: About 2 s only while the home or Nearby terminal shows in front, first ping at once; 25 s everywhere else; Overview's calls, usage figures and Sessions do not count the pings
why human: Measured on the emulator before the WR-01 fix changed restartPing; the post-fix cadence is only unit-tested (DEVICE-GAP item 3)
result: [pending]

### 4. WR-01: on slow Wi-Fi, start a Reconnect (or let a retry dial) from the Settings home and leave Settings before the handshake completes
expected: The socket authenticates; it is not closed by the hub as unauthenticated (1008), and pings resume at 25 s
why human: Needs a handshake longer than 2 s against the real LAN listener (13-REVIEW-FIX WR-01 'requires human verification')
result: [pending]

### 5. WR-02: with FSB off and a stored binding, open Nearby terminal, then rotate the phone or switch the system dark mode
expected: Nearby terminal stays open (FSB-off form, no Round trip, Unpair offered); it does not close to the home
why human: Activity recreation with the panel's binding read in flight is only covered by a pure-function test (13-REVIEW-FIX WR-02)
result: [pending]

### 6. Joined flows after the merge (DEVICE-GAP items 17 to 19): Help > Guided setup; the not-paired card's Pair; Unpair from Nearby terminal; pair --phone --forget from the computer with Nearby terminal open
expected: Guided setup opens the onboarding at Welcome and Back returns to Settings' Help page; Pair opens it at Pair (or at Access while FSB is off); both Unpairs land on Overview, and Settings opened again shows its home, not Nearby terminal
why human: No emulator run has seen the merged tree; the routing is pinned by source tests and BridgeBindingEndedTest, not by a running UI
result: [pending]

### 7. A real drop: stop FSB on the computer or turn Wi-Fi off, with Reconnect automatically on and then off
expected: The line goes flat and red (quick task 261223-ryv; it was grey first), with 'No answer yet' while the phone retries and a Reconnect button once the drop waits for the owner; Reconnect brings the connection and the beat back
why human: Live network failure on a real phone (DEVICE-GAP item 4)
result: [pending]

### 8. TalkBack on every Settings page, menu and confirm
expected: Titles and group headings read as headings, Back as 'Back', the card as one button naming the terminal and the ms, menu rows as drop-down lists, menu items as radio buttons, switch rows as switches, confirms as panes that take focus
why human: Screen-reader behaviour cannot be checked by grep (D-30, DEVICE-GAP item 6)
result: [pending]

### 9. Price as on a fresh install before UsageMeter has a price
expected: The design's loading skeleton (SettingsPriceLoading) shows, then the model list
why human: Not reachable on the emulator: the meter installs at service start and on Overview (13-14, DEVICE-GAP item 13)
result: [pending]

### 10. Phone-only details: Notifications switch on Android 13+, Install ID tap, Debug mode then Export logs, a language change, Arabic and CJK names, 'This phone' with a real device id, a Samsung (One UI), and the owner's S24 only when the owner says so
expected: First Notifications tap asks, later taps open the app's notification settings and the switch follows the system; Install ID copies with the system notice on 13+; Export logs saves a file and Debug off deletes the log; the language page stays open in the new language with the connection up; fallback fonts draw without clipping; 'This phone' matches list_browsers; menus, confirms and switches look and move as on the emulator
why human: Real devices and system UI (DEVICE-GAP items 7 to 16)
result: [pending]

## Summary

total: 10
passed: 0
issues: 0
pending: 10
skipped: 0
blocked: 0

## Gaps
