# In-page overlays

Status: current. The status pill replaced the progress card in PR #173 ([decision 0008](../decisions/0008-status-pill-replaces-progress-card.md)).

## What it is

The overlays are what FSB draws on web pages it does not own. One content script, [`visual-feedback.js`](../../extension/content/visual-feedback.js), defines eight classes, each used as one singleton on `window.FSB`. [`messaging.js`](../../extension/content/messaging.js) drives them from service-worker messages.

| Overlay | Class in `visual-feedback.js` | Driven by (`messaging.js` unless named) |
|---|---|---|
| Status pill | `ProgressOverlay` | `sessionStatus`, carrying `buildOverlayState` from [`overlay-state.js`](../../extension/utils/overlay-state.js); and `FSB.headsUp`, which opens it into the [Heads up](heads-up.md) bar |
| Replay player | `ReplayPlayerOverlay` | `sessionStatus` with `overlayState.replay` |
| Viewport glow | `ViewportGlow` | `sessionStatus`, `executeAction`, `triggerPulseStart` |
| Trigger badge | `TriggerBadge` | `triggerPulseStart`, `triggerPulseStop` |
| Action glow | `ActionGlowOverlay` | `executeAction` (box or text), `triggerPulseStart` (pulse) |
| Element inspector | `ElementInspector` | Ctrl+Shift+E |

- **Hosting.** Every host resets with `all: initial`. `promoteToTopLayer` sets `popover="manual"` and calls `showPopover()`. Without the Popover API, or if it throws, the host is appended to `<html>` at `z-index: 2147483647`. See [decision 0006](../decisions/0006-overlays-in-shadow-dom-top-layer.md).
- **Re-stacking.** `show()` on the pill, the replay player and the glow runs `hidePopover()` then `showPopover()`, so they land above popovers the page opened since. The top layer has no z-index, so the host promoted last paints on top. The glow and the target highlight call `raiseStatusChrome()` after they promote, so the pill and the replay player stay above them. The [vault pill](vault.md) stays above them all: whatever enters the top layer calls `raiseVaultPrompt()`, since a prompt that something covers takes no input.
- **What raises them.** Action tools carry `visual_reason` and `client` (`VISUAL_SESSION_FIELDS` in [`tool-definitions.js`](../../extension/ai/tool-definitions.js)). The first such call starts an implicit visual session, and `is_final: true` ends it. A later action on the same page starts a session with its own token. The worker checks expiry against the current deadline after any action tick already writing to the same tab finishes. Read-only tools such as `read_page` carry neither field, so they never raise or extend one (`_recordVisualSessionTickIfPresent` in [`mcp-bridge-client.js`](../../extension/ws/mcp-bridge-client.js)).
- **Modal dialogs.** While a page's modal dialog is open under the pill, the pill's host is inside it, since a modal dialog makes everything outside it dead to the mouse (`reach` in [`pill-placement.js`](../../extension/content/pill-placement.js)). It moves back when the dialog closes.
- **Cleanup.** The `beforeunload` listener destroys every overlay but the trigger badge, and leaves the pill while the bar or an answer is up ([heads up](heads-up.md)). A `pagehide` that is not entering the back-forward cache destroys the action glow and the replay player.
- **Recording.** Session recordings keep the pill, both glows, the trigger badge and the replay player, though the page capture leaves out everything on `<html>`. [`page-recorder.js`](../../extension/content/page-recorder.js) serializes each host by its `data-fsb-overlay-role` into the overlay events, with quoted text blanked. The player draws them back in its mirror ([`recording-player-overlays.js`](../../extension/ui/recording-player-overlays.js)), and its "Show FSB overlays" switch hides them. A line with the user's spoken words (class `words`) becomes an ellipsis. The vault pill and the inspector are never recorded ([decision 0027](../decisions/0027-session-recordings-show-overlays.md)).
- **One mark is off the page: the tab glow.** [`tab-glow.js`](../../extension/content/tab-glow.js) redraws the site's icon in the tab strip in orange, with a glow around it, while a run or an outside agent works in the tab, and for the answer to a task from Heads up until the user opens the tab. While the work goes on it takes turns with the site's own icon, on the tab in front as well, and all marked tabs change together. A browser lets an extension style nothing else there. The mark is a 32px picture in a `<link rel="icon">` of FSB's own, last in the head and marked `data-fsb-overlay`, so recordings leave it out, and so do the change reports agents read. Safari looks at a page's icon only as the page loads, so there the mark is a sign before the title instead: a half circle for work, a full one for an answer (`titleMark`, [decision 0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md)). The page's own icon links are set aside while it shows (`rel="icon-aside"`) and put back after, and before the page is left, so the history keeps the page's own icon. An address the page writes to FSB's link meanwhile becomes its own icon (`adopt`). Only an icon the page may read itself is drawn, since the page can read the picture; any other leaves an orange dot. A page whose policy takes no `data:` pictures gets FSB's icon. Driven by `glow` and `behind` in the [Heads up](heads-up.md) state, or in a message of their own (`mark`) for an outside agent, whose mark comes and goes with its pill. The worker says that the user is on another tab, since a page kept drawing for an agent reads as visible ([decision 0056](../decisions/0056-the-autopilots-tab-comes-forward-and-glows.md), [0064](../decisions/0064-the-tab-glow-is-the-sites-icon-in-orange.md) for its look, [0065](../decisions/0065-an-outside-agents-tab-glows-too.md) for outside agents and [0089](../decisions/0089-the-tab-glow-shows-on-the-tab-in-front-and-keeps-one-clock.md) for the tab in front and the clock).

