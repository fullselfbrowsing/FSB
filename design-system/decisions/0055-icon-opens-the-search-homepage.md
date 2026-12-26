# 0055. The toolbar icon opens the search homepage where the bar cannot show

- Status: Accepted
- Date: 2026-12-24

It changes one consequence of [0054](0054-heads-up-replaces-the-side-panel.md): on pages Chrome keeps extensions off, the icon opened the control panel.

## Context and problem statement

Clicking FSB opens the autopilot's bar on the page. Chrome keeps extensions off a new tab, its own pages and the Web Store, so the bar cannot be drawn there. The icon opened the control panel instead, and a new tab, where many tasks begin, was the one place a task could not start.

## Considered options

1. Open the homepage of the browser's default search engine with the bar on it, and keep the control panel as a setting.
2. Keep the control panel on those pages.
3. Replace the browser's new tab page with one of FSB's own.

## Decision outcome

Chosen option: 1, by the owner. The user gets the bar from anywhere, on a page they know. Option 3 takes over a page the user chose, and Chrome warns about it.

## Consequences

- **An empty tab is replaced, any other page stays.** On a new tab or a blank one the homepage opens in its place. On Chrome's own pages, the Web Store, or a site that does not answer, it opens in a new tab beside the page, so nothing typed there is lost.
- **It is always a new tab, also in place of an empty one.** A tab that showed the new tab page keeps the keyboard in the address bar after it goes to a site. The user would see the bar and type into the address bar.
- **The setting** is Advanced Settings → Automation Behavior → Toolbar Icon (`fsbIconOpensSearch`), on by default. Off, those pages open the control panel as before. A website gets the bar either way. Its text calls the bar by its name, Heads up, and says once what that is.
- **A new permission, `search`.** No API names the default engine. `chrome.search` always uses it, so FSB starts a search in a tab it is about to close and reads the engine's address from that navigation. The search text is one space. Chromium shows no warning for this permission.
- **No chain of tabs.** If the homepage cannot hold the bar either, for example offline, the icon opens the control panel.
- **MCP-only builds** (Safari, or Chrome with the switch off) have no bar, so the icon still opens the control panel everywhere. The setting is greyed out there, and the Safari build drops the permission. Since [0063](0063-safari-gets-the-autopilot.md) Safari has the bar: its icon opens the control panel only where the bar cannot show, and the setting's card is not shown, because Safari has no search API.

## Evidence

[Heads up surface](../surfaces/heads-up.md) · [Control panel surface](../surfaces/control-panel.md) · `elsewhere` in [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js) · `fsbSearchHome` in [`background.js`](../../extension/background.js) · [`heads-up-controller.test.js`](../../tests/heads-up-controller.test.js)
