# FSB for Android settings

70 screens on 2 pages: 35 dark, 35 light. Exported 22 December 2026.

**Open `index.html` first.** It shows every screen and works offline. To play the tab from the start, open `html/Settings.html`.

| Folder or file | What it is |
|---|---|
| `screens/` | A PNG of every screen, by theme and page, at 2x |
| `html/` | Every screen as a web page. Rows, switches, menus and search work |
| `source/` | The canvas's own files: `canvas.json`, one `.dc.html` per screen, and the uploaded font |
| `screens.csv` | Every screen with its page, theme, size and files |

Screens are 384 wide and at least 832 tall; taller ones scroll in the app. One pixel in the design is 1 dp; the PNGs have two pixels for each.

This copy holds only Settings and Help, so the other tabs and Pair don't lead anywhere in it.

## How it works

- The layout follows the settings in OpenCode's phone app (github.com/anomalyco/opencode-mobile). Colours, type, icons, corners and the switch are FSB's.
- The home screen has a live connection card and a short list. Each topic has its own page.
- A choice applies as soon as it is tapped. There is no Save bar. Unpair, delete, reset and clear ask first.
- The card's trace shows the round trip to the computer. The app pings every 25 seconds today; a live trace needs about every 2 seconds while Settings is open.
- The trace is orange while bound, grey while reconnecting and red once disconnected. It stands still with Reduce Motion on.

## Measures

| Part | Size in dp |
|---|---|
| Page margin, gap between groups | 24, 16 |
| Card corner, border | 12, 1 |
| Row | at least 56 high, 16 padding at the sides |
| Row title, note | 15/21 medium, 13/18 |
| Page title, group heading | 24/30 semibold, 14/20 medium |
| Icon | 18 high in a 24 box |
| Switch | 44 x 24, thumb 18 |
| Trace | 96 high, lights 3.5 apart |

## Credits

Roboto and Poppins: SIL Open Font License. Droid Sans Mono: Apache License 2.0. Their licenses are in `html/assets/licenses/`. Icons are from Font Awesome Free (CC BY 4.0).
