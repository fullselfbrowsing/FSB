# Side panel

Status: shipped on main

**Back on in Chrome with the rewritten autopilot** ([decision 0038](../decisions/0038-autopilot-back-on-in-chrome.md), which supersedes [0029](../decisions/0029-chrome-mcp-only-until-autopilot-returns.md)). The manifest declares `side_panel` again and the worker sets open-on-click on every start. Wherever FSB runs MCP-only (Safari, or Chrome with `CHROME_BUILT_IN_AI` off), there is no panel and the toolbar icon opens the [control panel](control-panel.md).

## What it is

The side panel is FSB's main extension surface: chat with the in-browser agent, delegated agent runs, session history and replay.

- **How it opens.** While the built-in autopilot is on, clicking the toolbar icon opens it. [`background.js`](../../extension/background.js) `fsbApplySidePanelAvailability()` calls `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`. When `chrome.sidePanel.open` fails, its `chrome.action.onClicked` listener opens the [popup](popup.md) in a 400×600 window instead. [`manifest.json`](../../extension/manifest.json) `side_panel.default_path` names the page.
- **Files.** [`sidepanel.html`](../../extension/ui/sidepanel.html) holds the markup, [`sidepanel.css`](../../extension/ui/sidepanel.css) the styles and [`sidepanel.js`](../../extension/ui/sidepanel.js) the behaviour. [`delegation-feed.js`](../../extension/ui/delegation-feed.js) renders delegated-run entries, and [`markdown-renderer.js`](../../extension/ui/markdown-renderer.js) with [`markdown.css`](../../extension/ui/markdown.css) renders agent answers.
- **Width.** Chrome sets the panel's width and the user can drag it. The CSS adapts at `@media (max-width: 350px)` and `@media (min-width: 500px)` instead of designing for one size.

## Palette and tokens

The side panel uses the product palette ([0002](../decisions/0002-three-palettes-one-brand-orange.md), [color.md](../foundations/color.md)).

- **Core tokens.** It links [`fsb-ui-core.css`](../../extension/shared/fsb-ui-core.css) first. Its `:root` holds the `--fsb-*` tokens and the compatibility aliases (`--primary`, `--bg-card`), and `[data-theme="dark"]` flips them. [`product-surface.css`](../tokens/product-surface.css) mirrors both blocks.
- **Local tokens.** sidepanel.css declares 23 tokens on `:root` and overrides only its 12 message tones under `[data-theme="dark"]`. Dark surfaces and hairlines come from the core ([0017](../decisions/0017-side-panel-uses-core-dark-surfaces.md)):

| Group | Tokens | Light | Dark |
|---|---|---|---|
| Surfaces | `--bg-primary`, `--bg-secondary`, `--bg-tertiary` | `--fsb-surface-elevated`, `--fsb-surface-base`, `--fsb-surface-muted-2` | the same tokens: `#0d0d0d`, `#050505`, `#141414` |
| Text | `--text-primary`, `--text-secondary`, `--text-muted` | `--fsb-text-*` | the same tokens |
| Borders | `--border-color`, `--border-hover` | `--fsb-border-subtle`, `--fsb-border-strong` | the same tokens: white at 8% and 14% |
| Accent | `--primary-color`, `--primary-hover` | `--fsb-primary`, `--fsb-primary-hover` | not overridden |
| Shadow | `--shadow-sm` | `--fsb-shadow-sm` (the core alias points at `--fsb-shadow-xs`) | same |
| Message tones | `--system-*`, `--ai-*`, `--error-*`, `--action-*` | tinted washes; AI, error and action text `#0f5c6a`, `#991b1b`, `#166534` | text `#8ed9e7`, `#f4aaaa`, `#b8e4ba` |
| Status | `--status-bg` | `--fsb-primary-soft` mixed into `--bg-secondary` | same mix, slightly stronger |

