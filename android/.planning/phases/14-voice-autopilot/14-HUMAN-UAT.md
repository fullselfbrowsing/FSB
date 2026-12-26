---
status: partial
phase: 14-voice-autopilot
source: [14-VERIFICATION.md]
started: 2026-12-24
updated: 2026-12-25
---

## Current Test

[awaiting human testing]

## Tests

### 1. Sign in with OpenRouter, and separately connect with an API key
expected: The browser opens OpenRouter, and after Authorize says to go back to FSB; the page then shows Connected with the last four characters. A key does the same without the browser. Disconnect removes it
why human: Needs an OpenRouter account
result: [pending]

### 2. "Set a timer for ten minutes" from the home screen, then "make it twenty" while it works
expected: The clock opens before the sentence is over, one timer of 20 minutes runs, and the pill says so in a few words
why human: Real speech, real transcription and a real model; the emulator had scripted ones
result: [pending]

### 3. A question ("what's on my screen"), a task in another app, and a task in another language
expected: A short answer that can be read on the pill; the app you meant; the words in your language on the pill
why human: As 2
result: [pending]

### 4. Stop from the pill, Stop from the notification, Kill, volume down three times, and the power button, each in the middle of a task
expected: The task ends at once, the green microphone sign goes, and nothing more is tapped. After Kill the notification is gone
why human: Seen on the emulator; One UI has its own shade and lock screen
result: [pending]

### 5. A paired agent at work, then voice, then the agent again
expected: No waveform while the agent works. While voice is on the agent is told phone_in_use. After Stop it goes on
why human: Seen with a stand-in terminal; a real one has its own way of trying again
result: [pending]

### 6. A video or music playing, somebody else talking, and a phone call coming in while voice is on
expected: With a video playing on the speaker, FSB hears you over it, does what you say, and the pill does not show the video's words. A video starts no task by itself. Talk among people is passed over. During a call the pill says that another app has the microphone
why human: Needs real sound
result: [pending]

### 7. Touch the screen while a spoken task works
expected: On most phones nothing pauses, because Android reports a touch only with touch exploration on (DEVICE-GAP, C8). With TalkBack on it pauses, and your next words resume it. A double tap on the pill shows Stop and does not resume it
why human: The emulator cannot show the difference
result: [pending]

### 8. TalkBack on the pill and the new Settings pages, large text, Android 11 to 14
expected: The pill reads "Show the stop button", then "Stop autopilot and voice"; the model lists read as radio buttons
why human: Screen readers and older versions were not run
result: [pending]

### 9. Ask for something that is not on the first screen of an app, in three apps
expected: A list of yours in a shop app, a setting far down a page, and a page an app calls by another name than you did. It scrolls, or uses the app's tabs, menu or search, before it opens other pages or gives up, and it ends on the page you meant. With Debug mode on, the exported log shows for each run its calls, at most one `autopilot hold kind=look`, and any `autopilot note kind=back`
why human: Whether a model looks further is the model's doing. The tests and the emulator show only what it is told, and how much (quick task 261225-rqs)
result: [pending]
