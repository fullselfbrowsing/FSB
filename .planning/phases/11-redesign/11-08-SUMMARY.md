---
phase: 11-redesign
plan: 08
subsystem: phone-app
one_liner: The Vault has the drawn layout, groups are gone, the agent may use every login, and "Let the agent unlock this phone" lives here and works in the release app.
completed: 2026-12-21
---

# Plan 11-08 summary

- The tab shows What agents see, three switches, Import, Export, Lock and Change PIN, the fingerprint switch, the backup line, then the items. Vault groups left the screen, the forms and the index. Entries keep their group in the `.kdbx` file, and new ones go to FSB's own group.
- The agent may use every login and card that is not in the recycle bin. The lock screen PIN is the one exception. It is known by its `FSB_DevicePin` marker, shows in the owner's list, and is never listed, matched or filled for the agent.
- An import leaves out entries that KeePassXC marks hidden and says so in the preview. It does bring in a lock screen PIN that FSB exported.
- "Let the agent unlock this phone" moved from Settings to the Vault and acts at once. Waking and unlocking are in the release app, and both are off by default. The one-try limit and the switch-off after a failed unlock stay. Deleting the saved PIN turns the switch off.
- Two older faults were fixed. PIN digits typed within one frame are all kept (`PinTyping`). The wake screen asks for the keypad again when stock Android 15 hides it, up to four times (`WakeActivity.ask`).

Checked on the emulator next to the design, dark, and the unlocked tab in light: set up, locked, wrong PIN, lists, PIN shown, the three PIN dialogs, Change PIN, Delete vault, the backup card, import, export, Add login and choosing an app. An agent call got the login of the app in front and never the PIN. A call to a sleeping, locked emulator woke it, typed the PIN and unlocked it in 6 seconds.

Not checked: fingerprint unlock, the states after a failed unlock, an unusable PIN or more than one, the update and lost-key cards, a card fill, and an import that replaces the vault.
