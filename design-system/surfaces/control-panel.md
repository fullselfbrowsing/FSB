# Control panel

Status: shipped on main

## What it is

The control panel is the extension's options page: provider setup, settings, the FSB vault ([vault.md](vault.md)), memory (past sessions, their recordings and learned memories), logs, help and a usage dashboard.

- **Entry.** [`manifest.json`](../../extension/manifest.json) `options_page` points at [`control_panel.html`](../../extension/ui/control_panel.html).
  - Wherever FSB runs MCP-only (a build with `CHROME_BUILT_IN_AI` or `SAFARI_BUILT_IN_AI` off; decisions [0029](../decisions/0029-chrome-mcp-only-until-autopilot-returns.md), [0051](../decisions/0051-autopilot-back-on-in-chrome.md) and [0063](../decisions/0063-safari-gets-the-autopilot.md)), and while Enterprise mode is on ([0069](../decisions/0069-enterprise-mode-turns-the-autopilot-off.md)), clicking the toolbar icon focuses the control panel tab, or opens one in that window (`FsbPlatform.openControlPanel()`). In Chrome and Safari as shipped the icon opens the [Heads up](heads-up.md) bar. Where the bar cannot open, such as a new tab, Chrome opens the search engine's homepage with the bar on it, and the control panel only when **Toolbar Icon** in Advanced Settings is off or there is no homepage to open ([0055](../decisions/0055-icon-opens-the-search-homepage.md)). Safari has no search API, so there it opens the control panel.
  - The bar's control panel button opens it, and its cards open one section by hash (`fsbHeadsUpOpenPanel` in [`background.js`](../../extension/background.js)).
  - [`options.js`](../../extension/ui/options.js) `initializeSections()` reads `location.hash`, and `switchSection()` writes it back.
- **Files.** The stylesheet is [`options.css`](../../extension/ui/options.css); there is no control_panel.css. Behaviour is in options.js, plus helpers such as [`providers-panel.js`](../../extension/ui/providers-panel.js).
- **Sections,** in rail order: `#dashboard`, `#api-config`, `#vault`, `#advanced`, `#memory`, `#logs` and `#help`. `#your-voice` is a page of Advanced Settings and has no rail item; its rail item is Advanced's.
  - Vault carries a `.feature-badge.beta`. Old `#passwords` and `#payments` links land on `#vault`.
  - Entering `#advanced` also shows `#consent-audit` (`switchSection`).
  - Memory holds Session History (in `#logs` before v0.9.99), the memory list, and an explorable graph of sites where FSB has completed tasks with its category legend. `#logs` keeps the live log and the analytics debug tools.
- **MCP-only.** [`platform-adapter.js`](../../extension/utils/platform-adapter.js) loads in `<head>`. While `FsbPlatform.built.builtInAI` is false, `configureMcpOnlySettings()` removes the `#api-config` rail item (`hiddenSections`; its links open `#dashboard`), and wraps each `[data-builtin-ai]` group in a disabled `fieldset.builtin-ai-off` at 0.55 opacity: Automation Limits, Toolbar Icon and voice input. The fieldset has no box (`display: contents`), but selectors still see it as the group's parent, so every `.adv-group` rule that reaches a card, row or toggle through `>` or `+` also names `.builtin-ai-off`; [chrome-mcp-only.test.js](../../tests/chrome-mcp-only.test.js) checks this. `#cardApprovalDialog` approves a card fill for an MCP server older than 0.95.0 over the `fsb-card-approval` port, on every build (`initializeCardApproval()`); Fill card arms after the delay the worker names, and both buttons are 44px.
- **Safari** ([decision 0063](../decisions/0063-safari-gets-the-autopilot.md)). Its autopilot lacks two parts and has fewer ways to hear, and each is taken out by the capability that names it, never by the browser:
  - No coding agent as the engine (`caps.delegation`): `configureWithoutAgents()` removes that group from `#modelProvider` and hides the line that explains the two kinds. A saved choice of one loads as the API provider saved beside it.
  - No search API (`chrome.search`): `configureSearchEngine()` shows a list of engines under the **Toolbar Icon** switch, since only the user can say which one is theirs, and the line under the switch speaks of Safari's pages ([decision 0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)). In Chrome the row keeps its `hidden` attribute, and `.adv-group .setting-item[hidden]` gives that effect: the rows are flex boxes, which would show it.
  - A microphone outside the browser (`caps.micHost === 'native'`): `configureNativeVoiceInput()` takes Browser speech recognition out of `#sttProvider`, since it needs a page that FSB's Mac app does not have (`FsbVoiceModels.NATIVE_WITHOUT`), and the line under the card's switch names what works: the user's two keys and the free trial. A saved choice of it loads as Automatic ([decisions 0066](../decisions/0066-safaris-bar-gets-the-mic.md) and [0071](../decisions/0071-a-free-trial-is-the-default-provider.md)).
  - No debugger (`caps.cdp`): `configureWithoutBackgroundRendering()` removes the **Background Tabs** card, with or without the autopilot, because Safari has no way to keep a tab drawing behind another.
  - No voices told apart (`caps.micHost === 'native'`): `initializeYourVoice()` takes `#voiceWho` and `#your-voice` out of the page ([decision 0088](../decisions/0088-voice-can-listen-to-one-voice.md)).
  - No `chrome://extensions`: `configureWithoutExtensionsPage()` removes the line about that page from the **Language** card.
  - With the mic's switch off (`caps.voiceInput`, `SAFARI_VOICE_INPUT`): `configureWithoutVoiceInput()` wraps the Voice Input card's three settings in the same disabled `fieldset.builtin-ai-off`. The microphone row under them stays in use.