- **Forced near-black.** A `[data-theme="dark"] body, .sidepanel-container, .sidepanel-header, ...` rule paints seven regions `#050505 !important`. The core's dark ramp now holds the same near-black (`#050505` base, `#0d0d0d` elevated; [0011](../decisions/0011-product-dark-is-near-black.md)), so this rule repeats it.
- **Delegated-run cards read core tokens directly.** `.delegation-state-card`, `.delegation-entry` and `.delegation-summary` use `--fsb-surface-elevated`, `--fsb-border-subtle`, `--fsb-shadow-xs` and `--fsb-space-*`, not the local aliases.
- **Specificity.** The core's `:is()` rule that lists `.sidepanel-container .icon-btn` outranks sidepanel.css `.icon-btn`, so icon buttons take their border, fill and shadow from the core. The header background and `.input-wrapper` tie on specificity and resolve to sidepanel.css, which loads later.
- **Type** ([typography.md](../foundations/typography.md)):
  - `body` uses the system stack;
  - `.brand-row h1` is plain 16px/700 text, not the wordmark;
  - `.status-text` is 11px uppercase, `.message` 14px (15px at 500px and wider), `.message.action` 12px in the platform mono stack (`--fsb-font-mono`);
  - no Poppins or Space Mono.
- **Icons.** Font Awesome loads from cdnjs through the `<link>` in the sidepanel.html head ([iconography.md](../foundations/iconography.md), [0005](../decisions/0005-font-awesome-icons-no-emoji.md)).

## Anatomy

| Region | Selector | Contents |
|---|---|---|
| Header | `.sidepanel-header` | `.brand-row` (`ext_name`, `.surface-subtitle`), `.status-indicator` pill (`.status-dot`, `.status-text`), and three 32px `.icon-btn`: `#historyBtn`, `#newChatBtn`, `#settingsBtn` |
| History | `#historyView.history-view` | `#clearAllHistoryBtn`; `#historyList` of `.history-item` rows with `.history-status`, `.history-cost`, `.history-replay-btn`, `.history-delete-btn`; `.history-empty-state` |
| Messages | `#chatMessages.chat-messages` | bubbles, inline cards, and `#delegationRun` with `#delegationStateCard` and `#delegationFeed` |
| Runner | `#automationRunner` | `.pixel-loader`: three 3×5 `.pixel-letter` grids (F, S, B) beside `#automationTimer` |
| Composer | `.chat-input-area .input-wrapper` | contenteditable `#chatInput.chat-input` (`role="textbox"`, `aria-multiline`), then 36px `#stopBtn`, `#micBtn`, `#sendBtn` |
| Footer | `.author-footer` | `#footerVersion`, which no script fills |
| Vault card check | built by sidepanel.js | `.vp.sp-dim` scrim and `.vp.sp-sheet`, for a card fill and its PIN step; see [vault.md](vault.md) |

`addMessage()` in sidepanel.js gives each bubble the class `message <type> new`:

| Class | Used for | Look |
|---|---|---|
| `.message.user` | the user's text | right-aligned; 135° gradient from `--primary-color` to `#ff8c42`; flat `#e55a2b` in dark |
| `.message.system` | notices, the welcome line, restored assistant text | `--system-bg` |
| `.message.error` | failures | `--error-*` and a `.message-dismiss` button; becomes `.auto-collapsed` after 30 s |
| `.message.action` | executed tool calls, restored progress | full width, 12px monospace, `--action-*` |
| `.message.ai-completion` | the final answer from `addCompletionMessage()`; `.partial-result` when partial | markdown.css `.md-rendered` |
| `.message.status-message` | `addStatusMessage()` creates it only as a hidden `.status-anchor`; progress shows in the header and the runner | `--status-bg` (never painted) |
| `.message.ai` | no side panel code path renders it; `renderPersistedMessage()` maps restored messages to the classes above | `--ai-*` |

Inline cards in the list: the vault prompts and result rows (`.vp.sp-card`, `.vp.sp-row`; see [vault.md](vault.md)), `.replay-preview-card`, `.replay-decision-card` and `.action-summary-group`.

## States

