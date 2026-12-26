---
quick_id: 261226-ahy
mode: quick
phase: quick-261226-ahy
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# Voice on the phone without a key: the FSB free trial

The owner, 2026-12-26: "can we also allow the free trial for the android app as well?"

The browser extension's trial (repository decision 0071) runs tasks and the mic on FSB's own account, through FSB's
server, for as long or as much as the server says. On the phone, voice worked only after its owner had connected
OpenRouter.

**The owner's choices, 2026-12-26:** a row "FSB free trial" above OpenRouter with a page of its own; the few new trials
that a network may start in a day stay as they are, browser and phone together; and the work goes into pull request 228.

1. `autopilot/FsbTrial.kt`: the trial's id, how it stands, its addresses and models, and what each refusal means. The
   test compares it with the server's own contract, so CI builds the app when that changes.
2. `autopilot/OpenRouterAccount.kt`, `autopilot/VoiceAutopilot.kt`: one service for a whole talk. No key means the trial. A
   key that fails never does. The switch remembers which of the two it was turned on for.
3. `autopilot/OpenRouterChat.kt`, `autopilot/StreamedReply.kt`, `voice/Transcription.kt`: the requests in the server's
   form. The reply comes as a stream, as the server lets one that is not go on for 60 seconds only.
4. `autopilot/AutopilotLoop.kt`, `shell/VoiceCopy.kt`: a refusal in the server's word goes before its number, so nobody is
   told that OpenRouter turned down a key they do not have.
5. `shell/TrialPage.kt`, `shell/OpenRouterPages.kt`: the row, the page, and the line under the switch that names the way
   in force. 18 texts and a plural in 14 languages.
6. The guide, the 14 READMEs, the website's privacy page in its 14 languages, decision 0071, D-17 of Phase 14, and the
   phone's requests in the server's own test.

Not in this change: anything about how the server behaves, pictures of the screen on the trial, and a new version.
