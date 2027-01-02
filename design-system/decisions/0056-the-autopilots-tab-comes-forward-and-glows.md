# 0056. The autopilot's tab comes forward, and glows when the user is elsewhere

- Status: Accepted
- Date: 2026-12-24

It adds to [0054](0054-heads-up-replaces-the-side-panel.md), which put the autopilot's bar on the page the run works in.

## Context and problem statement

An autopilot task that went on in another tab left that tab in the background. The model chose: `open_tab` and `switch_tab` took an `active` flag from it, and by default the tab stayed hidden. The bar and the pill go with the run, so the page the user was looking at lost them and the work went on out of sight.

The owner asked for three things. The tab the autopilot works in is the one shown, and that is FSB's choice, not the model's. A user who goes to another tab is left there. A tab the autopilot works in behind the user's back glows.

A browser gives an extension no way to style a tab in the tab strip. An extension can reach three things there: the tab's icon, its title and its tab group.

## Considered options

1. FSB brings the run's tab forward until the user goes to another tab. A tab left behind shows an orange ring around its site icon.
2. The same, with the tab marked by an orange tab group.
3. The same, with the tab marked in its title.
4. Leave the tab in the background and mark it only.
5. Keep the model's flag and tell it in the prompt to use it.

## Decision outcome

Chosen option: 1, by the owner, with the ring staying up, steady, after the task ends until the user opens the tab.

A tab group needs the `tabGroups` permission. Chrome warns about it ("View and manage your tab groups") and switches an updated extension off until the user accepts, and a group moves the user's tabs. A title mark is lost when tabs shrink to their icons, and it gets into the history. Option 4 leaves the work out of sight, which was the complaint. Option 5 leaves a rule of the product to a model that may not follow it.

## Consequences

**The tab comes forward**

- **FSB decides.** In the tool list of a run started from the bar, `open_tab` and `switch_tab` take no `active`, and their text says nothing of focus (`WATCHED_TEXT` in [`loop-tools.js`](../../extension/ai/loop-tools.js)). A flag the model sends anyway is dropped. The tab is opened hidden and shown once the run has it, so a tab the run may not take never flashes up. Some errors of the page tools tell a model to bring the tab forward with that flag. In such a run they say instead that the user is elsewhere and stays there, and to try another way or end with `partial_task` (`watchedAdvice`).
- **What counts as the user leaving** (`onActivated` in [`run-attention.js`](../../extension/utils/run-attention.js)): another tab of the run's window comes to the front. Then the run works on behind and its later moves stay there. Coming back to the run's tab turns following on again, and so does the run coming to the tab the user went to. A queued task that starts in a hidden tab starts as left.
- **What does not count.** A tab the run's own call opened, for 3 seconds (`SPAWN_MS`): the browser shows a tab a click opens. And the tab the browser picks when such a tab closes, for 1 second (`CLOSE_MS`). If the run keeps working in its old tab, that tab is back in front at its next call.
- **A popup says nothing about the user.** Every window has an active tab, and Chrome gives a new popup the focus by itself. So a run that goes into a popup is not taken for one the user came along with: whoever left is where they left to, in that window (`leftIn`).
- **Windows.** Tabs change inside the run's window. No window is raised over another app or another window, except when the run moves between two windows and the one it left had the focus. A new tab opens beside the run's tab, in its window, not in the window that had the focus last.
- **Only runs started from the bar.** Nothing changes for MCP clients: their own calls, and a task they start with `run_task`, open tabs in the background unless `active` is set. A coding agent's run started from the bar already brings its tabs forward by its own path (`showUserStartedAgentTab` in [`mcp-tool-dispatcher.js`](../../extension/ws/mcp-tool-dispatcher.js)), and that stays.

**The glow**

- **When.** The bar's state names it (`glow` in `pageState`, [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js)): `working` for an autopilot run or one that starts, `answer` for what it ended with. [`tab-glow.js`](../../extension/content/tab-glow.js) shows the ring while the user is on another tab. An answer is marked until the user has had the page in front of them once. A stopped task and a coding agent's run get no ring. Since [0065](0065-an-outside-agents-tab-glows-too.md) a coding agent's run and its answer are marked as well, and so is a tab an outside agent works in. Since [0089](0089-the-tab-glow-shows-on-the-tab-in-front-and-keeps-one-clock.md) work is marked on the tab the user is on too.
- **The worker says where the user is** (`behind` in `pageState`, set by `look`). The page cannot: from a run's first action until three minutes after its last, FSB keeps its tab drawing, and Chrome then tells the page it is visible wherever the tab is ([`visibility-lease.js`](../../extension/utils/visibility-lease.js)). A page that knows it is hidden, as in a covered window, shows the ring too.
- **Look.** A 32px picture: the site's icon inside a 4px ring in the overlay accent (`--fsb-ov-accent`), with the toolbar icon's corner. For a run, a bright and a 45% picture take turns every 1.2 seconds, the toolbar icon's 2.4-second breathe. For an answer, and under reduced motion, the bright one stays. A browser holds back the timers of a hidden tab, so the breathe is slower there, down to one turn a minute. Since [0064](0064-the-tab-glow-is-the-sites-icon-in-orange.md) the mark is the site's icon itself, redrawn in orange with a glow, and while a run works it takes turns with the site's own icon.
- **The page's icon links are set aside while the ring shows.** A browser may prefer an icon that names its sizes over ours, so their `rel` becomes `icon-aside`, and goes back after. A page that watches its own head sees that change. Our link goes first: Chrome looks at a page's icons again when a link changes, not when one is removed.
- **An icon the page writes to our link is its own** (`adopt`). A page that looks for its icon link while the ring shows finds ours. What it writes there, a mail count for one, moves to its first link. A page that names no icon keeps that link, and the ring gets another.
- **A page that names no icon keeps a link.** A browser does not go back to the site's `favicon.ico` by itself, so our link stays and names it.
- **The ring can outlive the tab.** A tab closed while it glows can keep the ringed icon in the history until the next visit.
- **Only an icon the page may read is drawn.** The page can read the picture in our link. So the page's script loads the icon by the page's own rules (`crossOrigin`), and an icon on another site that does not allow it leaves a dot inside the ring. Since [0064](0064-the-tab-glow-is-the-sites-icon-in-orange.md) the dot has the glow and no ring. The worker could fetch any icon, and a page could then name an address on the user's network as its icon and read back what is there.
- **A page whose policy takes no `data:` pictures** gets FSB's own icon, steady.
- **Recordings leave it out.** Our link carries `data-fsb-overlay`, which the session recorder skips.
- **No new permission, and no new text.** The mark has no words.
- **Safari** is MCP-only and has no autopilot, so none of this applies there. Since [0063](0063-safari-gets-the-autopilot.md) it has one: the task's tab comes forward there too, and the mark on a tab is untested in Safari.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [Overlays surface](../surfaces/overlays.md) · `followTab` and `dispatch` in [`loop-tools.js`](../../extension/ai/loop-tools.js) · `fsbRunAttention` in [`background.js`](../../extension/background.js) · [`run-attention.test.js`](../../tests/run-attention.test.js) · [`tab-glow.test.js`](../../tests/tab-glow.test.js) · [`tab-glow-browser.test.mjs`](../../tests/tab-glow-browser.test.mjs) · "which tab the user is shown" and "what to do about a tab that is behind" in [`agent-loop-pi-e2e.test.js`](../../tests/agent-loop-pi-e2e.test.js)
