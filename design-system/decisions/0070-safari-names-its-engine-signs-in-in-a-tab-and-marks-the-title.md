# 0070. Safari: a search engine the user names, a sign-in in a tab, and a mark in the title

- Status: Accepted
- Date: 2026-12-26

It fills three gaps [0063](0063-safari-gets-the-autopilot.md) left in Safari, after the owner's first test on a Mac, and gives [0055](0055-icon-opens-the-search-homepage.md) and [0064](0064-the-tab-glow-is-the-sites-icon-in-orange.md) their Safari forms.

## Context and problem statement

The owner ran the first builds with the autopilot and asked for three things Chrome has. Each rests on something Safari does not offer an extension:

- **The icon.** Where the bar cannot show, Chrome's icon opens the homepage of the user's search engine, by `chrome.search`. Safari has no such API and tells an extension nothing about its engine. The icon opened the control panel, there was no setting for it, and on a page that had not loaded nothing happened for five seconds.
- **Sign in with OpenRouter.** It ran on `chrome.identity`, which Safari does not have.
- **The tab glow.** The mark is drawn into the page's icon. Safari asks a page for its icon once, as the page finishes loading, and a change after that is not seen. WebKit gives the app no word of one, which a test of WebKit alone shows. An icon of FSB's in place at that moment would also stay in Safari's bookmarks and history for that address.

## Considered options

For the icon: the user names the engine; always the control panel; one engine for all. For the sign-in: OpenRouter's page in a tab with an answer to `localhost`; OpenRouter's code shown for the user to copy; a page on FSB's site that passes the code on. For the tab: a sign before the title; nothing.

## Decision outcome

Chosen: the user names the engine, the page in a tab, and a sign before the title.

One engine for everybody would be wrong for many. Copying a code is one more step for the user, and a page of FSB's would put every user's code on a server that has no need of it. A title is the one thing in a tab Safari does follow.

## Consequences

- **The Toolbar Icon card is in Safari too**, with a list under its switch: Google, Bing, DuckDuckGo, Ecosia and Yahoo, the engines Safari itself offers (`SEARCH_ENGINES` in [`platform-adapter.js`](../../extension/utils/platform-adapter.js), saved as `fsbSearchEngine`). Google until the user picks, as in Safari. The switch is on by default, as in Chrome, so the icon now opens the engine's homepage on the Start Page. A homepage the user keeps FSB off opens the control panel.
- **No tab is closed for it.** Safari gives no address for a site FSB is not allowed on, so a tab without one may be a page the user needs. In Chrome an empty tab is replaced.
- **A click has two to three seconds.** Safari may leave a call open where Chrome refuses it, so each step towards the page has a limit, and a page that did not load is told by its document. More clicks meanwhile are the same click.
- **The sign-in opens a tab** beside the control panel. OpenRouter sends the code to `http://localhost` on a random port from the range no service is assigned. FSB reads the address as the tab leaves for it, closes the tab and goes back to the panel (`tabFlow` in [`openrouter-sign-in.js`](../../extension/utils/openrouter-sign-in.js)). Nothing listens at that address. The code is of no use without the verifier, which stays in the panel. FSB needs access to `localhost` for this, and the click asks for it where Safari has not granted it.
- **The mark is a half circle before the title while someone works in the tab, and a full one for an answer.** It comes and goes by the same rules as the glow. It is not orange and does not take turns: a title has no colour, and Safari writes each new title into its history. The page's title is put back before the page goes.
- **FSB reads titles without the sign**: the content scripts through their own view of `document.title`, the worker through `FsbPlatform.pageTitle`. A page's own script sees it, and so does `execute_js`.
- **A typed task asks which engine runs it, and Safari answers.** The gate that keeps coding agents out of Safari refused that question too, so every typed task ended on the card "Agent offline". Only spoken tasks ran. A refusal that names no reason is now shown in its own words.
- **Open on a Mac:** whether Safari shows the sign in the tab strip, and the whole sign-in with OpenRouter's own page (V19 and V25 in [FSB for Safari](../../safari/README.md)).

## Evidence

[Heads up](../surfaces/heads-up.md) · [Control panel](../surfaces/control-panel.md) · [Overlays](../surfaces/overlays.md) · [`background.js`](../../extension/background.js) `fsbHeadsUpDeliver`, `fsbHandleDelegationCommand` · [`heads-up-controller.js`](../../extension/utils/heads-up-controller.js) `openElsewhere`, `iconClicked` · [`options.js`](../../extension/ui/options.js) `configureSearchEngine` · [`tab-glow.js`](../../extension/content/tab-glow.js) `titleMark` · [safari-autopilot.test.js](../../tests/safari-autopilot.test.js) · [openrouter-sign-in.test.js](../../tests/openrouter-sign-in.test.js) · [tab-glow.test.js](../../tests/tab-glow.test.js) · [FSB for Safari](../../safari/README.md)
