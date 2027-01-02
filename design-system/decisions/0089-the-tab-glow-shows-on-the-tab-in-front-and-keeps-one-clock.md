# 0089. The tab glow shows on the tab in front too, and keeps one clock

- Status: Accepted
- Date: 2027-01-01

It changes when the mark of [0056](0056-the-autopilots-tab-comes-forward-and-glows.md) and [0065](0065-an-outside-agents-tab-glows-too.md) shows, and when its two pictures change. The pictures themselves stay as [0064](0064-the-tab-glow-is-the-sites-icon-in-orange.md) has them.

## Context and problem statement

0056 marked a tab only while the user was on another one. Each marked tab counted its 1.2 seconds from its own start, so several of them changed out of step. The owner asked for the mark on the tab they are on as well, and for all tabs to flash together.

They first asked for a fade in place of the swap. Chrome collects the changes of a tab strip for 200 ms and draws the last one (`kUIUpdateCoalescingTime` in Chromium). Measured in Chromium 156, 24 pictures a second became 4.9. A fade of about four pictures a second was shown to the owner, who kept the swap.

## Considered options

1. The swap as it is, on the tab in front too, timed by the computer's clock.
2. The same, with the worker telling every tab when to change.
3. A fade of about four pictures a second.

## Decision outcome

Chosen option: 1, by the owner. All tabs are on one computer, so they share a clock already. Option 2 sends a message to every marked tab at every beat and stops when the worker does. Option 3 changes the page's head five times as often, which FSB's own waits for a quiet page would have to learn to ignore.

## Consequences

- **Work is marked wherever the user is.** An autopilot run, a coding agent's run and an outside agent mark their tab in front and behind. An answer is marked as before: only behind, until the user has had the page before them. In front the answer itself is on the page.
- **The time of day says which picture is due** (`lit` in [`tab-glow.js`](../../extension/content/tab-glow.js)), and each beat is set for the clock's next multiple of `SWAP_MS`. A mark may therefore begin with its low picture.
- **The tab in front changes 100 ms after the beat** (`LATER_MS`). Chrome draws a window's tab strip 200 ms after the first change, with all that came by then. macOS holds the timers of a tab behind back by up to 200 ms, also of one that is kept active, and no kind of timer escapes it (Chrome 156 and 159). On the beat, the tab in front would start Chrome's wait too soon for the late ones. In a real tab strip whose tabs behind were given that lateness, more than half of the beats took two redraws that way, and each took one with the 100 ms.
- **A tab the browser slows may be late.** A hidden tab that FSB does not keep active gets its timers once a second, later once a minute. It shows the picture that is due when it wakes. A tab an agent works in is kept active, so this is mostly the tab a coding agent's task was started from. A minute is exactly 25 rounds of the two pictures, so a tab woken once a minute would find the same one due each time and stand still: unmarked, or like an answer. Chrome runs a page's timers as set for three seconds after the page changes its icon (`kTimeToInhibitIntensiveThrottlingOnTitleOrFaviconUpdate` in Chromium), and the same address set again does not count. So a hidden tab whose due picture is up already gets the other one first and then that one, in one step (`tick`). Five minutes after the user has left it, such a tab may still stand for up to a minute, until Chrome first wakes it.
- **A page that is left gets its own icon back first.** The history keeps the icon a page had as it was left. A run in front passes through many pages, and each would have kept the orange one. So the mark goes at `beforeunload`; at `pagehide` it is too late. If the page stays, the mark is back after five seconds (`STAY_MS`).
- **Known gaps.** A tab closed while it is marked can still keep the orange icon in the history until the next visit. So can a page whose next page comes almost at once or takes over five seconds, and the addresses a single-page site passes through.
- **A start that a restart of the worker cuts off is told to its page.** The page went on showing a task at work, and its tab would now flash in front of the user.
- **Safari is as 0070 has it:** a sign before the title, and only on a tab behind.
- **Unchanged.** The two pictures, the pace, reduced motion, who is marked and how the page's icon links are set aside. No new permission, no new text and no new token.

## Evidence

[Overlays surface](../surfaces/overlays.md) · [Heads up surface](../surfaces/heads-up.md) · `refresh`, `lit`, `wait` and `leaving` in [`tab-glow.js`](../../extension/content/tab-glow.js) · `ready` in [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js) · [`tab-glow.test.js`](../../tests/tab-glow.test.js) · [`tab-glow-browser.test.mjs`](../../tests/tab-glow-browser.test.mjs) · [`heads-up-controller.test.js`](../../tests/heads-up-controller.test.js)
