---
quick_id: 261225-mdm
mode: quick
phase: quick-261225-mdm
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# Voice hears you over the phone's own sound

The owner, 2026-12-25: with a video playing, the pill showed the video's words, and FSB did not listen to them.

1. `voice/Microphone.kt`: open the microphone for a call (`VOICE_COMMUNICATION`) while the phone plays sound, and for
   speech (`VOICE_RECOGNITION`) the rest of the time. `EarChoice` decides, asked twice a second.
2. Debug mode's log says which way it is open, and whether a sentence was heard while the phone played sound.
3. Tests, the guide, and by-hand check 6.

Not in this change: turning the video down while voice is on, and how a sentence heard over sound is sorted.
