---
quick_id: 261223-ryv
type: review
depth: deep
date: 2026-12-23
base: 20f2c61
findings:
  critical: 0
  warning: 0
  info: 3
status: fixed
---

# Review of quick task 261223-ryv

The whole diff from `20f2c61` was read, with what feeds the line: who sets the connection's state, when the answers are
recorded and cleared, how the timed ping is sent, and when the app reads that animations are removed. Every row of the
plan's table was then run on the emulator.

What was looked for and not found:

- **An unconnected phone with an orange line.** A stored pairing starts as reconnecting, a drop sets it, and only an
  authenticated connection clears it, so no such state falls through to Bound.
- **Beats from before a drop coming back after it.** Every drop, Unpair and stop clears the answers.
- **A new answer changing what the pen has drawn.** A test holds this for 2,000 random answers in a row.
- **A line that breaks, leaves its box or runs into the next beat.** A test holds this for all 25 shapes.

## Info

### IN-01: the card's notes were half true for FSB off (fixed, c16e6e8)

They said the card with FSB off follows the design's "Unpair, FSB off" page, and that the design has no trace there. The
design has no picture of that card at all, and its line is now the owner's.

### IN-02: a ping around 130 ms goes back and forth between one beat and two (left)

The design's beat is the last level with one beat, so the second starts right above it, as the approved plan says. Each
answer keeps its own shape. Whether a real connection sits there is for the phone to show (`android/DEVICE-GAP.md`).

### IN-03: an answer slower than 2 seconds leaves the line flat between its beats (left)

One ping is timed at a time, so on such a connection the answers come further apart than their beats last.