- **Header status.** `_setHeaderStatus(label, tone)` shows Ready, Working (`.status-dot.running`) or Error (`.status-dot.error`). `setIdleState`, `setRunningState` and `setErrorState` call it.
- **Running.** `setRunningState` disables `#sendBtn`, reveals `#stopBtn` and calls `showAutomationRunner()`, which ticks the timer every 100ms.
- **Running on the pi engine** ([decision 0039](../decisions/0039-composer-stays-live-during-a-pi-run.md)). When the start reply says `steerable`, the composer stays live (`_composerTakesMessages()`): Enter sends the text to the running task through `steerAutomation`, and Alt+Enter (Option+Enter on a Mac) queues it as the next task. `_setComposerHint()` puts a hint naming the key in the empty composer's `data-placeholder`, and a system line confirms each message. A message the run did not take is queued instead. When the task ends, `setIdleState` runs the queued follow-up once its tab is on screen; a draft in the composer is kept, with the follow-up put back in front of it. Stop puts the follow-up back in the composer. A closing call the model makes before it has read a message is held until it has, and a message sent while the run is closing or writing its report is queued. A message the run took but never read (it failed or was closed first) comes back with the terminal message as `unread`: `_keepUnreadMessages` holds it per tab and `_returnUnreadMessages` puts it back in the composer, in front of any draft, once its tab is on screen; it never runs on its own. After a Stop, `background.js` sends them with the stop's terminal message, and `_keepLateUnreadMessages` takes them even when the stop reply has already set the tab idle; a new chat leaves them behind. The reply's words replace the status line's text as they arrive (`statusUpdate` with `stream: true`). A next-loop run, a tab another agent owns and a hand-off that holds the composer keep the lock.
- **Tab owned by another agent.** `applyInputLockout(true)` adds `.fsb-foreign-owned-disabled` (opacity 0.45, no pointer events) to the composer controls. It also sets `aria-disabled`, sets `aria-describedby="fsb-lockout-aria-description"` and makes `#chatInput` non-editable.
- **History.** `showHistoryView()` hides the messages and composer, shows `#historyView` and marks `#historyBtn` `.active`. `.history-status` has six variants: `completed`, `partial`, `stopped`, `error`, `stuck` and `idle-closed`.
- **Microphone.** `.mic-btn.recording` is solid `#dc2626`, distinct from the pale stop button. `.transcribing` and `.error` are the other two states.
- **Voice transcription** ([decision 0040](../decisions/0040-fsb-hosted-voice-transcription.md)). `speech-to-text.js` picks the recognizer on each mic press (`_chooseEngine`): Whisper on the user's key, or FSB transcription through [`fsb-transcription.js`](../../extension/utils/fsb-transcription.js) unless the stored `fsbVoiceState` blocks it or too few free seconds are left, which sends the press to the browser's recognition. An FSB clip records with MediaRecorder at the bit rate the server meters by, stops on its own at the clip cap or the seconds left, and a tap shorter than the minimum clip is not sent. `showVoiceNotice` in `sidepanel.js` turns each notice code into a system message (`shell_voice_*`); no clip is sent before the first-use notice has been shown, and a notice after a lost recording adds "Press the mic to dictate again." Retryable failures use the mic's existing error state.
- **Theme.** `applyTheme()` reads `localStorage` key `fsb-theme` (`system`, `dark` or `light`; anything else counts as `system`). It resolves `system` with `resolveEffectiveTheme()` and writes `data-theme` on `<html>`. It re-runs on `storage` events and on `prefers-color-scheme` changes.
- **Toolbar icon tile.** Each `applyTheme()` run also calls `mirrorThemePreference()`, which copies the preference to `chrome.storage.local` as `fsbThemePreference`. The service worker draws the toolbar icon and cannot read `localStorage`. Only an explicit `light` puts the icon on its white tile; `system` keeps the black tile ([`action-icon.js`](../../extension/utils/action-icon.js) `tileFor`).
- **Delegated run.** `_applyDelegationSnapshotTone()` writes `data-delegation-state` and `data-delegation-tone`, and each tone draws a 4px left rule:

| Tone | When | Rule colour | Icon (`_delegationSemanticIcon`) |
|---|---|---|---|
| `active` | starting, running, holding | `--fsb-primary` | `fa-circle-play` |
| `warning` | held, resuming | `--fsb-warning` | `fa-hand` |
| `success` | completed | `--fsb-success` | `fa-circle-check` |
| `danger` | failed, restart_lost, stopping, or the connection is offline or disconnected | `--fsb-danger` | `fa-circle-exclamation` |
| `info` | set directly on the preparing and native-wake-checking cards | `--fsb-info` | `fa-circle-info` |
| `neutral` | anything else | `--fsb-text-muted` | `fa-circle-info` |

