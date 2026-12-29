# FSB for Android design

459 screens on 24 pages: 244 dark, 215 light. Exported 21 December 2026.

**Open `index.html` first.** It shows every screen and works offline. Screens marked Live move or react: graphs, swiping, typing, card scanning.

| Folder or file | What it is |
|---|---|
| `screens/` | A PNG of every screen, by theme and page, at 2x |
| `html/` | Every screen as a web page. Buttons and tabs lead to the next screen |
| `source/` | The canvas's own files: `canvas.json`, one `.dc.html` per screen, and the uploaded images and font |
| `screens.csv` | Every screen with its page, theme, size and files |

Screens are 384 wide, and a phone-size screen is 384 x 832. One pixel in the design is 1 dp in the app; the PNGs have two pixels for each. Longer screens are pages that scroll.

## New since pull request 1

The design started as an exact copy of the PR's screens at commit `823638a`. These parts need new or changed code:

- **Overview:** a graph for tokens, cost and success rate; session storage in place of requests and screenshots; Pair, Pause and Kill in one row; placeholders while usage loads.
- **Sessions:** two-line rows with a thumbnail, swipe left to delete with Undo, a full screen player, and saving to the gallery.
- **Safeguard:** the new name for Rules.
- **Vault:** no groups, and nothing is hidden from agents. "Let the agent unlock this phone" is a normal switch, and the lock screen PIN sits with the logins. It needs "Allow agent to wake phone" in Settings.
- **Adding a card:** the card type shows as you type. Scan card reads the number, expiry and name, and says "Read on this phone. No photo is kept.", so the code has to keep that promise.
- **Settings:** a Session replay card with a detail setting (recordings are fixed at 720 px in the PR), language, action change reports, background agents, telemetry, debug mode, blocked services and a Help screen. Test lock screen, Auto-Login and the test PIN are gone.
- **Notifications:** one short line with a red Kill button. Android needs a custom notification layout for a button on that line.
- **Splash:** the version and a BETA badge at the bottom.

Settings with no code behind them on the phone yet: the 14 languages (the app is in English only), background agents, telemetry, debug mode and the blocked list. The FSB-for-Android repository has no LICENSE file; the License row on the Help screen opens FSB's MIT license.

## Credits

Roboto and Poppins: SIL Open Font License. Droid Sans Mono: Apache License 2.0. Their licenses are in `html/assets/licenses/`. Some icons are from Font Awesome Free (CC BY 4.0).
