---
status: partial
phase: 10-one-server
source: [10-VERIFICATION.md]
started: 2026-12-12T14:54:07Z
updated: 2026-12-12T14:54:07Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. By-hand end-to-end check (D-41). Point a real MCP client at node /absolute/path/to/vendor/fsb/mcp/build/index.js with no flag, keep Chrome connected with the FSB extension, ask the agent to pair a phone, scan the QR shown in chat with an FSB for Android build made from this source, choose Allow pairing, call list_browsers, open_tab with browser android and app://com.android.settings, get_page_snapshot, then list_tabs with browser chrome in the same session.
expected: list_browsers shows the chrome entry and an android entry with deviceName, appVersion, foregroundApp, windows, link, bindingExpiresAt and default false. Settings opens on the phone, the snapshot reads, and Chrome's tabs list in the same session. press_key with recents opens the recent apps screen.
why_human: Needs a phone, the app built from this source, and a real MCP client. D-42 forbids starting them in this phase, and every server-side step was shown only against scripted fake sockets.
result: [pending]

### 2. This build beside a real stock FSB server under one account. With a stock fsb-mcp-server 0.95.0 holding port 7225 and its extension paired, take shasum -a 256 of ~/.fsb/bridge-auth.json, start this build from an MCP client, pair a phone over Wi-Fi and over the cable, take the checksum again, and call list_browsers and list_tabs with browser android from this build.
expected: The checksum is unchanged (or changed exactly once to the same five keys if the file held phone keys from an earlier build). The stock server still reports its extension paired. This build lists the phone and reaches it, over Wi-Fi and over the cable listener on port 7228.
why_human: Success criterion 6, second clause, and the last sentence of OS-BASE rest on a stand-in hub (a bare WebSocketServer that sends relay:welcome) and on upstream's byte-equal bridge-auth.ts functions. No real stock server was run, and the cable case beside a stock server has not been run at all.
result: [pending]

### 3. Cable link after CR-02 (D-51 to D-55). With the phone plugged in and paired over the cable, run adb reverse --list; from a terminal app on the phone open ws://127.0.0.1:7225 with no Origin and send {"type":"relay:hello","instanceId":"check"}.
expected: adb reverse --list shows tcp:7225 tcp:7228 and no tcp:7225 tcp:7225. The relay:hello socket is closed with 1008, nothing is sent back, and list_browsers is unchanged. The phone stays listed with link usb.
why_human: Tests use a cable listener on a system-picked port and a fake adb; what adb and the phone's own network stack do is not shown.
result: [pending]

### 4. Upgrade from an earlier build (WR-102). Leave a phone plugged in with the old tcp:7225 tcp:7225 mapping, start this build, let the phone sign in, then run pair_phone with mode usb or install --phone.
expected: One stderr line per process says a phone came in on the hub port through an earlier build's cable mapping, with no secret, code or device id. After pair_phone usb or install --phone, adb reverse --list shows tcp:7225 tcp:7228 only.
why_human: Needs adb and a phone carrying a mapping from an earlier build.
result: [pending]

### 5. Run node vendor/fsb/mcp/build/index.js --phone from a real MCP client config and read its stderr.
expected: Exactly one line: [FSB MCP] --phone is no longer needed on the server and is ignored. A paired phone appears in list_browsers. The server otherwise behaves as with no flag.
why_human: Starting the server binds ports a running FSB install on this computer holds. Covered only by a unit test of phoneFlagNotice and a source-structure test of index.ts.
result: [pending]

### 6. Leave a real paired phone idle for two minutes, then call list_browsers.
expected: The phone is still listed; its own 25 s envelope ping keeps the slot past the 90 s heartbeat timeout.
why_human: Needs a phone; the JVM and fake-socket tests do not run long enough to show the app's own interval keeping the slot.
result: [pending]

### 7. Call pair_phone from a real chat client.
expected: The PNG image block renders and scans; if the client shows no image, the saved path in the JSON block opens a 0600 PNG under ~/.fsb/pairing; the block-character text code lines up in the client's font.
why_human: Image and monospace rendering depend on the MCP client.
result: [pending]

### 8. Recent apps screen and blocked apps (IN-64). Open an app the control panel lists as blocked, then another app, then press_key recents, get_page_snapshot and capture_screenshot on the phone.
expected: No title or thumbnail of a blocked app appears in the snapshot or screenshot. If one does, the recents screen must be treated as protected.
why_human: What the launcher draws on the recents screen is the phone's own; nothing on the JVM stands in for it.
result: [pending]

## Summary

total: 8
passed: 0
issues: 0
pending: 8
skipped: 0
blocked: 0

## Gaps
