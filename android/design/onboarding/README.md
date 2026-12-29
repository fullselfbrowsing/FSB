# FSB for Android onboarding

74 screens on 7 pages: 46 dark, 28 light. Exported 22 December 2026.

**Open `index.html` first.** It shows every screen and works offline. The two screens marked Live, one dark and one light, play the whole onboarding.

| Folder or file | What it is |
|---|---|
| `screens/` | A PNG of every screen, by theme and page, at 2x |
| `html/` | Every screen as a web page. Buttons lead to the next screen |
| `source/` | The canvas's own files: `canvas.json`, one `.dc.html` per screen, and the uploaded picture and font |
| `screens.csv` | Every screen with its page, theme, size and files |

Screens are 384 x 832, and the small-phone ones 360 x 640. One pixel in the design is 1 dp in the app; the PNGs have two pixels for each. No screen scrolls: on a small phone the content shrinks to fit.

## How it works

- Five steps: Welcome, Access, Pair, Allow and Done. The look and the 3D flights between steps follow the onboarding in FSB's browser extension.
- Move between steps by swiping, with the buttons, or with the step rail at the right edge. Access holds you until FSB's switch is on.
- Pairing assumes FSB's MCP server is already set up on the computer. You ask your agent "Pair my phone’s FSB" and scan the QR code it shows. A code works once, for 60 seconds, and both devices must be on the same network or connected with USB.
- Not in the design (owner, 2026-12-26): **No computer? Talk to FSB** on Pair leads to a fourth step named Voice in the place of Allow. It is made of Allow's parts, turns voice on, and ends on a Done of its own. Access's lead ends "until you pair or turn on voice".
- Also changed by the owner on 2026-12-26: on Pair, the box beside the agent's name holds the agent's own mark. The design draws two letters there, such as CC for Claude Code.
- Before pairing, Allow shows the computer's address and what the agent will be able to do.
- With Reduce Motion on, the flights become fades.
- In the live screens a picture stands in for the camera. They use no camera and nothing from the internet.

## Credits

Roboto and Poppins: SIL Open Font License. Droid Sans Mono: Apache License 2.0. Their licenses are in `html/assets/licenses/`. Some icons are from Font Awesome Free (CC BY 4.0).
