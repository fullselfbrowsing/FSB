---
quick_id: 261223-uld
type: review
depth: deep
date: 2026-12-23
base: 1c1d32a
findings:
  critical: 0
  warning: 7
  info: 0
status: fixed
---

# Review of quick task 261223-uld

The whole diff from `1c1d32a` was reviewed after the first emulator run. Every finding was fixed in `fae5d1b`, with a test
where the computer can run one, and what the fixes changed was run again on the emulators.

## Warnings

### WR-01: a no from Play Protect read as the owner's no
Android gives both the same status. The page went back to rest, and every idle night would have tried the same file
again. It now counts as the owner's only for a question that was shown. Any other marks the version failed and tells the
owner once. Not seen on an emulator, whose Play Protect let every build through.

### WR-02: a tapped install could end without a word
The owner taps Install and leaves FSB before Android's question. The notification for that version had been shown, so
nothing came. It comes again now. Seen on Android 11.

### WR-03: Install without its size after a failed download
The size stood in the line that a problem replaces. It stands on the Install row now, and a problem of the daily look,
which nobody asked for, does not stay on the page.

### WR-04: "FSB is now" taken away by the next look
It shared its notification with "is ready", which a look that finds nothing newer clears. They are two now. Seen on
Android 15.

### WR-05: one bad read gave a version up for good
A file that went bad while it waited, or could not be read once, marked the version failed. The waiting file is hashed
again. A bad one is deleted and brought again, and the release's own file that cannot be read stays for another try.

### WR-06: an agent that only reads was not at work
A read takes no lease on the phone. The last call of any agent counts now, and so do the wake, the unlock and the relock
of a locked phone. Seen on Android 15: an update waited after a single read, and went on when the task ended.

### WR-07: an unexpected error left "Downloading" on the page
Its button would have stayed off until FSB restarted. The page goes back to rest and says the install failed.
