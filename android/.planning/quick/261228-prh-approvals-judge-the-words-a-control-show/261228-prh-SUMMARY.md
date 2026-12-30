---
quick_id: 261228-prh
status: incomplete  # run on the Android 15 emulator, not on a phone
date: 2026-12-30
commits:
  - d9ea373db
---

# Quick Task 261228-prh: approvals judge the words a control shows, and an approved address opens

With Bypass permissions off:

- **A press is judged by what the owner reads on the control.** Its own words count as before. A control with no text of its
  own, as a menu entry, a list row and a Compose button are, is judged by its title and by the short texts in it. The agent
  reads its name from the same functions, so the two cannot drift apart. A bare switch is judged by the title beside it.
- **How the agent presses makes no difference.** A ref, a text and a position are all judged by what the press reaches. An
  element that does not take the press itself, such as a line of text in a row, counts with the control it is in and with
  what stands in its middle, where it is pressed. Of two controls on top of each other it is the upper one.
- **A control counts whole,** also where the keyboard or the edge of the screen hides a part of it, or all of it.
- **What is judged is what is pressed.** A ref finds its control again by the words in it, also after other rows came in above
  it. At a position the window that takes the touch is looked at, which with the keyboard open is not always the one whose
  root is on top. An element that cannot be found, or whose place cannot be read, is not pressed, and the agent is told to
  read the screen again.
- **It is looked at right before the press.** The screen is read first, which takes seconds on a page of many thousand rows.
  A window that is just opening or closing is waited for. What asked nothing is looked at once more, since an app's list of
  its elements is not whole at every moment. Only where reading took more than three seconds it is looked at once.
- **A row that only leads somewhere asks nothing:** "Passwords & accounts", "Permission manager", "Installed apps". There an
  account, a password and a permission count next to a verb, as in "Add account".
- **An allowed press** runs only in the app it was asked about, and only while the words that asked still stand there, by a
  ref as by a position. A price or a clock beside them may go on. The keyboard leaves while the sheet is up, so for up to
  1.5 s such a press waits until what was allowed is back. If that does not come back, nothing is pressed, nothing is asked
  about in its place, and the agent is told that what it would press changed. Stopping a spoken task ends the wait.
- **An address the owner allows opens,** once, and only that one. It waits for no app in front, and opens from FSB's own
  control panel too, where the owner's tap on the sheet no longer keeps the agent. The sheet names the site and the path. The
  query is not shown, and the log has no address. Asking for an address does not count as an attempt.

## Changed beside the plan

- **A control with only a description** is judged by that and by the texts on it. What an app has a control say aloud can be
  something else than what stands on it.
- **What names a bare switch** is the title of its own row. Of what is on its line, every text before the switch counts,
  since nothing tells the title from the rest there. After it only the first one does, with the whole sentence where a link
  stands in it. A title right over the switch counts too, and so does one over a summary that is on the line, also with a
  line's space between the two. With no text on the line it is the nearest one on either side. A title can be a control
  itself. Once a text on the line names the switch, a control or a picture over it is another row's, as in Android's own
  settings. The words on a button or a link beside the switch do not count: they say what that button does, so a tick beside
  "Delete" asks nothing. Two switches in one row share its title.
- **Rows are tested in every mix, not one by one.** Layouts picked by hand had left many out, so `SwitchRowsTest` builds each
  combination of where the switch stands, what its app puts a box around, how long the summary is, how far it is from the
  title and what else is in the row, and lets the edge of the list run through the row. It also states which titles over a
  switch are not found: those further up than one stands over what it names, with a value behind the switch, a space over
  the summary, or a control of their own.
- **A picture is never the title.** Chrome gives the words of a picture as text, so a photo before the title would have taken
  its place, on a switch and on a row.
- **Not every word on a switch names it.** One that says "OFF" or "ON/OFF" itself, as older switches and Android's
  `ToggleButton` do, or has it read aloud, goes by its title all the same. Apps built with Flutter give every text as a
  description, so there the descriptions count, and so does what a row around the switch says itself. A card there can say
  the words of all its rows at once. Each switch in it then goes by all of them.
- **A press on a web page's label** is judged as one on its switch. That is how pages draw a switch of their own, over one that
  is too small to see or hidden from everybody. Its place is that of the label. Nothing tells it from a field's label, so the
  words on one of those count too.
- **An approval is for the words the owner was asked about.** The plan had only the same kind of control. On Android's own
  permission screen every button is of one kind, and only the words tell "Allow" from "Don't allow".
- **Two controls at one point of a web page** both count. Android views and Compose say in which order they are drawn, and a
  web page does not. Neither do apps built with Compose 1.8 or older, so there a tap by position on a button that floats
  over a row can ask for the row's words.
- **An overlay of another accessibility service** counts where it has a control. FSB's own never do.
- **More words for what is done** to an account, a password or a permission count, such as "Share password" and "Give
  permission". "Copy account number" and "Unlock with password" ask nothing.
- **A web link the browser gives a name of its own** is judged by that name, as before. The emulator's WebView names links
  so, and a search result "How to buy a house" asks there. Where a link has no name of its own, its texts count only when
  they are as short as a button's. The guide says that it depends on the browser.
- **A tap by position on the very words** "Your order has shipped" asks, as before. Beside them, by ref and by text it does not.
- **The guide** says that the words FSB looks for are English.

## Checks

| Check | Result |
| --- | --- |
| App unit tests | 2,458 run, none failed, 1 skipped |
| The unsigned release APK, as CI builds it | Builds |
| 354 faults put into the new code, one at a time | The tests notice each. Where one had been missed at first, a test was added, or the code it broke was not needed and is gone |
| README check | Passed for all 14 languages |
| The repository's whole test chain | All 383 commands passed |
| End to end on the Android 15 emulator, through this repository's server | Passed, with the final code |
| Time of a tap, 24 each | By ref 412 ms (448 before), by position 437 ms (445 before) |

**Not seen on a phone:** a real chat app and shop, Samsung's Settings, the phone's own Chrome, and "Permission manager",
whose page did not open on the emulator. `DEVICE-GAP.md` has what was seen and the five checks that are left.

The lines of `LiveTree` that read the words off a live screen run on a phone only, so a test checks their source. They ran on
the emulator.

## Found on the way, and not changed

- The words FSB looks for are English. The guide says so.
- In split screen, a tap by position in the window of an app set to Off asks the owner first when its words ask. After a yes
  the app still refuses, so the question was for nothing.
- In a list whose rows are no elements of their own, the snapshot names a switch by the text after it, which can be the next
  row's title. What asks goes by the switch's own line, so the name the agent reads there can be the wrong one of the two.
