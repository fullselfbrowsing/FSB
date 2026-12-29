---
status: partial
phase: 12-onboarding
source: [12-VERIFICATION.md]
started: 2026-12-23T01:14:31Z
updated: 2026-12-23T01:14:31Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Owner's decision on VG-01's limit. The computer's `pair --phone --forget` lands the phone on Overview only while the phone is connected. A phone forgotten while offline goes on reconnecting until it is unpaired on the phone. On its reconnect the computer refuses the secret with the same close it gives a slow handshake: 1008 'authentication failed' on the hub, and 1008 'Pairing token rejected' on the Wi-Fi and cable listeners. So the phone cannot tell a forget from a network fault.
expected: The owner accepts this as the phone's limit, or asks for a server change. That change would be its own pull request to FSB main: a close reason naming a binding the computer no longer holds, which the phone would then take as an Unpair.
why_human: A product decision. Closing it needs a server change, which is outside this phase and needs the owner's approval.
result: [pending]

### 2. The pictures in light after the review, and the Get started flight. On the Android 15 emulator at 384 x 832 dp in light, capture each of these and compare it with its light PNG: Welcome, Access off and on, Pair, the camera states, Allow over Wi-Fi and USB, Pairing, Expired, Lost, the skipped Done, and the lit skipped Done after Explore FSB. Then record Get started and compare its frames with Through1-5.
expected: Each is within a few thousandths of its 12-10 light RMSE in .context/onboarding-check/rmse.txt. The lit wordmark's letter edges match 12-10's within a level or two (WR-03 now draws them in ink and tints them). Get started's frames match Through1-5 as they did in 12-10.
why_human: A visual comparison. Both emulator runs after the review were dark only. The motion frames have not been compared again since RG-01 changed what holds the planes.
result: [pending]

### 3. A real pairing over the cable and over the same Wi-Fi, with a code from `pair_phone` on the owner's computer. For the cable, `pair_phone` mode usb maps `adb reverse tcp:7225 tcp:7228`; never map 7225 to 7225. On the paired Done, tap Explore FSB. Once, press Back within 1.4 s instead. At 360 x 640 dp, look at the paired Done.
expected: The code is read inside Pair. Allow names the link and the computer. Paired plays its accept and the CONFIRM haptic, and 900 ms later Done shows Connection, Computer, Access and Paired until. Explore FSB lights the wordmark and opens Overview 1.4 s later. With Back inside 1.4 s, Done flies away still reading 'FSB is running' over its setup (DF-01), and the panel does not open. A Done reached again offers Explore FSB. At 360 x 640 the paired Done is drawn at about .843, as its picture is. This is the first sight of L4, D1 and D2, and of L3 over Wi-Fi.
why_human: Needs a terminal printing real codes and a real computer. The emulator cannot reach a paired state.
result: [pending]

### 4. Codes the computer refuses, and a computer out of reach. Let a code expire on Allow. Scan a code another phone already used, or one spent before the computer restarted. Pair over Wi-Fi with the computer on another network, or behind a firewall that blocks node.
expected: The expired code and the refused codes show 'This code expired' at once, over the cable and over Wi-Fi (IN-54). Scan a fresh code goes back to Pair. The computer out of reach shows 'Can't find the computer', with its three facts.
why_human: Needs a real computer and network.
result: [pending]

### 5. Withdrawing a pairing against a real computer (CR-51, X-01, D-24). Tap Allow pairing. While Pairing shows, leave Allow for Pair in each way: Don't pair, Back, a swipe down, Up, PageUp or Shift+Space, and the rail's Pair tick. Also send a pairing and leave by Scan a fresh code after 'This code expired', and by Back from 'Can't find the computer'. Repeat on a phone that was already paired. Then, from a paired Allow, press Back.
expected: No binding from that code is stored on the phone. The computer's list_browsers does not list it, except in D-24's window: a computer that stored the binding just before the phone's close reached it lists that binding until it expires. A phone paired before reconnects with its old binding. Back from a paired Allow keeps its binding.
why_human: Needs a computer and real sockets. The emulator checked only the phone's side.
result: [pending]

### 6. The computer's Unpair while the phone is connected (VG-01), over the cable and over Wi-Fi. Run `pair --phone --forget` on the computer, then make one agent call to the phone. Do this from each tab (Overview, Sessions, Safeguard, Vault and Settings), from the recording player and Help, and once while the onboarding shows over the panel (opened from Overview's Pair). Then pair again. Finally, restart the server while a paired phone is connected.
expected: The phone lands at the agent's call, because the computer closes the phone at its next send to it, with 1008 'Pairing ended'. The phone then unpairs as its own Unpair does: the panel lands on Overview, the card shows the phone unpaired, and the onboarding does not open. Nothing is sent to the computer. If the onboarding was showing, the panel lands on Overview once the onboarding closes. A new pairing from Pair works. After the server restart, the phone reconnects with its binding and stays paired.
why_human: Needs a real computer and a paired phone. The service's handler is pinned only as source text in ShellScreenTest.
result: [pending]