- **A setting nothing reads is not shown.** Element Limit, Delta Diffing and Viewport Priority in Advanced Settings, and Auto-Analyze on the Memory tab, lost their last reader with the old autopilot loop. They were greyed out for a while and are gone now, by the owner: an install or update deletes what an earlier version saved. `fieldset.builtin-ai-off` greys out only a setting that the build has a reader for and this browser, or a switched-off autopilot, does not use.

## Palette and tokens

The control panel uses the product palette ([0002](../decisions/0002-three-palettes-one-brand-orange.md), [color.md](../foundations/color.md)).

- **Core tokens.** It links [`fsb-ui-core.css`](../../extension/shared/fsb-ui-core.css), mirrored by [`product-surface.css`](../tokens/product-surface.css).
- **Local tokens.** options.css declares 72 local names: 57 on `:root`, 25 overrides under `[data-theme="dark"]`, and 21 on `.dashboard-container`.

| Group | Tokens | Light (`:root`) | Dark |
|---|---|---|---|
| Accent | `--primary-color`, `--primary-hover`, `--primary-light`, `--primary-color-dark` | `--fsb-primary`, `--fsb-primary-hover`, `--fsb-primary-soft`, `#ff8c42` | not overridden |
| Semantic | `--success-color`, `--warning-color`, `--error-color`, `--info-color`, their `-light` washes, `--danger` | `--fsb-success`, `--fsb-warning`, `--fsb-danger`, `--fsb-info`; washes are `color-mix` at 10% (error 8%) | the same tokens, softer in dark mode ([0015](../decisions/0015-status-colours-soften-in-dark-mode.md)): `#81c784`, `#e6b844`, `#e57373`, `#4dd0e1`; washes 14% |
| Neutrals | `--gray-50` to `--gray-900`, `--secondary-color` | `--fsb-gray-*` | not overridden |
| Surfaces | `--bg-primary`, `--bg-secondary`, `--bg-tertiary`, `--card-bg`, `--hover-bg` | core surfaces | `#0d0d0d`, `#050505`, `#141414` |
| Text | `--text-primary`, `--text-secondary`, `--text-muted` | `--gray-900`, `--gray-600`, `--gray-500` | `--fsb-text-*` |
| Borders | `--border-color`, `--border-hover` | `--fsb-border-subtle`, `--fsb-border-strong` | white at 8% and 14% |
| Spacing | `--space-xs` to `--space-2xl` | 0.25rem to 3rem | not overridden |
| Motion | `--transition-fast`, `--transition-base`, `--transition-slow` | 150, 200 and 300ms `ease-in-out` | not overridden |
| Fonts | `--font-system`, `--font-mono` | the system stack; `'SF Mono', Monaco, ...` with no Space Mono | not overridden |

- **Density scale.** `.dashboard-container` sets a 14px base and re-declares `--space-*` smaller (0.2rem to 1.85rem). It adds `--dashboard-heading-xl/lg/md/sm` (1.5, 1.15, 1 and 0.88rem), `--dashboard-body-lg/md/sm` (0.92, 0.8 and 0.72rem), `--dashboard-sidebar-width` (80px) and `--dashboard-content-max-width` (1120px).
- **Dark surfaces.** A `[data-theme="dark"] body, .dashboard-container, ...` rule paints six regions `#050505`.
- **Fonts.** options.css self-hosts Poppins (100, 900) with `@font-face`, from `../assets/onboarding/fonts/`. `.version-tag`, logs and code read `--fsb-font-mono`, the platform stack ([typography.md](../foundations/typography.md), [0012](../decisions/0012-platform-mono-for-technical-text.md)).
- **Icons.** The control panel uses the bundled Font Awesome 6.6 alongside the recording player ([iconography.md](../foundations/iconography.md)).

## Anatomy