## Palette and tokens

The overlay accent is `#ff8c00`, deliberately not the panel and site orange `#ff6b35` ([decision 0003](../decisions/0003-overlay-accent-ff8c00.md)). The product palette `--fsb-*` ([`product-surface.css`](../tokens/product-surface.css)) never appears on a page.

The colours are literals inside the shadow-root stylesheets of `visual-feedback.js` and the bar's `heads-up.js`. [`overlay.css`](../tokens/overlay.css) catalogues them as `--fsb-ov-*` tokens; each names its source selector and property, and `checkOverlayTokens` in [`verify-design-system.mjs`](../../scripts/verify-design-system.mjs) fails when one drifts. It reads every stylesheet assigned to a `textContent`, inline or through a named constant such as `PILL_CSS`. Nothing in the extension reads these variables. Specimen: [overlay palette](../guidelines/color-overlay.card.html).

| Overlay | Tokens | Values |
|---|---|---|
| Viewport glow | `--fsb-ov-thinking-*`, `--fsb-ov-acting-*`, `--fsb-ov-watching-*`, `--fsb-ov-calling-*` | `#ff8c00` to `#f59e0b`; `#ff6600` to `#ff8c00`; `#ff8c00` to `#ffa500`; `#8b5cf6` to `#a78bfa` |
| Status pill | `--fsb-ov-pill-*`, `--fsb-ov-accent`, `--fsb-ov-progress-fill`, `--fsb-ov-done`, `--fsb-ov-error`, `--fsb-ov-guarded*`, and the bar's in [Heads up](heads-up.md#palette-and-tokens) | `#000000` body, `#f1f5f9` status, `#94a3b8` name and timer, fill `#ff8c00` to `#ff6600`, done `#34d399`, error `#f87171`, blocked `#f5a524` with its note in `#f5cf8f` |
| Replay player | `--fsb-ov-replay-*` | `rgba(8, 8, 8, 0.94)`, `#ff9f2e`, hover `#ffb45c`, fill `#ff8c00` |
| Trigger badge | `--fsb-ov-badge-*` | `rgba(20, 16, 12, 0.88)`, text `#fff5e6`, orange dot |
| Action glow | `--fsb-ov-target-border`, `--fsb-ov-target-fill` | `2.5px solid rgba(255, 140, 0, 0.8)`, orange at 4% |
| Tab glow | `--fsb-ov-accent` | the site's icon at 24px of a 32px picture, redrawn in shades of `#ff8c00`: its main tone becomes the accent, lighter parts go up to 82% toward white and darker ones up to 62% toward black. Behind it a glow in the accent, two passes of a 4px blur at 90%. Drawn on a canvas, so the value is a constant in the script, which [`tab-glow.test.js`](../../tests/tab-glow.test.js) holds to the token |