`_delegationToneForSnapshot()` maps snapshot states to tones. Failure cards also get `role="alert"`.

## Motion

| Motion | Selector | Timing | With reduced motion |
|---|---|---|---|
| New message | `.message.new` (`newMessage`) | 0.4s `cubic-bezier(0.34, 1.56, 0.64, 1)`, which overshoots | keeps running |
| Working dot | `.status-dot.running` (`pulse`) | 2s loop | stopped |
| Runner letters | `.pixel-letter` (`fsb-letter-cycle`); S and B wait 0.9s and 1.8s; JS lights pixels (`AUTOMATION_PIXEL_CYCLE_MS`) | 2.7s loop | stopped; `.pixel-letter-f` stays and `renderStaticAutomationPixelLetter()` lights it |
| Wake spinner | `.delegation-native-wake-spinner` | 900ms loop | stopped |
| New feed entry | `.delegation-entry-new` (`delegation-entry-tint`) | 200ms | stopped |
| Recording | `.mic-btn.recording` (`mic-pulse`) | 1.5s loop | keeps running |
| Hover lift | `.icon-btn:hover`, `.send-btn:hover`, `.mic-btn:hover` | `all 0.2s ease` | keeps running |
| Composer growth | `.chat-input.height-animating` | 140ms | keeps running |
| Scrolling | `.chat-messages` `scroll-behavior: smooth` | — | `auto` |

- **Literal timings.** Every duration is a literal; sidepanel.css uses no `--transition-*` token. See [motion.md](../foundations/motion.md).
- **Mid-run change.** `automationPixelMotionQuery` swaps a running loader onto the right path when the OS setting changes during a task.

## Copy and i18n

See [voice-and-copy.md](../foundations/voice-and-copy.md).

- **Static text** carries `data-i18n` keys (`shell_*`, `ext_name`). Tooltips use `data-i18n-attr`, for example `title:shell_history`. The composer's hint during a pi run uses `data-i18n-attr="data-placeholder:shell_steer_hint_alt"` (or `_option`), set by `_setComposerHint()`.
- **Script-built text** goes through `spLine()`, `spHtml()`, `spAttr()` or `fsbUiLocale.markExact()`. Each English template must be registered in an exact map:
  - `EXACT` in [`ui-locale.js`](../../extension/utils/ui-locale.js), with `shell_*` keys;
  - `extra` in [`copy-exact.js`](../../extension/utils/copy-exact.js), whose keys are mostly `copy_` plus the first ten hex digits of the English text's sha256.
- **Catalogs.** Every key needs its message in [`en/messages.json`](../../extension/_locales/en/messages.json) and in every other locale folder.
- **Templates, not filled strings.** Pass the template with its `$NAME$` placeholders and subs. A pre-filled string has no key and stays English.
- **Gates.**
  - [`verify-extension-copy.mjs`](../../scripts/verify-extension-copy.mjs) lists sidepanel.html and sidepanel.js in `SCOPE`. A JS string that starts with a capital and has three or more words must be a catalog message. Static text must sit in a `data-i18n` or `translate="no"` element.
  - [`verify-extension-i18n.mjs`](../../scripts/verify-extension-i18n.mjs) checks keys, placeholders and the `PROTECTED` names in every locale.
- **Language.** The side panel has no language picker. It follows the control panel's choice through `fsbUiLocale.boot()` and `onChange`.

## Accessibility

See [accessibility.md](../foundations/accessibility.md).

- **Focus.**
  - `.input-wrapper:focus-within` shows `--fsb-focus-ring`.
  - Delegated controls (`.delegation-action:focus-visible` and the summaries) add a 2px `--fsb-primary` outline to the ring.
  - The header and composer buttons use `:focus` with a literal `outline: 2px solid #ff6b35`.