| Region | Selector | Contents |
|---|---|---|
| Shell | `.dashboard-container` | a column bound to the viewport |
| Header | `.dashboard-header` | `#menuToggle` (hidden), an empty `.header-center`, and the `#connectionStatus` dot |
| Rail | `aside.dashboard-sidebar` | a fixed 80px icon rail of 56×46 `li.nav-item[data-section]`; each icon has a label pill (`.nav-item > span`) that widens to 232px on hover |
| Content | `main.dashboard-content` | the only vertical scroller; one `section.content-section` per rail item, then the `#branding` version footer |
| Settings card | `.settings-card`, `.settings-card.full-width` | `.settings-card-header` (32px orange `.settings-card-icon` with a white glyph, `.settings-card-title`; the Toolbar Icon card shows the icon itself, `.settings-card-icon--toolbar`) above `.settings-card-content` |
| Settings group | `.adv-group` (`role="group"`, labelled by its `.adv-sub` heading) | on `#advanced` and `#consent-audit`, one card per sub-heading. Each `.settings-card` inside is a row, split from the next by a hairline: the header on the left (17.5rem), the controls on the right, each control at the end of its line. `.settings-card--stack` puts the header above the content (the audit table). A toggle inside is a plain row with its switch at the end, not a box; `.adv-inline` sets a hint beside a control with no label of its own (theme, language, default for new sites). Rows stack below 1000px |
| Form card | `.form-card` | the API configuration form, in `.form-section` blocks |
| Toggle | `label.modern-toggle` | a hidden checkbox, a 44×24 `.toggle-track` and an 18px `.toggle-thumb`, then `.toggle-label` and `.toggle-desc` |
| Select | `.fsb-select` | `initFsbSelects()` wraps every `.form-select` and `.chart-select` (except `.model-combobox__native`): a `.fsb-select__btn` (`aria-haspopup="listbox"`, `aria-expanded`) and a `ul.fsb-select__menu` (`role="listbox"`) of `li.fsb-select__opt` (`role="option"`). The native `<select>` is out of sight and stays the source of truth; its label and description go to the button |
| Segmented control | `.detail-btn` groups | for example `#themeModeToggle` |
| Dashboard hero | `.analytics-hero` | a 135° orange gradient card with `.hero-metric` values and `--shadow-glow`, above `.chart-section` (Chart.js `#usageChart`). Under the values, `#dashboardCostBreakdown` shows what automation cost in 30 days and how much Memory stores, always in MB (`renderMemoryStorage()`: recordings, session history and learned memories) |
| Save bar | `#saveBar.save-bar` | fixed to the bottom: `.save-message` with `#discardBtn` and `#saveBtn` |
| Toast | `#statusToast.status-toast` | fixed top right: `.toast-text` and a `.toast-dismiss` button |
| Memory tab | `#memory` | three cards in order: `.session-history-section` (Session History), `.memory-list-section` (stats, search, type filter, Export, Consolidate, Clear All and the list), `.memory-graph-section` (tested sites, `.memory-graph-toolbar`, the graph, `.memory-graph-legend`) |
| Session row | `.session-item` in `#sessionList` | task, action count, source and status, with View logs, Download logs and Delete actions. A recorded row adds a 112×63 Play thumbnail and shows the local recording date and time, playback duration, and stored size. Log-only rows show the session date and duration. |
| Tested sites graph | `#memoryGraph.memory-graph` | the shared About page graph of tested sites, 480px tall (360px at 768px and below). Drag rotates, pinch or Cmd/Ctrl + scroll zooms, nodes use public service names and hover reveals the full hostname and task evidence; a plain scroll passes to the page. `.memory-graph-hint` names the gestures. [Tested sites](../decisions/0039-tested-sites.md) · [Site labels](../decisions/0040-tested-site-names.md) |
| Tested sites toolbar | `.memory-graph-toolbar` | `#memoryGraphSearch` (highlight a site or category) and `#memoryGraphDetail`, a `role="group"` of two `.detail-btn` toggles with `aria-pressed`: Overview (categories) and Expanded (every site). Both 44px |
| Tested sites legend | `#memoryGraphLegend.memory-graph-legend` | one row per `window.FSB_TESTED_SITES` entry: a dot in the colour the canvas draws (`--kg-dot`, `--kg-dot-dark` under dark), the translated name, the site count |
| Help cards | `#help .help-start > a.help-card` | The four tiles link to Getting Started, Guided Setup, Privacy Policy and Support & FAQ. Each card is one link with a 2.75rem tinted icon box, a title, a description and an orange call to action at the bottom. |
| Help groups | `.help-groups` > `.help-stack` | Two equal-width columns hold the link groups. Blog sits below Project, and Community sits below Research. The columns stack on narrow panels. |
| Blog | `.help-blog` | Independent research, Webwright and Grok Bot each have their own link row. “All posts” opens the full blog index. |
| Help row | `a.help-row` | icon, label over a muted description, and the external-link glyph at the end; at least 44px tall. Release notes opens the website's `/release-notes`, which shows the shipped version's notes, or the newest written ones |
| Research marks | `.help-logo` in the Research rows | each project's own mark in a 36px tile. Lattice and Concierge are their published SVGs, copied unchanged into `extension/assets/research/` (from `fullselfbrowsing/Lattice` `assets/favicon-32.svg` and `fullselfbrowsing/Concierge` `assets/concierge-mark-small-orange.svg`) and drawn in `currentColor` through a mask: Lattice in `--text-primary`, Concierge in `--primary-color`. Prometheus is its thin P and heavy M in self-hosted Poppins, kept left to right on RTL pages, as on its app icon. PhantomStream uses a miniature of the [source tab and dashed DOM mirror on its showcase page](../../showcase/angular/src/app/pages/phantom-stream/phantom-stream-page.component.html). On hover or keyboard focus a packet travels between them. Reduced motion keeps the illustration still. |

## States

- **Section.** `switchSection()` sets `.nav-item.active` (orange icon) and `.content-section.active` (`display: block`), and puts `.dashboard-content` back to the top. The sections share that one scroller, so a section always opens at its heading and never at the depth of the last one.
- **Rail hover.** CSS opens one pill. `initSidebarProximity()` then widens the neighbours too, with a Gaussian falloff (`COMPACT` 56, `FULL` 232, `SIGMA` 42). It writes inline `!important` widths and clears them on `mouseleave`.
- **Toggle on.** `.modern-toggle input:checked + .toggle-track` turns `--primary-color` and the thumb moves 20px.
- **Select open.**
  - `.fsb-select__btn.is-open` takes an orange border and `--fsb-focus-ring`, and the chevron flips.
  - `setFsbSelectCardOpen()` adds `.settings-card--select-open` (`overflow: visible`, `z-index: 20`) so the menu is not clipped. Inside a settings group the row is the `.settings-card`, and the menu opens from the end of the row, as wide as its longest option.
  - Outside clicks call `closeFsbSelect()`.
  - The menu has the focus while it is open. Arrow keys, Home and End move `.is-active` and `aria-activedescendant`, Enter or Space picks, Escape and Tab close it, and the focus goes back to the button. That Escape goes no further, where it would discard the changes or close a dialog.