- **Untokened.** The inspector (`#FF8C00` pill and header, white `#fff` panel, `#333` text) has no tokens. Each pill state sets its own accent and ring on `.pl-host` (`--c1`, `--ring`; see States); only the thinking and blocked accents have tokens.
- **Type.** The system stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`) everywhere but the pill. The pill's status line is `500 12.5px system-ui` (`PILL_STATUS_FONT`); its agent name, timer, count and third row use `PILL_MONO`, the platform stack of [0012](../decisions/0012-platform-mono-for-technical-text.md), which draws Monaco on macOS. A shadow root ignores `@font-face`, so the pill uses only fonts the system has, and its wordmark is drawn as outlines (`PILL_WORDMARK_SVG`).

## Anatomy

| Overlay | Host | Where and size | Shadow root | Pointer events |
|---|---|---|---|---|
| Status pill | `#fsb-progress-host` | at the saved edge position, bottom center until one is saved, with a 16px minimum inset, up to 248px wide (`PILL_MAX_W`), or 320px as the bar | closed | press or drag the pill, and the bar's buttons and card |
| Replay player | `#fsb-replay-player-host` | bottom centre at `max(16px, env(safe-area-inset-bottom))`, `min(560px, calc(100vw - 32px))` | open | `.fsb-replay-shell` takes clicks; none while collapsed or fading |
| Viewport glow | `#fsb-viewport-glow-host` | full viewport; four 6.5px edge bars over an inset ambient glow | closed | none |
| Trigger badge | `#fsb-trigger-badge-host` | `.badge-root` pill 14px from bottom and right | closed | none |
| Action glow | `#fsb-action-glow-host` | full-viewport host; `.box-overlay` or `.text-highlight` rects over the target | closed | none |
| Inspector | `#fsb-inspector-overlay`, `#fsb-inspector-panel`, `#fsb-inspector-indicator` | dashed hover box; panel 20px from bottom and right, 350px wide, up to 400px tall; pill 10px from the top, centred | panel only, open | hover box and pill none; the panel takes clicks |

`markOverlayElement` identifies FSB hosts by role. The status pill, its bar and the replay player expose their controls to assistive technology.

- **Status pill** (`.pl-body`): black, radius 18 at every size, and a 1px ring in the state colour drawn by its shadow, `0 8px 32px` black at 40%. Widths and heights are set in px so they ease.
  - **Top row.** The white wordmark sits 12px from the left in a 32px slot. It uses Poppins F at 200 and S at 900 at 17px, with a drawn B. A 1×14 divider in white at 16% separates the mark from the agent name, which uses 9.6px mono capitals at 0.16em in `#94a3b8`. The row adds a check mark when done and shows the 10.5px mono `M:SS` timer. It is 36px tall. FSB's own autopilot omits the divider and agent name (`.anon`).
  - **Status line:** system UI 500 at 12.5px on 17px in `#f1f5f9`, two lines at most, then an ellipsis. A count (10.5px mono, `#ffb45c`) sits at the right when the progress label carries a number.
  - **Voice mode** ([decision 0058](../decisions/0058-voice-mode-keeps-listening.md)). While the mic listens and the box is closed, five 2px bars in `#ff8c00`, 14px tall and 2px apart, stand before the timer (`.pl-lvl`), and the pill is 26px wider (`PILL_LEVEL_W`). While the user speaks, their words take the status line in `#ffb45c` (`.pl-said`), the last ones when not all fit, and the status goes on under them. These are the only words of the user a page's shadow root ever holds.
  - **One voice** ([decision 0088](../decisions/0088-voice-can-listen-to-one-voice.md)). For a voice FSB ignores the level and the words stand still, as if nobody had spoken. When FSB could not tell who spoke, "Can't tell voices apart" has the status line for 4 seconds (`.pl-unlocked`), in the status line's own colour. The user's words and what became of them come before it.
  - **Third row** (`.pl-meta`, 26px): the agent id on hover (`.k-who`), or for a capability call a 24px tick in the state colour, the capability slug in `#cbd5e1` and its readiness tag in `#34d399`, amber when blocked (`.k-cap`). A blocked site shows the note instead (`.pl-note`, 44px, 11.5px on 17px in `#f5cf8f`, `.k-guard`).
  - **Track:** 2px, white at 10%, inset 12px and 14px, 4px from the bottom; a 38% fill sweeps, or `scaleX` shows a known percent.
  - **Shapes** (`_render`). The seed is 56×36. The top row is 68px plus the timer width, with room for the name or check mark when present. The full pill takes the status line's width and uses 248px for a capability call or a blocked site. Its height includes the top row, 5px spacing and 17px per status line, plus 20px for a third row or 38px for the note. The open bar is a fourth shape ([Heads up](heads-up.md#anatomy)).
- **Replay player.** `.fsb-replay-controls` is a `32px auto minmax(80px, 1fr) 54px` grid, at least 44px tall, 12px radius, 10px backdrop blur: a 30px round play/pause, the time, a 3px track under a range input, and a 54×28 speed pill. At 430px wide or less the time hides. Collapsed, a 3px `.fsb-replay-minimal-track` inset 8px remains.
- **Action glow geometry** (`_buildHighlightSpec`):
  - Target: `_findHighlightTarget` keeps interactive tags and roles. Otherwise it climbs up to 5 ancestors to an interactive one or one at least 32×32, stopping when the next parent is more than 3× wider.
  - Text mode: links up to 72px tall and `min(80vw, 560px)` wide, and inline text up to 56px tall and `min(75vw, 520px)` wide. Each line rect is padded 4px left and right and 2px top and bottom, radius 6px.
  - Box mode otherwise. Padding is 4 for `INPUT`, `TEXTAREA` and `SELECT`, 6×4 for elements 40px tall or less, 6 otherwise. The radius is the element's top-left radius plus 4, kept between 6 and 18 (8 or 10 when it cannot be read).
