---
quick_id: 261224-4zi
status: complete
date: 2026-12-24
commits:
  - 319facc1
  - 798655cf
---

# Quick Task 261224-4zi: list_browsers shows a phone by the name Android shows

- **The name comes with the sign-in**, as `name` in `device:auth`, and not with the answer to `list_browsers`. That answer
  is refused while the phone is locked or shows FSB's own screen, which is what it shows right after pairing.
- **It is kept in `phone-names.json`**, for the reason `phone-endings.json` has: 1.0.0 refuses a binding with a key it does
  not know. A name goes at the first write after its pairing is gone.
- **`deviceName`** is the name, for a connected phone and one that is away. `model` is new, for a connected phone. The id is
  still what a call uses, and the messages that called it a name now call it an id.
- **Known:** a renamed phone shows its new name when it connects again. A pairing made before this has no name until its
  phone connects with app 0.2.0.

| Check | Result |
|---|---|
| Server tests | 551, none failed. Nine are new |
| App unit tests, lint, release build | 1,975 tests, none failed, 1 skipped as before |
| Wi-Fi check with the app's own client | Passed. The server has the name it signed in with |
| This server and the published 1.0.0 on one home | 1.0.0 takes a sign-in with a name, and lists and pairs phones beside the new file |
| Version, packaging, parity, design and plugin checks | Passed |

Not seen on a phone. The steps are in `android/DEVICE-GAP.md`. The owner's phone has a name of
its own in Android's settings, read over adb on 2026-12-24.