- **Unsaved changes.** `markUnsavedChanges()` calls `showSaveBar()`, which slides `.save-bar.show` up. `handleKeyboardShortcuts()` maps Cmd or Ctrl+S to save, Escape to discard and Cmd or Ctrl+T to the provider test.
  - `loadSettings()` fills every field as soon as storage answers. Only the provider and its model wait for the provider's list, so no field is repainted after the user could have changed it.
  - Nothing is saved before the form shows what is stored (`settingsLoaded`). A save that Chrome refuses says why and keeps the bar and the changes.
  - Save is never greyed out by the state of the AI provider: people who only drive FSB from a coding agent have none. A new provider that is not ready (no key, no model list, no LM Studio model) is refused with the reason, and the rest of the form waits with it.
  - The API keys are encrypted on the way to storage and opened for the form ([decision 0075](../decisions/0075-provider-keys-are-encrypted-where-they-are-saved.md)). If that fails, nothing is saved and the toast says why. A saved key that does not open shows as an empty field, and a save leaves it alone until a new one is typed.
  - The bar stays as long as something is not saved. That includes a change made while Chrome stores the ones before it, or while the bar still slides out.
  - Leaving the page asks only after a change by the user. The bar can also show because the saved model is gone from the provider's list, and then nothing is lost.
- **Toast.** `showToast(message, type)` sets `.status-toast` plus `success`, `info`, `warning` or `error`. The toast stays 2, 3, 4 or 6 seconds by type; success, error and warning tint the border, fill and text.
- **Memory tab.** Entering `#memory` reloads the memories, reloads the session list unless a session's details are open, and calls `memoryGraph.enter()`, which renders the graph and its legend on the first visit, wires the toolbar, and resumes the graph after that. Leaving calls `memoryGraph.leave()`, which pauses it. A panel opened on `#memory` starts the graph after its 200ms init. A thumbnail shows a still frame when its row is near the viewport and a Play placeholder if the frame is unavailable. Play opens the look-only player in a new tab and starts playback.
- **Sign in with OpenRouter.** Inside `#openrouterApiKeyGroup`, `#openrouterSignIn` ships `hidden`. `initOpenRouterSignIn()` shows it where [`openrouter-sign-in.js`](../../extension/utils/openrouter-sign-in.js) `available()` says the browser can run the flow: the built-in autopilot on, Web Crypto, and `identity`, which the manifest lists as an optional permission and the click asks for (it carries no warning, so Chrome grants it without a prompt). The click opens OpenRouter's own sign-in page through `chrome.identity.launchWebAuthFlow` with PKCE (S256) and a state value, then trades the code for a key. The key is saved as `openrouterApiKey`, like a pasted one, and `openrouterSignIn` keeps a fingerprint of it, never the key, so Sign out shows only while the field holds the key OpenRouter issued. Safari has no `identity`, so OpenRouter's page opens in a tab there, FSB reads the code from the `localhost` address the tab leaves for, and the click asks for access to that address (`tabFlow`, [decision 0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)). While OpenRouter's window or tab is open the button is disabled with `aria-busy`; afterwards focus moves to the button that replaced it. Sign out clears the key; the status line says to delete it in the OpenRouter account to revoke it. `#openrouterSignInStatus` (`role="status"`, `aria-live="polite"`) says what happened.
- **Free trial** ([decisions 0071](../decisions/0071-a-free-trial-is-the-default-provider.md) and [0086](../decisions/0086-complimentary-credits-have-no-time-limit.md)). It is shown as "Complimentary Credits", the first option of `#modelProvider` and the choice of an install with no key. While it is picked the key fields are hidden, the model list holds its one model, and `#fsbTrialGroup` shows a `.fsb-trial` block: its terms (`#fsbTrialTerms`), a meter of the percentage left (`#fsbTrialMeter`, `role="meter"`, described by the line under it, which says the same percentage) and how it stands (`#fsbTrialStatus`, `role="status"`): what is left (the percentage), what is left with the words that the credits are temporarily paused, used up, the network's full day, or not available. `refreshFsbTrial()` asks FSB's server when API Configuration opens, at most once a minute, and `renderFsbTrial()` draws what is stored in `fsbTrialState`. The terms say that usage is limited, and to add a key once it is used up. No line names an amount of money, a number of days or a date. The percentage is `leftPercent` of `view()` in [`fsb-trial.js`](../../extension/utils/fsb-trial.js): rounded down, and at least 1 while the trial can still be used. Under the block a line says where a task's content goes, with a link to the privacy page. Test Connection reads the trial's status. While the built-in autopilot is off the block asks nothing.
- **Voice input** ([decisions 0057](../decisions/0057-the-mic-comes-back-inside-heads-up.md), [0058](../decisions/0058-voice-mode-keeps-listening.md) and [0071](../decisions/0071-a-free-trial-is-the-default-provider.md)). In the Voice Input card, `#sttProvider` is an enhanced `.form-select` (Automatic, Complimentary Credits, Browser speech recognition, Your own key) right after `#voiceInputEnabled`, with its own `change` listener because the enhanced select fires no `input`. `#sttQuotaLine` shows what the free trial has left, only while the trial does the mic's work (picked, or found by Automatic with no key that can: `fsbTrialForVoice`, `renderSttQuota`); the figures are those of the stored `fsbTrialState`. Saving after picking Automatic or the trial again lifts a cool-down (`clearFsbVoiceCooldown`), never a pause, a full day or an end. Opening Advanced Settings with voice input on, or turning it on, has the worker read which models the saved keys can use (`askForVoiceModels`). Under the select, `#voiceContinuous` switches continuous voice mode on. While it cannot run, the switch is disabled and dimmed (`.is-disabled`), and `#voiceContinuousWhy` below it, outside the dimmed part, says what is missing (`renderVoiceMode`, `renderContinuous`): voice input, an OpenRouter key or the free trial, one of the two models, OpenRouter's answer, or a key it accepts. A free trial that can be used stands in for a key that is missing, lacks a model or was refused. The switch keeps its value meanwhile.
  - **In Safari** the microphone belongs to FSB's Mac app, so the permission row is `NativeMicSettingsController`'s (`caps.micHost === 'native'`, [decision 0063](../decisions/0063-safari-gets-the-autopilot.md)). It shows what macOS says: allowed, not asked yet, off for FSB, or that the app did not answer. **Test microphone** has the worker listen for ten seconds over the `fsb-mic-test` port and send a level about ten times a second; sound never reaches the page. The level is `.voice-mic-meter`, a 160 by 4px bar in `--fsb-primary` on `--border-color` that is `aria-hidden`, with no transition under reduced motion. The result is a line under the state, announced politely: the microphone works, or FSB heard nothing. With the microphone off for FSB the button is hidden, because macOS will not ask again, and the line names the place in System Settings. Chrome's settings link and its note are hidden. All of its lines are in the catalog. The three settings above the row work as in Chrome, with two choices fewer in `#sttProvider` (Automatic and Your own key). `#sttQuotaLine` never shows, because nothing goes to FSB's server. A test while the mic in the bar listens takes the microphone from it: the Mac has one listener at a time ([decision 0066](../decisions/0066-safaris-bar-gets-the-mic.md)).
