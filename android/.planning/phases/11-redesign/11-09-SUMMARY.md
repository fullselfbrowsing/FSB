---
phase: 11-redesign
plan: 09
subsystem: phone-app
one_liner: A card shows its type and spacing as it is typed, and a new card can be read with the camera on the phone.
completed: 2026-12-21
---

# Plan 11-09 summary

- The card number's field shows the brand once the first digits tell it, and the shown number is spaced as the card prints it. An American Express card asks for a 4-digit code. The label row above the field and its help line are gone, as drawn.
- `CardScanScreen` reads the number, expiry and name with ML Kit's bundled text recognition 16.0.1. It runs over the Vault tab in the same window (`PanelCover`), so the number never passes between screens, the capture block holds, and a lock closes it.
- `vault/CardReader` holds the rules: the checksum, a length the brand uses, an expiry that has not passed, a name under the number, and two frames that agree. The security code is never looked for. Frames stay in memory, nothing is logged, and Save Card saves.
- The camera permission is asked for as the screen opens. After a second refusal the button opens Android's settings, under the file pickers' hold, so the vault is still open on the way back.
- The licence list names the new library. Its notices hold all of the barcode scanner's, word for word, so one file covers both.
- The unsigned release APK grew from 60 to 106 MB: the text reader's native code comes for four processor types.

Checked on the emulator next to the design, dark and light: the form, the permission prompt, both refusals, the settings trip, looking, reading, done, the hard-to-read hint and the filled form. Made-up Visa and American Express cards in the emulator's virtual room were read right, and one was saved. Turning the screen off during a scan locks the vault and stops the camera.

Not checked: a real card, the light button (the emulator has none), and a camera that fails to start.
