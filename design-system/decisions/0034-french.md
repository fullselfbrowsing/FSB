# 0034. French on both surfaces

- Status: Accepted
- Date: 2026-12-09

## Context and problem statement

The Chrome extension and the showcase share one language list. French was the largest language still missing from it. It needs a complete catalog on both surfaces, the terms Chrome's own French uses, and one set of typography rules, so that strings written by different translators agree on spacing and quotes.

## Considered options

1. Add French as written in France on both surfaces, resolve every regional French tag to it, and apply French spacing in the translation tooling.
2. Keep separate catalogs for France and Canadian French.
3. Leave punctuation spacing to each translator.

## Decision outcome

Use twelve public codes, in this order, on both surfaces: `en`, `es`, `de`, `fr`, `pt-BR`, `id`, `ru`, `he`, `ja`, `ko`, `zh-CN`, `zh-TW`. French joins the Latin-script languages after German.

| Public code, hreflang and HTML language | Showcase path | Chrome catalog folder | Open Graph locale | Picker label |
| --- | --- | --- | --- | --- |
| `fr` | `/fr/` | `fr` | `fr_FR` | Français |

The in-extension and showcase resolvers route `fr` and its regional tags (`fr-FR`, `fr-CA`, `fr-BE`, `fr-CH`) to `fr`.

## Consequences

- Address readers as **vous**. Buttons use the infinitive and labels use sentence case, as Chrome's French does. Follow Chrome's terms: **onglet**, **Paramètres**, **Extensions**, **panneau latéral**, **Épingler**, and **Demander** for the Ask consent mode. Copy that quotes a Chrome label takes it verbatim from Chrome's `fr` locale data, such as the microphone prompt's "Autoriser pendant la visite du site".
- Typography follows Chrome's French: straight double quotes and a straight apostrophe, and a no-break space (U+00A0) in these places:
  - before `:` `;` `!` `?`;
  - before `%` after a figure;
  - after `n°`;
  - between the groups of a thousands figure (1 440).

  The translation tooling inserts the no-break spaces, so the extension and the showcase agree. Text inside `<code>`, `<kbd>` and `<pre>` is left as written.
- A word spelled the same in French and English, such as "Total" or "Documentation", stays as it is only with an allowlist entry: the hash-bound list for the extension, and for the showcase `byLocale.fr`, or `equivalentByLocale.fr` when only case or punctuation differs. Tool calls drawn as code in illustrations (`click e7`, `navigate`, `tool_use · click`) keep FSB's tool names; a word that only describes the action is translated (clic).
- Canadian, Belgian and Swiss French readers get the France catalog.
- The vault recognises French sign-in labels, including "Nom d’utilisateur" written with a typographic apostrophe and the banks' "Code confidentiel".
- Tests that used `fr` as their example of an unsupported language now use Italian (`it`) or Dutch (`nl`).

## Evidence

[Extension locale resolver](../../extension/utils/ui-locale.js) · [Showcase locale registry](../../showcase/angular/src/app/core/i18n/locale-constants.ts) · [Accept-Language tests](../../tests/server-accept-language.test.js) · [Extension locale tests](../../tests/extension-ui-locale.test.js) · [Login-field labels](../../extension/content/login-fields.js) · [Decision 0033](0033-hebrew-and-right-to-left-layout.md).
