---
quick_id: 261225-rqs
mode: quick
phase: quick-261225-rqs
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# Help every model find things on the phone, without feeding it more

The owner, 2026-12-25: asked by voice for a list of theirs in a shop app, FSB gave up twice after one look, and the third
time opened three wrong pages before the right one. The fix is to hold for any app, help the default model, help weak
models a little, and not overfeed the strong ones that use the same harness.

Three rules for it:

- A fact goes into the screen, where every model reads it, and only when it is true.
- Advice comes only when a run shows that it is needed.
- What is added is paid for by taking out what says nothing, and tests pin the sizes.

1. `project/Projector.kt`: while the list the header describes can scroll further, one line after its last element says
   so. It names the controls the phone already holds below the screen (a web page, a plain scrolling screen), nearest
   first, in at most 240 characters and without refs. Where the phone holds none (a list that loads its rows) it is the
   extension's own marker. First measure on the emulator how the three kinds of tree mark what is below.
2. `project/Projector.kt`: a section with no line is not printed, and the `## Keyboard` section goes.
3. `autopilot/AutopilotLoop.kt`: a read that returns the screen of this step or the one before is answered in one line.
4. `autopilot/LoopContext.kt`, `scripts/generate-autopilot-tools.mjs`: the prompt says that both reads return one text,
   and gets two rules: look further before opening other screens or giving up, and take the closest match for a name.
5. `autopilot/AutopilotLoop.kt`: a give-up from a run that only read the screen in front is asked about once, and going
   back again and again in one app gets a note at the 3rd, 5th and 8th time.
6. Tests pin the prompt at 6,300 characters and the line at 240, and that a run which goes straight to its goal is told
   nothing more.

Parts 1 and 2 change what every agent reads from the phone, a terminal's too. Parts 3 to 5 are the voice loop's.

Not in this change: a tap by name that reaches what is further down, how much is below, old screens in the history, the
size of the tool list, the extension's loop, guides for single apps.