- **Targets.** `.delegation-action` has `min-height: 44px` and `.stop-btn[data-delegation-action="stop"]` is 44px square. At 350px and narrower, delegated actions stack full width. The history Watch button (`.history-watch-btn`) draws a 30px box like its Replay and Delete neighbours, and a transparent `::before` makes its target 44px square. The 32px `.icon-btn`, the 36px composer buttons and the 30px history Replay and Delete buttons are smaller.
- **Live regions.** `#delegationAnnouncer` is `role="status"` and `aria-live="polite"`, and `#delegationRun` toggles `aria-busy`. `showAutomationRunner()` flips `#automationRunner` to `aria-hidden="false"`, which exposes its `.sr-only` label; the runner itself is `aria-live="off"`.
- **Names.** Icon-only buttons are named by their `title`.
- **Forced colours.** `@media (forced-colors: active)` maps the wake card and spinner to `CanvasText`.

## Tests that pin it

Editing a hashed file means recomputing its pinned hash in the same change. The hashes cover comments and whitespace.

| Test | What it pins | In `npm test` |
|---|---|---|
| [delegation-sidepanel-ui.test.js](../../tests/delegation-sidepanel-ui.test.js) | sha256 of sidepanel.html without the `delegation-providers.js` and `native-host-install-command.js` script lines; sha256 of sidepanel.css minus the replay block (from `.history-status.idle-closed {` to the `.sr-only` comment); `border-left: 4px solid var(--fsb-success)` and its warning and danger twins; 44px delegated actions; `.send-btn, .stop-btn` at 36px; delegation spacing limited to `0` or `var(--fsb-space-1/2/4/6/8/12)`; the reduced-motion block; exact delegated-run strings | yes |
| [delegation-phase-contract.test.js](../../tests/delegation-phase-contract.test.js) | the 350px and 500px breakpoints, `forced-colors`, reduced motion, `[data-theme="dark"] .delegation` and `--fsb-*` token use | yes |
| [sidepanel-automation-runner.test.js](../../tests/sidepanel-automation-runner.test.js) | `.pixel-loader` 8.5×11.5px, `fsb-letter-cycle 2.7s` with 12%/28%/40% stops, the letter masks in sidepanel.html, `AUTOMATION_PIXEL_CYCLE_MS` | yes |
| [sidepanel-tab-aware-smoke.test.js](../../tests/sidepanel-tab-aware-smoke.test.js) | `.fsb-foreign-owned-disabled` and the `fsb-lockout-aria-description` span | yes |
| [agent-provider-forbidden-flags.test.js](../../tests/agent-provider-forbidden-flags.test.js) | the 44px delegated action and Stop | yes |
| [extension-ui-locale.test.js](../../tests/extension-ui-locale.test.js) | static text matches the English catalog; no inline `<script>`; no language picker | yes |
| [agent-sunset-control-panel.test.js](../../tests/agent-sunset-control-panel.test.js) | no supplementary-plane characters (emoji) in sidepanel.js | yes |
| [action-icon-behavior.test.js](../../tests/action-icon-behavior.test.js) | the body of `function mirrorThemePreference(` includes `chrome.storage.local.set({ fsbThemePreference: preference })`, and `function applyTheme()` calls `mirrorThemePreference(preference);` | yes |
| [owner-chip.test.js](../../tests/owner-chip.test.js) | no `.status-dot.owned` in sidepanel.css | no |
| [agent-loop-pi-e2e.test.js](../../tests/agent-loop-pi-e2e.test.js) | runs the block from `// ---- messages while a task works` to `handleSendMessage` in a sandbox (send, queue, run, return, unread messages put back, late ones after a stop, the hint and its keys) and the `statusUpdate` stream branch; pins the keydown and send-button wiring, the start reply's `steerable`, the calls in `setIdleState`, `setRunningState`, the stop path, `startNewChat` and the `automationComplete` and `automationError` handlers, and `handleStopAutomation` in background.js | yes |

The design checks also hold this surface. [`check-style-literals.mjs`](../../scripts/check-style-literals.mjs) counts raw colours, z-index values, font stacks and page-local colour tokens in sidepanel.css and markdown.css.

## Known issues

