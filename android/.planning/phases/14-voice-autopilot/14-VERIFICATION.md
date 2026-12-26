---
phase: 14-voice-autopilot
verified: 2026-12-24
status: human_needed
score: 5/5 success criteria hold in tests and on the emulator
---

# Phase 14: verification

| # | Success criterion | Evidence |
|---|---|---|
| 1 | A spoken task runs, can be corrected, and one Stop ends it and the voice | Emulator: a timer set by voice, changed mid-run to 20 and to 15 minutes, Stop from the pill and from the notification at three moments of a task each, no crash. `SpokenTasksTest`, `VoiceSessionTest` |
| 2 | Every call passes the terminals' checks | `runLocal` uses the terminals' route. Emulator: a deletion asked for approval, and Home over the sheet let it run out |
| 3 | Never beside a terminal's agent, on a locked phone, or after Kill | Emulator with a stand-in terminal: no waveform while it worked, `phone_in_use` for it while voice was on, and it went on after Stop. Lock and Kill ended both services. `DriverLeaseTest`, `VoiceWiringTest` |
| 4 | The key goes to OpenRouter only, and words are written nowhere | `OpenRouterAccountTest`, `BackupRulesTest`, `VoiceWiringTest`; the session files of the emulator run hold steps and no words |
| 5 | `run_task`, `stop_task` and `get_task_status` stay refused | The server's table is unchanged, and the autopilot's own table has none of them |

Not verified: anything with a real OpenRouter account, real sound, or a real phone. The eight checks are in `14-HUMAN-UAT.md`.