- **Inspector panel.** An orange header with the tag and id, then "Selectors FSB Would Try" (`FSB.generateSelectors`), "Attributes", "Interactability" (OK or FAIL for visible, enabled, in viewport, pointer events), "Position" and "Text Content".

## States

**Status pill** (`ProgressOverlay.update`). The first state that applies wins, top to bottom.

| State | Set by | Accent, ring | Look |
|---|---|---|---|
| Done, error, partial, stopped | `lifecycle: 'final'` with that `result`; any other result reads as done | `#34d399` at 55%; `#f87171` at 55%; `#f5a524` at 65%; `#94a3b8` with white at 22% | the timer freezes and the track fills in the accent; done adds a check mark and "Done". The pill holds 3s (`PILL_FINAL_HOLD_MS`), then leaves. After a run started in the bar it stays while the answer is up (`pin`) |
| Blocked | `overlayState.guarded` | `#f5a524`, amber at 65% | the note row with the capability's note text; it stays open until the next call |
| Waiting | `overlayState.reconnecting`, which the page watchdog sets after 60s without a `sessionStatus` | `#94a3b8`, white at 22% | the wordmark at 50%; "Waiting for next automation update", or "Reconnecting to the active page". A request that waits for the user looks the same, with "Waiting" and no time (`showEnd`) |
| Listening, mic closed | `showEnd` from the bar, in voice mode with nothing at work | the default orange; `#94a3b8`, white at 22% for a closed mic | "Listening" with the level and no time, until a task starts; "The mic is off after 5 minutes of quiet" for 3s |
| Capability call | phase `calling` | `#a78bfa`, violet at 45% | the third row: tick, capability slug and readiness tag ("T1 ready") |
| Trigger watch | phase or mode `trigger-watch` | `#ffa500`, orange at 30% | the caption, or "Watching DOM for change"; it folds after 4s (`PILL_WATCH_FOLD_MS`) |
| Acting | phase `acting`, `writing` or `switching_tab` | `#ff7a00`, orange at 42% | |
| Thinking | any other phase | `#ff8c00`, orange at 30% | |

- **Who is acting.** The top row names the MCP client (`clientLabel`), left out for FSB's own autopilot. The short agent id (`agentIdShort`) shows in the third row on hover.
- **Stop** is a round button of the bar: a press on the pill opens it beside the pill, for an outside agent too ([Heads up](heads-up.md)).
- **Fold.** 2.6s after the status last changed, the pill folds to its top line (`PILL_FOLD_AFTER_MS`); a new status opens it again.
- **Trigger pulses** only relabel a pill that is up. `update()` returns before a pill exists, so a pulse never creates one, and a pill that is leaving keeps leaving.
- **Clearing.** `update()` with `lifecycle: 'cleared'` only drops a trigger watch back to thinking. Every other clear goes through `dismiss()`, which runs the exit. A frozen pill ignores updates until `reset()`.

**Viewport glow** (`ViewportGlow.setState`). It shows only while `overlayState.highlight.animated` is true: a running session whose `animatedHighlights` is on. The control panel's "Animated Action Highlights" toggle (`#animatedActionHighlights` in [`control_panel.html`](../../extension/ui/control_panel.html)) sets that for autopilot. MCP manual actions (`source: 'mcp-manual'`) light `acting` for the action and destroy the glow after it.

| State | When | Lap (`_getDuration`) | Colours | Opacity, brightness |
|---|---|---|---|---|
| thinking | every other phase, and between actions | 6s | `#ff8c00` to `#f59e0b` | 1, 1.625 |
| acting | phase `acting`, `writing` or `switching_tab`; during an action | 4s | `#ff6600` to `#ff8c00` | 1, 1.95 |
| watching | a trigger is armed, unless acting | 5s | `#ff8c00` to `#ffa500` | 0.85, 1.4 |
| calling | phase `calling` | 4s | `#8b5cf6` to `#a78bfa` | 1, 1.5 |

