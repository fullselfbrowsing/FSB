---
quick_id: 261225-rqs
status: incomplete  # whether a model looks further is its own doing: the S24 has to show it
date: 2026-12-25
---

# Quick Task 261225-rqs: help every model find things on the phone, without feeding it more

## What was wrong

The owner asked voice for a list of theirs in a shop app. Two tries ended after about four seconds without a tap. The
third opened three wrong pages and tried the search before it found the right one.

- **A snapshot said nothing of what is further down.** It lists what is on screen. Its header says `Scroll: scrollable |
  atTop`, and nothing explained that. The extension's snapshot reaches past the visible part and says how much is below.
- **The phone already held part of it.** A web page hands over its whole document and a plain scrolling screen all of its
  content. Only a list that loads its rows hands over just the rows on screen.
- **Empty sections were printed.** Up to five `(none)` on every snapshot, and the keyboard twice: about 100 characters.
- **`read_page` returns the text of `get_page_snapshot` on a phone**, and the prompt described two different reads.
- **Nothing told a model to look further before it gives up**, or that an app may use another name than the user did.
- **A Back to the same screen was answered with advice to stop.** The third time it got the note for a result that came
  again: "Sending it again will not change anything ... or end with partial_task". That is not true of a Back that went
  somewhere, and it is what a model that tries one page after another runs into. The read of the screen it came back to
  got the same note. Found on the emulator while this was tested.

The log of the owner's run cannot tell whether the entry was below the screen or stood there under another name. Both are
covered.

## What changed

Every agent reads parts 1 and 2, a terminal's too. Parts 3 to 5 are the voice loop's.

1. **One line says that more is further down** (`project/Projector.kt`), while the list the header describes can scroll
   on. It stands after the last line of that list.
   - Names known: `[...content continues below -- scroll down to reach: "Saved items", "Gift cards", and 9 more]`.
   - Names not known: `[...content continues below -- scroll down and observe]`, the extension's marker word for word.
   - A name is a control inside that list which the phone holds, which is not on screen and lies below the list's lower
     edge, within its width. Nearest first, each at most 30 characters, the line at most 240, no refs.
   - Names pass the masks of shown ones. A name that would read as a code or as a masked field is left out.
   - A row cut by the lower edge now has its name. It was a button without one.
2. **A section with no line is not printed**, and the `## Keyboard` section is gone: the header says it. A screen with
   nothing on it prints `## Main Content` and `(none)`.
3. **The same screen is not sent twice in a row** (`autopilot/AutopilotLoop.kt`). A read that returns the text the model
   was sent in this step or the one before is answered: `The screen is as you last read it: nothing on it changed, and its
   refs still apply.` A trim of the history forgets the last read.
4. **The prompt** (`autopilot/LoopContext.kt`): both reads return one text; a line in brackets says when more is further
   down; look further before opening other screens or giving up (scroll, then tabs, menu and search); an app may call a
   thing by another name, so open the closest match.
5. **Two notes, only on need.**
   - A closing call that gives up, from a run that has only read screens and opened apps and in which no call failed, is
     held once and asked to look further. Sent again, it is taken.
   - The 3rd, 5th and 8th Back inside one app gets a note: scroll the screen in front, or use the app's search. It takes
     the place of the two notes above. A read counts as "the same result" only while nothing changed the screen.
6. **Debug mode's log** names each hold and each note by a kind and a count: `autopilot hold kind=look calls=2`,
   `autopilot note kind=back count=3`. A read answered in one line has `saved=<characters>`.

Decided while building:

- The hold needs one successful read of a screen, so a run that did nothing is not asked.
- A `complete_task` whose summary says it could not is asked both questions in one answer.
- A screen shorter than the one line is sent as it is.
- A Back that only puts the keyboard away, or leaves the app, is not counted. `press_key` with `back` counts as Back.
- Whether a Back stayed in its app is the phone's own word, from the screens it read right before and after it. What the
  loop holds as the app in front can be wrong for a moment (see below).

## What a model is fed

| | Before | After |
|---|---|---|
| Prompt, characters | 5,846 | 6,221, and a test holds it under 6,300 |
| Tool list, characters | 22,713 | 22,662 |

Snapshots on the emulator, in characters:

| Screen | Before | After | The line |
|---|---|---|---|
| Settings, top | 915 | 1,081 | eight names and "and 3 more" |
| Settings, middle | 1,038 | 1,043 | four names |
| Settings, end | 1,012 | 902 | none |
| Web page in Chrome, top | 1,860 | 2,013 | 13 names and "and 2 more" |
| Web page, end | 1,924 | 1,814 | none |
| Short web page | 711 | 614 | none |
| Web page of 5,600 cells | 3,407 | 3,374 | the short form, then `[47 more elements not shown]` |
| All apps, a list that loads its rows | 822 | 763 | the short form |

On the web page the line names what is below in the page, and not the skip link, the links of a closed drawer, the chips
of a row that scrolls sideways, or content that is hidden or folded away.

Scripted voice runs on the emulator, characters of all results (of them screens):

- Two reads in one reply and one more in the next: 2,934 (2,751) before, 1,460 (1,277) after.
- A walk that reads the Settings home screen three times: 5,138 (4,307) before, 5,589 (4,870) after. That is 9% more,
  and the cost of this change on a long page that is read again and again.

## What the emulator showed

- A walk through three pages and back: one note, `kind=back count=3`, at the third Back.
- A model that gives up after one look: `hold kind=look` once, then a scroll and a read, then `fail_task` is taken.
- The same screen read again: one line, `saved=541`.
- A run that opens, reads, taps and reads: no note and no hold.

Two small fixes came after these runs and were not run there. A mask is looked at before a name is cut, which has a test.
A local name that hid another got its own.

## Not checked

- **Whether a model looks further.** No real model was asked. By-hand check 9 in `14-HUMAN-UAT.md` has it: three tasks
  on the S24 with Debug mode on, and the exported log.
- A web page inside an app. Only Chrome was read.
- Apps other than Settings, Chrome, the clock and the launcher.

## Found on the way, not changed

- **One `scroll` on a web page moves about a third of a screen**, and the tool says one screen. Reaching something far
  down a page takes several. It is Chrome's own scroll action; Chromium's page action would move a page.
- **The read after an open or a tap can come too early.** Once it read the launcher after `open_tab`. Several times,
  with the Mac under load, it took the status bar for the app in front after a tap, and the result said `app in front:
  app://com.android.systemui`. The Back count no longer depends on it. The model is still told the wrong app there.
- **A tap's effect was twice not seen in time** on the loaded emulator (`outcome=sent`).
- One scroll result said `hadEffect: false` though it scrolled.
- The phone's own guard against a stuck agent counts only actions. The same app opened three times from one home screen,
  with only reads in between, is refused as stuck.

## For whoever merges

The merge with the big-screens change (FSB PR 233) has no conflict in the text. One test of that change pins the section
this one removes: `ProjectorTest.aScreenReadOnlyInPartSaysSo` ends on `## Keyboard\nhidden\n[truncated]\n`. In the one
that merges second it becomes `` ## Main Content\n`e1: text \"Tower\"`\n[truncated]\n ``. With that line the tree of all
seven changes passes its 2,238 tests.
