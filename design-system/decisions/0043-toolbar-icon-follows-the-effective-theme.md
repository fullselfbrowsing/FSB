# 0043. The toolbar icon follows the theme FSB's pages show

- Status: Accepted
- Date: 2026-12-02

## Context and problem statement

FSB's theme toggle offers System, Dark and Light. The toolbar icon has a black tile and a white tile, and only an explicit Light used to choose the white one. With System chosen, the icon stayed black on a light OS while every FSB page turned light, and the user expected the icon to follow. The icon is drawn by the service worker. It cannot read the pages' `localStorage` or the OS theme, so it reads a copy the pages write to `chrome.storage.local`. On Safari that copy did not reach the icon either. Choosing Light left it black, because the worker learned of the change only from `storage.onChanged`.

## Considered options

1. The pages copy both the choice and what it resolves to, `fsbThemePreference` and `fsbThemeEffective`, and then message the worker (`fsbToolbarThemeChanged`). The worker reads storage itself. An explicit Light or Dark decides the tile, and System takes the resolved theme.
2. Keep the old rule, where only Light moves the icon, and fix only the Safari delivery.
3. Have Safari's manifest declare light and dark icon variants for the OS to pick.

## Decision outcome

Chosen option: 1. It makes System mean the same for the icon as for the pages, on every browser, and it no longer depends on a storage event the worker may never get. Option 2 leaves System broken. Option 3 covers only the static icon, which every frame the worker paints replaces, and only on Safari.

## Consequences

- With System chosen, the icon turns white while the OS is light. This applies on Chrome as well as Safari.
- An OS switch made while an FSB page is open reaches the icon at once: the side panel and the popup re-run `applyTheme()`, and the Control Panel's System listener copies the switch. An OS switch made while no FSB page is open reaches the icon the next time one opens.
- Before any page has written `fsbThemeEffective`, as on the first run after an update, System keeps the black tile.
- The worker reads the stored values rather than a change record, so a missed or misnamed storage event, or a sleeping worker, no longer strands the icon. A read that fails changes nothing.
- `tests/settings-schema.test.js` lists `fsbThemeEffective` as a written key that is not a setting.

## Evidence

- `extension/ui/options.js`, `sidepanel.js`, `popup.js`: `mirrorThemePreference`; in options.js, `updateSystemThemeListener` as well
- `extension/background.js`: `case 'fsbToolbarThemeChanged'` in `fsbHandleRuntimeMessage`
- `extension/utils/action-icon.js`: `tileFor`, `syncPreferences`, `armPreferenceListener`
- `tests/action-icon-behavior.test.js`, ICON-23: the theme matrix, a change with no `areaName`, a sync with no storage event, and a sync whose read fails
- Design-system surfaces: `control-panel.md`, `side-panel.md`, `popup.md`