- **Action glow:** `box`, `text`, or `trigger-pulse` (a box with `.trigger-pulse`). `clearPulse` removes only a pulse, never an action highlight. The glow goes when its target leaves the DOM.
- **Replay player:** `playing` (controls collapse after 3s idle; hover, focus and scrubbing hold them), `paused` (play shown, controls stay), `decision` (play, scrub and speed disabled), then terminal `completed`, `stopped` or `failed` (disabled, hold, fade, destroy). Speeds cycle through `REPLAY_PLAYER_SPEEDS`, ½× to 8×, default 2×. Seeking is forward only: a backward drag snaps back.
- **Trigger badge:** "N watching · M fired" while either count is above 0; the fired part hides at 0.
- **Inspector:** on, the hover box follows `elementFromPoint` and page clicks are captured and cancelled; a click opens the panel; close hides it.

## Motion

| Overlay | Timing |
|---|---|
| Pill text | a change waits at least 400ms (`PROGRESS_TEXT_DEBOUNCE_MS`) and every line stays at least 1200ms (`MIN_DISPLAY_DURATION_MS`). The first write and `final` skip both. A generic thinking label is held back for the first 1000ms. A new line scales in from 110% and unblurs from 4px over 0.42s, `cubic-bezier(0.16, 1, 0.3, 1)` (`plInA`, `plInB`); the old one shrinks to 90% and blurs out over 0.3s (`plOutA`, `plOutB`) |
| Pill shape | the host pops in over 0.4s, `cubic-bezier(0.3, 1.5, 0.5, 1)`, from 30% scale, 16px toward the docked edge and a 6px blur (`plPop`), as the seed. The top line opens at 240ms and the status at 560ms (`PILL_SPAWN_BEATS`). Growing eases width and height over 0.52s, `cubic-bezier(0.5, 0, 0.15, 1.22)`; shrinking takes 0.42s after 0.08s, `cubic-bezier(0.5, 0, 0.2, 1)`. Content leaves before a shape shrinks and arrives after it starts to grow |
| Pill end | done holds 3000ms (`PILL_FINAL_HOLD_MS`). The exit runs the spawn backwards: the status folds, the pill draws back to the seed at 300ms, exits toward its edge at 760ms and is removed at 1080ms (`PILL_EXIT_BEATS`). A new call during the exit morphs it back |
| Pill and icon | the toolbar icon's four motions play on one clock (`PILL_FORMS`): sweep 1.2s, orbit 4s, ring 1.6s, breathe 2.4s. The service worker picks one: breathe, then ring, then orbit or sweep. Orbit and sweep rest when the task ends or the agent says that it is done (`endActivity` in [`action-icon.js`](../../extension/utils/action-icon.js)), or else 60s after the last call in the tab (`ACTIVITY_TTL_MS`), so they do not stop and start between two steps |
| Viewport glow | fades in over 0.6s (`vgIn`) and out over 0.5s (`VIEWPORT_GLOW_FADE_OUT_MS`). One requestAnimationFrame bead, 12% of the perimeter with a 2% fade at each end, at even speed on every edge; a state change keeps the bead in place; ambient and filter ease over 0.5s |
| Action glow | `fsbActionGlow` 1.5s pulse with `fsbGlowAppear` 0.3s (scale 1 to 1.03 and back); `fsbTextGlow` 1.3s; `fsb-trigger-pulse` 2.4s (opacity 0.55 to 0.92, scale 1.025); fades 0.25s box, 0.18s text; `hide()` removes it after 250ms |
| Replay | controls hide after 3000ms (`REPLAY_PLAYER_HIDE_DELAY_MS`), sliding 6px over 0.18s; a finished replay holds 3000ms and fades 200ms (`REPLAY_PLAYER_FADE_MS`) before `destroy()` |
| Trigger badge | 220ms fade with a 4px rise; the dot breathes over 2.4s; removed 250ms after both counts reach 0 |
| Tab glow | in Safari the sign in the title is steady. Elsewhere the orange picture and the site's own icon take turns every 1.2s (`SWAP_MS`), half of the toolbar icon's 2.4s breathe. The time of day says which is due, so all marked tabs change together. The tab in front does so 100ms after the beat (`LATER_MS`), which puts it in one redraw with tabs behind whose timers macOS holds back. Steady for an answer and under reduced motion. A dot, where there is no icon to draw, dims to 45% instead. A browser holds back a hidden tab's timers, so one that FSB does not keep active may change late, and stand once for up to a minute |
| Highlight | box-shadow 0.15s, held 500ms by default and 2000ms through the handler |