- **Listen to** ([decision 0088](../decisions/0088-voice-can-listen-to-one-voice.md), [`your-voice.js`](../../extension/ui/your-voice.js)). `#voiceWho` in the Voice Input card ships `hidden` and shows only in a build that carries the speaker model: `#voiceListenTo`, an enhanced `.form-select` (Everyone, Whoever starts, Only me), a line under it that says what the choice does and does not do (`#voiceListenToNote`), and `#yourVoiceOpen`, a row that says Saved or Not saved and leads to **Your voice**. A choice is stored the moment it is made and is no part of Save. Only me without a saved voice leaves the choice as it was and opens that page. A line that says why nobody is heard is red: there is no model, no saved voice, or no engine that gives FSB the sound (`fsbHearsOnlyMe()` asks what the worker asks for a press of the mic).
  - **Your voice** (`#your-voice`) has a way back, how it stands with the saved voice, what is kept and where, and **Record my voice**. While it records, eight sentences to read aloud take the place of that, with a bar of how much is learnt that stays in view (`.your-voice-progress`), and Cancel. The sentences are dim until the microphone is on. No sound reaches the page: the worker sends how far it is over the `fsb-voice-setup` port. Leaving the page, or 15 seconds out of sight, ends the recording, and so do 15 seconds without a word from the worker. The Save bar is hidden meanwhile, since it would lie over Cancel. **Delete my voice** asks nothing, and goes back to Everyone if Only me was chosen.
  - **What was saved can always be undone.** Under Enterprise mode the Voice Input card is greyed out, and for somebody who saved a voice or made a choice `#voiceWho` moves below it (`.voice-who-outside`) and stays in use, without recording. A build without the model shows it to somebody who chose Only me or saved a voice, and to nobody else.
- **Connection.** `updateConnectionStatus()` sets `.status-dot.connected` (`--fsb-success`), `.disconnected` (`--fsb-danger`) or `.checking` (`--fsb-warning`, pulsing).
- **Theme.** `#themeModeToggle` is a `role="radiogroup"` of `.detail-btn[data-theme-mode]` radios: System, Dark and Light.
  - `setThemePreference()` stores the `fsb-theme` key in `localStorage`. `setupTheme()` calls it on load with the stored value.
  - It also calls `mirrorThemePreference()`. That copies the choice and the theme it resolves to (`fsbThemePreference`, `fsbThemeEffective`) to `chrome.storage.local`, then sends `fsbToolbarThemeChanged` so the service worker reads them for the toolbar icon. Light and Dark choose the icon's tile, and System follows the OS ([`action-icon.js`](../../extension/utils/action-icon.js) `tileFor`, [0043](../decisions/0043-toolbar-icon-follows-the-effective-theme.md)). While System is chosen, `updateSystemThemeListener()` copies each OS switch.
  - `applyTheme()` writes `data-theme` on `<html>`, and `renderThemeModeToggle()` updates `.active` and `aria-checked`.
  - `updateSystemThemeListener()` follows the OS only in System mode.
- **Narrow and print.**
  - At 1024px and below, `.dashboard-sidebar` moves to `translateX(-100%)` and `.menu-toggle` shows.
  - At 768px and below, the header wraps and the toast spans the width.
  - Help sizes its columns from its own width (`container: help`), never the window's: four cards, then two at 60rem and below, then one at 36rem; the two group columns stack at 36rem.
  - `@media print` hides the header, rail, save bar and toast.

**Pill position** in Advanced Settings → Visual Feedback is a miniature viewport with six native radio targets. The selected pill opens inward from its slot. Two strokes stand in for the header and status line, and an orange dot pulses like the activity light in the release notes. The caption names the position. A selection takes effect immediately across tabs, and dragging the live pill updates the picker. [Pill placement](../decisions/0030-pill-placement.md)

