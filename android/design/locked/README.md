# FSB for Android changes

The agent running on a locked phone, the privacy screen, and Settings. 76 screens: 39 dark, 37 light. Exported 22 December 2026.

**Open `index.html` first.** It shows every screen and the film, and works offline.

| Folder or file | What it is |
|---|---|
| `film and pictures/` | The privacy screen as a film, and the phone pictures |
| `screens/` | A PNG of every screen, by theme and page, at 2x |
| `html/` | Every screen as a web page. Start at `LockScreen.html` or `Settings.html` |
| `source/` | The canvas's own files: `canvas.json`, one `.dc.html` per screen, and the uploaded font |
| `screens.csv` | Every screen with its page, theme, size and files |

One pixel in the design is 1 dp. Links to screens outside this copy, such as the other tabs, don't lead anywhere.

## Agent running

- The edge of the screen is one steady orange line, 2.5 wide with a glow. Nothing circles.
- At the bottom the line rises into a tab 246 wide: the FSB logo, "Agent is working" and a lock, then the current step and its time.
- The tab's top corners and the curves that lead into it share one radius, 22.
- Any touch locks the phone.

## Privacy screen

It covers the whole phone, status bar included, while the agent works.

| Part | Value |
|---|---|
| Frost | Blur 34, then a cover of #050302 at 95.5% |
| Pixels | 25 across the screen, with gaps of 2.6 |
| Letter | 15 x 25 pixels, #FF7A1A; new pixels flash #FFD9AE |
| Off pixels | 1.6% to 4.5% of #FF9D4D |
| Hold | Each letter stands whole for 428 ms |
| Change | 700 ms; each pixel flips at a random moment |
| Tap marker | A #FFC37A patch where the agent taps |
| Tab | One line, without the current step, since that can name something private |

With Reduce Motion on, the pixels hold still on the F.

## Settings

- New: "Privacy screen" in Agent and safety, under "Allow agent to wake phone". It is off by default, and stays grey until that switch is on.
- The rest of the redesign is the same as in the earlier Settings download.

## What the app needs

From reading the app's code; none of this has been tried on a phone.

- The app already puts a full-screen layer over the phone in this mode. The privacy screen can be drawn there.
- Android's own blur needs Android 12, and battery saver can switch it off. Make the cover solid black then.
- FSB hides that layer for each screenshot, so the app would show for a moment. Android 14 and up can capture the app's window alone (`takeScreenshotOfWindow`). On older phones, block screenshots while the privacy screen is on.
- When a session ends, `ProtectedSessionController` hides the layer and then locks the phone. Lock first, or the app shows for a moment.
- "Allow agent to wake phone" works in debug builds only today, so this would too.

## Credits

Roboto and Poppins: SIL Open Font License. Droid Sans Mono: Apache License 2.0. Their licenses are in `html/assets/licenses/`. Icons are from Font Awesome Free (CC BY 4.0). The layout of Settings follows OpenCode's phone app (github.com/anomalyco/opencode-mobile).