**Silence.** In the page, 60s without `sessionStatus` turns the pill to waiting (`FSB._overlayWatchdogTimer` in `messaging.js`), and 120s after that every overlay is removed (`FSB._overlayOrphanTimer`): 180s after the last status. In the worker, `planMcpVisualSessionReplay` in [`mcp-visual-session.js`](../../extension/utils/mcp-visual-session.js) replays a stored session as "Waiting for MCP client" once it is idle over 60s (`MCP_VISUAL_SESSION_DEGRADE_AFTER_MS`) and clears it after 120s (`MCP_VISUAL_SESSION_ORPHAN_CLEAR_AFTER_MS`). An MCP visual session also ends 60s after its last action (`MCP_VISUAL_LIFECYCLE_DEATH_MS` in [`mcp-visual-session-lifecycle.js`](../../extension/utils/mcp-visual-session-lifecycle.js)).

**Reduced motion** (`@media (prefers-reduced-motion: reduce)` in each stylesheet; see the [motion foundation](../foundations/motion.md)):
- **Pill:** no transitions or animations. Shapes, text and colours still change, and the icon's motions hold their first frame: the orbit keeps its bead, standing still (`_reduced`).
- **Replay:** no transitions; `_scheduleTerminalRemoval` destroys a finished player with no fade.
- **Badge:** an 80ms opacity change only; the dot rests at 0.85.
- **Action glow:** no transitions or loops; the trigger pulse holds a still border.
- **Viewport glow:** the bead holds its first frame and the glow clears without a fade. The bead follows changes to the preference while the glow is visible.
- **Not handled:** the highlight.

## Copy and i18n

- **Helper.** Every string goes through `ov(key, english, subs)`, which asks `fsbUiLocale.text` and falls back to the English with `$NAME$` substitution. Keys live in the catalogs under `extension/_locales/` ([English](../../extension/_locales/en/messages.json)).
- **Labels from the worker.** `OVERLAY_LABELS` translates only exact English labels ("Acting…" keeps its ellipsis). Task titles, model summaries and AI status text show as sent.
- **Language change.** `writeLabel` and `writeKeyed` remember each source string; `refreshOwnedChrome` redraws them on `fsbUiLocale.onChange` and sets `lang` on the root.

| Where | English | Keys |
|---|---|---|
| Pill | its name "Steer or stop the autopilot", "Done", the phase and detail labels such as "Watching DOM for change" | `headsup_open`, `entry_done_pill`, `entry_phase_*`, `entry_detail_*`, `headsup_status_*` |
| Badge | "$COUNT$ watching", "$COUNT$ fired" | `entry_watching`, `entry_fired` |
| Replay | "Replay controls", "Pause replay", "Play replay", "Replay position, forward seek only", "Replay speed $SPEED$. Activate to change to $NEXT$" | `entry_replay_*`, `entry_pause_replay`, `entry_play_replay` |
| Inspector | "FSB Inspector Mode (Ctrl+Shift+E to exit)", "Click an element to inspect", "Selectors FSB Would Try" | `entry_inspector`, `entry_inspect`, `entry_selectors` |

- **The gate.** [`verify-extension-copy.mjs`](../../scripts/verify-extension-copy.mjs) lists this file in `SCOPE`. A quoted string that starts with a capital or a `$PLACEHOLDER$` and has three or more words must be an English catalog message (`isProse`). Text in markup built in JS must go through `ov()`. Identifiers must not read as sentences: name fonts and keyframes in kebab-case (`fsb-trigger-badge-dot`). See the [voice and copy foundation](../foundations/voice-and-copy.md).

## Accessibility

- **Placement.** A press opens the bar; dragging the pill 6px starts moving it. The outline marks the nearest slot. Release to save or press Escape to cancel. The six radio controls in the control panel give keyboard and single-click access to the same positions. The page receives automated pointer gestures beneath the pill. [Pill placement](../decisions/0030-pill-placement.md)
- **Assistive technology.** The status pill is a button that opens the bar, with Stop in it, and the replay player exposes its playback controls. Decorative overlays are hidden.
- **Replay player.** `role="group"` named "Replay controls", native buttons, a named range input, a speed button whose name gives the next speed. Toggle and speed show a focus-visible border, the scrubber thumb appears on focus, and focus holds the controls open.
- **Keyboard.** Enter on the pill opens the bar. Ctrl+Shift+E toggles the inspector (the `keydown` listener checks `e.key === 'E'`). The replay controls work by keyboard.
- **Not colour alone.** Every state also changes text or shape: the status line, "Done" and its check mark, the third row, the note.
- **Contrast.** Overlay text sits on its own dark surface, never on page content. Gaps are below; rules in the [accessibility foundation](../foundations/accessibility.md).

## Tests that pin it

Several pins match exact source text, comments included.

