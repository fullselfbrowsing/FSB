# Heads up

Status: current. It replaced the side panel and the popup ([decision 0054](../decisions/0054-heads-up-replaces-the-side-panel.md)).

## What it is

Heads up is where people use the autopilot: on the page it works on. Clicking FSB in the toolbar opens a text box at the bottom of the page. The [status pill](overlays.md) shows the run, and opens into the same box to steer or stop it. Answers, conversations and questions open in one card above it.

Heads up is its name on screen too, by the owner. Copy that talks about the bar calls it Heads up and never "the autopilot bar"; where people may not know the name yet, it says once what it is ("Heads up, the autopilot's bar on the page"). The name stays English in every locale. FSB is still the product, and the autopilot is what works on the task.

| Part | Where | What it does |
|---|---|---|
| The bar and its round buttons | [`content/heads-up.js`](../../extension/content/heads-up.js), on the pill of [`visual-feedback.js`](../../extension/content/visual-feedback.js) (`setBar`, `showEnd`, `pin`) | draws the worker's state, reports presses |
| The text box and the card | [`ui/heads-up.html`](../../extension/ui/heads-up.html), [`.css`](../../extension/ui/heads-up.css), [`.js`](../../extension/ui/heads-up.js), one extension frame each | what the user types and reads |
| The state | [`utils/heads-up-controller.js`](../../extension/utils/heads-up-controller.js), in the service worker | one entry per tab: draft, queue, run, answer, card |
| The mic | [`utils/voice-session.js`](../../extension/utils/voice-session.js) in the worker, [`offscreen/voice-host.js`](../../extension/offscreen/voice-host.js) in the offscreen document, and in Safari in the worker too | who may listen and with which engine; the microphone itself |
| Conversations | [`utils/conversation-log.js`](../../extension/utils/conversation-log.js), [`utils/tab-conversations.js`](../../extension/utils/tab-conversations.js) | the saved messages, and which conversation a tab is in |

