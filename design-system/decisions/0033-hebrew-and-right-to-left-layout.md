# 0033. Hebrew and right-to-left layout

- Status: Accepted
- Date: 2026-12-09

## Context and problem statement

The Chrome extension and the showcase share one language list, and every language on it so far reads left to right. Hebrew needs a complete catalog on both surfaces and also a layout that reads from the right. The extension's pages, its overlays on other sites and the showcase were written with physical left and right, so a translated string alone would sit in a mirrored sentence inside an unmirrored page.

## Considered options

1. Add Hebrew on both surfaces, set the text direction from the active language, and write reading-direction layout with CSS logical properties.
2. Add Hebrew catalogs only and leave every layout left to right.
3. Keep separate `[dir="rtl"]` override blocks next to each left-to-right rule.

## Decision outcome

Use eleven public codes, in this order, on both surfaces: `en`, `es`, `de`, `pt-BR`, `id`, `ru`, `he`, `ja`, `ko`, `zh-CN`, `zh-TW`. Hebrew joins the alphabetic scripts before CJK.

| Public code, hreflang and HTML language | Showcase path | Chrome catalog folder | Open Graph locale | Picker label |
| --- | --- | --- | --- | --- |
| `he` | `/he/` | `he` | `he_IL` | עברית |

The in-extension and showcase resolvers route `he`, its regional tags and the retired code `iw` to `he`. Yiddish (`yi`) follows the usual unsupported-language fallback.

Text direction follows the language:

- **Extension pages** (side panel, popup, Control Panel, onboarding, vault, player) get `<html lang dir>` from `fsbUiLocale`, which exposes `directionFor(code)` and `direction()`.
- **The showcase** gets `<html dir="rtl">` from Angular's own locale data at build time; the server's 404 page sets `dir` from the same language.
- **Overlays on other sites** keep their frame geometry, because it follows the corner the user docked the pill to. The frame is pinned to `direction: ltr`, which also stops a right-to-left host page from reversing it. FSB's own lines inside it take the interface direction, and text shown as sent (task titles, model summaries) uses `dir="auto"`.
- **Layout** that depends on reading direction uses logical properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`, `padding-inline`), which compute exactly as before in left-to-right. Symmetric spacing, centring, page-coordinate overlays and toggle-switch knobs stay physical.
- **Arrows and chevrons** that mean forward or back mirror under `[dir="rtl"]`. Logos, media controls, charts and code do not.
- **Code, commands, URLs, keys and model ids** stay left to right inside Hebrew text. Chat and model output use `unicode-bidi: plaintext`, so each paragraph takes its own script's direction.
- **Charts, the leaderboard and product illustrations** keep their left-to-right geometry, but the labels inside them use `unicode-bidi: plaintext` rather than a forced `direction: ltr`. A translated label ("71 כלים", "הזינו קוד PIN") then reads in Hebrew order, and a Latin chip ("chrome 116+") stays left to right.

## Consequences

- Address readers without grammatical gender: plural imperative or impersonal phrasing, never אתה / את. Buttons, menu items and toggles use the action noun (שמירה, ביטול, התחברות). Follow Chrome's Hebrew terms: כרטיסייה, הגדרות, תוספים, חלונית צדדית; Chrome's "Ask" setting state is לשאול.
- In Hebrew text, a forward or menu-path arrow is ← and a back arrow is →.
- When copy names a control in Chrome's own UI, it quotes Chrome's Hebrew label verbatim, as found in Chrome's `he` locale data. For example, the microphone prompt's persistent grant is "רק בזמן הביקור באתר".
- Both catalogs keep protected product names, commands and technical literals. Where the showcase quotes an extension control, it uses the verbatim extension label.
- New strings need a Hebrew target. New reading-direction CSS uses logical properties, and a new directional icon needs its mirror rule.
- The extension's Chrome Web Store description is served in Hebrew to browsers set to Hebrew. The manifest name is FSB in every locale.

## Evidence

[Extension locale resolver](../../extension/utils/ui-locale.js) · [Showcase locale registry](../../showcase/angular/src/app/core/i18n/locale-constants.ts) · [Accept-Language tests](../../tests/server-accept-language.test.js) · [Extension locale tests](../../tests/extension-ui-locale.test.js) · [Status pill overlay](../../extension/content/visual-feedback.js) · [Protected showcase terms](../../showcase/angular/src/locale/DO-NOT-TRANSLATE.md).