- [`overlay-stability-cadence.test.js`](../../tests/overlay-stability-cadence.test.js): the 400ms debounce and the 1200ms dwell, coalescing to the latest text, the `final` flush, a fill that never moves back and resets with each session, the action glow's cached rect and its removal when the target leaves, the pill's tone changing at once while its text waits, and the old status line falling back as the new one arrives.
- [`overlay-content-audit.test.js`](../../tests/overlay-content-audit.test.js): the 1000ms thinking hold, the first-sentence guard, the reduced-motion blocks, the done tone and "Done", the 3s hold, the exit beats at 300, 760 and 1080ms, a new call reviving a leaving pill, the bead held still under reduced motion, and the glow's 500ms fade after a final or cleared status.
- [`replay-player-overlay.test.js`](../../tests/replay-player-overlay.test.js) (run by `pretest`): host id and role, no `aria-hidden`, the 2× default and its name, `left: 50%`, `bottom: max(16px`, the 3px rail, the 999px speed pill, the 3000ms hide, the terminal fade, the reduced-motion skip, the backward-seek snap.
- [`lattice-replay-background-contract.test.js`](../../tests/lattice-replay-background-contract.test.js) and [`lattice-replay-playback.test.js`](../../tests/lattice-replay-playback.test.js): exact markup and constants such as `const REPLAY_PLAYER_SPEEDS = Object.freeze([0.5, 1, 2, 4, 8])`. The comment `// Singleton instance for progress overlay` bounds a source slice.
- [`trigger-observe-pulse.test.js`](../../tests/trigger-observe-pulse.test.js): the pulse lifecycle, `animation: fsb-trigger-pulse 2.4s`, keyframes free of `box-shadow`, `top`, `left` and `width`, and the reduced-motion stop.
- [`action-icon-behavior.test.js`](../../tests/action-icon-behavior.test.js): the toolbar icon in [`action-icon.js`](../../extension/utils/action-icon.js) must match `_getDuration()`'s acting 4000, the `.state-acting` colours, the `PILL_FORMS` periods, the 38% `.pl-fill` and `fsb-trigger-badge-dot`; and a motion rests with the task or the agent it was for. The pill's ring is driven by the shared clock, so `visual-feedback.js` has no ring keyframe or 1.6s cadence.
- [`test-overlay-state.js`](../../tests/test-overlay-state.js): `buildOverlayState` and stale-message handling. [`badge-agent-id.test.js`](../../tests/badge-agent-id.test.js), in no npm script: the short agent id in `.pl-who`.
- [`extension-ui-locale.test.js`](../../tests/extension-ui-locale.test.js): `ui-locale.js` loads right before `visual-feedback.js`; `overlayLabel` and the redraw. [`trigger-lifecycle.test.js`](../../tests/trigger-lifecycle.test.js) (case U.2) and [`extension-content-script-files-completeness.test.js`](../../tests/extension-content-script-files-completeness.test.js): load order and injection lists.
- [`mcp-visual-session-contract.test.js`](../../tests/mcp-visual-session-contract.test.js), [`mcp-visual-tick-lifecycle.test.js`](../../tests/mcp-visual-tick-lifecycle.test.js): the 60s session death, and the tab glow that begins and ends with the session.
- [`page-recorder-content.test.js`](../../tests/page-recorder-content.test.js): the recorder reads the host roles, the motion classes (`bar`, `pl-bead`, `pl-cap`, `pl-ping`, `pl-mark`, `pl-fill`), `pl-time`, `fsb-replay-scrubber` and the pill's `_startTime` and `_frozen`, so renaming one fails there. [`page-recorder-wiring.test.js`](../../tests/page-recorder-wiring.test.js): the vault pill has no role and is never recorded.
- [`tab-glow.test.js`](../../tests/tab-glow.test.js): the mark on a tab the user is on and not on, for an answer only on the latter, also when the page is told it is visible, its two pictures, tabs marked at different times that change together, a tab Chrome wakes once a minute that goes on flashing, the page's own icon back before the page is left, what the recolour does to lighter and darker pixels, the answer marked until seen, the page's icon links set aside and put back, an icon the page changes meanwhile or writes to FSB's link, the dot for an icon the page may not read, FSB's icon under a strict policy, the accent token, and Safari's sign in the title: when it comes and goes, a title the page changes, a page without one, and that FSB reads titles without it. [`tab-glow-browser.test.mjs`](../../tests/tab-glow-browser.test.mjs) checks in a headless Chrome which icon the tab really shows, what the two pictures hold, pixel by pixel, while the mark is on and after, in front and behind, with the tab kept drawing for an agent, that several tabs change together, that the page's own icon is back before the next page comes, and that an agent's change report holds nothing of it.
- Gates: `checkOverlayTokens`; [`check-style-literals.mjs`](../../scripts/check-style-literals.mjs) `SCRIPT_FILES`, which holds the file's colour, z-index and font-stack counts to the baseline; the copy gate.