**Toolbar Icon** is the first row in Advanced Settings → Automation Behavior. Its card shows FSB's own icon in place of a glyph: the black tile in the dark theme and the white one in the light theme, from the files the toolbar draws at 32px, with a 1px `--border-color` outline. Its one switch (`#fsbIconOpensSearch`, on by default) says where the icon goes on a page that cannot show the bar: the search engine's homepage, or the control panel when it is off. It saves as it changes, like Background Tabs. Where the browser has no search API (Safari), `#fsbSearchEngineRow` shows below it with `#fsbSearchEngine`, an enhanced `.form-select` that saves as it changes (`fsbSearchEngine`, Google until then). [Decision 0055](../decisions/0055-icon-opens-the-search-homepage.md), [decision 0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)

Enterprise mode is the first row in **Advanced Settings → Consent & Audit**. Its native switch saves immediately. When active, the telemetry and two recording switches show their effective off state with the source of the restriction beside each switch. Chrome managed policy also locks the Enterprise mode switch itself. [Enterprise policy and deployment](../../docs/LEGAL.md#enterprise-mode)

It turns the autopilot off as well ([decision 0069](../decisions/0069-enterprise-mode-turns-the-autopilot-off.md)). The page then looks as it does MCP-only, and changes while it is open: `followEnterpriseMode()` hides the API Configuration tab, greys out the cards marked `data-builtin-ai` with the same line under each title ("Controlled by Enterprise mode" or "Managed by your organization"), and undoes both when Enterprise mode goes off. No saved value changes, and unsaved edits elsewhere on the page stay.

## Motion

| Motion | Selector | Timing | With reduced motion |
|---|---|---|---|
| Rail pill | `.nav-item > span` | width 160ms `cubic-bezier(.2,.72,.35,1.06)`, opacity 140ms | keeps running |
| Neighbour widening | `initSidebarProximity()`, on `requestAnimationFrame` | follows the pointer | keeps running |
| Save bar, toast | `.save-bar`, `.status-toast` transform | `--transition-base` | keeps running |
| Toggle | `.toggle-track`, `.toggle-thumb` | `--transition-fast` | keeps running |
| Pill position preview | `.pill-position-marker`, `.pill-position-dot` | opens over `--transition-base`, then rests after two activity pulses | the expanded pill and dot are still |
| Card hover | `.settings-card`; rows inside `.adv-group` stay flat | `all var(--transition-base)` | keeps running |
| Help hover | `.help-card` border and shadow; `.help-row` wash, `.help-card-cta` and `.help-row-go` colour | `--transition-base` (cards), `--transition-fast` (rows) | stopped |
| Panel reveal | `slideDown`, `detailSlideDown` (max-height) | 200ms | keeps running |
| Checking dot | `.status-dot.checking` (`pulse`) | 2s loop | keeps running |
| Vault status pill dot | `.sync-status-pill[data-state="connecting"] .dot` | 2s pulse | runs only under `no-preference` |
| How much of a voice is learnt | `.your-voice-level` width | 250ms ease | stopped |
| Model discovery | `.discovery-status.loading::before` (`discovery-spin`) | 0.8s loop | stopped |
| Tested sites graph | `#memoryGraph` canvas (`KnowledgeGraph`, `requestAnimationFrame`) | a slow orbit while Memory is shown; paused on other sections | no orbit: one still frame, redrawn on resize, theme and language changes; the renderer draws a frame for each drag, zoom, highlight and detail switch |
| Scrolling | `html` `scroll-behavior: smooth` | — | keeps running |

- **Different timings.** The `--transition-*` names are the site's, but the values (150, 200 and 300ms `ease-in-out`) are not. See [motion.md](../foundations/motion.md).

## Copy and i18n

See [voice-and-copy.md](../foundations/voice-and-copy.md).

- **Static text.** control_panel.html keys static text as `data-i18n="panel_<hash>"`, where the hash is the first ten hex digits of the English text's sha256. Dashboard, for example, is `panel_67b6964686`. A few keys are readable, such as `lang_choose`.
- **Script-built text.**
  - [`panel-exact.js`](../../extension/utils/panel-exact.js) (`panel_*`) and [`copy-exact.js`](../../extension/utils/copy-exact.js) (`copy_*`) map English to keys.
  - `showToast()` passes its message to `fsbUiLocale.markExact()`.
  - `refreshFsbSelectOptions()`, registered with `fsbUiLocale.onChange`, re-copies translated option text into the custom menus.
  - The tested sites graph shows hostnames and original benchmark prompts. It translates category names and evidence labels using `fsbUiLine()` and refreshes them when the language changes.
- **Language picker.** `#fsbUiLocaleSelect` in `#advanced`, right after the Theme row, is the extension's only language picker. [`ui-locale-page.js`](../../extension/ui/ui-locale-page.js) boots the locale, calls `mountSelect()` and then `refresh()`.
- **Gate.** [`verify-extension-copy.mjs`](../../scripts/verify-extension-copy.mjs) lists control_panel.html and options.js in `SCOPE`.

## Accessibility

See [accessibility.md](../foundations/accessibility.md).

- **Focus.**
  - `.form-input:focus` and `.form-select:focus` swap the outline for an orange border and `--fsb-focus-ring`.
  - `.fsb-refresh-icon:focus-visible` and `.fsb-stepper:focus-within` show the ring too.
  - `.openrouter-sign-in__btn:focus-visible` shows `--fsb-focus-ring`; the two sign-in buttons are at least 44px square and keep still under reduced motion.
- **Theme switch.** It is a radio group with `aria-checked`, and `renderThemeModeToggle()` keeps it current.
- **Session rows.** The thumbnail Play button is always visible and has a target of at least 44×44px. View, Download and Delete appear on hover, when a row action has keyboard focus, and in narrow layouts. The buttons use `--fsb-focus-ring` on `:focus-visible`.
- **The tested sites graph** canvas answers only to the pointer, so it stays `aria-hidden` with no focusable parts; the legend under it is its text, listing every category with its site count. Selecting a hostname in the search field also displays its example in a live text region. The search and the Overview/Expanded toggle are keyboard controls with a visible focus outline. Under `prefers-reduced-motion` it never orbits or drifts and the toggle does not animate; input still redraws it.
- **Help.** Each available destination has a single link with a target of at least 44px, and `:focus-visible` gives it an orange border and `--fsb-focus-ring`. The glyphs are `aria-hidden`; product names (Lattice, Concierge, PhantomStream, Prometheus, X, Discord) are `translate="no"`. Discord appears as a muted, disabled link with a localized “Temporarily unavailable” label and stays out of the tab order.
- **Model list.** The searchable `.model-combobox` is the keyboard-complete widget: arrow keys move the selection and set `aria-activedescendant`.
- **Hidden headings.** `.visually-hidden` keeps H2 landmarks where the visible heading lives in a decorated row.
- **Your voice.** The title takes the focus when the page opens, the heading of the sentences when a recording begins, and the record button when it ends. How a try ended is a `role="status"` line. The bar is a `role="progressbar"` that tells a screen reader its value in quarters only, so that it does not talk into the recording. Every control there is at least 44px high.
- **Gaps.** Most other controls fail keyboard use; see Known issues.

## Tests that pin it

No test hashes these files. They pin rule bodies, markup and function bodies instead.

| Test | What it pins | In `npm test` |
|---|---|---|
| [control-panel-scroll-containment.test.js](../../tests/control-panel-scroll-containment.test.js) | `getCssRule()` bodies for `html`, `body`, `.dashboard-container`, `.dashboard-main` and `.dashboard-content` (`height: 100vh`, `overflow: hidden`, `min-height: 0`, `overflow-y: auto`, `overscroll-behavior: contain`); memory rows; the print block; the `#branding` `.fsb-foot-ver` placeholder and `versionLabel.textContent` | yes |
| [control-panel-memory-tab.test.js](../../tests/control-panel-memory-tab.test.js) | the graph files byte-identical to `showcase/js/` and loaded before options.js; `#memory` holding `#sessionList`, then `#memoryList`, then `#memoryGraph`; the toolbar, hint and legend markup; pointer input, the styled tooltip, 44px toolbar controls and their focus outline; 44px session row targets shown on keyboard focus; Watch only for indexed recordings; the `memoryGraph` lifecycle, toggle, search, legend and tooltip copy; the renderer's still frames while paused and its Expanded fit; `clearRetiredSiteMapData` | yes |
| [settings-card-select-clipping.test.js](../../tests/settings-card-select-clipping.test.js) | `.settings-card` `overflow: hidden`; `.settings-card.settings-card--select-open` `overflow: visible`, `position: relative` and a positive `z-index`; `setFsbSelectCardOpen`, `closeFsbSelect`, `setOpen(willOpen)` | yes |
| [model-discovery-ui.test.js](../../tests/model-discovery-ui.test.js) | the `.discovery-status` variants, `.model-combobox`, and `.fsb-refresh-icon` (`appearance: none`, `:focus-visible` with `--fsb-focus-ring`, disabled) | yes |
| [providers-panel-ui.test.js](../../tests/providers-panel-ui.test.js) | no `.provider-roster` or `.compatibility-badge`; `[hidden]` rules for `.agent-conn-actions` and `.test-btn` | yes |
| [voice-input-settings-ui.test.js](../../tests/voice-input-settings-ui.test.js) | the Voice Input card's switch and its default-off copy, `#sttProvider` after it with the schema values in order, `#sttQuotaLine` and when it shows, `#voiceContinuous` and the line for each reason it is greyed out, with the free trial standing in for a key, `fsb-trial.js` and `voice-models.js` loaded before options.js, the three one-time defaults in background.js, and Safari's microphone row: a state for each answer of macOS, a test with its level and result, a test that cannot finish, which controller each browser gets, and Safari's shorter `#sttProvider` with its line | yes |
| [fsb-trial-panel.test.js](../../tests/fsb-trial-panel.test.js) | API Configuration on the free trial, run from the shipped page: a new install opens on it with no key field and one model; the terms; the status call with the stored trial ID; what is left; the lines for a trial that is used up, paused, refused for the day or not available; a last day stored by an older version, which ends nothing; no date and no number in any language's lines; Test Connection | yes |
| [provider-keys.test.js](../../tests/provider-keys.test.js) | the form shows a saved key readable and saves it encrypted, an unchanged key keeps its stored form, a key that does not open, and a save that cannot encrypt | yes |
| [safari-autopilot.test.js](../../tests/safari-autopilot.test.js) | in Safari: which settings can be changed (the autopilot's and the mic's) and which cannot (the agents', and the mic's with its switch off), here and over MCP; the `fsb-mic-test` port only for the control panel's top frame; card approval from the selected control panel tab | `npm run test:safari` |
| [openrouter-sign-in.test.js](../../tests/openrouter-sign-in.test.js) | `#openrouterSignIn` markup in the OpenRouter group (hidden at first, the catalogued labels, the live status), the module loaded before options.js, the `.openrouter-sign-in__btn` 44px, focus and reduced-motion rules, the `[hidden]` rule, the optional `identity` permission; runs the options.js block from `// ---- Sign in with OpenRouter` to its end marker in a sandbox | yes |
| [agent-sunset-control-panel.test.js](../../tests/agent-sunset-control-panel.test.js) | no supplementary-plane characters (emoji) in control_panel.html, options.css or options.js | yes |
| [extension-ui-locale.test.js](../../tests/extension-ui-locale.test.js) | one `#fsbUiLocaleSelect` (`form-select`, `translate="no"`) inside `#advanced` after `#themeModeToggle`; static text matches the catalog; no inline `<script>` | yes |
| [action-icon-behavior.test.js](../../tests/action-icon-behavior.test.js) | the body of `function mirrorThemePreference(` in options.js sets `fsbThemePreference: preference,` and `fsbThemeEffective: resolveEffectiveTheme(preference)`, then sends `{ action: 'fsbToolbarThemeChanged' }`; `function setThemePreference(` calls `mirrorThemePreference(preference);` and `function updateSystemThemeListener(` calls `mirrorThemePreference('system');` | yes |

- **First match wins.** `getCssRule()` matches the first `<selector> {` text in options.css, with no anchor. Any rule placed earlier whose text ends that way would be read instead: `.modal-body {` for `body`, or a new `.settings-card {` or `.dashboard-content {` block. Keep new rules after the pinned ones.
- **Style ratchet.** [`check-style-literals.mjs`](../../scripts/check-style-literals.mjs) counts options.css's raw values.

## Known issues

- **Filled status controls.** In dark mode the Beta badge uses dark ink on the softer amber ([0015](../decisions/0015-status-colours-soften-in-dark-mode.md)). The "Stop all" button still has white text on the softer red (2.99:1); its `#b91c1c` hover needs the white. In light mode the Beta badge's white label is 3.0:1 at 0.6rem, below AA. The consent badges (Sensitive, Blocked, write) set their fill inline; options.css gives them dark ink on amber (5.4:1) and white on red (4.8:1), and dark ink in dark mode.
- **Light text differs from the core.** `--text-primary` is `--gray-900` (`#171312`), not `--fsb-text-primary` (`#1f1a17`); secondary and muted are darker too.
- **Off-grid spacing.** The `.dashboard-container` scale breaks the 4px grid: 0.2rem is 3.2px and 0.6rem is 9.6px ([spacing-layout.md](../foundations/spacing-layout.md)).
- **Fonts.** The Poppins `@font-face` rules load for nothing: no control-panel rule uses Poppins.
- **Toasts carry errors.** `.status-toast.error` exists and options.js raises dozens of error toasts; failures belong inline, next to the control. The toast also:
  - has no live region;
  - dismisses with a bare "X";
  - shows the theme switch as the untranslated text `${mode} theme`.
- **Keyboard gaps.**
  - Rail items are `li` elements with click handlers only.
  - `.modern-toggle input { display: none; }` drops every toggle's checkbox from the tab order and the accessibility tree.
- **No navigation below 1025px.** At 1024px and below the rail slides off-screen and `#menuToggle` appears, but no script references `menuToggle` or `dashboardSidebar`. A headless capture at 1000px shows the hamburger and no rail. The comment above `.menu-toggle, .sidebar-overlay` says the rail stays docked at every width.
- **Stale comment.** options.css calls `.fsb-select` unused, but `initFsbSelects()` builds one for every select.
- **Colour-only status.** The header dot shows connection by colour alone; `updateConnectionStatus(status, text)` ignores `text`.
- **Untranslated titles.** "Toggle Menu", "Toggle visibility" and "More actions" have no keys; two-word attributes slip past the copy gate.

## Sources

- [`control_panel.html`](../../extension/ui/control_panel.html): `.dashboard-header`, `#dashboardSidebar`, `.nav-item`, `.content-section`, `.adv-group`, `.modern-toggle`, `#themeModeToggle`, `#fsbUiLocaleSelect`, `#saveBar`, `#statusToast`, `#branding`
- [`options.css`](../../extension/ui/options.css): `:root`, `[data-theme="dark"]`, `.dashboard-container`, `.dashboard-sidebar`, `.nav-item > span`, `.settings-card`, `.adv-group`, `.toggle-track`, `.fsb-select`, `.status-toast`, `.menu-toggle, .sidebar-overlay`, `@media (max-width: 1024px)`
- [`options.js`](../../extension/ui/options.js): `switchSection`, `initializeSections`, `initSidebarProximity`, `initFsbSelects`, `refreshFsbSelectOptions`, `showToast`, `handleKeyboardShortcuts`, `setThemePreference`, `mirrorThemePreference`, `setupTheme`, `updateConnectionStatus`, `initOpenRouterSignIn`, `renderOpenRouterSignIn`, `signInWithOpenRouter`, `signOutOfOpenRouter`, `normalizeSttProvider`, `renderSttQuota`, `clearFsbVoiceCooldown`
- [`openrouter-sign-in.js`](../../extension/utils/openrouter-sign-in.js): `createPkce`, `authUrl`, `readCallback`, `exchange`, `signIn`, `fingerprint`, `available`
- [`ui-locale-page.js`](../../extension/ui/ui-locale-page.js), [`panel-exact.js`](../../extension/utils/panel-exact.js)
