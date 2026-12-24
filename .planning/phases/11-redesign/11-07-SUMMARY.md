---
phase: 11-redesign
plan: 07
subsystem: phone-app
one_liner: Settings has the seven groups as drawn and a Help page, with three new switches that act: replay detail, action change reports and Debug mode.
completed: 2026-12-21
---

# Plan 11-07 summary

- Session replay detail records at 720 or 1080 px on the short edge. A recording may take 16 MiB at 720 and 36 MiB at 1080.
- Action change reports, when off, drops `change_report` from every result. Debug mode writes tool names, result codes, timings and connection events to at most 1 MiB, stays out of backups, and is deleted when it is turned off.
- The agent's `settings` tool reads the three new settings and cannot change them.
- Help is new: 18 links, open source licences, and Guided setup, which opens the pairing page over the panel. Back returns to Help, then to Settings.
- Kept beside the design, as the owner chose: Screenshot detail and Install ID. Left out: Background agents and Blocked services. The Language row comes with step 11.
- The Debug mode hint says more than the design while it is on: what the log holds, and that turning it off deletes it.
- The two unlock rows stay until plan 08 moves them to the Vault.

Checked on the emulator next to the design, dark and light: every group, Help, the save bar and the dialogs. Checked by calls through a stand-in terminal: reports off and on, 1080 px frames, and an exported log with none of the words the calls carried.