- **How it opens.** The toolbar icon (`onIcon`): it opens the bar, and closes it when it is open. A press on the pill does the same (`tap`).
- **Where the bar cannot open.** Chrome keeps extensions off a new tab, its own pages and the Web Store. An XML document, and a page whose sandbox stops the frame's script (`blocked`), cannot hold the bar either. There the icon opens the homepage of the browser's default search engine with the bar on it (`elsewhere`): in place of an empty tab, and in a new tab beside any other page. With **Toolbar Icon** off in Advanced Settings, or when there is no homepage to open, it opens the [control panel](control-panel.md) ([decision 0055](../decisions/0055-icon-opens-the-search-homepage.md)). Safari has no search API, so its user names the engine on the Toolbar Icon card (`chosenHome`). The homepage opens beside the page there, and no tab is closed: a tab without an address may be a site FSB is not allowed on. Each step towards the page has a time limit in Safari, which may leave a call open where Chrome refuses it ([decision 0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)).
- **Under Enterprise mode there is nothing to ask.** The boxes close and keep their text as a draft, the mic closes, the runs stop, and the icon opens the control panel (`autopilotOff`, [decision 0069](../decisions/0069-enterprise-mode-turns-the-autopilot-off.md)). An answer stays until the user closes it. A replay that an MCP client asked for still brings its approval card. An outside agent keeps its pill, with Stop.
- **The page never gets the text.** Keys typed in a page's own document reach its listeners, shadow roots included ([0009](../decisions/0009-secret-input-in-extension-frame.md)). So the box and the card are extension frames. A frame shows nothing until the worker accepts its token, which the content script gets for the frame it made and hands over on a private message port. A page that embeds the file gets an empty frame.
- **The page cannot press anything.** The shadow root is closed, a click the page makes up is ignored (`isTrusted`), and buttons that approve something wait until the card has been in plain sight for 400ms (`ARM_MS`).
- **State outlives the page.** A navigation ends the frames, so the worker keeps the draft, the answer and the conversation and sends them to the next page as soon as it begins to load (`restore`). When a run moves to another tab, the bar goes with it, and its pill leaves the old tab.
- **The run's tab is the one in front.** FSB brings the tab an autopilot run works in forward in its window, with the bar on it as it loads (`fsbRunAttention` in [`utils/run-attention.js`](../../extension/utils/run-attention.js), told by `followTab` in [`ai/loop-tools.js`](../../extension/ai/loop-tools.js)). The model has no say: in such a run `open_tab` and `switch_tab` take no `active`. A user who goes to another tab is left there, and the run works on behind. Coming back to its tab turns following on again, and so does the run coming to theirs. A popup the run goes into does not: Chrome gives it the focus by itself. A tab the run's own click opened, and the one the browser shows when such a tab closes, are not the user leaving. No window is raised, except when the run moves between two windows and the one it left had the focus. Nothing changes for MCP clients and the tasks they start, nor for a coding agent's run, which brings its tabs forward by its own path ([decision 0056](../decisions/0056-the-autopilots-tab-comes-forward-and-glows.md)).
- **A task can close tabs in its window**, when the user asks for that: several at once, a new tab or the browser's own pages included. FSB keeps four open whatever the model asks: the tab the task works in, the tab the user is looking at, a tab another task or agent uses, and every tab of another window (`closeTabs` in [`ai/loop-tools.js`](../../extension/ai/loop-tools.js), [decision 0060](../decisions/0060-the-autopilot-closes-tabs-signs-in-and-changes-settings.md)). No card asks first. A page with unsaved changes asks in its own dialog, and the answer is the user's.
- **A tab at work glows.** The tab of a run, the autopilot's or a coding agent's, shows its site icon in orange, with a glow: the [tab glow](overlays.md#what-it-is). While the run works it takes turns with the site's own icon, on the tab the user is on as well, and in step with every other marked tab ([decision 0089](../decisions/0089-the-tab-glow-shows-on-the-tab-in-front-and-keeps-one-clock.md)). For its answer it is steady, and only on a tab left behind, until the user opens it. The page learns it from `glow` and `behind` in its state (`pageState`). The worker sets `behind` (`look`), because Chrome tells a page an agent works in that it is visible wherever its tab is. A stopped task gets no mark. A tab an outside agent works in glows as long as the agent's pill lasts, with no mark for an answer (`outside`, [decision 0065](../decisions/0065-an-outside-agents-tab-glows-too.md)). For that the page gets the mark alone, never a state, which could take the pill from the agent. In Safari the mark is a sign before the tab's title ([decision 0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)).
- **The mic is off the page.** The offscreen document holds the microphone, so a page's policy cannot block it and a navigation does not end it. The page and the frames never hear the audio: the frame sends "the mic was pressed" and gets words back as the box's draft ([decision 0057](../decisions/0057-the-mic-comes-back-inside-heads-up.md)). Safari has no offscreen document. There the microphone is that of FSB's Mac app, which the worker reads over native messages ([`utils/native-mic.js`](../../extension/utils/native-mic.js)). The same host runs in Safari's worker (`inWorker`), joined to the session by a pair of ports, and macOS asks for the microphone, once. The words are written with the user's own OpenRouter or OpenAI key, or on the free trial without one ([decision 0071](../decisions/0071-a-free-trial-is-the-default-provider.md)): only the browser's speech recognition is not offered in Safari (`NATIVE_WITHOUT` in [`voice-models.js`](../../extension/utils/voice-models.js)). `SAFARI_VOICE_INPUT` in `platform-adapter.js` is the switch for the mic in Safari's bar ([decisions 0063](../decisions/0063-safari-gets-the-autopilot.md) and [0066](../decisions/0066-safaris-bar-gets-the-mic.md)).
- **A link can turn out to be a download.** Then the page stays, so an open bar or answer goes only with the page itself (`FSB.headsUp.up` in the `beforeunload` listener). A page left that way loads again on Back.
- **A page's modal dialog takes the bar in.** It makes everything outside it dead to the mouse and paints over it. While one is open under the pill, the pill's host lives inside it (`reach` in [`pill-placement.js`](../../extension/content/pill-placement.js)), moved with `moveBefore` so its frames keep running. Before Chrome 133 the frames load again.
- **Who gets what.** A run started here can be steered and stopped. An outside agent's run (Claude Code and others, over MCP) gets Stop only.
- **Safari has the same bar** ([decision 0063](../decisions/0063-safari-gets-the-autopilot.md)). Its model calls run in the service worker, because Safari has no offscreen document: the Safari build loads the provider bundle there, and [`agent-loop-pi.js`](../../extension/ai/agent-loop-pi.js) reaches it through a pair of ports in the same worker ([`utils/port-pair.js`](../../extension/utils/port-pair.js)). The engine is always an API provider, and `run_task` from an outside agent is refused. Safari writes FSB's address with capital letters in one place and small ones in another, so the bar (`frameOrigin`) and the controller (`pageAddress`) compare the two without regard to that.

Boards: "Autopilot redesign" in [sources.md](../sources.md).

## Palette and tokens

The overlay family, `--fsb-ov-*` in [`overlay.css`](../tokens/overlay.css). Never `#ff6b35` or `--fsb-*`.

| Use | Token | Value |
|---|---|---|
| Pill, buttons, card | `--fsb-ov-pill-surface`, `--fsb-ov-pill-shadow` | `#000000` with a 1px ring and `0 8px 32px` black at 40% |
| Ring of the open bar and the buttons | `--fsb-ov-bar-ring` | orange at 60% |
| Text, quiet text | `--fsb-ov-pill-text`, `--fsb-ov-pill-muted` | `#f1f5f9`, `#94a3b8` |
| Send with text in the box, main buttons | `--fsb-ov-accent` with `--fsb-ov-on-accent` | `#ff8c00` with `#0b0b0d` on it |
| Focus, links | `--fsb-ov-focus` | `#ffb45c` |
| Mic, mic while it listens | `--fsb-ov-pill-muted`, `--fsb-ov-recording` | `#94a3b8`, `#ef4444` |
| Buttons and rows, hover, lines | `--fsb-ov-fill`, `--fsb-ov-fill-hover`, `--fsb-ov-line` | white at 8%, 13%, 14% |
| Done, partial, failed | `--fsb-ov-done`, `--fsb-ov-guarded`, `--fsb-ov-error` | `#34d399`, `#f5a524`, `#f87171` |

- **Two places hold copies.** A shadow root and an extension frame cannot read these variables. `content/heads-up.js` writes the values into its stylesheet, and `ui/heads-up.css` lists them on `:root`, each with a comment that names its token. `checkOverlayTokens` in [`verify-design-system.mjs`](../../scripts/verify-design-system.mjs) fails when a copy differs.
- **Type.** `500 13px system-ui` for the box and the card, 19px lines for answers. Labels, times and code use the platform monospace stack ([0012](../decisions/0012-platform-mono-for-technical-text.md)); labels are 9.6px capitals at 0.16em, like the pill's agent name.

## Anatomy

- **The bar.** The pill grows to 320px wide (`PILL_BAR_W`), less on a page too narrow for it and its buttons (180px at least), and 44px tall. The box grows a line of 18px at a time to six lines, then scrolls.
  - **Ask:** the box alone fills the pill.
  - **Steer:** one line of the run's status stays on top, and the box sits below in a field of its own (white at 6%, radius 12).
- **The mic** (`#mic`), at the end of the box while voice input is on: a 16px outline in a 36px circle, with a 44px press area. While it listens it is a 20px red square, with five level bars (`#level`, `aria-hidden`) before it that beat faster while they hear a voice. A press leaves the keyboard in the box. In voice mode the square says that it ends the whole of it, and with the box closed the level is on the [pill](overlays.md#anatomy).
- **"Listen to everyone"** (`#everyone`), a row of 44px over the box with a line under it, while FSB listens to whoever started ([decision 0088](../decisions/0088-voice-can-listen-to-one-voice.md)). It lets everybody be heard until the mic goes off, and goes. It takes a press once it has stood for a moment, since it can come up under the pointer. With Only me it is never there: only the Control Panel changes that.
- **Round buttons** (`.hu-orb`), 44px, 8px from the pill and from each other:

| Button | Shown | Does |
|---|---|---|
| Control panel (sliders) | while the bar is open | opens the control panel |
| History (clock) | while the bar is open, in Chrome | opens or closes the list of conversations |
| Send (up arrow), Steer (turn arrow) | while there is a text box | sends the text; orange once the box has text |
| Stop (square) | while a run works | stops it |

  At a center position, control panel and history are on the left, and send and stop on the right. In a corner all of them are on the inner side.
- **The card** (`.hu-card`), 8px above the pill, or below it at a top position. It is 320px wide, or 480px for an answer with a table, code, a chart or a diagram. The list grows to 356px, the others to 440px, then the card scrolls. It has the pill's look with radius 18. The card is above the pill and its soft shadow is an element of its own below it (`.hu-shade`): Chrome counts even another element's shadow as covering the card, and the approve buttons would never wake.

| Card | Holds |
|---|---|
| Result | the answer as Markdown, steps and time; for a partial or failed run, Try again, and Open settings when the provider refused |
| Conversations | this tab's conversations, then "earlier" ones; a dot in the outcome's colour, title, age, outcome, steps. A task that still works has a grey dot and no outcome; one that never started is not listed |
| Conversation | the messages, the last run's steps folded, and New chat, Watch, Replay, Delete |
| Not started | why a task could not start, such as a provider without its key, with Try again and Open settings, or a command to copy. A free trial that is used up says so here before anything runs, with Open settings first; one that is temporarily paused, or refused for the day, says so when the task that met it ends, and names no date ([decisions 0071](../decisions/0071-a-free-trial-is-the-default-provider.md), [0084](../decisions/0084-complimentary-credits-can-pause-for-a-day.md) and [0086](../decisions/0086-complimentary-credits-have-no-time-limit.md)) |
| Permission | "Let $NAME$ control this browser?" for a task handed to a coding agent |
| An agent's run | its last calls and Stop |
| Tab in use | which agent holds the tab, and Take control |
| Voice input | where the audio goes, before an engine's first use, with Start listening; or why the mic went off and which engine is next, with Open settings when a key was refused or the free trial is over. On the free trial the first card says that the words go through FSB's server to OpenRouter and that FSB keeps neither the audio nor the text, and a refusal of the trial uses the lines of Not started. Voice mode has a first card of its own: the mic stays on, where the words go, and how to end it. In Safari the card speaks of the Mac: the microphone is off for FSB, with **Open System Settings**; FSB's Mac app did not answer; the microphone could not be opened. One more says that neither a key of the user's nor the free trial can write the words, with Open settings ([decision 0066](../decisions/0066-safaris-bar-gets-the-mic.md)). With **Only me** there are two of their own: the browser's speech recognition can't tell voices apart, so a key or the credits are needed, with a button to Advanced Settings where the user picked that recognition and to API Configuration otherwise; and FSB can't check the saved voice, so it hears nobody, with a button to **Your voice** in the Control Panel ([decision 0088](../decisions/0088-voice-can-listen-to-one-voice.md)) |
| Replay | what a replay would do, and Approve replay; or a step whose outcome is unclear, with Retry, Skip and Stop |

  Every card has a close button except the list, Tab in use, a live agent's run and a paused replay. The last one needs an answer.
- **A card goes with what it belongs to** (`cardUp`): a run, an answer or the open bar. A card with only the bar behind it, such as an opened conversation, Permission or Not started, hides when the bar closes and is back when it opens. A request that came on its own stays until it is answered: an MCP client's replay, or a replay that paused. With no run beside it, the pill says "Waiting".

## States

| State | On the page | Ends when |
|---|---|---|
| Idle | nothing | the icon is clicked |
| Ask | the box and the round buttons; the placeholder says what to do | text is sent, Escape, a click elsewhere, or the icon. The draft stays |
| Listening | the mic is a red stop square, the level moves, the empty box says "Listening..." | the mic is pressed again, 8 seconds pass without speech, the text is sent, or the bar closes |
| Voice mode, nothing at work | the pill with its level, "Listening" and no time | a sentence starts a task, or voice mode ends: the red square, a goodbye, 5 minutes of quiet, or the tab, the setting or the key goes. After quiet the pill says so for 3 seconds |
| Listening to one voice, somebody else speaks | nothing: the level, the words and the pill stand as if nobody spoke, and a card that is up is not drawn again | |
| Voices can't be told apart | "Can't tell voices apart" for 4 seconds, on the pill's status line. With the bar open and nothing at work the empty box says it, or a line over a box that holds text | the 4 seconds are over, or the user's own words come |
| Voice mode, user speaking | the level beats faster and the user's words have the pill's line, at most the last 120 characters | the sentence ends: "Got it." with what changed, or the task's status |
| Running | the pill as in [overlays](overlays.md#states) | the run ends, or the pill is pressed |
| Steer | the status line, the box, Steer and Stop | as Ask |
| Waiting | the pill says "Waiting" with no time, under a request that came on its own | the request is answered |
| Browser's box open | "Leave site?", or a page's own message or question. The page stands still, so the pill, the bar and the tab glow stay as they were | the user answers the box. The task waits, ten minutes at most. In Safari FSB cannot see the box: a step waits 150 seconds at most, on the task's own time |
| Done, partial, failed | the pill shows the outcome, the time and one line; the Result card stays | the card is closed. A press on the pill asks a follow-up |
| Done, voice mode, nothing to tell | the pill says Done with the time; no card | the next task, or voice mode ends |
| Stopped | "Task stopped"; a box with unsent text in it stays open | 3 seconds pass; in voice mode "Listening" follows |
| Locked | the box is read-only and names the agent that uses the tab; the Tab in use card is up | Take control, or that agent ends |

- **Sending.** Enter sends, Shift+Enter makes a new line. While a run works, Alt+Enter (Option+Enter on a Mac) queues the text as the next task. The same holds while a task is still starting: Enter gives the message to that task (`held`), which reads it before its first step. A coding agent takes no messages once it starts, so what was sent before then joins its task, and a later message waits as the next one. Its run has no box, but a box with unsent text in it stays until the text is sent or the bar closes.
- **Dictation.** Press the mic, speak, press it again: the words are in the box, after what was there, and the user sends them. With the user's own key they show while the user speaks; two transcripts in a row have to agree on a word first. An edit in the box while the mic listens is kept, and later words follow it. The engines and their order are in [`voice-models.js`](../../extension/utils/voice-models.js).
- **One voice** (`voiceListenTo`, [decision 0088](../decisions/0088-voice-can-listen-to-one-voice.md)). In dictation and in voice mode FSB can listen to whoever starts, or to the user's saved voice. The setting is in the [Control Panel](control-panel.md#states), in Chrome builds that carry the speaker model. What another voice says is not sent and does nothing. The user's own first words then show about a second and a half later, once the voice is known. A sound of under a second while a task works, or while the last sentence may become one, is written down whoever made it, and can only stop the task.
- **Voice mode** (`voiceContinuous`, [decision 0058](../decisions/0058-voice-mode-keeps-listening.md)). The mic stays on when the box closes, through tasks, answers and navigations, and follows its task to another tab. With nothing at work, three agreed words start a task, which may only look at the page until the sentence is complete. A box with unsent text in it stays open meanwhile, as the steer box, so the user's keys never go to the page. While one works, a sentence corrects it, stops it or waits as the next one; one that is not meant for FSB changes nothing, and neither does an "okay" or a "thank you". An answer is one or two short sentences, or a short line for each thing asked for ([decision 0061](../decisions/0061-a-spoken-task-answers-in-a-few-words.md)), and stays up until the next task. A task that only did something, such as opening a page, has no answer card ([decision 0059](../decisions/0059-a-spoken-task-that-only-does-something-shows-no-card.md)). Typed text works as ever, with the user's own model.
- **Text a run did not take comes back.** A message the run never read goes back into the box in front of any draft, with a line in the card. So does a queued follow-up when its task is stopped, fails, is cut off or finishes only in part. They never run on their own: only a finished task is followed by the queued one. A task that does not start gives back all of its text: the task, the messages sent meanwhile and the queued follow-up, in that order.
- **Follow-ups.** While a Result or an opened conversation is up, the box continues it. Closing the card starts a new conversation. A conversation opened while a task runs or starts can only be read: that task has its own.
- **Typing hold** (`hold`). While the user types in the steer box, a call that needs the keyboard waits, up to 60s after the last key (`TYPING_IDLE_MS`), and the pill says "Waiting while you type". A call that acts on the page without the keyboard waits for a 600ms pause, 5s at most. Reads go on. After a click by the run, the focus goes back to the box.
- **A sheet comes first.** While the vault's sheet asks on a tab, the icon does nothing there.
- **A box of the browser's is the user's to answer.** "Leave site?" and a page's `alert`, `confirm` or `prompt` stop the page until somebody answers, and FSB never does. The task waits with its clock stopped (`watchBoxes` in [`ai/loop-tools.js`](../../extension/ai/loop-tools.js)), then goes on from what the user chose. After Stay it does not leave that page again. With no answer for ten minutes it works in another tab, or ends and says what it waited for. Nothing can be drawn on the page meanwhile, so the box has to speak for itself ([decision 0062](../decisions/0062-the-autopilot-waits-when-the-browser-asks.md)).

## Motion

| Part | Timing |
|---|---|
| Pill to bar and back | the pill's own shape curves: grow 0.52s `cubic-bezier(0.5, 0, 0.15, 1.22)`, shrink 0.42s. The box fades in over 0.3s after 0.2s |
| Round buttons | out from behind the pill in 0.42s, `cubic-bezier(0.3, 1.5, 0.5, 1)`, from 30% scale and a 6px blur, after 0.3s; the outer ones 0.1s later. Back in 0.3s |
| Card | 0.46s, `cubic-bezier(0.5, 0, 0.15, 1.22)`, from 8px lower, 96% scale and a 4px blur; out in 0.26s |
| Mic while it listens | the square breathes in 1.4s, the level bars beat in 0.9s, and in 0.42s while they hear a voice; on the pill too |
| Leaving | the bar fades in one beat of 300ms (`PILL_QUICK_EXIT_MS`); the pill's own exit is in [overlays](overlays.md#motion) |

The overshoot is the recorded exception in [0054](../decisions/0054-heads-up-replaces-the-side-panel.md). **Reduced motion:** no transitions; everything appears and goes at once. The mic does not breathe and its level stands still.

## Copy and i18n

- **Helpers.** The bar uses `ov(key, english, subs)`. The frame uses `say` for its own keys and `line` for sentences other surfaces share, found by their English text in the exact maps.
- **Keys** start with `headsup_`, in every catalog.
- **Reading direction.** The frame takes `dir` from the interface language, and its layout uses logical properties. In Hebrew and Arabic, what the user and the model wrote reads in the direction of its own script, and commands and code stay left to right ([decision 0037](../decisions/0037-hebrew-and-right-to-left-layout.md)). The bar on the page keeps its geometry in every language: it follows the corner the user docked the pill to.
- **Not translated:** what the user and the model wrote, step labels a page named, agent names and codes. They carry `translate="no"` or show as sent.
- **The gate.** [`verify-extension-copy.mjs`](../../scripts/verify-extension-copy.mjs) lists the frame's page and script and the content script in `SCOPE`.

| Where | English |
|---|---|
| Placeholders | "Ask FSB to do something on this tab", "Steer: add or change an instruction", "Ask a follow-up", "$NAME$ is using this tab", "Listening..." |
| Status line | "Reading the page", "Got it", "Queued for when this task ends", "Waiting while you type" |
| Labels | "Result", "Not finished", "Not started", "Conversations", "this tab", "earlier", "Tab in use", "Permission" |
| Mic | "Speak instead of typing", "Stop listening", "Start listening", "Stop listening and end voice mode" |
| Mic, in Safari | "Open System Settings", "FSB's Mac app did not answer. Open the FSB app once, then press the mic again." |
| One voice | "Listen to everyone", "Can't tell voices apart", "FSB can't check your voice, so it hears nobody. Record your voice." The words are the phone's, in every language |
| Voice mode, on the pill | "Listening", the user's words in the quotation marks of the interface language, "Got it. Only stovetop kettles", "The mic is off after 5 minutes of quiet" |

## Accessibility

- **Keyboard.** The pill is a button (`.pl-open`) named "Steer or stop the autopilot". Focus goes to the box as the bar starts to open, not after its motion: people type at once, and a key that misses the box goes to the page. Escape closes the list, then the bar. Closing keeps the draft.
- **Targets** are 44px: the round buttons, rows, card buttons, and the 24px close and back icons, which carry a larger press area.
- **Names.** Each round button has an `aria-label` that says what it does, and Send changes to "Steer the autopilot" with the state. A button that cannot act says so with `aria-disabled`. The history button says whether the list is open.
- **The mic** is a button after the box in the tab order, and its name says what a press does. The words it adds are text in a text box, so a screen reader reads them there. In voice mode the words on the pill are hidden from it, since it would talk over the user, and "Got it", with what FSB took, is announced politely. So is "Can't tell voices apart", once each time. "Listen to everyone" is a button before the box, and Escape on it closes the bar as it does on the mic.
- **Reading out.** A new card is announced politely. The list and an agent's live feed are not.
- **Focus** is a 2px `#ffb45c` outline. When a card is drawn again, focus stays on the same button.
- **Not colour alone.** Every outcome has a word beside its dot.
- **High contrast.** Under `forced-colors` buttons get an edge and the dots keep their colour.

## Tests that pin it

- [`heads-up-controller.test.js`](../../tests/heads-up-controller.test.js): the state per tab, starting, steering, queueing, stopping, answers, the typing hold, hand-offs, replays, what the icon does where the bar cannot open, and who may talk to the worker.
- [`heads-up-frame.test.js`](../../tests/heads-up-frame.test.js): the frame's handshake, the text box, every card, and that approve buttons wait.
- [`heads-up-bar.test.js`](../../tests/heads-up-bar.test.js): the bar on the real pill: buttons per state and position, real clicks only, closing, answers that stay, giving way to another agent, and voice mode on the pill.
- [`voice-session.test.js`](../../tests/voice-session.test.js), [`voice-host.test.js`](../../tests/voice-host.test.js), [`voice-models.test.js`](../../tests/voice-models.test.js), [`voice-transcribe.test.js`](../../tests/voice-transcribe.test.js), [`microphone-permission.test.js`](../../tests/microphone-permission.test.js): a press of the mic from the grant to the words in the box, voice mode from its first words to goodbye, what counts as speech, the order of the engines, and the page that asks for the microphone. [`voice-lock.test.js`](../../tests/voice-lock.test.js), [`voice-learner.test.js`](../../tests/voice-learner.test.js), [`voice-print-store.test.js`](../../tests/voice-print-store.test.js) and [`voice-lock-parity.test.js`](../../tests/voice-lock-parity.test.js): whose words are heard, how a voice is learnt and kept, and the same scores played to the phone's rules. [`safari-voice.test.js`](../../tests/safari-voice.test.js) and [`native-mic.test.js`](../../tests/native-mic.test.js): the mic in Safari's worker, with the modules in the order the Safari build loads them and the lines of `background.js` that join them: a sentence from the Mac's microphone to the box, the question of macOS, each of the Mac's cards, a worker that stays loaded while the mic is open, and Chrome taking none of that path.
- [`heads-up-stores.test.js`](../../tests/heads-up-stores.test.js): saved conversations and which tab is in which.
- [`run-attention.test.js`](../../tests/run-attention.test.js): when the run's tab comes forward, what counts as the user leaving, and which window is raised. The "which tab the user is shown" scenarios in [`agent-loop-pi-e2e.test.js`](../../tests/agent-loop-pi-e2e.test.js) run it under the real loop, and hold the tool list to no `active`.
- "the browser's own boxes" scenarios in [`agent-loop-pi-e2e.test.js`](../../tests/agent-loop-pi-e2e.test.js) and [`dialog-watch.test.js`](../../tests/dialog-watch.test.js): what a task does after each answer, without one, and where FSB cannot see the box.
- [`tab-glow.test.js`](../../tests/tab-glow.test.js): the mark on a tab in front and behind, in the [overlays](overlays.md#tests-that-pin-it) list.
- [`delegation-tab-follow.test.js`](../../tests/delegation-tab-follow.test.js): a handed-off run that changes tabs.
- [`browser-editing-actions.test.mjs`](../../tests/browser-editing-actions.test.mjs), run by `pretest` in a headless Chrome: a press opens the bar, and its buttons are in view and clear of it at all six positions and in a 480px window; a page's modal dialog leaves it usable.
- [`action-icon-behavior.test.js`](../../tests/action-icon-behavior.test.js), [`chrome-mcp-only.test.js`](../../tests/chrome-mcp-only.test.js): what the toolbar icon does in both builds.
- [`safari-autopilot.test.js`](../../tests/safari-autopilot.test.js), run by `npm run test:safari`: Safari's bar. What the icon does, a task with an API provider whatever was saved, and what is refused. [`pi-in-worker.test.mjs`](../../tests/pi-in-worker.test.mjs), [`port-pair.test.js`](../../tests/port-pair.test.js) and [`worker-awake.test.js`](../../tests/worker-awake.test.js): the model calls in one worker with no page behind it, a Stop that ends the request, and the watch on what keeps Safari's worker loaded.
- Gates: `checkOverlayTokens`, the style-literal ratchet and the copy gate.

## Known issues

1. **The bar is never on the new tab itself.** Chrome keeps extensions off its own pages, so a task that starts there starts on the search engine's homepage.
2. **The mic is tuned on made-up sound.** It has run in one person's Chrome, and what tells a voice from a noise was chosen with synthetic voices and noises after that. The log now holds the numbers to check it with. A chime or a whistle can still pass for a voice, and a whisper is not heard. Somebody else's voice counts like the user's unless FSB listens to one voice, and then it still passes now and then. That has been measured on recorded meetings, and nobody has tried it in Chrome with a microphone yet. Whether the offscreen document may hear the microphone on Chrome 116, the oldest version FSB supports, is still to be checked. Voice mode starts a task on three words and gives the sorting of a sentence 2.5 seconds; both are guesses.
3. **Clear all is only in the control panel.** The card deletes one conversation at a time.
4. **A replay's own lines are English.** "Next: …" and "Replay needs a decision" come from the worker as sentences and have no catalog entry.
5. **A box in a tab the task only switched to goes unseen.** FSB holds the browser's debugger on the tab a task starts in and on those it opens, not on one the user already had open. A step there waits up to 150 seconds, and a navigation says that the page has not left. A message or a question in a tab behind another also has no sign on the tab the user is on.
6. **Safari's bar has run offline only.** Still to be seen on a Mac: whether a task of several minutes keeps the worker loaded, whether each provider takes calls from Safari's worker, and whether the sign before the title shows in the tab strip. Its mic has heard only made-up sound in tests: whether it hears the user through FSB's Mac app, whether Safari reports sound in a tab (the rule against early starts reads it), and whether the card's button opens System Settings are open too.

## Sources

- The code named above, `fsbHeadsUp` and `fsbOnActionClicked` in [`background.js`](../../extension/background.js), and [`pill-placement.js`](../../extension/content/pill-placement.js).
- The "Autopilot redesign" canvas, 9 boards beside the prototype: StateCompose, StateTyped, StateRun, StateSteer, StateDone, StateHistory, StateMini, MotionCompose and MotionSteer. Two more, MicIn and MicInListen, draw the mic, and four and a motion loop draw voice mode. The boards draw no failed run, opened conversation, permission, replay or locked tab; those follow the same card.
- Differences from the boards: a click outside closes the bar without a scrim, the box grows for a long task, and an answer stays up while a follow-up is written. Dictated words show as they come, where the prototype fills them in at the end, and the stop square is 20px in a 44px press area. In voice mode the level also shows beside Done, and the pill says "Listening" with nothing at work; the boards draw neither.
- Decisions: [0008](../decisions/0008-status-pill-replaces-progress-card.md), [0009](../decisions/0009-secret-input-in-extension-frame.md), [0030](../decisions/0030-pill-placement.md), [0052](../decisions/0052-composer-stays-live-during-a-pi-run.md), [0054](../decisions/0054-heads-up-replaces-the-side-panel.md), [0055](../decisions/0055-icon-opens-the-search-homepage.md), [0056](../decisions/0056-the-autopilots-tab-comes-forward-and-glows.md), [0064](../decisions/0064-the-tab-glow-is-the-sites-icon-in-orange.md), [0065](../decisions/0065-an-outside-agents-tab-glows-too.md), [0057](../decisions/0057-the-mic-comes-back-inside-heads-up.md), [0058](../decisions/0058-voice-mode-keeps-listening.md), [0059](../decisions/0059-a-spoken-task-that-only-does-something-shows-no-card.md), [0060](../decisions/0060-the-autopilot-closes-tabs-signs-in-and-changes-settings.md), [0061](../decisions/0061-a-spoken-task-answers-in-a-few-words.md), [0062](../decisions/0062-the-autopilot-waits-when-the-browser-asks.md), [0063](../decisions/0063-safari-gets-the-autopilot.md), [0066](../decisions/0066-safaris-bar-gets-the-mic.md), [0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md), [0088](../decisions/0088-voice-can-listen-to-one-voice.md), [0089](../decisions/0089-the-tab-glow-shows-on-the-tab-in-front-and-keeps-one-clock.md).