### 7. A phone forgotten while it is offline. Turn Wi-Fi off, or pull the cable, run `pair --phone --forget`, wait, then bring the phone back within reach of the computer. Then Unpair in Settings.
expected: While it cannot reach the computer, over Wi-Fi the Overview shows the computer unreachable after five failed dials, and over the cable the header reads Reconnecting. Once it reaches the computer again, the computer refuses its secret and the phone dials again every 2 s. The header mostly reads Reconnecting, and no Unreachable card shows, because each socket opens before it is refused and the open clears that flag. DEVICE-GAP item 9 says the Overview shows the computer unreachable over Wi-Fi. That holds only while the phone cannot reach the computer. The Unpair in Settings lands on Overview.
why_human: Needs a real computer and network.
result: [pending]

### 8. Pairing edge cases (WR-52, IN-56). From a paired Done, press Back, and tap the rail's Pair tick. Pause the agent, then re-pair with a used code, and then with a fresh one.
expected: From the paired Done, Allow and Pair each stay, and neither flies forward by itself. The Pause stays for the used code, and ends once a fresh pairing goes out.
why_human: Needs a paired phone and a live service.
result: [pending]

### 9. The camera question beyond the emulator (WR-54, WR-55, WR-56, IN-55). (a) From Shut, tap Open settings and go Home from App info. With an agent connected, call tools during the next ten minutes and after them. On another try, come back to FSB before ten minutes. (b) Start a scan while another app holds the camera, then free the camera and tap Try again. (c) Tap the agent notification while the camera prompt is open, on Pair with a code read, and on Allow while Pairing. Do the same with the stopped notification. Install this build over an older one that shows the notification, then tap it. (d) Turn the camera off in App info first, then refuse it once in the prompt.
expected: (a) For up to 10 minutes the agent is refused with FSB's own-screen words, and after that it is not. Coming back closes the question at once. (b) Pair shows 'Could not start the camera.' with Try again, and Try again binds the camera once it is free. (c) Over the prompt, the prompt closes and Pair shows Allow camera, not Open settings. Otherwise the onboarding keeps its step, its code and its pairing, and the agent stays refused while it shows. After the update, the tap does not start the screen again. (d) Pair shows Open settings.
why_human: Needs Android's permission controller over time, another app holding the camera, a live agent, and an older build installed.
result: [pending]

### 10. The agent refused while the onboarding shows (D-20). With an agent connected, call tools while each of the five steps shows, and while the camera question shows.
expected: Each call is refused with FSB's own-screen words. panelShown stays false.
why_human: Needs a live agent session.
result: [pending]

### 11. Android 11 and 12 (API 30 to 32). Run the five steps on API 30. On API 30 to 32, read a code (Found) or a bad one (Bad), open Recents, and try a screenshot. Then tap Scan again, or let the flight to Allow land.
expected: Everything works on API 30. Nothing is blurred there: a blurred plane or item fades instead, to nothing at a blur of 8, and the camera has no blur-in. While the frozen frame is held, the Recents card is blank and the screenshot is refused (IN-58). After Scan again, or once the flight lands, screenshots work. On API 33 and later nothing changes.
why_human: No API 30 to 32 image is installed.
result: [pending]

### 12. On the S24 (One UI, Android 17), only when the owner says so. Check the fonts and the 600 and 800 weights, the headline's fit and the step heights. Check the restricted settings ('Switch blocked?') and App info, the haptics on Code read and Paired, and the camera's blur-in. Measure the glow's cost with `adb shell dumpsys gfxinfo com.fullselfbrowsing.phone` on Welcome at rest and during Get started. Check Samsung's wording on Access in each language.
expected: Each looks and behaves as the design shows. Any difference is written down.
why_human: The owner's phone. Device checks log and continue (CLAUDE.md).
result: [pending]

### 13. TalkBack and the largest text. Go through the five steps with TalkBack. Then use the largest text at 360 x 640 dp. Then use TalkBack in a window shorter than the design's smallest size.
expected: The rail's words, the cue and the focus after each flight are right. In the finder only the camera message is read, and Allow does not announce the countdown. The steps fit, or scroll as D-10 says. In the short window, TalkBack's 'show on screen' can still stop a control under the cue, which SB-01 left as it is. Write down where it does.
why_human: Screen-reader output and the system font scale.
result: [pending]

### 14. Other ways in, rebuilds and process death. Tap Pair again on the Stopped screen, with FSB on and with it off. Unpair in Settings with a real binding. Make a Safeguard request on a phone not yet onboarded. Switch dark mode while Allow shows. Kill the process on Allow.
expected: Pair again opens Pair, or Access with FSB off. The Unpair lands on Overview, and the computer stops listing the phone. The Safeguard request opens Safeguard. The code and the state survive the dark-mode switch. After the kill, the onboarding comes back on Pair with nothing read.
why_human: Device lifecycle and a live service.
result: [pending]

### 15. Translations. Have native speakers check the 13 translations of the 102 onboarding strings.
expected: The wording is natural, and the product names (Claude Code, Cursor, USB, Wi-Fi and the rest) are unchanged.
why_human: Language quality.
result: [pending]

## Summary

total: 15
passed: 0
issues: 0
pending: 15
skipped: 0
blocked: 0

## Gaps