- **Dark mode follows the core.** Since [0017](../decisions/0017-side-panel-uses-core-dark-surfaces.md) the input field, status pill and history rows sit at `#0d0d0d` and `#141414` with 8% hairlines, while the forced near-black rule keeps the large regions at `#050505`. Status colours soften in dark mode ([0015](../decisions/0015-status-colours-soften-in-dark-mode.md)), so the recording mic uses dark ink there. sidepanel.css is hash-pinned, so any edit recomputes the pin.
- **markdown.css uses no tokens.** Its `[data-theme="dark"] .message.system`, `.message.ai`, `.message.error` and `.message.action` rules load after sidepanel.css with equal specificity. In dark mode they replace the page's tones with literals: `.message.system` becomes `#303030`, `.message.error` `#451a1a` and `.message.action` `#1a2e1a`. Its links are blue (`#1a73e8`) and its inline code pink (`#e83e8c`).
- **44px only for delegated controls and the Watch target.** The header, composer and history Replay and Delete buttons stay under 44px, and a test pins the composer at 36px.
- **Off-brand colours.**
  - `--text-tertiary` is undeclared and falls back to `#666`.
  - The vault prompts bring their own palette in `.vp` (see [vault.md](vault.md), known issue 7).
  - Card-network labels (Amex, Discover) are fixed literals.
- **Dead selectors.** `body[data-ui-state="running"]`, `body[data-ui-state="error"]` and `body[data-sidepanel-view="history"]` style states that no script sets. `.message.ai`, the visible `.message.status-message` and `.message.completed` have no caller in sidepanel.js, so the `--ai-*` and `--status-bg` tokens paint nothing.
- **Restricted-page notice.** `showChromepageError()` appends to `#messages`, which does not exist (the list is `#chatMessages`). The notice throws instead of rendering, and its styles are inline.
- **Accessibility gaps.**
  - `#chatInput` has no accessible name, and its `data-placeholder` is empty outside a pi run. The pi run's hint is drawn by CSS `content: attr(data-placeholder)`, which screen readers may not announce.
  - The lines that confirm a message sent or queued during a pi run land in `#chatMessages`, which is not a live region.
  - `#chatMessages` is not a live region.
  - The composer and header `:focus` outlines also show on mouse click.
- **Translucent content.** `.message` carries `backdrop-filter: blur(10px)` and a resting shadow, against [elevation.md](../foundations/elevation.md).
- **Motion.** `.message.new` overshoots, against the no-bounce rule. The recording pulse and the hover lifts ignore reduced motion.

## Sources

- [`sidepanel.html`](../../extension/ui/sidepanel.html): `.sidepanel-header`, `#historyView`, `#delegationRun`, `#automationRunner`, `#chatInput`
- [`sidepanel.css`](../../extension/ui/sidepanel.css): `:root`, `[data-theme="dark"]`, `.message.*`, `.delegation-*`, `.pixel-letter`, the `prefers-reduced-motion` block
- [`sidepanel.js`](../../extension/ui/sidepanel.js): `applyTheme`, `mirrorThemePreference`, `_setHeaderStatus`, `setRunningState`, `applyInputLockout`, `_delegationToneForSnapshot`, `addMessage`, `spLine`, `showChromepageError`, `_composerTakesMessages`, `_sendWhileRunning`, `_runQueuedFollowUp`, `_returnQueuedFollowUp`, `_keepUnreadMessages`, `_returnUnreadMessages`, `_keepLateUnreadMessages`, `_setComposerHint`
- [`fsb-ui-core.css`](../../extension/shared/fsb-ui-core.css): `:root`, `[data-theme="dark"]`, `:is(.chat-header, .sidepanel-header)`
- [`markdown.css`](../../extension/ui/markdown.css): `.md-rendered`, the dark message overrides
- [`background.js`](../../extension/background.js): `chrome.action.onClicked`, `setPanelBehavior`, `case 'steerAutomation'`
- [`action-icon.js`](../../extension/utils/action-icon.js): `THEME_KEY`, `tileFor`, `TILES`
- [`ui-locale.js`](../../extension/utils/ui-locale.js): `EXACT`, `markExact`, `apply`; [`copy-exact.js`](../../extension/utils/copy-exact.js): `registerExact`
