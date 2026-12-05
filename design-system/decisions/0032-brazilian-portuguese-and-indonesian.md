# 0032. Brazilian Portuguese and Indonesian on both surfaces

- Status: Accepted
- Date: 2026-12-04

## Context and problem statement

The Chrome extension and the showcase share a language list. Brazilian Portuguese and Indonesian need a complete catalog on each surface, consistent picker labels, and a predictable result when browsers send regional or older language tags.

## Considered options

1. Add Brazilian Portuguese and Indonesian to both surfaces and resolve common browser tags to those catalogs.
2. Maintain separate catalogs for Brazilian and European Portuguese.
3. Add the languages to the extension first and localize the showcase later.

## Decision outcome

Use the same ten public codes, in this order, on both surfaces. `en`, `es`, `de`, `pt-BR`, `id`, `ru`, `ja`, `ko`, `zh-CN`, `zh-TW`. The list groups Latin-script languages before Cyrillic and CJK.

| Public code, hreflang and HTML language | Showcase path | Chrome catalog folder and Open Graph locale | Picker label |
| --- | --- | --- | --- |
| `pt-BR` | `/pt-BR/` | `pt_BR` for both | Português (Brasil) |
| `id` | `/id/` | Chrome `id`, Open Graph `id_ID` | Bahasa Indonesia |

The in-extension and showcase resolvers route `pt` and its regional tags, including `pt-PT`, to `pt-BR`. They route the retired Indonesian code `in` and its regional tags to `id`. Malay follows the usual unsupported-language fallback.

## Consequences

- Angular builds the public `pt-BR` variant with its built-in `pt` formatting data for Brazil.
- Address readers as **você** in Brazilian Portuguese and **Anda** in Indonesian. Follow Chrome's terms for a tab, Settings, Extensions and the side panel. Use **guia**, **Configurações**, **Extensões** and **painel lateral** in Brazilian Portuguese. Use **tab**, **Setelan**, **Ekstensi** and **panel samping** in Indonesian.
- Both catalogs keep protected product names, commands and technical literals. Translate user-facing copy from policy archives and past release notes as well as current pages. Where the showcase quotes an extension control, use the verbatim extension label.
- Chrome supplies the English manifest description on `chrome://extensions` for a browser set to `pt-PT`. The extension's own interface uses the Brazilian Portuguese catalog. The manifest name is FSB in every locale.
- New strings need targets in both languages. The showcase sync script seeds both target files with source placeholders for translation.

## Evidence

[Extension locale resolver](../../extension/utils/ui-locale.js) · [Showcase locale registry](../../showcase/angular/src/app/core/i18n/locale-constants.ts) · [Accept-Language tests](../../tests/server-accept-language.test.js) · [Extension locale tests](../../tests/extension-ui-locale.test.js) · [Protected showcase terms](../../showcase/angular/src/locale/DO-NOT-TRANSLATE.md).