## Known issues

1. **No tokens for the inspector.** Its colours sit in inline styles and in a quoted stylesheet string that `extractOverlayCss` does not read.
2. **Every overlay colour is a literal.** `overlay.css` only catalogues them, and the style-literal ratchet holds their count.
3. **The glow ignores one switch.** MCP manual actions still show the viewport glow when Animated Action Highlights is off.
4. **Inspector close button.** The inspector's close button, "x", has no name.
5. **Two pause glyphs.** `create()` writes `&#10074;&#10074;` and `update()` writes U+2161.
6. **English left over.** "Waiting for next automation update" and "Reconnecting to the active page" come from `messaging.js`, outside the gate and `OVERLAY_LABELS`, and show in the pill's status line. The inspector's "OK", "FAIL", "[unique]" and "x" have no keys.
7. **Silence differs by layer.** The page removes the pill 180s after the last status, while the worker's replay plan clears a stored session after 120s. The pill boards say 120s. No test pins the page watchdog.
8. **Recordings play frame-painted motion at rest.** The viewport glow's bead and the pill's sweep, orbit, ring and breathe are painted on every animation frame, so a recording leaves them out. CSS animations and transitions replay. The replay player's clock is recorded at most once a second.
9. **The tab glow can outlive its tab.** A tab closed while it glows can keep the orange icon in the history until the next visit. So can a page whose next page comes almost at once or takes over five seconds, and the addresses a single-page site passes through. A site whose icon is on another origin that does not allow reading it shows an orange dot, not its icon.
10. **An icon that is orange already hardly changes under the tab glow.** It is a little smaller, with a faint glow, and takes turns with an icon of nearly its own colour. One look for every tab was the owner's choice ([decision 0064](../decisions/0064-the-tab-glow-is-the-sites-icon-in-orange.md)).
11. **The tab glow's halo is faint on a light tab strip.** It has the picture's 4px margin and no more: a wider one would be cut off square. There the orange icon is what marks the tab.

## Sources

- Code: [`visual-feedback.js`](../../extension/content/visual-feedback.js) (`ProgressOverlay` and the `PILL_*` constants), [`messaging.js`](../../extension/content/messaging.js), [`overlay-state.js`](../../extension/utils/overlay-state.js), [`action-icon.js`](../../extension/utils/action-icon.js), [`mcp-visual-session.js`](../../extension/utils/mcp-visual-session.js), [`mcp-visual-session-lifecycle.js`](../../extension/utils/mcp-visual-session-lifecycle.js), [`tool-definitions.js`](../../extension/ai/tool-definitions.js), [`mcp-bridge-client.js`](../../extension/ws/mcp-bridge-client.js).
- Tokens and gates: [`overlay.css`](../tokens/overlay.css), [`verify-design-system.mjs`](../../scripts/verify-design-system.mjs), [`check-style-literals.mjs`](../../scripts/check-style-literals.mjs), [`verify-extension-copy.mjs`](../../scripts/verify-extension-copy.mjs).
- The pill came in PR #173, commits `c51e39486` ("replace the progress card with the compact status pill") and `20b65e0d4`.
- The "FSB overlays" design canvas ([sources.md](../sources.md)): Lifecycle, Progress, Glow, Target, Replay, Trigger, Inspector and Crawl (the crawl card was removed in v0.9.99 with the site crawler), and the Redesign A boards PillSpec, PillMotion and PillRules that the pill follows. The "Redesign B" (Horizon) board is superseded. The live board's 1.5s actions and 2.4s capability calls are illustrative.
- Decisions: [0003](../decisions/0003-overlay-accent-ff8c00.md), [0006](../decisions/0006-overlays-in-shadow-dom-top-layer.md), [0008](../decisions/0008-status-pill-replaces-progress-card.md), [0027](../decisions/0027-session-recordings-show-overlays.md), [0030](../decisions/0030-pill-placement.md), [0054](../decisions/0054-heads-up-replaces-the-side-panel.md), which records the pill's overshooting motion as an exception to the [motion foundation](../foundations/motion.md), and [0056](../decisions/0056-the-autopilots-tab-comes-forward-and-glows.md), [0064](../decisions/0064-the-tab-glow-is-the-sites-icon-in-orange.md), [0065](../decisions/0065-an-outside-agents-tab-glows-too.md), [0070](../decisions/0070-safari-names-its-engine-signs-in-in-a-tab-and-marks-the-title.md) and [0089](../decisions/0089-the-tab-glow-shows-on-the-tab-in-front-and-keeps-one-clock.md) for the tab glow.
